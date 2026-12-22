-- Ready to sell (22 December 2026): what the AI may do and spend, and the backend that runs it all.
--
--   Consent: nothing goes to Claude for a person until they have agreed to it, and an admin can turn
--   Claude off for the whole company.
--   Limits: every question holds what it could cost before it is asked, so many at once cannot run
--   past an allowance; so many a minute and a day for a person and for a company; and one cap for the
--   whole app, with an off switch.
--   The console: the people in platform_admins see every company's numbers (never its jobs, items,
--   photos or comments) and change its plan, trial, allowance and whether it is paused. Every change
--   is written down.
--   Billing: what Stripe says about each company's plan. No card ever comes here.
--   Items Claude filled in say so, and whether what it wrote was kept.

-- ---------- the app's own settings ----------

create table public.platform_admins (
  email text primary key check (email = lower(btrim(email)) and email like '%@%'),
  added_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;
revoke all on public.platform_admins from public, anon, authenticated;

create table public.platform_settings (
  only_one boolean primary key default true check (only_one),
  /** The off switch for Claude, everywhere at once. */
  ai_on boolean not null default true,
  /** The most the whole app spends on Claude in a month, in cents. */
  ai_month_cents integer not null default 50000 check (ai_month_cents between 0 and 100000000),
  /** A company's monthly allowance, on a free trial and on a plan, when it has none of its own. */
  trial_ai_cents integer not null default 1000 check (trial_ai_cents between 0 and 10000000),
  plan_ai_cents integer not null default 2500 check (plan_ai_cents between 0 and 10000000),
  /** The most questions: one person in a minute and a day, one company in a day. */
  person_per_minute integer not null default 40 check (person_per_minute between 1 and 1000),
  person_per_day integer not null default 800 check (person_per_day between 1 and 100000),
  company_per_day integer not null default 4000 check (company_per_day between 1 and 1000000),
  trial_days integer not null default 30 check (trial_days between 1 and 365),
  /** Whether new companies can start. */
  signups_on boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from public, anon, authenticated;
insert into public.platform_settings (only_one) values (true);

/** Every change made from the console: who, what, to which company, and what it was before. */
create table public.platform_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  admin_email text not null,
  action text not null check (char_length(action) between 1 and 60),
  org text,
  org_name text,
  detail jsonb not null default '{}'
);
alter table public.platform_log enable row level security;
revoke all on public.platform_log from public, anon, authenticated;
create function public.platform_log_never_change() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'The log is never changed or deleted' using errcode = 'restrict_violation';
end $$;
create trigger platform_log_never_change before update or delete on public.platform_log for each row execute function public.platform_log_never_change();

/** What went wrong, from the functions: Claude not answering, a limit reached, a payment that failed. Never what anyone wrote. */
create table public.platform_problems (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null check (char_length(kind) between 1 and 40),
  org text,
  detail text not null default '' check (char_length(detail) <= 500)
);
create index platform_problems_at on public.platform_problems (at desc);
alter table public.platform_problems enable row level security;
revoke all on public.platform_problems from public, anon, authenticated;
grant insert on public.platform_problems to service_role;

-- ---------- the company: Claude on or off, sure items, paused ----------

alter table public.orgs
  add column ai_on boolean not null default true,
  add column ai_finish boolean not null default false,
  add column paused boolean not null default false;

/** What the console and Stripe keep about a company. The app never sees it. */
create table public.org_accounts (
  org text primary key references public.orgs (id) on delete cascade,
  note text not null default '' check (char_length(note) <= 2000),
  stripe_customer text unique,
  stripe_subscription text unique,
  /** As Stripe says it: active, past_due, canceled and the rest. */
  billing_status text,
  period_end timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.org_accounts enable row level security;
revoke all on public.org_accounts from public, anon, authenticated;

create or replace function public.orgs_plan_kept() returns trigger
language plpgsql set search_path = public as $$
begin
  if current_user = 'authenticated' then
    if tg_op = 'INSERT' then
      new.plan := 'trial';
      new.trial_ends := now() + interval '30 days';
      new.paused := false;
    elsif (new.plan, new.trial_ends, new.paused) is distinct from (old.plan, old.trial_ends, old.paused) then
      raise exception 'A company''s plan is not changed from the app' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return new;
end $$;

/** A new company's trial is as long as the console says, and none starts while new companies are switched off. */
create function public.orgs_start() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  s public.platform_settings;
begin
  select * into s from public.platform_settings;
  if auth.uid() is not null and not s.signups_on then
    raise exception 'New companies cannot start right now. Try again later' using errcode = 'insufficient_privilege';
  end if;
  new.trial_ends := now() + make_interval(days => s.trial_days);
  return new;
end $$;
revoke execute on function public.orgs_start() from public, anon, authenticated;
create trigger orgs_start before insert on public.orgs for each row execute function public.orgs_start();

create or replace function public.org_can_change() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select (o.plan <> 'trial' or o.trial_ends > now()) and not o.paused from public.orgs o where o.id = public.current_org()), true)
$$;

