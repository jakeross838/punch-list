// The same work written twice. Items in one location that share the words that name the thing
// ("Towel bar loose" and "Install towel bar") are close matches. This finds them at once, with no
// signal, and Claude then says whether a close match is really the same work, looking at the
// photos when it needs to. The same kind of work in another location is not the same work. Nor is
// the same title in one location given to two companies: that is each one's own part of the work,
// what Copy to Another Company makes.

import { assigneeKey } from './assignees';
import { waitingOnIt } from './holds';
import { nameKey } from './names';
import type { Item } from './types';

/** Words that say what to do or how much, not what the thing is: two items share their thing, not these. */
const LOOSE = new Set([
  'a', 'an', 'and', 'as', 'at', 'be', 'by', 'for', 'from', 'in', 'into', 'is', 'it', 'of', 'off', 'on', 'or', 'the', 'to', 'up', 'with', 'needs', 'need', 'needed',
  'fix', 'repair', 'replace', 'install', 'adjust', 'check', 'finish', 'complete', 'add', 'remove', 'redo', 'reset', 'tighten', 'secure', 'clean', 'touch',
  'missing', 'loose', 'broken', 'damaged', 'bad', 'new', 'more', 'all', 'one', 'two', 'left', 'right', 'top', 'bottom', 'side', 'area', 'spot', 'spots',
]);

/** A word without its ending, so "bars" is "bar" and "painting" is "paint". */
function stem(word: string): string {
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('es') && !word.endsWith('ses')) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/** The words that name the thing, from a title (and a description, for a little more). */
export function thingWords(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 1 && !LOOSE.has(w) && !/^\d+$/.test(w))
      .map(stem),
  );
}

/** How much two items' things overlap, from 0 to 1: the shared words over the fewer of the two. */
export function likeness(a: Pick<Item, 'title' | 'description'>, b: Pick<Item, 'title' | 'description'>): number {
  const ta = thingWords(a.title);
  const tb = thingWords(b.title);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const w of ta) if (tb.has(w)) shared += 1;
  const titles = shared / Math.min(ta.size, tb.size);
  // A word in one's details that names the other's thing counts a little.
  const da = thingWords(`${a.title} ${a.description}`);
  const db = thingWords(`${b.title} ${b.description}`);
  let more = 0;
  for (const w of da) if (db.has(w)) more += 1;
  const details = more / Math.max(1, Math.min(da.size, db.size));
  return Math.min(1, titles * 0.85 + details * 0.15);
}

/** Close enough to ask about. */
export const CLOSE = 0.6;

type Matchable = Pick<Item, 'id' | 'locationId' | 'title' | 'description' | 'status' | 'unfinished'> & Partial<Pick<Item, 'companyId' | 'assignedTo'>>;

const sameTitle = (a: string, b: string) => a.trim().replace(/\s+/g, ' ').toLowerCase() === b.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Each one's own part: the same title, assigned to two different companies or people. One item per
 * company is how work that takes several of them is shared out, so it is never called a duplicate.
 * An item assigned to no one yet is no one's part.
 */
export function ownParts(a: Pick<Item, 'title'> & Partial<Pick<Item, 'companyId' | 'assignedTo'>>, b: Pick<Item, 'title'> & Partial<Pick<Item, 'companyId' | 'assignedTo'>>): boolean {
  const ka = assigneeKey({ companyId: a.companyId ?? null, assignedTo: a.assignedTo ?? null });
  const kb = assigneeKey({ companyId: b.companyId ?? null, assignedTo: b.assignedTo ?? null });
  return !!ka && !!kb && ka !== kb && sameTitle(a.title, b.title);
}

/**
 * The open items in the same location that may be the same work as this one, closest first. A
 * draft with no title yet matches nothing.
 */
export function closeMatches<T extends Matchable>(
  item: Pick<Item, 'locationId' | 'title' | 'description'> & Partial<Pick<Item, 'companyId' | 'assignedTo'>> & { id?: string },
  items: T[],
  most = 5,
): { item: T; score: number }[] {
  if (!item.locationId || item.title.trim() === '') return [];
  return items
    .filter((i) => i.id !== item.id && i.locationId === item.locationId && i.status === 'open' && i.title.trim() !== '' && !ownParts(item, i))
    .map((i) => ({ item: i, score: likeness(item, i) }))
    .filter((m) => m.score >= CLOSE)
    .sort((a, b) => b.score - a.score)
    .slice(0, most);
}

/**
 * Every pair of open items in one location that may be the same work, for Find Duplicates: the
 * closest first, each pair once. Pairs already said to be different are left out.
 */
export function closePairs<T extends Matchable>(items: T[], apart: Set<string> = new Set()): { a: T; b: T; score: number }[] {
  const open = items.filter((i) => i.status === 'open' && i.title.trim() !== '' && i.locationId);
  const byLocation = new Map<string, T[]>();
  for (const i of open) byLocation.set(i.locationId, [...(byLocation.get(i.locationId) ?? []), i]);
  const pairs: { a: T; b: T; score: number }[] = [];
  for (const list of byLocation.values()) {
    for (let x = 0; x < list.length; x += 1) {
      for (let y = x + 1; y < list.length; y += 1) {
        const a = list[x]!;
        const b = list[y]!;
        if (apart.has(pairKey(a.id, b.id)) || ownParts(a, b)) continue;
        const score = likeness(a, b);
        if (score >= CLOSE) pairs.push({ a, b, score });
      }
    }
  }
  return pairs.sort((p, q) => q.score - p.score);
}

