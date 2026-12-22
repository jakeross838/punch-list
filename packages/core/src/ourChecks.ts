// Our Checks: what the builder's own team checks on a job, by stage, like setting the control line
// while it is framed and running the dishwasher at the end. Picking one puts it on the list for
// someone on the team, once in each location it belongs in (a washer in every laundry room). Nothing
// here goes on a company's list.

import { nameKey } from './names';
import { roomKind } from './roomTasks';
import type { Item, Location, RoomKind } from './types';

export type CheckStage = 'framing' | 'rough' | 'finish' | 'final';
export const CHECK_STAGES: CheckStage[] = ['framing', 'rough', 'finish', 'final'];
export const STAGE_LABELS: Record<CheckStage, string> = { framing: 'Framing', rough: 'Rough In', finish: 'Finishes', final: 'Final' };

export interface OurCheck {
  id: string;
  stage: CheckStage;
  title: string;
  /** The kinds of room it is done in; null for once, for the whole house. */
  rooms: RoomKind[] | null;
}

const c = (stage: CheckStage, id: string, title: string, rooms: RoomKind[] | null = null): OurCheck => ({ stage, id, title, rooms });

export const OUR_CHECKS: OurCheck[] = [
  c('framing', 'control-line', 'Set control line'),
  c('framing', 'openings', 'Check window and door openings against the plans'),
  c('framing', 'straps', 'Check straps and hold downs'),
  c('framing', 'plumb', 'Check walls for plumb and square'),
  c('framing', 'ceilings', 'Check ceiling heights'),
  c('framing', 'blocking-bath', 'Check blocking for accessories and glass', ['bathroom']),
  c('framing', 'blocking-kitchen', 'Check blocking for cabinets and hood', ['kitchen']),
  c('rough', 'boxes', 'Check device box locations against the plans'),
  c('rough', 'photos', 'Photograph every wall before drywall'),
  c('rough', 'water-test', 'Water test shower pan', ['bathroom']),
  c('rough', 'rough-kitchen', 'Check appliance rough in sizes', ['kitchen']),
  c('rough', 'rough-laundry', 'Check washer box and dryer vent', ['laundry']),
  c('rough', 'openings-water', 'Water test windows and doors'),
  c('finish', 'tile-layout', 'Approve tile layout', ['bathroom']),
  c('finish', 'cabinet-level', 'Check cabinets for level', ['kitchen']),
  c('finish', 'paint-walk', 'Walk paint with a light'),
  c('finish', 'door-gaps', 'Check door gaps and latches'),
  c('finish', 'protect', 'Check floor protection'),
  c('final', 'dishwasher', 'Test dishwasher', ['kitchen']),
  c('final', 'range', 'Test range and hood', ['kitchen']),
  c('final', 'refrigerator', 'Test refrigerator and ice maker', ['kitchen']),
  c('final', 'disposal', 'Test disposal', ['kitchen']),
  c('final', 'washer', 'Test washer', ['laundry']),
  c('final', 'dryer', 'Test dryer', ['laundry']),
  c('final', 'fixtures', 'Run every fixture and check for leaks', ['bathroom']),
  c('final', 'garage-door', 'Test garage door', ['garage']),
  c('final', 'air', 'Test heating and cooling'),
  c('final', 'outlets', 'Test every outlet and switch'),
  c('final', 'alarms', 'Test smoke alarms'),
];

export interface PlannedCheck {
  check: OurCheck;
  location: Location;
}

/** Where a check goes on this job: each location of its kind, or the whole house. */
export function checkLocations(check: OurCheck, locations: Location[]): Location[] {
  const live = locations.filter((l) => l.active);
  if (check.rooms) return live.filter((l) => l.kind === 'room' && check.rooms!.includes(roomKind(l.label)!));
  const whole = live.find((l) => l.label.trim().toLowerCase() === 'whole house') ?? live.find((l) => l.label.trim().toLowerCase() === 'site');
  return whole ? [whole] : [];
}

/** Where a check still has to go on the list: not where it is on it already, open or done. */
export function checksToAdd(checks: OurCheck[], locations: Location[], items: Item[]): PlannedCheck[] {
  const have = new Set(items.filter((i) => i.status !== 'removed').map((i) => `${i.locationId}|${nameKey(i.title)}`));
  return checks.flatMap((check) => checkLocations(check, locations).flatMap((location) => (have.has(`${location.id}|${nameKey(check.title)}`) ? [] : [{ check, location }])));
}
