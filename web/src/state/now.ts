/** Taps and answers of the new trip screens. Each one buzzes, saves and can be undone like the older ones in actions.ts. */
import {
  boardGuess, chooseOption, couldNot, endsEarly, fmt, legFor, legNow, missedCurrent, outAt, quicker, rideStops, say as sayTo, screenOf, seatOrSoon, seatPattern, stationName, stayOn, takeSwitch, waysNow, withAC,
  type Answer, type Dir, type LiveMap, type Now, type Option, type Quicker, type SeatOrSoon, type SeatPattern, type Settings, type StationCode, type Switch, type Timetable, type TripRecord, type Way,
} from '../core/index.ts';
import { native, save } from '../bridge.ts';
import { boardSays, buzz, change, leftHome, quietly, setSetting, snack, tell, tellOut, tellPlatform, told } from './actions.ts';
import { readAnswers } from './saved.ts';
import { boardsOf, clockOf, commit, ctxOf, getState, isOn, prefs, stationNow, tripOf, type Session, type State, type Trip } from './store.ts';

/* ---------- what the screens ask ---------- */
function memo<A extends unknown[], R>(fn: (...a: A) => R) {
  let last: A | null = null, out: R;
  return (...a: A): R => { if (!last || a.some((x, i) => x !== last![i])) { out = fn(...a); last = a; } return out; };
}
const stopsOf = memo((t: Trip, tt: Timetable, live: LiveMap, now: number, settings: Settings) => rideStops(t.option, t.ev, tt, live, now, legFor(t.session, t.ev, now, settings)));
export const nowOf = (s: State, t: Trip): Now => {
  const settings = prefs(s);
  return screenOf(t.session, t.ev, s.now, settings, stopsOf(t, s.tt, s.live, s.now, settings), t.session.seat === 'standing' ? patternOf(s, t) : null);
};
const ways = memo((session: Session | null, dir: Dir, live: LiveMap, tt: Timetable, date: string, now: number, settings: Settings, trips: TripRecord[]) => waysNow(session, dir, { tt, date, now, settings, live }, trips));
/** The ways from here. In the evening before a train is picked: from Digha Gaon. */
export const waysOf = (s: State): Way[] => {
  const x = s.session && !s.session.done ? s.session : null;
  return ways(x, x?.dir ?? (s.session?.dir === 'office' || s.now >= 660 ? 'home' : 'office'), s.live, s.tt, s.date, s.now, prefs(s), s.trips);
};
/** The long train he learns about: after a missed stop the one he was in, not the one that brings him back. */
const mainOf = (t: Trip) => t.session.before?.main ?? t.option.legs.at(-1)!;
const pattern = memo((trips: TripRecord[], tt: Timetable, date: string, settings: Settings, leg: ReturnType<typeof mainOf>, dir: Dir) =>
  seatPattern(trips, { dir, mainFrom: leg.from, mainDep: leg.dep, tripId: leg.tripId }, { tt, date, now: 0, settings }));
export const patternOf = (s: State, t: Trip): SeatPattern => pattern(s.trips, s.tt, s.date, prefs(s), mainOf(t), t.option.dir);
/** In the evening, while he picks. */
export const seatOrSoonOf = (s: State): SeatOrSoon | null => {
  const list = waysOf(s), of = (id: Way['id']) => list.find((w) => w.id === id)?.option ?? null, soon = of('direct');
  return soon?.dir === 'home' ? seatOrSoon(s.trips, soon, of('thane'), ctxOf(s)) : null;
};
/** "Ring earlier next time?" after a missed stop: the station two stops before his, and how long before. Null: nothing to ask. */
export const earlierOf = (s: State, t: Trip): { at: StationCode; min: number } | null => {
  const x = t.session, main = x.before?.main, stop = x.overshot;
  if (!main || stop?.at !== main.to || x.said?.includes('noring')) return null;
  const stops = rideStops({ ...t.option, legs: [main] }, { ...t.ev, legs: [{ dep: main.dep, arr: main.arr, delay: 0, source: 'none' }] }, s.tt, undefined, s.now, 0), at = stops[Math.max(1, stops.length - 3)];
  const min = at && Math.min(10, main.arr - at.time);
  return at && at.code !== main.to && min && min > s.settings.downLead[t.option.dir] ? { at: at.code, min } : null;
};
/** After a trip home (or to office) with a free answer: ask where people got down. */
export const asksDowns = (s: State, t: Trip): boolean => {
  const x = t.session, i = t.option.legs.at(-1)!;
  return x.downs === undefined && (!!x.out || !!x.overshot) && (x.done || !!x.said?.includes(`off:${i.tripId}`)) && !earlierOf(s, t) && patternOf(s, t).rows.length > 2;
};

