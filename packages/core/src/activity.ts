// Activity: who did what on a job, in plain sentences. The database keeps it: a row for each item
// field that changed (item_history) and a row for everything else, photos, visits, lists sent and
// job setup (job_activity). Here it becomes the job's Activity screen and each item's History.
// Several changes one person makes to one item within a few minutes read as one line, so saving
// field by field does not flood the log.

import { readReasons, REASON_LABELS } from './companyRecord';
import { moneyText } from './damage';
import { featureOn } from './features';
import { KIND_LABELS } from './forms';
import { orderText } from './orders';
import { hoursText } from './time';
import { PART_LABELS } from './people';
import type { Comment, Company, CustomField, Item, ItemKind, Location, Person, TeamPart, Trade, Visit } from './types';
import { waitingOnText } from './waitingOn';

export type ActivityKind =
  | 'item_created'
  | 'item_changed'
  | 'photo_added'
  | 'photo_marked'
  | 'photo_removed'
  | 'visit_added'
  | 'visit_changed'
  | 'visit_removed'
  | 'visit_confirmed_by_company'
  | 'visit_change_asked'
  | 'list_sent'
  | 'list_undone'
  | 'location_added'
  | 'location_renamed'
  | 'location_removed'
  | 'location_restored'
  | 'company_added'
  | 'company_renamed'
  | 'company_trade_changed'
  | 'company_removed'
  | 'job_renamed'
  | 'job_address_changed'
  | 'job_closed'
  | 'job_reopened'
  | 'team_added'
  | 'team_changed'
  | 'team_removed'
  | 'comment_added'
  | 'item_marked_done'
  | 'plan_added'
  | 'plan_removed'
  | 'item_confirmed'
  | 'item_hours_given'
  | 'item_dates_given'
  | 'items_merged'
  | 'owner_item_added'
  | 'owner_signed_off';

export type ActivityDetail = Record<string, string | number | boolean | null>;

export interface Activity {
  id: string;
  jobId: string;
  itemId: string | null;
  /** Who did it; null when the database could not tell (an import, say). */
  personId: string | null;
  /** When, as an ISO time. */
  at: string;
  kind: ActivityKind;
  /** An item added or changed: the database column, and its value before and after, as text. */
  field?: string;
  before?: string | null;
  after?: string | null;
  /** Everything else: what it was about, as the database wrote it. */
  detail?: ActivityDetail;
  /** Brought in from Buildertrend rather than done in the app. */
  imported?: boolean;
}

// ---------- item changes, the way the database logs them ----------

/** Not logged: who and when are the entry itself. */
const NOT_LOGGED = new Set(['id', 'jobId', 'createdAt', 'createdBy', 'updatedAt']);

/** An item's field as its database column: companyId is company_id. */
export const columnOf = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** A value as text, the way the database writes it in the log. */
export function asText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  return JSON.stringify(value);
}

/** The fields that changed between two versions of an item, named and written the way the database logs them. */
export function itemChanges(before: Item, after: Item): { field: string; before: string | null; after: string | null }[] {
  const out: { field: string; before: string | null; after: string | null }[] = [];
  // Completed or opened again: the status says it, so the company's done mark going with it is not a line of its own.
  const statusMoved = before.status !== after.status;
  for (const key of Object.keys(after) as (keyof Item)[]) {
    if (NOT_LOGGED.has(key) || (key === 'markedDoneAt' && statusMoved)) continue;
    const was = asText(before[key]);
    const now = asText(after[key]);
    if (was !== now) out.push({ field: columnOf(key), before: was, after: now });
  }
  return out;
}

// ---------- in words ----------

export interface ActivityLookups {
  people: Map<string, string>;
  items: Map<string, Item>;
  locations: Map<string, string>;
  companies: Map<string, string>;
  trades: Map<string, string>;
  visits: Map<string, Pick<Visit, 'start' | 'days'>>;
  fields: Map<string, string>;
  /** Comments their writers took back: gone from Activity too. */
  takenBack: Set<string>;
  today: Date;
}

export function activityLookups(input: {
  people: Person[];
  items: Item[];
  locations: Location[];
  companies: Company[];
  trades: Trade[];
  visits: Visit[];
  customFields: CustomField[];
  comments?: Comment[];
  today?: Date;
}): ActivityLookups {
  return {
    people: new Map(input.people.map((p) => [p.id, p.name])),
    items: new Map(input.items.map((i) => [i.id, i])),
    locations: new Map(input.locations.map((l) => [l.id, l.label])),
    companies: new Map(input.companies.map((c) => [c.id, c.name])),
    trades: new Map(input.trades.map((t) => [t.id, t.name])),
    visits: new Map(input.visits.map((v) => [v.id, { start: v.start, days: v.days }])),
    fields: new Map(input.customFields.map((f) => [f.id, f.label])),
    takenBack: new Set((input.comments ?? []).filter((c) => c.removed).map((c) => c.id)),
    today: input.today ?? new Date(),
  };
}

