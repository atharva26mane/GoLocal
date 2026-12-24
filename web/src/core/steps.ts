/** The list of steps on the main screen, and where he is in it (rule 16). */
import type { Days, LiveMap, Option, Session, Settings, Step, StepId, Timetable } from './types.ts';
import type { Evaluation, Phase, RideStop } from './params.ts';
import { daySettings } from './holidays.ts';
import { matchStation, sameStation, stationName } from './stations.ts';
import { DAY, fmt, wrapNow } from './time.ts';

const HOME_BASE = { office: 'KLMG', home: 'DIGH' } as const;

/** When he leaves home (or office). Null when the plan starts at a station: after a missed train or a new choice on the way. */
export function leaveTime(s: Session, o: Option, settings: Settings): number | null {
  if (s.here || s.missedLegs?.length || o.legs[0]!.from !== HOME_BASE[s.dir]) return null;
  if (s.dir === 'home') return s.startedAt;
  // still at home when the plan was made: the alert time follows the train
  return s.chosenAt == null || s.chosenAt < s.startedAt ? o.legs[0]!.dep - settings.leaveLeadMin : s.startedAt;
}

const PHASES: Phase[] = ['before', 'board1', 'ride1', 'change', 'ride2', 'walk', 'done'];
export const hasSaid = (s: Session, what: string): boolean => !!s.said?.includes(what);

/** How far he is by his own words. */
function saidPhase(s: Session, o: Option): Phase | null {
  const first = o.legs[0]!, last = o.legs[o.legs.length - 1]!, two = o.legs.length > 1, said = (x: string) => hasSaid(s, x);
  if (said('there')) return 'done';
  if (said(`off:${last.tripId}`)) return 'walk';
  if (said(`on:${last.tripId}`)) return 'ride2';
  if (two && said(`off:${first.tripId}`)) return 'change';
  if (two && said(`on:${first.tripId}`)) return 'ride1';
  return said(`at:${first.from}`) ? 'board1' : null;
}

/**
 * The leg of the train he sits in, -1 when he is in none. After `off` he is in none until the next train.
 * "Same train" on the board: he stays in his seat, so it is the long train already.
 */
export function legNow(s: Session, p: Phase): number {
  const o = s.option;
  if (!o || p === 'done') return -1;
  const last = o.legs.length - 1, z = o.legs[last]!, a = o.legs[0]!;
  if (hasSaid(s, `off:${z.tripId}`)) return -1;
  if (p === 'ride2' || p === 'walk' || hasSaid(s, `on:${z.tripId}`) || (last > 0 && s.sameTrain === 'same')) return last;
  return (p === 'ride1' || p === 'change') && !hasSaid(s, `off:${a.tripId}`) ? 0 : -1;
}

/** Where he is: by the clock and the delays, or further on when he said so. */
export function phase(session: Session, evaluation: Evaluation, now: number, settings: Settings): Phase {
  // He could not get down: he still sits in that train, whatever the clock says.
  if (session.stuck && session.option && !session.done) return session.option.legs.length > 1 && session.stuck.tripId === session.option.legs[0]!.tripId ? 'ride1' : 'ride2';
  const p = clockPhase(session, evaluation, now, settings), said = session.option && !session.done ? saidPhase(session, session.option) : null;
  return said && PHASES.indexOf(said) > PHASES.indexOf(p) ? said : p;
}

/** A train is still "to board" during its departure minute, so 7:23 turns into "on the train" at 7:24. */
function clockPhase(session: Session, evaluation: Evaluation, now: number, settings: Settings): Phase {
  if (session.done) return 'done';
  const o = session.option, legs = evaluation.legs;
  if (!o || !legs.length) return 'before';
  const t = wrapNow(now, o.legs[0]!.dep), first = legs[0]!, last = legs[legs.length - 1]!;
  const leave = leaveTime(session, o, settings);
  if (leave != null && session.dir === 'office' && t <= Math.min(leave, first.dep - 1)) return 'before';
  if (t <= first.dep) return 'board1';
  if (legs.length > 1) {
    if (t < first.arr) return 'ride1';
    if (t <= last.dep) return 'change';
  }
  if (t < last.arr) return 'ride2';
  return t < evaluation.reachPlace ? 'walk' : 'done';
}