/* ---------- what he taps ---------- */
/** The running trip with its screen, or nothing when the tap came too late. */
function here(): { s: State; x: Session; t: Trip; n: Now } | null {
  const s = getState(), t = tripOf(s);
  return s.session && t && isOn(s) ? { s, x: s.session, t, n: nowOf(s, t) } : null;
}
/** He takes one of the ways. In the evening, too, and again after a missed train. */
export function pickWay(o: Option): void {
  const s = getState();
  if (!s.session || s.session.done) return;
  buzz();
  change({ ...chooseOption(s.session, o, s.now), way: true }, `${fmt(o.legs[0]!.dep)} picked`);
  if (getState().page?.name === 'others') commit({ page: null });
}
export function atStation(): void { const h = here(); if (h) tell(`at:${h.t.option.legs[0]!.from}`, `At ${stationName(h.t.option.legs[0]!.from)}`); }
/** He is in this train (index of the leg). */
export function gotOn(leg: number): void {
  const h = here(), l = h?.t.option.legs[leg];
  if (!h || !l || h.x.done) return;
  if (leg === 0 && h.x.dir === 'office' && !h.x.leftHome && !h.s.test) native().leftHome();
  buzz();
  // The way he is on is the way he picked, also when he never looked at the others.
  change({ ...sayTo(h.x, `on:${l.tripId}`), way: true, ...(leg === 0 && h.x.dir === 'office' ? { leftHome: true } : {}) }, `In the ${fmt(l.dep)}`);
}
/** The board shows his train: he stays in his seat. */
export function boardIsMine(): void {
  const h = here(), z = h?.t.option.legs[1];
  if (h && z) boardSays(boardGuess({ tt: h.s.tt, date: h.s.date, option: h.t.option, arr: h.t.ev.legs[0]!.arr, days: boardsOf(h.s) }).options[0]!, z.from);
}
export function boardIsOther(): void { const h = here(), z = h?.t.option.legs[1]; if (z) boardSays(null, z.from); }
/** Null: he skips the question. */
export function platformWas(no: string | null): void {
  const h = here();
  if (!h) return;
  buzz();
  told({ ...h.x, pfAsked: true, ...(no ? { pf: no } : {}) });
}
/** Sitting at the first question means a seat from the start of this train. */
export function sits(): void { const h = here(); if (h) { buzz(); const l = h.t.option.legs.at(-1)!; told({ ...h.x, ...on(h), seat: 'seat', seatAt: l.from, seatT: l.dep }); } }
/** "Standing", and "Not yet" on the tip before the station where seats get free. */
export function stands(): void {
  const h = here();
  if (!h) return;
  buzz();
  const { seatAt: _a, seatT: _t, seatTap: _p, seatOk: _o, ...rest } = h.x;
  const x = { ...rest, ...on(h) };
  told({ ...(h.n.id === 'near' && h.n.nextStop ? sayTo(x, `near:${h.n.nextStop.code}`) : x), seat: 'standing' });
}
/** Whoever answers about his seat is in the train. */
const on = (h: { x: Session; t: Trip }): Pick<Session, 'said'> => { const id = `on:${h.t.option.legs.at(-1)!.tripId}`; return { said: h.x.said?.includes(id) ? h.x.said : [...(h.x.said ?? []), id] }; };
export function gotSeat(): void {
  const h = here();
  if (!h) return;
  buzz();
  const at = stationNow(h.s, h.t), { seatOk: _o, ...rest } = h.x;
  told({ ...rest, ...on(h), seat: 'seat', seatAt: at, seatT: h.s.now, seatTap: h.s.now }, `Seat at ${stationName(at)}`);
}
/** Corrects the station where he got the seat. The minutes he stood go with it. */
export function seatWasAt(code: StationCode): void {
  const h = here();
  if (!h || h.x.seat !== 'seat') return;
  buzz();
  const stop = rideStops(h.t.option, h.t.ev, h.s.tt, h.s.live, h.s.now, h.t.option.legs.length - 1).find((x) => x.code === code);
  told({ ...h.x, seatAt: code, ...(stop ? { seatT: stop.time } : {}) });
}
export function seatDone(): void { const h = here(); if (h) { buzz(); told({ ...h.x, seatOk: true }); } }
/** The bag in the train of this moment. True: on the rack. */
export const bagUp = (t: Trip, leg: number): boolean => { const b = t.session.bag; return !!b?.up && b.trip === t.option.legs[leg]?.tripId; };
export function bagIs(up: boolean): void {
  const h = here(), l = h?.t.option.legs[h.n.leg];
  if (h && l) { buzz(); told({ ...h.x, bag: { trip: l.tripId, up } }); }
}
/* ---------- "Go quicker" ---------- */
const quick = memo((session: Session, tt: Timetable, date: string, now: number, settings: Settings, live: LiveMap) => quicker(session, { tt, date, now, settings, live }));
/** Null when he sits in no train. */
export const quickerOf = (s: State): Quicker | null => (s.session && isOn(s) ? quick(s.session, s.tt, s.date, s.now, prefs(s), s.live) : null);
/** He gets down at that station and takes the other train. */
export function switchTo(x: Switch): void {
  const s = getState();
  if (!s.session || s.session.done) return;
  buzz();
  const next = takeSwitch(s.session, x, s.now);
  if (next === s.session) return;
  change(next, `Change at ${stationName(x.at)}`);
  commit({ page: null, tab: 'today', away: null });
}
export function stayIn(): void {
  const s = getState();
  if (!s.session?.stay) return;
  buzz();
  change(stayOn(s.session), 'You stay in this train');
  if (getState().page?.name === 'quicker') commit({ page: null, tab: 'today' });
}
/** Out of the train of this moment: at the change or at his station. */
export function gotDown(): void {
  const h = here(), l = h && h.t.option.legs[h.n.leg];
  if (!h || !l) return;
  buzz();
  told(sayTo(h.x, `off:${l.tripId}`), `Down at ${stationName(l.to)}`);
}
export function couldNotGetDown(): void {
  const h = here();
  if (!h) return;
  buzz();
  const next = couldNot(h.x, ctxOf(h.s));
  // The train ends there: nobody stays in, so he is at that station.
  if (next !== h.x) change(next, null); else gotDown();
}
export function outThere(): void { const h = here(); if (h?.x.stuck) { buzz(); change(outAt(h.x, ctxOf(h.s)), `Out at ${stationName(h.x.stuck.next)}`); } }
export function outWas(how: 'easy' | 'push'): void { tellOut(how); }
export function ringEarlier(yes: boolean): void {
  const h = here(), e = h && earlierOf(h.s, h.t);
  if (!h) return;
  buzz();
  if (yes && e) setSetting('downLead', { ...h.s.settings.downLead, [h.t.option.dir]: e.min });
  told(sayTo(getState().session!, 'noring'));
}
export function saveDowns(codes: StationCode[]): void { const h = here(); if (h) { buzz(); told({ ...h.x, downs: codes }); } }

