-- Compares a job's items with the list they came from (what `npm run import:buildertrend` wrote),
-- thing by thing, and says how many items differ on each and which. It only reads. After a load or
-- an update, every count is 0, but for what someone changed in the app since: those are the app's
-- own, and the update leaves them (`tools/update-import.sql`).
--
-- The list is the one in the temporary import mailbox, where the loader reads it (`setup.md`, Fish
-- from Buildertrend). The function is in pg_temp: it is gone when the session ends.
--
--   psql -v job=<job id> -f tools/check-import.sql

create function pg_temp.check_import(p_job uuid, p_list jsonb) returns jsonb
language sql as $check$
with list as (
  select p_list as v
), wanted as (
  select i.v as w from list, jsonb_array_elements(list.v -> 'items') as i(v)
), own_trade as (
  select lower(c.v ->> 'name') as company, c.v ->> 'tradeName' as trade from list, jsonb_array_elements(list.v -> 'companies') as c(v)
), pairs as (
  select w.w, x.id, x.number, x.title, x.description, l.label as place, c.name as company, t.name as trade, x.kind, x.po_or_co, x.bought_out,
         x.ready, x.waiting_on, x.ready_by, x.status, x.completed_at, x.marked_done_at, x.hours, x.priority, x.assigned_to
    from wanted w
    left join public.items x on x.job_id = p_job and x.bt_external_id = w.w ->> 'btExternalId'
    left join public.locations l on l.id = x.location_id
    left join public.companies c on c.id = x.company_id
    left join public.trades t on t.id = x.trade_id
), differs as (
  select p.number,
    p.id is null as missing,
    p.title is distinct from (p.w ->> 'title') as title,
    p.description is distinct from coalesce(p.w ->> 'description', '') as description,
    lower(p.place) is distinct from lower(p.w ->> 'locationLabel') as place,
    lower(p.company) is distinct from lower(p.w ->> 'companyName') as company,
    -- In the app the trade follows the company: an item is under its company's own trade.
    lower(p.trade) is distinct from lower(coalesce((select o.trade from own_trade o where o.company = lower(p.w ->> 'companyName')), p.w ->> 'tradeName')) as trade,
    (p.kind, p.po_or_co, p.bought_out) is distinct from (p.w ->> 'kind', p.w ->> 'poOrCo', (p.w ->> 'boughtOut')::boolean) as type_and_order,
    (p.ready, p.waiting_on, p.ready_by) is distinct from ((p.w ->> 'ready')::boolean, array(select jsonb_array_elements_text(p.w -> 'waitingOn')), (p.w ->> 'readyBy')::date) as readiness,
    (p.status, p.marked_done_at) is distinct from (p.w ->> 'status', (p.w ->> 'markedDoneAt')::timestamptz) as status,
    p.status = 'complete' and p.w ->> 'completedAt' is not null and p.completed_at is distinct from (p.w ->> 'completedAt')::timestamptz as completed_when,
    p.hours is distinct from (p.w ->> 'hours')::numeric as hours,
    p.priority is distinct from coalesce((p.w ->> 'priority')::boolean, false) as priority,
    (p.w ->> 'actionItem')::boolean is distinct from (p.assigned_to is not null and p.company is null) as action_item
  from pairs p
)
select jsonb_build_object(
  'items_in_the_list', (select count(*) from wanted),
  'items_on_the_job_from_a_list', (select count(*) from public.items x where x.job_id = p_job and x.bt_external_id is not null),
  'missing', count(*) filter (where missing),
  'title', count(*) filter (where title), 'description', count(*) filter (where description),
  'place', count(*) filter (where place), 'company', count(*) filter (where company), 'trade', count(*) filter (where trade),
  'type_and_order', count(*) filter (where type_and_order),
  'readiness', count(*) filter (where readiness), 'readiness_numbers', coalesce(string_agg(number::text, ', ' order by number) filter (where readiness), ''),
  'status', count(*) filter (where status), 'status_numbers', coalesce(string_agg(number::text, ', ' order by number) filter (where status), ''),
  'completed_when', count(*) filter (where completed_when),
  'hours', count(*) filter (where hours), 'priority', count(*) filter (where priority), 'action_item', count(*) filter (where action_item)
)
from differs;
$check$;

select pg_temp.check_import(
  :'job'::uuid,
  (select convert_from(decode(string_agg(m.body, '' order by m.part), 'base64'), 'UTF8')::jsonb from public.import_mailbox m where m.box = 'mapped')
) as checked;
