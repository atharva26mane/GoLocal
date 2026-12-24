/** Ways to office (rules 1 to 7). */
import type { Days, Dir, LiveMap, Option, OptionKind, Settings, StationCode, Timetable } from './types.ts';
import type { MorningArgs, Via } from './params.ts';
import { daySettings } from './holidays.ts';
import { delaysNow, hasLeft } from './delays.ts';
import type { DelayOf } from './delays.ts';
import { legOf, runsOf, serves, serving, stopAt } from './runs.ts';
import type { Run } from './runs.ts';

/** His morning begins this long before office time: 7:10 for 9:00. Only used to find the usual plan of the day. */
const ROUTINE_MIN = 110;
const PER_KIND = 3;
/** past officeBy by up to this much is still offered with "1 min late" */
const SLIGHTLY_LATE = 5;
/** nobody waits longer than this for the second train */
const MAX_WAIT = 90;
/** trains with a change on the way are listed for this long, or only the next one */
const VIA_WITHIN = 45;
/** a second change must bring him there earlier by this much */
const EXTRA_CHANGE = 5;

/** stations from which a train brings him to Nerul and Vashi on the way to office */
export const BEFORE_NERUL: StationCode[] = ['PNVL', 'KLMG', 'MANR', 'KHAG', 'BEPR', 'SWDV'];

interface Part { run: Run; from: StationCode; to: StationCode }

