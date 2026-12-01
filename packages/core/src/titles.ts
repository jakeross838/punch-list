// Titles: the standard list makes the same work read the same way everywhere ("Install toilet"),
// and each standard title knows its trade, so picking one fills in the trade and the company, and
// how long the work usually takes, so it fills in the estimated time too.

import type { Item, JobCompany, RoomKind, StandardTitle } from './types';

export interface TitleSuggestion {
  title: string;
  tradeId: string | null;
  /** How long the work usually takes, in hours, when the list or this job says. */
  hours: number | null;
}

/** Proper capitalization for a title: the first letter capital, single spaces, no closing period. */
export function tidyTitle(text: string): string {
  const t = text.trim().replace(/\s+/g, ' ').replace(/[.]+$/, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * Titles that start the way the typing does, or have a word that does: whole-title matches
 * first, then the most used. Titles already used on this job count as uses. Each title once.
 */
export function suggestTitles(query: string, library: StandardTitle[], jobItems: Item[] = [], limit = 5): TitleSuggestion[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
  if (q === '') return [];
  const pool = new Map<string, { title: string; tradeId: string | null; uses: number; approved: boolean; hours: number | null }>();
  for (const t of library) {
    const key = t.title.toLowerCase();
    const seen = pool.get(key);
    if (!seen || t.uses > seen.uses) pool.set(key, { title: t.title, tradeId: t.tradeId, uses: t.uses, approved: t.approved, hours: t.hours });
  }
  for (const item of jobItems) {
    if (item.status === 'removed') continue;
    const key = item.title.toLowerCase();
    const seen = pool.get(key);
    if (seen) seen.uses += 1;
    else pool.set(key, { title: item.title, tradeId: item.tradeId, uses: 1, approved: false, hours: null });
  }

  const scored: { s: TitleSuggestion; rank: number; uses: number; approved: boolean }[] = [];
  for (const [key, t] of pool) {
    if (key === q) continue;
    const rank = key.startsWith(q) ? 0 : key.split(' ').some((w, i) => i > 0 && w.startsWith(q)) || key.includes(` ${q}`) ? 1 : -1;
    if (rank < 0) continue;
    scored.push({ s: { title: t.title, tradeId: t.tradeId, hours: t.hours }, rank, uses: t.uses, approved: t.approved });
  }
  return scored
    .sort((a, b) => a.rank - b.rank || Number(b.approved) - Number(a.approved) || b.uses - a.uses || a.s.title.localeCompare(b.s.title))
    .slice(0, limit)
    .map((x) => ({ ...x.s, hours: x.s.hours ?? hoursForTitle(x.s.title, [], jobItems) }));
}

/**
 * A title the company knows: one on its standard list, or wording already used on an item on any of
 * its jobs. Typing a title offers these, so the same work reads the same way everywhere without
 * anyone setting a list up first.
 */
export interface KnownTitle {
  title: string;
  /** The trade it goes to: the standard list's, or else the one it was given most often. */
  tradeId: string | null;
  /** How long the work usually takes, when the standard list says. */
  hours: number | null;
  /** On the standard list. */
  approved: boolean;
  /** How often it is used, on items and as the standard list counts. */
  uses: number;
  /** How often in each kind of room. */
  rooms: Partial<Record<RoomKind, number>>;
}

const titleKey = (title: string) => title.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Every title the company knows, from its standard list and from the items on all of its jobs.
 * Removed items, drafts and items with no title do not count. kindOf says what kind of room an
 * item's location is, from its name.
 */
export function knownTitles(
  library: StandardTitle[],
  items: Pick<Item, 'title' | 'tradeId' | 'status' | 'unfinished' | 'locationId'>[],
  kindOf: (locationId: string) => RoomKind | null,
): KnownTitle[] {
  const pool = new Map<string, KnownTitle & { trades: Map<string, number>; listed: boolean }>();
  for (const i of items) {
    if (i.status === 'removed' || i.unfinished) continue;
    const key = titleKey(i.title);
    if (key === '') continue;
    let t = pool.get(key);
    if (!t) {
      t = { title: tidyTitle(i.title), tradeId: null, hours: null, approved: false, uses: 0, rooms: {}, trades: new Map(), listed: false };
      pool.set(key, t);
    }
    t.uses += 1;
    if (i.tradeId) t.trades.set(i.tradeId, (t.trades.get(i.tradeId) ?? 0) + 1);
    const kind = kindOf(i.locationId);
    if (kind) t.rooms[kind] = (t.rooms[kind] ?? 0) + 1;
  }
  for (const t of pool.values()) t.tradeId = [...t.trades].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  // The standard list has the last word on a title it has: its wording, its trade and its time.
  for (const l of [...library].sort((a, b) => b.uses - a.uses)) {
    const key = titleKey(l.title);
    if (key === '') continue;
    let t = pool.get(key);
    if (!t) {
      t = { title: l.title, tradeId: null, hours: null, approved: false, uses: 0, rooms: {}, trades: new Map(), listed: false };
      pool.set(key, t);
    }
    if (!t.listed) {
      t.listed = true;
      t.title = l.title;
      if (l.tradeId) t.tradeId = l.tradeId;
      t.hours = l.hours;
    }
    t.approved = t.approved || l.approved;
    t.uses += l.uses;
    // Marked as common in a kind of room: it counts there at least once.
    if (l.approved) for (const kind of l.rooms) t.rooms[kind] = Math.max(t.rooms[kind] ?? 0, 1);
  }
  return [...pool.values()].map(({ trades: _trades, listed: _listed, ...t }) => t);
}

/**
 * What the title field offers. Before anything is typed: the titles used most in this kind of room
 * (or used most anywhere, when the location's name does not say its kind). While typing: titles
 * that start the way the typing does, then ones with a word that does, the standard ones and the
 * ones used most in this kind of room first. The title typed in full is left out. One already on
 * the list in the location is still offered: the same work in another spot is its own item.
 */
export function titleChoices(query: string, known: KnownTitle[], options: { kind?: RoomKind | null; limit?: number } = {}): TitleSuggestion[] {
  const { kind = null, limit = 5 } = options;
  const q = titleKey(query);
  const here = (t: KnownTitle) => (kind ? (t.rooms[kind] ?? 0) : 0);
  const scored: { t: KnownTitle; rank: number }[] = [];
  for (const t of known) {
    const key = titleKey(t.title);
    if (key === q) continue;
    if (q === '') {
      if (kind && here(t) === 0) continue;
      scored.push({ t, rank: 0 });
      continue;
    }
    const rank = key.startsWith(q) ? 0 : key.includes(` ${q}`) ? 1 : -1;
    if (rank >= 0) scored.push({ t, rank });
  }
  return scored
    .sort((a, b) => a.rank - b.rank || (q === '' ? 0 : Number(b.t.approved) - Number(a.t.approved)) || here(b.t) - here(a.t) || b.t.uses - a.t.uses || a.t.title.localeCompare(b.t.title))
    .slice(0, limit)
    .map(({ t }) => ({ title: t.title, tradeId: t.tradeId, hours: t.hours }));
}

/** The trade for a title the company knows. */
export function tradeForKnownTitle(title: string, known: KnownTitle[]): string | null {
  const key = titleKey(title);
  if (key === '') return null;
  return known.find((t) => titleKey(t.title) === key)?.tradeId ?? null;
}

/** The trade for a title, from the standard list. */
export function tradeForTitle(title: string, library: StandardTitle[]): string | null {
  const key = title.trim().toLowerCase();
  const matches = library.filter((t) => t.title.toLowerCase() === key && t.tradeId);
  if (matches.length === 0) return null;
  return [...matches].sort((a, b) => b.uses - a.uses)[0]!.tradeId;
}

/**
 * How long the work for a title usually takes: the standard list's time for it, or else the time
 * given most often to the same title on this job. Null when neither says.
 */
export function hoursForTitle(title: string, library: StandardTitle[], jobItems: Item[] = []): number | null {
  const key = title.trim().toLowerCase();
  if (key === '') return null;
  const listed = library.filter((t) => t.title.toLowerCase() === key && t.hours !== null).sort((a, b) => b.uses - a.uses)[0];
  if (listed) return listed.hours;
  const counts = new Map<number, number>();
  for (const i of jobItems) {
    if (i.status === 'removed' || i.hours === null || i.title.trim().toLowerCase() !== key) continue;
    counts.set(i.hours, (counts.get(i.hours) ?? 0) + 1);
  }
  const best = [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
  return best ? best[0] : null;
}

/** The company doing a trade on this job, when exactly one is. */
export function companyForTrade(tradeId: string | null, jobCompanies: JobCompany[]): string | null {
  if (!tradeId) return null;
  const ids = [...new Set(jobCompanies.filter((jc) => jc.tradeId === tradeId).map((jc) => jc.companyId))];
  return ids.length === 1 ? ids[0]! : null;
}

/** The trade a company does on this job, when it does one. */
export function tradeForCompany(companyId: string | null, jobCompanies: JobCompany[]): string | null {
  if (!companyId) return null;
  const ids = [...new Set(jobCompanies.filter((jc) => jc.companyId === companyId).map((jc) => jc.tradeId))];
  return ids.length === 1 ? ids[0]! : null;
}
