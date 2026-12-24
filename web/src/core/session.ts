/** One trip, from leaving to arriving. Every function returns a new Session and never changes the old one. */
import type { Leg, Option, OptionKind, Session, StationCode, TripNotes, TripRecord } from './types.ts';
import type { Ctx, Evaluation } from './params.ts';
import { evaluate } from './evaluate.ts';
import { daySettings, isOnDay } from './holidays.ts';
import { eveningOptions } from './evening.ts';
import { bestMorning, finder, lateTier, morningOptions, reachOf, usualPlan } from './options.ts';
import { findRun, legOf, serves } from './runs.ts';
import { hasSaid, leaveTime, phase } from './steps.ts';
import { notesOf } from './notes.ts';
import { wayBack } from './stuck.ts';
import { fallBack } from './quicker.ts';
import { DAY, daysBetween, wrapNow } from './time.ts';

/** In the evening the way with a seat comes first, unless it is slower than this (rule 8). */
const SEAT_HOME_MAX = 30;
/** from the gate of the station to the platform */
const PLATFORM_MIN = 3;

/** The clock of the session: still counts up when midnight has passed since it began. With the office time of its day. */
export function clock(s: Session, c: Ctx): Ctx {
  const now = c.date === s.date ? wrapNow(c.now, s.option?.legs[0]?.dep ?? s.startedAt) : c.now + daysBetween(s.date, c.date) * DAY;
  return { ...c, date: s.date, now, settings: daySettings(c.settings, c.days, s.date) };
}
const blank = (c: Ctx, dir: Session['dir']): Session =>
  ({ date: c.date, dir, option: null, missed: [], startedAt: c.now, seat: null, sameTrain: null, needChoice: null, done: false });
export const see = (s: Session, c: Ctx) => { const e = evaluate(s.option!, c.live, c.tt, c.date, c.now, c.settings, c.days); return { e, p: phase(s, e, c.now, c.settings) }; };

/**
 * Morning session. followRoutine (default: true on days the schedule is on by itself or by the calendar) = he follows the usual plan even if the app was
 * closed until now, so opening it at 7:50 shows him on the 7:43. Pass false to plan from this minute, starting at home.
 */
export function startOffice(ctx: Ctx & { followRoutine?: boolean }): Session {
  const { followRoutine = isOnDay(ctx.date, null, ctx.days), ...rest } = ctx, c: Ctx = { ...rest, settings: daySettings(rest.settings, rest.days, rest.date) };
  const s = blank(c, 'office'), usual = usualPlan(c), lead = c.settings.leaveLeadMin;
  if (usual && followRoutine) {
    const on: Session = { ...s, option: usual, startedAt: usual.legs[0]!.dep - lead };
    return see(on, c).p === 'done' ? { ...on, done: true } : on;
  }
  const ready = c.now + c.settings.homeWalkMin;
  const o = usual && usual.legs[0]!.dep >= ready ? usual
    : bestMorning(morningOptions({ ...c, from: 'KLMG', at: ready }), c.settings);
  return o ? { ...s, option: o, startedAt: Math.max(c.now, o.legs[0]!.dep - lead), chosenAt: c.now } : { ...s, needChoice: 'missed', from: 'KLMG', walk: c.settings.homeWalkMin };
}

/** He tapped "I'm leaving", or with `here` "I'm at Digha Gaon". option is null until chooseOption(). */
export function startHome(c: Ctx, here = false): Session { return here ? { ...blank(c, 'home'), here } : blank(c, 'home'); }

/** He is in this train now. */
export function startAboard(c: Ctx, option: Option, told: string | null): Session {
  const l = option.legs[0]!, d = evaluate(option, c.live, c.tt, c.date, c.now, c.settings, c.days).legs[0]!.delay;
  // A train that still stands at its first station: he sits in it already.
  return chooseOption({ ...blank(c, option.dir), here: true, said: [`at:${l.from}`, ...(l.dep + d <= c.now || l.startsHere ? [`on:${l.tripId}`] : [])], ...(told ? { told } : {}) }, option, c.now);
}