create or replace function public.view_only_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('punch.leaving', true), '') <> 'on' then
    if public.is_view_only() then
      raise exception 'View Only can look and comment, not change anything' using errcode = 'insufficient_privilege';
    end if;
    if not public.org_can_change() then
      if (select o.paused from public.orgs o where o.id = public.current_org()) then
        raise exception 'Your company''s account is paused. Everything is still here to look at, comment on and download' using errcode = 'insufficient_privilege';
      end if;
      raise exception 'Your company''s free trial has ended. Everything is still here to look at, comment on and download' using errcode = 'insufficient_privilege';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

-- ---------- consent ----------

create table public.ai_consents (
  person_id uuid primary key references public.people (id) on delete cascade,
  org text not null references public.orgs (id) on delete cascade,
  /** Which words they agreed to, so new words are asked again. */
  version integer not null check (version > 0),
  agreed_at timestamptz not null default now()
);
create index ai_consents_org on public.ai_consents (org);
alter table public.ai_consents enable row level security;
revoke all on public.ai_consents from public, anon, authenticated;

/** The words in the app now. A change to what is sent, or to whom, makes this one more. */
create function public.ai_consent_version() returns integer language sql immutable set search_path = public as $$ select 1 $$;
revoke execute on function public.ai_consent_version() from public, anon, authenticated;

/** The signed-in person agrees that what they ask Claude about goes to Anthropic, or takes it back. */
create function public.ai_agree(p_yes boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := public.current_person_id();
  v_org text := public.current_org();
begin
  if v_me is null or v_org is null then
    raise exception 'Sign in first' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(p_yes, false) then
    insert into public.ai_consents (person_id, org, version) values (v_me, v_org, public.ai_consent_version())
      on conflict (person_id) do update set version = excluded.version, agreed_at = now(), org = excluded.org;
  else
    delete from public.ai_consents where person_id = v_me;
  end if;
end $$;
revoke execute on function public.ai_agree(boolean) from public, anon;
grant execute on function public.ai_agree(boolean) to authenticated;

-- ---------- limits ----------

/** A question on its way: what it could cost, held until its answer is counted. One left behind lets go after ten minutes. */
create table public.ai_holds (
  id uuid primary key default gen_random_uuid(),
  org text not null references public.orgs (id) on delete cascade,
  person_id uuid references public.people (id) on delete cascade,
  task text not null check (char_length(task) between 1 and 40),
  most_cents numeric(12, 4) not null check (most_cents >= 0),
  at timestamptz not null default now()
);
create index ai_holds_org on public.ai_holds (org, at);
alter table public.ai_holds enable row level security;
revoke all on public.ai_holds from public, anon, authenticated;
create index ai_usage_time on public.ai_usage (created_at);
create index ai_usage_person_time on public.ai_usage (person_id, created_at);

/** A company's monthly allowance in cents: its own when the console gave it one, or the usual for its plan. */
create function public.ai_limit_of(p_org text) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select l.monthly_cents from public.ai_limits l where l.org = p_org),
    (select case when o.plan = 'trial' then s.trial_ai_cents else s.plan_ai_cents end from public.orgs o cross join public.platform_settings s where o.id = p_org),
    0)
$$;
revoke execute on function public.ai_limit_of(text) from public, anon, authenticated;

