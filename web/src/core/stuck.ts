/** He could not get down: the crowd was too thick. Where the train brings him now, and the way back. Also: his train ends early. */
import type { Session, StationCode, Stuck } from './types.ts';
import type { Ctx } from './params.ts';
import { effectiveDelay } from './delays.ts';
import { stayOn } from './quicker.ts';
import { finder } from './options.ts';
import { findRun } from './runs.ts';
import { clock, out, planFrom, see } from './session.ts';
import { legNow } from './steps.ts';
import { stationName } from './stations.ts';
import { fmt } from './time.ts';

/** minutes to change on the way back */
const CHANGE = 4;
const goal = (s: Session): StationCode => (s.dir === 'office' ? 'DIGH' : 'KLMG');

/** The next stop of that train after `at`, and the fastest way from there. Null when the train goes no further. */
export function wayBack(s: Session, tripId: string, at: StationCode, c: Ctx): Stuck | null {
  const leg = s.option?.legs.find((l) => l.tripId === tripId), run = leg && findRun(c.tt, c.date, tripId, leg.from, leg.dep);
  const i = run?.stops.findIndex((x) => x.code === at) ?? -1, next = run?.stops[i + 1];
  if (!leg || !run || i < 0 || !next) return null;
  const known = effectiveDelay(leg, c.live, c.tt, c.date, c.now), arr = next.arr + (known.source === 'none' ? s.delays?.[tripId] ?? 0 : known.delay);
  const f = finder({ ...c, exclude: [...s.missed, tripId] }, c.now);
  return { tripId, at, next: next.code, arr, ends: run.stops.length === i + 2 && run.endsAt === next.code, option: f.fastest(s.dir, next.code, goal(s), Math.max(arr + CHANGE, c.now), CHANGE) };
}

/** "Could not": keeps the trip, sets `stuck` and `overshot`. The same session when he is in no train. */
export function couldNot(s: Session, ctx: Ctx): Session {
  if (!s.option || s.done || s.stuck) return s;
  // He wanted to change to be there earlier. This train goes there too, so it is no trouble at all.
  if (s.stay && !s.said?.includes(`off:${s.option.legs[0]!.tripId}`) && !s.said?.includes(`on:${s.option.legs[1]?.tripId}`)) return stayOn(s);
  const c = clock(s, ctx), leg = s.option.legs[legNow(s, see(s, c).p)], stuck = leg && wayBack(s, leg.tripId, leg.to, c);
  return stuck ? { ...s, needChoice: null, stuck, overshot: { at: leg.to, tripId: leg.tripId } } : s;
}
/** "I'm out at Thane": the way back becomes the plan. Without one: needChoice 'missed' from there. */
export function outAt(s: Session, c: Ctx): Session { return out(s, clock(s, c)); }

/** His train ends early at this station: he goes on from there, without a change when there is such a train soon. The same session when he is in no train. */
export function endsEarly(s: Session, at: StationCode, ctx: Ctx): Session {
  if (!s.option || s.done || s.stuck) return s;
  const c = clock(s, ctx), i = legNow(s, see(s, c).p), leg = s.option.legs[i], run = leg && findRun(c.tt, c.date, leg.tripId, leg.from, leg.dep);
  const a = run?.stops.findIndex((x) => x.code === leg!.from) ?? -1, stop = run?.stops.find((x, k) => k > a && x.code === at);
  if (!leg || !run || !stop || at === goal(s)) return s;
  const arr = Math.max(c.now, stop.arr + (s.delays?.[leg.tripId] ?? 0)), gap = Math.max(5, c.settings.changeMin);
  return planFrom(s, i, at, arr, finder({ ...c, exclude: [...s.missed, leg.tripId] }, c.now).fastest(s.dir, at, goal(s), arr + gap, gap), c, arr + gap);
}

/** The words for the alert: "Get down at Thane 8:36. The 8:41 brings you back to Digha Gaon, 8:46." */
export function stuckText(b: Stuck): string {
  const o = b.option, first = `Get down at ${stationName(b.next)} ${fmt(b.arr)}.`;
  if (!o) return `${first} Then look for a cab or a bus.`;
  const [a, z] = [o.legs[0]!, o.legs.at(-1)!], to = stationName(z.to), at = fmt(o.expected != null ? o.expected - (o.reachPlace - z.arr) : z.arr);
  if (o.legs.length > 1) return `${first} Take the ${fmt(a.dep)} to ${stationName(a.to)}. You reach ${to} at ${at}.`;
  return `${first} The ${fmt(a.dep)} brings you ${o.legs[0]!.from === b.next && sideways(b) ? 'to' : 'back to'} ${to}, ${at}.`;
}
/** Missed the change on the way: the next train goes on, not back. */
const sideways = (b: Stuck) => b.at !== b.option!.legs.at(-1)!.to;
