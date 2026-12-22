// A company's record, from what the app kept and nothing anyone typed about it: how fast it answers,
// whether it finishes when it said, whether the work was right the first time, the damage it was
// responsible for, and what it keeps getting wrong. Each part is a share out of 100, and shows only
// once there is enough work behind it; the score is their average.

import type { Activity } from './activity';
import { dayOfDate } from './dates';
import { nameKey } from './names';
import type { Item, Reason } from './types';

export const REASONS: Reason[] = ['missed', 'wrong', 'plan', 'warranty'];
export const REASON_LABELS: Record<Reason, string> = { missed: 'Missed', wrong: 'Done Wrong', plan: 'Not to Plan', warranty: 'Warranty' };

export const readReasons = (raw: unknown): Reason[] => (Array.isArray(raw) ? REASONS.filter((r) => raw.includes(r)) : []);

/** Confirmed within this many days of going on the list: a quick answer. */
export const ANSWER_DAYS = 3;
/** Fewer than this many items behind a share, and it does not show: one item is not a record. */
export const ENOUGH = 3;
/** A Complete taken back sooner than this was a slip of the finger, not work that was not right. */
const SLIP_MS = 10 * 60_000;
const DAY = 86_400_000;

export interface Share {
  good: number;
  of: number;
  /** Out of 100, or null until there is enough behind it. */
  percent: number | null;
}

export interface CompanyRecord {
  /** Items it has had, on every job. */
  items: number;
  finished: number;
  answers: Share;
  onTime: Share;
  rightFirstTime: Share;
  /** The average of the shares that have enough behind them, or null. */
  score: number | null;
  damages: Item[];
  /** What it keeps getting wrong: the same work tagged more than once, the most often first. */
  repeats: { title: string; count: number; reasons: Reason[] }[];
}

const share = (list: boolean[]): Share => {
  const good = list.filter(Boolean).length;
  return { good, of: list.length, percent: list.length >= ENOUGH ? Math.round((good / list.length) * 100) : null };
};

/** history: the items' status and marked done changes, and what the company did on its page, on every job. */
export function companyRecord(companyId: string, items: Item[], history: Activity[], now: Date): CompanyRecord {
  const mine = items.filter((i) => i.companyId === companyId && i.status !== 'removed' && !i.unfinished);
  const ids = new Set(mine.map((i) => i.id));
  const confirmed = new Map<string, number>();
  const saidDone = new Map<string, number>();
  const completedAt = new Map<string, number>();
  const sentBack = new Set<string>();
  for (const a of [...history].sort((x, y) => x.at.localeCompare(y.at))) {
    if (!a.itemId || !ids.has(a.itemId)) continue;
    const at = Date.parse(a.at);
    if (a.kind === 'item_confirmed' && !confirmed.has(a.itemId)) confirmed.set(a.itemId, at);
    else if (a.kind === 'item_marked_done') {
      if (a.detail?.done === false) saidDone.delete(a.itemId);
      else if (!saidDone.has(a.itemId)) saidDone.set(a.itemId, at);
    } else if (a.field === 'status') {
      if (a.after === 'complete') completedAt.set(a.itemId, at);
      else if (a.before === 'complete' && a.after === 'open') {
        if (at - (completedAt.get(a.itemId) ?? 0) > SLIP_MS) sentBack.add(a.itemId);
      }
    } else if (a.field === 'marked_done_at' && a.before && !a.after) {
      // The company said it was done, and it was not.
      sentBack.add(a.itemId);
    }
  }
  const finished = mine.filter((i) => i.status === 'complete');
  const age = (i: Item) => (now.getTime() - Date.parse(i.createdAt)) / DAY;
  const answers = share(
    mine
      // Finished without a word is no answer either way; open work has the days to answer in first.
      .filter((i) => confirmed.has(i.id) || i.confirmedAt || (i.status === 'open' && age(i) > ANSWER_DAYS))
      .map((i) => {
        const at = confirmed.get(i.id) ?? (i.confirmedAt ? Date.parse(i.confirmedAt) : NaN);
        return Number.isFinite(at) && at - Date.parse(i.createdAt) <= ANSWER_DAYS * DAY;
      }),
  );
  const today = dayOfDate(now);
  const onTime = share(
    mine
      .filter((i) => i.companyEnd && (i.status === 'complete' || i.companyEnd < today))
      .map((i) => {
        const at = saidDone.get(i.id) ?? (i.completedAt ? Date.parse(i.completedAt) : NaN);
        return Number.isFinite(at) && dayOfDate(new Date(at)) <= i.companyEnd!;
      }),
  );
  const wrong = (i: Item) => sentBack.has(i.id) || (i.reasons ?? []).some((r) => r === 'wrong' || r === 'plan');
  const rightFirstTime = share(finished.map((i) => !wrong(i)));
  const shares = [answers, onTime, rightFirstTime].flatMap((s) => (s.percent === null ? [] : [s.percent]));

  const tagged = new Map<string, { title: string; count: number; reasons: Set<Reason> }>();
  for (const i of mine) {
    if (!i.reasons || i.reasons.length === 0 || i.title.trim() === '') continue;
    const key = nameKey(i.title);
    const g = tagged.get(key) ?? { title: i.title, count: 0, reasons: new Set<Reason>() };
    g.count += 1;
    for (const r of i.reasons) g.reasons.add(r);
    tagged.set(key, g);
  }
  return {
    items: mine.length,
    finished: finished.length,
    answers,
    onTime,
    rightFirstTime,
    score: shares.length > 0 ? Math.round(shares.reduce((a, b) => a + b, 0) / shares.length) : null,
    damages: items.filter((i) => i.damage?.companyId === companyId && i.status !== 'removed'),
    repeats: [...tagged.values()]
      .filter((g) => g.count > 1)
      .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title))
      .map((g) => ({ title: g.title, count: g.count, reasons: REASONS.filter((r) => g.reasons.has(r)) })),
  };
}
