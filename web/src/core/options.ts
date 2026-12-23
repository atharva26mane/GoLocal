/** Ways to office (rules 1 to 7). */
import type { Dir, LiveMap, Option, OptionKind, Settings, StationCode, Timetable } from './types.ts';
import type { MorningArgs } from './params.ts';
import { delaysNow } from './delays.ts';
import type { DelayOf } from './delays.ts';
import { legOf, serves, serving, stopAt } from './runs.ts';
import type { Run } from './runs.ts';

/** 7:10, when his morning begins. Only used to find the usual plan of the day. */
const ROUTINE_LEAVE = 430;
const PER_KIND = 3;
/** past officeBy by up to this much is still offered with "1 min late" */
const SLIGHTLY_LATE = 5;
/** nobody waits longer than this for the second train */
const MAX_WAIT = 90;

interface Part { run: Run; from: StationCode; to: StationCode }

/** Search helpers for one day and one set of live reports. */
export function finder(a: { tt: Timetable; date: string; settings: Settings; live?: LiveMap; exclude?: string[] }, now: number) {
  const skip = new Set(a.exclude ?? []);
  const delay: DelayOf = delaysNow(a.live, a.tt, a.date, now).ofRun;
  const effDep = (r: Run, from: StationCode) => stopAt(r, from)!.dep + delay(r, from).delay;

  /** trains from -> to that he can still catch at minute `at`, by real departure */
  const firsts = (from: StationCode, to: StationCode, at: number, ok: (r: Run) => boolean = () => true): Run[] =>
    serving(a.tt, a.date, from, to).filter((r) => !r.hidden && !skip.has(r.trip.id) && effDep(r, from) >= at && ok(r))
      .sort((x, y) => effDep(x, from) - effDep(y, from) || stopAt(x, from)!.dep - stopAt(y, from)!.dep);

  /** earliest train that starts at `mid` after arriving there with `first`, never with less than changeMin in between */
  const connect = (first: Run, from: StationCode, mid: StationCode, to: StationCode): Run | undefined => {
    const arr = stopAt(first, mid)!.arr, late = delay(first, from).delay, gap = Math.max(5, a.settings.changeMin);
    return firsts(mid, to, arr + late + gap, (r) => {
      const dep = stopAt(r, mid)!.dep;
      return r.startsAt === mid && r !== first && dep >= arr + gap && dep <= arr + MAX_WAIT;
    })[0];
  };

  const option = (dir: Dir, kind: OptionKind, parts: Part[]): Option => {
    const legs = parts.map((p) => legOf(p.run, p.from, p.to));
    const last = legs[legs.length - 1]!, lastPart = parts[parts.length - 1]!;
    const walk = dir === 'office' ? a.settings.digToOfficeMin : a.settings.homeWalkMin;
    const reachPlace = last.arr + walk;
    const o: Option = {
      id: `${dir}-${kind}-${legs.map((l) => l.tripId).join('-')}`, dir, kind, legs,
      changes: legs.length - 1, changeMins: legs.slice(1).map((l, i) => l.dep - legs[i]!.arr),
      reachStation: last.arr, reachPlace, lateMin: dir === 'office' ? Math.max(0, reachPlace - a.settings.officeBy) : 0,
    };
    if (a.live) o.expected = reachPlace + delay(lastPart.run, lastPart.from).delay;
    return o;
  };
  /** first train + the train that starts at `mid` */
  const viaStart = (dir: Dir, kind: OptionKind, from: StationCode, mid: StationCode, to: StationCode, at: number, max: number, ok?: (r: Run) => boolean): Option[] => {
    const out: Option[] = [];
    for (const r of firsts(from, mid, at, ok)) {
      const second = connect(r, from, mid, to);
      if (second) out.push(option(dir, kind, [{ run: r, from, to: mid }, { run: second, from: mid, to }]));
      if (out.length >= max) break;
    }
    return out;
  };
  const single = (dir: Dir, kind: OptionKind, from: StationCode, to: StationCode, at: number, max: number, ok?: (r: Run) => boolean): Option[] =>
    firsts(from, to, at, ok).slice(0, max).map((run) => option(dir, kind, [{ run, from, to }]));

  return { viaStart, single, effDep };
}

