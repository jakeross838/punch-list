// One name for one thing. The same work is called the same on every item: "Plaster touchup" is
// "Plaster touch up", and "Paint air supply" is "Paint air register", because that is what the
// company's other items already say. Two titles are the same name when they say the same words once
// spelling, plurals, order and the usual other names for a thing are set aside. A count or a size has
// to match too, so "Install (1) 2-gang wall plate" never becomes "Install (2) 2-gang wall plates".

import type { KnownTitle } from './titles';

/** The usual name for a thing on a job, then the other ways it gets written. */
const SAME_THING: [name: string, others: string[]][] = [
  [
    'air register',
    [
      'air conditioning supply register', 'air conditioning register', 'air conditioning vent', 'air conditioner vent',
      'air supply register', 'air supply vent', 'air supply', 'supply air register', 'supply register', 'supply vent',
      'hvac register', 'hvac vent', 'a/c register', 'a/c vent', 'ac register', 'ac vent', 'air vent',
    ],
  ],
  ['wall plate', ['receptacle cover plate', 'outlet cover plate', 'switch cover plate', 'receptacle cover', 'outlet cover', 'switch cover', 'switch plate', 'outlet plate', 'cover plate', 'wallplate']],
  ['receptacle', ['electrical outlet', 'power outlet', 'outlet']],
  ['touch up', ['touchup', 'touch-up']],
  ['baseboard', ['base board', 'base molding', 'base moulding']],
  ['drywall', ['sheetrock', 'sheet rock', 'dry wall']],
  ['countertop', ['counter top', 'counter-top']],
  ['backsplash', ['back splash', 'back-splash']],
  ['thermostat', ['t-stat', 'tstat']],
  ['shower head', ['showerhead']],
  ['toilet', ['commode', 'water closet']],
  ['tv', ['television']],
  ['under cabinet light', ['undercabinet light', 'under-cabinet light', 'under cabinet lighting', 'undercabinet lighting', 'under-cabinet lighting']],
];

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
/** The other names, the longest first, so "outlet cover" is a wall plate before "outlet" is a receptacle. */
const SWAPS = SAME_THING.flatMap(([name, others]) => others.map((other) => ({ name, other })))
  .sort((a, b) => b.other.length - a.other.length)
  .map(({ name, other }) => ({ name, find: new RegExp(`(?<![a-z0-9])${escaped(other)}(s?)(?![a-z0-9])`, 'g') }));

const SMALL = new Set(['a', 'an', 'the', 'and', 'of']);

function single(word: string): string {
  if (/(?:x|ch|sh|ss)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith('s') && !/(?:ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}

/** The title with each thing called by its usual name. */
const usualWords = (title: string) => SWAPS.reduce((t, s) => t.replace(s.find, `${s.name}$1`), title.toLowerCase().replace(/&/g, ' and ').replace(/(\d)\s*-?\s*gang\b/g, '$1gang'));

/** What a title says, whichever way it is written: the same for two titles that are the same name. */
export function nameKey(title: string): string {
  const words = usualWords(title)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter((w) => w !== '' && !SMALL.has(w))
    .map(single);
  // The words in any order; numbers in the order written, since "from wall 2 to 3" is not "from wall 3 to 2".
  const counted = (w: string) => /\d/.test(w);
  return [...words.filter((w) => !counted(w)).sort(), ...words.filter(counted)].join(' ');
}

const plain = (title: string) => title.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * The name the company already uses for the same work, when what was typed is another way of writing
 * it. Null when it is already that name, or nothing the company has says the same. The standard list
 * comes first, then the wording used most, then the one that calls things by their usual names.
 */
export function usedName(title: string, known: Pick<KnownTitle, 'title' | 'approved' | 'uses'>[]): string | null {
  const key = nameKey(title);
  if (key === '') return null;
  const same = known.filter((k) => nameKey(k.title) === key);
  if (same.length === 0) return null;
  const usual = (t: string) => Number(usualWords(t) === t.toLowerCase());
  const best = [...same].sort((a, b) => Number(b.approved) - Number(a.approved) || b.uses - a.uses || usual(b.title) - usual(a.title) || a.title.localeCompare(b.title))[0]!;
  return plain(best.title) === plain(title) ? null : best.title;
}
