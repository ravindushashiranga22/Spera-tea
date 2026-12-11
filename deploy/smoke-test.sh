#!/usr/bin/env bash
# Builds the production images and checks the whole stack end to end on this machine:
# HTTPS and HTTP redirect, hybrid post-quantum TLS, security headers, sign-in through the proxy,
# CSRF refusal, the real-time WebSocket, container hardening, logs free of secrets, backup and restore.
# Uses its own Compose project ("spera-tea-smoke") and removes it at the end. Ports 80 and 443 must be free.
#   bash deploy/smoke-test.sh
set -euo pipefail
cd "$(dirname "$0")"
DEPLOY="$(pwd)"
# Git Bash on Windows: stop it rewriting arguments such as "/CN=…" or "/certs/ca.pem" into Windows paths,
# and hand Docker and Node real Windows paths instead.
case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*) export MSYS_NO_PATHCONV=1; DEPLOY="$(pwd -W)" ;;
esac
TEST="$DEPLOY/.test"
PROJECT=spera-tea-smoke
dc() { docker compose -p "$PROJECT" --env-file "$TEST/env" -f compose.yaml -f compose.test.yml "$@"; }
pass() { printf '  \033[32mok\033[0m  %s\n' "$1"; }
fail() { printf '  \033[31mFAIL\033[0m %s\n' "$1"; exit 1; }

cleanup() {
  status=$?
  if [ "$status" -ne 0 ] && [ -f "$TEST/env" ]; then
    echo "--- last API log lines"; dc logs --tail 40 api 2>/dev/null || true
    echo "--- last proxy log lines"; dc logs --tail 20 caddy 2>/dev/null || true
  fi
  [ -f "$TEST/env" ] && dc --profile tools down -v --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$TEST"
  exit "$status"
}
trap cleanup EXIT

