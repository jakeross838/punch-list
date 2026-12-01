import { describe, expect, it } from 'vitest';
import { checkItem, closeMatches, closePairs, copyFor, duplicatesOf, openForText, ownParts, type Item } from '../src/index';

let n = 0;
const item = (over: Partial<Item> = {}): Item => {
  n += 1;
  return {
    id: `i${n}`,
    jobId: 'job',
    locationId: 'kitchen',
    number: n,
    assignedTo: null,
    title: 'Install range hood',
    description: 'Over the range, vented through the roof.',
    tradeId: 'carpentry',
    companyId: 'carpenter',
    kind: 'completion',
    ready: true,
    waitingOn: [],
    waitingOnItems: [],
    readyBy: null,
    boughtOut: true,
    poOrCo: null,
    status: 'open',
    completedBy: null,
    completedAt: null,
    source: 'typed',
    extra: { finish: 'Brass' },
    unfinished: false,
    visitId: null,
    hours: null,
    btExternalId: null,
    createdBy: 'someone',
    createdAt: '2026-11-02T15:00:00Z',
    updatedAt: '2026-11-02T15:00:00Z',
    ...over,
  };
};

describe('Copy to Another Company', () => {
  it('makes the same item for another company, with the trade that company does', () => {
    const original = item({ priority: true, visitId: 'v1', hours: 2, markedDoneAt: '2026-11-05T15:00:00Z' });
    const copy = copyFor(original, { companyId: 'electrician', tradeId: 'electrical', assignedTo: null });
    expect(copy).toMatchObject({
      title: 'Install range hood',
      description: 'Over the range, vented through the roof.',
      companyId: 'electrician',
      tradeId: 'electrical',
      assignedTo: null,
      kind: 'completion',
      priority: true,
      extra: { finish: 'Brass' },
      status: 'open',
      unfinished: false,
      ready: true,
    });
    // The visit and the time are the first company's own.
    expect(copy.visitId).toBeNull();
    expect(copy.hours).toBeNull();
    expect('markedDoneAt' in copy).toBe(false);
    expect(checkItem({ ...copy, locationId: original.locationId })).toEqual([]);
  });

  it('goes to someone on the team the same way', () => {
    const copy = copyFor(item(), { companyId: null, tradeId: null, assignedTo: 'person-1' });
    expect(copy).toMatchObject({ companyId: null, assignedTo: 'person-1', tradeId: 'carpentry' });
  });

  it('keeps what the item waits on, so the copy is not ready either', () => {
    const waiting = item({ ready: false, waitingOn: ['Owner'], waitingOnItems: ['i-other'], readyBy: '2026-11-20' });
    const copy = copyFor(waiting, { companyId: 'electrician', tradeId: 'electrical', assignedTo: null });
    expect(copy).toMatchObject({ ready: false, waitingOn: ['Owner'], waitingOnItems: ['i-other'], readyBy: '2026-11-20' });
  });

  it('leaves the order with the original: additional work is quoted by each company', () => {
    const extra = item({ kind: 'added_scope', poOrCo: 'CO 14', boughtOut: true });
    const copy = copyFor(extra, { companyId: 'electrician', tradeId: 'electrical', assignedTo: null });
    expect(copy.kind).toBe('added_scope');
    expect(copy.poOrCo).toBeNull();
  });

  it('copies a completed item as open work', () => {
    const done = item({ status: 'complete', completedBy: 'someone', completedAt: '2026-11-06T15:00:00Z' });
    expect(copyFor(done, { companyId: 'electrician', tradeId: 'electrical', assignedTo: null })).toMatchObject({ status: 'open', completedBy: null, completedAt: null });
  });
});

describe("each company's own part is not a duplicate", () => {
  it('knows the same title given to two companies, or to a company and a person, as their own parts', () => {
    expect(ownParts(item(), item({ companyId: 'electrician' }))).toBe(true);
    expect(ownParts(item(), item({ title: '  install   RANGE hood ', companyId: 'electrician' }))).toBe(true);
    expect(ownParts(item(), item({ companyId: null, assignedTo: 'person-1' }))).toBe(true);
    // The same company twice is the same work written twice.
    expect(ownParts(item(), item())).toBe(false);
    // One assigned to no one yet is no one's part.
    expect(ownParts(item(), item({ companyId: null }))).toBe(false);
    // Other wording is not a copy: it is still asked about.
    expect(ownParts(item(), item({ title: 'Range hood loose', companyId: 'electrician' }))).toBe(false);
  });

  it('says nothing about a copy for another company on the form', () => {
    const first = item();
    const copy = item({ companyId: 'electrician' });
    const draft = item({ companyId: null, unfinished: true });
    // With no one picked yet, the same title in the location is still pointed out.
    expect(duplicatesOf('Install range hood', 'kitchen', [first, copy]).map((i) => i.id)).toEqual([first.id, copy.id]);
    // The electrician's own item: the carpenter's is not in its way, and a second one of its own is.
    expect(duplicatesOf('Install range hood', 'kitchen', [first, copy], undefined, 'electrician').map((i) => i.id)).toEqual([copy.id]);
    expect(duplicatesOf('Install range hood', 'kitchen', [first, copy], copy.id, 'electrician')).toEqual([]);
    // A draft with nobody on it could be the same work.
    expect(duplicatesOf('Install range hood', 'kitchen', [first, draft], undefined, 'electrician').map((i) => i.id)).toEqual([draft.id]);
  });

  it('leaves the copies out of the close matches and out of Find Duplicates', () => {
    const first = item();
    const copy = item({ companyId: 'electrician' });
    const loose = item({ title: 'Range hood loose', companyId: 'electrician' });
    expect(closeMatches(copy, [first, copy, loose]).map((m) => m.item.id)).toEqual([loose.id]);
    expect(closeMatches({ locationId: 'kitchen', title: 'Install range hood', description: '' }, [first, copy]).map((m) => m.item.id)).toEqual([first.id, copy.id]);
    expect(closePairs([first, copy]).length).toBe(0);
    expect(closePairs([first, copy, loose]).map((p) => [p.a.id, p.b.id])).toEqual([
      [first.id, loose.id],
      [copy.id, loose.id],
    ]);
  });
});

describe('how long an item was open', () => {
  it('counts the days from when it was added to when it was completed', () => {
    expect(openForText('2026-11-10T15:00:00Z', '2026-11-10T19:30:00Z')).toBe('the same day it was added');
    expect(openForText('2026-11-10T15:00:00Z', '2026-11-11T15:00:00Z')).toBe('1 day after it was added');
    expect(openForText('2026-11-22T15:00:00Z', '2026-12-01T15:00:00Z')).toBe('9 days after it was added');
  });

  it('says nothing when a time is missing or they are the wrong way around', () => {
    expect(openForText('2026-11-10T15:00:00Z', null)).toBeNull();
    expect(openForText(undefined, '2026-11-10T15:00:00Z')).toBeNull();
    expect(openForText('not a time', '2026-11-10T15:00:00Z')).toBeNull();
    expect(openForText('2026-11-12T15:00:00Z', '2026-11-10T15:00:00Z')).toBeNull();
  });
});
