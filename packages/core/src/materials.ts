// Where an item's material is: ordered, with its tracking number and the day it is expected, or on
// site, with a photo of it. Ordering it makes the item wait on the delivery until that day; the
// material on site makes it ready again, unless something else still holds it up.

import { isDay } from './dates';
import type { ItemFields } from './rules';
import type { Material } from './types';

/** What an item waits on while its material is on the way. */
export const MATERIAL_WAIT = 'Material Delivery';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const oneLine = (v: unknown, most: number) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '');

/** A material as kept, read back: only what is well formed. */
export function readMaterial(raw: unknown): Material | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (m.state !== 'ordered' && m.state !== 'on_site') return null;
  const expected = typeof m.expected === 'string' && isDay(m.expected) ? m.expected : null;
  return { state: m.state, what: oneLine(m.what, 120), tracking: oneLine(m.tracking, 300), expected };
}

/** What setting an item's material changes on it: the material, and whether it waits on the delivery. */
export function withMaterial(
  item: Pick<ItemFields, 'ready' | 'waitingOn' | 'waitingOnItems' | 'readyBy'>,
  material: Material | null,
): Pick<ItemFields, 'material' | 'ready' | 'waitingOn' | 'waitingOnItems' | 'readyBy'> {
  const next = readMaterial(material);
  const others = item.waitingOn.filter((w) => !same(w, MATERIAL_WAIT));
  if (next?.state === 'ordered') {
    return { material: next, ready: false, waitingOn: [...others, MATERIAL_WAIT], waitingOnItems: item.waitingOnItems, readyBy: next.expected ?? item.readyBy };
  }
  // It was waiting on the delivery and on nothing else: it is ready now.
  const was = others.length !== item.waitingOn.length;
  const held = others.length > 0 || item.waitingOnItems.length > 0;
  if (!was) return { material: next, ready: item.ready, waitingOn: item.waitingOn, waitingOnItems: item.waitingOnItems, readyBy: item.readyBy };
  return { material: next, ready: !held, waitingOn: others, waitingOnItems: item.waitingOnItems, readyBy: held ? item.readyBy : null };
}

/** "Material on site", or "Material ordered, expected January 4". day: how a day reads there. */
export function materialText(material: Material | null | undefined, day: (ymd: string) => string): string {
  if (!material) return '';
  if (material.state === 'on_site') return 'Material on site';
  return material.expected ? `Material ordered, expected ${day(material.expected)}` : 'Material ordered';
}

/** Where a tracking number is followed: the carrier's own page, or null when the number does not say whose it is. */
export function trackingLink(tracking: string): string | null {
  const text = tracking.trim();
  if (/^https:\/\/[^\s<>"']+$/i.test(text)) return text;
  const n = text.replace(/[\s-]/g, '').toUpperCase();
  if (/^1Z[0-9A-Z]{16}$/.test(n)) return `https://www.ups.com/track?tracknum=${n}`;
  if (/^9[0-9]{19,21}$/.test(n)) return `https://tools.usps.com/go/TrackConfirmAction?tLabels=${n}`;
  if (/^([0-9]{12}|[0-9]{15})$/.test(n)) return `https://www.fedex.com/fedextrack/?trknbr=${n}`;
  return null;
}