/** Help: this train is an AC train (never offered again), its platform changed, it ends early at this station. */
export function isAC(leg: number): void {
  const h = here(), l = h?.t.option.legs[leg];
  if (!h || !l) return;
  buzz();
  const ac = [...new Set([...h.s.ac, l.tripId])], tt = withAC(h.s.tt, [l.tripId]), waits = leg === (h.t.phase === 'before' || h.t.phase === 'board1' ? 0 : h.t.phase === 'ride2' || h.t.phase === 'change' ? h.t.option.legs.length - 1 : -1);
  // He waits for it: like a train he missed. A later one: tick() sees that it is gone and asks.
  const free = waits && legNow(h.x, h.t.phase) !== leg;
  const session = free ? missedCurrent(h.x, { ...ctxOf(h.s), tt }) as Session : h.x;
  commit({ ac, tt, session, sheet: null, snack: snack(`The ${fmt(l.dep)} is an AC train. It is not shown any more`, h.s, ['session', 'ac', 'tt']) });
}
export function platformIsNow(no: string): void {
  const h = here(), l = h?.t.option.legs[h.n.leg];
  if (!h || !l) return;
  buzz();
  const long = h.n.leg === h.t.option.legs.length - 1;
  if (long && h.x.pf !== no) tellPlatform(no);
  told({ ...getState().session!, pfNow: { tripId: l.tripId, no } }, `Platform ${no}`);
}
export function endsAt(code: StationCode): void {
  const h = here();
  if (!h) return;
  buzz();
  const next = endsEarly(h.x, code, ctxOf(h.s));
  if (next !== h.x) change(next, `New plan from ${stationName(code)}`);
}

