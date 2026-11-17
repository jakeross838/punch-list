import { describe, expect, it } from 'vitest';
import { activityLines, activityLookups, itemChanges, type Activity, type Item } from '../src/index';

const item = (over: Partial<Item> = {}): Item => ({
  id: 'i1',
  jobId: 'j',
  locationId: 'laundry',
  number: 21, assignedTo: null,
  title: 'Patch drywall',
  description: '',
  tradeId: 'painting',
  companyId: 'triple-h',
  kind: 'deficiency',
  ready: true,
  waitingOn: [], waitingOnItems: [],
  readyBy: null,
  boughtOut: true,
  poOrCo: null,
  status: 'open',
  completedBy: null,
  completedAt: null,
  extra: {},
  unfinished: false,
  visitId: null, hours: null,
  source: 'typed',
  btExternalId: null,
  createdBy: 'jake',
  createdAt: '2026-10-30T13:00:00.000Z',
  updatedAt: '2026-10-30T13:00:00.000Z',
  ...over,
});

const look = activityLookups({
  people: [
    { id: 'jake', email: 'jake@rossbuilt.com', name: 'Jake Ross', active: true, role: 'admin', sees: 'all', phone: null },
    { id: 'sam', email: 'sam@rossbuilt.com', name: 'Sam Rivera', active: true, role: 'admin', sees: 'all', phone: null },
  ],
  items: [item(), item({ id: 'i2', title: 'Install towel bar', locationId: 'bath' })],
  locations: [
    { id: 'laundry', jobId: 'j', name: 'Laundry', number: '119', label: 'Laundry 119', floor: 'Level 1', kind: 'room', sortOrder: 1, active: true, walkedAt: null },
    { id: 'kitchen', jobId: 'j', name: 'Kitchen', number: '109', label: 'Kitchen 109', floor: 'Level 1', kind: 'room', sortOrder: 2, active: true, walkedAt: null },
    { id: 'bath', jobId: 'j', name: 'Bathroom', number: '116', label: 'Bathroom 116', floor: 'Level 1', kind: 'room', sortOrder: 3, active: true, walkedAt: null },
  ],
  companies: [
    { id: 'triple-h', name: 'Triple H Painting', defaultTradeId: 'painting', phone: null, email: null, active: true },
    { id: 'sms', name: 'SMS Carpentry', defaultTradeId: 'carpentry', phone: null, email: null, active: true },
  ],
  trades: [
    { id: 'painting', name: 'Painting', sortOrder: 1 },
    { id: 'carpentry', name: 'Carpentry', sortOrder: 2 },
  ],
  visits: [],
  customFields: [{ id: 'found-by', label: 'Found By', kind: 'list', options: ['Owner'], sortOrder: 1, active: true }],
  today: new Date(2026, 9, 31),
});

let n = 0;
const at = (minutes: number) => new Date(Date.UTC(2026, 9, 30, 13, minutes)).toISOString();
const entry = (over: Partial<Activity> & Pick<Activity, 'kind'>): Activity => ({ id: `a${String(++n).padStart(3, '0')}`, jobId: 'j', itemId: 'i1', personId: 'jake', at: at(0), ...over });
const change = (minutes: number, field: string, before: string | null, after: string | null, personId = 'jake'): Activity =>
  entry({ kind: 'item_changed', at: at(minutes), field, before, after, personId });

