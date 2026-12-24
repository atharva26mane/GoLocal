/** What his own trips say about seats and crowd. Counted, never guessed: below MIN_TRIPS there is no answer. */
import type { CrowdLevel, OutAnswer, StationCode, TripRecord } from './types.ts';
import type { TrainQuery } from './params.ts';
import { weekday } from './time.ts';

export const MIN_TRIPS = 3;
/** older trips say little about the train of today */
const LAST = 20;

export interface Forecast {
  /** trips that say something, and whether all of them were on this weekday */
  n: number; sameDay: boolean; ready: boolean;
  seat: { yes: number; n: number };
  /** the station where he usually gets his seat, null when it is the first one or there is none */
  seatAt: StationCode | null;
  /** minutes he stood, on average */
  stood: number | null;
  /** the fullest station */
  peak: { at: StationCode; level: CrowdLevel } | null;
  at: { at: StationCode; level: CrowdLevel; n: number }[];
  out: Record<OutAnswer, number>;
}

const says = (t: TripRecord) => !!(t.seat || t.crowd?.length || t.out);
const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / l.length;
const mainId = (t: TripRecord) => t.trains[t.trains.length - 1]?.tripId ?? '';
const level = (l: number[]) => Math.round(mean(l)) as CrowdLevel;
function top<T>(l: T[]): T | null { let best: T | null = null, n = 0; for (const x of l) { const k = l.filter((y) => y === x).length; if (k > n) { best = x; n = k; } } return best; }

/** The same train on the same weekday when there are enough of them, else on all days. */
export function forecast(trips: TripRecord[], q: TrainQuery, date: string): Forecast {
  const all = trips.filter((t) => says(t) && t.date < date && t.dir === q.dir && t.mainFrom === q.mainFrom && ((!!q.tripId && mainId(t) === q.tripId) || (q.mainDep != null && t.mainDep === q.mainDep)))
    .sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, LAST);
  const day = all.filter((t) => weekday(t.date) === weekday(date)), list = day.length >= MIN_TRIPS ? day : all;
  const seats = list.filter((t) => t.seat), stood = list.filter((t) => t.stood != null).map((t) => t.stood!);
  const by = new Map<StationCode, number[]>();
  for (const t of list) for (const c of t.crowd ?? []) by.set(c.at, [...(by.get(c.at) ?? []), c.level]);
  const at = [...by].map(([code, l]) => ({ at: code, level: level(l), n: l.length }));
  const peak = at.reduce<(typeof at)[number] | null>((a, b) => (!a || b.level > a.level || (b.level === a.level && b.n > a.n) ? b : a), null);
  const later = list.filter((t) => t.seat === 'seat' && t.seatAt && t.seatAt !== t.mainFrom).map((t) => t.seatAt!);
  const out = { easy: 0, push: 0, stuck: 0 };
  for (const t of list) if (t.out) out[t.out]++;
  return {
    n: list.length, sameDay: list === day, ready: list.length >= MIN_TRIPS, seat: { yes: seats.filter((t) => t.seat === 'seat').length, n: seats.length },
    seatAt: later.length * 2 > seats.filter((t) => t.seat === 'seat').length ? top(later) : null, stood: stood.length ? Math.round(mean(stood)) : null, peak: peak && { at: peak.at, level: peak.level }, at, out,
  };
}

/** Train by weekday: how full it was at its fullest, on average. Monday first. */
export function crowdGrid(trips: TripRecord[]): { mainDep: number; mainFrom: StationCode; days: (CrowdLevel | null)[] }[] {
  const rows = new Map<string, TripRecord[]>();
  for (const t of trips) if (t.crowd?.length) { const k = `${t.mainFrom}${t.mainDep}`; rows.set(k, [...(rows.get(k) ?? []), t]); }
  return [...rows.values()].sort((a, b) => b.length - a.length).slice(0, 6).sort((a, b) => a[0]!.mainDep - b[0]!.mainDep).map((l) => ({
    mainDep: l[0]!.mainDep, mainFrom: l[0]!.mainFrom,
    days: [1, 2, 3, 4, 5].map((d) => { const x = l.filter((t) => weekday(t.date) === d).map((t) => Math.max(...t.crowd!.map((c) => c.level))); return x.length ? level(x) : null; }),
  }));
}

/** Facts for "What it learned", only those that enough trips stand behind. */
export function lessons(f: Forecast): { kind: 'seat' | 'peak' | 'push'; at?: StationCode; n: number; of: number }[] {
  if (!f.ready) return [];
  const outs = f.out.easy + f.out.push + f.out.stuck, hard = f.out.push + f.out.stuck, out: ReturnType<typeof lessons> = [];
  if (f.seatAt) out.push({ kind: 'seat', at: f.seatAt, n: f.seat.yes, of: f.seat.n });
  if (f.peak && f.peak.level >= 3) out.push({ kind: 'peak', at: f.peak.at, n: f.n, of: f.n });
  if (outs >= MIN_TRIPS && hard * 2 >= outs) out.push({ kind: 'push', n: hard, of: outs });
  return out;
}
