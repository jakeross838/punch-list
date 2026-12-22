// Drafts fill themselves in. Right after a photo is saved as a draft, and again when Drafts opens
// (for any that could not be done on the walk, with no signal, say), Claude looks at each draft's
// photo, one at a time, with whatever was typed on it, and fills in its blanks: the title, where
// exactly and the company (the trade follows the company), the location when nobody said, and a mark
// around the problem when nobody has marked the photo. A draft stays a draft until someone checks it
// and taps Next, or Done from the camera; at a company whose admin allows it, one Claude is sure of
// goes on the list by itself and says so until someone looks at it. One photo can show several things to do: each
// other one becomes a draft of its own in the same location, with the photo, to check the same way. A draft someone is typing in is left to them.

import {
  finishesItself,
  isAssigned,
  readSuggestions,
  suggestContext,
  suggestionPatch,
  type Company,
  type FilledByClaude,
  type Item,
  type ItemSuggestion,
  type JobCompany,
  nameKey,
  tidyItem,
  type KnownTitle,
  type Location,
  type Mark,
  type StandardTitle,
  type Trade,
} from '@punch/core';
import { useSyncExternalStore } from 'react';
import { askClaude } from '@/ai/claude';
import { ClaudeError } from '@/ai/claudeErrors';
import type { DataApi } from '@/data/api';
import { blankDraft } from './ItemForm';

/** What the job knows, for the photo reader. */
export interface FillJob {
  data: DataApi;
  titles: StandardTitle[];
  trades: Trade[];
  companies: Company[];
  jobCompanies: JobCompany[];
  locations: Location[];
  /** The wording already used on the company's items. */
  known?: KnownTitle[];
  /** The job's selections and specs. */
  specs?: string;
  /** The open items in the draft's location, so nothing on the list already is added again. */
  openIn?: (locationId: string) => { n: number | null; title: string; description: string }[];
  /** The company lets items Claude is sure of go on the list by themselves. */
  finish?: boolean;
}

/** One draft as it was when it was queued, with its first photo. */
export interface FillTask {
  item: Pick<Item, 'id' | 'locationId' | 'title' | 'description' | 'companyId' | 'tradeId' | 'unfinished' | 'hours'> & Partial<Pick<Item, 'assignedTo' | 'jobId'>>;
  photo: { uri: string; marks: Mark[]; width?: number; height?: number };
}

export interface FillState {
  /** The draft being read now. */
  running: string | null;
  /** The drafts waiting their turn. */
  queued: string[];
}

let state: FillState = { running: null, queued: [] };
let queue: { task: FillTask; job: FillJob }[] = [];
const listeners = new Set<() => void>();
/** Filled in, or answered with nothing: not asked again. */
const tried = new Set<string>();
/** How often one was put back because too many were asked at once. */
const waits = new Map<string, number>();
const WAIT_MS = 20_000;
const MOST_WAITS = 6;
/** Typed in by someone: its answer is not used. */
const touched = new Set<string>();
/** Claude is not allowed here, not set up, or this month's allowance is used: nothing more is asked. */
let stopped = false;

function publish(next: FillState) {
  state = next;
  for (const l of listeners) l();
}

/** What Claude wrote, kept with the item: to say so on it, and to count how often it was kept. */
const filledBy = (s: ItemSuggestion, marked: boolean, finished: boolean): FilledByClaude => ({
  title: s.title,
  company: s.company,
  sure: s.sure === true,
  marked,
  ...(finished ? { finished: true } : {}),
});

/** The other things to do on a draft's photo, each a draft in the same location with the photo. */
async function addOthers(others: ItemSuggestion[], task: FillTask, job: FillJob, first: string, at: string) {
  const { uri, width, height, marks } = task.photo;
  const jobId = task.item.jobId;
  if (!jobId || !width || !height || others.length === 0) return;
  const there = new Set([first, ...(job.openIn?.(at) ?? []).map((i) => i.title)].map(nameKey));
  for (const o of others) {
    const key = nameKey(o.title);
    if (there.has(key) || o.same) continue;
    there.add(key);
    const blank = blankDraft(at);
    const { locationId, ...fields } = { ...blank, ...suggestionPatch(o, blank, job.trades, job.companies) };
    const finished = finishesItself(o, { ...fields, locationId }, job.finish === true);
    const id = await job.data.createItem({ ...tidyItem(fields), unfinished: !finished, jobId, locationId, source: 'walk', filled: filledBy(o, marks.length === 0 && !!o.mark, finished) });
    // Each has its own mark on its own copy of the photo.
    await job.data.addPhotos([{ jobId, itemId: id, uri, width, height, marks: marks.length > 0 || !o.mark ? marks : [o.mark] }]);
    // It is filled in already: Drafts does not ask about it again.
    tried.add(id);
  }
}