/** office or home time, with delays when we know them */
export const reachOf = (o: Option): number => o.expected ?? o.reachPlace;
export const firstDep = (o: Option): number => o.legs[0]!.dep;
const sure = (o: Option) => !o.legs.some((l) => l.mayNotRun);
const lastId = (o: Option) => o.legs[o.legs.length - 1]!.tripId;

/** by kind: seat, direct, nerul lists for the morning */
function morningByKind(a: MorningArgs, max: number): Option[][] {
  const f = finder(a, a.now ?? a.at);
  // A train that goes to Digha Gaon itself is never a "change at Nerul" train.
  const notThrough = (r: Run) => !serves(r, a.from, 'DIGH');
  // No 25 minutes on the platform at Nerul when a later train from here reaches the same second train.
  const nerul = (from: StationCode) => dropLongWaits(f.viaStart('office', 'nerul', from, 'NEU', 'DIGH', a.at, max + 6, notThrough), false, 22).slice(0, max);
  if (a.from === 'KLMG') return [
    f.viaStart('office', 'seat', 'KLMG', 'PNVL', 'DIGH', a.at, max),
    f.single('office', 'direct', 'KLMG', 'DIGH', a.at, max),
    nerul('KLMG'),
  ];
  if (a.from === 'PNVL') return [
    f.single('office', 'seat', 'PNVL', 'DIGH', a.at, max, (r) => r.startsAt === 'PNVL'),
    f.single('office', 'direct', 'PNVL', 'DIGH', a.at, max, (r) => r.startsAt !== 'PNVL'),
    nerul('PNVL'),
  ];
  return [
    f.single('office', 'nerul', 'NEU', 'DIGH', a.at, max, (r) => r.startsAt === 'NEU'),
    f.single('office', 'direct', 'NEU', 'DIGH', a.at, max, (r) => r.startsAt !== 'NEU'),
  ];
}

/** 0 on time, 1 "1 min late" (still offered as usual), 2 really late */
export function lateTier(o: Option, settings: Settings): 0 | 1 | 2 {
  const late = reachOf(o) - settings.officeBy;
  return late <= 0 ? 0 : late <= SLIGHTLY_LATE ? 1 : 2;
}

/**
 * Rule 4 order. The next train of every kind comes first, then the later ones. Inside: on time before "1 min late";
 * fewest changes, then more time to change, then earlier arrival. Trains that are really late: fastest first.
 */
function inOrder(kinds: Option[][], settings: Settings): Option[] {
  const tier = (o: Option) => lateTier(o, settings);
  const wait = (o: Option) => (o.changeMins.length ? Math.min(...o.changeMins) : 0);
  const cmp = (a: Option, b: Option) => tier(a) - tier(b)
    || (tier(a) === 2 ? reachOf(a) - reachOf(b) || a.changes - b.changes : a.changes - b.changes || wait(b) - wait(a) || reachOf(a) - reachOf(b))
    || firstDep(b) - firstDep(a);
  return [...kinds.flatMap((k) => k.slice(0, 1)).sort(cmp), ...kinds.flatMap((k) => k.slice(1)).sort(cmp)];
}

/** Everything he can take from this station now. options[0].lateMin > 5 means: nothing reaches the office in time. */
export function morningOptions(a: MorningArgs): Option[] {
  return inOrder(morningByKind(a, PER_KIND), a.settings);
}

const pick = (list: Option[], ok: (o: Option) => boolean): Option | null => list.find((o) => ok(o) && sure(o)) ?? list.find(ok) ?? null;