/** One of his answers on the way. The same answer twice changes nothing. */
export function say(s: Session, what: string): Session { return s.said?.includes(what) ? s : { ...s, said: [...(s.said ?? []), what] }; }

/** He picked a way. Picking the plan he already has keeps it, even when the change looks too short. */
export function chooseOption(s: Session, option: Option, now?: number): Session {
  const { from: _from, fromAt: _at, keep: _keep, walk: _walk, ...rest } = s;
  const { expected: _expected, ...clean } = option;
  const next: Session = { ...rest, option: clean, needChoice: null, done: false, way: true };
  if (s.option?.id === option.id) { if (s.needChoice === 'late') next.keep = option.id; return next; }
  if (now != null) next.chosenAt = now;
  // Another long train: the seat answers belong to the old one.
  if (s.option && lastLeg(s.option).tripId !== lastLeg(option).tripId) forget(next);
  return next;
}
/** What he told about the long train belongs to that train only. */
export function forget(s: Session) { s.seat = null; delete s.lost; s.sameTrain = null; delete s.crowd; delete s.seatAt; delete s.seatT; delete s.seatTap; delete s.out; delete s.became; delete s.pf; delete s.pfAsked; delete s.seatOk; delete s.downs; }
export const lastLeg = (o: Option): Leg => o.legs[o.legs.length - 1]!;

/** which leg he means with "Missed it" */
function missedIndex(s: Session, c: Ctx): number {
  const { p } = see(s, c);
  return p === 'walk' || p === 'done' ? -1 : p === 'change' || p === 'ride2' ? s.option!.legs.length - 1 : 0;
}
/** the first minute that counts after missing this train: he may tap before it has left */
const after = (leg: { dep: number }, now: number) => (now > leg.dep ? now : leg.dep + 1);
/** the same, but not before he has walked from the office */
const earliest = (s: Session, c: Ctx, leg: Leg) => Math.max(after(leg, c.now), s.dir === 'home' && leg.from === 'DIGH' && !atDigha(s, c) ? s.startedAt + c.settings.digToOfficeMin + 3 : 0);

/** The new way when it needs no question: same seat routine as before (rule 4), or the only trains there are. */
function autoWay(s: Session, old: Option, from: StationCode, at: number, c: Ctx): Option | null {
  if (s.dir === 'office') return bestMorning(morningOptions({ ...c, from, at, exclude: s.missed }), c.settings);
  const { seat, direct } = eveningOptions({ ...c, leftAt: s.startedAt, at, from, exclude: s.missed });
  // On the way only the next train home is left. There is nothing to choose.
  if (from !== 'DIGH' && from !== 'TNA') return direct;
  return seat && (from === 'TNA' || (old.kind === 'seat' && lastLeg(seat).tripId === lastLeg(old).tripId)) ? seat : null;
}

/** "Missed it". Goes on with the next train by itself when that keeps the seat plan, else needChoice='missed' and option=null. */
export function missedCurrent(s: Session, ctx: Ctx): Session {
  if (!s.option || s.done || s.stuck) return s;
  const c = clock(s, ctx), i = missedIndex(s, c);
  if (i < 0) return s;
  const leg = s.option.legs[i]!;
  const next: Session = {
    ...s, needChoice: null, sameTrain: null, seat: null,
    missed: [...new Set([...s.missed, leg.tripId])],
    missedLegs: [...(s.missedLegs ?? []), { tripId: leg.tripId, dep: leg.dep, from: leg.from }],
  };
  forget(next);
  delete next.keep;
  const o = autoWay(next, s.option, leg.from, earliest(s, c, leg), c);
  return o ? chooseOption(next, o, c.now) : { ...next, option: null, needChoice: 'missed', from: leg.from };
}

/** False while he still walks from the office: then eveningOptions counts from the time he left. */
const atDigha = (s: Session, c: Ctx) => !!s.here || !!s.said?.includes('at:DIGH') || c.now > s.startedAt + c.settings.digToOfficeMin + 3;