/** One line of activity: who, what they did, and more about it. */
export interface ActivityLine {
  key: string;
  /** When, as an ISO time: the last of the changes it covers. */
  at: string;
  personId: string | null;
  /** "Jake Ross"; Buildertrend for an import; Someone when nobody is known. */
  who: string;
  itemId: string | null;
  /** What they did, read after their name: "added Touch up paint". */
  action: string;
  /** More about it, as short sentences, or empty: "Laundry 119. With a photo." */
  detail: string;
  /** The company, by id, when it did this on its own page: what Claude sums up on Activity. */
  fromCompany?: string;
  /** When the owner did this on their page. */
  fromOwner?: true;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "November 5", or "Tuesday, November 5", with the year when it is not this one. */
function dayWords(ymd: string, today: Date, weekday = false): string {
  const [y, m, d] = ymd.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const name = weekday ? `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ` : '';
  return `${name}${MONTHS[m - 1]} ${d}${y === today.getFullYear() ? '' : `, ${y}`}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "A, B and C" */
const listWords = (words: string[]) => (words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const clip = (text: string, max = 60) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const titleCase = (text: string) => text.replace(/\b\w/g, (c) => c.toUpperCase());
const sentence = (text: string) => (/[.!?…]$/.test(text) ? text : `${text}.`);

function parseList(text: string | null | undefined): string[] {
  if (!text) return [];
  try {
    const v: unknown = JSON.parse(text);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : [];
  } catch {
    return [];
  }
}

function parseObject(text: string | null | undefined): Record<string, unknown> {
  if (!text) return {};
  try {
    const v: unknown = JSON.parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function parseEntries(text: string | null | undefined): { id: string; text: string; done: boolean }[] {
  if (!text) return [];
  try {
    const v: unknown = JSON.parse(text);
    if (!Array.isArray(v)) return [];
    return v.flatMap((x) =>
      x && typeof x === 'object' && typeof (x as { id?: unknown }).id === 'string'
        ? [{ id: String((x as { id: string }).id), text: String((x as { text?: unknown }).text ?? ''), done: (x as { done?: unknown }).done === true }]
        : [],
    );
  } catch {
    return [];
  }
}

/** Which list it was: "the SMS Carpentry list", "the Owner list", "the whole job list". */
function listName(list: unknown, look: ActivityLookups): string {
  const key = String(list ?? '');
  if (key === 'job') return 'the whole job list';
  if (key === 'lookahead') return 'the Three Week Look Ahead';
  if (key === 'schedule') return 'the schedule to every company';
  if (key.startsWith('company:')) return `the ${look.companies.get(key.slice(8)) ?? 'company'} list`;
  if (key.startsWith('party:')) return `the ${titleCase(key.slice(6))} list`;
  return 'a list';
}

/** "Tuesday, November 3 to Wednesday, November 4, 2 days, confirmed". */
function visitWords(d: ActivityDetail, look: ActivityLookups): string {
  const start = typeof d.start === 'string' ? d.start : '';
  const days = typeof d.days === 'number' ? d.days : Number(d.days ?? 1);
  if (!start) return '';
  const parts = [dayWords(start, look.today, true), plural(days, 'day'), d.confirmed ? 'confirmed' : 'our best guess'];
  return parts.join(', ');
}

/**
 * What one field changed to, in words, for the detail line; nothing when it says nothing new. In
 * the job's Activity the line already names the item by its title, so a new title says what it
 * was before, and a draft's first title says nothing more.
 */
function fieldWords(field: string, before: string | null, after: string | null, look: ActivityLookups, forItem: boolean): string[] {
  switch (field) {
    case 'title':
      if (!forItem) return before?.trim() ? [`Renamed from ${before.trim()}`] : [];
      return after ? [`Title: ${after}`] : [];
    case 'description':
      return [after ? `Description: ${clip(after)}` : 'Description cleared'];
    case 'location_id':
      return [`Location: ${look.locations.get(after ?? '') ?? 'another location'}`];
    case 'company_id':
      return [after ? `Assigned to ${look.companies.get(after) ?? 'another company'}` : 'No longer assigned'];
    case 'assigned_to':
      return [after ? `Assigned to ${look.people.get(after) ?? 'someone'}` : 'No longer assigned'];
    case 'kind':
      return [`Type: ${KIND_LABELS[(after ?? '') as ItemKind] ?? after}`];
    case 'ready':
      return [after === 'true' ? 'Ready' : 'Not ready'];
    case 'waiting_on': {
      const list = parseList(after);
      return list.length > 0 ? [`Waiting on ${waitingOnText(list)}`] : [];
    }
    case 'waiting_on_items': {
      const titles = parseList(after).map((id) => look.items.get(id)?.title.trim() || 'another item');
      return titles.length > 0 ? [`Waiting on ${waitingOnText(titles)}`] : [];
    }
    case 'ready_by':
      return after ? [`Ready by ${dayWords(after, look.today)}`] : [];
    case 'po_or_co':
      return [after ? `Order: ${orderText(after)}` : 'Order cleared'];
    case 'hours': {
      const hours = after === null ? NaN : Number(after);
      return [Number.isFinite(hours) && hours > 0 ? `How long it takes: ${hoursText(hours)}` : 'How long it takes cleared'];
    }
    case 'visit_id': {
      const visit = after ? look.visits.get(after) : undefined;
      return [after ? (visit ? `On the visit ${dayWords(visit.start, look.today, true)}` : 'On a visit') : 'Off its visit'];
    }
    case 'priority':
      return [after === 'true' ? 'Priority' : 'No longer a priority'];
    case 'marked_done_at':
      return after ? ['Said to be done'] : ['Not done: back on the list'];
    case 'confirmed_at':
      return after ? ['Confirmed by the company'] : ['No longer confirmed, since the work changed'];
    case 'checklist': {
      const was = parseEntries(before);
      const now = parseEntries(after);
      const added = now.filter((e) => !was.some((w) => w.id === e.id));
      const ticked = now.filter((e) => e.done && was.some((w) => w.id === e.id && !w.done));
      const unticked = now.filter((e) => !e.done && was.some((w) => w.id === e.id && w.done));
      const out: string[] = [];
      if (added.length > 0) out.push(`${added.length === 1 ? 'A step' : `${added.length} steps`} added to the checklist`);
      if (ticked.length > 0) out.push(`Checked off ${listWords(ticked.map((e) => e.text.trim()).filter(Boolean)) || 'a step'}`);
      if (unticked.length > 0) out.push(`Unchecked ${listWords(unticked.map((e) => e.text.trim()).filter(Boolean)) || 'a step'}`);
      if (out.length === 0 && now.length < was.length) out.push('A step taken off the checklist');
      return out;
    }
    case 'company_start':
      return after ? [] : ["The company's days came off"];
    case 'company_end':
      return [];
    case 'material': {
      const m = parseObject(after);
      if (!m.state) return ['Nothing said about its material'];
      if (m.state === 'on_site') return ['Material on site'];
      return [`Material ordered${typeof m.expected === 'string' && m.expected ? `, expected ${dayWords(m.expected, look.today)}` : ''}`];
    }
    case 'damage': {
      const d = parseObject(after);
      if (!after || after === 'null') return ['No longer marked as damage'];
      const who = typeof d.companyId === 'string' ? look.companies.get(d.companyId) : null;
      const amount = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0);
      const parts = [amount(d.cost) ? `repair ${moneyText(amount(d.cost))}` : '', amount(d.hours) ? `${plural(amount(d.hours), 'hour')} of supervision` : '', amount(d.days) ? `${plural(amount(d.days), 'day')} on the schedule` : ''].filter(Boolean);
      return [`Damage${who ? ` by ${who}` : ''}${parts.length > 0 ? `: ${listWords(parts)}` : ''}`];
    }
    case 'reasons': {
      const list = readReasons(parseList(after));
      return [list.length > 0 ? `Why: ${listWords(list.map((r) => REASON_LABELS[r]))}` : 'No reason given'];
    }
    case 'plan_id':
      return [after ? 'Pinned on the plan' : 'Taken off the plan'];
    case 'extra': {
      const was = parseObject(before);
      const now = parseObject(after);
      const out: string[] = [];
      for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
        if (JSON.stringify(was[key] ?? null) === JSON.stringify(now[key] ?? null)) continue;
        const label = look.fields.get(key) ?? 'A field';
        const value = now[key];
        out.push(value === null || value === undefined || value === '' ? `${label} cleared` : `${label}: ${value === true ? 'Yes' : value === false ? 'No' : String(value)}`);
      }
      return out;
    }
    default:
      return [];
  }
}

/** Fields that are not worth a line: they follow from others, or the database sets them. */
// The trade follows the company (the company's trade on the job), so a change to it says nothing new.
/** Changes made to many items at once that read as one line on the job. */
const BULK_FIELDS = new Set(['status', 'assigned_to', 'company_id', 'location_id']);

const QUIET = new Set(['bought_out', 'number', 'source', 'bt_external_id', 'org', 'completed_by', 'completed_at', 'job_id', 'trade_id', 'position', 'pin_x', 'pin_y']);

/** A field whose changes say nothing: the ones above, and the ones that belong to a part of the app that is switched off. */
function quiet(field: string): boolean {
  if (QUIET.has(field)) return true;
  if (field === 'kind') return !featureOn('types');
  if (field === 'po_or_co') return !featureOn('types') && !featureOn('orders');
  if (field === 'hours') return !featureOn('hours');
  if (field === 'visit_id') return !featureOn('visits');
  return false;
}

type Kind = 'create' | 'status' | 'change' | 'photo' | 'locations' | 'bulk' | 'bulkChange' | 'broughtIn' | 'other';

function classOf(e: Activity): Kind {
  // Something the owner added on their page is the item's start, with its photo.
  if (e.kind === 'item_created' || e.kind === 'owner_item_added') return 'create';
  if (e.kind === 'item_changed') return e.field === 'status' || e.field === 'completed_by' || e.field === 'completed_at' ? 'status' : 'change';
  if (e.kind === 'photo_added' || e.kind === 'photo_marked' || e.kind === 'photo_removed') return 'photo';
  if (e.kind === 'location_added') return 'locations';
  // A comment is its own line, never folded into changes to its item.
  return 'other';
}

interface Group {
  kind: Kind;
  personId: string | null;
  itemId: string | null;
  first: number;
  last: number;
  entries: Activity[];
}

/** Changes close together by the same person on the same item read as one. */
const TOGETHER_MS = 10 * 60 * 1000;

function joins(g: Group, e: Activity, kind: Kind, t: number): boolean {
  if (g.personId !== e.personId || t - g.last > TOGETHER_MS) return false;
  if (kind === 'locations') return g.kind === 'locations';
  if (kind === 'other' || !e.itemId || g.itemId !== e.itemId) return false;
  if (g.kind === 'status') return kind === 'status' && t - g.first < 2000;
  if (kind === 'status' || kind === 'create') return false;
  return g.kind === 'create' || g.kind === 'change' || g.kind === 'photo';
}

/**
 * The activity as lines, newest first. forItem: one item's History, where the item is "it" rather
 * than its title.
 */
export function activityLines(entries: Activity[], look: ActivityLookups, options: { forItem?: boolean } = {}): ActivityLine[] {
  const sorted = [...entries].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  // Items put on a visit, or taken off it, as it was scheduled, changed or removed belong to the
  // visit's line rather than a line each. An item's own History keeps them.
  const onVisit = new Map<string, number>();
  const folded = new Set<string>();
  // Assigned To is a company or someone on the team: assigning one clears the other, which says
  // nothing more than the assigning does.
  const OTHER: Record<string, string> = { company_id: 'assigned_to', assigned_to: 'company_id' };
  for (const e of sorted) {
    const other = e.kind === 'item_changed' && e.field && !e.after ? OTHER[e.field] : undefined;
    if (!other) continue;
    const t = Date.parse(e.at);
    const assigned = sorted.some(
      (f) => f.kind === 'item_changed' && f.field === other && !!f.after && f.itemId === e.itemId && f.personId === e.personId && Math.abs(Date.parse(f.at) - t) <= 5000,
    );
    if (assigned) folded.add(e.id);
  }
  if (!options.forItem) {
    for (const v of sorted) {
      if (v.kind !== 'visit_added' && v.kind !== 'visit_changed' && v.kind !== 'visit_removed') continue;
      const id = String(v.detail?.visit_id ?? '');
      const t = Date.parse(v.at);
      let put = 0;
      for (const e of sorted) {
        if (e.kind !== 'item_changed' || e.field !== 'visit_id' || folded.has(e.id) || e.personId !== v.personId) continue;
        if (Math.abs(Date.parse(e.at) - t) > 2 * 60 * 1000 || (e.after !== id && e.before !== id)) continue;
        if (e.after === id) put += 1;
        folded.add(e.id);
      }
      onVisit.set(v.id, put);
    }
  }
  // Something the owner added reads as theirs: the database's own note of the new draft says nothing more.
  const fromOwner = new Set(sorted.filter((e) => e.kind === 'owner_item_added' && e.itemId).map((e) => e.itemId!));
  for (const e of sorted) if (e.kind === 'item_created' && e.itemId && fromOwner.has(e.itemId)) folded.add(e.id);
  const groups: Group[] = [];
  // Many items added at once, by Paste, a template, Say It or Read a List, read as one line on the job.
  if (!options.forItem) {
    const sourceOf = (e: Activity) => (e.kind === 'item_created' && e.itemId ? look.items.get(e.itemId)?.source : undefined);
    let run: Activity[] = [];
    const flush = () => {
      if (run.length > 1) {
        for (const e of run) folded.add(e.id);
        groups.push({ kind: 'bulk', personId: run[0]!.personId, itemId: null, first: Date.parse(run[0]!.at), last: Date.parse(run[run.length - 1]!.at), entries: run });
      }
      run = [];
    };
    for (const e of sorted) {
      const source = sourceOf(e);
      if (source !== 'copy' && source !== 'template' && source !== 'said' && source !== 'import') continue;
      const prev = run[run.length - 1];
      if (prev && (prev.personId !== e.personId || sourceOf(prev) !== source || Date.parse(e.at) - Date.parse(prev.at) > 5000)) flush();
      run.push(e);
    }
    flush();
    // A job brought up to date with its list in Buildertrend: everything that changed on several
    // items at once reads as one line on the job. An item's own History keeps each change.
    let brought: Activity[] = [];
    const land = () => {
      if (new Set(brought.map((e) => e.itemId)).size > 1) {
        for (const e of brought) folded.add(e.id);
        groups.push({ kind: 'broughtIn', personId: null, itemId: null, first: Date.parse(brought[0]!.at), last: Date.parse(brought[brought.length - 1]!.at), entries: brought });
      }
      brought = [];
    };
    for (const e of sorted) {
      if (e.kind !== 'item_changed' || !e.imported || e.personId !== null || folded.has(e.id)) continue;
      const prev = brought[brought.length - 1];
      if (prev && (prev.jobId !== e.jobId || Date.parse(e.at) - Date.parse(prev.at) > 5000)) land();
      brought.push(e);
    }
    land();
    // The same change to several items at once (completed, assigned, moved, picked together) reads as one line too.
    const runs = new Map<string, Activity[]>();
    const close = (key: string) => {
      const list = runs.get(key);
      runs.delete(key);
      if (!list || new Set(list.map((e) => e.itemId)).size < 2) return;
      for (const e of list) folded.add(e.id);
      groups.push({ kind: 'bulkChange', personId: list[0]!.personId, itemId: null, first: Date.parse(list[0]!.at), last: Date.parse(list[list.length - 1]!.at), entries: list });
    };
    for (const e of sorted) {
      if (e.kind !== 'item_changed' || folded.has(e.id) || !e.field || !BULK_FIELDS.has(e.field)) continue;
      const key = `${e.personId}|${e.field}|${e.after ?? ''}|${e.field === 'status' ? (e.before ?? '') : ''}`;
      const list = runs.get(key);
      if (list && Date.parse(e.at) - Date.parse(list[list.length - 1]!.at) > 5000) close(key);
      runs.set(key, [...(runs.get(key) ?? []), e]);
    }
    for (const key of [...runs.keys()]) close(key);
  }
  for (const e of sorted) {
    if (folded.has(e.id)) continue;
    const kind = classOf(e);
    const t = Date.parse(e.at);
    const last = groups[groups.length - 1];
    // A later change to the same item still joins its group when other people's lines came between.
    const open = kind === 'locations' ? last : [...groups].reverse().find((g) => g.itemId === e.itemId && g.itemId !== null);
    const g = open && joins(open, e, kind, t) ? open : undefined;
    if (g) {
      g.entries.push(e);
      g.last = t;
    } else {
      groups.push({ kind, personId: e.personId, itemId: e.itemId, first: t, last: t, entries: [e] });
    }
  }
  const lines: ActivityLine[] = [];
  for (const g of groups) {
    const line = lineFor(g, look, options.forItem ?? false, onVisit);
    if (line) lines.push(line);
  }
  return lines.sort((a, b) => b.at.localeCompare(a.at) || b.key.localeCompare(a.key));
}

function whoOf(g: Group, look: ActivityLookups): string {
  if (g.personId) return look.people.get(g.personId) ?? 'Someone';
  return g.entries.some((e) => e.imported) ? 'Buildertrend' : 'Someone';
}

function lineFor(g: Group, look: ActivityLookups, forItem: boolean, onVisit: Map<string, number>): ActivityLine | null {
  const first = g.entries[0]!;
  const lastEntry = g.entries[g.entries.length - 1]!;
  const base = { key: first.id, at: lastEntry.at, personId: g.personId, who: whoOf(g, look), itemId: g.itemId };
  const done = (action: string, details: string[] = []): ActivityLine => ({
    ...base,
    action,
    detail: details.filter(Boolean).map(sentence).join(' '),
  });

  if (g.kind === 'bulkChange') {
    const ids = [...new Set(g.entries.map((e) => e.itemId).filter((id): id is string => !!id))];
    const n = ids.length;
    const places = [...new Set(ids.map((id) => look.locations.get(look.items.get(id)?.locationId ?? '') ?? '').filter(Boolean))];
    const where = places.length <= 3 ? listWords(places) : `${places.slice(0, 2).join(', ')} and ${places.length - 2} more locations`;
    const { field, after, before } = first;
    if (field === 'assigned_to') return done(after ? `assigned ${n} items to ${look.people.get(after) ?? 'someone'}` : `unassigned ${n} items`, [where]);
    if (field === 'company_id') return done(after ? `assigned ${n} items to ${look.companies.get(after) ?? 'another company'}` : `unassigned ${n} items`, [where]);
    if (field === 'location_id') {
      const from = [...new Set(g.entries.map((e) => look.locations.get(e.before ?? '') ?? ''))];
      return done(`moved ${n} items to ${look.locations.get(after ?? '') ?? 'another location'}`, [from.length === 1 && from[0] ? `From ${from[0]}` : '']);
    }
    if (after === 'complete') return done(`completed ${n} items`, [where]);
    if (after === 'removed') return done(`removed ${n} items from the list`, [where]);
    return done(before === 'complete' ? `reopened ${n} items` : `restored ${n} items to the list`, [where]);
  }

  if (g.kind === 'broughtIn') {
    const ids = [...new Set(g.entries.map((e) => e.itemId).filter((id): id is string => !!id))];
    const places = [...new Set(ids.map((id) => look.locations.get(look.items.get(id)?.locationId ?? '') ?? '').filter(Boolean))];
    const where = places.length <= 3 ? listWords(places) : `${places.slice(0, 2).join(', ')} and ${places.length - 2} more locations`;
    // What it did, the plainest first: how many it completed, how many a company marked done and
    // are to check, and how many of the rest are now ready.
    const which = (is: (e: Activity) => boolean) => new Set(g.entries.filter(is).map((e) => e.itemId));
    const completed = which((e) => e.field === 'status' && e.after === 'complete');
    const toCheck = which((e) => e.field === 'marked_done_at' && !!e.after && !completed.has(e.itemId));
    const ready = which((e) => e.field === 'ready' && e.after === 'true' && !completed.has(e.itemId) && !toCheck.has(e.itemId));
    const what = [completed.size > 0 ? `${completed.size} completed` : '', toCheck.size > 0 ? `${toCheck.size} to check` : '', ready.size > 0 ? `${ready.size} now ready` : '']
      .filter(Boolean)
      .join(', ');
    return done(`updated ${ids.length} items from a list`, [what, where]);
  }

  if (g.kind === 'bulk') {
    const items = g.entries.flatMap((e) => (e.itemId && look.items.get(e.itemId) ? [look.items.get(e.itemId)!] : []));
    const places = [...new Set(items.map((i) => look.locations.get(i.locationId) ?? '').filter(Boolean))];
    const where = places.length <= 3 ? listWords(places) : `${places.slice(0, 2).join(', ')} and ${places.length - 2} more locations`;
    const n = g.entries.length;
    const source = items[0]?.source;
    const how = source === 'template' ? `added ${n} items from a template` : source === 'said' ? `said ${n} items` : source === 'import' ? `added ${n} items from a list` : `pasted ${n} items`;
    return done(how, [where]);
  }

  if (first.kind === 'item_marked_done') {
    const d = first.detail ?? {};
    const companyName = look.companies.get(String(d.company_id ?? '')) ?? 'The company';
    const named = typeof d.author_name === 'string' && d.author_name.trim() !== '' ? d.author_name.trim() : '';
    const item = g.itemId ? look.items.get(g.itemId) : undefined;
    const title = forItem ? 'it' : item?.title.trim() || 'an item';
    return {
      ...base,
      who: named ? `${named} at ${companyName}` : companyName,
      fromCompany: String(d.company_id ?? ''),
      action: `marked ${title} done`,
      detail: [forItem ? '' : (look.locations.get(item?.locationId ?? '') ?? ''), 'For your team to check'].filter(Boolean).map(sentence).join(' '),
    };
  }

  // A company's time for an item says nothing while times are switched off.
  if (first.kind === 'item_hours_given' && !featureOn('hours')) return null;
  if (first.kind === 'item_confirmed' || first.kind === 'item_hours_given' || first.kind === 'item_dates_given') {
    const d = first.detail ?? {};
    const companyName = look.companies.get(String(d.company_id ?? '')) ?? 'The company';
    const named = typeof d.author_name === 'string' && d.author_name.trim() !== '' ? d.author_name.trim() : '';
    const item = g.itemId ? look.items.get(g.itemId) : undefined;
    const many = typeof d.items === 'number' ? d.items : 1;
    const title = many > 1 ? `${many} items` : forItem ? 'it' : item?.title.trim() || 'an item';
    const day = (v: unknown) => (typeof v === 'string' && v ? dayWords(v, look.today) : '');
    const days = day(d.start) === day(d.end) ? day(d.start) : `${day(d.start)} to ${day(d.end)}`;
    const hours = typeof d.hours === 'number' ? d.hours : typeof d.hours === 'string' && d.hours.trim() !== '' ? Number(d.hours) : null;
    const action =
      first.kind === 'item_confirmed'
        ? `confirmed ${title}`
        : first.kind === 'item_dates_given'
          ? days
            ? `will do ${title} ${days}`
            : `took its days off ${title}`
        : hours !== null && Number.isFinite(hours) && hours > 0
          ? `said ${title} takes about ${hoursText(hours)}`
          : `took the time off ${title}`;
    return {
      ...base,
      who: named ? `${named} at ${companyName}` : companyName,
      fromCompany: String(d.company_id ?? ''),
      action,
      detail: [forItem ? '' : (look.locations.get(item?.locationId ?? '') ?? ''), 'From their page'].filter(Boolean).map(sentence).join(' '),
    };
  }

  if (first.kind === 'items_merged') {
    // Two items that were the same work: the one kept took the other's photos and comments.
    const d = first.detail ?? {};
    const num = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v !== '') ? `#${v} ` : '');
    const from = `${num(d.from_number)}${String(d.from_title ?? '').trim() || 'an item'}`;
    const into = forItem ? 'this one' : `${num(d.into_number)}${String(d.into_title ?? '').trim() || 'another item'}`;
    const moved = [Number(d.photos) > 0 ? `${d.photos} ${Number(d.photos) === 1 ? 'photo' : 'photos'}` : '', Number(d.comments) > 0 ? `${d.comments} ${Number(d.comments) === 1 ? 'comment' : 'comments'}` : '']
      .filter(Boolean)
      .join(' and ');
    return done(`merged ${from} into ${into}`, [moved ? `Its ${moved} came along` : 'It was the same work']);
  }