/** Why Claude is off for a company, or null when it is on: off (everywhere), paused, ended or company. */
create function public.ai_off_for(p_org text) returns text
language sql stable security definer set search_path = public as $$
  select case
    when not s.ai_on then 'off'
    when o.paused then 'paused'
    when o.plan = 'trial' and o.trial_ends <= now() then 'ended'
    when not o.ai_on then 'company'
  end
  from public.orgs o cross join public.platform_settings s where o.id = p_org
$$;
revoke execute on function public.ai_off_for(text) from public, anon, authenticated;

create or replace function public.ai_allowance() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'org', x.o,
    'person_id', x.me,
    'limit_cents', public.ai_limit_of(x.o),
    'used_cents', coalesce((select sum(u.cost_cents) from public.ai_usage u where u.org = x.o and u.created_at >= date_trunc('month', now())), 0),
    'off', public.ai_off_for(x.o),
    'agreed', exists (select 1 from public.ai_consents c where c.person_id = x.me and c.version = public.ai_consent_version()),
    'can_change', public.org_can_change()
  )
  from (select public.current_org() as o, public.current_person_id() as me) x
  where public.is_active_person() and x.o is not null
$$;

create or replace function public.org_ai_allowance(p_org text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'org', p_org,
    'limit_cents', public.ai_limit_of(p_org),
    'used_cents', coalesce((select sum(u.cost_cents) from public.ai_usage u where u.org = p_org and u.created_at >= date_trunc('month', now())), 0),
    'off', public.ai_off_for(p_org)
  )
  where exists (select 1 from public.orgs o where o.id = p_org)
$$;

/**
 * For the functions, just before Claude is asked: whether it may be, and a hold on what it could
 * cost. One company's questions go through here one at a time, so a hundred at once are counted one
 * after another. why, when it may not: off, paused, ended, company, consent, busy, used_up or app_used_up.
 */
