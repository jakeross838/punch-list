#!/usr/bin/env bash
# Rehearses the import on a fresh local Postgres with a made up list: the loader, then changes made
# in the app, then the loader and the update with a later list, and checks what each item has and
# what its history says. Then the update again: nothing more changes.
#   npm run test:import
set -euo pipefail
cd "$(dirname "$0")/.."

as_pg() { runuser -u postgres -- "$@"; }
DB="punch_import_$(date +%s)_$$"
JOB=00000000-0000-4000-8000-0000000000b1
ME=00000000-0000-4000-8000-0000000000a1
T=supabase/test/import
as_pg createdb "$DB"
trap 'as_pg dropdb --if-exists "$DB" >/dev/null 2>&1 || true' EXIT
run() { as_pg psql -X -q -v ON_ERROR_STOP=1 -d "$DB" < "$1"; }
# A file into the holding table, in base64, the way the tools read it.
put() {
  { printf "delete from public.import_mailbox where box = '%s';\ninsert into public.import_mailbox (box, part, body) values ('%s', %s, '" "$1" "$1" "$2"; base64 -w0 "$3"; printf "');\n"; } | as_pg psql -X -q -v ON_ERROR_STOP=1 -d "$DB"
}
tool() { as_pg psql -X -q -t -A -v ON_ERROR_STOP=1 -d "$DB" -v job="$JOB" -v me="$ME" -v trade_names='{}' -v base_part=22 -f "$1" 2>/dev/null; }
want() { if ! grep -qF -- "$2" <<< "$1"; then echo "FAIL: expected $2 in $1"; exit 1; fi; }

run supabase/test/local-stub.sql
for f in supabase/migrations/*.sql; do run "$f" 2>/dev/null; done
run "$T/setup.sql"

# The first load.
put mapped 0 "$T/earlier.json"
loaded=$(tool tools/load-import.sql)
want "$loaded" '"items_added": 13'
checked=$(tool tools/check-import.sql)
want "$checked" '"missing": 0'
want "$checked" '"readiness": 0'
want "$checked" '"status": 0'

# People use the app. Then Buildertrend's list is read again.
run "$T/in-the-app.sql"
put raw 22 "$T/earlier.json"
put mapped 0 "$T/later.json"
loaded=$(tool tools/load-import.sql)
want "$loaded" '"items_added": 1'
updated=$(tool tools/update-import.sql)
want "$updated" '"items_changed": 8'
want "$updated" '"kept_as_changed_in_the_app": {"ready": "2", "status": "13"}'
want "$updated" '"no_longer_on_the_list": 1'
want "$updated" '"no_longer_on_the_list_numbers": "7"'
want "$updated" '"on_the_list_and_not_on_the_job": 0'
run "$T/checks.sql"

# What still differs from the list is what the app changed, and only that.
checked=$(tool tools/check-import.sql)
want "$checked" '"readiness_numbers": "2"'
want "$checked" '"status_numbers": "13"'
want "$checked" '"title": 1'
want "$checked" '"missing": 0'

# A second run changes nothing, and neither does the loader.
again=$(tool tools/update-import.sql)
want "$again" '"items_changed": 0'
want "$again" '"history_lines": 0'
loaded=$(tool tools/load-import.sql)
want "$loaded" '"items_added": 0'
run "$T/checks.sql"
echo "The import rehearsal passed: the load, the update, what the app changed is kept, and a second run changes nothing."
