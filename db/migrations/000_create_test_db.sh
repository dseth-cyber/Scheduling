#!/bin/bash
# 000_create_test_db.sh — provisions a separate `scheduler_test` database with
# the same schema, so golden tests (test/helpers-pg.js) never TRUNCATE the
# dev/app database. Only runs on first init of an empty Postgres data dir,
# same as the .sql files alongside it.
set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname postgres \
  -c "CREATE DATABASE scheduler_test;"

for f in /docker-entrypoint-initdb.d/*.sql; do
  psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname scheduler_test -f "$f"
done