/**
 * The question of this moment.
 *   home: has he left?   walk: is he at the station?   station: did he get on?   ride1, ride2: `sure` when he said he is on it
 *   where: the short train is at its end, where does it go now?   stay: it goes his way   change: another train
 */
export type Stage = 'home' | 'walk' | 'station' | 'ride1' | 'where' | 'stay' | 'change' | 'ride2' | 'last' | 'done';
export function stageOf(session: Session, p: Phase, settings: Settings): Stage {
  const o = session.option;
  if (!o || p === 'done') return 'done';
  if (p === 'before' || p === 'board1') {
    if (leaveTime(session, o, settings) == null || hasSaid(session, `at:${o.legs[0]!.from}`)) return 'station';
    return session.dir === 'home' || hasSaid(session, 'left') ? 'walk' : 'home';
  }
  if (p === 'change') {
    const at = o.legs[o.legs.length - 1]!.from;
    return at !== 'PNVL' && at !== 'TNA' ? 'change' : session.sameTrain === 'same' ? 'stay' : session.sameTrain ? 'change' : 'where';
  }
  return p === 'walk' ? 'last' : p;
}
/** He said that he is on this train. Else the clock says it, and the app asks. */
export const isSure = (s: Session, tripId: string): boolean =>
  hasSaid(s, `on:${tripId}`) || hasSaid(s, `off:${tripId}`) || (s.option?.legs.at(-1)?.tripId === tripId && (s.sameTrain === 'same' || s.seat != null));

const late = (d: number) => (d > 0 ? `${d} min late` : undefined);

export function stepsFor(session: Session, evaluation: Evaluation, now: number, settings: Settings, days?: Days): Step[] {
  const o = session.option;
  if (!o || !o.legs.length) return [];
  const steps: Step[] = [], legs = evaluation.legs, home = session.dir === 'home';
  const p = phase(session, evaluation, now, settings);
  const past = (...ps: Phase[]) => !ps.includes(p), stage = stageOf(session, p, settings);
  const add = (key: string, id: StepId, legIndex: number | null, sched: number, delay: number, title: string, extra: Partial<Step> = {}) => {
    const step: Step = { key, id, legIndex, time: sched + delay, sched, delay, title, state: 'next' };
    if (extra.sub) step.sub = extra.sub;
    if (extra.right) step.right = extra.right;
    if (extra.end) step.end = true;
    steps.push(step);
  };

  const missed = session.missedLegs?.[session.missedLegs.length - 1], leave = leaveTime(session, o, settings);
  if (missed) add('missed', 'leave', null, Math.min(missed.dep, legs[0]!.dep), 0, 'Missed');
  else if (leave != null) {
    add('leave', 'leave', null, leave, 0, home ? 'Left office' : stage === 'home' ? 'Leave home' : 'Left home');
    const walk = home ? settings.digToOfficeMin : settings.homeWalkMin, first = o.legs[0]!;
    add('station', 'station', null, Math.min(leave + walk, legs[0]!.dep), 0, `${stage === 'home' || stage === 'walk' ? 'Reach' : 'Reached'} ${stationName(first.from)} station`, { sub: `${walk} min walk` });
  }
  else add('leave', 'leave', null, Math.min(session.chosenAt ?? session.startedAt, legs[0]!.dep), 0, `At ${stationName(o.legs[0]!.from)}`);

  const boarded = past('before', 'board1') ? (past('ride1', 'change') ? o.legs.length : 1) : 0; // trains he is on or was on
  o.legs.forEach((l, i) => {
    const e = legs[i]!, lastLeg = i === o.legs.length - 1;
    // His stop on short trains, the name on the indicator for the long one.
    const towards = lastLeg ? l.terminus ?? (home ? 'PNVL' : 'TNA') : o.kind === 'via' ? l.terminus ?? l.to : l.to;
    const sub = [
      l.startsHere && lastLeg ? 'Starts here, seat chance' : lastLeg ? 'May have to stand' : '',
      l.mayNotRun ? 'May not run every day' : '',
    ].filter(Boolean).join('. ');
    add(`board-${i}`, 'board', i, l.dep, e.delay, `${i < boarded ? 'Got on' : 'Get on'} the ${stationName(towards)} train`, { sub, right: late(e.delay) });
    if (lastLeg) {
      add('getdown', 'getdown', i, l.arr, e.delay, `${p === 'walk' || p === 'done' ? 'Got' : 'Get'} down at ${stationName(l.to)}`);
      return;
    }
    const next = legs[i + 1]!, gap = next.dep - e.arr;
    const reached = past('before', 'board1', 'ride1');
    add(`reach-${i}`, 'reach', i, l.arr, e.delay, `${reached ? 'Reached' : 'Reach'} ${stationName(l.to)}`, {
      sub: gap < settings.changeMin ? `You would miss the ${fmt(o.legs[i + 1]!.dep)}` : gap >= 10 ? `${gap} min to change calmly` : `${gap} min to change`,
    });
  });

  const d = evaluation.reachPlace - o.reachPlace, diff = daySettings(settings, days, session.date).officeBy - evaluation.reachPlace;
  add('place', 'place', null, o.reachPlace, d, home ? 'Home' : 'Office', {
    end: true, right: home ? undefined : diff > 0 ? `${diff} min early` : diff < 0 ? `${-diff} min late` : 'On time',
  });

  const nowKey = ({ home: 'leave', walk: 'station', station: 'board-0', ride1: 'reach-0', where: 'board-1', stay: 'board-1', change: 'board-1', ride2: 'getdown', last: 'place', done: '' } as const)[stage];
  const at = p === 'done' ? steps.length : steps.findIndex((x) => x.key === nowKey);
  steps.forEach((x, i) => { x.state = i < at ? 'done' : i === at ? 'now' : 'next'; });
  // A report about a train he has left already can still grow. What is behind him was never later than what came next.
  for (let i = at - 2; i >= 0; i--) steps[i]!.time = Math.min(steps[i]!.time, steps[i + 1]!.time);
  return steps;
}