/** Where he can take a train next and from which minute, by what he said, missed and by the clock. Null when he sits in his last train. */
export function whereNow(s: Session | null, dir: Session['dir'], ctx: Ctx): { from: StationCode; at: number; c: Ctx } | null {
  const w = placeFrom(s ?? blank(ctx, dir), ctx, !s);
  // Still at home: he can not be at the station before he has walked there.
  if (w && s && dir === 'office' && w.from === 'KLMG' && s.option && !s.here && !s.missedLegs?.length && !s.said?.length) return { ...w, at: w.c.now + w.c.settings.homeWalkMin };
  return w && { ...w, at: w.at ?? (s ?? { startedAt: ctx.now }).startedAt + w.c.settings.digToOfficeMin + PLATFORM_MIN };
}
/** `at` undefined: he still walks from the office, then eveningOptions counts from the time he left. */
function placeFrom(s: Session, ctx: Ctx, atHome = false): { from: StationCode; at: number | undefined; c: Ctx } | null {
  if (s.done) return null;
  const c = clock(s, ctx);
  let from: StationCode, at: number | undefined = c.now;
  const m = s.missedLegs?.[s.missedLegs.length - 1];
  if (s.option) {
    const { e, p } = see(s, c), legs = s.option.legs;
    if (p === 'ride2' || p === 'walk' || p === 'done') return null;
    from = p === 'ride1' || p === 'change' ? legs[1]!.from : legs[0]!.from;
    const leave = leaveTime(s, s.option, c.settings), there = hasSaid(s, `at:${legs[0]!.from}`) || hasSaid(s, `on:${legs[0]!.tripId}`);
    if (s.dir === 'office' && leave != null && !there) at = Math.max(at, (s.leftAt ?? Math.min(leave, c.now)) + c.settings.homeWalkMin); // still walking to the station
    if (s.dir === 'home' && leave != null && !atDigha(s, c)) at = undefined;
    if (at != null && m?.from === from) at = Math.max(at, after(m, c.now)); // he knew he would not make that one, so nothing earlier either
    if (p === 'ride1') at = e.legs[0]!.arr + Math.max(5, c.settings.changeMin); // he still has to walk to the other platform
  } else {
    from = s.from ?? (s.dir === 'office' ? 'KLMG' : 'DIGH');
    if (m && m.from === from) at = after(m, c.now);
    else if (s.walk || atHome) at = s.dir === 'office' ? c.now + (s.walk ?? c.settings.homeWalkMin) : undefined;
    else if (s.dir === 'home' && from === 'DIGH' && !atDigha(s, c)) at = undefined;
    if (at != null && s.fromAt) at = Math.max(at, s.fromAt);
  }
  return { from, at, c };
}

/** What to list on the choose screen, best first. Knows at which station he is and what he missed. */
export function choicesFor(s: Session, ctx: Ctx): Option[] { const w = placeFrom(s, ctx); return w ? waysFrom(s, w.from, w.at, w.c) : []; }

function waysFrom(s: Session, from: StationCode, at: number | undefined, c: Ctx): Option[] {
  const list = byRule(s, from, at, c), base = s.dir === 'office' ? 'KLMG' : 'DIGH';
  if (list.length || from === base) return list;
  // Somewhere on the way and no train goes there directly: with changes, whatever is first.
  const o = finder({ ...c, exclude: s.missed }, c.now).fastest(s.dir, from, s.dir === 'office' ? 'DIGH' : 'KLMG', at ?? c.now, Math.max(5, c.settings.changeMin));
  return o ? [o] : [];
}
function byRule(s: Session, from: StationCode, at: number | undefined, c: Ctx): Option[] {
  if (s.dir === 'office') return morningOptions({ ...c, from, at: at ?? c.now, exclude: s.missed });
  const r = eveningOptions({ ...c, leftAt: s.startedAt, at, from, exclude: s.missed });
  const slow = r.seat && r.direct && reachOf(r.seat) - reachOf(r.direct) > SEAT_HOME_MAX;
  return [...(slow ? [r.direct, r.seat] : [r.seat, r.direct]), ...[...r.more, ...r.via.map((x) => x.option)].sort((x, y) => x.legs[0]!.dep - y.legs[0]!.dep)].filter((o): o is Option => !!o);
}

