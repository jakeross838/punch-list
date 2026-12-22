// The console, /console: how the app's owner runs it. Every company with its plan and how much it
// uses, what it costs, what went wrong, and the switches: a company's trial, plan, allowance and
// pause, the most the app spends on Claude, and Claude off for everyone at once. It shows numbers
// and the people to help, never a company's jobs, items, photos or comments. Every change is written
// down, with what it was before. The database decides who gets in; anyone else is turned away there.

import { $, day, doing, money, rpc, start, sure, when } from './office';
import { esc, plural } from './shared';

interface Settings {
  ai_on: boolean;
  ai_month_cents: number;
  trial_ai_cents: number;
  plan_ai_cents: number;
  person_per_minute: number;
  person_per_day: number;
  company_per_day: number;
  trial_days: number;
  signups_on: boolean;
}
interface Overview {
  companies: number;
  paid: number;
  trials: number;
  ended: number;
  new_this_month: number;
  people: number;
  ai_month: number;
  ai_asked: number;
  filled: { checked: number; title_kept: number; company_kept: number; wrong: number };
  days: { day: string; cents: number; asked: number }[];
  settings: Settings;
}
interface Company {
  id: string;
  name: string;
  created_at: string;
  plan: 'trial' | 'paid' | 'free';
  trial_ends: string;
  paused: boolean;
  ai_on: boolean;
  people: number;
  jobs: number;
  items: number;
  last_active: string | null;
  ai_used: number;
  ai_limit: number;
  ai_limit_own: boolean;
  billing: string | null;
  period_end: string | null;
  note: string;
}
interface Detail {
  people: { name: string; email: string; role: string; active: boolean; agreed: boolean }[];
  photos: number;
  tasks: { task: string; asked: number; cents: number }[];
  problems: { at: string; kind: string; detail: string }[];
}
interface History {
  problems: { at: string; kind: string; company: string | null; detail: string }[];
  log: { at: string; who: string; action: string; company: string | null; detail: { to?: Record<string, unknown>; was?: Record<string, unknown> } }[];
}

type Tab = 'overview' | 'companies' | 'settings' | 'history';
const TABS: [Tab, string][] = [
  ['overview', 'Overview'],
  ['companies', 'Companies'],
  ['settings', 'Settings'],
  ['history', 'History'],
];

const TASKS: Record<string, string> = {
  'fill-in': 'Marking and filling in photos', 'say-it': 'Say It', 'same-item': 'The same work twice', duplicates: 'Find Duplicates', 'standard-title': 'Standard wording', 'done-check': 'Checking done photos',
  'company-card': 'Reading business cards', 'waits-on': 'What an item waits on', columns: 'Reading spreadsheets', 'owner-update': "Owner's updates", 'company-summary': "Companies' answers", find: 'Ask Claude to find',
  'day-note': 'End of day notes', 'describe-photo': 'Photo search', how: 'Ask Claude how', translate: 'Spanish pages', 'read-plans': 'Reading plans', 'read-list': 'Reading punch lists',
};
const PROBLEMS: Record<string, string> = {
  claude_error: 'Claude did not answer', claude_stopped: 'Claude stopped before it finished', claude_busy: 'Asked too many questions at once', claude_used_up: 'Used up its monthly allowance', claude_app_used_up: 'The app reached its monthly cap on Claude',
  billing_error: 'Stripe did not answer', billing_past_due: 'A payment did not go through', billing_unpaid: 'The plan ended: not paid', billing_canceled: 'Ended its plan', billing_no_company: 'A Stripe plan for a company that is not here',
  deleted_with_plan: 'Deleted its account while Stripe still charges it',
};
const FIELDS: Record<string, string> = {
  plan: 'Plan', trial_ends: 'Trial ends', paused: 'Paused', ai_cents: 'Claude allowance', note: 'Note', ai_on: 'Claude on for everyone', ai_month_cents: 'Most to spend on Claude in a month', trial_ai_cents: 'Allowance on a trial', plan_ai_cents: 'Allowance on a plan',
  person_per_minute: 'Questions a person can ask in a minute', person_per_day: 'Questions a person can ask in a day', company_per_day: 'Questions a company can ask in a day', trial_days: 'Days in a free trial', signups_on: 'New companies can start',
};
const ROLES: Record<string, string> = { admin: 'Admin', project_manager: 'Project Manager', team: 'Superintendent', view_only: 'View Only' };

