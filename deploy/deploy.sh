#!/usr/bin/env bash
# Deploys or updates the app on the server (run from the repository checkout on the server):
#   bash deploy/deploy.sh
# 1. backup  2. build (or pull API_IMAGE/WEB_IMAGE)  3. migrations  4. restart  5. health check.
# Stops at the first failure; the running version keeps serving until step 4.
set -euo pipefail
cd "$(dirname "$0")"
[ -f .env ] || { echo "deploy/.env is missing (copy .env.example)" >&2; exit 1; }
perm="$(stat -c '%a' .env 2>/dev/null || echo 600)"
[ "$perm" = 600 ] || [ "$perm" = 400 ] || { echo "deploy/.env must be readable by its owner only (chmod 600)" >&2; exit 1; }
set -a; . ./.env; set +a
dc() { docker compose -f compose.yaml "$@"; }

echo "== 1/5 backup"
bash ./backup.sh

echo "== 2/5 images"
if grep -qE '^(API_IMAGE|WEB_IMAGE)=' .env; then dc pull api web; else dc build api web; fi

echo "== 3/5 migrations (additive; never drop data)"
dc --profile tools run --rm tools node apps/api/dist/db/migrate-cli.js
dc --profile tools run --rm tools node apps/api/dist/seed/cli.js

echo "== 4/5 start"
dc up -d --wait --wait-timeout 180

echo "== 5/5 health"
curl -fsS "https://$DOMAIN/api/health" && echo
echo "deployed"
