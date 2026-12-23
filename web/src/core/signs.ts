/** "No sign of your train": it should be on the way, others report, this one does not (feature 2). Never says cancelled. */
import type { Leg, LiveMap, LiveTrain, StationCode, Timetable } from './types.ts';
import { findRun, runsOf, stopAt } from './runs.ts';
import type { Run } from './runs.ts';
import { isFresh, LIVE_MAX_AGE_MS } from './delays.ts';
import { mayNotRun } from './rules.ts';
import { sameStation } from './stations.ts';
import { epochOf, wrapNow } from './time.ts';

type LegRef = Pick<Leg, 'tripId' | 'line' | 'from' | 'dep' | 'arr'>;
export interface Neighbour { tripId: string; line: string; runStart: number }

/** a train must have been on its way this long before a missing report means something */
const STARTED = 6;
/** other trains are only asked from so long before his train reaches his station */
const ASK_FROM = 15;
/** ... and not for ever: after this he is on the train or has picked another one */
const ASK_UNTIL = 15;
const MAX_NEAR = 4;
const MIN_REPORTS = 2;
/** trains further away than this say nothing about this moment on this line */
const NEAR_WINDOW = 60;

/** a train that was seen this recently is on its way, its report is only slow (tunnels, no phone in it) */
const SEEN_MIN = 25;

const start = (r: Run) => r.stops[0]!.dep;
const end = (r: Run) => r.stops[r.stops.length - 1]!.arr;
const nextStop = (r: Run, from: StationCode) => r.stops[r.stops.findIndex((s) => s.code === from) + 1]?.code;

/** Trains of the same line that go the same way through his station and are on their way now, nearest first. */
function around(own: Run, leg: LegRef, tt: Timetable, date: string, t: number): { run: Run; diff: number }[] {
  const to = nextStop(own, leg.from), dep = stopAt(own, leg.from)!.dep;
  if (!to) return [];
  const seen = new Set([own.trip.id]);
  return runsOf(tt, date).flatMap((run) => {
    const s = stopAt(run, leg.from), next = nextStop(run, leg.from);
    if (run.trip.line !== own.trip.line || !s || !next || !sameStation(next, to)) return [];
    if (run.startsAt === null || mayNotRun(run.trip) || t - start(run) < STARTED || t > end(run)) return [];
    const diff = s.dep - dep;
    return Math.abs(diff) <= NEAR_WINDOW ? [{ run, diff }] : [];
  }).sort((a, b) => Math.abs(a.diff) - Math.abs(b.diff) || a.diff - b.diff)
    .filter(({ run }) => !seen.has(run.trip.id) && seen.add(run.trip.id));
}

/**
 * Which other trains to ask when his own has no report: at most 4, two before and two behind it when there are that many.
 * Empty until 15 min before his train reaches his station. For a plan made ahead pass now = leg.dep - 10.
 */
export function neighbours(leg: LegRef, tt: Timetable, date: string, now: number): Neighbour[] {
  if (!leg || !Number.isFinite(now)) return [];
  const t = wrapNow(now, leg.dep);
  if (t < leg.dep - ASK_FROM || t > leg.dep + ASK_UNTIL) return [];
  const own = findRun(tt, date, leg.tripId, leg.from, leg.dep);
  if (!own || !stopAt(own, leg.from)) return [];
  const all = around(own, leg, tt, date, t);
  const ahead = all.filter((x) => x.diff <= 0), behind = all.filter((x) => x.diff > 0), half = MAX_NEAR / 2;
  const a = ahead.slice(0, Math.max(half, MAX_NEAR - behind.length)), b = behind.slice(0, MAX_NEAR - a.length);
  return [...a, ...b].sort((x, y) => x.diff - y.diff).map(({ run }) => ({ tripId: run.trip.id, line: run.trip.line, runStart: start(run) }));
}

/** The site was asked just now and knows nothing about this train. Our own trouble (offline, refused, error) is no sign of anything. */
function silent(l: LiveTrain | undefined, date: string, now: number): boolean {
  const fresh: boolean = isFresh(l, date, now);
  if (!l || fresh) return false;
  const last = l.updatedAt == null ? Infinity : epochOf(date, now) - l.updatedAt;
  if (last >= 0 && last <= SEEN_MIN * 60000) return false;
  const age = epochOf(date, now) - l.fetchedAt;
  if (!(age <= LIVE_MAX_AGE_MS && age >= -LIVE_MAX_AGE_MS - 60000)) return false;
  return l.ok || l.reason === 'no-report' || l.reason === 'not-available' || l.reason === 'stale';
}

/** True when his train should be on its way for 6 min, has no report, and at least 2 trains around it have one. */
export function noSign(leg: LegRef, live: LiveMap | undefined | null, tt: Timetable, date: string, now: number): boolean {
  if (!leg || !live || !Number.isFinite(now)) return false;
  const t = wrapNow(now, leg.dep);
  if (!silent(live[leg.tripId], date, t)) return false;
  const own = findRun(tt, date, leg.tripId, leg.from, leg.dep);
  // startsAt null: we do not know the whole run, so we can not tell when it began
  if (!own || own.startsAt === null || !stopAt(own, leg.from) || t - start(own) < STARTED || t > end(own)) return false;
  return around(own, leg, tt, date, t).filter(({ run }) => isFresh(live[run.trip.id], date, t)).length >= MIN_REPORTS;
}
