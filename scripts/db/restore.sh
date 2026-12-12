#!/bin/sh
set -eu

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <path-to-backup.dump>" >&2
  exit 1
fi

BACKUP_FILE="$1"
PGHOST="${PGHOST:-postgres}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-postgres}"
PGDATABASE="${PGDATABASE:-event_booking}"

if [ ! -f "$BACKUP_FILE" ]; then
  echo "[restore] Backup file not found: $BACKUP_FILE" >&2
  exit 1
fi

case "$PGDATABASE" in
  ''|*[!a-zA-Z0-9_]*)
    echo "[restore] Invalid database identifier: $PGDATABASE" >&2
    exit 1
    ;;
esac

SHA_FILE="${BACKUP_FILE}.sha256"
if [ -f "$SHA_FILE" ]; then
  BACKUP_DIR="$(dirname "$BACKUP_FILE")"
  SHA_NAME="$(basename "$SHA_FILE")"
  (
    cd "$BACKUP_DIR"
    sha256sum -c "$SHA_NAME"
  )
else
  echo "[restore] Error: Missing checksum file ${SHA_FILE}. Refusing unverified restore." >&2
  exit 1
fi

# Verify archive table of contents before altering target database
pg_restore --list "$BACKUP_FILE" >/dev/null

pg_isready -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" >/dev/null

# Terminate other active sessions cleanly so DDL drop/recreate inside restore never deadlocks
psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d postgres -v ON_ERROR_STOP=1 -c \
  "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '${PGDATABASE}' AND pid <> pg_backend_pid();" >/dev/null

# Recreate public schema and restore verified archive inside a single transaction
psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -v ON_ERROR_STOP=1 -c \
  "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;" >/dev/null

pg_restore \
  -h "$PGHOST" \
  -p "$PGPORT" \
  -U "$PGUSER" \
  -d "$PGDATABASE" \
  --no-owner \
  --no-acl \
  --single-transaction \
  --exit-on-error \
  "$BACKUP_FILE"

echo "[restore] Successfully verified and restored ${BACKUP_FILE} into ${PGDATABASE}"
