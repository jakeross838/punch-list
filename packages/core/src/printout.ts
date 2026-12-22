// The lists as printed pages, to the house document standard: US Letter, Nunito Sans at 10 point,
// the five house colors, and tables that carry the content (dark slate header rows, light blue
// group bands, white and cream rows). The builder's own name is at the top of every page.
//
// A company's list: what is ready now, then what is waiting, grouped by what it waits on, then
// additional work that needs a price (to be quoted, with a line for the price), then blank lines to
// add anything missing. Items new since the last list say so. The owner's list says what the builder
// needs from them. The whole job list goes location by location with the company on every line. A
// list made to order takes any filters, groups by location, company or what it waits on, and shows
// the details picked on every line. The schedule pages further down are kept for when the schedule
// comes back. Plain HTML, so the phone turns it into a PDF and the preview page shows the very same
// thing.

import { isLogo } from './company';
import { featureOn } from './features';
import { NOT_ASSIGNED } from './assignees';
import { addDays, companyDaysText, dayOfDate, daysBetween, holidayGroups, holidayOn, holidaysBetween, isDay, mondayOf, visitEnd } from './dates';
import { holdText } from './holds';
import { kindText, orderText } from './orders';
import { holdsFor, type CompanyList, type ListLine, type ListLookups } from './lists';
import { timelineRows, workingIndex, type Timeline, type TimelineBar } from './timeline';
import { anyChange, changeText, movedText, type ScheduleChanges } from './tracking';
import { backCharge, moneyText } from './damage';
import { materialText } from './materials';
import { hoursText } from './time';
import { markShapes, type MarkShape } from './marks';
import { isPriced } from './rules';
import type { Item, Mark, Visit } from './types';
import { itemNumberLabel } from './views';
import { freesText, isPriority } from './workOrder';

/** The first photo of an item, ready to print: its picture (a data or file address) and its marks. */
export interface PrintPhoto {
  src: string;
  width: number;
  height: number;
  marks: Mark[];
}

export interface PrintSettings {
  job: { name: string; address: string };
  /** Whose list it is, at the top of every page: the company using the app. */
  builder?: string;
  /** The builder's logo, in place of its name at the top, when it has one. */
  logo?: string | null;
  /** The day the list is made. */
  date: Date;
  /** An item's photo, when photos are included. */
  photo?: (itemId: string) => PrintPhoto | undefined;
  /** Items that were not on the last list sent. */
  isNew?: (itemId: string) => boolean;
  /** Each item's comments to print, oldest first: only ones the company may see, never internal notes. */
  comments?: (itemId: string) => PrintComment[];
  /** Comments on the company's whole list, the same way. */
  listComments?: PrintComment[];
  /** The company's own page: its link, and the code to scan for it as an SVG. */
  link?: { url: string; code: string | null };
}

/** A comment ready to print: who wrote it, when (an ISO time) and what it says. */
export interface PrintComment {
  who: string;
  at: string;
  body: string;
}

export interface Printout {
  /** What the list is, for the preview and the share sheet: "SMS Carpentry". */
  title: string;
  /** The PDF's name: "Fish Completion List for SMS Carpentry, October 30 2026.pdf". */
  fileName: string;
  /** The heading in the page's top corner, for the page footer too: "Completion List". */
  kind: string;
  /** The page's content, laid out by PRINT_CSS inside an element with the class rb-doc. */
  body: string;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "October 30, 2026" */
export function printDate(date: Date): string {
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()}`;
}

/** A day as it reads on a list: "November 2", with the year only when it is not this one. The month and day never break apart. */
function dayText(ymd: string, today: Date, weekday = false): string {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return ymd;
  const name = weekday ? `${WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]}, ` : '';
  return `${name}${MONTHS[m - 1]}\u00a0${d}${y === today.getFullYear() ? '' : `, ${y}`}`;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** "3 ready now, 4 waiting and 1 to be quoted" */
function andList(parts: string[]): string {
  if (parts.length <= 1) return parts[0] ?? '';
  return `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
const esc = escapeHtml;