let tab: Tab = 'overview';
let overview: Overview;
let companies: Company[] = [];
let query = '';

const pill = (text: string, tone: string) => `<span class="pill ${tone}">${esc(text)}</span>`;
function planPill(c: Company): string {
  if (c.paused) return pill('Paused', 'bad');
  if (c.billing === 'past_due') return pill('Payment Late', 'bad');
  if (c.plan === 'paid') return pill('Paid', 'ok');
  if (c.plan === 'free') return pill('Free', 'plain');
  const left = Math.ceil((new Date(c.trial_ends).getTime() - Date.now()) / 86_400_000);
  return left > 0 ? pill(left === 1 ? 'Trial, Last Day' : `Trial, ${left} Days Left`, 'warn') : pill('Trial Ended', 'bad');
}
function ago(iso: string | null): string {
  if (!iso) return 'Never';
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`;
}
/** The day here, for a date field: an evening is not tomorrow. */
const localDay = (iso: string) => new Date(new Date(iso).getTime() - new Date(iso).getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
/** A value from the log, the way it reads on the page. */
function shown(key: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return key === 'ai_cents' ? 'the usual' : 'none';
  if (typeof v === 'boolean') return v ? 'yes' : 'no';
  if (key.endsWith('_cents')) return money(Number(v));
  if (key === 'trial_ends') return day(String(v));
  return String(v);
}

async function load() {
  [overview, companies] = await Promise.all([rpc<Overview>('console_overview'), rpc<Company[]>('console_companies')]);
}

function frame(body: string) {
  const off = overview.settings.ai_on ? '' : '<p class="alert">Claude is switched off for everyone.</p>';
  $('app').className = 'wrap';
  $('app').innerHTML = `<h1>Console</h1><div class="tabs" role="tablist">${TABS.map(([k, name]) => `<button role="tab" aria-selected="${tab === k}" data-tab="${k}">${name}</button>`).join('')}</div>${off}<div id="body">${body}</div>`;
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-tab]')) b.addEventListener('click', () => void show(b.dataset.tab as Tab));
}

/** Claude's cost each day, as bars. Each says its own day and cost. */
function chart(days: Overview['days']): string {
  const most = Math.max(1, ...days.map((d) => d.cents));
  const w = 1000 / days.length;
  const bars = days
    .map((d, i) => {
      const h = d.cents > 0 ? Math.max(3, (d.cents / most) * 140) : 0;
      const name = new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric' }).format(new Date(`${d.day}T12:00:00`));
      return `<g><title>${name}: ${money(d.cents)}, ${plural(d.asked, 'question')}</title><rect class="hit" x="${i * w}" y="0" width="${w}" height="150"/><rect class="b" x="${i * w + w * 0.14}" y="${150 - h}" width="${w * 0.72}" height="${h}"/></g>`;
    })
    .join('');
  const total = days.reduce((n, d) => n + d.cents, 0);
  return `<svg class="chart" viewBox="0 0 1000 150" preserveAspectRatio="none" role="img" aria-label="Claude's cost each day for 30 days, ${money(total)} in all">${bars}</svg><div class="axis"><span>30 days ago</span><span>Most in a day: ${money(Math.max(...days.map((d) => d.cents)))}</span><span>Today</span></div>`;
}

function showOverview() {
  const o = overview;
  const part = (n: number) => (o.filled.checked > 0 ? `${Math.round((n / o.filled.checked) * 100)}%` : 'None yet');
  const soon = companies.filter((c) => c.plan === 'trial' && !c.paused && new Date(c.trial_ends).getTime() > Date.now() && new Date(c.trial_ends).getTime() - Date.now() < 7 * 86_400_000);
  const near = companies.filter((c) => c.ai_limit > 0 && c.ai_used >= c.ai_limit * 0.8);
  const late = companies.filter((c) => c.billing === 'past_due');
  const list = (title: string, rows: Company[], said: (c: Company) => string) =>
    rows.length === 0 ? '' : `<div class="card"><h2>${title}</h2>${rows.map((c) => `<p style="margin:8px 0 0"><button class="open" data-open="${esc(c.id)}">${esc(c.name)}</button> <span class="quiet">${esc(said(c))}</span></p>`).join('')}</div>`;
  frame(`
    <div class="tiles">
      <div class="tile"><span class="label">Paying</span><b>${o.paid}</b><span>of ${plural(o.companies, 'company', 'companies')}</span></div>
      <div class="tile"><span class="label">On a Trial</span><b>${o.trials}</b><span>${o.ended} ended with no plan</span></div>
      <div class="tile"><span class="label">New This Month</span><b>${o.new_this_month}</b><span>${plural(o.people, 'person', 'people')} in all</span></div>
      <div class="tile"><span class="label">Claude This Month</span><b>${money(o.ai_month)}</b><span>of ${money(o.settings.ai_month_cents, 0)}, ${plural(o.ai_asked, 'question')}</span></div>
      <div class="tile"><span class="label">Titles Kept</span><b>${part(o.filled.title_kept)}</b><span>of ${plural(o.filled.checked, 'item')} Claude filled in</span></div>
      <div class="tile"><span class="label">Companies Kept</span><b>${part(o.filled.company_kept)}</b><span>${o.filled.wrong} said not right</span></div>
    </div>
    <div class="card"><h2 style="margin-bottom:10px">Claude's Cost Each Day</h2>${chart(o.days)}</div>
    ${list('Payment Late', late, () => 'Stripe is trying the card again')}
    ${list('Trials Ending This Week', soon, (c) => `ends ${day(c.trial_ends)}, ${plural(c.items, 'item')} so far`)}
    ${list('Close to Their Claude Allowance', near, (c) => `${money(c.ai_used)} of ${money(c.ai_limit)}`)}`);
  opens();
}

function rows(): string {
  const q = query.trim().toLowerCase();
  const found = companies.filter((c) => !q || c.name.toLowerCase().includes(q) || c.note.toLowerCase().includes(q));
  if (found.length === 0) return '<tr><td colspan="7" class="quiet">No company by that name.</td></tr>';
  return found
    .map(
      (c) => `<tr><td><button class="open" data-open="${esc(c.id)}">${esc(c.name)}</button><br><span class="small quiet">Since ${day(c.created_at)}</span></td><td>${planPill(c)}</td><td class="n">${c.people}</td><td class="n">${c.jobs}</td><td class="n">${c.items.toLocaleString('en-US')}</td><td>${ago(c.last_active)}</td><td class="n">${c.ai_on ? `${money(c.ai_used)}<br><span class="small quiet">of ${money(c.ai_limit)}</span>` : '<span class="quiet">Turned off</span>'}</td></tr>`,
    )
    .join('');
}

function showCompanies() {
  frame(`<label class="label" for="find">Find a company</label><input class="find" id="find" type="search" value="${esc(query)}"><div class="scroll"><table><thead><tr><th>Company</th><th>Plan</th><th class="n">People</th><th class="n">Jobs</th><th class="n">Items</th><th>Last Active</th><th class="n">Claude This Month</th></tr></thead><tbody id="rows">${rows()}</tbody></table></div>`);
  $<HTMLInputElement>('find').addEventListener('input', (e) => {
    query = (e.target as HTMLInputElement).value;
    $('rows').innerHTML = rows();
    opens();
  });
  opens();
}
function opens() {
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-open]')) b.addEventListener('click', () => void doing(() => showCompany(b.dataset.open!)));
}

async function change(c: Company, changes: Record<string, unknown>) {
  await rpc('console_set_company', { p_org: c.id, p_changes: changes });
  await load();
  await showCompany(c.id);
}

async function showCompany(id: string) {
  const c = companies.find((x) => x.id === id);
  if (!c) return showCompanies();
  const d = await rpc<Detail>('console_company', { p_org: id });
  tab = 'companies';
  const ends = localDay(c.trial_ends);
  const byStripe = c.billing !== null && ['active', 'trialing', 'past_due'].includes(c.billing);
  frame(`<p><button class="open" id="all">All Companies</button></p>
    <div class="row between"><h2 style="font-size:24px">${esc(c.name)}</h2>${planPill(c)}</div>
    <div class="tiles"><div class="tile"><span class="label">Items</span><b>${c.items.toLocaleString('en-US')}</b><span>on ${plural(c.jobs, 'open job')}</span></div><div class="tile"><span class="label">Photos</span><b>${d.photos.toLocaleString('en-US')}</b><span>kept</span></div><div class="tile"><span class="label">Last Active</span><b style="font-size:20px">${ago(c.last_active)}</b><span>since ${day(c.created_at)}</span></div><div class="tile"><span class="label">Claude This Month</span><b>${money(c.ai_used)}</b><span>of ${money(c.ai_limit)}</span></div></div>
    <form class="card" id="edit"><h2 style="margin-bottom:12px">Plan</h2><div class="fields">
      <div class="field"><label for="plan">Plan</label><select id="plan"><option value="trial"${c.plan === 'trial' ? ' selected' : ''}>Free Trial</option><option value="paid"${c.plan === 'paid' ? ' selected' : ''}>Paid</option><option value="free"${c.plan === 'free' ? ' selected' : ''}>Free</option></select><small>${byStripe ? `Stripe keeps this one. ${c.period_end ? `Next payment ${day(c.period_end)}.` : ''}` : 'Paid here is for a plan paid outside Stripe.'}</small></div>
      <div class="field"><label for="ends">The Trial Ends</label><input id="ends" type="date" value="${esc(ends)}"><small>Through the end of that day.</small></div>
      <div class="field"><label for="ai">Claude Allowance Each Month</label><input id="ai" inputmode="decimal" placeholder="The usual" value="${c.ai_limit_own ? (c.ai_limit / 100).toFixed(2) : ''}"><small>In dollars. Blank is the usual for its plan.</small></div></div>
      <div class="field" style="margin-top:14px"><label for="note">Note</label><textarea id="note" rows="2" maxlength="2000">${esc(c.note)}</textarea><small>Only you see this.</small></div>
      <div class="row"><button class="act main">Save</button><button class="act bad" type="button" id="pause">${c.paused ? 'Start It Again' : 'Pause This Company'}</button></div></form>
    <div class="card"><h2 style="margin-bottom:6px">People</h2><div class="scroll" style="border:0"><table><tbody>${d.people
      .map((p) => `<tr><td><b>${esc(p.name)}</b><br><a class="small" href="mailto:${esc(p.email)}">${esc(p.email)}</a></td><td>${esc(ROLES[p.role] ?? p.role)}${p.active ? '' : '<br><span class="small quiet">Switched off</span>'}</td><td class="small quiet">${p.agreed ? 'Allowed Claude' : 'Has not allowed Claude'}</td></tr>`)
      .join('')}</tbody></table></div></div>
    <div class="card"><h2 style="margin-bottom:6px">What It Asked Claude This Month</h2>${d.tasks.length === 0 ? '<p class="quiet">Nothing yet.</p>' : `<table><tbody>${d.tasks.map((t) => `<tr><td>${esc(TASKS[t.task] ?? t.task)}</td><td class="n">${plural(t.asked, 'time')}</td><td class="n">${money(t.cents)}</td></tr>`).join('')}</tbody></table>`}</div>
    ${d.problems.length === 0 ? '' : `<div class="card"><h2 style="margin-bottom:6px">What Went Wrong</h2><table><tbody>${d.problems.map((p) => `<tr><td>${esc(PROBLEMS[p.kind] ?? p.kind)}<br><span class="small quiet">${esc(p.detail)}</span></td><td class="n small quiet">${when(p.at)}</td></tr>`).join('')}</tbody></table></div>`}`);
  $('all').addEventListener('click', showCompanies);
  $('pause').addEventListener('click', () => {
    void sure(
      c.paused ? `Start ${c.name} again?` : `Pause ${c.name}?`,
      c.paused ? 'Everyone there can add, change and send again.' : 'Everyone there can still look at and download everything, and the pages they sent stay open. Nothing can be added, changed or sent, and Claude stops, until you start it again.',
      c.paused ? 'Start It Again' : 'Pause',
      !c.paused,
    ).then((yes) => {
      if (yes) void doing(() => change(c, { paused: !c.paused }), c.paused ? 'Started again' : 'Paused');
    });
  });
  $('edit').addEventListener('submit', (e) => {
    e.preventDefault();
    const changes: Record<string, unknown> = {};
    const plan = $<HTMLSelectElement>('plan').value;
    const end = $<HTMLInputElement>('ends').value;
    const ai = $<HTMLInputElement>('ai').value.replace(/[$,\s]/g, '');
    const note = $<HTMLTextAreaElement>('note').value.trim();
    if (plan !== c.plan) changes.plan = plan;
    if (end && end !== ends) changes.trial_ends = new Date(`${end}T23:59:59`).toISOString();
    const cents = ai === '' ? null : Math.round(Number(ai) * 100);
    if (cents !== null && (!Number.isFinite(cents) || cents < 0)) return void doing(() => Promise.reject(new Error('The allowance has to be an amount in dollars.')));
    if (cents !== (c.ai_limit_own ? c.ai_limit : null)) changes.ai_cents = cents;
    if (note !== c.note) changes.note = note;
    if (Object.keys(changes).length === 0) return void doing(() => Promise.resolve(), 'Nothing to save');
    void doing(() => change(c, changes), 'Saved');
  });
}

function showSettings() {
  const s = overview.settings;
  const amount = (id: keyof Settings, label: string, hint: string) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" inputmode="decimal" value="${(Number(s[id]) / 100).toFixed(2)}"><small>${hint}</small></div>`;
  const count = (id: keyof Settings, label: string, hint: string) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="number" min="1" value="${s[id]}"><small>${hint}</small></div>`;
  frame(`
    <div class="card"><div class="row between"><h2>Claude for Everyone</h2>${pill(s.ai_on ? 'On' : 'Off', s.ai_on ? 'ok' : 'bad')}</div><p>One switch for every company at once, for a bill that looks wrong or answers that go bad. Everything else in the app keeps working.</p><div class="row"><button class="act ${s.ai_on ? 'bad' : 'main'}" id="ai">${s.ai_on ? 'Turn Claude Off Everywhere' : 'Turn Claude On Again'}</button></div></div>
    <div class="card"><div class="row between"><h2>New Companies</h2>${pill(s.signups_on ? 'Open' : 'Closed', s.signups_on ? 'ok' : 'bad')}</div><p>Whether someone new can start a company in the app. The companies here already are not touched.</p><div class="row"><button class="act" id="signups">${s.signups_on ? 'Stop New Companies' : 'Let New Companies Start'}</button></div></div>
    <form class="card" id="limits"><h2 style="margin-bottom:12px">Limits</h2><div class="fields">
      ${amount('ai_month_cents', 'The Whole App, Each Month', 'The most Claude can cost you across every company, in dollars.')}
      ${amount('trial_ai_cents', 'A Company on a Trial', 'Its Claude allowance each month, in dollars.')}
      ${amount('plan_ai_cents', 'A Company on a Plan', 'The same, unless you set its own.')}
      ${count('trial_days', 'Days in a Free Trial', 'For companies that start from now on.')}
      ${count('person_per_minute', 'One Person, Each Minute', 'Questions to Claude.')}
      ${count('person_per_day', 'One Person, Each Day', 'Questions to Claude.')}
      ${count('company_per_day', 'One Company, Each Day', 'Questions to Claude.')}
    </div><div class="row"><button class="act main">Save</button></div></form>`);
  const set = (changes: Partial<Settings>, said: string) =>
    doing(async () => {
      await rpc('console_set_settings', { p_changes: changes });
      await load();
      showSettings();
    }, said);
  $('ai').addEventListener('click', () => {
    if (!s.ai_on) return void set({ ai_on: true }, 'Claude is on again');
    void sure('Turn Claude off for every company?', 'Photos stop being marked and filled in, and nothing more is spent, until you turn it on again.', 'Turn It Off', true).then((yes) => {
      if (yes) void set({ ai_on: false }, 'Claude is off everywhere');
    });
  });
  $('signups').addEventListener('click', () => {
    if (!s.signups_on) return void set({ signups_on: true }, 'New companies can start');
    void sure('Stop new companies?', 'Anyone new who signs in is told to try again later.', 'Stop Them', true).then((yes) => {
      if (yes) void set({ signups_on: false }, 'No new companies');
    });
  });
  $('limits').addEventListener('submit', (e) => {
    e.preventDefault();
    const changes: Record<string, number> = {};
    for (const k of ['ai_month_cents', 'trial_ai_cents', 'plan_ai_cents', 'trial_days', 'person_per_minute', 'person_per_day', 'company_per_day'] as const) {
      const v = Number($<HTMLInputElement>(k).value.replace(/[$,\s]/g, ''));
      const n = Math.round(k.endsWith('_cents') ? v * 100 : v);
      if (!Number.isFinite(n) || n < 0) return void doing(() => Promise.reject(new Error(`${FIELDS[k]} has to be a number.`)));
      if (n !== s[k]) changes[k] = n;
    }
    if (Object.keys(changes).length === 0) return void doing(() => Promise.resolve(), 'Nothing to save');
    void set(changes as Partial<Settings>, 'Saved');
  });
}

async function showHistory() {
  const h = await rpc<History>('console_history');
  const changed = (l: History['log'][number]) =>
    Object.keys(l.detail.to ?? {})
      .map((k) => `${FIELDS[k] ?? k}: ${shown(k, l.detail.was?.[k])} to ${shown(k, l.detail.to?.[k])}`)
      .join('. ');
  frame(`
    <h2 style="margin:0 0 8px">What Went Wrong</h2><div class="scroll" style="margin-bottom:20px"><table><thead><tr><th>When</th><th>Company</th><th>What</th></tr></thead><tbody>${h.problems.length === 0 ? '<tr><td colspan="3" class="quiet">Nothing.</td></tr>' : h.problems.map((p) => `<tr><td class="small">${when(p.at)}</td><td>${esc(p.company ?? '')}</td><td>${esc(PROBLEMS[p.kind] ?? p.kind)}<br><span class="small quiet">${esc(p.detail)}</span></td></tr>`).join('')}</tbody></table></div>
    <h2 style="margin:0 0 8px">What Was Changed Here</h2><div class="scroll"><table><thead><tr><th>When</th><th>Who</th><th>What</th></tr></thead><tbody>${h.log.length === 0 ? '<tr><td colspan="3" class="quiet">Nothing yet.</td></tr>' : h.log.map((l) => `<tr><td class="small">${when(l.at)}</td><td class="small">${esc(l.who)}</td><td><b>${esc(l.company ?? 'Settings')}</b><br><span class="small">${esc(changed(l))}</span></td></tr>`).join('')}</tbody></table></div>`);
}

async function show(next: Tab) {
  tab = next;
  if (next === 'overview') showOverview();
  else if (next === 'companies') showCompanies();
  else if (next === 'settings') showSettings();
  else await doing(showHistory);
}

start('Console', 'For running Punch List. Sign in with your own email.', async () => {
  await load();
  await show('overview');
});
