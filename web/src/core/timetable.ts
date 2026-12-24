/** Reading the timetable file of the site, and comparing two timetables. */
import type { StationCode, Stop, Timetable, Trip } from './types.ts';
import type { RunningTrain, TripChange } from './params.ts';
import { originOf, runsOf } from './runs.ts';

const LINES = ['trans', 'harbour'];
const KEY = ['KLMG', 'PNVL', 'NEU', 'DIGH', 'TNA'];
const MAX_TIME = 1800;
/** a real timetable has at least this many trains between these stations */
const NEED: [StationCode, StationCode, number][] = [
  ['KLMG', 'DIGH', 20], ['DIGH', 'KLMG', 20], ['KLMG', 'PNVL', 60], ['KLMG', 'NEU', 60], ['DIGH', 'TNA', 40],
];
/** more broken records than this share means the format has changed */
const MAX_BROKEN = 0.25;

const isTime = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= MAX_TIME;

function readStops(raw: unknown): Stop[] | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const out: Stop[] = [];
  let before = -1;
  for (const s of raw) {
    if (!Array.isArray(s) || typeof s[0] !== 'string' || !s[0] || !isTime(s[1]) || s[1] <= before) return null;
    // An arrival that does not fit between the stations around it is dropped, the departure is what counts.
    const arr = isTime(s[2]) && s[2] <= s[1] && s[2] > before ? s[2] : null;
    const pf = typeof s[3] === 'number' && Number.isFinite(s[3]) ? s[3] : typeof s[3] === 'string' && /^\d+$/.test(s[3]) ? Number(s[3]) : null;
    const side = s[4] === 'LEFT' || s[4] === 'RIGHT' ? s[4] : null;
    out.push(side ? [s[0], s[1], arr, pf, side] : pf != null ? [s[0], s[1], arr, pf] : arr != null ? [s[0], s[1], arr] : [s[0], s[1]]);
    before = s[1];
  }
  return out;
}

function readTrip(r: Record<string, unknown>): Trip | null {
  const id = typeof r.id === 'number' ? String(r.id) : r.id;
  const days = Array.isArray(r.days) ? r.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : [];
  const stops = readStops(r.stops);
  if (typeof id !== 'string' || !id || (r.direction !== 'up' && r.direction !== 'down') || !days.length || !stops) return null;
  const t: Trip = { id, line: r.line as string, type: typeof r.type === 'string' && r.type ? r.type : 'Slow', direction: r.direction, stops, days: [...new Set<number>(days)].sort() };
  if (typeof r.note === 'string' && r.note.trim()) t.note = r.note.trim();
  return t;
}

const goes = (t: Trip, a: StationCode, b: StationCode) => { const i = t.stops.findIndex((s) => s[0] === a); return i >= 0 && t.stops.some((s, k) => k > i && s[0] === b); };

/** The whole file of the site -> only what he needs. Throws when the data does not look like a full timetable. */
export function filterTimetable(raw: unknown, fetchedAt: string, etag?: string): Timetable {
  if (!Array.isArray(raw)) throw new Error('Timetable is not a list');
  const trips: Trip[] = [];
  let seen = 0, broken = 0;
  for (const r of raw) {
    if (typeof r !== 'object' || r === null || !LINES.includes((r as { line?: string }).line ?? '')) continue;
    seen++;
    const t = readTrip(r as Record<string, unknown>);
    if (!t) { broken++; continue; }
    if (t.stops.filter((s) => KEY.includes(s[0])).length < 2) continue;
    // The same number twice is fine only for different days.
    if (trips.some((x) => x.id === t.id && x.days.some((d) => t.days.includes(d)))) continue;
    trips.push(t);
  }
  if (broken > seen * MAX_BROKEN) throw new Error(`Timetable has too many broken trains (${broken} of ${seen})`);
  for (const [a, b, min] of NEED) {
    const n = trips.filter((t) => goes(t, a, b)).length;
    if (n < min) throw new Error(`Timetable is too small: ${n} trains ${a} to ${b}, expected at least ${min}`);
  }
  trips.sort((a, b) => a.stops[0]![1] - b.stops[0]![1] || (a.id < b.id ? -1 : 1));
  const tt: Timetable = { v: 1, source: 'web', fetchedAt, trips };
  if (etag) tt.etag = etag;
  return tt;
}

/** Trains he found out to be AC trains count as such from now on: hidden everywhere, but they still are on the track. */
export function withAC(tt: Timetable, ids: readonly string[]): Timetable {
  if (!ids.length) return tt;
  const ac = new Set(ids);
  return { ...tt, trips: tt.trips.map((t) => { if (!ac.has(t.id)) return t; const { note: _note, ...rest } = t; return { ...rest, type: 'AC' }; }) };
}

/** where he gets into this train, when the caller does not say */
function boards(t: Trip): StationCode {
  const o = originOf(t), has = (c: string) => t.stops.some((s) => s[0] === c);
  if (o && ['PNVL', 'NEU', 'TNA'].includes(o)) return o;
  const order = t.direction === 'up' ? ['KLMG', 'DIGH'] : ['KLMG', 'DIGH', 'TNA'];
  return order.find((c) => has(c) && t.stops[t.stops.length - 1]![0] !== c) ?? t.stops[0]![0];
}

/** Which of these trains leave at another time now, or are gone (newDep null). Pass {tripId, from} to say where he boards. */
export function diffTimetable(old: Timetable, next: Timetable, tripIds: readonly (string | { tripId: string; from: StationCode })[]): TripChange[] {
  const out: TripChange[] = [];
  for (const x of tripIds) {
    const tripId = typeof x === 'string' ? x : x.tripId;
    const before = old.trips.find((t) => t.id === tripId);
    if (!before) continue;
    const from = typeof x === 'string' ? boards(before) : x.from;
    const depOf = (t: Trip | undefined) => t?.stops.find((s) => s[0] === from)?.[1];
    const oldDep = depOf(before), newDep = depOf(next.trips.find((t) => t.id === tripId)) ?? null;
    if (oldDep != null && newDep !== oldDep) out.push({ tripId, from, oldDep, newDep });
  }
  return out;
}

/** Trains that are on the way at this minute, for the live check page. */
export function trainsRunningNow(tt: Timetable, date: string, now: number): RunningTrain[] {
  return runsOf(tt, date).filter((r) => r.stops[0]!.dep <= now && now <= r.stops[r.stops.length - 1]!.arr)
    .map((r) => ({ tripId: r.trip.id, line: r.trip.line, from: r.stops[0]!.code, to: r.stops[r.stops.length - 1]!.code, dep: r.stops[0]!.dep }));
}
