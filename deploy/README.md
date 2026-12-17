# Deploying Family Hub

One server runs everything with Docker Compose: Caddy (HTTPS), the app and Postgres (architecture §14). These steps are for AWS Lightsail; any Ubuntu server works the same from step 3.

## First deploy

1. **Create the server** in Lightsail: Linux/Unix, OS only, **Ubuntu 24.04 LTS**, the **$12 plan with IPv4**, in the project's Region (the only one it can use; AWS Settings shows it).
   - Networking: attach a **static IP**, and add a firewall rule for **HTTPS (TCP 443)** and one for **UDP 443**. SSH (22) and HTTP (80) are open by default; Caddy needs 80 to get its certificate.
   - Turn on **automatic snapshots**: these are the backups (see [Backups](#backups)).
2. **Point the domain at it:** in Cloudflare DNS, an `A` record for the site's name (e.g. `family.example.com`) to the static IP, and another for `www` (which Caddy redirects to the bare name), both **DNS only** (grey cloud), so Caddy can get their certificates.
3. **Set up mail** with Amazon SES, in the same Region as the server (see [Mail](#mail-amazon-ses)). AWS reviews the production-access request by hand, so start it early.
4. **Install Docker** on the server, from Docker's own apt repository (docs.docker.com/engine/install/ubuntu), then `sudo usermod -aG docker ubuntu` and sign in again. Ubuntu installs security updates by itself (`unattended-upgrades`).
5. **Let the server pull the app.** The image is private on GitHub's registry. Make a GitHub token (classic) with only the `read:packages` scope, then on the server:

   ```sh
   docker login ghcr.io -u <github-username>   # paste the token as the password
   ```

6. **Copy the files** from this folder to `~/family-hub` on the server: `compose.yaml`, `Caddyfile`, `env.example` and `app.env.example`. Then, in `~/family-hub`, make the real settings files from the templates:

   ```sh
   cd ~/family-hub
   cp env.example .env && cp app.env.example app.env && chmod 600 .env app.env
   ```

   Fill them in. The `SMTP_` lines come from SES's SMTP credentials. `APP_VERSION` is the latest release tag on GitHub; make `POSTGRES_PASSWORD` with `openssl rand -hex 24`. Keep a copy of both files somewhere safe off the server, like a password manager.
7. **Start it**, then create your admin login (it asks for the password):

   ```sh
   docker compose up -d --wait   # returns once the app is healthy, after its migrations
   docker compose exec app ./family-hub admin create --email <you@example.com>
   ```

   Open `https://<your domain>` and sign in. If the page doesn't load, `docker compose logs caddy` shows certificate problems, usually DNS not pointing at the server yet.

8. **Check it before inviting anyone:**
   - Use *Forgot password* with your own email and check the message lands in the inbox, not spam, in Gmail and in Outlook (while SES is still in the sandbox, only addresses you verified in SES receive mail).
   - Do the [restore test](#backups) once.

## Updating to a new release

First take a manual snapshot (see [Backups](#backups)), named after the version you're leaving, like `before-v1.3.0`. Then set `APP_VERSION` in `.env` to the new tag and run:

```sh
docker compose pull app && docker compose up -d --wait
```

The app runs any new database migrations as it starts. When a change touches `Caddyfile`, copy the new one to `~/family-hub` and run `docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile`: no downtime. If the new version misbehaves, create a server from that snapshot (below), add the firewall rules and turn on automatic snapshots as in first-deploy step 1 (a new server copies neither), then move the static IP to it.

## Checking on it

- `docker compose ps`: all three should be up, the app and Postgres `(healthy)`.
- `curl -s 127.0.0.1:8080/ready`: answers only on the server; from the internet `/health` and `/ready` are a 404.
- `docker compose logs -f app`: one JSON line per request.

## Mail (Amazon SES)

The app sends invites and password resets over SMTP with STARTTLS on port 587. In the SES console, in the server's Region:

1. **Verify the domain:** *Identities* → *Create identity* → *Domain*, with **Easy DKIM** (RSA 2048). SES lists three `CNAME` records; add each in Cloudflare DNS as **DNS only**. A proxied (orange cloud) record breaks DKIM.
2. **Custom MAIL FROM:** on the identity, set a MAIL FROM subdomain such as `mail.family.example.com`, then add the `MX` and `TXT` (SPF) records SES shows for it. Bounces then come back to your domain and SPF lines up with it.
3. **DMARC:** a `TXT` record named `_dmarc` with `v=DMARC1; p=none;`. After a few weeks of good delivery, change `p=none` to `p=quarantine`.
4. **SMTP credentials:** *SMTP settings* → *Create SMTP credentials*. Copy the user name, password and endpoint (`email-smtp.<Region>.amazonaws.com`) into `app.env`; the password is shown only once.
5. **Production access:** new SES setups are in a *sandbox* that only sends to addresses you verified, up to 200 a day. On the *Account dashboard*, request production access: transactional mail, the site's URL, and a short description such as "Invitations and password resets for members of a private, invite-only family website; a few hundred emails a month, only to people an admin invited." To test before approval, verify your own address under *Identities*.

Set `MAIL_FROM` to an address on the verified domain, like `Pluviose Family Hub <noreply@family.example.com>`.

## Photo storage (Lightsail bucket)

Photos live in a private Lightsail bucket in the server's Region; the browser uploads and downloads them with short-lived signed links. With the AWS CLI:

1. **Create it** on the 5 GB plan ($1/month): `aws lightsail create-bucket --bucket-name family-hub-media-<random> --bundle-id small_1_0`. The name is global, so add a few random characters. New buckets are private and encrypt what they store.
2. **Access key:** `aws lightsail create-bucket-access-key --bucket-name <bucket>`. It works only on that bucket; the secret is shown once. A new key can take a minute before it works.
3. **CORS**, so the site's pages may upload and download: `aws lightsail update-bucket --bucket-name <bucket> --cors file://cors.json`, with `{"rules":[{"allowedMethods":["GET","PUT"],"allowedOrigins":["https://family.example.com"],"allowedHeaders":["*"],"maxAgeSeconds":3600}]}`. Check it with `aws lightsail get-buckets --bucket-name <bucket> --include-cors`.
4. **Settings:** in `app.env`, `S3_REGION` (the Region), `S3_BUCKET`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`; leave `S3_ENDPOINT` and `S3_PUBLIC_ENDPOINT` empty. The app won't start without them, so add them before updating to a release that has photos.

## Backups

The backups are **Lightsail snapshots** of the whole server, database included (architecture §11):

- **Automatic snapshots:** daily, the last seven kept. Deleting the server deletes them too, so never delete it to start over.
- **Manual snapshot before each update:** *Instances* → the server → *Snapshots* → *Create snapshot*. Manual snapshots stay until you delete them, even if the server goes. Delete old ones once a release has run fine for a while; each costs storage.
- **Restore test**, once before real data and then twice a year: on the newest snapshot, *Create new instance* (same plan). SSH to the new server and check `cd ~/family-hub && docker compose ps` shows all three up and `curl -fsS 127.0.0.1:8080/ready` prints `ok` (it fails if the database isn't there), and that `docker compose exec -T postgres psql -U app -d familyhub -tAc 'select count(*) from persons'` gives about the number of people on the live site. Then delete the test server. It has its own IP, so the real site is untouched.
- **A copy on your own computer**, now and then once real data is in: on the server,

  ```sh
  umask 077  # the dump holds everyone's details, so only you can read it
  cd ~/family-hub && docker compose exec -T postgres pg_dump -U app -Fc familyhub > ~/familyhub.partial \
    && mv ~/familyhub.partial ~/familyhub-$(date +%F).dump
  ```

  then on your computer `scp ubuntu@<server IP>:~/familyhub-*.dump .`, and delete the file from the server. If the command fails, it leaves only `familyhub.partial`, never a broken `.dump`. Keep it somewhere private: it holds everyone's details.
