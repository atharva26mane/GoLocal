/**
 * "Go quicker": he sits (or stands) in a train and wants to be there earlier. Which stations are still to come, which trains go
 * his way from there, and what each of them brings. Late trains count with their delay: the one that should be gone already is
 * the best one of all.
 */
import type { Kept, Leg, Option, Session, StationCode } from './types.ts';
import type { Ctx, DelaySource } from './params.ts';
import { delaysNow, hasLeft } from './delays.ts';
import { evaluate } from './evaluate.ts';
import { finder } from './options.ts';
import { findRun, serving, stopAt } from './runs.ts';
import type { Run } from './runs.ts';
import { clock, forget, see } from './session.ts';
import { legNow } from './steps.ts';

/** from one platform to the other */
export const CROSS = 2;
/** later by this much is still fine for him */
export const LATER_OK = 5;
/** so many minutes on the platform are calm. Before that the next station may be the better one */
const CALM = 4;
const MAX_BEST = 6, MAX_AT = 5;
/** a train that is later than this is not looked for */
const LATE_WINDOW = 25;

export interface Switch {
  /** the new plan: his train to `at`, then this one */
  option: Option;
  at: StationCode;
  /** his train gets there, with its delay */
  arr: number; pfArr: number | null;
  /** the train he takes from there, by the timetable */
  leg: Leg;
  /** it leaves, with its delay */
  dep: number; delay: number; source: DelaySource; old?: true;
  wait: number;
  /** at Khandeshwar or Digha Gaon */
  reach: number;
  /** minutes earlier (below 0) or later than now */
  diff: number;
}
export interface QuickStop { code: StationCode; arr: number; pf: number | null; trains: Switch[] }
export interface Quicker {
  /** the train he sits in */
  leg: Leg;
  /** when he is there without changing anything */
  reach: number;
  /** the way he can go back to, when he has already picked another train on this ride */
  stay: Option | null;
  /** the train he has picked on this ride */
  picked: string | null;
  /** earlier ones first, then up to 5 minutes later */
  best: Switch[];
  /** every station that is still to come before his own, with the next trains from there */
  stops: QuickStop[];
}

const goal = (s: Session): StationCode => (s.dir === 'home' ? 'KLMG' : 'DIGH');
interface Ride { c: Ctx; i: number; leg: Leg; run: Run; ahead: Run['stops']; late: number }
/** The train he sits in now and its stations still to come. Null when he is in none. */
function rideOf(s: Session, ctx: Ctx): Ride | null {
  if (!s.option || s.done || s.stuck || s.needChoice || s.before?.main) return null;
  const c = clock(s, ctx), { e, p } = see(s, c), i = legNow(s, p), leg = s.option.legs[i], run = leg && findRun(c.tt, c.date, leg.tripId, leg.from, leg.dep);
  if (!leg || !run || p === 'before' || p === 'board1') return null;
  const late = e.legs[i]!.delay, from = run.stops.findIndex((x) => x.code === leg.from), end = run.stops.findIndex((x) => x.code === goal(s));
  const ahead = run.stops.filter((x, k) => k > from && (end < from || k < end) && x.arr + late >= c.now && !hasLeft(c.live?.[leg.tripId], run, x.code, c.date, c.now));
  return { c, i, leg, run, ahead, late };
}

export function quicker(s: Session, ctx: Ctx): Quicker | null {
  const r = rideOf(s, ctx);
  if (!r) return null;
  const { c, i, leg, run, ahead, late } = r, to = goal(s), o = s.option!;
  const stay = s.stay && i === 0 && s.stay.option.legs.some((l) => l.tripId === leg.tripId) ? s.stay.option : null;
  const reach = evaluate(stay ?? o, c.live, c.tt, c.date, c.now, c.settings, c.days).reachStation;
  const f = finder({ ...c, exclude: s.missed }, c.now), d = delaysNow(c.live, c.tt, c.date, c.now);
  // Without a change he sits in it already.
  const own = new Set((stay ?? o).legs.map((l) => `${l.tripId}@${l.from}`));
  const stops = ahead.map((x): QuickStop => {
    const arr = x.arr + late;
    const trains = f.direct(x.code, to, arr + CROSS).filter((y) => y !== run && !own.has(`${y.trip.id}@${x.code}`)).slice(0, MAX_AT).map((y): Switch => {
      const at = stopAt(y, x.code)!, { delay, source, old } = d.ofRun(y, x.code), option = f.change(s.dir, { run, from: leg.from }, { run: y, from: x.code }, to, CROSS), there = stopAt(y, to)!.arr + delay;
      return { option, at: x.code, arr, pfArr: x.pf, leg: option.legs[1]!, dep: at.dep + delay, delay, source, ...(old ? { old } : {}), wait: at.dep + delay - arr, reach: there, diff: there - reach };
    });
    return { code: x.code, arr, pf: x.pf, trains };
  });
  // The same train can be caught at many stations. The first calm one is best, else the one with the most time.
  // The one he takes anyway is no news: that he can wait for it somewhere else, too, is in `stops`.
  const byTrain = new Map<string, Switch>(), planned = new Set((stay ?? o).legs.map((l) => l.tripId));
  for (const x of stops) for (const y of x.trains) {
    const was = byTrain.get(y.leg.tripId);
    if (y.diff <= LATER_OK && !planned.has(y.leg.tripId) && (!was || (was.wait < CALM && y.wait > was.wait))) byTrain.set(y.leg.tripId, y);
  }
  const picked = stay ? o.legs[1]?.tripId ?? null : null;
  return { leg, reach, stay, picked, stops, best: [...byTrain.values()].sort((a, b) => a.reach - b.reach || b.wait - a.wait).slice(0, MAX_BEST) };
}

