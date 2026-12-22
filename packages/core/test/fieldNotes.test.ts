// The builder's notes from his own walk (December 2026): one name for one thing, what comes next,
// part done, work that holds up other work, the new marks, and a list sent out for prices.

import { afterEach, describe, expect, it } from 'vitest';
import {
  croppedMarks,
  customPrintout,
  DEFAULT_LIST_DESIGN,
  describeMarks,
  featureOn,
  freedWork,
  groupItems,
  isPriority,
  joinParts,
  jobList,
  markAt,
  MARK_COLORS,
  markHandles,
  markShapes,
  moveMark,
  nameKey,
  nextSteps,
  partsOf,
  resetFeatures,
  setFeatures,
  usedName,
  whatFollows,
  type Item,
  type Location,
  type Mark,
  type Trade,
} from '../src';

const known = (...titles: [string, number][]) => titles.map(([title, uses]) => ({ title, uses, approved: false }));
const item = (over: Partial<Item> & { id: string }): Item => ({
  jobId: 'j', locationId: 'bath', number: 1, title: 'Work', description: '', tradeId: null, companyId: 'c1', assignedTo: null, kind: 'completion', ready: true, waitingOn: [], waitingOnItems: [],
  readyBy: null, boughtOut: true, poOrCo: null, status: 'open', completedBy: null, completedAt: null, source: 'walk', btExternalId: null, createdBy: 'p1',
  createdAt: '2026-12-17T16:00:00Z', updatedAt: '2026-12-17T16:00:00Z', extra: {}, unfinished: false, visitId: null, hours: null, position: null, ...over,
});
const trade = (id: string, name: string, sortOrder: number): Trade => ({ id, name, sortOrder, active: true }) as Trade;
const TRADES = [trade('dry', 'Drywall', 1), trade('paint', 'Painting', 2), trade('elec', 'Electrical', 3), trade('stone', 'Stone', 4), trade('plumb', 'Plumbing', 5)];
const BATH = { id: 'bath', jobId: 'j', name: 'Guest Bath', number: '102', label: 'Guest Bath 102', floor: 'Level 1', kind: 'room', sortOrder: 1, active: true, walkedAt: null } as Location;

afterEach(() => resetFeatures());

describe('one name for one thing', () => {
  it('knows the same work written another way', () => {
    expect(usedName('Plaster touchup', known(['Plaster touch up', 1]))).toBe('Plaster touch up');
    expect(usedName('Paint air supply', known(['Paint air register', 9]))).toBe('Paint air register');
    expect(usedName('Paint AC vents', known(['Paint air register', 9]))).toBe('Paint air register');
    expect(usedName('Touch up wall paint', known(['Wall paint touch up', 4]))).toBe('Wall paint touch up');
    expect(usedName('Install outlet covers', known(['Install wall plate', 2]))).toBe('Install wall plate');
    expect(usedName('Replace (2) 1- gang outlets', known(['Replace (2) 1-gang receptacles', 1]))).toBe('Replace (2) 1-gang receptacles');
  });
  it('leaves a different count, size or thing alone', () => {
    const list = known(['Install (1) 2-gang wall plate', 3], ['Paint air register', 9], ['Install TV', 2]);
    expect(usedName('Install (2) 2-gang wall plates', list)).toBeNull();
    expect(usedName('Install (1) 1-gang wall plate', list)).toBeNull();
    expect(usedName('Paint bath exhaust register', list)).toBeNull();
    expect(usedName('Install shelf', list)).toBeNull();
    expect(usedName('Paint return air grille', list)).toBeNull();
    expect(usedName('', list)).toBeNull();
  });
  it('leaves the name already in use alone, and goes to the one used most', () => {
    expect(usedName('paint air register', known(['Paint air register', 1]))).toBeNull();
    expect(usedName('Paint air vent', known(['Paint air supply', 1], ['Paint air register', 6]))).toBe('Paint air register');
    // As many of each: the usual name for the thing.
    expect(usedName('Plaster touchup', known(['Plaster touchup', 1], ['Plaster touch up', 1]))).toBe('Plaster touch up');
    expect(usedName('Plaster touch up', known(['Plaster touchup', 1], ['Plaster touch up', 1]))).toBeNull();
  });
  it('calls an outlet cover a wall plate, not a receptacle', () => {
    expect(nameKey('Outlet cover')).toBe(nameKey('Wall plate'));
    expect(nameKey('Outlet')).toBe(nameKey('Receptacle'));
  });
});

