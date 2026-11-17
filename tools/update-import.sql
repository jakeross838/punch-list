-- Brings a job that was loaded from a list (`tools/load-import.sql`) up to date with a later read of
-- the same list. It is given two lists in the app's shape: the one the job was last brought in line
-- with, and the list as it is now. For every item on both, and for each thing about it, it weighs
-- three values: what the earlier list said, what the list says now, and what the job has.
--
--   The list changed it, and the job still has what the earlier list said: the job takes the list's.
--   Someone changed it in the app since: the app's is kept, and the item is named in what comes back.
--   The list did not change it: nothing happens, whatever the job has.
--
-- So nothing anyone did in the app is overwritten, and a second run changes nothing. Adding is not
-- its job: run the loader with the later list first, which adds what is not on the job yet. An item
-- that is no longer on the list is left as it is, and named in what comes back. Nothing is changed in
-- Buildertrend.
--
-- Things about an item that only mean something together are weighed together: Ready, Waiting On and
-- Ready By; open, done by its company and complete; the type and its order number.
--
-- Every change is in the item's history like any other change, marked as brought in, so Updates
-- reads "Buildertrend" and not "Someone".
--
-- The lists come from the temporary import mailbox (`setup.md`, Fish from Buildertrend): the later
-- one where the loader reads it, the earlier one in the raw box. The function is in pg_temp: it is
-- gone when the session ends.
--
--   psql -v job=<job id> -v me=<person id> -v base_part=<n> -f tools/update-import.sql
--
--   job         the job in the app
--   me          someone at the builder: who completed what the list now says is complete, and who
--               an Action Item goes to when nobody it is assigned to in Buildertrend is in the app
--   base_part   the part of the mailbox's raw box that holds the earlier list, in base64

create function pg_temp.update_import(p_job uuid, p_me uuid, p_base jsonb, p_next jsonb) returns jsonb
language plpgsql as $update$
declare
  v_org text;
  v_n integer;
  v_names text;
  v_out jsonb := '{}'::jsonb;
  v_kept jsonb := '{}'::jsonb;
  g text;
