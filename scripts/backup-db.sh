#!/usr/bin/env bash
#
# Backup PostgreSQL (Docker Compose) ជា .sql.gz
#
# ការប្រើប្រាស់:
#   ./scripts/backup-db.sh
#
# អថេរ (ស្រេចចិត្ត):
#   BACKUP_DIR              ថតរក្សាទុក (default: ./backups)
#   BACKUP_RETENTION_DAYS   លុប backup ចាស់ជាង N ថ្ងៃ (default: 7)
#   POSTGRES_USER / POSTGRES_DB / POSTGRES_SERVICE
#   S3_BUCKET + S3_ENDPOINT  បើមាន aws CLI នឹង upload ទៅ S3/R2
#
# Cron ប្រចាំថ្ងៃ ម៉ោង 02:00:
#   0 2 * * * cd /path/to/Telegram_bot_NIKA && ./scripts/backup-db.sh >> backups/backup.log 2>&1
#
# ការស្ដារឡើងវិញ (សូមប្រុងប្រយ័ត្ន — វានឹងសម្អាត object ចាស់):
#   gunzip -c backups/nika_vip_bot_db-YYYYmmdd-HHMMSS.sql.gz \
#     | docker compose exec -T postgres psql -U postgres -d nika_vip_bot_db
#
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-7}"
DB_USER="${POSTGRES_USER:-postgres}"
DB_NAME="${POSTGRES_DB:-nika_vip_bot_db}"
SERVICE="${POSTGRES_SERVICE:-postgres}"

mkdir -p "$BACKUP_DIR"

STAMP="$(date +%Y%m%d-%H%M%S)"
FILE="$BACKUP_DIR/${DB_NAME}-${STAMP}.sql.gz"

echo "📦 កំពុង backup database '${DB_NAME}' ..."

if ! docker compose exec -T "$SERVICE" pg_dump -U "$DB_USER" --clean --if-exists --no-owner "$DB_NAME" \
  | gzip -9 > "$FILE"; then
  echo "❌ backup បរាជ័យ" >&2
  rm -f "$FILE"
  exit 1
fi

if [ ! -s "$FILE" ]; then
  echo "❌ backup បរាជ័យ: ឯកសារទទេ" >&2
  rm -f "$FILE"
  exit 1
fi

echo "✅ បានរក្សាទុក: $FILE ($(du -h "$FILE" | cut -f1))"

# ☁️ Upload ទៅ S3/R2 (ស្រេចចិត្ត)
if [ -n "${S3_BUCKET:-}" ] && command -v aws >/dev/null 2>&1; then
  KEY="db-backups/$(basename "$FILE")"
  if [ -n "${S3_ENDPOINT:-}" ]; then
    aws s3 cp "$FILE" "s3://${S3_BUCKET}/${KEY}" --endpoint-url "$S3_ENDPOINT" >/dev/null
  else
    aws s3 cp "$FILE" "s3://${S3_BUCKET}/${KEY}" >/dev/null
  fi
  echo "☁️  បាន upload ទៅ s3://${S3_BUCKET}/${KEY}"
fi

# 🗑️ លុប backup ចាស់លើសកំណត់
find "$BACKUP_DIR" -maxdepth 1 -name "${DB_NAME}-*.sql.gz" -type f -mtime +"$RETENTION_DAYS" \
  -print -delete | sed 's/^/🗑️  លុប backup ចាស់: /'

echo "🎉 បញ្ចប់"