/**
 * How sure a pair is the same work. Certain: the same location, the same name (said another way
 * counts) and the same company, with nothing in the details that tells them apart. Likely and
 * possible go by how much of their wording they share.
 *
 * Two items that each have their own photo are never certain, or likely, from their words: "Plaster
 * touch up" four times in a room is four spots, and only the pictures say which. `pictured` holds
 * the items with a photo.
 */
export type Sureness = 'certain' | 'likely' | 'possible';
export const SURENESS_LABELS: Record<Sureness, string> = { certain: 'Certain', likely: 'Likely', possible: 'Possible' };

const flat = (t: string) => t.replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();

const NO_PHOTOS: ReadonlySet<string> = new Set();

/** Whether both have their own photo, so the pictures decide and not the words. */
export const bothPictured = (a: { id: string }, b: { id: string }, pictured: ReadonlySet<string>) => pictured.has(a.id) && pictured.has(b.id);

function certain(a: Matchable, b: Matchable, pictured: ReadonlySet<string>): boolean {
  if (bothPictured(a, b, pictured)) return false;
  const ka = assigneeKey({ companyId: a.companyId ?? null, assignedTo: a.assignedTo ?? null });
  const kb = assigneeKey({ companyId: b.companyId ?? null, assignedTo: b.assignedTo ?? null });
  if (ka && kb && ka !== kb) return false;
  return a.locationId === b.locationId && nameKey(a.title) === nameKey(b.title) && flat(a.description) === flat(b.description);
}

export function sureness(a: Matchable, b: Matchable, score = likeness(a, b), pictured: ReadonlySet<string> = NO_PHOTOS): Sureness {
  if (bothPictured(a, b, pictured)) return 'possible';
  if (certain(a, b, pictured)) return 'certain';
  return score >= 0.9 ? 'likely' : 'possible';
}

/** The pairs that are certain, without weighing every other pair: quick enough to count on the job screen. */
export function certainPairs<T extends Matchable>(items: T[], apart: Set<string> = new Set(), pictured: ReadonlySet<string> = NO_PHOTOS): { a: T; b: T }[] {
  const byName = new Map<string, T[]>();
  for (const i of items) {
    if (i.status !== 'open' || i.title.trim() === '' || !i.locationId) continue;
    const key = `${i.locationId}|${nameKey(i.title)}`;
    byName.set(key, [...(byName.get(key) ?? []), i]);
  }
  const out: { a: T; b: T }[] = [];
  for (const list of byName.values()) {
    for (let x = 0; x < list.length; x += 1) for (let y = x + 1; y < list.length; y += 1) if (!apart.has(pairKey(list[x]!.id, list[y]!.id)) && certain(list[x]!, list[y]!, pictured)) out.push({ a: list[x]!, b: list[y]! });
  }
  return out;
}

/**
 * Merging every certain pair in one pass: which item goes onto which. Three of the same become one:
 * each goes straight onto the one kept, and nothing merges twice. One with no photo never brings two
 * that each have their own together: once it holds a photo, it counts as having one.
 */
export function mergeAllPlan<T extends Matchable & Pick<Item, 'companyId' | 'assignedTo' | 'number' | 'createdAt'> & Partial<Pick<Item, 'damage'>>>(pairs: { a: T; b: T }[], pictured: ReadonlySet<string> = NO_PHOTOS): { keep: T; gone: T }[] {
  const holds = new Set(pictured);
  const at = new Map<string, T>();
  const byId = new Map<string, T>();
  const top = (i: T): T => {
    let now = i;
    while (at.has(now.id)) now = at.get(now.id)!;
    return now;
  };
  for (const { a, b } of pairs) {
    byId.set(a.id, a);
    byId.set(b.id, b);
    const x = top(a);
    const y = top(b);
    // Two that met through a third one still have to be the same for certain.
    if (x.id === y.id || !certain(x, y, holds)) continue;
    const [keep, gone] = keeperOf(x, y);
    at.set(gone.id, keep);
    if (holds.has(gone.id)) holds.add(keep.id);
  }
  return [...at.keys()].map((id) => ({ keep: top(byId.get(id)!), gone: byId.get(id)! }));
}

/** One key for a pair, whichever comes first. */
export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/**
 * Which of two duplicates to keep: the one already on a list (not a draft), then the one with the
 * most done to it (assigned, described), then the older.
 */
export function keeperOf<T extends Matchable & Pick<Item, 'companyId' | 'assignedTo' | 'number' | 'createdAt'> & Partial<Pick<Item, 'damage'>>>(a: T, b: T): [keep: T, merge: T] {
  // Damage written down is never the one that comes off the list.
  const weight = (i: T) => (i.damage ? 8 : 0) + (i.unfinished ? 0 : 4) + (i.companyId || i.assignedTo ? 2 : 0) + (i.description.trim() ? 1 : 0);
  if (weight(a) !== weight(b)) return weight(a) > weight(b) ? [a, b] : [b, a];
  return a.createdAt <= b.createdAt ? [a, b] : [b, a];
}

/**
 * Merging: what waited on the merged item waits on the one kept instead, when the kept one is open
 * and that would not leave anything waiting on itself. Answers the new waits, by item; removing the
 * merged item frees the rest (the kept one included) the usual way.
 */
export function mergedWaits(keepId: string, mergeId: string, items: Item[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const keep = items.find((i) => i.id === keepId);
  if (!keep || keep.status !== 'open') return out;
  for (const i of items) {
    if (i.id === keepId || i.status !== 'open' || !i.waitingOnItems.includes(mergeId)) continue;
    if (waitingOnIt(i.id, items).has(keepId)) continue;
    out.set(i.id, [...new Set(i.waitingOnItems.map((w) => (w === mergeId ? keepId : w)))]);
  }
  return out;
}