/** A file name the phone and every mail program accept. */
function safeName(text: string): string {
  return text.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function shapeSvg(s: MarkShape): string {
  switch (s.type) {
    case 'path':
      return `<path d="${s.d}" stroke="${s.stroke}" stroke-width="${s.strokeWidth}" fill="${s.fill ?? 'none'}" stroke-linecap="round" stroke-linejoin="round"/>`;
    case 'ellipse':
      return `<ellipse cx="${s.cx}" cy="${s.cy}" rx="${s.rx}" ry="${s.ry}" stroke="${s.stroke}" stroke-width="${s.strokeWidth}" fill="${s.fill ?? 'none'}"/>`;
    case 'rect':
      return `<rect x="${s.x}" y="${s.y}" width="${s.width}" height="${s.height}"${s.rx ? ` rx="${s.rx}"` : ''} stroke="${s.stroke}" stroke-width="${s.strokeWidth}" fill="${s.fill ?? 'none'}" stroke-linejoin="round"/>`;
    case 'text': {
      const anchor = s.anchor ? ` text-anchor="${s.anchor}"` : '';
      return `<text x="${s.x}" y="${s.y}" fill="${s.fill}" font-size="${s.fontSize}" font-weight="600"${anchor}>${esc(s.text)}</text>`;
    }
  }
}

/** Photo width on the page, in inches. Tall photos stop at PHOTO_MAX and crop a little. */
const PHOTO_WIDTH = 1.15;
const PHOTO_MAX = 1.45;

/**
 * A photo's marks as an SVG to lay over it, on a frame the photo's own shape (1000 wide), or ''
 * when it has none. Slice keeps them on the picture when it is cropped to fit, the way the picture
 * is: for the printouts and the company's page.
 */
export function marksSvg(marks: Mark[], photoWidth: number, photoHeight: number, fit: 'slice' | 'meet' = 'slice'): string {
  const w = 1000;
  const h = Math.max(1, Math.round((w * photoHeight) / (photoWidth || 1)));
  const shapes = marks.flatMap((m) => markShapes(m, w, h));
  return shapes.length > 0 ? `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid ${fit}">${shapes.map(shapeSvg).join('')}</svg>` : '';
}

function photoCell(photo: PrintPhoto | undefined): string {
  if (!photo) return '';
  // The marks are drawn on a frame the photo's own shape, cropped the same way as the picture.
  const w = 1000;
  const h = Math.max(1, Math.round((w * photo.height) / (photo.width || 1)));
  const height = Math.min(PHOTO_MAX, (PHOTO_WIDTH * h) / w).toFixed(2);
  return `<div class="rb-ph" style="height:${height}in"><img src="${esc(photo.src)}" alt="">${marksSvg(photo.marks, photo.width, photo.height)}</div>`;
}

/** The item number, and New when it was not on the last list. */
function numberCell(line: ListLine, settings: PrintSettings): string {
  const isNew = settings.isNew?.(line.item.id) ? '<div class="rb-new">New</div>' : '';
  return `${esc(itemNumberLabel(line.item))}${isNew}`;
}

/** Comments under an item, or under a list's heading: who, the day, and what they said. */
function commentsHtml(list: PrintComment[] | undefined, today: Date): string {
  if (!list || list.length === 0) return '';
  const one = (c: PrintComment) =>
    `<div class="rb-comment"><b>${esc(c.who)}</b>, ${esc(dayText(dayOfDate(new Date(c.at)), today))}: ${esc(c.body).replace(/\n/g, '<br>')}</div>`;
  return `<div class="rb-comments">${list.map(one).join('')}</div>`;
}

/** Priority, over the title: marked by hand, or because other work waits on it. */
const priorityTag = (line: ListLine) => (line.item.status === 'open' && isPriority(line.item, line.freed) ? '<div class="rb-priority">Priority</div>' : '');

/**
 * The title, then where exactly, then for additional work its order (or that it is to be quoted),
 * when it should be ready and how long it takes when those are known, then its comments.
 */
function workCell(line: ListLine, settings: PrintSettings): string {
  const { item } = line;
  const parts = [`${priorityTag(line)}<div class="rb-work">${esc(item.title)}</div>`];
  if (item.description) parts.push(`<div class="rb-desc">${esc(item.description)}</div>`);
  if (featureOn('types') && item.kind === 'added_scope') {
    const note = isPriced(item) ? `Additional, ${orderText(item.poOrCo)}` : 'Additional, to be quoted';
    parts.push(`<div class="rb-note">${esc(note)}</div>`);
  }
  const facts = [
    // On a company's list: what finishing it frees up, which is why it comes where it does.
    line.step !== null ? freesText(line.freed) || null : null,
    featureOn('orders') && !(featureOn('types') && item.kind === 'added_scope') ? orderText(item.poOrCo) || null : null,
    !item.ready && isDay(item.readyBy) ? `Ready by ${dayText(item.readyBy, settings.date, true)}` : null,
    materialText(item.material, (d) => dayText(d, settings.date)) || null,
    featureOn('hours') && item.hours !== null && item.hours > 0 ? `About ${hoursText(item.hours)}` : null,
    companyDaysText(item, (d) => dayText(d, settings.date)) || null,
  ].filter(Boolean);
  if (facts.length > 0) parts.push(`<div class="rb-note">${esc(facts.join(' · '))}</div>`);
  parts.push(commentsHtml(settings.comments?.(item.id), settings.date));
  return parts.join('');
}

/** Ready, or what it waits on. */
function readyCell(line: ListLine): string {
  if (line.item.ready) return 'Ready';
  return esc(`Waiting on ${line.waiting || 'something not named'}`);
}

function header(settings: PrintSettings, kind: string, title: string, summary: string): string {
  const { job, date } = settings;
  return [
    '<div class="rb-head">',
    `<div class="rb-brand">${
      settings.logo && isLogo(settings.logo)
        ? `<img class="rb-logo" src="${settings.logo}" alt="${esc(settings.builder ?? '')}">`
        : `<div class="rb-brand-name">${esc((settings.builder ?? '').toUpperCase())}</div>`
    }<div class="rb-brand-sub">PUNCH LIST</div></div>`,
    `<div class="rb-head-right"><b>${esc(kind)}</b>${esc(printDate(date))}</div>`,
    '</div>',
    `<h1 class="rb-title">${esc(title)}</h1>`,
    `<p class="rb-job">${esc([job.name, job.address].filter(Boolean).join(', '))}</p>`,
    `<p class="rb-summary">${esc(summary)}</p>`,
  ].join('');
}

/** The company's page: the code to scan and the link, to see the list with its photos, confirm it, put in times and comment. */
function linkBlock(link: PrintSettings['link']): string {
  if (!link) return '';
  // The code is drawn from the link by the app, never typed by anyone: only a plain SVG goes on the page.
  const code = link.code && /^<svg[\s>]/.test(link.code.trim()) && !/<script|<foreignObject|\son[a-z]+\s*=|javascript:/i.test(link.code) ? `<div class="rb-qr">${link.code}</div>` : '';
  return [
    '<div class="rb-link">',
    code,
    '<div class="rb-link-text"><b>Your Page</b>',
    featureOn('hours')
      ? 'Scan the code or open the link for this list with its photos, kept up to date. Confirm each item, say how long it takes, mark it done and comment on anything.'
      : 'Scan the code or open the link for this list with its photos, kept up to date. Confirm each item, mark it done and comment on anything.',
    `<div class="rb-url">${esc(link.url)}</div>`,
    '</div></div>',
  ].join('');
}

interface Column {
  label: string;
  width?: string;
  cell: (line: ListLine) => string;
  className?: string;
}

function table(columns: { label: string; width?: string }[], body: string): string {
  const cols = columns.map((c) => `<col${c.width ? ` style="width:${c.width}"` : ''}>`).join('');
  const head = columns.map((c) => `<th>${esc(c.label)}</th>`).join('');
  return `<table class="rb-table"><colgroup>${cols}</colgroup><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function rows(columns: Column[], lines: ListLine[], start = 0): string {
  return lines
    .map((line, i) => {
      const cells = columns.map((c) => `<td${c.className ? ` class="${c.className}"` : ''}>${c.cell(line)}</td>`).join('');
      return `<tr class="rb-row${(start + i) % 2 === 1 ? ' rb-alt' : ''}">${cells}</tr>`;
    })
    .join('');
}

const band = (span: number, text: string) => `<tr class="rb-band"><td colspan="${span}">${esc(text)}</td></tr>`;
const blanks = (span: number, count: number) =>
  Array.from({ length: count }, () => `<tr class="rb-blank">${'<td></td>'.repeat(span)}</tr>`).join('');

const photoColumn = (settings: PrintSettings): Column[] =>
  settings.photo ? [{ label: 'Photo', width: `${PHOTO_WIDTH + 0.16}in`, cell: (l: ListLine) => photoCell(settings.photo?.(l.item.id)) }] : [];

/** One company's list, for the sub. */
export function companyPrintout(list: CompanyList, settings: PrintSettings): Printout {
  const columns: Column[] = [
    // The order to do the work in, 1 first.
    { label: 'Order', width: '0.5in', cell: (l) => (l.step !== null ? String(l.step) : ''), className: 'rb-num' },
    { label: 'Item', width: '0.55in', cell: (l) => numberCell(l, settings), className: 'rb-num' },
    { label: 'Location', width: '1.3in', cell: (l) => esc(l.room) },
    { label: 'Work', cell: (l) => workCell(l, settings) },
    ...photoColumn(settings),
  ];
  const span = columns.length;
  const { ready, waiting, needsPrice } = list;

  const waitingCount = waiting.reduce((n, g) => n + g.lines.length, 0);
  const counts = [
    ready.length > 0 ? `${ready.length} ready now` : '',
    waitingCount > 0 ? `${waitingCount} waiting` : '',
    needsPrice.length > 0 ? `${needsPrice.length} to be quoted` : '',
  ].filter(Boolean);
  const summary =
    list.open === 0
      ? 'nothing open right now.'
      : counts.length === 1 && ready.length === list.open
        ? `${plural(list.open, 'open item')}, all ready now.`
        : `${plural(list.open, 'open item')}, ${andList(counts)}.`;
  const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const parts = [header(settings, 'Completion List', list.company, sentence(summary)), linkBlock(settings.link)];

  if (settings.listComments && settings.listComments.length > 0) {
    parts.push('<h2 class="rb-section">Comments</h2>');
    parts.push(commentsHtml(settings.listComments, settings.date));
  }

  parts.push('<h2 class="rb-section">Ready</h2>');
  if (ready.length > 0) {
    const ordered = ready.some((l) => l.freed.items > 0 || l.item.priority);
    parts.push(
      `<p class="rb-section-note">${ordered ? 'These can be done any time. Start at number 1: the first ones hold up the most other work.' : 'These can be done any time.'}</p>`,
    );
    parts.push(table(columns, rows(columns, ready)));
  } else {
    parts.push('<p class="rb-section-note">Nothing is ready yet.</p>');
  }

  if (waiting.length > 0) {
    parts.push('<h2 class="rb-section">Waiting</h2>');
    const body = waiting.map((g) => band(span, `Waiting on ${g.on}`) + rows(columns, g.lines)).join('');
    parts.push(table(columns, body));
  }

  if (needsPrice.length > 0) {
    // A line for the price on each one, to send back.
    const quoteColumns: Column[] = [
      ...columns.filter((c) => c.label !== 'Photo' && c.label !== 'Order'),
      { label: 'Price', width: '1.05in', cell: () => '$<span class="rb-price"></span>' },
      ...columns.filter((c) => c.label === 'Photo'),
    ];
    parts.push('<h2 class="rb-section">To Be Quoted</h2>');
    parts.push('<p class="rb-section-note">Extra work we would love a price for, item by item.</p>');
    parts.push(table(quoteColumns, rows(quoteColumns, needsPrice)));
  }

  const added = columns.filter((c) => c.label !== 'Photo' && c.label !== 'Order');
  parts.push('<h2 class="rb-section">Anything Missing</h2>');
  parts.push('<p class="rb-section-note">Add anything not on this list.</p>');
  parts.push(table(added, blanks(added.length, 6)));

  return {
    title: list.company,
    kind: 'Completion List',
    fileName: `${safeName(`${settings.job.name} Completion List for ${list.company}, ${printDate(settings.date).replace(',', '')}`)}.pdf`,
    body: parts.join(''),
  };
}

/** What the builder needs from the owner or the design team. */
export function partyPrintout(party: string, lines: ListLine[], settings: PrintSettings): Printout {
  const columns: Column[] = [
    { label: 'Item', width: '0.55in', cell: (l) => numberCell(l, settings), className: 'rb-num' },
    { label: 'Location', width: '1.3in', cell: (l) => esc(l.room) },
    { label: 'Work', cell: (l) => workCell(l, settings) },
    ...photoColumn(settings),
  ];
  const summary =
    lines.length === 0
      ? 'Nothing is waiting on you right now.'
      : `${lines.length === 1 ? 'This item is' : `These ${lines.length} items are`} waiting on your answer.`;
  const parts = [header(settings, 'Decisions Needed', party, summary)];
  if (lines.length > 0) {
    parts.push('<h2 class="rb-section">Decisions Needed</h2>');
    parts.push('<p class="rb-section-note">An answer on each of these lets the work go ahead.</p>');
    parts.push(table(columns, rows(columns, lines)));
  }
  return {
    title: party,
    kind: 'Decisions Needed',
    fileName: `${safeName(`${settings.job.name} Decisions Needed for ${party}, ${printDate(settings.date).replace(',', '')}`)}.pdf`,
    body: parts.join(''),
  };
}

// ---------- a list made to order ----------

export type ListGroupBy = 'location' | 'company' | 'waiting';
export type ListDetail = 'description' | 'location' | 'company' | 'type' | 'status' | 'comments' | 'photo';

export const LIST_GROUP_LABELS: Record<ListGroupBy, string> = { location: 'Location', company: 'Assigned To', waiting: 'Waiting On' };

/** What each line can show, in the order the sheet offers them: Type only while types are on. */
export function listDetails(): { detail: ListDetail; label: string }[] {
  return LIST_DETAILS.filter((d) => d.detail !== 'type' || featureOn('types'));
}

/** Every detail a line could show, types included. */
export const LIST_DETAILS: { detail: ListDetail; label: string }[] = [
  { detail: 'description', label: 'Description' },
  { detail: 'location', label: 'Location' },
  { detail: 'company', label: 'Assigned To' },
  { detail: 'type', label: 'Type' },
  { detail: 'status', label: 'Ready or Waiting' },
  { detail: 'comments', label: 'Comments' },
  { detail: 'photo', label: 'Photo' },
];

/** How a list made to order is laid out. */
export interface ListDesign {
  /** The title on the page; empty for the one the filters suggest. */
  title: string;
  groupBy: ListGroupBy;
  /** What each line shows, besides the item number and the title. */
  details: ListDetail[];
  /** Blank lines under each group, to add anything missing. */
  blankLines: boolean;
  /**
   * A request for pricing: each line has a blank for its price in place of ready or waiting, with a
   * total at the end, and the page says what it is. The items are the scope of work.
   */
  pricing?: boolean;
}

export const DEFAULT_LIST_DESIGN: ListDesign = {
  title: '',
  groupBy: 'location',
  details: ['description', 'company', 'type', 'status', 'comments', 'photo'],
  blankLines: false,
};

export interface CustomPrintSettings extends PrintSettings {
  /** The filters the list was made with, in words: "Ready", "SMS Carpentry". */
  filters?: string[];
}


interface LineGroup {
  label: string;
  /** The level, when grouped by location. */
  floor?: string;
  lines: ListLine[];
}

/** Open items first, then completed ones, each in the order given. */
const openFirst = (lines: ListLine[]) => [...lines.filter((l) => l.item.status !== 'complete'), ...lines.filter((l) => l.item.status === 'complete')];

function groupLines(lines: ListLine[], by: ListGroupBy): LineGroup[] {
  const groups = new Map<string, LineGroup & { order: number }>();
  const add = (key: string, label: string, line: ListLine, order: number, extra: Partial<LineGroup> = {}) => {
    const group = groups.get(key) ?? { label, lines: [], order, ...extra };
    group.lines.push(line);
    groups.set(key, group);
  };
  for (const line of lines) {
    const { item } = line;
    switch (by) {
      case 'location':
        add(item.locationId, line.room, line, 0, { floor: line.floor });
        break;
      case 'company':
        add(line.company, line.company, line, line.company === NOT_ASSIGNED ? 1 : 0);
        break;
      case 'waiting': {
        if (item.status === 'complete') add('complete', 'Completed', line, 4);
        else if (!isPriced(item)) add('price', 'To Be Quoted', line, 3);
        else if (item.ready) add('ready', 'Ready', line, 0);
        else {
          const on = line.waitingGroup || 'something not named';
          add(`waiting:${on.toLowerCase()}`, `Waiting on ${on}`, line, 1);
        }
        break;
      }
    }
  }
  const list = [...groups.values()];
  if (by === 'company') list.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
  // Ready first, then what waits (the biggest group first), what needs a price, and what is done.
  if (by === 'waiting') list.sort((a, b) => a.order - b.order || b.lines.length - a.lines.length || a.label.localeCompare(b.label));
  return list.map((g) => ({ label: g.label, floor: g.floor, lines: openFirst(g.lines) }));
}

/** A list made to order: the items given (filtered already, in floor order), laid out as designed. */
export function customPrintout(lines: ListLine[], design: ListDesign, settings: CustomPrintSettings): Printout {
  // A request for pricing goes to someone who may not have the work: never who has it now, or what
  // was said back and forth with them.
  const has = (d: ListDetail) => design.details.includes(d) && !(design.pricing && (d === 'company' || d === 'comments' || d === 'status'));
  const today = settings.date;
  const work = (line: ListLine) => {
    const { item } = line;
    const parts = [`${design.pricing ? '' : priorityTag(line)}<div class="rb-work">${esc(item.title)}</div>`];
    if (has('description') && item.description) parts.push(`<div class="rb-desc">${esc(item.description)}</div>`);
    const meta = [has('location') ? line.room : null, has('company') ? line.company : null, has('type') ? kindText(item) : null]
      .filter((x): x is string => !!x)
      .join(' \u00b7 ');
    if (meta) parts.push(`<div class="rb-meta">${esc(meta)}</div>`);
    // Whether additional work is priced always shows: it decides whether it can go ahead.
    if (featureOn('types') && !has('type') && item.kind === 'added_scope') parts.push(`<div class="rb-note">${esc(kindText(item))}</div>`);
    if (has('comments')) parts.push(commentsHtml(settings.comments?.(item.id), today));
    return parts.join('');
  };
  const status = (line: ListLine) =>
    line.item.status === 'complete' && line.item.completedAt ? esc(`Completed ${dayText(line.item.completedAt.slice(0, 10), today)}`) : readyCell(line);
  const columns: Column[] = [
    { label: 'Item', width: '0.5in', cell: (l) => numberCell(l, settings), className: 'rb-num' },
    { label: 'Work', cell: work },
    ...(has('status') ? [{ label: 'Ready', width: '1.45in', cell: status, className: 'rb-small' }] : []),
    ...(design.pricing ? [{ label: 'Price', width: '1.05in', cell: () => '$<span class="rb-price"></span>' }] : []),
    ...(has('photo') ? photoColumn(settings) : []),
  ];
  const span = columns.length;
  const openOf = (list: ListLine[]) => list.filter((l) => l.item.status === 'open');
  const groupBody = (group: LineGroup) =>
    band(span, `${group.label} \u00b7 ${plural(group.lines.length, 'item')}`) + rows(columns, group.lines) + (design.blankLines ? blanks(span, 2) : '');

  const title = design.title.trim() || 'Whole Job';
  const open = openOf(lines);
  const done = lines.length - open.length;
  const places = new Set(lines.map((l) => l.item.locationId)).size;
  const price = open.filter((l) => !isPriced(l.item)).length;
  const ready = open.filter((l) => l.item.ready && isPriced(l.item)).length;
  const waiting = open.length - ready - price;
  const counts = [
    ready > 0 ? `${ready} ready now` : '',
    waiting > 0 ? `${waiting} waiting` : '',
    price > 0 ? `${price} to be quoted` : '',
  ].filter(Boolean);
  const sentences: string[] = [];
  if (lines.length === 0) sentences.push('Nothing matches right now.');
  else if (design.pricing) sentences.push(`${plural(lines.length, 'item')} in ${plural(places, 'location')}. Please price each one as described and shown in its photo.`);
  else if (open.length > 0) sentences.push(`${plural(open.length, 'open item')} in ${plural(places, 'location')}: ${andList(counts)}.`);
  else sentences.push(`${plural(done, 'completed item')} in ${plural(places, 'location')}.`);
  if (done > 0 && open.length > 0 && !design.pricing) sentences.push(`Also ${plural(done, 'completed item')}.`);
  const kind = design.pricing ? 'Request for Pricing' : 'Completion List';
  const parts = [header(settings, kind, title, sentences.join(' '))];
  if (!design.pricing && settings.filters && settings.filters.length > 0) parts.push(`<p class="rb-filters">Filters: ${esc(settings.filters.join(', '))}.</p>`);

  // Grouping by who has it would name them, and by what it waits on does not matter for a price.
  const groupBy = design.pricing ? 'location' : design.groupBy;
  const groups = groupLines(lines, groupBy);
  if (groupBy === 'location') {
    // Level by level, as the job lists them.
    const floors: { floor: string; groups: LineGroup[] }[] = [];
    for (const g of groups) {
      const floor = g.floor ?? '';
      const last = floors[floors.length - 1];
      if (last && last.floor === floor) last.groups.push(g);
      else floors.push({ floor, groups: [g] });
    }
    for (const f of floors) {
      if (f.floor) parts.push(`<h2 class="rb-section">${esc(f.floor)}</h2>`);
      parts.push(table(columns, f.groups.map(groupBody).join('')));
    }
  } else if (groups.length > 0) {
    parts.push(`<h2 class="rb-section">By ${esc(LIST_GROUP_LABELS[groupBy])}</h2>`);
    parts.push(table(columns, groups.map(groupBody).join('')));
  }
  if (design.pricing && lines.length > 0) {
    parts.push('<div class="rb-total"><b>Total</b> $<span class="rb-price"></span></div>');
    parts.push('<div class="rb-total"><b>Days to Complete</b> <span class="rb-price"></span></div>');
    parts.push('<p class="rb-section-note">Write in anything you see that is needed and not listed here.</p>');
  }

  return {
    title,
    kind,
    fileName: `${safeName(`${settings.job.name} ${design.pricing ? 'Request for Pricing, ' : ''}${title}, ${printDate(settings.date).replace(',', '')}`)}.pdf`,
    body: parts.join(''),
  };
}

/** The whole job, for the builder: level by level, location by location, every detail on every line, photos included when given. */
export const WHOLE_JOB_DESIGN: ListDesign = {
  title: 'Whole Job',
  groupBy: 'location',
  details: ['description', 'company', 'type', 'status', 'comments', 'photo'],
  blankLines: true,
};

export function jobPrintout(lines: ListLine[], settings: PrintSettings): Printout {
  const page = customPrintout(lines, WHOLE_JOB_DESIGN, settings);
  return { ...page, fileName: `${safeName(`${settings.job.name} Completion List, ${printDate(settings.date).replace(',', '')}`)}.pdf` };
}

// ---------- a back charge ----------

export interface DamageLine {
  item: Item;
  room: string;
  /** The day it was written down, and who did: the start of the paper trail. */
  logged: { at: string; by: string };
}

/**
 * What a company is charged back for damage it was responsible for: each one with its photo, what
 * happened, when it was written down, and what the amount is made of, then the total and how
 * supervision is figured.
 */
export function backChargePrintout(company: string, lines: DamageLine[], month: number | null, settings: PrintSettings): Printout {
  const today = settings.date;
  const line = (l: DamageLine): ListLine => ({ item: l.item }) as ListLine;
  const by = new Map(lines.map((l) => [l.item.id, l]));
  const amounts = (item: Item) => {
    const c = backCharge(item.damage!, month);
    const d = item.damage!;
    const part = (label: string, v: number) => `<div class="rb-desc">${esc(label)}: ${esc(moneyText(v))}</div>`;
    return [
      c.cost > 0 ? part('Repair', c.cost) : '',
      c.supervision > 0 ? part(`Supervision, ${plural(d.hours ?? 0, 'hour')}`, c.supervision) : '',
      c.delay > 0 ? part(`Schedule, ${plural(d.days ?? 0, 'day')}`, c.delay) : '',
      `<div class="rb-work">${esc(moneyText(c.total))}</div>`,
    ].join('');
  };
  const columns: Column[] = [
    { label: 'Item', width: '0.5in', cell: (l) => esc(itemNumberLabel(l.item)), className: 'rb-num' },
    { label: 'Location', width: '1.15in', cell: (l) => esc(by.get(l.item.id)?.room ?? '') },
    {
      label: 'What Happened',
      cell: (l) => {
        const d = by.get(l.item.id)!;
        return [
          `<div class="rb-work">${esc(l.item.title)}</div>`,
          l.item.damage?.note ? `<div class="rb-desc">${esc(l.item.damage.note)}</div>` : l.item.description ? `<div class="rb-desc">${esc(l.item.description)}</div>` : '',
          `<div class="rb-note">${esc(`Written down ${dayText(dayOfDate(new Date(d.logged.at)), today)}${d.logged.by ? ` by ${d.logged.by}` : ''}`)}</div>`,
        ].join('');
      },
    },
    { label: 'Amount', width: '1.7in', cell: (l) => amounts(l.item) },
    ...photoColumn(settings),
  ];
  const total = lines.reduce((n, l) => n + Math.round(backCharge(l.item.damage!, month).total * 100), 0) / 100;
  const rated = !!month && month > 0 && lines.some((l) => (l.item.damage?.hours ?? 0) > 0 || (l.item.damage?.days ?? 0) > 0);
  const parts = [
    header(settings, 'Back Charge', company, `${plural(lines.length, 'item')} of damage, ${moneyText(total)} in all.`),
    table(columns, rows(columns, lines.map(line))),
    `<div class="rb-total"><b>Total</b> ${esc(moneyText(total))}</div>`,
    rated
      ? `<p class="rb-section-note">${esc(`Supervision on this job costs ${moneyText(month!)} a month. Hours of supervision are that over 173.33 working hours in a month, and days on the schedule are that over 21.67 working days in a month.`)}</p>`
      : '',
  ];
  return {
    title: `Back Charge, ${company}`,
    kind: 'Back Charge',
    fileName: `${safeName(`${settings.job.name} Back Charge for ${company}, ${printDate(today).replace(',', '')}`)}.pdf`,
    body: parts.join(''),
  };
}

// ---------- the three week look ahead ----------

/** When everything with a date is done, and who sets that date: the last visits, after the ones whose work they wait on. */
function finishLines(timeline: Timeline, company: (id: string) => string, date: Date): string[] {
  const finish = timeline.finish ? `Everything with a date is done by ${dayText(timeline.finish, date, true)}.` : '';
  const names = (list: TimelineBar[]) => andList([...new Set(list.map((b) => company(b.companyId)))]);
  const last = timeline.critical.filter((b) => b.end === timeline.finish);
  const lastCompanies = new Set(last.map((b) => b.companyId));
  const before = timeline.critical.filter((b) => b.end !== timeline.finish && !lastCompanies.has(b.companyId));
  const setBy = last.length > 0 ? `That date is set by ${names(last)}${before.length > 0 ? `, after ${names(before)}` : ''}.` : '';
  return [finish, setBy];
}

const LOOK_AHEAD_WEEKS = 3;

/** The look ahead starts this week, or next week once it is Friday: the day it goes out. */
export function lookAheadStart(today: string): string {
  const monday = mondayOf(today);
  return daysBetween(monday, today) >= 4 ? addDays(monday, 7) : monday;
}

/**
 * The schedule for everyone on the job, each week: every company's visits across the next three
 * weeks of working days, green once confirmed and blue for our best guess, then what each visit
 * covers with the location on every line, then what has no date yet.
 */
export function lookAheadPrintout(timeline: Timeline, lookups: ListLookups, settings: PrintSettings, today: string): Printout {
  const monday = lookAheadStart(today);
  const days = LOOK_AHEAD_WEEKS * 5;
  const lastDay = addDays(monday, (LOOK_AHEAD_WEEKS - 1) * 7 + 4);
  const company = (id: string) => lookups.companies.find((c) => c.id === id)?.name ?? 'Not set';
  const place = (id: string) => lookups.locations.find((l) => l.id === id)?.label ?? 'Not set';
  const inWindow = (b: TimelineBar) => !b.done && b.items.length > 0 && b.start <= lastDay && b.end >= monday;
  const rows = timelineRows(timeline, monday)
    .map((r) => ({ ...r, bars: r.bars.filter(inWindow) }))
    .filter((r) => r.bars.length > 0);
  const bars = rows.flatMap((r) => r.bars).sort((a, b) => a.start.localeCompare(b.start) || company(a.companyId).localeCompare(company(b.companyId)));
  const todayIndex = workingIndex(monday, today);

  const critical = new Set(timeline.critical.map((b) => b.key));
  const summary = [
    ...finishLines(timeline, company, settings.date),
    bars.length > 0
      ? `${plural(bars.length, 'visit')} in the next three weeks. Green is confirmed; blue is our best guess. Tell us if your dates do not work, or if anything is missing.`
      : 'No visits in the next three weeks.',
  ]
    .filter(Boolean)
    .join(' ');
  const parts = [header(settings, 'Schedule', 'Three Week Look Ahead', summary)];

  // The chart: a row for each company, a column for each working day.
  const weekHeads = Array.from({ length: LOOK_AHEAD_WEEKS }, (_, w) => `<th colspan="5" class="rb-g-week">Week of ${esc(dayText(addDays(monday, w * 7), settings.date))}</th>`).join('');
  const dayOf = (i: number) => addDays(monday, Math.floor(i / 5) * 7 + (i % 5));
  const dayHeads = Array.from({ length: days }, (_, i) => {
    const day = dayOf(i);
    return `<th class="rb-g-day${i % 5 === 0 ? ' rb-g-wk' : ''}${i === todayIndex ? ' rb-g-now' : ''}${holidayOn(day) ? ' rb-g-off' : ''}">${Number(day.slice(8))}</th>`;
  }).join('');
  const body = rows
    .map((r) => {
      const cells: string[] = [];
      for (let i = 0; i < days; ) {
        const bar = r.bars.find((b) => Math.max(0, workingIndex(monday, b.start)) === i);
        const wk = i % 5 === 0 ? ' rb-g-wk' : '';
        if (bar) {
          const span = Math.min(days - 1, workingIndex(monday, bar.end)) - i + 1;
          const kind = bar.kind === 'confirmed' ? ' rb-g-ok' : '';
          const sets = critical.has(bar.key) && !bar.pastDue ? ' rb-g-sets' : '';
          cells.push(`<td colspan="${span}" class="rb-g-cell${wk}"><div class="rb-g-bar${kind}${bar.pastDue ? ' rb-g-late' : ''}${sets}"></div></td>`);
          i += span;
        } else {
          cells.push(`<td class="rb-g-cell${wk}${i === todayIndex ? ' rb-g-now' : ''}${holidayOn(dayOf(i)) ? ' rb-g-off' : ''}"></td>`);
          i += 1;
        }
      }
      return `<tr><td class="rb-g-name">${esc(company(r.companyId))}</td>${cells.join('')}</tr>`;
    })
    .join('');
  if (rows.length > 0) {
    const cols = `<col style="width:1.35in">${'<col>'.repeat(days)}`;
    parts.push(
      `<table class="rb-gantt"><colgroup>${cols}</colgroup><thead><tr><th rowspan="2">Company</th>${weekHeads}</tr><tr>${dayHeads}</tr></thead><tbody>${body}</tbody></table>`,
    );
    const holidays = holidayGroups(holidaysBetween(monday, lastDay));
    parts.push(
      `<p class="rb-key"><span><i class="rb-g-ok"></i>Confirmed</span><span><i></i>Our best guess</span>${critical.size > 0 ? '<span><i class="rb-g-sets"></i>Sets the finish date</span>' : ''}${bars.some((b) => b.pastDue) ? '<span><i class="rb-g-late"></i>Over, with work still open</span>' : ''}${holidays.length > 0 ? '<span><i class="rb-g-off"></i>Holiday</span>' : ''}</p>`,
    );
    if (holidays.length > 0) {
      parts.push(
        `<p class="rb-section-note">${esc(`No work on ${holidays.map((h) => `${h.name}, ${h.days.map((d) => dayText(d, settings.date, true)).join(' and ')}`).join('; ')}.`)}</p>`,
      );
    }

    // What each visit covers: the company, when, and the work, each piece with where it is.
    const columns = [
      { label: 'When', width: '1.75in' },
      { label: 'Company', width: '1.35in' },
      { label: 'Work' },
    ];
    const visitRows = bars
      .map((b, i) => {
        const when = b.days > 1 ? `${dayText(b.start, settings.date, true)} to ${dayText(b.end, settings.date, true)}` : dayText(b.start, settings.date, true);
        const asked = b.visit?.askedStart && !b.visit.confirmed ? `, other dates asked: ${dayText(b.visit.askedStart, settings.date, true)}` : '';
        const status = b.pastDue ? 'Over, with work still open' : b.kind === 'confirmed' ? 'Confirmed' : 'Our best guess';
        const work = b.items.map((item) => `<div><b>${esc(item.title)}</b>, ${esc(place(item.locationId))}</div>`).join('');
        return `<tr class="rb-row${i % 2 === 1 ? ' rb-alt' : ''}"><td>${esc(when)}<div class="rb-meta">${esc(`${plural(b.days, 'day')}, ${status.toLowerCase()}${asked}`)}</div></td><td>${esc(company(b.companyId))}</td><td>${work}</td></tr>`;
      })
      .join('');
    parts.push('<h2 class="rb-section">What Each Visit Covers</h2>');
    parts.push(table(columns, visitRows));
  }

  if (timeline.noDate.length > 0) {
    const look = holdsFor(lookups);
    const columns = [{ label: 'Location', width: '1.35in' }, { label: 'Company', width: '1.35in' }, { label: 'Work' }];
    const undated = timeline.noDate
      .map(
        (item, i) =>
          `<tr class="rb-row${i % 2 === 1 ? ' rb-alt' : ''}"><td>${esc(place(item.locationId))}</td><td>${esc(item.companyId ? company(item.companyId) : 'Not set')}</td><td><div class="rb-work">${esc(item.title)}</div><div class="rb-note">${esc(`Waiting on ${holdText(item, look) || 'something not named'}`)}</div></td></tr>`,
      )
      .join('');
    parts.push('<h2 class="rb-section">No Date Yet</h2>');
    parts.push('<p class="rb-section-note">These go on the schedule once what they wait on has a date.</p>');
    parts.push(table(columns, undated));
  }
  if (timeline.needsPrice.length > 0) {
    const columns = [{ label: 'Location', width: '1.35in' }, { label: 'Company', width: '1.35in' }, { label: 'Work' }];
    const quoted = timeline.needsPrice
      .map(
        (item, i) =>
          `<tr class="rb-row${i % 2 === 1 ? ' rb-alt' : ''}"><td>${esc(place(item.locationId))}</td><td>${esc(item.companyId ? company(item.companyId) : 'Not set')}</td><td><div class="rb-work">${esc(item.title)}</div>${item.description ? `<div class="rb-desc">${esc(item.description)}</div>` : ''}</td></tr>`,
      )
      .join('');
    parts.push('<h2 class="rb-section">To Be Quoted</h2>');
    parts.push('<p class="rb-section-note">Extra work that goes on the schedule once it has its purchase order, variance purchase order or change order.</p>');
    parts.push(table(columns, quoted));
  }

  return {
    title: 'Three Week Look Ahead',
    kind: 'Schedule',
    fileName: `${safeName(`${settings.job.name} Three Week Look Ahead, ${printDate(settings.date).replace(',', '')}`)}.pdf`,
    body: parts.join(''),
  };
}

// ---------- the whole schedule ----------

/** Weeks on one chart of the Whole Schedule; a longer job takes more than one. At least a couple of months shows. */
const SCHEDULE_WEEKS = 16;
const SCHEDULE_MIN_WEEKS = 8;

/** "November", or "January 2027" in another year. */
function monthText(ymd: string, today: Date): string {
  const [y, m] = ymd.split('-').map(Number);
  return `${MONTHS[(m ?? 1) - 1]}${y === today.getFullYear() ? '' : ` ${y}`}`;
}

/** A visit's days: "Monday, November 2" or "Monday, November 2 to Wednesday, November 4". */
function spanText(start: string, end: string, today: Date): string {
  return end === start ? dayText(start, today, true) : `${dayText(start, today, true)} to ${dayText(end, today, true)}`;
}

/**
 * The whole job's schedule, sent with the look ahead: every company's work week by week from this
 * week to the finish, green once confirmed and blue for our best guess, then every visit company by
 * company, what moved since the schedule last went out, and what is not on it yet.
 */
export function schedulePrintout(timeline: Timeline, lookups: ListLookups, settings: PrintSettings, today: string, options: { changes?: ScheduleChanges | null } = {}): Printout {
  const company = (id: string) => lookups.companies.find((c) => c.id === id)?.name ?? 'Not set';
  const from = mondayOf(today);
  const live = timeline.bars.filter((b) => !b.done && b.items.length > 0);
  const rows = timelineRows({ ...timeline, bars: live }, from);
  const bars = rows.flatMap((r) => r.bars);
  const critical = new Set(timeline.critical.map((b) => b.key));
  const summary = [
    ...finishLines(timeline, company, settings.date),
    bars.length > 0
      ? `${plural(bars.length, 'visit')} for ${plural(rows.length, 'company', 'companies')}. Green is confirmed; blue is our best guess. Tell us if your dates do not work.`
      : 'Nothing on the schedule yet.',
  ]
    .filter(Boolean)
    .join(' ');
  const parts = [header(settings, 'Schedule', 'Whole Schedule', summary)];

  if (rows.length > 0) {
    // The chart: a row for each company, a column for each week from this one to the finish.
    const lastMonday = mondayOf(bars.reduce((m, b) => (b.end > m ? b.end : m), from));
    const weeks: string[] = [];
    for (let m = from; m <= lastMonday || weeks.length < SCHEDULE_MIN_WEEKS; m = addDays(m, 7)) weeks.push(m);
    for (let at = 0; at < weeks.length; at += SCHEDULE_WEEKS) {
      const shown = weeks.slice(at, at + SCHEDULE_WEEKS);
      const months: { name: string; span: number }[] = [];
      for (const m of shown) {
        const name = monthText(m, settings.date);
        const lastMonth = months[months.length - 1];
        if (lastMonth && lastMonth.name === name) lastMonth.span += 1;
        else months.push({ name, span: 1 });
      }
      const monthHeads = months.map((m) => `<th colspan="${m.span}" class="rb-g-week">${esc(m.name)}</th>`).join('');
      const weekHeads = shown.map((m) => `<th class="rb-g-day rb-g-wk${m === from ? ' rb-g-now' : ''}">${Number(m.slice(8))}</th>`).join('');
      const body = rows
        .map((r) => {
          const cells = shown.map((m) => {
            const friday = addDays(m, 4);
            // Work that is over with items still open shows in this week.
            const on = r.bars.filter((b) => (b.start <= friday && b.end >= m) || (b.pastDue && m === from));
            if (on.length === 0) return `<td class="rb-g-cell rb-g-wk${m === from ? ' rb-g-now' : ''}"></td>`;
            const ok = on.every((b) => b.kind === 'confirmed') ? ' rb-g-ok' : '';
            const late = on.some((b) => b.pastDue) ? ' rb-g-late' : '';
            const sets = on.some((b) => critical.has(b.key) && !b.pastDue) ? ' rb-g-sets' : '';
            return `<td class="rb-g-cell rb-g-wk"><div class="rb-g-bar${ok}${late}${sets}"></div></td>`;
          });
          return `<tr><td class="rb-g-name">${esc(company(r.companyId))}</td>${cells.join('')}</tr>`;
        })
        .join('');
      parts.push(
        `<table class="rb-gantt"><colgroup><col style="width:1.35in">${'<col>'.repeat(shown.length)}</colgroup><thead><tr><th rowspan="2">Company</th>${monthHeads}</tr><tr>${weekHeads}</tr></thead><tbody>${body}</tbody></table>`,
      );
    }
    parts.push(
      `<p class="rb-key"><span><i class="rb-g-ok"></i>Confirmed</span><span><i></i>Our best guess</span>${critical.size > 0 ? '<span><i class="rb-g-sets"></i>Sets the finish date</span>' : ''}${bars.some((b) => b.pastDue) ? '<span><i class="rb-g-late"></i>Over, with work still open</span>' : ''}<span>Each column is a week, from its Monday</span></p>`,
    );

    // Every visit, company by company.
    const columns = [{ label: 'When', width: '2.45in' }, { label: 'Status', width: '1.3in' }, { label: 'Work' }];
    const visitRows = rows
      .map((r) => {
        const lines = r.bars
          .map((b, i) => {
            const status = b.pastDue ? 'Over, with work still open' : b.kind === 'confirmed' ? 'Confirmed' : 'Our best guess';
            const asked = b.visit?.askedStart && !b.visit.confirmed ? `Other dates asked: ${dayText(b.visit.askedStart, settings.date, true)}` : '';
            // Each title once, with how many when it is in more than one place.
            const counts = new Map<string, number>();
            for (const item of b.items) counts.set(item.title, (counts.get(item.title) ?? 0) + 1);
            const titles = [...counts].slice(0, 3).map(([title, n]) => (n > 1 ? `${title} (${n})` : title));
            const more = counts.size - titles.length;
            const work = `${plural(b.items.length, 'item')}: ${andList(more > 0 ? [...titles, `${more} more`] : titles)}`;
            return `<tr class="rb-row${i % 2 === 1 ? ' rb-alt' : ''}"><td>${esc(spanText(b.start, b.end, settings.date))}<div class="rb-meta">${esc(plural(b.days, 'day'))}</div></td><td>${esc(status)}${asked ? `<div class="rb-meta">${esc(asked)}</div>` : ''}</td><td>${esc(work)}</td></tr>`;
          })
          .join('');
        return band(3, company(r.companyId)) + lines;
      })
      .join('');
    parts.push('<h2 class="rb-section">Every Visit</h2>');
    parts.push(table(columns, visitRows));
  }

  // What moved since the schedule last went out.
  const changes = options.changes;
  if (changes && anyChange(changes)) {
    const sent = dayText(dayOfDate(new Date(changes.sentAt)), settings.date, true);
    const { was, now, days } = changes.finish;
    const finishNote =
      was && now && days !== 0
        ? `The finish date moved ${movedText(days)}, from ${dayText(was, settings.date, true)} to ${dayText(now, settings.date, true)}.`
        : was && now
          ? `The finish date has not moved: ${dayText(now, settings.date, true)}.`
          : '';
    parts.push(`<h2 class="rb-section">What Moved Since ${esc(sent)}</h2>`);
    if (finishNote) parts.push(`<p class="rb-section-note">${esc(finishNote)}</p>`);
    if (changes.changes.length > 0) {
      const columns = [{ label: 'Company', width: '1.6in' }, { label: 'Was', width: '1.95in' }, { label: 'Now', width: '1.95in' }, { label: 'What Changed' }];
      const span = (s: { start: string; end: string } | null) => (s ? spanText(s.start, s.end, settings.date) : 'Not on it');
      const moved = changes.changes
        .map(
          (c, i) =>
            `<tr class="rb-row${i % 2 === 1 ? ' rb-alt' : ''}"><td><b>${esc(company(c.companyId))}</b></td><td>${esc(span(c.was))}</td><td>${esc(span(c.now))}</td><td>${esc(changeText(c))}</td></tr>`,
        )
        .join('');
      parts.push(table(columns, moved));
    }
  }

  // What is not on the schedule yet, company by company.
  const waiting = [...timeline.noDate, ...timeline.needsPrice];
  if (waiting.length > 0) {
    const look = holdsFor(lookups);
    const groups = new Map<string, { noDate: Item[]; quote: Item[] }>();
    for (const item of timeline.noDate) {
      const g = groups.get(item.companyId ?? '') ?? { noDate: [], quote: [] };
      g.noDate.push(item);
      groups.set(item.companyId ?? '', g);
    }
    for (const item of timeline.needsPrice) {
      const g = groups.get(item.companyId ?? '') ?? { noDate: [], quote: [] };
      g.quote.push(item);
      groups.set(item.companyId ?? '', g);
    }
    const columns = [{ label: 'Company', width: '1.6in' }, { label: 'Items', width: '0.7in' }, { label: 'Why' }];
    const notYet = [...groups]
      .sort((a, b) => (a[0] ? company(a[0]) : 'zz').localeCompare(b[0] ? company(b[0]) : 'zz'))
      .map(([companyId, g], i) => {
        const holds = [...new Set(g.noDate.map((item) => holdText(item, look) || 'something not named'))];
        const why = [g.noDate.length > 0 ? `${g.noDate.length} waiting on ${andList(holds)}` : '', g.quote.length > 0 ? `${g.quote.length} to be quoted` : '']
          .filter(Boolean)
          .join('; ');
        return `<tr class="rb-row${i % 2 === 1 ? ' rb-alt' : ''}"><td><b>${esc(companyId ? company(companyId) : 'Not set')}</b></td><td class="rb-num">${g.noDate.length + g.quote.length}</td><td>${esc(why)}</td></tr>`;
      })
      .join('');
    parts.push('<h2 class="rb-section">Not on the Schedule Yet</h2>');
    parts.push('<p class="rb-section-note">These go on the schedule once what they wait on has a date, or once they have their order. The Three Week Look Ahead lists each one.</p>');
    parts.push(table(columns, notYet));
  }

  return {
    title: 'Whole Schedule',
    kind: 'Schedule',
    fileName: `${safeName(`${settings.job.name} Whole Schedule, ${printDate(settings.date).replace(',', '')}`)}.pdf`,
    body: parts.join(''),
  };
}

const FONT = "'Nunito Sans', -apple-system, 'Helvetica Neue', Helvetica, Arial, sans-serif";

/** The house look, kept to the class rb-doc so the preview page can show it beside the app. */
export const PRINT_CSS = `
.rb-doc{font-family:${FONT};font-size:10pt;line-height:1.35;color:#3B5864;background:#FFFFFF;-webkit-print-color-adjust:exact;print-color-adjust:exact;-webkit-text-size-adjust:none}
.rb-doc *{box-sizing:border-box}
.rb-head{display:flex;justify-content:space-between;align-items:flex-end;padding-bottom:9pt;border-bottom:0.75pt solid #CBD8DB}
.rb-brand-name{font-size:16pt;font-weight:700;letter-spacing:0.26em;line-height:1}
.rb-logo{display:block;max-height:34pt;max-width:170pt;object-fit:contain}
.rb-brand-sub{font-size:7pt;font-weight:600;letter-spacing:0.42em;color:#4E7A8C;margin-top:4pt}
.rb-head-right{text-align:right;font-size:9pt;color:#4E7A8C;line-height:1.3}
.rb-head-right b{display:block;font-size:10pt;font-weight:700;color:#3B5864}
.rb-title{font-size:20pt;font-weight:700;line-height:1.15;margin:18pt 0 2pt;letter-spacing:-0.01em}
.rb-job{font-size:10.5pt;color:#4E7A8C;margin:0}
.rb-summary{margin:8pt 0 0}
.rb-section{font-size:12pt;font-weight:700;margin:18pt 0 0;padding-bottom:4pt;border-bottom:1.25pt solid #5B8699;page-break-after:avoid;break-after:avoid}
.rb-section-note{font-size:9pt;color:#4E7A8C;margin:5pt 0 7pt}
.rb-section + .rb-table{margin-top:8pt}
.rb-table{width:100%;border-collapse:collapse;table-layout:fixed}
.rb-table thead{display:table-header-group}
.rb-table th{background:#3B5864;color:#FFFFFF;font-size:7.5pt;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;text-align:left;padding:5pt 6pt}
.rb-table td{padding:6pt;vertical-align:top;border-bottom:0.75pt solid #CBD8DB;background:#FFFFFF;overflow-wrap:break-word}
.rb-table tr{page-break-inside:avoid;break-inside:avoid}
.rb-table tr.rb-alt td{background:#F7F5EC}
.rb-table tr.rb-band td{background:#CBD8DB;font-weight:700;padding:4pt 6pt;page-break-after:avoid;break-after:avoid}
.rb-table tr.rb-blank td{height:26pt}
.rb-price{display:inline-block;width:0.72in;margin-left:3pt;border-bottom:0.75pt solid #5B8699;vertical-align:baseline}
.rb-num{font-weight:700;font-variant-numeric:tabular-nums}
.rb-new{display:inline-block;margin-top:3pt;padding:0 3pt;border:0.75pt solid #4E7A8C;border-radius:2pt;font-size:7pt;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#4E7A8C}
.rb-small{font-size:9pt}
.rb-late{font-weight:700}
.rb-work{font-weight:700}
.rb-priority{display:inline-block;margin-bottom:2pt;padding:0 3pt;border:0.75pt solid #A8321E;border-radius:2pt;font-size:7pt;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:#A8321E}
.rb-total{margin-top:10pt;text-align:right}
.rb-total .rb-price{width:1.4in}
.rb-desc{margin-top:1pt}
.rb-note{margin-top:2pt;font-size:9pt;color:#4E7A8C}
.rb-meta{margin-top:2pt;font-size:9pt;color:#4E7A8C}
.rb-filters{margin:4pt 0 0;font-size:9pt;color:#4E7A8C}
.rb-comments{margin-top:4pt;padding-left:6pt;border-left:1.5pt solid #CBD8DB}
.rb-comment{font-size:8.5pt;line-height:1.3;margin-top:2pt;overflow-wrap:break-word}
.rb-comment b{font-weight:700}
.rb-section + .rb-comments{margin-top:8pt}
.rb-gantt{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:14pt}
.rb-gantt thead{display:table-header-group}
.rb-gantt th{background:#3B5864;color:#FFFFFF;font-size:7.5pt;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;text-align:left;padding:4pt 6pt;vertical-align:bottom}
.rb-gantt th.rb-g-week{border-left:0.75pt solid #5B8699}
.rb-gantt th.rb-g-day{background:#4E7A8C;text-align:center;padding:2pt 0;font-size:7pt;letter-spacing:0;font-variant-numeric:tabular-nums}
.rb-gantt th.rb-g-now{background:#3B5864}
.rb-gantt td{border-bottom:0.75pt solid #CBD8DB;padding:3pt 1pt;height:19pt;vertical-align:middle}
.rb-gantt tr{page-break-inside:avoid;break-inside:avoid}
.rb-gantt td.rb-g-name{font-weight:700;font-size:8.5pt;line-height:1.2;padding:3pt 6pt 3pt 0;overflow-wrap:break-word}
.rb-gantt .rb-g-wk{border-left:0.75pt solid #CBD8DB}
.rb-gantt td.rb-g-now{background:#F7F5EC}
.rb-g-bar{height:11pt;border-radius:2pt;background:#4E7A8C}
.rb-g-bar.rb-g-ok,.rb-key i.rb-g-ok{background:#4E7F5E}
.rb-g-bar.rb-g-late,.rb-key i.rb-g-late{border:1.25pt solid #B42318}
.rb-g-bar.rb-g-sets,.rb-key i.rb-g-sets{box-shadow:0 0 0 1.25pt #1D1D1F}
.rb-gantt .rb-g-off,.rb-key i.rb-g-off{background:#F7F5EC}
.rb-gantt th.rb-g-off{background:#CBD8DB;color:#3B5864}
.rb-key{display:flex;flex-wrap:wrap;gap:4pt 16pt;margin:6pt 0 0;font-size:8.5pt;color:#4E7A8C}
.rb-key i{display:inline-block;width:14pt;height:8pt;border-radius:2pt;margin-right:5pt;vertical-align:-1pt;background:#4E7A8C}
.rb-link{display:flex;gap:11pt;align-items:center;margin:12pt 0 0;padding:8pt 10pt;border:0.75pt solid #CBD8DB;border-radius:3pt;page-break-inside:avoid;break-inside:avoid}
.rb-qr{flex:none;width:0.9in;height:0.9in}
.rb-qr svg{display:block;width:100%;height:100%}
.rb-link-text{font-size:9pt;line-height:1.35}
.rb-link-text b{display:block;font-size:10.5pt;font-weight:700;margin-bottom:1pt}
.rb-url{margin-top:3pt;font-size:8pt;color:#4E7A8C;word-break:break-all;overflow-wrap:anywhere}
.rb-ph{position:relative;width:${PHOTO_WIDTH}in;overflow:hidden;border-radius:3pt;background:#F7F5EC}
.rb-ph img{display:block;width:100%;height:100%;object-fit:cover}
.rb-ph svg{position:absolute;left:0;top:0;width:100%;height:100%;font-family:${FONT}}
`;

/**
 * A printout as a whole page. fontCss carries the house font when the page cannot load it by name;
 * pageMargins is off on the iPhone, where the margins are set when the PDF is made instead.
 */
export function printPage(printout: Printout, options: { fontCss?: string; pageMargins?: boolean } = {}): string {
  const page = options.pageMargins === false ? '@page{size:letter;margin:0}' : '@page{size:letter;margin:0.75in}';
  return [
    '<!DOCTYPE html><html><head><meta charset="utf-8">',
    `<title>${esc(printout.title)}</title>`,
    `<style>${options.fontCss ?? ''}${PRINT_CSS}${page}html,body{margin:0;padding:0;background:#FFFFFF}</style>`,
    `</head><body><div class="rb-doc">${printout.body}</div></body></html>`,
  ].join('');
}

/** The footer on every page: the job and list on the left, the page on the right. */
export function footerText(printout: Printout, settings: Pick<PrintSettings, 'job' | 'date'>): string {
  return `${settings.job.name}, ${printout.kind}, ${printout.title}, ${printDate(settings.date)}`;
}