  if (g.kind === 'photo' && g.entries.every((e) => e.kind === 'photo_added' && e.detail?.done === true)) {
    // Photos of the finished work: from the company's page as it marks the work done, or taken by the team.
    const d = first.detail ?? {};
    const item = g.itemId ? look.items.get(g.itemId) : undefined;
    const title = forItem ? 'it' : item?.title.trim() || 'an item';
    const n = g.entries.length;
    const action = `added ${n === 1 ? 'a done photo' : `${n} done photos`} to ${title}`;
    const where = forItem ? '' : (look.locations.get(item?.locationId ?? '') ?? '');
    if (d.from_company === true) {
      const companyName = look.companies.get(String(d.company_id ?? '')) ?? 'The company';
      const named = typeof d.author_name === 'string' && d.author_name.trim() !== '' ? d.author_name.trim() : '';
      return {
        ...base,
        who: named ? `${named} at ${companyName}` : companyName,
        fromCompany: String(d.company_id ?? ''),
        action,
        detail: [where, 'From their page'].filter(Boolean).map(sentence).join(' '),
      };
    }
    return done(action, [where]);
  }

  if (first.kind === 'plan_added' || first.kind === 'plan_removed') {
    const d = first.detail ?? {};
    const name = typeof d.name === 'string' && d.name.trim() ? d.name.trim() : 'a plan';
    return done(first.kind === 'plan_added' ? `added the plan ${name}` : `took off the plan ${name}`);
  }

