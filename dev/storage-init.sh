#!/bin/sh
# Sets up the local Garage once: a role for its one node, the dummy dev key, the dev and test buckets, and their
# CORS rule. Safe to rerun. Run by `make up`, which passes the TEST_S3_* values the tests use.
set -eu
garage="docker compose exec -T -e RUST_LOG=warn storage /garage"
endpoint=${TEST_S3_ENDPOINT:?run via make}
key_id=${TEST_S3_ACCESS_KEY_ID:?run via make}
secret=${TEST_S3_SECRET_ACCESS_KEY:?run via make}
origin=${TEST_S3_ORIGIN:?run via make}
buckets="${S3_BUCKET:?run via make} ${TEST_S3_BUCKET:?run via make}"

# A fresh node takes a moment to take on its new layout.
retry() {
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do
    "$@" >/dev/null 2>&1 && return 0
    sleep 1
  done
  "$@" >/dev/null
}

if $garage layout show | grep -q 'No nodes currently have a role'; then
  node=$($garage node id -q | cut -d@ -f1)
  $garage layout assign -z dev -c 1G "$node" >/dev/null
  $garage layout apply --version 1 >/dev/null
fi
$garage key info dev >/dev/null 2>&1 || $garage key import --yes -n dev "$key_id" "$secret" >/dev/null

cors="<CORSConfiguration><CORSRule><AllowedOrigin>$origin</AllowedOrigin><AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod><AllowedHeader>*</AllowedHeader><MaxAgeSeconds>3600</MaxAgeSeconds></CORSRule></CORSConfiguration>"
md5=$(printf %s "$cors" | openssl md5 -binary | base64)
for bucket in $buckets; do
  $garage bucket info "$bucket" >/dev/null 2>&1 || retry $garage bucket create "$bucket"
  $garage bucket allow --read --write --owner "$bucket" --key dev >/dev/null
  retry curl -fsS -o /dev/null --aws-sigv4 "aws:amz:garage:s3" --user "$key_id:$secret" -X PUT "$endpoint/$bucket?cors" \
    -H "Content-MD5: $md5" -H 'Content-Type: application/xml' --data-binary "$cors"
done
