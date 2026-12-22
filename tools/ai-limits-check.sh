#!/usr/bin/env bash
# Sixty questions to Claude at the same moment, against an allowance with room for ten: exactly ten
# may go. Then the same against the whole app's cap, from two companies at once.
#   npm run test:ai-limits
set -euo pipefail
cd "$(dirname "$0")/.."
as_pg() { runuser -u postgres -- "$@"; }
DB="punch_limits_$$"
as_pg createdb "$DB"
trap 'as_pg dropdb --if-exists --force "$DB" >/dev/null 2>&1 || true' EXIT
q() { as_pg psql -X -q -t -A -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
q < supabase/test/local-stub.sql
for f in supabase/migrations/*.sql; do q < "$f" >/dev/null 2>&1; done
q -c "insert into public.orgs (id, name) values ('a', 'A Homes'), ('b', 'B Homes');
insert into public.people (org, email, name, role, sees) values ('a', 'a@a.example', 'A', 'admin', 'all'), ('b', 'b@b.example', 'B', 'admin', 'all');
insert into public.ai_consents (person_id, org, version) select id, org, 1 from public.people;
insert into public.ai_limits values ('a', 100), ('b', 100); update public.platform_settings set person_per_minute = 1000;"
ask() { as_pg psql -X -q -t -A -d "$DB" -c "select public.ai_begin('$1', (select id from public.people where org = '$1'), 'fill-in', 10) ->> 'ok'"; }
for _ in $(seq 60); do ask a & done | sort | uniq -c > /tmp/limits-a.txt
wait
went=$(awk '$2=="true"{print $1}' /tmp/limits-a.txt)
[ "$went" = 10 ] || { echo "FAIL: $went of 60 went, not 10"; exit 1; }
echo "ok   60 at once, room for 10: 10 went"
q -c "delete from public.ai_holds; update public.platform_settings set ai_month_cents = 50;"
for _ in $(seq 20); do ask a & ask b & done | sort | uniq -c > /tmp/limits-b.txt
wait
went=$(awk '$2=="true"{print $1}' /tmp/limits-b.txt)
[ "$went" = 5 ] || { echo "FAIL: $went went past the app's cap, not 5"; exit 1; }
echo "ok   40 at once from two companies, room for 5 in the whole app: 5 went"