  if (first.kind === 'comment_added') {
    // An item's own Comments show its comments; its History does not repeat them.
    const d = first.detail ?? {};
    if (forItem || look.takenBack.has(String(d.comment_id ?? ''))) return null;
    const companyName = look.companies.get(String(d.company_id ?? '')) ?? 'the company';
    const named = typeof d.author_name === 'string' && d.author_name.trim() !== '' ? d.author_name.trim() : '';
    const who = d.from_company === true ? (named ? `${named} at ${companyName}` : companyName) : base.who;
    const item = g.itemId ? look.items.get(g.itemId) : undefined;
    const on = g.itemId ? item?.title.trim() || 'an item' : `the ${companyName} list`;
    const where = item ? (look.locations.get(item.locationId) ?? '') : '';
    return {
      ...base,
      who,
      ...(d.from_company === true ? { fromCompany: String(d.company_id ?? '') } : {}),
      action: d.internal === true ? `added an internal note on ${on}` : `commented on ${on}`,
      detail: [where, clip(String(d.body ?? ''), 140)].filter(Boolean).map(sentence).join(' '),
    };
  }

  if (first.kind === 'owner_item_added') {
    // From the owner's page: what they want looked at, in their words, with their photo.
    const d = first.detail ?? {};
    const named = typeof d.author_name === 'string' && d.author_name.trim() !== '' ? d.author_name.trim() : '';
    const item = g.itemId ? look.items.get(g.itemId) : undefined;
    const photos = g.entries.filter((e) => e.kind === 'photo_added').length;
    return {
      ...base,
      who: named ? `${named}, the owner` : 'The owner',
      fromOwner: true,
      action: forItem ? 'added it from their page' : 'added something to look at',
      detail: [
        forItem ? '' : (look.locations.get(item?.locationId ?? '') ?? ''),
        forItem ? '' : clip(item?.description ?? '', 140),
        photos > 0 ? (photos === 1 ? 'With a photo' : `With ${plural(photos, 'photo')}`) : '',
      ]
        .filter(Boolean)
        .map(sentence)
        .join(' '),
    };
  }