create function public.ai_begin(p_org text, p_person uuid, p_task text, p_most_cents numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  s public.platform_settings;
  v_why text;
  v_month timestamptz := date_trunc('month', now());
  v_spent numeric;
  v_all numeric;
  v_hold uuid;
begin
  select * into s from public.platform_settings;
  if not exists (select 1 from public.orgs o where o.id = p_org) then
    return jsonb_build_object('ok', false, 'why', 'off');
  end if;
  v_why := public.ai_off_for(p_org);
  if v_why is null then
    if p_person is not null then
      if not exists (select 1 from public.ai_consents c where c.person_id = p_person and c.org = p_org and c.version = public.ai_consent_version()) then
        v_why := 'consent';
      end if;
    -- A page nobody signs in to: an admin at the company has agreed.
    elsif not exists (
      select 1 from public.ai_consents c join public.people p on p.id = c.person_id
      where c.org = p_org and c.version = public.ai_consent_version() and p.active and p.role = 'admin'
    ) then
      v_why := 'consent';
    end if;
  end if;
  if v_why is not null then
    return jsonb_build_object('ok', false, 'why', v_why);
  end if;

  -- The whole app's cap is one number, so everyone waits their turn for a moment.
  perform pg_advisory_xact_lock(hashtext('punch.ai'));
  delete from public.ai_holds where at < now() - interval '10 minutes';

  if p_person is not null and (
    (select count(*) from public.ai_usage u where u.person_id = p_person and u.created_at > now() - interval '1 minute')
      + (select count(*) from public.ai_holds h where h.person_id = p_person) >= s.person_per_minute
    or (select count(*) from public.ai_usage u where u.person_id = p_person and u.created_at > now() - interval '1 day') >= s.person_per_day
  ) then
    v_why := 'busy';
  elsif (select count(*) from public.ai_usage u where u.org = p_org and u.created_at > now() - interval '1 day') >= s.company_per_day then
    v_why := 'busy';
  else
    select coalesce(sum(u.cost_cents), 0) into v_spent from public.ai_usage u where u.org = p_org and u.created_at >= v_month;
    v_spent := v_spent + coalesce((select sum(h.most_cents) from public.ai_holds h where h.org = p_org), 0);
    if v_spent >= public.ai_limit_of(p_org) then
      v_why := 'used_up';
    else
      select coalesce(sum(u.cost_cents), 0) into v_all from public.ai_usage u where u.created_at >= v_month;
      v_all := v_all + coalesce((select sum(h.most_cents) from public.ai_holds h), 0);
      if v_all >= s.ai_month_cents then
        v_why := 'app_used_up';
      end if;
    end if;
  end if;
  if v_why is not null then
    -- Said once an hour for each company, not on every photo.
    insert into public.platform_problems (kind, org, detail)
    select 'claude_' || v_why, p_org, p_task
    where not exists (select 1 from public.platform_problems x where x.kind = 'claude_' || v_why and x.org = p_org and x.at > now() - interval '1 hour');
    return jsonb_build_object('ok', false, 'why', v_why);
  end if;
  insert into public.ai_holds (org, person_id, task, most_cents) values (p_org, p_person, left(p_task, 40), greatest(0, coalesce(p_most_cents, 0))) returning id into v_hold;
  return jsonb_build_object('ok', true, 'hold', v_hold);
end $$;

/** The answer counted and the hold let go, together. With no model said, nothing was used. */
create function public.ai_end(p_hold uuid, p_model text, p_input integer, p_output integer, p_cost_cents numeric) returns void
language plpgsql security definer set search_path = public as $$
declare
  h public.ai_holds;
begin
  delete from public.ai_holds where id = p_hold returning * into h;
  if h.id is null or p_model is null then
    return;
  end if;
  insert into public.ai_usage (org, person_id, task, model, input_tokens, output_tokens, cost_cents)
  values (h.org, h.person_id, h.task, left(p_model, 80), greatest(0, coalesce(p_input, 0)), greatest(0, coalesce(p_output, 0)), greatest(0, coalesce(p_cost_cents, 0)));
end $$;
revoke execute on function public.ai_begin(text, uuid, text, numeric), public.ai_end(uuid, text, integer, integer, numeric) from public, anon, authenticated;
grant execute on function public.ai_begin(text, uuid, text, numeric), public.ai_end(uuid, text, integer, integer, numeric) to service_role;

-- ---------- what Claude filled in ----------

alter table public.items
  add column filled jsonb,
  add constraint items_filled_check check (filled is null or (jsonb_typeof(filled) = 'object' and jsonb_typeof(filled -> 'title') = 'string' and length(filled::text) <= 1000));

-- ---------- billing ----------

/** For the billing function: the signed-in admin's company, and where its plan stands. Null for anyone else. */
create function public.my_billing() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'org', o.id, 'company', o.name, 'email', p.email, 'plan', o.plan, 'trial_ends', o.trial_ends, 'paused', o.paused,
    'customer', a.stripe_customer, 'subscription', a.stripe_subscription, 'status', a.billing_status, 'period_end', a.period_end,
    'people', (select count(*) from public.people x where x.org = o.id and x.active),
    'jobs', (select count(*) from public.jobs j where j.org = o.id and not j.archived),
    'ai_used', coalesce((select sum(u.cost_cents) from public.ai_usage u where u.org = o.id and u.created_at >= date_trunc('month', now())), 0),
    'ai_limit', public.ai_limit_of(o.id)
  )
  from public.people p join public.orgs o on o.id = p.org left join public.org_accounts a on a.org = o.id
  where p.email = public.current_email() and p.active and p.role = 'admin'
$$;
revoke execute on function public.my_billing() from public, anon;
grant execute on function public.my_billing() to authenticated;

/**
 * What Stripe says about a company's plan, from the billing function. An open subscription is a plan,
 * and so is one whose payment is late while Stripe tries the card again; once it ends, the company is
 * where a free trial leaves it: everything there to look at and download. A free company stays free.
 */
create function public.billing_apply(p_org text, p_customer text, p_subscription text, p_status text, p_period_end timestamptz) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_org public.orgs;
  v_was public.org_accounts;
  v_open boolean := p_status in ('active', 'trialing', 'past_due');