/** Stations of the train he is on now, from where he got in to where he gets down. `legIndex`: the train he said, else the clock tells. */
export function rideStops(option: Option, evaluation: Evaluation, tt: Timetable, live: LiveMap | undefined, now: number, legIndex?: number): RideStop[] {
  if (!option.legs.length) return [];
  const t = wrapNow(now, option.legs[0]!.dep);
  const i = legIndex != null && option.legs[legIndex] ? legIndex : option.legs.length > 1 && t < evaluation.legs[0]!.arr ? 0 : option.legs.length - 1;
  const leg = option.legs[i]!, { delay, source, old } = evaluation.legs[i]!;

  // The whole run, moved to the day of the plan (matters only around midnight).
  let run: { code: string; time: number }[] = [], off = Infinity;
  for (const trip of tt.trips) if (trip.id === leg.tripId) {
    const from = trip.stops.find((s) => s[0] === leg.from);
    if (!from) continue;
    const shift = Math.round((leg.dep - from[1]) / DAY) * DAY, diff = Math.abs(from[1] + shift - leg.dep);
    if (diff < off) { off = diff; run = trip.stops.map((s) => ({ code: s[0], time: s[1] + shift })); }
  }
  let a = run.findIndex((s) => s.code === leg.from), b = run.findIndex((s, k) => k > a && s.code === leg.to);
  if (a < 0 || b < 0) { run = [{ code: leg.from, time: leg.dep }, { code: leg.to, time: leg.arr }]; a = 0; b = 1; }

  const l = source === 'live' ? live?.[leg.tripId] : undefined;
  const seen = l?.ok && l.lastStop ? run.findIndex((s) => sameStation(s.code, l.lastStop!)) : -1;
  let at = -1;
  if (seen >= 0) {
    const arriving = /^\s*arriving/i.test(l!.status ?? '') && sameStation(matchStation(l!.status) ?? '', l!.lastStop!);
    at = l!.positionKind === 'at-station' || arriving ? seen : seen + 1;
  }
  // No report, or none for some minutes: the clock goes on from where the train was.
  if (seen < 0 || old) {
    const clock = run.findIndex((s, k) => k >= a && s.time + delay >= t);
    at = Math.max(at, clock < 0 ? run.length : clock);
  }
  at = Math.max(at, a); // not here yet: the first station is next
  return run.slice(a, b + 1).map((s, k) => {
    const x = a + k, d = seen >= 0 && x < seen ? 0 : delay; // the delay of today is only known from the last station on
    return { code: s.code, name: stationName(s.code), time: s.time + d, delay: d, state: x < at ? 'done' : x === at ? 'now' : 'next' };
  });
}
