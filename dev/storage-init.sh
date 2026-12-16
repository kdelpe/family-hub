#!/bin/sh
# Sets up the local Garage once: a role for its one node, a fixed dev key, the dev and test buckets, and their
# CORS rule for the Vite origin. Safe to rerun. GARAGE overrides how the garage command is reached (CI).
set -eu
garage=${GARAGE:-docker compose exec -T storage /garage}
endpoint=${S3_ENDPOINT:-http://localhost:3900}
key_id=${S3_ACCESS_KEY_ID:-GK000000000000000000000000}
secret=${S3_SECRET_ACCESS_KEY:-0000000000000000000000000000000000000000000000000000000000000000}
origin=${BASE_URL:-http://localhost:5173}

if $garage layout show 2>/dev/null | grep -q 'No nodes currently have a role'; then
  node=$($garage node id -q 2>/dev/null | cut -d@ -f1)
  $garage layout assign -z dev -c 1G "$node" >/dev/null 2>&1
  $garage layout apply --version 1 >/dev/null 2>&1
fi
$garage key info dev >/dev/null 2>&1 || $garage key import --yes -n dev "$key_id" "$secret" >/dev/null 2>&1

cors="<CORSConfiguration><CORSRule><AllowedOrigin>$origin</AllowedOrigin><AllowedMethod>GET</AllowedMethod><AllowedMethod>PUT</AllowedMethod><AllowedHeader>*</AllowedHeader><MaxAgeSeconds>3600</MaxAgeSeconds></CORSRule></CORSConfiguration>"
md5=$(printf %s "$cors" | openssl md5 -binary | base64)
for bucket in familyhub familyhub-test; do
  $garage bucket info "$bucket" >/dev/null 2>&1 || $garage bucket create "$bucket" >/dev/null 2>&1
  $garage bucket allow --read --write --owner "$bucket" --key dev >/dev/null 2>&1
  curl -fsS -o /dev/null --aws-sigv4 "aws:amz:garage:s3" --user "$key_id:$secret" -X PUT "$endpoint/$bucket?cors" \
    -H "Content-MD5: $md5" -H 'Content-Type: application/xml' --data-binary "$cors"
done