/** "If you miss it": the next one or two ways, by departure. Empty when he is not waiting for a train. */
export function ifMissed(s: Session, ctx: Ctx): Option[] {
  if (!s.option || s.done) return [];
  const c = clock(s, ctx), { p } = see(s, c);
  // On the first train the next worry is the second one.
  const i = p === 'before' || p === 'board1' ? 0 : p === 'ride1' || p === 'change' ? s.option.legs.length - 1 : -1;
  if (i < 0) return [];
  const leg = s.option.legs[i]!, gone: Session = { ...s, missed: [...s.missed, leg.tripId] };
  const next = (x: Session, at: number) => { // the next train of every kind, on time ones first, then by departure
    const kinds = new Set<string>(), late = (o: Option) => (s.dir === 'office' ? lateTier(o, c.settings) : 0);
    return waysFrom(x, leg.from, at, c).filter((o) => !kinds.has(o.kind) && kinds.add(o.kind))
      .sort((a, b) => late(a) - late(b) || a.legs[0]!.dep - b.legs[0]!.dep);
  };
  const at = earliest(s, c, leg), auto = autoWay(gone, s.option, leg.from, at, c);
  if (!auto) return next(gone, at).slice(0, 2).sort((a, b) => a.legs[0]!.dep - b.legs[0]!.dep);
  // This one becomes the plan by itself. After it: what is left when he misses that too.
  const first = auto.legs[0]!;
  return [auto, ...next({ ...gone, missed: [...gone.missed, first.tripId] }, after(first, c.now)).slice(0, 1)];
}

/** The plan with the times of the timetable and settings we have now. gone = index of a train that is not in it (today) any more. */
function refresh(o: Option, c: Ctx): { option: Option; gone: number } {
  let gone = -1, changed = false;
  const legs = o.legs.map((l, i) => {
    const run = findRun(c.tt, c.date, l.tripId, l.from, l.dep);
    if (!run || run.hidden || !serves(run, l.from, l.to)) { if (gone < 0) gone = i; return l; }
    const now = legOf(run, l.from, l.to);
    if (JSON.stringify(now) === JSON.stringify(l)) return l;
    changed = true;
    return now;
  });
  const reachStation = legs[legs.length - 1]!.arr;
  const reachPlace = reachStation + (o.dir === 'office' ? c.settings.digToOfficeMin : c.settings.homeWalkMin);
  if (!changed && reachPlace === o.reachPlace) return { option: o, gone };
  return {
    gone, option: {
      ...o, legs, changeMins: legs.slice(1).map((l, i) => l.dep - legs[i]!.arr), reachStation, reachPlace,
      lateMin: o.dir === 'office' ? Math.max(0, reachPlace - c.settings.officeBy) : 0,
    },
  };
}

const said = (s: Session, what: 'on' | 'off', i: number) => !!s.option?.legs[i] && hasSaid(s, `${what}:${s.option.legs[i]!.tripId}`);
const delaysSeen = (s: Session, option: Option, legs: Evaluation['legs']): Record<string, number> | null => {
  const delays = { ...s.delays };
  option.legs.forEach((l, i) => { const x = legs[i]!; if (x.source !== 'none') delays[l.tripId] = x.delay; });
  return JSON.stringify(delays) === JSON.stringify(s.delays ?? {}) ? null : delays;
};
/** The way back follows the clock and the delays. When its first train leaves and he has said nothing, he is taken to be out of the old one. */
function whileStuck(s: Session, c: Ctx): Session {
  const st = s.stuck!, first = st.option?.legs[0];
  if (c.now >= (first ? first.dep : st.arr + 30)) return out(s, c);
  const now = wayBack(s, st.tripId, st.at, c) ?? st, delays = delaysSeen(s, s.option!, see(s, c).e.legs), same = JSON.stringify(now) === JSON.stringify(st);
  return same && !delays ? s : { ...s, ...(same ? {} : { stuck: now }), ...(delays ? { delays } : {}) };
}
function nextOfThree(s: Session): Session {
  const [a, ...legs] = s.option!.legs as [Leg, ...Leg[]], o = s.option!;
  return {
    ...s, here: true, before: { ...(s.before ?? { kind: o.kind }), legs: [...(s.before?.legs ?? []), a] },
    option: { ...o, id: `${o.dir}-${o.kind}-${legs.map((l) => l.tripId).join('-')}`, legs, changes: legs.length - 1, changeMins: o.changeMins.slice(1) },
  };
}
/**
 * He is out of the train at a station that was not planned (missed stop, train ended early). Plans on from there with `o`, and
 * keeps the train he was in for the record, with what he told about it when it was the long one.
 */