begin
  select * into v_org from public.orgs where id = p_org for update;
  if v_org.id is null then
    insert into public.platform_problems (kind, org, detail) values ('billing_no_company', null, left(coalesce(p_subscription, ''), 100));
    return false;
  end if;
  select * into v_was from public.org_accounts where org = p_org;
  -- An old subscription ending says nothing about the one that took its place.
  if not v_open and v_was.stripe_subscription is not null and v_was.stripe_subscription <> p_subscription
     and v_was.billing_status in ('active', 'trialing', 'past_due') then
    return true;
  end if;
  insert into public.org_accounts (org, stripe_customer, stripe_subscription, billing_status, period_end)
  values (p_org, p_customer, p_subscription, p_status, p_period_end)
  on conflict (org) do update set stripe_customer = excluded.stripe_customer, stripe_subscription = excluded.stripe_subscription,
    billing_status = excluded.billing_status, period_end = excluded.period_end, updated_at = now();
  if v_org.plan <> 'free' then
    if v_open and v_org.plan <> 'paid' then
      update public.orgs set plan = 'paid' where id = p_org;
    elsif p_status in ('canceled', 'unpaid', 'incomplete_expired', 'paused') and v_org.plan = 'paid' then
      update public.orgs set plan = 'trial', trial_ends = now() where id = p_org;
    end if;
  end if;
  if p_status is distinct from v_was.billing_status and p_status in ('past_due', 'unpaid', 'canceled') then
    insert into public.platform_problems (kind, org, detail) values ('billing_' || p_status, p_org, '');
  end if;
  return true;
end $$;
revoke execute on function public.billing_apply(text, text, text, text, timestamptz) from public, anon, authenticated;
grant execute on function public.billing_apply(text, text, text, text, timestamptz) to service_role;

/** A company deleted while Stripe still charges it: said in the console, so the plan is ended there too. */
create function public.org_accounts_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.billing_status in ('active', 'trialing', 'past_due') then
    insert into public.platform_problems (kind, org, detail) values ('deleted_with_plan', old.org, 'End this plan in Stripe: ' || coalesce(old.stripe_subscription, ''));
  end if;
  return old;
end $$;
revoke execute on function public.org_accounts_gone() from public, anon, authenticated;
create trigger org_accounts_gone before delete on public.org_accounts for each row execute function public.org_accounts_gone();

-- ---------- the console ----------

/** Signed in as one of the app's own admins. */
create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.current_email() <> '' and exists (select 1 from public.platform_admins a where a.email = public.current_email())
$$;
revoke execute on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;

create function public.console_only() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'This page is not for this account' using errcode = 'insufficient_privilege';
  end if;
end $$;
revoke execute on function public.console_only() from public, anon, authenticated;

/** The numbers at the top, the settings, and Claude's cost each day for the last 30. */
create function public.console_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_month timestamptz := date_trunc('month', now());
begin
  perform public.console_only();
  return jsonb_build_object(
    'companies', (select count(*) from public.orgs),
    'paid', (select count(*) from public.orgs where plan = 'paid'),
    'trials', (select count(*) from public.orgs where plan = 'trial' and trial_ends > now()),
    'ended', (select count(*) from public.orgs where plan = 'trial' and trial_ends <= now()),
    'new_this_month', (select count(*) from public.orgs where created_at >= v_month),
    'people', (select count(*) from public.people where active),
    'ai_month', coalesce((select sum(cost_cents) from public.ai_usage where created_at >= v_month), 0),
    'ai_asked', (select count(*) from public.ai_usage where created_at >= v_month),
    'filled', (select jsonb_build_object(
        'checked', count(*),
        'title_kept', count(*) filter (where lower(i.title) = lower(i.filled ->> 'title')),
        'company_kept', count(*) filter (where i.filled ->> 'company' is null or i.filled ->> 'company' = c.name),
        'wrong', count(*) filter (where (i.filled ->> 'wrong')::boolean))
      from public.items i left join public.companies c on c.id = i.company_id
      where i.filled is not null and not i.unfinished and i.created_at > now() - interval '90 days'),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', d.day::date, 'cents', coalesce(u.cents, 0), 'asked', coalesce(u.asked, 0)) order by d.day), '[]')
      from generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') as d(day)
      left join (select date_trunc('day', created_at) as day, sum(cost_cents) as cents, count(*) as asked from public.ai_usage where created_at >= date_trunc('day', now()) - interval '29 days' group by 1) u on u.day = d.day),
    'settings', (select to_jsonb(s) - 'only_one' from public.platform_settings s)
  );
