#!/bin/sh
# Windows Docker Auto-Sync Loop (Option 2A: Pull-based from AWS)
# ទាញយក Backup ថ្មីបំផុតពី AWS Server ហើយ Restore ចូល nika_postgres លើ Windows ដោយស្វ័យប្រវត្តិ

set -eu

AWS_API_URL="${AWS_API_URL:?AWS_API_URL ត្រូវកំណត់ (ឧ. https://your-aws-domain.com)}"
BACKUP_SYNC_SECRET="${BACKUP_SYNC_SECRET:?BACKUP_SYNC_SECRET ត្រូវកំណត់}"
SYNC_INTERVAL_SECONDS="${SYNC_INTERVAL_SECONDS:-30}"
PGHOST="${PGHOST:-postgres}"
PGUSER="${POSTGRES_USER:-postgres}"
PGDATABASE="${POSTGRES_DB:-nika_vip_bot_db}"
STATE_FILE="/sync-state/last_synced"
TMP_FILE="/tmp/incoming_backup.sql.gz"

mkdir -p /sync-state
touch "$STATE_FILE"

echo "🔄 Windows DB Auto-Sync បានចាប់ផ្ដើម (poll រៀងរាល់ ${SYNC_INTERVAL_SECONDS}s ពី ${AWS_API_URL})"

while true; do
  if META_JSON=$(curl -sf -H "x-sync-token: ${BACKUP_SYNC_SECRET}" "${AWS_API_URL%/}/api/backup/latest-meta" 2>/dev/null); then
    FILENAME=$(printf '%s' "$META_JSON" | sed -n 's/.*"filename":"\([^"]*\)".*/\1/p')
    SHA256=$(printf '%s' "$META_JSON" | sed -n 's/.*"sha256":"\([^"]*\)".*/\1/p')
    CURRENT_MARKER="${FILENAME}:${SHA256}"
    LAST_MARKER=$(cat "$STATE_FILE" 2>/dev/null || true)

    if [ -n "$FILENAME" ] && [ -n "$SHA256" ] && [ "$CURRENT_MARKER" != "$LAST_MARKER" ]; then
      echo "⬇️  រកឃើញ Backup ថ្មី: ${FILENAME} — កំពុងទាញយក..."
      if curl -sf -H "x-sync-token: ${BACKUP_SYNC_SECRET}" "${AWS_API_URL%/}/api/backup/download/${FILENAME}" -o "$TMP_FILE"; then
        ACTUAL_SHA=$(sha256sum "$TMP_FILE" | awk '{print $1}')
        if [ "$ACTUAL_SHA" = "$SHA256" ]; then
          echo "🗄️  SHA-256 ត្រឹមត្រូវ — កំពុង Restore ចូល ${PGDATABASE} ..."
          psql -v ON_ERROR_STOP=1 -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" -c "DROP SCHEMA IF EXISTS pgboss, public CASCADE; CREATE SCHEMA public;" >/dev/null
          if gunzip -c "$TMP_FILE" | psql -h "$PGHOST" -U "$PGUSER" -d "$PGDATABASE" >/dev/null; then
            printf '%s' "$CURRENT_MARKER" > "$STATE_FILE"
            echo "✅ Restore ជោគជ័យ: ${FILENAME}"
          else
            echo "❌ Restore បរាជ័យសម្រាប់ ${FILENAME}"
          fi
        else
          echo "❌ SHA-256 មិនត្រូវគ្នា (expected=${SHA256}, got=${ACTUAL_SHA}) — រំលង"
        fi
        rm -f "$TMP_FILE"
      else
        echo "⚠️ ទាញយក ${FILENAME} បរាជ័យ"
      fi
    fi
  fi

  sleep "$SYNC_INTERVAL_SECONDS"
done