/** Rule 3: earliest way with a seat that is on time and not much slower than the next direct train. Null = ask him. */
export function bestMorning(options: Option[], settings: Settings): Option | null {
  const byDep = [...options].sort((a, b) => firstDep(a) - firstDep(b));
  return pick(byDep.filter((o) => o.kind === 'seat'), (o) => {
    if (reachOf(o) > settings.officeBy) return false;
    const next = byDep.find((d) => d.kind === 'direct' && firstDep(d) > firstDep(o));
    return !next || reachOf(o) - reachOf(next) <= settings.seatExtraMaxMin;
  });
}

/** Standing around at the change makes no sense when a later first train catches the same second one, calmly at best. */
function dropLongWaits(list: Option[], calm = true, max = 20): Option[] {
  const wait = (o: Option) => o.changeMins[0] ?? 0;
  return list.filter((o) => !list.some((x) => lastId(x) === lastId(o) && firstDep(x) > firstDep(o) && ((calm && wait(o) > 15 && wait(x) >= 10) || wait(o) > max)));
}

const usuals = new WeakMap<Timetable, Map<string, Option | null>>();

/** The plan of a normal day, found by rules and not by train numbers, so a new timetable still gives a sensible plan. */
export function usualPlan(a: { tt: Timetable; date: string; settings: Settings }): Option | null {
  // It looks at every train of the morning and is asked for many times a minute, so the answer is kept.
  const { homeWalkMin, digToOfficeMin, officeBy, changeMin, seatExtraMaxMin } = a.settings;
  const key = [a.date, homeWalkMin, digToOfficeMin, officeBy, changeMin, seatExtraMaxMin].join();
  let kept = usuals.get(a.tt);
  if (!kept || kept.size > 20) usuals.set(a.tt, kept = new Map());
  if (!kept.has(key)) kept.set(key, findUsual(a));
  return kept.get(key)!;
}
function findUsual(a: { tt: Timetable; date: string; settings: Settings }): Option | null {
  const { settings } = a, ready = ROUTINE_LEAVE + settings.homeWalkMin;
  const [seats, directs, neruls] = morningByKind({ tt: a.tt, date: a.date, settings, from: 'KLMG', at: ready - 90 }, Infinity) as [Option[], Option[], Option[]];
  const onTime = (o: Option) => o.reachPlace <= settings.officeBy;
  const within = (from: number, to: number) => (o: Option) => firstDep(o) >= from && firstDep(o) <= to;

  const routine = dropLongWaits(seats.filter(within(ready, ready + 20)));
  const viaPanvel = bestMorning([...routine, ...directs], settings) ?? pick(routine, onTime);
  if (viaPanvel) return viaPanvel;

  const later = [dropLongWaits(seats), dropLongWaits(neruls), directs].map((k) => k.filter(within(ready, ready + 60)));
  for (const kind of later) { const o = pick(kind, onTime); if (o) return o; }

  // Nothing after 7:15 is on time: leave earlier, as late as possible.
  const earlier = [seats, neruls, directs].map((k) => k.filter(within(0, ready)).reverse());
  for (const kind of earlier) { const o = pick(kind, onTime); if (o) return o; }

  const any = [...seats, ...directs, ...neruls].sort((x, y) => x.reachPlace - y.reachPlace || x.changes - y.changes);
  return any.find((o) => firstDep(o) >= ready) ?? any[any.length - 1] ?? null;
}

/** Rule 6: the direct train to Thane that leaves Khandeshwar around the same time as the plan's first train. */
export function sideTrain(a: { tt: Timetable; date: string; plan: Option | null; settings: Settings }): Option | null {
  const first = a.plan?.legs[0];
  if (!a.plan || !first || a.plan.dir !== 'office' || a.plan.kind !== 'seat' || first.from !== 'KLMG') return null;
  const away = (o: Option) => Math.abs(firstDep(o) - first.dep);
  const near = finder({ tt: a.tt, date: a.date, settings: a.settings }, first.dep).single('office', 'direct', 'KLMG', 'DIGH', first.dep - 10, Infinity)
    .filter((o) => away(o) <= 10 && !a.plan!.legs.some((l) => l.tripId === o.legs[0]!.tripId));
  return near.sort((x, y) => away(x) - away(y) || firstDep(y) - firstDep(x))[0] ?? null;
}
