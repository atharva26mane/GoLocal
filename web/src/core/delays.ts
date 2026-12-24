/** How late a train is, from live reports and from late trains in front of it (rules 13 and 15). */
import type { Leg, LiveMap, LiveTrain, StationCode, Timetable } from './types.ts';
import type { Delay } from './params.ts';
import { epochOf } from './time.ts';
import { sameStation } from './stations.ts';
import { findRun, runsOf, stopAt } from './runs.ts';
import type { Run } from './runs.ts';

export const LIVE_MAX_AGE_MS = 5 * 60000;
/** A late train does not get faster because the phone has no internet: its last known delay counts for the whole trip. */
export const LIVE_KEEP_MS = 3 * 3600000;
/** a train behind a late one leaves at least this much later */
const BEHIND_GAP = 3;
const BEHIND_WINDOW = 30;

/** Report is usable now: not older than 5 min (and not from a wrong clock in the future). */
export function isFresh(l: LiveTrain | undefined, date: string, now: number): l is LiveTrain {
  if (!l?.ok || l.updatedAt == null) return false;
  const age = epochOf(date, now) - l.updatedAt;
  return age <= LIVE_MAX_AGE_MS && age >= -LIVE_MAX_AGE_MS - 60000;
}

/** Of this trip, new or old. */
export function isKnown(l: LiveTrain | undefined, date: string, now: number): l is LiveTrain {
  if (!l?.ok || l.updatedAt == null) return false;
  const age = epochOf(date, now) - l.updatedAt;
  return age <= LIVE_KEEP_MS && age >= -LIVE_MAX_AGE_MS - 60000;
}

/** The train has left this station already: it was seen behind it. Its delay alone does not say that. */
export function hasLeft(l: LiveTrain | undefined, run: Run, from: StationCode, date: string, now: number): boolean {
  if (!isKnown(l, date, now) || !l.lastStop) return false;
  const seen = run.stops.findIndex((s) => sameStation(s.code, l.lastStop!)), here = run.stops.findIndex((s) => s.code === from);
  if (seen < 0 || here < 0 || seen !== here) return seen > here && here >= 0;
  return l.positionKind === 'after-station' && !/^\s*arriving/i.test(l.status ?? '');
}

type LegRef = Pick<Leg, 'tripId' | 'line' | 'from' | 'dep'>;
export type DelayOf = (run: Run, from: StationCode) => Delay;
const NONE: Delay = { delay: 0, source: 'none' };

/** Delay lookup for one moment. Results per station are kept, so searching many trains is cheap. */
export function delaysNow(live: LiveMap | undefined, tt: Timetable, date: string, now: number): { ofRun: DelayOf; ofLeg(leg: LegRef): Delay } {
  const own = (id: string): number | null => {
    const l = live?.[id];
    if (!isKnown(l, date, now) || l.delayMin == null || !Number.isFinite(l.delayMin)) return null;
    const d = Math.max(0, Math.round(l.delayMin));
    // "On time" of half an hour ago is no news any more, "8 min late" is.
    return d > 0 || isFresh(l, date, now) ? d : null;
  };
  const known = (id: string, delay: number): Delay => (isFresh(live?.[id], date, now) ? { delay, source: 'live' } : { delay, source: 'live', old: true });
  const anyLate = !!live && Object.keys(live).some((id) => (own(id) ?? 0) > 0);
  const tables = new Map<string, Map<Run, Delay>>();

  const table = (line: string, direction: string, from: StationCode): Map<Run, Delay> => {
    const key = `${line}|${direction}|${from}`;
    let t = tables.get(key);
    if (t) return t;
    t = new Map();
    const list = runsOf(tt, date).filter((r) => r.trip.line === line && r.trip.direction === direction && stopAt(r, from))
      .map((r) => ({ r, sched: stopAt(r, from)!.dep })).sort((a, b) => a.sched - b.sched);
    const late: { sched: number; eff: number; root: string }[] = [];
    for (const { r, sched } of list) {
      const o = own(r.trip.id);
      let d: Delay = o == null ? NONE : known(r.trip.id, o);
      for (const l of late) {
        if (l.sched >= sched || sched - l.sched > BEHIND_WINDOW) continue;
        const min = l.eff + BEHIND_GAP - sched;
        if (min > d.delay) d = { delay: min, source: 'behind', behind: l.root };
      }
      if (d.delay > 0) late.push({ sched, eff: sched + d.delay, root: d.behind ?? r.trip.id });
      t.set(r, d);
    }
    tables.set(key, t);
    return t;
  };

  const ofRun: DelayOf = (run, from) => {
    if (!live) return NONE;
    if (anyLate) return table(run.trip.line, run.trip.direction, from).get(run) ?? NONE;
    const o = own(run.trip.id);
    return o == null ? NONE : known(run.trip.id, o);
  };
  return {
    ofRun,
    ofLeg(leg) {
      const run = findRun(tt, date, leg.tripId, leg.from, leg.dep);
      if (run) return ofRun(run, leg.from);
      const o = own(leg.tripId);
      return o == null ? NONE : known(leg.tripId, o);
    },
  };
}

export function effectiveDelay(leg: LegRef, live: LiveMap | undefined, tt: Timetable, date: string, now: number): Delay {
  return { ...delaysNow(live, tt, date, now).ofLeg(leg) };
}
