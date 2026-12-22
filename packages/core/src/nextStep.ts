// What comes next, and work done in part. A drywall repair needs paint after it: Add the Next Step
// makes the painter's item from the drywaller's, in the same location with the same photo, waiting on
// it, so it becomes ready by itself the moment the repair is complete. What it offers comes from what
// has followed that trade on the company's own jobs, then from the usual order of a house.
//
// Part Done splits an item in two: "Install switch and wall plate" with the switch in becomes one
// complete item for the switch and one still open for the plate.

import { tidyTitle } from './titles';
import type { Item, Trade } from './types';

export interface NextStep {
  tradeId: string;
  title: string;
}

/** What usually comes after a trade, by name, and how that work usually reads. */
const USUALLY: [after: RegExp, next: [trade: RegExp, title: string][]][] = [
  [/drywall/i, [[/paint/i, 'Paint touch up']]],
  [/plaster/i, [[/paint/i, 'Paint touch up']]],
  [/stucco|siding/i, [[/paint/i, 'Paint touch up']]],
  [/carpentry|trim/i, [[/paint/i, 'Paint touch up']]],
  [/electrical|low voltage|air conditioning/i, [[/drywall/i, 'Patch drywall']]],
  [/plumbing/i, [[/drywall/i, 'Patch drywall']]],
  [/cabinet/i, [[/stone|countertop/i, 'Install countertop']]],
  [/stone|countertop|tile/i, [[/plumbing/i, 'Install plumbing trim']]],
  [/wallpaper|paint/i, [[/electrical/i, 'Install wall plates']]],
];

/** Where on the work, as a title says it: "around right sconce". Work after it is in the same spot. */
function spotOf(title: string): string {
  const m = /\b(around|under|underneath|behind|above|below|beside|near|at|on|in)\s+\S.*$/i.exec(title);
  return m ? ` ${m[0]}` : '';
}

/**
 * What to offer after an item: the trades whose work has waited on this trade's before, the most
 * often first, each with the title used most for it; then the usual ones. Only trades the company
 * has. Each trade once, never the item's own.
 */
export function nextSteps(item: Pick<Item, 'title' | 'tradeId'>, items: Pick<Item, 'id' | 'title' | 'tradeId' | 'status' | 'waitingOnItems'>[], trades: Pick<Trade, 'id' | 'name'>[], most = 3): NextStep[] {
  const out: NextStep[] = [];
  const add = (tradeId: string, title: string) => {
    if (tradeId !== item.tradeId && !out.some((s) => s.tradeId === tradeId)) out.push({ tradeId, title: tidyTitle(title).slice(0, 80) });
  };
  const spot = spotOf(item.title);
  const name = trades.find((t) => t.id === item.tradeId)?.name ?? '';
  const usual = USUALLY.find(([after]) => after.test(name))?.[1] ?? [];
  const usualTitle = (tradeId: string) => {
    const trade = trades.find((t) => t.id === tradeId)?.name ?? '';
    return usual.find(([next]) => next.test(trade))?.[1];
  };
  if (item.tradeId) {
    const byId = new Map(items.map((i) => [i.id, i]));
    const after = new Map<string, Map<string, number>>();
    for (const i of items) {
      if (i.status === 'removed' || !i.tradeId || i.tradeId === item.tradeId || i.title.trim() === '') continue;
      if (!i.waitingOnItems.some((w) => byId.get(w)?.tradeId === item.tradeId)) continue;
      const titles = after.get(i.tradeId) ?? new Map<string, number>();
      titles.set(i.title, (titles.get(i.title) ?? 0) + 1);
      after.set(i.tradeId, titles);
    }
    const uses = (titles: Map<string, number>) => [...titles.values()].reduce((n, v) => n + v, 0);
    for (const [tradeId, titles] of [...after].sort((a, b) => uses(b[1]) - uses(a[1]) || a[0].localeCompare(b[0]))) {
      const known = usualTitle(tradeId);
      add(tradeId, known ? `${known}${spot}` : [...titles].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0]);
    }
  }
  for (const [next, title] of usual) {
    const trade = trades.find((t) => next.test(t.name));
    if (trade) add(trade.id, `${title}${spot}`);
  }
  return out.slice(0, most);
}

/** The open items that wait on this one: what comes next once it is complete. */
export const whatFollows = (itemId: string, items: Item[]): Item[] => items.filter((i) => i.status === 'open' && i.waitingOnItems.includes(itemId));

// ---------- part done ----------

const VERBS =
  'install|replace|repair|paint|caulk|patch|fix|trim|set|hang|mount|remove|adjust|clean|touch up|float|sand|seal|test|plumb|tighten|connect|finish|bondo|prime|grout|texture|retexture|cut|fill|align|level|secure|screw|order|deliver|check|repaint|reinstall';
const LEADING = new RegExp(`^((?:${VERBS})(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+|\\s*/\\s*)(?:${VERBS}))*)\\b\\s*`, 'i');
const VERB_FIRST = new RegExp(`^(?:${VERBS})\\b`, 'i');
const JOINED = /\s*,\s*and\s+|\s*,\s*|\s+and\s+|\s*&\s*|\s*\/\s*/i;

/**
 * The parts of a title that says more than one thing: "Install switch and wall plate" is Install
 * switch, and Install wall plate; "Caulk and paint shower jambs" is Caulk shower jambs, and Paint
 * shower jambs. Empty when it says one thing.
 */
export function partsOf(title: string): string[] {
  const text = title.trim().replace(/\s+/g, ' ');
  const lead = LEADING.exec(text);
  const verbs = lead?.[1] ?? '';
  const rest = lead ? text.slice(lead[0].length) : text;
  let parts: string[] = [];
  // "Between the baseboard and the jamb" joins one place, not two jobs.
  const things = /\bbetween\b/i.test(rest) ? [rest] : rest.split(JOINED).map((t) => t.trim()).filter(Boolean);
  if (things.length > 1) {
    parts = things.map((t) => (VERB_FIRST.test(t) || verbs === '' ? t : `${verbs} ${t}`));
  } else {
    const each = verbs.split(JOINED).map((v) => v.trim()).filter(Boolean);
    if (each.length > 1) parts = each.map((v) => `${v} ${rest}`.trim());
  }
  return parts.length > 1 ? parts.map(tidyTitle) : [];
}

/** Several parts as one title again: the ones still left, in the order they were. */
export function joinParts(parts: string[]): string {
  if (parts.length === 0) return '';
  const verb = /^(\S+)\s/.exec(parts[0]!)?.[1]?.toLowerCase();
  const same = parts.every((p) => p.toLowerCase().startsWith(`${verb} `));
  const words = parts.map((p, i) => (i === 0 ? p : same ? p.slice(verb!.length + 1) : p.charAt(0).toLowerCase() + p.slice(1)));
  const joined = words.length === 1 ? words[0]! : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]!}`;
  return tidyTitle(joined);
}