describe('what comes next', () => {
  it('offers paint after a drywall repair, in the same spot', () => {
    const repair = item({ id: 'a', title: 'Drywall repair around right sconce', tradeId: 'dry' });
    expect(nextSteps(repair, [repair], TRADES)[0]).toEqual({ tradeId: 'paint', title: 'Paint touch up around right sconce' });
  });
  it('learns from what waited on that trade before', () => {
    const slab = item({ id: 'a', title: 'Install backsplash', tradeId: 'stone' });
    const outlet = item({ id: 'b', title: 'Trim out receptacles', tradeId: 'elec', waitingOnItems: ['a'], ready: false });
    const again = item({ id: 'c', title: 'Install countertop', tradeId: 'stone' });
    const steps = nextSteps(again, [slab, outlet, again], TRADES);
    expect(steps[0]).toEqual({ tradeId: 'elec', title: 'Trim out receptacles' });
    expect(steps.map((s) => s.tradeId)).toContain('plumb');
  });
  it('offers nothing the company has no trade for, and never the same trade', () => {
    const paint = item({ id: 'a', title: 'Paint', tradeId: 'paint' });
    expect(nextSteps(paint, [paint], [TRADES[0]!, TRADES[1]!])).toEqual([]);
    expect(nextSteps(item({ id: 'b', tradeId: null }), [], TRADES)).toEqual([]);
  });
  it('lists the open items that wait on it', () => {
    const list = [item({ id: 'a' }), item({ id: 'b', waitingOnItems: ['a'], ready: false }), item({ id: 'c', waitingOnItems: ['a'], status: 'complete' })];
    expect(whatFollows('a', list).map((i) => i.id)).toEqual(['b']);
  });
});

describe('part done', () => {
  it('finds the parts of a title that says several things', () => {
    expect(partsOf('Install switch and wall plate')).toEqual(['Install switch', 'Install wall plate']);
    expect(partsOf('Install (1) 1-gang receptacle and (2) 1-gang wall plates')).toEqual(['Install (1) 1-gang receptacle', 'Install (2) 1-gang wall plates']);
    expect(partsOf('Replace (2) receptacles and install (2) wall plates')).toEqual(['Replace (2) receptacles', 'Install (2) wall plates']);
    expect(partsOf('Trim and plumb (2) wall mount faucets and (2) sink drains')).toEqual(['Trim and plumb (2) wall mount faucets', 'Trim and plumb (2) sink drains']);
    expect(partsOf('Float wall and retexture')).toEqual(['Float wall', 'Retexture']);
    expect(partsOf('Install faucet, drain and mirror')).toEqual(['Install faucet', 'Install drain', 'Install mirror']);
  });
  it('does not take one place for two jobs', () => {
    expect(partsOf('Bondo, caulk and paint between baseboard and shower stone jamb')).toEqual([
      'Bondo between baseboard and shower stone jamb',
      'Caulk between baseboard and shower stone jamb',
      'Paint between baseboard and shower stone jamb',
    ]);
    expect(partsOf('Paint air register')).toEqual([]);
    expect(partsOf('Install TV')).toEqual([]);
    expect(partsOf('')).toEqual([]);
  });
  it('says what is left as one title', () => {
    expect(joinParts(['Install drain', 'Install mirror'])).toBe('Install drain and mirror');
    expect(joinParts(['Install drain', 'Paint wall'])).toBe('Install drain and paint wall');
    expect(joinParts(['Install faucet', 'Install drain', 'Install mirror'])).toBe('Install faucet, drain and mirror');
    expect(joinParts([])).toBe('');
  });
});

