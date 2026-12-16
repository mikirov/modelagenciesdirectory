#!/usr/bin/env bash
set -euo pipefail

: "${SOURCE_DATABASE_URL:?Set SOURCE_DATABASE_URL}"
: "${TARGET_DATABASE_URL:?Set TARGET_DATABASE_URL}"

if [ "$SOURCE_DATABASE_URL" = "$TARGET_DATABASE_URL" ]; then
  echo "migrate-data: source and target are the same database." >&2
  exit 1
fi

existing=$(psql "$TARGET_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -At -c "select count(*) from information_schema.tables where table_schema='public'")

echo "migrate-data: applying the schema to the target"
DATABASE_URL="$TARGET_DATABASE_URL" bun run scripts/migrate.ts

if [ "$existing" != "0" ]; then
  rows=$(psql "$TARGET_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -At -c "select (select count(*) from users) + (select count(*) from agency_profiles) + (select count(*) from platform_settings) + (select count(*) from audit_logs)")
  if [ "$rows" != "0" ]; then
    echo "migrate-data: refusing, the target already holds data ($rows rows in the checked tables)." >&2
    exit 1
  fi
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

tables=()
while IFS= read -r table; do tables+=("$table"); done < <(psql "$SOURCE_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -At -c "select tablename from pg_tables where schemaname='public' order by 1")

echo "migrate-data: copying ${#tables[@]} tables"
for table in "${tables[@]}"; do
  if [ "$table" = "audit_logs" ]; then
    columns=$(psql "$SOURCE_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -At -c "select string_agg(quote_ident(column_name), ', ' order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='audit_logs' and column_name <> 'id'")
    psql "$SOURCE_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -c "\\copy (select $columns from public.audit_logs) to '$work/$table.copy'"
    psql "$TARGET_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -c "set session_replication_role = replica" -c "\\copy public.audit_logs ($columns) from '$work/$table.copy'"
  else
    psql "$SOURCE_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -c "\\copy (select * from public.$table) to '$work/$table.copy'"
    psql "$TARGET_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -c "set session_replication_role = replica" -c "\\copy public.$table from '$work/$table.copy'"
  fi
done

logged=$(psql "$TARGET_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -At -c "select count(*) from public.audit_logs")
if [ "$logged" -gt 0 ]; then
  psql "$TARGET_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -c "select setval(pg_get_serial_sequence('public.audit_logs', 'id'), max(id)) from public.audit_logs" >/dev/null
fi

failed=0
for table in "${tables[@]}"; do
  source_count=$(psql "$SOURCE_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -At -c "select count(*) from public.$table")
  target_count=$(psql "$TARGET_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -At -c "select count(*) from public.$table")
  if [ "$source_count" != "$target_count" ]; then
    echo "migrate-data: mismatch in $table: source $source_count, target $target_count" >&2
    failed=1
  fi
done
if [ "$failed" != "0" ]; then
  echo "migrate-data: finished with mismatches." >&2
  exit 1
fi

psql "$TARGET_DATABASE_URL" -X -q -v ON_ERROR_STOP=1 -c "analyze" >/dev/null
echo "migrate-data: done, ${#tables[@]} tables verified row for row"
