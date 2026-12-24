/** The picture "where am I, where is the train": three stations at most, one marker for him and one for the train. */
import type { Leg, LiveMap, Option, Session, StationCode, Timetable } from './types.ts';
import type { Evaluation } from './params.ts';
import type { Stage } from './steps.ts';
import { runsOf, stopAt } from './runs.ts';
import { matchStation, sameStation, stationName } from './stations.ts';
import { wrapNow } from './time.ts';

export interface Track {
  leg: Leg;
  /** gap: stations left out before this one */
  nodes: { code: StationCode; name: string; gap: number; time: number }[];
  /** place on the picture: 0 is the first node, 0.5 between the first two */
  train: number | null; you: number;
  /** he sits in it: one marker for both */
  together: boolean;
  /** he is on his way to the station that `you` points at */
  walking: boolean;
  /** stations the train still has to go: to him, or to where he gets down. 0: it is there */
  away: number;
  /** the train starts at his station and has not left */
  starts: boolean;
  /** nobody reported it: worked out from the timetable */
  guess: boolean;
  /** the next station while he rides, with its time */
  next: { name: string; time: number } | null;
}

const seenAt = (stops: { code: string }[], live: LiveMap | undefined, id: string): number | null => {
  const l = live?.[id];
  if (!l?.ok || !l.lastStop) return null;
  const i = stops.findIndex((s) => sameStation(s.code, l.lastStop!));
  if (i < 0) return null;
  const arriving = /^\s*arriving/i.test(l.status ?? '') && sameStation(matchStation(l.status) ?? '', l.lastStop);
  return l.positionKind === 'at-station' ? i : arriving ? i - 0.5 : i + 0.5;
};

export function trackOf(a: { session: Session; option: Option; ev: Evaluation; tt: Timetable; live?: LiveMap; now: number; stage: Stage }): Track | null {
  const { option: o, stage } = a, last = o.legs.length - 1, i = stage === 'home' || stage === 'walk' || stage === 'station' || stage === 'ride1' ? 0 : last;
  if (stage === 'done' || stage === 'last' || !o.legs.length) return null;
  const leg = o.legs[i]!, e = a.ev.legs[i]!, t = wrapNow(a.now, o.legs[0]!.dep);
  let run = runsOf(a.tt, a.session.date).find((r) => r.trip.id === leg.tripId && stopAt(r, leg.from)?.dep === leg.dep && stopAt(r, leg.to));
  run ??= runsOf(a.tt, a.session.date).find((r) => r.trip.id === leg.tripId && stopAt(r, leg.from) && stopAt(r, leg.to));
  const stops = run?.stops ?? [{ code: leg.from, arr: leg.dep, dep: leg.dep }, { code: leg.to, arr: leg.arr, dep: leg.arr }];
  const from = stops.findIndex((s) => s.code === leg.from), to = stops.findIndex((s) => s.code === leg.to), end = stops.length - 1;
  const together = stage === 'ride1' || stage === 'ride2' || stage === 'stay', shift = leg.dep - stops[from]!.dep;

  const told = e.source === 'live' ? seenAt(stops, a.live, leg.tripId) : null, seen = e.old ? null : told;
  let pos: number;
  if (seen != null) pos = Math.max(0, seen);
  else {
    pos = 0;
    stops.forEach((s, k) => { if (s.arr + shift + e.delay <= t) pos = t > s.dep + shift + e.delay && k < end ? k + 0.5 : k; });
    // The clock goes on from the last report, never back behind it.
    if (told != null) pos = Math.max(pos, told);
  }
  // He is on it, so it is not before his station, and until he gets down not behind the next one.
  if (together) pos = Math.min(Math.max(pos, from), to);
  // It has not come yet: a train without a report is at most at his station.
  else if (seen == null) pos = Math.min(pos, from);

  const starts = !!leg.startsHere && pos <= from, goal = together ? to : from, low = Math.floor(pos);
  let show: number[];
  if (pos > goal) show = [goal, Math.ceil(pos)]; // it has left without him
  else if (goal - low <= 2) show = [...new Set([low, low + 1, goal])].filter((k) => k <= goal);
  else show = [low, low + 1, goal];
  // Never one station alone: the one after it says where the line goes.
  if (show.length < 2) show = goal < end ? [goal, goal + 1] : [goal - 1, goal];
  show = [...new Set(show)].filter((k) => k >= 0 && k <= end);
  const at = (p: number) => { const k = show.indexOf(Math.floor(p)); return k < 0 ? show.indexOf(Math.ceil(p)) : k + (p % 1); };
  const nx = Math.floor(pos) + 1;
  return {
    leg, together, starts, guess: seen == null,
    nodes: show.map((k, n) => ({ code: stops[k]!.code, name: stationName(stops[k]!.code), gap: n ? k - show[n - 1]! - 1 : 0, time: stops[k]!.arr + shift + e.delay })),
    train: at(pos), you: together ? at(pos) : show.indexOf(from),
    walking: stage === 'home' || stage === 'walk',
    away: Math.max(pos > goal ? -1 : 0, Math.ceil(goal - pos)) - (pos > goal ? 1 : 0),
    next: together && nx <= to ? { name: stationName(stops[nx]!.code), time: stops[nx]!.arr + shift + e.delay } : null,
  };
}