  if (g.itemId) {
    const item = look.items.get(g.itemId);
    const created = g.entries.find((e) => e.kind === 'item_created');
    const title = forItem ? 'it' : item?.title.trim() || created?.after?.trim() || 'a draft';
    const where = forItem ? '' : (look.locations.get(item?.locationId ?? '') ?? '');
    const photos = g.entries.filter((e) => e.kind === 'photo_added').length;
    const marked = g.entries.some((e) => e.kind === 'photo_marked');
    const removedPhotos = g.entries.filter((e) => e.kind === 'photo_removed').length;
    const photoWords = [
      photos > 0 ? `With ${photos === 1 ? 'a photo' : plural(photos, 'photo')}${marked ? ', marked up' : ''}` : marked ? 'Photo marked up' : '',
      removedPhotos > 0 ? `${removedPhotos === 1 ? 'A photo' : plural(removedPhotos, 'photo')} removed` : '',
    ];

    if (g.kind === 'create') return done(`added ${title}`, [where, ...photoWords]);

    if (g.kind === 'status') {
      const s = g.entries.find((e) => e.field === 'status');
      if (!s) return null;
      if (s.after === 'complete') return done(`completed ${title}`, [where]);
      if (s.after === 'removed') return done(`removed ${title} from the list`, [where]);
      if (s.before === 'complete') return done(`reopened ${title}`, [where]);
      return done(`restored ${title} to the list`, [where]);
    }

    // Changes, with any photos: each field from where it started to where it ended.
    const net = new Map<string, { before: string | null; after: string | null }>();
    for (const e of g.entries) {
      if (e.kind !== 'item_changed' || !e.field || quiet(e.field)) continue;
      const was = net.get(e.field);
      net.set(e.field, { before: was ? was.before : (e.before ?? null), after: e.after ?? null });
    }
    for (const [field, { before, after }] of net) if (before === after) net.delete(field);
    const fields = [...net.keys()];
    const wordsOf = (list: string[]) => list.flatMap((f) => fieldWords(f, net.get(f)!.before, net.get(f)!.after, look, forItem));
    const words = wordsOf(fields);

    if (fields.length === 0) {
      if (photos > 0) return done(`added ${photos === 1 ? 'a photo' : plural(photos, 'photo')} to ${title}`, [where, marked ? 'Marked up' : '']);
      if (marked) return done(`marked up the photo on ${title}`, [where]);
      if (removedPhotos > 0) return done(`removed ${removedPhotos === 1 ? 'a photo' : plural(removedPhotos, 'photo')} from ${title}`, [where]);
      return null;
    }
    const finished = net.get('unfinished');
    if (finished && finished.after === 'false') {
      return done(`put ${title} on the lists`, [where, ...wordsOf(fields.filter((f) => f !== 'unfinished')), ...photoWords]);
    }
    const only = (...names: string[]) => fields.every((f) => names.includes(f));
    if (only('ready', 'waiting_on', 'waiting_on_items', 'ready_by') && net.has('ready')) {
      const ready = net.get('ready')!.after === 'true';
      const rest = ready ? [] : wordsOf(fields.filter((f) => f !== 'ready'));
      return done(`marked ${title} ${ready ? 'ready' : 'not ready'}`, [where, ...rest, ...photoWords]);
    }
    // Assigned To is a company or someone on the team: picking one clears the other, and a new
    // company takes the item off the old one's visit.
    if (only('assigned_to', 'company_id', 'visit_id') && (net.has('assigned_to') || net.has('company_id'))) {
      const company = net.get('company_id')?.after;
      const person = net.get('assigned_to')?.after;
      const to = company ? (look.companies.get(company) ?? 'another company') : person ? (look.people.get(person) ?? 'someone') : null;
      const offVisit = net.has('visit_id') && !net.get('visit_id')!.after ? ['Off its visit'] : [];
      return to ? done(`assigned ${title} to ${to}`, [where, ...offVisit, ...photoWords]) : done(`unassigned ${title}`, [where, ...photoWords]);
    }
    if (only('location_id')) {
      return done(`moved ${title} to ${look.locations.get(net.get('location_id')!.after ?? '') ?? 'another location'}`, photoWords);
    }
    if (only('visit_id')) {
      const to = net.get('visit_id')!.after;
      const visit = to ? look.visits.get(to) : undefined;
      if (!to) return done(`took ${title} off its visit`, [where, ...photoWords]);
      return done(`scheduled ${title}`, [where, visit ? `On the visit ${dayWords(visit.start, look.today, true)}` : '', ...photoWords]);
    }
    return done(`changed ${title}`, [...(forItem ? [] : [where]), ...words, ...photoWords]);
  }

