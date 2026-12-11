#!/usr/bin/env bash
# Restores a backup archive into a SEPARATE database (default), so the live data is never overwritten:
#   bash deploy/restore.sh deploy/backups/spera-tea-20261210T020000Z.archive.gz spera_tea_restore_20261210
# Check the copy, then switch MONGODB_DB_NAME to it (or copy data across) as described in docs/deployment.md.
# Restoring over the live database needs --into-live and typing its name; it never drops collections.
set -euo pipefail
cd "$(dirname "$0")"
ARCHIVE="${1:?usage: restore.sh <archive.gz> <target database> [--into-live]}"
TARGET="${2:?usage: restore.sh <archive.gz> <target database> [--into-live]}"
if [ -z "${RESTORE_MONGODB_URI:-}" ] && [ -f .env ]; then set -a; . ./.env; set +a; fi
: "${RESTORE_MONGODB_URI:?set RESTORE_MONGODB_URI (an account allowed to write the target database)}"
SOURCE="${MONGODB_DB_NAME:-spera_tea}"
IMAGE="${MONGO_TOOLS_IMAGE:-mongo:8.0}"
[ -s "$ARCHIVE" ] || { echo "no such archive: $ARCHIVE" >&2; exit 1; }
[[ "$TARGET" =~ ^[A-Za-z0-9_-]{1,38}$ ]] || { echo "invalid database name: $TARGET" >&2; exit 1; }

if [ "$TARGET" = "$SOURCE" ]; then
  if [ "${3:-}" != "--into-live" ]; then
    echo "Refusing to restore into the live database '$SOURCE'. Restore into a new name, or add --into-live." >&2
    exit 1
  fi
  read -r -p "Type the live database name to confirm restoring into it: " CONFIRM
  [ "$CONFIRM" = "$SOURCE" ] || { echo "Not confirmed." >&2; exit 1; }
fi

# Optional, mostly for testing: MONGO_NETWORK (a Docker network to join) and MONGO_TLS_CA_FILE (a CA file,
# mounted read-only at /certs/ca.pem for URIs with tlsCAFile=/certs/ca.pem). Quoted, so paths may contain spaces.
EXTRA=()
[ -n "${MONGO_NETWORK:-}" ] && EXTRA+=(--network "$MONGO_NETWORK")
[ -n "${MONGO_TLS_CA_FILE:-}" ] && EXTRA+=(-v "$MONGO_TLS_CA_FILE:/certs/ca.pem:ro")
docker run --rm -i -e RESTORE_MONGODB_URI -e SOURCE="$SOURCE" -e TARGET="$TARGET" "${EXTRA[@]}" "$IMAGE" sh -c '
  printf "uri: \"%s\"\n" "$RESTORE_MONGODB_URI" > /tmp/mongo.yaml
  exec mongorestore --config /tmp/mongo.yaml --archive --gzip --quiet \
    --nsInclude "$SOURCE.*" --nsFrom "$SOURCE.*" --nsTo "$TARGET.*"
' < "$ARCHIVE"
echo "restored $(basename "$ARCHIVE") into database '$TARGET'"
