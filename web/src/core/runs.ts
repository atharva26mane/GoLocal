/** Timetable of one day, ready to search. */
import type { Leg, StationCode, Timetable, Trip } from './types.ts';
import { isHidden, ladiesTip, mayNotRun, runsOn } from './rules.ts';
import { addDays, DAY } from './time.ts';

export interface RunStop { code: StationCode; dep: number; arr: number; pf: number | null }
export interface Run {
  trip: Trip; stops: RunStop[]; hidden: boolean;
  /** where the run begins / ends, null when we do not know */
  startsAt: StationCode | null; endsAt: StationCode | null;
}

/** Hand-collected harbour trips stop at Nerul in our list although the train goes on. */
const cut = (t: Trip) => t.line === 'harbour' && t.stops.length <= 3;

export function originOf(t: Trip): StationCode | null {
  const c = t.stops[0]?.[0] ?? null;
  return t.partial || (cut(t) && c !== 'PNVL') ? null : c;
}
export function terminusOf(t: Trip): StationCode | null {
  const c = t.stops[t.stops.length - 1]?.[0] ?? null;
  return t.partial || (cut(t) && c !== 'PNVL') ? null : c;
}

function toRun(trip: Trip, date: string, off: number): Run {
  return {
    trip, hidden: isHidden(trip, date), startsAt: originOf(trip), endsAt: terminusOf(trip),
    stops: trip.stops.map((s) => ({ code: s[0], dep: s[1] + off, arr: (s[2] ?? s[1]) + off, pf: s[3] ?? null })),
  };
}

const cache = new WeakMap<Timetable, Map<string, Run[]>>();

/** All runs of the day (hidden ones too, they still block the track), with the neighbours across midnight. */
export function runsOf(tt: Timetable, date: string): Run[] {
  let byDate = cache.get(tt);
  if (!byDate) cache.set(tt, byDate = new Map());
  let runs = byDate.get(date);
  if (runs) return runs;
  runs = [];
  const prev = addDays(date, -1), next = addDays(date, 1);
  for (const t of tt.trips) {
    if (t.stops.length < 2) continue;
    if (runsOn(t, date)) runs.push(toRun(t, date, 0));
    if (t.stops[t.stops.length - 1]![1] >= DAY && runsOn(t, prev)) runs.push(toRun(t, prev, -DAY));
    if (t.stops[0]![1] < 180 && runsOn(t, next)) runs.push(toRun(t, next, DAY));
  }
  runs.sort((a, b) => a.stops[0]!.dep - b.stops[0]!.dep);
  if (byDate.size > 16) byDate.clear();
  byDate.set(date, runs);
  return runs;
}

export const stopAt = (r: Run, code: StationCode): RunStop | undefined => r.stops.find((s) => s.code === code);

/** The run takes people from a to b. */
export function serves(r: Run, a: StationCode, b: StationCode): boolean {
  const i = r.stops.findIndex((s) => s.code === a);
  if (i < 0) return false;
  const j = r.stops.findIndex((s, k) => k > i && s.code === b);
  return j > i && r.stops[j]!.arr > r.stops[i]!.dep;
}

const pairs = new WeakMap<Run[], Map<string, Run[]>>();

/** All runs a -> b of the day by timetable departure. Kept per day, the planner asks for the same few pairs again and again. */
export function serving(tt: Timetable, date: string, a: StationCode, b: StationCode): Run[] {
  const runs = runsOf(tt, date), key = `${a}>${b}`;
  let m = pairs.get(runs);
  if (!m) pairs.set(runs, m = new Map());
  let list = m.get(key);
  if (!list) m.set(key, list = runs.filter((r) => serves(r, a, b)).sort((x, y) => stopAt(x, a)!.dep - stopAt(y, a)!.dep));
  return list;
}

export function findRun(tt: Timetable, date: string, tripId: string, from: StationCode, dep: number): Run | undefined {
  let best: Run | undefined, diff = Infinity;
  for (const r of runsOf(tt, date)) {
    if (r.trip.id !== tripId) continue;
    const s = stopAt(r, from), d = s ? Math.abs(s.dep - dep) : 1e6;
    if (d < diff) { diff = d; best = r; }
  }
  return best;
}

export function legOf(r: Run, from: StationCode, to: StationCode): Leg {
  const a = stopAt(r, from)!, b = stopAt(r, to)!;
  const leg: Leg = {
    tripId: r.trip.id, line: r.trip.line, from, to, dep: a.dep, arr: b.arr, pfDep: a.pf, pfArr: b.pf,
    startsHere: r.startsAt === from, origin: r.startsAt, terminus: r.endsAt,
  };
  const tip = ladiesTip(r.trip);
  if (tip) leg.tip = tip;
  if (mayNotRun(r.trip)) leg.mayNotRun = true;
  return leg;
}