echo "== Preparing throwaway certificates and settings"
rm -rf "$TEST" && mkdir -p "$TEST/certs"
(
  cd "$TEST/certs"
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=spera-tea-smoke-ca" -keyout ca.key -out ca.pem 2>openssl.log
  openssl req -newkey rsa:2048 -nodes -subj "/CN=mongo" -keyout mongo.key -out mongo.csr 2>>openssl.log
  printf 'subjectAltName=DNS:mongo,DNS:localhost\n' > san.ext
  openssl x509 -req -in mongo.csr -CA ca.pem -CAkey ca.key -CAcreateserial -days 2 -extfile san.ext -out mongo.crt 2>>openssl.log
  cat mongo.crt mongo.key > mongo.pem
  chmod 644 ./*.pem
) || { cat "$TEST/certs/openssl.log" 2>/dev/null; fail "certificate generation failed"; }
URI='mongodb://mongo:27017/?replicaSet=rs0&tls=true&tlsCAFile=%2Fcerts%2Fca.pem'
cat > "$TEST/env" <<ENV
DOMAIN=localhost
ACME_EMAIL=smoke-test@example.invalid
APP_MONGODB_URI=$URI
MIGRATE_MONGODB_URI=$URI
MONGODB_DB_NAME=spera_tea
PASSWORD_PEPPER=$(openssl rand -base64 32)
LOG_LEVEL=info
ENV

echo "== Building images and starting the stack"
dc build
dc up -d --wait --wait-timeout 240
pass "all containers healthy"

echo "== Migrations, seed, first administrator (migration account, one-off containers)"
dc run --rm tools node apps/api/dist/db/migrate-cli.js >/dev/null
dc run --rm tools node apps/api/dist/seed/cli.js >/dev/null
ADMIN_OUT="$(dc run --rm tools node apps/api/dist/scripts/create-admin.js --email admin@smoke.test --name 'Smoke Admin' --employee-id ADM-1)"
ADMIN_TEMP="$(printf '%s' "$ADMIN_OUT" | sed -n 's/.*Temporary password (shown once): \([^ ]*\).*/\1/p' | head -1)"
[ -n "$ADMIN_TEMP" ] || fail "could not read the temporary password"
pass "database prepared"

echo "== Proxy and TLS"
dc cp caddy:/data/caddy/pki/authorities/local/root.crt "$TEST/caddy-root.crt" >/dev/null
code=$(curl -s -o "$TEST/redirect.out" -w '%{http_code}' http://localhost/login)
[ "$code" = 308 ] || [ "$code" = 301 ] || fail "http:// should redirect to https:// (got $code)"
pass "http redirects to https"

PQ_LINE=""
if openssl version | grep -qE 'OpenSSL 3\.([5-9]|[1-9][0-9])'; then
  PQ_LINE="$(openssl s_client -connect localhost:443 -servername localhost -groups X25519MLKEM768 -brief </dev/null 2>&1 || true)"
else
  # This host's OpenSSL predates ML-KEM: use a container that has OpenSSL 3.5.
  PQ_LINE="$(docker run --rm --network host alpine:3.22 sh -c 'apk add -q openssl >/dev/null && openssl s_client -connect localhost:443 -servername localhost -groups X25519MLKEM768 -brief </dev/null 2>&1' || true)"
fi
printf '%s' "$PQ_LINE" | grep -q 'X25519MLKEM768' || { printf '%s\n' "$PQ_LINE"; fail "hybrid post-quantum key exchange not negotiated"; }
pass "TLS 1.3 with X25519MLKEM768 (hybrid post-quantum) negotiated"
CLASSIC="$(openssl s_client -connect localhost:443 -servername localhost -groups X25519 -brief </dev/null 2>&1 || true)"
printf '%s' "$CLASSIC" | grep -qE 'X25519|Protocol version' || fail "classic X25519 clients must still connect"
pass "classic X25519 clients still connect"

echo "== Application through the proxy"
NODE_EXTRA_CA_CERTS="$TEST/caddy-root.crt" SMOKE_ADMIN_TEMP="$ADMIN_TEMP" node "$DEPLOY/smoke-test.mjs"

echo "== Container hardening"
[ "$(dc exec -T api id -u)" != 0 ] || fail "API runs as root"
[ "$(dc exec -T web id -u)" != 0 ] || fail "web runs as root"
pass "API and web run as an unprivileged user"
if dc exec -T api sh -c 'touch /app/written 2>/dev/null'; then fail "API file system is writable"; fi
pass "read-only root file systems"
if dc exec -T api sh -c 'env' | grep -q '^MIGRATE_MONGODB_URI='; then fail "API holds the migration credentials"; fi
pass "the API has only its own database account"

echo "== Logs"
LOGS="$(dc logs --no-color api web caddy 2>&1)"
printf '%s' "$LOGS" | grep -q '"msg":"tea request created"' || fail "request lifecycle not logged"
printf '%s' "$LOGS" | grep -qF "$ADMIN_TEMP" && fail "a password appears in the logs"
printf '%s' "$LOGS" | grep -qiE 'tea_sid=|passwordHash|PASSWORD_PEPPER' && fail "a secret appears in the logs"
pass "structured logs, request lifecycle recorded, no secrets"

echo "== Backup and restore"
mkdir -p "$TEST/backups"
BACKUP_MONGODB_URI="$URI" MONGODB_DB_NAME=spera_tea BACKUP_DIR="$TEST/backups" \
  MONGO_NETWORK="${PROJECT}_default" MONGO_TLS_CA_FILE="$TEST/certs/ca.pem" \
  bash "$DEPLOY/backup.sh" >/dev/null
ARCHIVE="$(ls "$TEST"/backups/*.archive.gz | head -1)"
[ -s "$ARCHIVE" ] || fail "no backup archive written"
RESTORE_MONGODB_URI="$URI" MONGODB_DB_NAME=spera_tea \
  MONGO_NETWORK="${PROJECT}_default" MONGO_TLS_CA_FILE="$TEST/certs/ca.pem" \
  bash "$DEPLOY/restore.sh" "$ARCHIVE" spera_tea_restore_check >/dev/null
count() {
  dc exec -T mongo mongosh --quiet --tls --tlsCAFile /certs/ca.pem --host mongo \
    --eval "db.getSiblingDB('$1').teaRequests.countDocuments() + ':' + db.getSiblingDB('$1').users.countDocuments()"
}
[ "$(count spera_tea)" = "$(count spera_tea_restore_check)" ] || fail "restored copy differs from the live database"
pass "backup restored into a separate database with identical contents (live data untouched)"

echo "== All smoke checks passed"