describe('activity', () => {
  it('logs an item change the way the database does: a column for each field, the values as text', () => {
    const changes = itemChanges(item(), item({ companyId: 'sms', ready: false, waitingOn: ['Owner'], updatedAt: 'later' }));
    expect(changes).toEqual([
      { field: 'company_id', before: 'triple-h', after: 'sms' },
      { field: 'ready', before: 'true', after: 'false' },
      { field: 'waiting_on', before: '[]', after: '["Owner"]' },
    ]);
  });

  it("leaves the company's done out of the log when the status says it, as the database does", () => {
    const said = item({ markedDoneAt: '2026-11-04T17:10:00.000Z' });
    const done = item({ status: 'complete', completedBy: 'jake', completedAt: at(5), markedDoneAt: null });
    expect(itemChanges(said, done).map((c) => c.field)).not.toContain('marked_done_at');
    // Not Done on its own is a line: back on the company's list.
    expect(itemChanges(said, item({ markedDoneAt: null })).map((c) => c.field)).toEqual(['marked_done_at']);
  });

  it('reads adding an item and its photo, done together, as one line', () => {
    const lines = activityLines(
      [entry({ kind: 'item_created', at: at(0), field: 'created', after: 'Patch drywall' }), entry({ kind: 'photo_added', at: at(1) }), entry({ kind: 'photo_marked', at: at(2) })],
      look,
    );
    expect(lines).toEqual([
      { key: 'a001', at: at(2), personId: 'jake', who: 'Jake Ross', itemId: 'i1', action: 'added Patch drywall', detail: 'Laundry 119. With a photo, marked up.' },
    ]);
  });

  it('puts several changes close together in one line, each field from where it started to where it ended', () => {
    const lines = activityLines(
      [
        change(30, 'company_id', 'triple-h', 'sms'),
        change(31, 'ready', 'true', 'false'),
        change(31, 'waiting_on', null, '["Owner", "Volcano Stone"]'),
        change(32, 'description', '', 'Two screw holes.'),
        change(33, 'description', 'Two screw holes.', ''),
        change(34, 'bought_out', 'true', 'false'),
        change(35, 'extra', '{}', '{"found-by": "Owner"}'),
      ],
      look,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      action: 'changed Patch drywall',
      detail: 'Laundry 119. Assigned to SMS Carpentry. Not ready. Waiting on Owner and Volcano Stone. Found By: Owner.',
    });
  });

  it('says who it is assigned to, a company or someone on the team, with nothing about the one it was before', () => {
    const toSam = activityLines([change(40, 'company_id', 'triple-h', null), change(40, 'assigned_to', null, 'sam'), change(40, 'visit_id', 'v1', null)], look);
    expect(toSam).toHaveLength(1);
    expect(toSam[0]).toMatchObject({ action: 'assigned Patch drywall to Sam Rivera', detail: 'Laundry 119. Off its visit.' });
    const back = activityLines([change(50, 'assigned_to', 'sam', null), change(50, 'company_id', null, 'sms')], look);
    expect(back.map((l) => l.action)).toEqual(['assigned Patch drywall to SMS Carpentry']);
    // Several items at once: one line.
    const many = activityLines(
      ['i1', 'i2'].flatMap((itemId) => [
        { ...change(60, 'company_id', null, 'sms'), itemId },
        { ...change(60, 'assigned_to', 'sam', null), itemId },
      ]),
      look,
    );
    expect(many.map((l) => l.action)).toEqual(['assigned 2 items to SMS Carpentry']);
  });

  it('keeps completing its own line, and starts a new line after a while or for someone else', () => {
    const lines = activityLines(
      [
        change(0, 'title', 'Patch wall', 'Patch drywall'),
        change(20, 'title', 'Patch drywall', 'Patch drywall and paint'),
        change(21, 'description', '', 'Behind the door.', 'sam'),
        change(22, 'status', 'open', 'complete', 'sam'),
        change(22, 'completed_by', null, 'sam', 'sam'),
      ],
      look,
    );
    expect(lines.map((l) => `${l.who} ${l.action}`)).toEqual([
      'Sam Rivera completed Patch drywall',
      'Sam Rivera changed Patch drywall',
      'Jake Ross changed Patch drywall',
      'Jake Ross changed Patch drywall',
    ]);
    expect(lines[3]?.detail).toBe('Laundry 119. Renamed from Patch wall.');
  });

  it('says it plainly for drafts put on the lists, moves, readiness, and a change made and undone', () => {
    const lines = activityLines(
      [
        change(0, 'unfinished', 'true', 'false'),
        change(30, 'location_id', 'laundry', 'kitchen'),
        change(60, 'ready', 'false', 'true'),
        change(60, 'waiting_on', '["Owner"]', null),
        change(90, 'company_id', 'triple-h', 'sms'),
        change(91, 'company_id', 'sms', 'triple-h'),
      ],
      look,
    );
    expect(lines.map((l) => l.action)).toEqual(['marked Patch drywall ready', 'moved Patch drywall to Kitchen 109', 'put Patch drywall on the lists']);
  });

  it('reads visits, lists sent and setup', () => {
    const job = (kind: Activity['kind'], minutes: number, detail: Activity['detail']): Activity => entry({ kind, at: at(minutes), itemId: null, detail });
    const lines = activityLines(
      [
        job('location_added', 0, { label: 'Roof Deck 301' }),
        job('location_added', 0, { label: 'Office 302' }),
        job('location_renamed', 1, { from: 'Office 302', to: 'Home Office 302' }),
        job('company_added', 2, { company_id: 'sms', trade_id: 'carpentry' }),
        job('visit_added', 3, { company_id: 'sms', start: '2026-11-03', days: 2, confirmed: false }),
        job('visit_changed', 4, { company_id: 'sms', start: '2026-11-03', days: 2, confirmed: true, was_start: '2026-11-03', was_days: 2, was_confirmed: false }),
        job('list_sent', 5, { list: 'company:sms', items: 5 }),
        job('list_sent', 6, { list: 'party:design team', items: 1 }),
      ],
      look,
    );
    expect(lines.map((l) => [l.action, l.detail])).toEqual([
      ['sent the Design Team list', '1 item.'],
      ['sent the SMS Carpentry list', '5 items.'],
      ['confirmed the visit for SMS Carpentry', 'Tuesday, November 3, 2 days, confirmed.'],
      ['scheduled SMS Carpentry', 'Tuesday, November 3, 2 days, our best guess.'],
      ['added SMS Carpentry to the job', 'Carpentry.'],
      ['renamed Office 302 to Home Office 302', ''],
      ['added 2 locations', 'Roof Deck 301, Office 302.'],
    ]);
  });

  it('counts the items put on a visit in the visit\'s line, and keeps them in each item\'s History', () => {
    const entries = [
      entry({ kind: 'visit_added', at: at(10), itemId: null, detail: { visit_id: 'v1', company_id: 'sms', start: '2026-11-03', days: 1, confirmed: true } }),
      { ...change(10, 'visit_id', null, 'v1'), itemId: 'i1' },
      { ...change(10, 'visit_id', null, 'v1'), itemId: 'i2' },
    ];
    expect(activityLines(entries, look).map((l) => [l.action, l.detail])).toEqual([['scheduled SMS Carpentry', 'Tuesday, November\u00a03, 1 day, confirmed. 2 items.']]);
    expect(activityLines(entries.filter((e) => e.itemId === 'i2'), look, { forItem: true }).map((l) => l.action)).toEqual(['scheduled it']);
  });

  it('leaves out a draft\'s first title in the job\'s Activity, which names the item already, and keeps it in the History', () => {
    const entries = [change(0, 'title', '', 'Patch drywall'), change(0, 'unfinished', 'true', 'false')];
    expect(activityLines(entries, look)[0]).toMatchObject({ action: 'put Patch drywall on the lists', detail: 'Laundry 119.' });
    expect(activityLines(entries, look, { forItem: true })[0]).toMatchObject({ action: 'put it on the lists', detail: 'Title: Patch drywall.' });
  });

  it('calls the item it in its own History, and names Buildertrend for an import', () => {
    const lines = activityLines(
      [
        entry({ kind: 'item_created', at: at(0), field: 'created', after: 'Patch drywall', personId: null, imported: true }),
        change(40, 'status', 'open', 'complete'),
      ],
      look,
      { forItem: true },
    );
    expect(lines.map((l) => `${l.who} ${l.action}`)).toEqual(['Jake Ross completed it', 'Buildertrend added it']);
    expect(lines[0]?.detail).toBe('');
  });
});

