import { describe, expect, it } from 'vitest';
import { knownTitles, roomKind, titleChoices, tradeForKnownTitle, type Item, type StandardTitle } from '../src/index';

// Two made up jobs: one with a long list already, and a new one with nothing on it yet.
const ROOMS: Record<string, string> = {
  'old-bath': 'Primary Bathroom 204',
  'old-bath-2': 'Guest Bath 210',
  'old-kitchen': 'Kitchen 109',
  'old-house': 'Whole House',
  'new-bath': 'Pool Bath 115',
  'new-kitchen': 'Kitchen 101',
  'new-house': 'Whole House',
};
const kindOf = (locationId: string) => roomKind(ROOMS[locationId] ?? '');

let n = 0;
const item = (title: string, locationId: string, tradeId: string | null, over: Partial<Item> = {}) =>
  ({ id: `i${++n}`, title, locationId, tradeId, status: 'open', unfinished: false, ...over }) as Item;

const used: Item[] = [
  item('Install sink', 'old-bath', 'plumbing'),
  item('Install sink', 'old-bath-2', 'plumbing'),
  item('install sink ', 'old-kitchen', 'plumbing'),
  item('Trim out faucet', 'old-bath', 'plumbing'),
  item('Trim out faucet', 'old-bath-2', 'plumbing'),
  item('Install cabinet hardware', 'old-kitchen', 'carpentry'),
  item('Install cabinet hardware', 'old-bath', 'carpentry'),
  item('Install backsplash', 'old-kitchen', 'tile'),
  item('Install backsplash', 'old-kitchen', 'stone'),
  item('Install backsplash', 'old-kitchen', 'tile'),
  item('Paint air conditioning grille', 'old-house', 'painting'),
  item('Paint air conditioning grille', 'old-house', 'painting'),
  item('Hang mirrors', 'old-bath', null),
  // None of these count: removed, a draft, and no title.
  item('Install bidet', 'old-bath', 'plumbing', { status: 'removed' }),
  item('Instal sinc', 'old-bath', 'plumbing', { unfinished: true }),
  item('   ', 'old-bath', 'plumbing'),
];

const titlesOf = (list: { title: string }[]) => list.map((t) => t.title);

describe('the titles a company knows', () => {
  it('come from the items on all of its jobs, with nothing set up first', () => {
    const known = knownTitles([], used, kindOf);
    expect(titlesOf(known).sort()).toEqual(['Hang mirrors', 'Install backsplash', 'Install cabinet hardware', 'Install sink', 'Paint air conditioning grille', 'Trim out faucet']);
    const sink = known.find((t) => t.title === 'Install sink')!;
    // The same words in any capitals are one title, counted by kind of room.
    expect(sink).toMatchObject({ uses: 3, tradeId: 'plumbing', approved: false, rooms: { bathroom: 2, kitchen: 1 } });
    // The trade is the one it was given most often.
    expect(known.find((t) => t.title === 'Install backsplash')!.tradeId).toBe('tile');
    expect(known.find((t) => t.title === 'Hang mirrors')!.tradeId).toBeNull();
    // Whole House says no kind of room.
    expect(known.find((t) => t.title === 'Paint air conditioning grille')!.rooms).toEqual({});
  });

  it('take the standard list\'s wording, trade and time for a title it has', () => {
    const library: StandardTitle[] = [
      { id: 's1', title: 'Install Sink', tradeId: 'plumbing-2', uses: 4, approved: true, hours: 1.5, rooms: ['laundry'] },
      { id: 's2', title: 'Seal countertop', tradeId: 'stone', uses: 0, approved: true, hours: 1, rooms: ['kitchen'] },
      { id: 's3', title: 'Old wording', tradeId: null, uses: 2, approved: false, hours: null, rooms: ['kitchen'] },
    ];
    const known = knownTitles(library, used, kindOf);
    expect(known.find((t) => t.title === 'Install Sink')).toMatchObject({ tradeId: 'plumbing-2', hours: 1.5, approved: true, uses: 7, rooms: { bathroom: 2, kitchen: 1, laundry: 1 } });
    expect(known.find((t) => t.title === 'Seal countertop')).toMatchObject({ approved: true, uses: 0, rooms: { kitchen: 1 } });
    // One not approved yet is not common anywhere just because the list says so.
    expect(known.find((t) => t.title === 'Old wording')!.rooms).toEqual({});
  });
});

describe('what the title field offers', () => {
  const known = knownTitles([], used, kindOf);

  it('offers the titles used most in this kind of room before anything is typed', () => {
    expect(titlesOf(titleChoices('', known, { kind: kindOf('new-bath') }))).toEqual(['Install sink', 'Trim out faucet', 'Install cabinet hardware', 'Hang mirrors']);
    // Used as often in a kitchen: the one used more anywhere comes first.
    expect(titlesOf(titleChoices('', known, { kind: kindOf('new-kitchen') }))).toEqual(['Install backsplash', 'Install sink', 'Install cabinet hardware']);
  });

  it('offers the titles used most anywhere when the location does not say its kind', () => {
    expect(titlesOf(titleChoices('', known, { kind: kindOf('new-house'), limit: 3 }))).toEqual(['Install backsplash', 'Install sink', 'Install cabinet hardware']);
  });

  it('offers nothing to a company with no items yet', () => {
    expect(titleChoices('', knownTitles([], [], kindOf), { kind: 'bathroom' })).toEqual([]);
    expect(titleChoices('ins', knownTitles([], [], kindOf))).toEqual([]);
  });

  it('follows the typing: titles that start that way, then ones with a word that does', () => {
    expect(titlesOf(titleChoices('inst', known, { kind: 'kitchen' }))).toEqual(['Install backsplash', 'Install sink', 'Install cabinet hardware']);
    expect(titlesOf(titleChoices('inst', known, { kind: 'bathroom' }))).toEqual(['Install sink', 'Install cabinet hardware', 'Install backsplash']);
    expect(titlesOf(titleChoices('fau', known))).toEqual(['Trim out faucet']);
    expect(titlesOf(titleChoices('air cond', known))).toEqual(['Paint air conditioning grille']);
    expect(titleChoices('zzz', known)).toEqual([]);
  });

  it('puts a standard title ahead of other wording while typing', () => {
    const library: StandardTitle[] = [{ id: 's1', title: 'Install toilet', tradeId: 'plumbing', uses: 0, approved: true, hours: 2, rooms: ['bathroom'] }];
    expect(titleChoices('install', knownTitles(library, used, kindOf), { kind: 'kitchen', limit: 2 })).toEqual([
      { title: 'Install toilet', tradeId: 'plumbing', hours: 2 },
      { title: 'Install backsplash', tradeId: 'tile', hours: null },
    ]);
  });

  it('leaves out the title typed in full, and still offers one already on the list here', () => {
    expect(titlesOf(titleChoices('install sink', known))).toEqual([]);
    // The same work in another spot of the room is its own item: the title is offered again.
    expect(titlesOf(titleChoices('install s', known, { kind: 'bathroom' }))).toEqual(['Install sink']);
  });

  it('gives each choice its trade, so picking one can fill in who it goes to', () => {
    expect(titleChoices('trim', known)).toEqual([{ title: 'Trim out faucet', tradeId: 'plumbing', hours: null }]);
    expect(tradeForKnownTitle(' install SINK ', known)).toBe('plumbing');
    expect(tradeForKnownTitle('Hang mirrors', known)).toBeNull();
    expect(tradeForKnownTitle('Something new', known)).toBeNull();
    expect(tradeForKnownTitle('', known)).toBeNull();
  });
});
