-- What the builder asked for after walking his own job (21 December 2026):
--
--   The company's own days for an item. Its page asks for them and for how long the work takes, and
--   an item is confirmed only with both. The days go when the item goes to another company.
--   Where an item's material is: ordered, with its tracking number and the day it is expected, or on
--   site, with a photo of it.
--   Damage: who is responsible, and what the back charge is made of. The amounts stay with the
--   builder: no company's page shows them.
--   Why an item is on the list (missed, done wrong, not to plan, warranty), to see what each
--   company keeps getting wrong.
--   For each job, what a month of supervision costs, which the back charge is figured from, and the
--   selections and specs Claude may name a product from.
--
-- Every column is on a table the phones already have, so what is synced does not change.

alter table public.items
  add column company_start date,
  add column company_end date,
  add column material jsonb,
  add column damage jsonb,
  add column reasons text[] not null default '{}',
  add constraint items_company_days check ((company_start is null) = (company_end is null) and (company_end is null or company_end >= company_start)),
  add constraint items_material_check check (material is null or (jsonb_typeof(material) = 'object' and coalesce(material ->> 'state', '') in ('ordered', 'on_site') and length(material::text) <= 2000)),
  add constraint items_damage_check check (damage is null or (jsonb_typeof(damage) = 'object' and length(damage::text) <= 4000)),
  add constraint items_reasons_check check (reasons <@ array['missed', 'wrong', 'plan', 'warranty'] and cardinality(reasons) <= 4);

alter table public.photos
  add column material boolean not null default false,
  add constraint photos_one_kind check (not (done and material));

alter table public.jobs
  add column supervision_month numeric,
  add column specs text not null default '',
  add constraint jobs_supervision_month_check check (supervision_month is null or (supervision_month >= 0 and supervision_month <= 1000000)),
  add constraint jobs_specs_length check (char_length(specs) <= 20000);
grant update (supervision_month, specs) on public.jobs to authenticated;

alter table public.job_activity drop constraint job_activity_kind_check;
alter table public.job_activity add constraint job_activity_kind_check check (kind in (
  'photo_added', 'photo_marked', 'photo_removed',
  'visit_added', 'visit_changed', 'visit_removed', 'visit_confirmed_by_company', 'visit_change_asked',
  'list_sent', 'list_undone',
  'location_added', 'location_renamed', 'location_removed', 'location_restored',
  'company_added', 'company_renamed', 'company_trade_changed', 'company_removed',
  'job_renamed', 'job_address_changed', 'job_closed', 'job_reopened',
  'team_added', 'team_changed', 'team_removed',
  'comment_added',
  'item_marked_done', 'plan_added', 'plan_removed',
  'item_confirmed', 'item_hours_given',
  'items_merged',
  'owner_item_added', 'owner_signed_off',
  'item_dates_given'
));

-- A material photo stays one, like a done photo.
create or replace function public.photos_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if (select i.job_id from public.items i where i.id = new.item_id) is distinct from new.job_id then
      raise exception 'The photo belongs to an item on a different job' using errcode = 'check_violation';
    end if;
    new.created_by := coalesce(public.current_person_id(), new.created_by);
    new.created_at := coalesce(new.created_at, now());
  else
    -- A photo stays with its item; only its marks, order, upload path and removed change, and a
    -- done photo stays one. Merging two items moves the photos to the one kept, on the same job.
    if not (coalesce(current_setting('punch.merging', true), '') = 'on'
            and (select i.job_id from public.items i where i.id = new.item_id) = old.job_id) then
      new.item_id := old.item_id;
    end if;
    new.job_id := old.job_id;
    new.width := old.width;
    new.height := old.height;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.done := old.done;
    new.material := old.material;
  end if;
  return new;
end $$;

create or replace function public.items_confirmation_follows() returns trigger
language plpgsql set search_path = public as $$
begin
  -- The days are the company's own: they do not go along to another one.
  if new.company_id is distinct from old.company_id
    and new.company_start is not distinct from old.company_start and new.company_end is not distinct from old.company_end then
    new.company_start := null;
    new.company_end := null;
  end if;
  if old.confirmed_at is not null and new.confirmed_at is not null
    and coalesce(current_setting('punch.from_company', true), '') <> '1'
    and (
      new.title is distinct from old.title or new.description is distinct from old.description
      or new.location_id is distinct from old.location_id or new.company_id is distinct from old.company_id
      or new.ready_by is distinct from old.ready_by or new.hours is distinct from old.hours
      or new.company_start is distinct from old.company_start or new.company_end is distinct from old.company_end
      or (new.status = 'open' and old.status <> 'open')
    )
  then
    new.confirmed_at := null;
  end if;
  return new;