export function planFrom(s: Session, i: number, at: StationCode, arr: number, o: Option | null, c: Ctx, fromAt = arr): Session {
  const old = s.option!, leg: Leg = { ...old.legs[i]!, to: at, arr }, long = i === old.legs.length - 1;
  const next: Session = {
    ...s, needChoice: null, here: true, missed: [...new Set([...s.missed, leg.tripId])],
    before: s.before?.main ? { ...s.before, legs: [...s.before.legs, ...old.legs.slice(0, i), leg] } : {
      legs: [...(s.before?.legs ?? []), ...old.legs.slice(0, i), leg], kind: s.before?.kind ?? old.kind,
      ...(long ? { main: old.legs[i]!, kind: old.kind, seat: s.seat, sameTrain: s.sameTrain, notes: tripNotes(s, old.legs[i]!, s.delays?.[leg.tripId] ?? 0) } : {}),
    },
  };
  delete next.stuck; delete next.keep; delete next.told; delete next.pfNow;
  next.seat = null; next.sameTrain = null; forget(next);
  if (o) return { ...chooseOption(next, o, c.now), said: [...new Set([...(s.said ?? []), `off:${leg.tripId}`])] };
  return { ...next, option: null, needChoice: 'missed', from: at, fromAt, chosenAt: c.now };
}
/** "I'm out at Thane": the way back becomes the plan. */
export function out(s: Session, c: Ctx): Session {
  const st = s.stuck, i = s.option?.legs.findIndex((l) => l.tripId === st?.tripId) ?? -1;
  return st && i >= 0 ? planFrom(s, i, st.next, st.arr, st.option, c) : s;
}

/**
 * Call every minute, after every live round and after a timetable update. Marks the trip done, asks him to choose when a
 * change does not hold ('late', cleared by itself when the delay shrinks) or a train is not in the timetable any more
 * ('gone'). Never switches trains by itself. Returns the same object when nothing changed.
 */
export function tick(s: Session, ctx: Ctx): Session {
  if (s.done) return s;
  if (!s.option) return daysBetween(s.date, ctx.date) > 0 && ctx.now > 240 ? { ...s, done: true, needChoice: null } : s;
  const c = clock(s, ctx);
  if (s.stuck) return whileStuck(s, c);
  // A way with three trains: the first one is behind him, so from now on it is a way with two.
  if (s.option.legs.length > 2 && see(s, c).p === 'change') return tick(nextOfThree(s), ctx);
  let { option, gone } = refresh(s.option, c);
  // The morning update moved or removed his usual trains while he is still at home and has picked nothing himself:
  // take the best plan of the new timetable, not the old train numbers.
  if ((gone >= 0 || option !== s.option) && s.dir === 'office' && s.chosenAt == null && !s.missed.length && see(s, c).p === 'before') {
    const fresh = usualPlan(c);
    if (fresh && fresh.legs[0]!.dep >= c.now + c.settings.homeWalkMin) { option = fresh.id === option.id ? option : fresh; gone = -1; }
  }
  const cur = option === s.option ? s : { ...s, option };
  const { e, p } = see(cur, c);
  // He wanted to go quicker, and now that train is too early or too late: his own train brings him there, so he stays in it.
  const own = (p === 'ride1' || p === 'change') && fallBack(cur, e.broken || gone === 1);
  if (own) return tick(own, ctx);
  const patch: Partial<Session> = {};
  // Out of that train, or in the other one: no way back to the old plan.
  if (s.stay && (p === 'walk' || p === 'done' || said(s, 'off', 0) || said(s, 'on', 1))) patch.stay = undefined;
  if (s.lost && (p === 'walk' || p === 'done')) patch.lost = undefined;

  const delays = delaysSeen(s, option, e.legs);
  if (delays) patch.delays = delays;

  const goneAhead = gone >= 0 && (p === 'before' || p === 'board1' || (gone === 1 && (p === 'ride1' || p === 'change')));
  const waiting = p === 'before' || p === 'board1' || p === 'ride1' || p === 'change';
  let need = s.needChoice;
  if (p === 'done') { patch.done = true; need = null; }
  else if (goneAhead) need = 'gone';
  else if (waiting) need = e.broken && s.keep !== option.id ? 'late' : null;
  else if (p === 'ride2' && need === 'late' && e.legs.length > 1 && e.legs[0]!.arr > e.legs[1]!.dep) {
    // He came in after the second train had left and has not chosen yet: he is at that station now.
    const l = option.legs[1]!;
    return {
      ...cur, ...patch, option: null, needChoice: 'missed', from: l.from, missed: [...new Set([...s.missed, l.tripId])],
      missedLegs: [...(s.missedLegs ?? []), { tripId: l.tripId, dep: l.dep, from: l.from }],
    };
  } else need = null;
  if (need !== s.needChoice) patch.needChoice = need;
  return cur === s && !Object.keys(patch).length ? s : { ...cur, ...patch };
}

