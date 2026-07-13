#!/bin/bash
# scripts/backup-db.sh — example dump of the dev/app Postgres database.
#
# P2.5 originally targeted moving to the company's production VM layout
# (VM1 app / VM2 DB with streaming replica to VM3), which already gives
# real disaster recovery — that infrastructure doesn't exist in this local
# sandbox, so there is nothing to "migrate" here. This script is the one
# practical piece of P2.5 that still applies locally: a simple backup you
# can run by hand or on a cron until the app is deployed onto real infra.
#
# Usage: ./scripts/backup-db.sh [output-dir]   (default: ./backups)
set -euo pipefail

OUT_DIR="${1:-$(dirname "$0")/../backups}"
mkdir -p "$OUT_DIR"

STAMP=$(date +%Y%m%d-%H%M%S)
FILE="$OUT_DIR/scheduler-$STAMP.sql.gz"

docker compose exec -T postgres pg_dump -U scheduler -d scheduler | gzip > "$FILE"
echo "Backup written to $FILE"

# Keep the last 14 backups, delete anything older
ls -1t "$OUT_DIR"/scheduler-*.sql.gz 2>/dev/null | tail -n +15 | xargs -r rm --
