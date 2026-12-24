/** Only for tests: the hand-collected timetable, a made-up file as the site sends it, and small helpers. */
import type { LiveMap, LiveTrain, Option, Stop, Timetable, Trip } from './types.ts';
import { defaultSettings, evaluate, filterTimetable, fmt, stepsFor, phase } from './index.ts';
import type { Ctx, Session } from './index.ts';
import { epochOf } from './time.ts';
import hand from './fixtures/hand-seed.json' with { type: 'json' };
import real from './fixtures/real-24dec.json' with { type: 'json' };

/** Frozen copy, so a newly downloaded seed.json does not change what these tests check. */
export const HAND = hand as unknown as Timetable;
/** The real trains of Thursday 24 Dec 2026 around office hours, frozen too. */
export const REAL = real as unknown as Timetable;
export const THU = '2026-12-24', FRI = '2026-12-25', SAT = '2026-12-26', SUN = '2026-12-27', MON = '2026-12-28';
export const settings = defaultSettings;

export const at = (hm: string): number => { const [h, m] = hm.split(':').map(Number); return h! * 60 + m!; };
/** "98029 KLMG 7:23-7:28 PNVL + 99018 PNVL 7:43-8:31 DIGH = 8:41" */
export const show = (o: Option | null | undefined): string => (o
  ? `${o.legs.map((l) => `${l.tripId} ${l.from} ${fmt(l.dep)}-${fmt(l.arr)} ${l.to}`).join(' + ')} = ${fmt(o.reachPlace)}` : 'none');
export const PLAN = '98029 KLMG 7:23-7:28 PNVL + 99018 PNVL 7:43-8:31 DIGH = 8:41';
export const PLAN_732 = '98031 KLMG 7:32-7:37 PNVL + 99018 PNVL 7:43-8:31 DIGH = 8:41';

export const report = (tripId: string, delayMin: number | undefined, now: number, extra: Partial<LiveTrain> = {}, age = 1, date = THU): LiveTrain =>
  ({ tripId, ok: true, delayMin, updatedAt: epochOf(date, now - age), fetchedAt: epochOf(date, now), ...extra });
export const liveMap = (...l: LiveTrain[]): LiveMap => Object.fromEntries(l.map((x) => [x.tripId, x]));
export const ctx = (now: number, more: Partial<Ctx> = {}): Ctx => ({ tt: HAND, date: THU, now, settings, ...more });
export const evalOf = (s: Session, c: Ctx) => evaluate(s.option!, c.live, c.tt, s.date, c.now, c.settings);
export const phaseOf = (s: Session, c: Ctx) => phase(s, evalOf(s, c), c.now, c.settings);
export const stepsOf = (s: Session, c: Ctx) => stepsFor(s, evalOf(s, c), c.now, c.settings);
export const lines = (s: Session, c: Ctx) => stepsOf(s, c).map((x) => [x.state, fmt(x.time), x.title, x.sub, x.right].filter(Boolean).join(' | '));

/* ---------- a file like the one of the site ---------- */
const UP = ['PNVL', 'KLMG', 'MANR', 'KHAG', 'BEPR', 'SWDV', 'NEU'];
const before = (codes: string[], t: number, step: number): Stop[] => codes.map((c, i) => [c, t - (codes.length - i) * step, null, null, null]);
const later = (codes: string[], t: number, step: number): Stop[] => codes.map((c, i) => [c, t + (i + 1) * step, null, null, 'LEFT']);

/** the hand-collected trips with their whole run, as in the real file */
function whole(t: Trip): Record<string, unknown> {
  const s = t.stops, first = s[0]![0], last = s[s.length - 1]![0], t0 = s[0]![1], t1 = s[s.length - 1]![1];
  let stops: Stop[] = s;
  if (t.line === 'harbour' && t.direction === 'up') stops = [...s, ...later(['SNCR', 'VSH', 'MNKD', 'CLA', 'CSMT'], t1, 6)];
  else if (t.partial && first === 'KLMG') stops = [...before(t.line === 'trans' ? ['TNA', 'DIGH', ...UP.slice(2).reverse()] : ['CSMT', 'CLA', 'VSH', ...UP.slice(2).reverse()], t0, 3), ...s];
  else if (t.partial && first === 'NEU') stops = [...before(['CSMT', 'CLA', 'VSH'], t0, 9), ...s, ['PNVL', t1 + 5]];
  else if (t.partial && last === 'TNA') stops = [...before(['VSH', 'SNCR', 'TAPG', 'RABE'], t0, 4), ...s];
  return { ...t, partial: undefined, stops, number: `T-${t.id}`, serviceCode: 'X9' };
}
const moved = (t: Trip, by: number): Trip => ({ ...t, id: `7${t.id}`, stops: t.stops.map((s) => [s[0], s[1] + by, ...s.slice(2)] as Stop) });

export function rawFile(): unknown[] {
  const t = HAND.trips;
  // More trains in the middle of the day, where the hand-collected list has none.
  const noon = [
    ...t.filter((x) => x.line === 'trans' && x.direction === 'down' && !x.partial && x.stops.length === 15).map((x) => moved(x, -360)),
    ...t.filter((x) => x.direction === 'up' && x.stops[0]![0] === 'PNVL').map((x) => moved(x, 240)),
  ];
  return [
    ...[...t, ...noon].map(whole),
    { id: '90001', line: 'western', type: 'Fast', direction: 'up', stops: [['VR', 300], ['ADH', 340], ['CCG', 375]], days: [1, 2] },
    { id: 'M1', line: 'metro1', type: 'Slow', direction: 'up', stops: [['TNA', 300], ['DIGH', 340]], days: [1, 2] },
    { id: '98999', line: 'harbour', type: 'Slow', direction: 'up', stops: [['VSH', 300], ['CSMT', 350]], days: [1, 2] },
  ];
}
/** the same day with full runs */
export const FULL: Timetable = filterTimetable(rawFile(), '2026-12-24T01:00:00.000Z', '"abc"');

/** a timetable with some trips changed (null = taken out) */
export const edit = (tt: Timetable, change: (t: Trip) => Trip | null): Timetable => ({ ...tt, trips: tt.trips.map(change).filter((t): t is Trip => !!t) });
export const shift = (t: Trip, by: number): Trip => ({ ...t, stops: t.stops.map((s) => [s[0], s[1] + by, ...s.slice(2)] as Stop) });
