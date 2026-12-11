#!/usr/bin/env bash
# Logical backup of the app database with mongodump (official mongo image; nothing to install).
# Complements Atlas Cloud Backup (docs/deployment.md, "Backup and recovery").
#   bash deploy/backup.sh                 # reads BACKUP_MONGODB_URI and MONGODB_DB_NAME from deploy/.env
# Writes BACKUP_DIR/spera-tea-<UTC time>.archive.gz (owner-only permissions). Old archives are removed only
# when BACKUP_RETAIN_DAYS is set. Copy archives off the server (see the docs).
set -euo pipefail
cd "$(dirname "$0")"
if [ -z "${BACKUP_MONGODB_URI:-}" ] && [ -f .env ]; then set -a; . ./.env; set +a; fi
: "${BACKUP_MONGODB_URI:?set BACKUP_MONGODB_URI (read-only backup account)}"
DB="${MONGODB_DB_NAME:-spera_tea}"
DIR="${BACKUP_DIR:-$(pwd)/backups}"
IMAGE="${MONGO_TOOLS_IMAGE:-mongo:8.0}"
mkdir -p "$DIR" && chmod 700 "$DIR"
umask 077
FILE="$DIR/spera-tea-$(date -u +%Y%m%dT%H%M%SZ).archive.gz"

# The connection string goes in through the environment and a config file inside the container, so it never
# appears in a process list or in shell history.
# Optional, mostly for testing: MONGO_NETWORK (a Docker network to join) and MONGO_TLS_CA_FILE (a CA file,
# mounted read-only at /certs/ca.pem for URIs with tlsCAFile=/certs/ca.pem). Quoted, so paths may contain spaces.
EXTRA=()
[ -n "${MONGO_NETWORK:-}" ] && EXTRA+=(--network "$MONGO_NETWORK")
[ -n "${MONGO_TLS_CA_FILE:-}" ] && EXTRA+=(-v "$MONGO_TLS_CA_FILE:/certs/ca.pem:ro")
docker run --rm -i -e BACKUP_MONGODB_URI -e DB="$DB" "${EXTRA[@]}" "$IMAGE" sh -c '
  printf "uri: \"%s\"\n" "$BACKUP_MONGODB_URI" > /tmp/mongo.yaml
  exec mongodump --config /tmp/mongo.yaml --db "$DB" --archive --gzip --quiet
' > "$FILE.partial"
mv "$FILE.partial" "$FILE"
echo "backup written: $FILE ($(wc -c < "$FILE") bytes)"

if [ -n "${BACKUP_RETAIN_DAYS:-}" ]; then
  find "$DIR" -maxdepth 1 -name 'spera-tea-*.archive.gz' -type f -mtime "+$BACKUP_RETAIN_DAYS" -print -delete
fi