describe('work that holds up other work is a priority', () => {
  const list = [
    item({ id: 'a', number: 1, title: 'Paint wall', tradeId: 'paint' }),
    item({ id: 'b', number: 2, title: 'Paint baseboard', tradeId: 'paint' }),
    item({ id: 'c', number: 3, title: 'Install TV', tradeId: 'elec', locationId: 'other', waitingOnItems: ['b'], ready: false }),
  ];
  it('by itself, until it is complete', () => {
    const freed = freedWork(list);
    expect(isPriority(list[1]!, freed.get('b'))).toBe(true);
    expect(isPriority(list[0]!, freed.get('a'))).toBe(false);
    expect(isPriority({ priority: true }, undefined)).toBe(true);
    const done = list.map((i) => (i.id === 'c' ? { ...i, status: 'complete' as const } : i));
    expect(isPriority(done[1]!, freedWork(done).get('b'))).toBe(false);
  });
  it('goes to the top of its trade, whatever location waits on it', () => {
    const groups = groupItems(list, 'room', { locations: [BATH], companies: [], trades: TRADES });
    expect(groups[0]!.items.map((i) => i.id)).toEqual(['b', 'a']);
  });
  it('is said on the printed list', () => {
    const lines = jobList(list, { locations: [BATH], companies: [], trades: TRADES });
    const page = customPrintout(lines, DEFAULT_LIST_DESIGN, { job: { name: 'Job', address: '' }, date: new Date(2026, 11, 21) });
    expect(page.body.match(/rb-priority/g)).toHaveLength(1);
    expect(page.kind).toBe('Completion List');
  });
});

describe('a request for pricing', () => {
  it('has a blank for each price and a total, and does not say ready or waiting', () => {
    const lines = jobList([item({ id: 'a', title: 'Install backsplash' }), item({ id: 'b', title: 'Install countertop' })], { locations: [BATH], companies: [{ id: 'c1', name: 'The Company With It', defaultTradeId: 'stone', phone: null, email: null, active: true }] });
    const page = customPrintout(
      lines,
      { ...DEFAULT_LIST_DESIGN, title: 'Stone', groupBy: 'company', pricing: true },
      { job: { name: 'Job', address: '' }, date: new Date(2026, 11, 21), comments: () => [{ who: 'Me', at: '2026-12-20T10:00:00Z', body: 'You are late' }] },
    );
    // It may go to someone else: not who has the work, nor what was said to them.
    expect(page.body).not.toContain('The Company With It');
    expect(page.body).not.toContain('You are late');
    expect(page.kind).toBe('Request for Pricing');
    expect(page.fileName).toContain('Request for Pricing');
    expect(page.body.match(/rb-price/g)).toHaveLength(4);
    expect(page.body).not.toContain('Ready');
    expect(page.body).toContain('Guest Bath 102');
  });
});

describe('the order an item belongs to', () => {
  const lines = () => jobList([item({ id: 'a', poOrCo: 'CO 14' })], { locations: [BATH], companies: [] });
  it('is back on its own, with types still off', () => {
    expect(featureOn('orders')).toBe(true);
    expect(featureOn('types')).toBe(false);
    expect(lines()[0]!.item.poOrCo).toBe('CO 14');
  });
  it('can be put away again', () => {
    setFeatures({ orders: false });
    expect(featureOn('orders')).toBe(false);
  });
});

describe('the new marks', () => {
  const line: Mark = { tool: 'line', color: 'blue', from: [0.2, 0.2], to: [0.8, 0.2] };
  const glow: Mark = { tool: 'highlight', color: 'yellow', points: [[0.2, 0.5], [0.8, 0.5]] };
  it('draws a straight line in its color, and a highlight the work shows through', () => {
    expect(markShapes(line, 400, 400).some((s) => s.type === 'path' && s.stroke === MARK_COLORS.blue)).toBe(true);
    const [stroke, ...rest] = markShapes(glow, 400, 400);
    expect(rest).toHaveLength(0);
    expect(stroke).toMatchObject({ type: 'path', stroke: 'rgba(255, 214, 10, 0.42)' });
  });
  it('picks, moves and reshapes them', () => {
    expect(markAt([line], [0.5, 0.21], 400, 400)).toBe(0);
    expect(markAt([glow], [0.5, 0.51], 400, 400)).toBe(0);
    expect(markHandles(line)).toHaveLength(2);
    expect(moveMark(glow, 0, 0.1)).toMatchObject({ points: [[0.2, 0.6], [0.8, 0.6]] });
  });
  it('keeps them on a cropped photo, and says them to Claude', () => {
    const crop = { turns: 1 as const, angle: 0, box: { x: 0, y: 0, width: 1, height: 1 } };
    expect(croppedMarks([line, glow], 400, 400, crop).map((m) => m.tool)).toEqual(['line', 'highlight']);
    expect(describeMarks([line, glow]).join(' ')).toMatch(/blue line.*yellow highlight/);
  });
});
