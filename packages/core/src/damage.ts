// Damage, written down the day it happens: who is responsible, and what the back charge is made of.
// The back charge is the cost of the repair, plus our supervision for the hours it took up, plus our
// supervision for every day it cost the schedule, both at the job's supervision cost for a month.
// The amounts stay with the builder: no company's page or list shows them.

import type { Damage, Item } from './types';

/** Working hours and working days in a month: 40 hours and 5 days a week, 52 weeks over 12 months. */
export const MONTH_HOURS = (40 * 52) / 12;
export const MONTH_DAYS = (5 * 52) / 12;

const cents = (v: number) => Math.round(v * 100) / 100;
/** A number typed or kept: none below zero, none past the most, null when it is not one. */
const amount = (v: unknown, most: number): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v.replace(/[$,\s]/g, '')) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= most ? cents(n) : null;
};

/** "1,250.50" typed as money: the number, or null when there is none. */
export const readMoney = (text: string): number | null => amount(text, 10_000_000);
/** Hours or days typed: the number, or null. */
export const readCount = (text: string): number | null => amount(text, 10_000);

/** Damage as kept, read back: only what is well formed. */
export function readDamage(raw: unknown): Damage | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  return {
    companyId: typeof d.companyId === 'string' && d.companyId !== '' ? d.companyId : null,
    cost: amount(d.cost, 10_000_000),
    hours: amount(d.hours, 10_000),
    days: amount(d.days, 10_000),
    note: typeof d.note === 'string' ? d.note.trim().slice(0, 1000) : '',
  };
}

export interface BackCharge {
  cost: number;
  /** Supervision for the hours of management it took up. */
  supervision: number;
  /** Supervision for the days it cost the schedule. */
  delay: number;
  total: number;
  /** Hours or days were given, and the job does not say what a month of supervision costs: they are not counted. */
  needsRate: boolean;
}

/** What the back charge comes to. month: what a month of supervision costs on the job. */
export function backCharge(damage: Damage, month: number | null | undefined): BackCharge {
  const rate = month && month > 0 ? month : 0;
  const cost = cents(damage.cost ?? 0);
  const supervision = cents((rate / MONTH_HOURS) * (damage.hours ?? 0));
  const delay = cents((rate / MONTH_DAYS) * (damage.days ?? 0));
  return { cost, supervision, delay, total: cents(cost + supervision + delay), needsRate: rate === 0 && ((damage.hours ?? 0) > 0 || (damage.days ?? 0) > 0) };
}

/** "$1,250.00" */
export function moneyText(v: number): string {
  const [whole, part] = Math.abs(cents(v)).toFixed(2).split('.');
  return `${v < 0 ? '-' : ''}$${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${part}`;
}

export interface DamageGroup {
  /** The company responsible, or null when nobody has been named yet. */
  companyId: string | null;
  items: Item[];
  total: number;
  needsRate: boolean;
}

/** A job's damage by who is responsible, the most money first and nobody named yet at the end. */
export function damageGroups(items: Item[], month: number | null | undefined): DamageGroup[] {
  const groups = new Map<string, DamageGroup>();
  for (const i of items) {
    if (!i.damage || i.status === 'removed') continue;
    const key = i.damage.companyId ?? '';
    const g = groups.get(key) ?? { companyId: i.damage.companyId, items: [], total: 0, needsRate: false };
    const c = backCharge(i.damage, month);
    g.items.push(i);
    g.total = cents(g.total + c.total);
    g.needsRate ||= c.needsRate;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) => Number(a.companyId === null) - Number(b.companyId === null) || b.total - a.total);
}