describe('a job brought up to date with its list', () => {
  // What the update writes: each change in the item's history, marked as brought in, all at once.
  const brought = (itemId: string, field: string, before: string | null, after: string | null, minutes = 0): Activity =>
    entry({ kind: 'item_changed', itemId, personId: null, imported: true, at: at(minutes), field, before, after });
  const three = activityLookups({
    people: [{ id: 'jake', email: 'jake@example.test', name: 'Jake Ross', active: true, role: 'admin', sees: 'all', phone: null }],
    items: [item(), item({ id: 'i2', title: 'Install towel bar', locationId: 'bath' }), item({ id: 'i3', title: 'Hang the mirror', locationId: 'bath' }), item({ id: 'i4', title: 'Caulk the tub', locationId: 'bath' })],
    locations: [
      { id: 'laundry', jobId: 'j', name: 'Laundry', number: '119', label: 'Laundry 119', floor: 'Level 1', kind: 'room', sortOrder: 1, active: true, walkedAt: null },
      { id: 'bath', jobId: 'j', name: 'Bathroom', number: '116', label: 'Bathroom 116', floor: 'Level 1', kind: 'room', sortOrder: 3, active: true, walkedAt: null },
    ],
    companies: [],
    trades: [],
    visits: [],
    customFields: [],
    today: new Date(2026, 9, 31),
  });

  it('reads as one line on the job, by Buildertrend, with what it did', () => {
    const lines = activityLines(
      [
        // Completed: its status, and Ready with it.
        brought('i1', 'status', 'open', 'complete'),
        brought('i1', 'ready', 'false', 'true'),
        brought('i1', 'waiting_on', '["Supplier"]', '[]'),
        // Marked done by its company: open, to check.
        brought('i2', 'marked_done_at', null, '2026-11-11T14:02:32.12+00:00'),
        // Ready now.
        brought('i3', 'ready', 'false', 'true'),
        brought('i3', 'waiting_on', '["Subcontractor"]', '[]'),
        brought('i3', 'ready_by', '2026-10-29', null),
        // A new Ready By only.
        brought('i4', 'ready_by', '2026-10-29', '2026-11-18'),
      ],
      three,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ who: 'Buildertrend', action: 'updated 4 items from a list', detail: '1 completed, 1 to check, 1 now ready. Laundry 119 and Bathroom 116.' });
  });

  it('keeps each change in the item\'s own History', () => {
    const lines = activityLines([brought('i3', 'ready', 'false', 'true'), brought('i3', 'waiting_on', '["Subcontractor"]', '[]'), brought('i4', 'ready_by', '2026-10-29', '2026-11-18')], three, { forItem: true });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.every((l) => l.who === 'Buildertrend')).toBe(true);
    expect(lines.some((l) => l.action.includes('updated'))).toBe(false);
  });

  it('leaves one item\'s change as its own line, and what people did as theirs', () => {
    const one = activityLines([brought('i3', 'ready', 'false', 'true')], three);
    expect(one).toHaveLength(1);
    expect(one[0]?.who).toBe('Buildertrend');
    expect(one[0]?.action).not.toContain('from a list');
    // Jake completing two items in the same moment is still Jake's line.
    const mixed = activityLines(
      [brought('i3', 'ready', 'false', 'true'), brought('i4', 'ready_by', '2026-10-29', '2026-11-18'), change(0, 'status', 'open', 'complete'), { ...change(0, 'status', 'open', 'complete'), itemId: 'i2' }],
      three,
    );
    expect(mixed.map((l) => `${l.who} ${l.action}`).sort()).toEqual(['Buildertrend updated 2 items from a list', 'Jake Ross completed 2 items']);
  });

  it('is a line for each time the list was brought in', () => {
    const lines = activityLines(
      [brought('i1', 'ready_by', null, '2026-11-18', 0), brought('i2', 'ready_by', null, '2026-11-18', 0), brought('i3', 'ready_by', null, '2026-11-25', 30), brought('i4', 'ready_by', null, '2026-11-25', 30)],
      three,
    );
    expect(lines.map((l) => l.action)).toEqual(['updated 2 items from a list', 'updated 2 items from a list']);
  });
});