end $$;

create or replace function public.trade_confirm(p_token text, p_item uuid, p_confirmed boolean, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare
  i public.items := public.trade_item(p_token, p_item);
  yes boolean := coalesce(p_confirmed, true);
begin
  if yes = (i.confirmed_at is not null) then
    return;
  end if;
  -- A yes comes with when and how long: that is what the builder plans around.
  if yes and (i.company_start is null or i.hours is null) then
    raise exception 'Say which days and how long it takes first' using errcode = 'insufficient_privilege';
  end if;
  perform set_config('punch.from_company', '1', true);
  update public.items set confirmed_at = case when yes then now() else null end where id = i.id;
  perform set_config('punch.from_company', '', true);
  if yes then
    insert into public.job_activity (org, job_id, item_id, person_id, kind, detail)
    values (i.org, i.job_id, i.id, null, 'item_confirmed', jsonb_build_object(
      'company_id', i.company_id, 'from_company', true, 'author_name', nullif(btrim(coalesce(p_name, '')), '')
    ));
  end if;
end $$;

create or replace function public.trade_page(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  l public.company_links;
begin
  select * into l from public.company_links where token = p_token and not revoked;
  if not found then
    return null;
  end if;
  -- Noted at most every ten minutes: the page asks again every minute it is open.
  update public.company_links set opened_at = now() where token = l.token and (opened_at is null or opened_at < now() - interval '10 minutes');
  return jsonb_build_object(
    'builder', (select o.name from public.orgs o where o.id = l.org),
    'org', l.org,
    'job', (select jsonb_build_object('name', j.name, 'address', j.address, 'closed', j.archived) from public.jobs j where j.id = l.job_id),
    'company', (select jsonb_build_object('id', c.id, 'name', c.name, 'language', c.language) from public.companies c where c.id = l.company_id),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'number', i.number, 'title', i.title, 'description', i.description,
        'location', lo.label, 'floor', lo.floor, 'kind', i.kind, 'ready', i.ready,
        'waiting_on', i.waiting_on, 'ready_by', i.ready_by, 'hours', i.hours, 'priority', i.priority,
        'po_or_co', i.po_or_co, 'checklist', i.checklist,
        'company_start', i.company_start, 'company_end', i.company_end,
        -- Where the material is, when the builder says: never what it cost or who it came from.
        'material', case when i.material is null then null else jsonb_build_object('state', i.material ->> 'state', 'what', i.material ->> 'what', 'expected', i.material ->> 'expected') end,
        'confirmed_at', i.confirmed_at, 'marked_done_at', i.marked_done_at,
        'waiting_for', coalesce((
          select jsonb_agg(jsonb_build_object('title', b.title, 'company', bc.name, 'location', bl.label) order by u.o)
          from unnest(i.waiting_on_items) with ordinality as u(w, o)
          join public.items b on b.id = u.w and b.status = 'open'
          left join public.companies bc on bc.id = b.company_id
          left join public.locations bl on bl.id = b.location_id
        ), '[]'::jsonb),
        'photos', coalesce((
          select jsonb_agg(jsonb_build_object('storage_path', p.storage_path, 'width', p.width, 'height', p.height, 'marks', p.marks, 'done', p.done, 'material', p.material) order by p.sort_order)
          from public.photos p where p.item_id = i.id and not p.removed and coalesce(p.storage_path, '') <> ''
        ), '[]'::jsonb),
        -- What finishing it frees up, for the order to do the work: every open item on the job that
        -- waits on it, down the chain, whoever does it, and their hours.
        'holds_up', (
          with recursive after(id) as (
            select w.id from public.items w
            where w.job_id = i.job_id and w.status = 'open' and w.id <> i.id and i.id = any(w.waiting_on_items)
            union
            select w.id from public.items w join after a on a.id = any(w.waiting_on_items)
            where w.job_id = i.job_id and w.status = 'open' and w.id <> i.id
          )
          select jsonb_build_object('items', count(*), 'hours', coalesce(sum(h.hours), 0))
          from after join public.items h on h.id = after.id
        )
      ) order by i.priority desc, lo.sort_order, i.number)
      from public.items i join public.locations lo on lo.id = i.location_id
      where i.job_id = l.job_id and i.company_id = l.company_id and i.status = 'open' and not i.unfinished
    ), '[]'::jsonb),
    'completed', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'number', x.number, 'title', x.title, 'location', x.label, 'completed_at', x.completed_at) order by x.completed_at desc)
      from (
        select i.id, i.number, i.title, lo.label, i.completed_at
        from public.items i join public.locations lo on lo.id = i.location_id
        where i.job_id = l.job_id and i.company_id = l.company_id and i.status = 'complete' and i.completed_at > now() - interval '14 days'
        order by i.completed_at desc
        limit 50
      ) x
    ), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id, 'item_id', m.item_id, 'body', m.body, 'from_company', m.from_company,
        'author', case when m.from_company then m.author_name else p.name end, 'created_at', m.created_at
      ) order by m.created_at)
      from public.comments m left join public.people p on p.id = m.person_id
      where m.job_id = l.job_id and m.company_id = l.company_id and not m.internal and not m.removed
    ), '[]'::jsonb),
    -- The builder's other jobs where this company has open work and a link that works.
    'other_jobs', coalesce((
      select jsonb_agg(jsonb_build_object('name', j.name, 'address', j.address, 'token', ol.token, 'open', x.open) order by j.name)
      from public.company_links ol
      join public.jobs j on j.id = ol.job_id and not j.archived
      join lateral (
        select count(*) as open from public.items i
        where i.job_id = ol.job_id and i.company_id = ol.company_id and i.status = 'open' and not i.unfinished
      ) x on x.open > 0
      where ol.company_id = l.company_id and ol.org = l.org and ol.job_id <> l.job_id and not ol.revoked
    ), '[]'::jsonb)
  );