async function run() {
  if (state.running) return;
  const next = queue.shift();
  if (!next) {
    publish({ running: null, queued: [] });
    return;
  }
  const { task, job } = next;
  publish({ running: task.item.id, queued: queue.map((q) => q.task.item.id) });
  try {
    const location = job.locations.find((l) => l.id === task.item.locationId)?.label ?? null;
    const words = [task.item.title, task.item.description].map((w) => w.trim()).filter(Boolean).join('. ');
    const open = (task.item.locationId ? (job.openIn?.(task.item.locationId) ?? []) : []).flatMap((i) => (i.n !== null && i.title ? [{ n: i.n, title: i.title, description: i.description }] : []));
    const ctx = suggestContext({ photo: task.photo, locations: job.locations.filter((l) => l.active).map((l) => l.label), open, location, words, titles: job.titles, trades: job.trades, companies: job.companies, jobCompanies: job.jobCompanies, marks: task.photo.marks, known: job.known, specs: job.specs });
    const [suggestion, ...others] = readSuggestions(await askClaude('fill-in', ctx, [task.photo.uri]), ctx);
    tried.add(task.item.id);
    if (suggestion && !touched.has(task.item.id)) {
      const patch = suggestionPatch(suggestion, task.item, job.trades, job.companies);
      const at = task.item.locationId || (job.locations.find((l) => l.label === suggestion.location)?.id ?? '');
      const became = { title: task.item.title, companyId: task.item.companyId, ...patch, locationId: at };
      // Something a person typed first is theirs to finish.
      const finished = !!patch.title && finishesItself(suggestion, became, job.finish === true);
      // The mark first: an item that goes on the list by itself goes with its photo marked.
      const marked = suggestion.mark ? await job.data.markBarePhoto(task.item.id, [suggestion.mark]) : false;
      if (Object.keys(patch).length > 0 || marked || at !== task.item.locationId) {
        await job.data.updateItem(task.item.id, { ...patch, ...(at !== task.item.locationId ? { locationId: at } : {}), ...(finished ? { unfinished: false } : {}), ...(patch.title ? { filled: filledBy(suggestion, marked, finished) } : {}) });
      }
      // Only from a draft with nothing on it yet: one filled in before has had its others made.
      if (!task.item.title.trim() && !task.item.description.trim()) await addOthers(others, task, job, suggestion.title, at);
    }
  } catch (e) {
    const trouble = e instanceof ClaudeError ? e.trouble : null;
    if (trouble === 'busy' && (waits.get(task.item.id) ?? 0) < MOST_WAITS) {
      // Too many at once, on a long walk say: this one goes first again in a moment.
      waits.set(task.item.id, (waits.get(task.item.id) ?? 0) + 1);
      queue.unshift(next);
      publish({ running: task.item.id, queued: queue.map((q) => q.task.item.id) });
      await new Promise((done) => setTimeout(done, WAIT_MS));
    } else if (trouble === 'not_allowed' || trouble === 'not_set_up' || trouble === 'used_up' || trouble === 'signed_out' || trouble === 'not_agreed' || trouble === 'off') {
      stopped = true;
      queue = [];
    }
    // Anything else (no signal, say) is tried again the next time Drafts opens.
  } finally {
    publish({ running: null, queued: queue.map((q) => q.task.item.id) });
    void run();
  }
}

export const draftFill = {
  /**
   * Queues the drafts that have a photo and something still blank (the title, where exactly or who
   * does it), unless they are done or waiting already.
   */
  add(tasks: FillTask[], job: FillJob) {
    if (stopped) return;
    for (const task of tasks) {
      const id = task.item.id;
      const blank = task.item.title.trim() === '' || task.item.description.trim() === '' || !isAssigned(task.item);
      if (!task.item.unfinished || !blank) continue;
      if (tried.has(id) || touched.has(id) || state.running === id || queue.some((q) => q.task.item.id === id)) continue;
      queue.push({ task, job });
    }
    publish({ ...state, queued: queue.map((q) => q.task.item.id) });
    void run();
  },
  /** Claude was just allowed, or turned on: what was turned away before is asked again. */
  resume() {
    stopped = false;
  },
  /** Someone is typing in this draft: leave it to them. */
  touch(id: string) {
    if (touched.has(id)) return;
    touched.add(id);
    queue = queue.filter((q) => q.task.item.id !== id);
    publish({ ...state, queued: queue.map((q) => q.task.item.id) });
  },
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function useDraftFill(): FillState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** Whether this draft is being read now or waiting its turn. */
export const isFilling = (s: FillState, id: string) => s.running === id || s.queued.includes(id);