/** Trains whose reports decide this list, also the ones that should have left before he gets there. */
export function quickerTargets(s: Session, ctx: Ctx): { tripId: string; line: string }[] {
  const r = rideOf(s, ctx), out = new Map<string, { t: { tripId: string; line: string }; off: number }>();
  if (!r) return [];
  const { c, run, ahead, late } = r, to = goal(s), reach = evaluate(s.option!, c.live, c.tt, c.date, c.now, c.settings, c.days).reachStation;
  for (const x of ahead) for (const y of serving(c.tt, c.date, x.code, to)) {
    const dep = stopAt(y, x.code)!.dep, arr = x.arr + late, off = Math.abs(dep - arr - CALM);
    if (y === run || y.hidden || s.missed.includes(y.trip.id) || dep < arr - LATE_WINDOW || stopAt(y, to)!.arr > reach + LATER_OK || hasLeft(c.live?.[y.trip.id], y, x.code, c.date, c.now)) continue;
    if (off < (out.get(y.trip.id)?.off ?? Infinity)) out.set(y.trip.id, { t: { tripId: y.trip.id, line: y.trip.line }, off });
  }
  return [...out.values()].sort((a, b) => a.off - b.off).slice(0, 6).map((x) => x.t);
}

const KEPT: Kept[] = ['option', 'seat', 'seatAt', 'seatT', 'seatTap', 'seatOk', 'sameTrain', 'became', 'pf', 'pfAsked', 'pfNow', 'crowd', 'before', 'here', 'chosenAt', 'keep'];
/** He takes it: his train to that station, then the other one. What he told about this train is put aside, in case he stays. */
export function takeSwitch(s: Session, x: Switch, now: number): Session {
  const o = s.option!, i = o.legs.findIndex((l) => l.tripId === x.option.legs[0]!.tripId);
  if (i < 0) return s;
  const first = !(s.stay && i === 0), stay = first ? { ...Object.fromEntries(KEPT.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])), option: o } as Session['stay'] : s.stay;
  const { lost: _lost, keep: _keep, pfNow: _pf, ...rest } = s, { expected: _expected, ...option } = x.option, on = `on:${x.option.legs[0]!.tripId}`;
  // What he once said about the other train was about another plan.
  const next: Session = { ...rest, option, stay, here: true, needChoice: null, way: true, chosenAt: now, said: [...new Set([...(s.said ?? []).filter((w) => !w.endsWith(`:${x.leg.tripId}`)), on])] };
  if (first && i > 0) next.before = { ...(s.before ?? { kind: o.kind }), legs: [...(s.before?.legs ?? []), ...o.legs.slice(0, i)] };
  forget(next);
  return next;
}
/** He stays in his train after all. */
export function stayOn(s: Session): Session {
  if (!s.stay) return s;
  const next = { ...s, seat: null, sameTrain: null, needChoice: null } as Session;
  for (const k of KEPT) if (k !== 'option' && k !== 'seat' && k !== 'sameTrain') delete next[k];
  Object.assign(next, s.stay);
  delete next.stay;
  return next;
}
/** The plan with the change does not hold any more while he still sits in the first train. */
export function fallBack(s: Session, broken: boolean): Session | null {
  const [a, z] = s.option?.legs ?? [];
  if (!s.stay || !a || !z || !broken || s.said?.includes(`off:${a.tripId}`) || s.said?.includes(`on:${z.tripId}`)) return null;
  return { ...stayOn(s), lost: { tripId: z.tripId, dep: z.dep } };
}