end $$;

/**
 * From the company's page: the days it will do the work, on one item or several at once (every item
 * it has given no days for, say). Both days, or neither to take them back, which takes back the
 * confirmation with them.
 */
create function public.trade_set_dates(p_token text, p_items uuid[], p_start date, p_end date, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare
  i public.items;
  v_item uuid;
  v_ids uuid[] := (select array_agg(distinct x) from unnest(p_items) x where x is not null);
  v_changed uuid[] := '{}';
begin
  if coalesce(cardinality(v_ids), 0) = 0 or cardinality(v_ids) > 1000 then
    raise exception 'That item is not on this list' using errcode = 'insufficient_privilege';
  end if;
  if (p_start is null) <> (p_end is null) then
    raise exception 'Pick the first day and the last day' using errcode = 'insufficient_privilege';
  end if;
  if p_start is not null and (p_end < p_start or p_start < current_date - 1 or p_end > current_date + 730) then
    raise exception 'Those days do not work: pick a first day from today on, and a last day after it' using errcode = 'insufficient_privilege';
  end if;
  perform set_config('punch.from_company', '1', true);
  -- In one order every time, so two answers at once never wait on each other.
  for v_item in select x from unnest(v_ids) x order by x loop
    i := public.trade_item(p_token, v_item);
    if i.company_start is distinct from p_start or i.company_end is distinct from p_end then
      update public.items set company_start = p_start, company_end = p_end, confirmed_at = case when p_start is null then null else confirmed_at end where id = i.id;
      v_changed := v_changed || i.id;
    end if;
  end loop;
  perform set_config('punch.from_company', '', true);
  if cardinality(v_changed) > 0 then
    insert into public.job_activity (org, job_id, item_id, person_id, kind, detail)
    values (i.org, i.job_id, case when cardinality(v_changed) = 1 then v_changed[1] else null end, null, 'item_dates_given', jsonb_build_object(
      'company_id', i.company_id, 'from_company', true, 'author_name', nullif(btrim(coalesce(p_name, '')), ''),
      'start', p_start, 'end', p_end, 'items', cardinality(v_changed)
    ));
  end if;
end $$;
revoke execute on function public.trade_set_dates(text, uuid[], date, date, text) from public, anon, authenticated;
grant execute on function public.trade_set_dates(text, uuid[], date, date, text) to service_role;
