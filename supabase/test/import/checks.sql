-- After the loader and the update with the later list: what each item has, and what its history says.
-- Any failed check stops the run.
do $$
declare
  j uuid := '00000000-0000-4000-8000-0000000000b1';
  pat uuid := '00000000-0000-4000-8000-0000000000a1';
  dana uuid := '00000000-0000-4000-8000-0000000000a2';
  r record;
  n integer;
begin
  select count(*) into n from public.items where job_id = j and bt_external_id is not null;
  if n <> 14 then raise exception 'FAIL: % items from the list on the job, not 14', n; end if;

  -- The list changed it and nobody had: the job has the list's.
  select * into r from public.items where job_id = j and bt_external_id = 'a-ready';
  if not r.ready or r.waiting_on <> '{}' or r.ready_by is not null then raise exception 'FAIL: an item the list made ready is not ready'; end if;
  select * into r from public.items where job_id = j and bt_external_id = 'k-date';
  if r.ready or r.waiting_on <> '{Supplier}' or r.ready_by <> date '2026-11-18' then raise exception 'FAIL: a new Ready By did not come over'; end if;
  select * into r from public.items where job_id = j and bt_external_id = 'd-complete';
  if r.status <> 'complete' or r.completed_by <> pat or r.completed_at <> timestamptz '2026-11-13T17:11:27.44Z' or r.marked_done_at is not null then
    raise exception 'FAIL: an item completed in Buildertrend is not complete, by the builder, when Buildertrend says';
  end if;
  select * into r from public.items where job_id = j and bt_external_id = 'e-done';
  if r.status <> 'open' or r.marked_done_at <> timestamptz '2026-11-11T14:02:32.12Z' then raise exception 'FAIL: work a company marked done is not open and to check'; end if;
  select * into r from public.items where job_id = j and bt_external_id = 'm-undone';
  if r.status <> 'open' or r.marked_done_at is not null then raise exception 'FAIL: work no longer marked done still is'; end if;
  select * into r from public.items where job_id = j and bt_external_id = 'j-reopened';
  if r.status <> 'open' or r.completed_at is not null or r.completed_by is not null or r.ready or r.waiting_on <> '{Owner}' then
    raise exception 'FAIL: an item opened again in Buildertrend is not open and waiting';
  end if;
  select i.*, l.label as place, c.name as company, t.name as trade into r
    from public.items i left join public.locations l on l.id = i.location_id left join public.companies c on c.id = i.company_id left join public.trades t on t.id = i.trade_id
   where i.job_id = j and i.bt_external_id = 'i-moved';
  if r.place <> 'Garage 003' or r.company <> 'Triple H Painting' or r.trade <> 'Painting' or r.title <> 'Install ceiling fan' or r.description <> 'In the garage now.'
     or r.hours <> 8 or not r.priority or r.kind <> 'added_scope' or r.po_or_co <> 'CO-7' or not r.bought_out then
    raise exception 'FAIL: an item the list moved and reworded did not follow: % % % % % % % % %', r.place, r.company, r.trade, r.title, r.hours, r.priority, r.kind, r.po_or_co, r.bought_out;
  end if;
  select * into r from public.items where job_id = j and bt_external_id = 'l-action';
  if r.assigned_to <> dana or r.company_id is not null then raise exception 'FAIL: an Action Item did not go to the person it is assigned to now'; end if;

  -- Someone changed it in the app: the app's is kept, whatever the list says now.
  select * into r from public.items where job_id = j and bt_external_id = 'b-both';
  if r.ready or r.waiting_on <> '{Owner}' or r.ready_by <> date '2026-12-01' then raise exception 'FAIL: what someone set in the app was overwritten'; end if;
  select * into r from public.items where job_id = j and bt_external_id = 'n-removed';
  if r.status <> 'removed' then raise exception 'FAIL: an item removed in the app came back'; end if;
  select * into r from public.items where job_id = j and bt_external_id = 'c-same';
  if r.status <> 'complete' or r.completed_by <> dana then raise exception 'FAIL: an item completed in the app is no longer the app''s'; end if;
  select * into r from public.items where job_id = j and bt_external_id = 'f-app-only';
  if r.title <> 'Install outlet covers and plates' then raise exception 'FAIL: a title typed in the app was overwritten'; end if;

  -- No longer on the list: left as it is. New on the list: added by the loader.
  select * into r from public.items where job_id = j and bt_external_id = 'g-gone';
  if r.status <> 'open' or r.title <> 'Install under cabinet lights' then raise exception 'FAIL: an item no longer on the list was changed'; end if;
  select i.*, l.label as place into r from public.items i left join public.locations l on l.id = i.location_id where i.job_id = j and i.bt_external_id = 'h-new';
  if r.place <> 'Site' or r.ready or r.ready_by <> date '2026-11-20' or not r.priority or r.source <> 'import' or r.number <> 14 then raise exception 'FAIL: the new item is not there as the list has it'; end if;

  -- History: what the update changed reads as brought in, by nobody; what Dana did is Dana's.
  select count(*) into n from public.item_history h join public.items i on i.id = h.item_id
   where i.job_id = j and i.bt_external_id in ('a-ready', 'k-date', 'd-complete', 'e-done', 'm-undone', 'j-reopened', 'i-moved', 'l-action')
     and h.field <> 'created' and (h.source <> 'import' or h.person_id is not null);
  if n <> 0 then raise exception 'FAIL: % changes the update made are not marked as brought in', n; end if;
  select count(*) into n from public.item_history h join public.items i on i.id = h.item_id
   where i.job_id = j and i.bt_external_id = 'a-ready' and h.field in ('ready', 'waiting_on', 'ready_by') and h.source = 'import';
  if n <> 3 then raise exception 'FAIL: an item made ready has % lines in its history for it, not 3', n; end if;
  select count(*) into n from public.item_history h join public.items i on i.id = h.item_id
   where i.job_id = j and i.bt_external_id in ('b-both', 'c-same', 'f-app-only', 'n-removed') and h.field <> 'created' and (h.source <> 'app' or h.person_id is distinct from dana);
  if n <> 0 then raise exception 'FAIL: % changes made in the app no longer read as Dana''s', n; end if;
  select count(*) into n from public.item_history h join public.items i on i.id = h.item_id where i.job_id = j and i.bt_external_id = 'g-gone' and h.field <> 'created';
  if n <> 0 then raise exception 'FAIL: an item no longer on the list has changes in its history'; end if;
end $$;
