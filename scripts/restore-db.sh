#!/bin/bash
# scripts/restore-db.sh — restore a dump made by backup-db.sh.
# Usage: ./scripts/restore-db.sh backups/scheduler-20260710-120000.sql.gz
set -euo pipefail

FILE="${1:?Usage: restore-db.sh <path-to-dump.sql.gz>}"

echo "This will DROP and recreate all data in the 'scheduler' database."
read -p "Type 'yes' to continue: " CONFIRM
[ "$CONFIRM" = "yes" ] || { echo "Aborted."; exit 1; }

gunzip -c "$FILE" | docker compose exec -T postgres psql -U scheduler -d scheduler
echo "Restore complete."