describe('done photos', () => {
  it('says a done photo, from the team or from the company page', () => {
    const fromPage = activityLines(
      [entry({ kind: 'photo_added', personId: null, at: at(1), detail: { photo_id: 'p1', done: true, from_company: true, company_id: 'triple-h', author_name: 'Mike' } })],
      look,
    );
    expect(fromPage).toHaveLength(1);
    expect(fromPage[0]).toMatchObject({ who: 'Mike at Triple H Painting', action: 'added a done photo to Patch drywall', detail: 'Laundry 119. From their page.' });
    const ours = activityLines(
      [entry({ kind: 'photo_added', at: at(2), detail: { photo_id: 'p2', done: true } }), entry({ kind: 'photo_added', at: at(3), detail: { photo_id: 'p3', done: true } })],
      look,
    );
    expect(ours[0]).toMatchObject({ who: 'Jake Ross', action: 'added 2 done photos to Patch drywall' });
    // In the item's own History it is "it".
    expect(activityLines([entry({ kind: 'photo_added', at: at(4), detail: { photo_id: 'p4', done: true } })], look, { forItem: true })[0]).toMatchObject({ action: 'added a done photo to it' });
  });
});

describe("the owner's page", () => {
  const owners = activityLookups({
    people: [],
    items: [item({ id: 'o1', title: '', description: 'Scratch on the pantry door', source: 'owner', unfinished: true, companyId: null, tradeId: null, locationId: 'kitchen' })],
    locations: [{ id: 'kitchen', jobId: 'j', name: 'Kitchen', number: '109', label: 'Kitchen 109', floor: 'Level 1', kind: 'room', sortOrder: 2, active: true, walkedAt: null }],
    companies: [],
    trades: [],
    visits: [],
    customFields: [],
    today: new Date(2026, 9, 31),
  });

  it('says what the owner added, in their words, with their photo, as one line', () => {
    const lines = activityLines(
      [
        entry({ kind: 'item_created', itemId: 'o1', personId: null, at: at(1) }),
        entry({ kind: 'owner_item_added', itemId: 'o1', personId: null, at: at(1), detail: { from_owner: true, author_name: 'Karen' } }),
        entry({ kind: 'photo_added', itemId: 'o1', personId: null, at: at(1), detail: { photo_id: 'p1', from_owner: true, author_name: 'Karen' } }),
      ],
      owners,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ who: 'Karen, the owner', action: 'added something to look at', detail: 'Kitchen 109. Scratch on the pantry door. With a photo.' });
    // No name typed: still the owner, never "Someone".
    const unnamed = activityLines([entry({ kind: 'owner_item_added', itemId: 'o1', personId: null, at: at(2), detail: { from_owner: true } })], owners);
    expect(unnamed[0]).toMatchObject({ who: 'The owner', detail: 'Kitchen 109. Scratch on the pantry door.' });
    // In the item's own History.
    const history = activityLines([entry({ kind: 'owner_item_added', itemId: 'o1', personId: null, at: at(3), detail: { author_name: 'Karen' } })], owners, { forItem: true });
    expect(history[0]).toMatchObject({ who: 'Karen, the owner', action: 'added it from their page', detail: '' });
  });

  it('says what the owner signed off, and what was still open then', () => {
    const lines = activityLines(
      [
        entry({ kind: 'owner_signed_off', itemId: null, personId: null, at: at(5), detail: { author_name: 'Karen Lee', location_id: 'kitchen', label: 'Kitchen 109', open: 2 } }),
        entry({ kind: 'owner_signed_off', itemId: null, personId: null, at: at(6), detail: { author_name: 'Karen Lee', location_id: null, label: null, open: 0 } }),
      ],
      owners,
    );
    expect(lines).toHaveLength(2);
    expect(lines[1]).toMatchObject({ who: 'Karen Lee, the owner', action: 'signed off Kitchen 109', detail: '2 items still open then.' });
    expect(lines[0]).toMatchObject({ who: 'Karen Lee, the owner', action: 'signed off the job', detail: 'Nothing was open.' });
  });
});