begin
  if p_base is null or jsonb_typeof(p_base -> 'items') <> 'array' then
    raise exception 'There is no earlier list to compare with';
  end if;
  if p_next is null or jsonb_typeof(p_next -> 'items') <> 'array' then
    raise exception 'There is no list to bring the job up to date with';
  end if;
  select j.org into v_org from public.jobs j where j.id = p_job;
  if v_org is null then
    raise exception 'That job is not in the app';
  end if;
  if not exists (select 1 from public.people p where p.id = p_me and p.org = v_org and p.active) then
    raise exception 'That person is not at the job''s company';
  end if;

  -- Every item on both lists and on the job, taken once before anything changes: what the job has,
  -- and for each thing whether the list moved it and whether the job still has what the earlier list
  -- said. The list's words are compared as the loader wrote them.
  drop table if exists import_plan;
  create temporary table import_plan on commit drop as
  with lists as (
    select b.v as base, n.v as next
      from jsonb_array_elements(p_next -> 'items') as n(v)
      join jsonb_array_elements(p_base -> 'items') as b(v) on b.v ->> 'btExternalId' = n.v ->> 'btExternalId'
  ), seen as (
    select x.id, x.number, w.base, w.next,
           x.title, x.description, lower(coalesce(l.label, '')) as place, lower(coalesce(c.name, '')) as company,
           x.kind, coalesce(x.po_or_co, '') as po, x.ready, x.waiting_on, x.ready_by, x.status, x.marked_done_at,
           x.hours, x.priority, x.assigned_to,
           -- Who an Action Item goes to, as the loader works it out, for each list.
           wb.person as base_person, wn.person as next_person
      from lists w
      join public.items x on x.job_id = p_job and x.bt_external_id = w.next ->> 'btExternalId'
      left join public.locations l on l.id = x.location_id
      left join public.companies c on c.id = x.company_id
      cross join lateral (
        select case when (w.base ->> 'actionItem')::boolean
                     and not exists (select 1 from public.companies k where k.org = v_org and lower(k.name) = lower(w.base ->> 'companyName'))
               then coalesce(
                 (select p.id from public.people p
                    join jsonb_array_elements_text(w.base -> 'assignedTo') with ordinality as a(name, ord) on lower(a.name) = lower(p.name)
                   where p.org = v_org and p.active order by a.ord limit 1),
                 p_me) end as person
      ) wb
      cross join lateral (
        select case when (w.next ->> 'actionItem')::boolean
                     and not exists (select 1 from public.companies k where k.org = v_org and lower(k.name) = lower(w.next ->> 'companyName'))
               then coalesce(
                 (select p.id from public.people p
                    join jsonb_array_elements_text(w.next -> 'assignedTo') with ordinality as a(name, ord) on lower(a.name) = lower(p.name)
                   where p.org = v_org and p.active order by a.ord limit 1),
                 p_me) end as person
      ) wn
  ), weighed as (
    select s.*,
      -- moved: the list says something else now. free: the job still has what the earlier list said.
      -- same: the job already has what the list says now.
      (s.next ->> 'title') is distinct from (s.base ->> 'title') as title_moved,
      s.title = (s.base ->> 'title') as title_free,
      s.title = (s.next ->> 'title') as title_same,

      coalesce(s.next ->> 'description', '') is distinct from coalesce(s.base ->> 'description', '') as description_moved,
      s.description = coalesce(s.base ->> 'description', '') as description_free,
      s.description = coalesce(s.next ->> 'description', '') as description_same,

      lower(coalesce(s.next ->> 'locationLabel', '')) is distinct from lower(coalesce(s.base ->> 'locationLabel', '')) as place_moved,
      s.place = lower(coalesce(s.base ->> 'locationLabel', '')) as place_free,
      s.place = lower(coalesce(s.next ->> 'locationLabel', '')) as place_same,

      lower(coalesce(s.next ->> 'companyName', '')) is distinct from lower(coalesce(s.base ->> 'companyName', '')) as company_moved,
      s.company = lower(coalesce(s.base ->> 'companyName', '')) as company_free,
      s.company = lower(coalesce(s.next ->> 'companyName', '')) as company_same,

      (s.next ->> 'kind', coalesce(s.next ->> 'poOrCo', '')) is distinct from (s.base ->> 'kind', coalesce(s.base ->> 'poOrCo', '')) as order_moved,
      (s.kind, s.po) is not distinct from (s.base ->> 'kind', coalesce(s.base ->> 'poOrCo', '')) as order_free,
      (s.kind, s.po) is not distinct from (s.next ->> 'kind', coalesce(s.next ->> 'poOrCo', '')) as order_same,

      ((s.next ->> 'ready')::boolean, array(select jsonb_array_elements_text(s.next -> 'waitingOn')), (s.next ->> 'readyBy')::date)
        is distinct from ((s.base ->> 'ready')::boolean, array(select jsonb_array_elements_text(s.base -> 'waitingOn')), (s.base ->> 'readyBy')::date) as ready_moved,
      (s.ready, s.waiting_on, s.ready_by)
        is not distinct from ((s.base ->> 'ready')::boolean, array(select jsonb_array_elements_text(s.base -> 'waitingOn')), (s.base ->> 'readyBy')::date) as ready_free,
      (s.ready, s.waiting_on, s.ready_by)
        is not distinct from ((s.next ->> 'ready')::boolean, array(select jsonb_array_elements_text(s.next -> 'waitingOn')), (s.next ->> 'readyBy')::date) as ready_same,

      -- Open, done by its company (open, with the time it was marked done) or complete. When it was
      -- completed is not weighed: the database keeps the first time an item was completed.
      (s.next ->> 'status', (s.next ->> 'markedDoneAt')::timestamptz) is distinct from (s.base ->> 'status', (s.base ->> 'markedDoneAt')::timestamptz) as status_moved,
      (s.status, s.marked_done_at) is not distinct from (s.base ->> 'status', (s.base ->> 'markedDoneAt')::timestamptz) as status_free,
      (s.status, s.marked_done_at) is not distinct from (s.next ->> 'status', (s.next ->> 'markedDoneAt')::timestamptz) as status_same,

      (s.next ->> 'hours')::numeric is distinct from (s.base ->> 'hours')::numeric as hours_moved,
      s.hours is not distinct from (s.base ->> 'hours')::numeric as hours_free,
      s.hours is not distinct from (s.next ->> 'hours')::numeric as hours_same,

      coalesce((s.next ->> 'priority')::boolean, false) is distinct from coalesce((s.base ->> 'priority')::boolean, false) as priority_moved,
      s.priority = coalesce((s.base ->> 'priority')::boolean, false) as priority_free,
      s.priority = coalesce((s.next ->> 'priority')::boolean, false) as priority_same,

      s.next_person is distinct from s.base_person as assigned_moved,
      s.assigned_to is not distinct from s.base_person as assigned_free,
      s.assigned_to is not distinct from s.next_person as assigned_same
    from seen s
  )
  select w.id, w.number, w.next, w.next_person,
         w.title_moved and w.title_free and not w.title_same as title_do,
         w.title_moved and not w.title_free and not w.title_same as title_kept,
         w.description_moved and w.description_free and not w.description_same as description_do,
         w.description_moved and not w.description_free and not w.description_same as description_kept,
         w.place_moved and w.place_free and not w.place_same as place_do,
         w.place_moved and not w.place_free and not w.place_same as place_kept,
         w.company_moved and w.company_free and not w.company_same as company_do,
         w.company_moved and not w.company_free and not w.company_same as company_kept,
         w.order_moved and w.order_free and not w.order_same as order_do,
         w.order_moved and not w.order_free and not w.order_same as order_kept,
         w.ready_moved and w.ready_free and not w.ready_same as ready_do,
         w.ready_moved and not w.ready_free and not w.ready_same as ready_kept,
         w.status_moved and w.status_free and not w.status_same as status_do,
         w.status_moved and not w.status_free and not w.status_same as status_kept,
         w.hours_moved and w.hours_free and not w.hours_same as hours_do,
         w.hours_moved and not w.hours_free and not w.hours_same as hours_kept,
         w.priority_moved and w.priority_free and not w.priority_same as priority_do,
         w.priority_moved and not w.priority_free and not w.priority_same as priority_kept,
         w.assigned_moved and w.assigned_free and not w.assigned_same as assigned_do,
         w.assigned_moved and not w.assigned_free and not w.assigned_same as assigned_kept
    from weighed w;

  -- A place or a company the list now names has to be on the job already: the loader puts them there.
  select string_agg(distinct p.next ->> 'locationLabel', ', ') into v_names
    from import_plan p
   where p.place_do and not exists (select 1 from public.locations l where l.job_id = p_job and lower(l.label) = lower(p.next ->> 'locationLabel'));
  if v_names is not null then
    raise exception 'These locations are not on the job yet; run the loader first: %', v_names;
  end if;
  select string_agg(distinct p.next ->> 'companyName', ', ') into v_names
    from import_plan p
   where p.company_do and p.next ->> 'companyName' is not null
     and not exists (select 1 from public.companies c where c.org = v_org and lower(c.name) = lower(p.next ->> 'companyName'));
  if v_names is not null then
    raise exception 'These companies are not in the app yet; run the loader first: %', v_names;
  end if;

  -- One change to each item, so its history has one line for each thing that changed.
  update public.items x set
    title = case when p.title_do then p.next ->> 'title' else x.title end,
    description = case when p.description_do then coalesce(p.next ->> 'description', '') else x.description end,
    location_id = case when p.place_do
      then (select l.id from public.locations l where l.job_id = p_job and lower(l.label) = lower(p.next ->> 'locationLabel'))
      else x.location_id end,
    company_id = case when p.company_do
      then (select c.id from public.companies c where c.org = v_org and lower(c.name) = lower(p.next ->> 'companyName'))
      else x.company_id end,
    -- The trade is the list's; the database keeps it only where the company is on the job under it.
    trade_id = case when p.company_do
      then (select t.id from public.trades t where t.org = v_org and lower(t.name) = lower(p.next ->> 'tradeName'))
      else x.trade_id end,
    kind = case when p.order_do then p.next ->> 'kind' else x.kind end,
    po_or_co = case when p.order_do then p.next ->> 'poOrCo' else x.po_or_co end,
    ready = case when p.ready_do then (p.next ->> 'ready')::boolean else x.ready end,
    waiting_on = case when p.ready_do then array(select jsonb_array_elements_text(p.next -> 'waitingOn')) else x.waiting_on end,
    ready_by = case when p.ready_do then (p.next ->> 'readyBy')::date else x.ready_by end,
    -- What is complete now was completed by the builder, when Buildertrend says; work its own company
    -- marked done stays open, to check.
    status = case when p.status_do then p.next ->> 'status' else x.status end,
    completed_by = case when p.status_do then (case when p.next ->> 'status' = 'complete' then p_me end) else x.completed_by end,
    completed_at = case when p.status_do
      then (case when p.next ->> 'status' = 'complete' then coalesce((p.next ->> 'completedAt')::timestamptz, now()) end)
      else x.completed_at end,
    marked_done_at = case when p.status_do then (p.next ->> 'markedDoneAt')::timestamptz else x.marked_done_at end,
    hours = case when p.hours_do then (p.next ->> 'hours')::numeric else x.hours end,
    priority = case when p.priority_do then coalesce((p.next ->> 'priority')::boolean, false) else x.priority end,
    assigned_to = case when p.assigned_do then p.next_person else x.assigned_to end
  from import_plan p
  where x.id = p.id
    and (p.title_do or p.description_do or p.place_do or p.company_do or p.order_do or p.ready_do or p.status_do or p.hours_do or p.priority_do or p.assigned_do);
  get diagnostics v_n = row_count;
  v_out := v_out || jsonb_build_object('items_changed', v_n);

  -- The database wrote each change into the item's history as it does for anyone. Nobody in the app
  -- made these: they are marked as brought in.
  update public.item_history h set source = 'import'
   where h.job_id = p_job and h.person_id is null and h.source = 'app' and h.field <> 'created' and h.at >= now()
     and h.item_id in (
       select p.id from import_plan p
        where p.title_do or p.description_do or p.place_do or p.company_do or p.order_do or p.ready_do or p.status_do or p.hours_do or p.priority_do or p.assigned_do
     );
  get diagnostics v_n = row_count;
  v_out := v_out || jsonb_build_object('history_lines', v_n);

  -- How many items each thing changed on, and the numbers of the items where the app's was kept.
  foreach g in array array['title', 'description', 'place', 'company', 'order', 'ready', 'status', 'hours', 'priority', 'assigned'] loop
    execute format('select count(*) from import_plan where %I', g || '_do') into v_n;
    v_out := v_out || jsonb_build_object(g, v_n);
    execute format('select count(*), string_agg(number::text, '', '' order by number) from import_plan where %I', g || '_kept') into v_n, v_names;
    if v_n > 0 then
      v_kept := v_kept || jsonb_build_object(g, v_names);
    end if;
  end loop;
  v_out := v_out || jsonb_build_object('kept_as_changed_in_the_app', v_kept);

  select count(*) into v_n from import_plan;
  v_out := v_out || jsonb_build_object('items_on_both_lists_and_the_job', v_n, 'items_in_the_list_now', jsonb_array_length(p_next -> 'items'));

  -- On the earlier list and the job, and not on the list any more: left as they are.
  select count(*), string_agg(x.number::text, ', ' order by x.number) into v_n, v_names
    from public.items x
   where x.job_id = p_job and x.bt_external_id is not null
     and exists (select 1 from jsonb_array_elements(p_base -> 'items') as b(v) where b.v ->> 'btExternalId' = x.bt_external_id)
     and not exists (select 1 from jsonb_array_elements(p_next -> 'items') as n(v) where n.v ->> 'btExternalId' = x.bt_external_id);
  v_out := v_out || jsonb_build_object('no_longer_on_the_list', v_n, 'no_longer_on_the_list_numbers', coalesce(v_names, ''));

  -- On the list now and not on the job: the loader's to add.
  select count(*) into v_n
    from jsonb_array_elements(p_next -> 'items') as n(v)
   where not exists (select 1 from public.items x where x.job_id = p_job and x.bt_external_id = n.v ->> 'btExternalId');
  v_out := v_out || jsonb_build_object('on_the_list_and_not_on_the_job', v_n);
  return v_out;
end
$update$;

select pg_temp.update_import(
  :'job'::uuid,
  :'me'::uuid,
  (select convert_from(decode(m.body, 'base64'), 'UTF8')::jsonb from public.import_mailbox m where m.box = 'raw' and m.part = :base_part),
  (select convert_from(decode(string_agg(m.body, '' order by m.part), 'base64'), 'UTF8')::jsonb from public.import_mailbox m where m.box = 'mapped')
) as updated;
