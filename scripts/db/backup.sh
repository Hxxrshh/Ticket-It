#!/bin/sh
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
BACKUP_KEEP_COUNT="${BACKUP_KEEP_COUNT:-14}"
PGHOST="${PGHOST:-postgres}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-postgres}"
PGDATABASE="${PGDATABASE:-event_booking}"
PREFIX="${BACKUP_PREFIX:-ticket_it}"

mkdir -p "$BACKUP_DIR"

pg_isready -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" >/dev/null

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
FILENAME="${PREFIX}_${PGDATABASE}_${TIMESTAMP}.dump"
TMP_PATH="${BACKUP_DIR}/.${FILENAME}.tmp"
FINAL_PATH="${BACKUP_DIR}/${FILENAME}"
SHA_PATH="${FINAL_PATH}.sha256"

pg_dump \
  -h "$PGHOST" \
  -p "$PGPORT" \
  -U "$PGUSER" \
  -d "$PGDATABASE" \
  --format=custom \
  --compress=6 \
  --no-owner \
  --no-acl \
  --file="$TMP_PATH"

# Verify archive readability before promoting
pg_restore --list "$TMP_PATH" >/dev/null

mv "$TMP_PATH" "$FINAL_PATH"
(
  cd "$BACKUP_DIR"
  sha256sum "$FILENAME" > "${FILENAME}.sha256"
)

# Prune old backups beyond BACKUP_KEEP_COUNT (newest first)
if [ "$BACKUP_KEEP_COUNT" -gt 0 ] 2>/dev/null; then
  OLD_FILES="$(ls -1t "${BACKUP_DIR}/${PREFIX}_${PGDATABASE}_"*.dump 2>/dev/null | awk -v keep="$BACKUP_KEEP_COUNT" 'NR > keep' || true)"
  for old in $OLD_FILES; do
    rm -f "$old" "${old}.sha256"
  done
fi

SIZE_BYTES="$(wc -c < "$FINAL_PATH" | tr -d ' ')"
echo "[backup] Created ${FINAL_PATH} (${SIZE_BYTES} bytes) + SHA-256 checksum"
