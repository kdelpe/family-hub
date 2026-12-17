BIN     := bin/family-hub
# Keep in sync with the golangci-lint version in .github/workflows/ci.yml.
GOLANGCI_LINT_VERSION := 2.15.0
# Keep in sync with the mockery version and checksum in .github/workflows/ci.yml.
MOCKERY_VERSION := 3.8.1

COMPOSE_DATABASE_URL := postgres://app:app@localhost:5432/familyhub?sslmode=disable
DATABASE_URL      ?= $(COMPOSE_DATABASE_URL)
TEST_DATABASE_URL ?= postgres://app:app@localhost:5432/familyhub_test?sslmode=disable
TEST_MAILPIT_URL  ?= http://localhost:8025
# The local Garage from compose, set up with these by dev/storage-init.sh; the key is a fixed dummy.
TEST_S3_ENDPOINT          ?= http://localhost:3900
TEST_S3_REGION            ?= garage
TEST_S3_BUCKET            ?= familyhub-test
TEST_S3_ACCESS_KEY_ID     ?= GK000000000000000000000000
TEST_S3_SECRET_ACCESS_KEY ?= 0000000000000000000000000000000000000000000000000000000000000000
TEST_S3_PATH_STYLE        ?= true
TEST_S3_ORIGIN            ?= http://localhost:5173
# The app's own bucket on the same Garage, for dev-api, run and e2e.
S3_ENDPOINT          ?= $(TEST_S3_ENDPOINT)
S3_REGION            ?= $(TEST_S3_REGION)
S3_BUCKET            ?= familyhub
S3_ACCESS_KEY_ID     ?= $(TEST_S3_ACCESS_KEY_ID)
S3_SECRET_ACCESS_KEY ?= $(TEST_S3_SECRET_ACCESS_KEY)
S3_PATH_STYLE        ?= $(TEST_S3_PATH_STYLE)
SMTP_HOST         ?= localhost
SMTP_PORT         ?= 1025
BASE_URL          ?= http://localhost:5173
# The smoke test's own database, made afresh each run from the maintenance one. Its psql runs on the host
# (CI's runner has one); set PSQL to run it another way.
E2E_DB            := familyhub_e2e
E2E_DATABASE_URL  := postgres://app:app@localhost:5432/$(E2E_DB)?sslmode=disable
E2E_ADMIN_URL     := postgres://app:app@localhost:5432/postgres?sslmode=disable
PSQL              ?= psql
export DATABASE_URL TEST_DATABASE_URL TEST_MAILPIT_URL SMTP_HOST SMTP_PORT BASE_URL
export TEST_S3_ENDPOINT TEST_S3_REGION TEST_S3_BUCKET TEST_S3_ACCESS_KEY_ID TEST_S3_SECRET_ACCESS_KEY TEST_S3_PATH_STYLE TEST_S3_ORIGIN
export S3_ENDPOINT S3_REGION S3_BUCKET S3_ACCESS_KEY_ID S3_SECRET_ACCESS_KEY S3_PATH_STYLE

.PHONY: up storage-init down ui-stub dev-api dev-ui generate build ui build-go run test lint web-check e2e vuln migrate-up seed

up:
	docker compose up -d --wait
	@printf '%s\n' "SELECT 'CREATE DATABASE familyhub_test' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'familyhub_test')\gexec" \
	  | docker compose exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'
	$(MAKE) storage-init

storage-init:
	./dev/storage-init.sh

down:
	docker compose down

# A placeholder, so Go builds before the UI has been; never overwrites a real build.
ui-stub:
	@test -f internal/webui/dist/index.html || \
	  (mkdir -p internal/webui/dist && printf '%s\n' '<!doctype html><title>Family Hub</title><p>The UI is not built yet.</p>' > internal/webui/dist/index.html)

dev-api: up ui-stub
	AUTO_MIGRATE=true COOKIE_SECURE=false go run ./cmd

# On :5173, sending /api to dev-api on :8080.
dev-ui:
	cd web && npm run dev

generate:
	@v=$$(mockery version 2>/dev/null); \
	  [ "$$v" = "v$(MOCKERY_VERSION)" ] || { echo "need mockery $(MOCKERY_VERSION), found '$$v'"; exit 1; }
	go tool sqlc generate
	mockery

# In order, not as two prerequisites: under `make -j` the Go build could embed the placeholder.
build: ui
	$(MAKE) build-go

# Run `cd web && npm ci` once first; CI and the Docker image do their own clean install.
ui:
	cd web && npm run build

# Embeds whatever internal/webui/dist holds: the built UI, or the placeholder.
build-go: ui-stub
	CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o $(BIN) ./cmd

# Pass subcommand and flags via ARGS, e.g. `make run ARGS="migrate up"`.
run: ui-stub
	COOKIE_SECURE=false go run ./cmd $(ARGS)

# Unset so no test can reach the dev database or bucket; tests use TEST_DATABASE_URL and TEST_S3_*.
test: ui-stub
	env -u DATABASE_URL -u S3_BUCKET go test -race ./...

lint: ui-stub
	@v=$$(golangci-lint version --short 2>/dev/null); \
	  [ "$$v" = "$(GOLANGCI_LINT_VERSION)" ] || { echo "need golangci-lint $(GOLANGCI_LINT_VERSION), found '$$v'"; exit 1; }
	golangci-lint run

web-check:
	cd web && npm run lint && npm run typecheck && npm test

# The Playwright smoke test: the built app on a fresh database with the seed's made-up family, in the Chrome
# already installed. Needs Postgres up (`make up` locally) and `cd web && npm ci` once.
e2e: build
	$(PSQL) -q -v ON_ERROR_STOP=1 '$(E2E_ADMIN_URL)' -c 'DROP DATABASE IF EXISTS $(E2E_DB) WITH (FORCE)' -c 'CREATE DATABASE $(E2E_DB)'
	DATABASE_URL='$(E2E_DATABASE_URL)' $(BIN) migrate up
	$(PSQL) -q -v ON_ERROR_STOP=1 '$(E2E_DATABASE_URL)' -f internal/database/seed.sql
	cd web && DATABASE_URL='$(E2E_DATABASE_URL)' npx playwright test

vuln: ui-stub
	go tool govulncheck ./...

migrate-up: ui-stub
	go run ./cmd migrate up

# The mockups' made-up family, into the compose database whatever DATABASE_URL says, so it migrates the one it
# loads; refuses one that isn't empty. In order, not as prerequisites: under `make -j` the migration could
# start before Postgres is up.
seed:
	$(MAKE) up
	$(MAKE) migrate-up DATABASE_URL='$(COMPOSE_DATABASE_URL)'
	docker compose exec -T postgres sh -c 'psql -q -v ON_ERROR_STOP=1 -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"' < internal/database/seed.sql
