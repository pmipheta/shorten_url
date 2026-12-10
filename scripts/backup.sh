#!/usr/bin/env bash
set -euo pipefail

# ที่อยู่โปรเจกต์บน VPS (แก้ให้ตรงกับที่ clone จริง)
APP_DIR="${APP_DIR:-/opt/shorten_url}"
BACKUP_DIR="${BACKUP_DIR:-/opt/backups/shorten_url}"
KEEP_DAYS="${KEEP_DAYS:-7}"

cd "$APP_DIR"
mkdir -p "$BACKUP_DIR"

# โหลดค่าจาก .env (POSTGRES_USER, POSTGRES_DB)
set -a
# shellcheck disable=SC1091
. ./.env
set +a

STAMP="$(date +%F-%H%M%S)"
FILE="$BACKUP_DIR/db-$STAMP.sql.gz"

docker compose exec -T db pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  | gzip > "$FILE"

# ลบ backup ที่เก่ากว่า KEEP_DAYS วัน
find "$BACKUP_DIR" -name 'db-*.sql.gz' -mtime +"$KEEP_DAYS" -delete

echo "[$(date '+%F %T')] backup ok -> $FILE ($(du -h "$FILE" | cut -f1))"

# -----------------------------------------------------------------
# (แนะนำ) ส่งออกไปเก็บที่อื่นด้วย rclone
#   1) ติดตั้ง: curl https://rclone.org/install.sh | sudo bash
#   2) ตั้งค่า: rclone config
#   3) เปิดใช้บรรทัดล่างนี้
# -----------------------------------------------------------------
# rclone copy "$FILE" remote:shorten-url-backups