/** Search helpers for one day and one set of live reports. */
export function finder(a: { tt: Timetable; date: string; settings: Settings; live?: LiveMap; exclude?: string[] }, now: number) {
  const skip = new Set(a.exclude ?? []);
  const delay: DelayOf = delaysNow(a.live, a.tt, a.date, now).ofRun;
  const left = (r: Run, from: StationCode) => hasLeft(a.live?.[r.trip.id], r, from, a.date, now);
  const effDep = (r: Run, from: StationCode) => stopAt(r, from)!.dep + delay(r, from).delay;

  /** trains from -> to that he can still catch at minute `at`, by real departure */
  const firsts = (from: StationCode, to: StationCode, at: number, ok: (r: Run) => boolean = () => true): Run[] =>
    serving(a.tt, a.date, from, to).filter((r) => !r.hidden && !skip.has(r.trip.id) && effDep(r, from) >= at && !left(r, from) && ok(r))
      .sort((x, y) => effDep(x, from) - effDep(y, from) || stopAt(x, from)!.dep - stopAt(y, from)!.dep);

  /** earliest train that starts at `mid` after arriving there with `first`, never with less than changeMin in between */
  const connect = (first: Run, from: StationCode, mid: StationCode, to: StationCode, second: (r: Run) => boolean = (r) => r.startsAt === mid): Run | undefined => {
    const arr = stopAt(first, mid)!.arr, late = delay(first, from).delay, gap = Math.max(5, a.settings.changeMin);
    return firsts(mid, to, arr + late + gap, (r) => {
      const dep = stopAt(r, mid)!.dep;
      return second(r) && r !== first && dep >= arr + gap && dep <= arr + MAX_WAIT;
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
  /** first train + the train that starts at `mid`, or the next one that `okSecond` accepts */
  const viaStart = (dir: Dir, kind: OptionKind, from: StationCode, mid: StationCode, to: StationCode, at: number, max: number, ok?: (r: Run) => boolean, okSecond?: (r: Run) => boolean): Option[] => {
    const out: Option[] = [];
    for (const r of firsts(from, mid, at, ok)) {
      const second = connect(r, from, mid, to, okSecond);
      if (second) out.push(option(dir, kind, [{ run: r, from, to: mid }, { run: second, from: mid, to }]));
      if (out.length >= max) break;
    }
    return out;
  };
  const single = (dir: Dir, kind: OptionKind, from: StationCode, to: StationCode, at: number, max: number, ok?: (r: Run) => boolean): Option[] =>
    firsts(from, to, at, ok).slice(0, max).map((run) => option(dir, kind, [{ run, from, to }]));

  /**
   * Home with a train that ends before `to`: he changes where he gets home first, and when that makes no difference as far
   * down the line as possible. Trains that `skipSecond` names are not worth a change.
   */
  const viaEnd = (from: StationCode, to: StationCode, at: number, max: number, skipSecond: (r: Run) => boolean): Via[] => {
    const out: Via[] = [];
    const ends = runsOf(a.tt, a.date).filter((r) => !r.hidden && !skip.has(r.trip.id) && r.endsAt && r.trip.direction === 'down' && stopAt(r, from) && !stopAt(r, to) && effDep(r, from) >= at && !left(r, from))
      .sort((x, y) => effDep(x, from) - effDep(y, from));
    for (const r of ends) {
      if (out.length && effDep(r, from) > at + VIA_WITHIN) break;
      const late = delay(r, from).delay, gap = Math.max(5, a.settings.changeMin);
      let best: { o: Option; home: number; later: number[] } | undefined;
      for (const s of r.stops.slice(r.stops.findIndex((x) => x.code === from) + 1)) {
        const next = firsts(s.code, to, s.arr + late + gap, (x) => {
          const dep = stopAt(x, s.code)!.dep;
          return x !== r && dep >= s.arr + gap && dep <= s.arr + MAX_WAIT && !skipSecond(x);
        });
        const second = next[0];
        if (!second) continue;
        const home = stopAt(second, to)!.arr + delay(second, s.code).delay;
        if (!best || home <= best.home) best = {
          home, o: option('home', 'via', [{ run: r, from, to: s.code }, { run: second, from: s.code, to }]),
          later: next.slice(1, 3).map((x) => stopAt(x, s.code)!.dep),
        };
      }
      if (best) out.push({ option: best.o, later: best.later });
      if (out.length >= max) break;
    }
    return out;
  };

  /**
   * He sits in `r`, which has passed or is at its stop number i. The rest of his way: to the end with this train, or with
   * one change where that brings him there first. Null when this train is of no use for him.
   */
  const rest = (r: Run, i: number, dir: Dir): Option | null => {
    const to: StationCode = dir === 'home' ? 'KLMG' : 'DIGH', begin: StationCode = dir === 'home' ? 'DIGH' : 'KLMG', index = (code: StationCode) => r.stops.findIndex((s) => s.code === code);
    // The time of his own station is the one he knows the train by.
    const own = index(begin), from = own >= 0 && own <= i ? begin : r.stops[i]!.code, late = delay(r, from).delay, gap = Math.max(5, a.settings.changeMin);
    const end = index(to);
    if (end > i) return option(dir, r.startsAt === from ? 'seat' : 'direct', [{ run: r, from, to }]);
    // To the station where his seat trains start, or home with a change on the way. To office only Nerul is a change he knows.
    const start: StationCode = dir === 'home' ? 'TNA' : 'PNVL', s = index(start);
    if (s > i && s === r.stops.length - 1) {
      if (own < 0 || own > i) return null;
      const second = connect(r, from, start, to);
      return second ? option(dir, 'seat', [{ run: r, from, to: start }, { run: second, from: start, to }]) : null;
    }
    if (r.trip.direction !== (dir === 'home' ? 'down' : 'up')) return null;
    let best: { o: Option; home: number } | undefined;
    for (const x of r.stops.slice(i + 1)) {
      if (dir === 'office' && x.code !== 'NEU') continue;
      const second = firsts(x.code, to, x.arr + late + gap, (y) => y !== r && stopAt(y, x.code)!.dep >= x.arr + gap)[0];
      if (!second) continue;
      const home = stopAt(second, to)!.arr + delay(second, x.code).delay;
      if (!best || home <= best.home) best = { home, o: option(dir, dir === 'office' && second.startsAt === x.code ? 'nerul' : 'via', [{ run: r, from, to: x.code }, { run: second, from: x.code, to }]) };
    }
    return best?.o ?? null;
  };

  /**
   * From any station to any other, the way he is there first. For a missed stop and a train that ends early, so it looks at every
   * train and station. At most two changes, and one more change must win at least EXTRA_CHANGE minutes.
   */
  const fastest = (dir: Dir, from: StationCode, to: StationCode, at: number, gap: number): Option | null => {
    interface Label { eff: number; sched: number; parts: Part[] }
    const best = new Map<StationCode, number>([[from, at - gap]]), runs = runsOf(a.tt, a.date).filter((r) => !r.hidden && !skip.has(r.trip.id));
    let cur = new Map<StationCode, Label>([[from, { eff: at - gap, sched: -Infinity, parts: [] }]]), found: { score: number; parts: Part[] } | null = null;
    for (let changes = 0; changes < 3; changes++) {
      const next = new Map<StationCode, Label>();
      for (const r of runs) {
        let on: { from: StationCode; late: number; parts: Part[] } | null = null;
        for (const s of r.stops) {
          if (on) {
            const eff = s.arr + on.late;
            if (eff < (best.get(s.code) ?? Infinity)) { best.set(s.code, eff); next.set(s.code, { eff, sched: s.arr, parts: [...on.parts, { run: r, from: on.from, to: s.code }] }); }
          }
          const l: Label | undefined = on ? undefined : cur.get(s.code);
          if (!l || s.dep < l.sched + gap || s.dep > l.eff + gap + MAX_WAIT) continue;
          const late = delay(r, s.code).delay;
          if (s.dep + late >= l.eff + gap && !left(r, s.code)) on = { from: s.code, late, parts: l.parts };
        }
      }
      const end = next.get(to), score = end ? end.eff + changes * EXTRA_CHANGE : Infinity;
      if (end && (!found || score < found.score)) found = { score, parts: end.parts };
      cur = next;
    }
    return found ? option(dir, found.parts.length > 1 ? 'via' : found.parts[0]!.run.startsAt === from ? 'seat' : 'direct', found.parts) : null;
  };

  /** Direct trains that were due in the last minutes and that nobody has reported: gone, or late and still coming. */
  const unsure = (dir: Dir, from: StationCode, to: StationCode, at: number, minutes: number): Option[] =>
    serving(a.tt, a.date, from, to).filter((r) => {
      const dep = stopAt(r, from)!.dep;
      return !r.hidden && !skip.has(r.trip.id) && dep < at && dep >= at - minutes && delay(r, from).source === 'none';
    }).map((run) => option(dir, 'direct', [{ run, from, to }]));

  /** All trains from there to there from this minute on, by real departure. */
  const direct = (from: StationCode, to: StationCode, at: number): Run[] => firsts(from, to, at);
  /** His train to a station on the way, then another one. `min`: so many minutes are enough for him there. */
  const change = (dir: Dir, a1: { run: Run; from: StationCode }, b1: { run: Run; from: StationCode }, to: StationCode, min: number): Option =>
    ({ ...option(dir, 'via', [{ ...a1, to: b1.from }, { ...b1, to }]), gap: min });

  return { viaStart, single, viaEnd, unsure, rest, fastest, effDep, direct, change };
}

/** office or home time, with delays when we know them */
export const reachOf = (o: Option): number => o.expected ?? o.reachPlace;
export const firstDep = (o: Option): number => o.legs[0]!.dep;
const sure = (o: Option) => !o.legs.some((l) => l.mayNotRun);
const lastId = (o: Option) => o.legs[o.legs.length - 1]!.tripId;

/** by kind: seat, direct, nerul, vashi lists for the morning. Worked out only when asked for. */
function morningByKind(a: MorningArgs, max: number): (() => Option[])[] {
  const f = finder(a, a.now ?? a.at);
  // A train that goes to Digha Gaon itself is never a "change at Nerul" train.
  const notThrough = (r: Run) => !serves(r, a.from, 'DIGH');
  // No 25 minutes on the platform at Nerul when a later train from here reaches the same second train.
  const nerul = (from: StationCode) => dropLongWaits(f.viaStart('office', 'nerul', from, 'NEU', 'DIGH', a.at, max + 6, notThrough), false, 22).slice(0, max);
  const vashi = (from: StationCode) => tidy(f.viaStart('office', 'vashi', from, 'VSH', 'DIGH', a.at, max + 6, notThrough)).slice(0, max);
  if (a.from === 'KLMG') return [
    () => f.viaStart('office', 'seat', 'KLMG', 'PNVL', 'DIGH', a.at, max),
    () => f.single('office', 'direct', 'KLMG', 'DIGH', a.at, max),
    () => nerul('KLMG'),
    () => vashi('KLMG'),
  ];
  if (a.from === 'PNVL') return [
    () => f.single('office', 'seat', 'PNVL', 'DIGH', a.at, max, (r) => r.startsAt === 'PNVL'),
    () => f.single('office', 'direct', 'PNVL', 'DIGH', a.at, max, (r) => r.startsAt !== 'PNVL'),
    () => nerul('PNVL'),
    () => vashi('PNVL'),
  ];
  // At a station where he changes: the trains that start there, then the others that come through.
  if (a.from === 'NEU' || a.from === 'VSH') return [
    () => f.single('office', a.from === 'NEU' ? 'nerul' : 'vashi', a.from, 'DIGH', a.at, max, (r) => r.startsAt === a.from),
    () => f.single('office', 'direct', a.from, 'DIGH', a.at, max, (r) => r.startsAt !== a.from),
  ];
  // Anywhere else, after a missed stop or a train that ended early.
  const direct = () => f.single('office', 'direct', a.from, 'DIGH', a.at, max);
  return [
    direct, () => (BEFORE_NERUL.includes(a.from) ? nerul(a.from) : []), () => (BEFORE_NERUL.includes(a.from) ? vashi(a.from) : []),
    () => { const o = direct().length ? null : f.fastest('office', a.from, 'DIGH', a.at, Math.max(5, a.settings.changeMin)); return o && o.changes ? [o] : []; },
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
export function morningOptions(args: MorningArgs): Option[] {
  const a = { ...args, settings: daySettings(args.settings, args.days, args.date) };
  return inOrder(morningByKind(a, PER_KIND).map((list) => list()), a.settings);
}

const pick = (list: Option[], ok: (o: Option) => boolean): Option | null => list.find((o) => ok(o) && sure(o)) ?? list.find(ok) ?? null;

/** Rule 3, with the settings of the day (see daySettings): earliest way with a seat that is on time and not much slower than the next direct train. Null = ask him. */
export function bestMorning(options: Option[], settings: Settings): Option | null {
  const byDep = [...options].sort((a, b) => firstDep(a) - firstDep(b));
  return pick(byDep.filter((o) => o.kind === 'seat'), (o) => {
    if (reachOf(o) > settings.officeBy) return false;
    const next = byDep.find((d) => d.kind === 'direct' && firstDep(d) > firstDep(o));
    return !next || reachOf(o) - reachOf(next) <= settings.seatExtraMaxMin;
  });
}

/** Standing around at the change makes no sense when a later first train catches the same second one, calmly at best. */
export function dropLongWaits(list: Option[], calm = true, max = 20): Option[] {
  const wait = (o: Option) => o.changeMins[0] ?? 0;
  return list.filter((o) => !list.some((x) => lastId(x) === lastId(o) && firstDep(x) > firstDep(o) && ((calm && wait(o) > 15 && wait(x) >= 10) || wait(o) > max)));
}

/** The same for the changes at Nerul and Vashi: 8 calm minutes are enough when the other choice is to stand there for a quarter of an hour. */
export function tidy(list: Option[]): Option[] {
  const wait = (o: Option) => o.changeMins[0] ?? 0;
  return list.filter((o) => wait(o) <= 15 || !list.some((x) => lastId(x) === lastId(o) && firstDep(x) > firstDep(o) && (wait(x) >= 8 || wait(o) > 20)));
}

const usuals = new WeakMap<Timetable, Map<string, Option | null>>();

/** The plan of a normal day, found by rules and not by train numbers, so a new timetable still gives a sensible plan. */
export function usualPlan(args: { tt: Timetable; date: string; settings: Settings; days?: Days }): Option | null {
  const a = { ...args, settings: daySettings(args.settings, args.days, args.date) };
  // It looks at every train of the morning and is asked for many times a minute, so the answer is kept.
  const { homeWalkMin, digToOfficeMin, officeBy, changeMin, seatExtraMaxMin } = a.settings;
  const key = [a.date, homeWalkMin, digToOfficeMin, officeBy, changeMin, seatExtraMaxMin].join();
  let kept = usuals.get(a.tt);
  if (!kept || kept.size > 60) usuals.set(a.tt, kept = new Map());
  if (!kept.has(key)) kept.set(key, findUsual(a));
  return kept.get(key)!;
}
function findUsual(a: { tt: Timetable; date: string; settings: Settings }): Option | null {
  const { settings } = a, ready = settings.officeBy - ROUTINE_MIN + settings.homeWalkMin;
  const [seat, direct, nerul, vashi] = morningByKind({ tt: a.tt, date: a.date, settings, from: 'KLMG', at: Math.max(0, ready - 90) }, Infinity);
  const seats = seat!(), onTime = (o: Option) => o.reachPlace <= settings.officeBy;
  const within = (from: number, to: number) => (o: Option) => firstDep(o) >= from && firstDep(o) <= to;

  // The last train from Panvel that is on time, and of the trains that bring him there the one with a calm change.
  const viaPanvel = lastSeat(dropLongWaits(seats).filter(onTime));
  if (viaPanvel && firstDep(viaPanvel) >= ready) return viaPanvel;
  const neruls = nerul!(), directs = direct!();

  for (const kind of [dropLongWaits(neruls), directs]) { const o = pick(kind.filter(within(ready, ready + 60)), onTime); if (o) return o; }

  // Nothing after 7:15 is on time: leave earlier, as late as possible.
  if (viaPanvel) return viaPanvel;
  for (const kind of [neruls, directs]) { const o = pick(kind.filter(within(0, ready)).reverse(), onTime); if (o) return o; }

  const known = [...seats, ...directs, ...neruls], any = (known.length ? known : vashi!()).sort((x, y) => x.reachPlace - y.reachPlace || x.changes - y.changes);
  return any.find((o) => firstDep(o) >= ready) ?? any[any.length - 1] ?? null;
}
function lastSeat(list: Option[]): Option | null {
  const ok = list.some(sure) ? list.filter(sure) : list, mainDep = (o: Option) => o.legs[o.legs.length - 1]!.dep;
  const end = Math.max(...ok.map(mainDep));
  return ok.find((o) => mainDep(o) === end) ?? null;
}

/** Rule 6: the direct train to Thane that leaves Khandeshwar around the same time as the plan's first train. */
export function sideTrain(args: { tt: Timetable; date: string; plan: Option | null; settings: Settings; days?: Days }): Option | null {
  const a = { ...args, settings: daySettings(args.settings, args.days, args.date) }, first = a.plan?.legs[0];
  if (!a.plan || !first || a.plan.dir !== 'office' || a.plan.kind !== 'seat' || first.from !== 'KLMG') return null;
  const away = (o: Option) => Math.abs(firstDep(o) - first.dep);
  const near = finder({ tt: a.tt, date: a.date, settings: a.settings }, first.dep).single('office', 'direct', 'KLMG', 'DIGH', first.dep - 10, Infinity)
    .filter((o) => away(o) <= 10 && !a.plan!.legs.some((l) => l.tripId === o.legs[0]!.tripId));
  return near.sort((x, y) => away(x) - away(y) || firstDep(y) - firstDep(x))[0] ?? null;
}