export function setSeat(s: Session, seat: Session['seat']): Session { return { ...s, seat }; }
export function setSameTrain(s: Session, sameTrain: Session['sameTrain']): Session { return { ...s, sameTrain }; }

/** What he told about his long train. */
function tripNotes(s: Session, main: Leg, delay: number): TripNotes {
  const notes: TripNotes = {};
  if (s.crowd?.length) notes.crowd = s.crowd;
  if (s.seat === 'seat' && s.seatAt) { notes.seatAt = s.seatAt; notes.stood = s.seatAt === main.from ? 0 : Math.max(0, Math.min((s.seatT ?? main.dep) - main.dep - delay, main.arr - main.dep)); }
  if (s.seat === 'standing') notes.stood = main.arr - main.dep;
  if (s.out) notes.out = s.out;
  if (s.became) notes.became = s.became;
  if (s.pf) notes.pf = s.pf;
  if (s.downs?.length) notes.downs = s.downs;
  return notes;
}
/**
 * Row for the Trips screen. Uses the last delay seen when the live report is already gone. After a missed stop it is still one trip:
 * the long train he was in, all trains he took, and the time he was really there.
 */
export function recordFrom(s: Session, evaluation: Evaluation): TripRecord {
  const o = s.option, last = o ? lastLeg(o) : null, b = s.before, main = b?.main ?? last, e = evaluation.legs[evaluation.legs.length - 1];
  const lastDelay = e && e.source !== 'none' ? e.delay : (last && s.delays?.[last.tripId]) ?? 0;
  const delay = b?.main ? s.delays?.[b.main.tripId] ?? 0 : lastDelay;
  const notes: TripNotes = b?.main ? { ...b.notes, ...(s.downs?.length ? { downs: s.downs } : {}) } : main ? tripNotes(s, main, delay) : {};
  if (s.overshot) { notes.overshot = s.overshot.at; notes.out = 'stuck'; }
  const kind: OptionKind = b?.kind ?? o?.kind ?? 'direct';
  return {
    id: `${s.date}-${s.dir}`, date: s.date, dir: s.dir, kind,
    trains: [...(b?.legs ?? []), ...(o?.legs ?? [])].map((l) => ({ tripId: l.tripId, dep: l.dep, from: l.from })),
    mainDep: main?.dep ?? 0, mainFrom: main?.from ?? '',
    reachedAt: o ? o.reachPlace + lastDelay : evaluation.reachPlace, delayMin: delay,
    seat: b?.main ? b.seat ?? null : s.seat, sameTrain: b?.main ? b.sameTrain ?? null : s.sameTrain, ...notesOf({ ...notes }),
  };
}