end $$;

/** Every company, with how much it uses the app and Claude. Counts alone: nothing anyone wrote. */
create function public.console_companies() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.console_only();
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', o.id, 'name', o.name, 'created_at', o.created_at, 'plan', o.plan, 'trial_ends', o.trial_ends, 'paused', o.paused, 'ai_on', o.ai_on,
      'people', (select count(*) from public.people p where p.org = o.id and p.active),
      'jobs', (select count(*) from public.jobs j where j.org = o.id and not j.archived),
      'items', (select count(*) from public.items i where i.org = o.id and i.status <> 'removed'),
      'last_active', (select max(i.updated_at) from public.items i where i.org = o.id),
      'ai_used', coalesce((select sum(u.cost_cents) from public.ai_usage u where u.org = o.id and u.created_at >= date_trunc('month', now())), 0),
      'ai_limit', public.ai_limit_of(o.id),
      'ai_limit_own', exists (select 1 from public.ai_limits l where l.org = o.id),
      'billing', a.billing_status, 'period_end', a.period_end, 'note', coalesce(a.note, '')
    ) order by o.created_at desc), '[]')
    from public.orgs o left join public.org_accounts a on a.org = o.id
  );
end $$;

/** One company: its people and their roles, to help them; what it asked Claude this month; and what went wrong. */
create function public.console_company(p_org text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.console_only();
  return jsonb_build_object(
    'people', (select coalesce(jsonb_agg(jsonb_build_object('name', p.name, 'email', p.email, 'role', p.role, 'active', p.active,
        'agreed', exists (select 1 from public.ai_consents c where c.person_id = p.id)) order by p.active desc, p.role = 'admin' desc, p.name), '[]') from public.people p where p.org = p_org),
    'photos', (select count(*) from public.photos f where f.org = p_org and not f.removed),
    'tasks', (select coalesce(jsonb_agg(jsonb_build_object('task', t.task, 'asked', t.asked, 'cents', t.cents) order by t.cents desc), '[]')
      from (select u.task, count(*) as asked, sum(u.cost_cents) as cents from public.ai_usage u where u.org = p_org and u.created_at >= date_trunc('month', now()) group by u.task) t),
    'problems', (select coalesce(jsonb_agg(x.r order by x.at desc), '[]') from (
      select b.at, jsonb_build_object('at', b.at, 'kind', b.kind, 'detail', b.detail) as r from public.platform_problems b where b.org = p_org order by b.at desc limit 20) x)
  );
end $$;

/** The latest problems and the latest changes, newest first. */
create function public.console_history() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform public.console_only();
  return jsonb_build_object(
    'problems', (select coalesce(jsonb_agg(x.r order by x.at desc), '[]') from (
      select b.at, jsonb_build_object('at', b.at, 'kind', b.kind, 'company', o.name, 'detail', b.detail) as r
      from public.platform_problems b left join public.orgs o on o.id = b.org order by b.at desc limit 100) x),
    'log', (select coalesce(jsonb_agg(x.r order by x.at desc), '[]') from (
      select l.at, jsonb_build_object('at', l.at, 'who', l.admin_email, 'action', l.action, 'company', l.org_name, 'detail', l.detail) as r
      from public.platform_log l order by l.at desc limit 100) x)
  );
end $$;

/**
 * Changes one company, and writes down what was changed. p_changes holds any of: plan (trial, paid or
 * free), trial_ends, paused, ai_cents (null for the usual allowance) and note. Anything else is turned down.
 */
create function public.console_set_company(p_org text, p_changes jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_was public.orgs;
  v_limit integer;
  v_note text;
  v_odd text;
begin
  perform public.console_only();
  select * into v_was from public.orgs where id = p_org for update;
  if v_was.id is null then
    raise exception 'That company is not here any more' using errcode = 'no_data_found';
  end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}' then
    raise exception 'Say what to change' using errcode = 'check_violation';
  end if;
  select k into v_odd from jsonb_object_keys(p_changes) k where k not in ('plan', 'trial_ends', 'paused', 'ai_cents', 'note') limit 1;
  if v_odd is not null then
    raise exception 'That cannot be changed here: %', v_odd using errcode = 'check_violation';
  end if;
  select l.monthly_cents into v_limit from public.ai_limits l where l.org = p_org;
  select a.note into v_note from public.org_accounts a where a.org = p_org;
  update public.orgs set
    plan = case when p_changes ? 'plan' then p_changes ->> 'plan' else plan end,
    trial_ends = case when p_changes ? 'trial_ends' then (p_changes ->> 'trial_ends')::timestamptz else trial_ends end,
    paused = case when p_changes ? 'paused' then (p_changes ->> 'paused')::boolean else paused end
  where id = p_org;
  if p_changes ? 'ai_cents' then
    if p_changes -> 'ai_cents' = 'null'::jsonb then
      delete from public.ai_limits where org = p_org;
    else
      insert into public.ai_limits (org, monthly_cents) values (p_org, (p_changes ->> 'ai_cents')::integer)
        on conflict (org) do update set monthly_cents = excluded.monthly_cents, updated_at = now();
    end if;
  end if;
  if p_changes ? 'note' then
    insert into public.org_accounts (org, note) values (p_org, btrim(coalesce(p_changes ->> 'note', '')))
      on conflict (org) do update set note = excluded.note, updated_at = now();
  end if;
  insert into public.platform_log (admin_email, action, org, org_name, detail) values (
    public.current_email(), 'company_changed', p_org, v_was.name,
    jsonb_build_object('to', p_changes, 'was', (
      select jsonb_object_agg(k, case k when 'plan' then to_jsonb(v_was.plan) when 'trial_ends' then to_jsonb(v_was.trial_ends)
        when 'paused' then to_jsonb(v_was.paused) when 'ai_cents' then to_jsonb(v_limit) else to_jsonb(coalesce(v_note, '')) end)
      from jsonb_object_keys(p_changes) k)));
end $$;

/** Changes the app's own settings (the off switch, the caps, trials and new companies), and writes it down. */
create function public.console_set_settings(p_changes jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_was jsonb;
  v_odd text;
begin
  perform public.console_only();
  select to_jsonb(s) - 'only_one' - 'updated_at' into v_was from public.platform_settings s for update;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' or p_changes = '{}' then
    raise exception 'Say what to change' using errcode = 'check_violation';
  end if;
  select k into v_odd from jsonb_object_keys(p_changes) k where not v_was ? k or jsonb_typeof(p_changes -> k) <> jsonb_typeof(v_was -> k) limit 1;
  if v_odd is not null then
    raise exception 'That setting cannot be that: %', v_odd using errcode = 'check_violation';
  end if;
  update public.platform_settings s set
    ai_on = n.ai_on, ai_month_cents = n.ai_month_cents, trial_ai_cents = n.trial_ai_cents, plan_ai_cents = n.plan_ai_cents,
    person_per_minute = n.person_per_minute, person_per_day = n.person_per_day, company_per_day = n.company_per_day,
    trial_days = n.trial_days, signups_on = n.signups_on, updated_at = now()
  from jsonb_populate_record(null::public.platform_settings, v_was || p_changes) n where s.only_one;
  insert into public.platform_log (admin_email, action, detail) values (public.current_email(), 'settings_changed',
    jsonb_build_object('to', p_changes, 'was', (select jsonb_object_agg(k, v_was -> k) from jsonb_object_keys(p_changes) k)));
end $$;

revoke execute on function public.console_overview(), public.console_companies(), public.console_company(text), public.console_history(),
  public.console_set_company(text, jsonb), public.console_set_settings(jsonb) from public, anon;
grant execute on function public.console_overview(), public.console_companies(), public.console_company(text), public.console_history(),
  public.console_set_company(text, jsonb), public.console_set_settings(jsonb) to authenticated;

-- ---------- photos: only pictures, and only so big ----------

do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'No Supabase storage here: the photo limits are skipped';
    return;
  end if;
  execute $q$ update storage.buckets set file_size_limit = 52428800, allowed_mime_types = array['image/jpeg', 'image/png', 'application/pdf'] where id = 'photos' $q$;
end $$;