/* ---------- taps while the app was closed ---------- */
function apply(a: Answer) {
  const h = here(), legs = h?.t.option.legs ?? [], last = legs.length - 1;
  if (a.what === 'left') { if (getState().session?.dir === 'office') leftHome(); return; }
  if (!h) return;
  const i = a.tripId ? legs.findIndex((l) => l.tripId === a.tripId) : h.n.leg;
  // The plan has changed since then: the tap was about another train.
  if (i < 0) return;
  switch (a.what) {
    case 'on': gotOn(i); break;
    case 'off': if (!h.x.said?.includes(`off:${legs[i]!.tripId}`)) told(sayTo(h.x, `off:${legs[i]!.tripId}`)); break;
    case 'stuck': if (!h.x.said?.includes(`off:${legs[i]!.tripId}`)) { if (legNow(h.x, h.t.phase) !== i) told(sayTo(h.x, `on:${legs[i]!.tripId}`)); couldNotGetDown(); } break;
    case 'thane': if (last === 1 && !h.x.sameTrain) boardIsMine(); break;
    case 'elsewhere': if (last === 1 && !h.x.sameTrain) boardIsOther(); break;
    case 'seat': if (h.x.seat !== 'seat') gotSeat(); break;
    case 'easy': case 'push': outWas(a.what); break;
    case 'bag': told({ ...h.x, bag: { trip: legs[i]!.tripId, up: false } }); break;
  }
}
/**
 * Taps on notifications and on the widget while the app was closed (key 'answers'). Called at the start and on every resume, before the
 * clock moves on: every tap is put in at its own minute, so "I got a seat" knows the station. The list is emptied first, so never twice.
 */
export function applyAnswers(): void {
  const s = getState(), list = s.test ? [] : readAnswers();
  if (!list.length) return;
  save('answers', []);
  const { date, now } = clockOf(null), today = list.filter((a) => a.date === date && a.at <= now);
  if (today.length) quietly(() => {
    for (const a of today) try { commit({ date, now: a.at }); apply(a); } catch (e) { console.error(e); }
    commit({ snack: null, date, now });
  });
}