  // Visits say nothing while they are switched off.
  if (!featureOn('visits') && first.kind.startsWith('visit_')) return null;
  // The company's answer on its dates, from its page: under the name its person typed.
  if (first.kind === 'visit_confirmed_by_company' || first.kind === 'visit_change_asked') {
    const d = first.detail ?? {};
    const companyName = look.companies.get(String(d.company_id ?? '')) ?? 'The company';
    const named = typeof d.author_name === 'string' && d.author_name.trim() !== '' ? d.author_name.trim() : '';
    const who = named ? `${named} at ${companyName}` : companyName;
    const when = (start: unknown, days: unknown) =>
      typeof start === 'string' && start ? `${dayWords(start, look.today, true)}, ${plural(typeof days === 'number' ? days : Number(days ?? 1), 'day')}` : '';
    if (first.kind === 'visit_confirmed_by_company') {
      return { ...base, who, action: 'confirmed its visit', detail: [when(d.start, d.days)].filter(Boolean).map(sentence).join(' ') };
    }
    return {
      ...base,
      who,
      action: 'asked to move its visit',
      detail: [`To ${when(d.start, d.days)}`, `Booked for ${when(d.was_start, d.was_days)}`].map(sentence).join(' '),
    };
  }

  // Everything that is not one item.
  const d = first.detail ?? {};
  const put = onVisit.get(first.id) ?? 0;
  const items = put > 0 ? plural(put, 'item') : '';
  const company = (id: unknown) => look.companies.get(String(id ?? '')) ?? 'a company';
  const trade = (id: unknown) => look.trades.get(String(id ?? '')) ?? 'another trade';
  const person = (id: unknown) => look.people.get(String(id ?? '')) ?? 'someone';
  const part = (p: unknown) => PART_LABELS[String(p ?? '') as TeamPart] ?? 'Field';
  switch (first.kind) {
    case 'owner_signed_off': {
      const named = typeof d.author_name === 'string' && d.author_name.trim() !== '' ? d.author_name.trim() : '';
      const open = Number(d.open ?? 0);
      return {
        ...base,
        who: named ? `${named}, the owner` : 'The owner',
        fromOwner: true,
        action: typeof d.label === 'string' && d.label.trim() ? `signed off ${d.label.trim()}` : 'signed off the job',
        detail: sentence(open > 0 ? `${plural(open, 'item')} still open then` : 'Nothing was open'),
      };
    }
    case 'location_added': {
      const labels = g.entries.map((e) => String(e.detail?.label ?? '')).filter(Boolean);
      if (labels.length === 1) return done(`added the location ${labels[0]}`);
      return done(`added ${plural(labels.length, 'location')}`, [clip(labels.join(', '), 120)]);
    }
    case 'location_renamed':
      return done(`renamed ${String(d.from ?? 'a location')} to ${String(d.to ?? '')}`);
    case 'location_removed':
      return done(`removed ${String(d.label ?? 'a location')} from the job`);
    case 'location_restored':
      return done(`brought back ${String(d.label ?? 'a location')}`);
    case 'company_added':
      return done(`added ${company(d.company_id)} to the job`, [trade(d.trade_id)]);
    case 'company_renamed':
      return done(`renamed ${String(d.from ?? 'a company')} to ${String(d.to ?? '')}`);
    case 'company_trade_changed':
      return done(`changed the trade for ${company(d.company_id)}`, [`Now ${trade(d.to)}`]);
    case 'company_removed':
      return done(`removed ${company(d.company_id)} from the job`, [trade(d.trade_id)]);
    case 'team_added':
      return done(`put ${person(d.person_id)} on the team`, [part(d.part)]);
    case 'team_changed':
      return done(`made ${person(d.person_id)} the job's ${part(d.part)}`, [`Was ${part(d.was_part)}`]);
    case 'team_removed':
      return done(`took ${person(d.person_id)} off the team`);
    case 'job_closed':
      return done('closed the job');
    case 'job_reopened':
      return done('opened the job again');
    case 'job_renamed':
      return done(`renamed the job to ${String(d.to ?? '')}`);
    case 'job_address_changed':
      return done(d.to ? `changed the job's address to ${String(d.to)}` : `cleared the job's address`);
    case 'visit_added':
      return done(`scheduled ${company(d.company_id)}`, [visitWords(d, look), items]);
    case 'visit_changed': {
      const confirmedNow = d.confirmed === true && d.was_confirmed === false;
      const moved = d.start !== d.was_start || d.days !== d.was_days;
      if (confirmedNow && !moved) return done(`confirmed the visit for ${company(d.company_id)}`, [visitWords(d, look), items]);
      return done(`changed the visit for ${company(d.company_id)}`, [`Now ${visitWords(d, look)}`, items]);
    }
    case 'visit_removed':
      return done(`removed the visit for ${company(d.company_id)}`, [visitWords(d, look)]);
    case 'list_sent': {
      const n = typeof d.items === 'number' ? d.items : null;
      return done(`sent ${listName(d.list, look)}`, [n !== null ? plural(n, 'item') : '']);
    }
    case 'list_undone':
      return done(`undid sending ${listName(d.list, look)}`);
    default:
      return null;
  }
}
