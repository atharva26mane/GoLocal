/** What Android watches while the app is closed. */
import type { Days, Option, Session, Settings, Timetable, WatchDay, WatchLeg, WatchPlan, WatchWeek } from './types.ts';
import type { WeekArgs } from './params.ts';
import { healthText } from './health.ts';
import { holidayOn, isOnDay } from './holidays.ts';
import { dayName, passText } from './messages.ts';
import { lineSample } from './news.ts';
import { usualPlan } from './options.ts';
import { findRun } from './runs.ts';
import { ifMissed } from './session.ts';
import { stuckText, wayBack } from './stuck.ts';
import { neighbours } from './signs.ts';
import { asksBoard, boardGuess, boardText } from './board.ts';
import { stationName } from './stations.ts';
import { addDays, daysBetween, fmt, isWorkday, weekday } from './time.ts';

const sameTrains = (a: Option, b: Option | null) => !!b && a.legs.map((l) => l.tripId + l.from).join() === b.legs.map((l) => l.tripId + l.from).join();

/**
 * date null = the usual morning, every day the schedule is on. A dated plan is only for today: the way home, or another
 * way to office than usual. A dated plan without legs means "no alerts from now on today": he is still choosing, or he
 * is in office already, so the trains of the usual plan are none of his business any more.
 * legs of the usual morning are empty only when the timetable has no way to office at all.
 */
export function watchPlanFor(session: Session | null, tt: Timetable, date: string, settings: Settings): WatchPlan {
  const workday = isWorkday(date) ? date : addDays(date, weekday(date) === 6 ? 2 : 1);
  const usual = usualPlan({ tt, date: workday, settings });
  const own = session && !session.done && session.option?.legs.length ? session.option : null;
  const quiet = !!session && !own && (!session.done || session.dir === 'office');
  const dated = quiet || (!!own && !(session!.dir === 'office' && sameTrains(own, usual)));
  const legs = quiet ? [] : (dated ? own : usual)?.legs ?? [], home = dated && session!.dir === 'home';
  return {
    v: 1, dir: home ? 'home' : 'office', date: dated ? session!.date : null,
    legs: legs.map(({ tripId, line, from, to, dep, arr }) => ({ tripId, line, from, to, dep, arr })),
    changeMin: settings.changeMin, lateAlertMin: settings.lateAlertMin, leaveLeadMin: settings.leaveLeadMin,
    alerts: settings.alerts, vibrate: settings.vibrate,
    walkEndMin: home ? settings.homeWalkMin : settings.digToOfficeMin, endName: home ? 'home' : 'office',
  };
}

/* ---------- V2: today and the next days ---------- */
const AHEAD = 9;
/** the way home is watched at most this long after "I'm leaving" */
const EVENING_MAX = 150;
/** minutes before a train leaves his station when its neighbours are looked for */
const NEAR_BEFORE = 10;
/** how long the leave alert speaks about a pass that has ended */
const PASS_ENDED_DAYS = 3;

function watchLeg(l: Option['legs'][number], tt: Timetable, date: string): WatchLeg {
  const run = findRun(tt, date, l.tripId, l.from, l.dep);
  return {
    tripId: l.tripId, line: l.line, from: l.from, to: l.to, dep: l.dep, arr: l.arr,
    runStart: run?.startsAt ? run.stops[0]!.dep : null, startsHere: l.startsHere, terminus: l.terminus, near: neighbours(l, tt, date, l.dep - NEAR_BEFORE),
  };
}
const NO_TRAINS = { legs: [], next: null, sample: [], leaveAt: null, windowFrom: 0, windowUntil: 0, reachPlace: 0 };
const blankSession = (option: Option, date: string, startedAt: number): Session =>
  ({ date, dir: 'office', option, missed: [], startedAt, seat: null, sameTrain: null, needChoice: null, done: false });

/** The part of a day that depends on the way to office. `chosen`: the running trip, when he is not on the usual plan. */
function morningOf(o: Option, tt: Timetable, date: string, base: Settings, days: Days | undefined, chosen?: Session): Pick<WatchDay, 'legs' | 'next' | 'sample' | 'leaveAt' | 'windowFrom' | 'windowUntil' | 'reachPlace'> {
  const first = o.legs[0]!, last = o.legs[o.legs.length - 1]!, lead = first.dep - base.leaveLeadMin;
  // After a missed train he is at the station, except when he said so before he had to leave home.
  const home = first.from === 'KLMG' && !(chosen?.missedLegs?.length && (chosen.chosenAt ?? 0) > chosen.startedAt);
  const from = Math.min(lead, first.dep - base.wakeBeforeMin);
  const s: Session = { ...(chosen ?? blankSession(o, date, lead)), needChoice: null, done: false };
  const next = home ? ifMissed(s, { tt, date, now: Math.min(lead, first.dep - 1), settings: base, days })[0]?.legs[0] : undefined;
  return {
    legs: o.legs.map((l) => watchLeg(l, tt, date)), next: next ? { dep: next.dep, to: next.to } : null, sample: lineSample(tt, date, from),
    leaveAt: home ? lead : null, windowFrom: from,
    // The hard end. With an office time so late that the trains go after it, it ends half an hour after he should be there.
    windowUntil: last.dep < base.morningUntil && (chosen || last.arr < base.morningUntil) ? base.morningUntil : last.arr + 30,
    reachPlace: o.reachPlace,
  };
}

function offText(date: string, days: Days | undefined): string {
  const kind = days?.[date]?.kind;
  return kind === 'holiday' ? 'Holiday' : kind === 'leave' || kind === 'work' || isWorkday(date) ? 'Leave today' : `${dayName(date)}, off by itself`;
}

function plainDay(a: WeekArgs, date: string | null, on: string): WatchDay {
  const days = date ? a.days : undefined, o = usualPlan({ tt: a.tt, date: on, settings: a.settings, days });
  return { date, on: true, dir: 'office', ...(o ? morningOf(o, a.tt, on, a.settings, days) : NO_TRAINS), extra: [], holiday: null, board: boardOf(o, on, a), down: o ? downOf(blankSession(o, on, 0), on, a) : null, hops: o ? hopsOf(blankSession(o, on, 0), on, a) : [], ask: !!o, offText: null };
}

/** The alert for the minute his short train comes in: where can it go now? */
const boardOf = (o: Option | null, date: string, a: WeekArgs): string | null =>
  (o && asksBoard(o) ? boardText(boardGuess({ tt: a.tt, date, option: o, arr: o.legs[0]!.arr, days: a.boards ?? [] }), date) : null);

/** "Get down": the station, his bag, and where he ends up when he can not get out. By the timetable, Android knows the delay. */
function downOf(s: Session, date: string, a: WeekArgs): WatchDay['down'] {
  const last = s.option!.legs.at(-1)!, b = wayBack(s, last.tripId, last.to, { tt: a.tt, date, now: 0, settings: a.settings, days: a.days });
  return { station: last.to, bag: !!s.bag?.up && s.bag.trip === last.tripId, stuck: b && stuckText(b) };
}
/** "Change at Nerul": every train of the plan that he leaves for another one, except at Panvel and Thane, where he reads the board first. */
function hopsOf(s: Session, date: string, a: WeekArgs): NonNullable<WatchDay['hops']> {
  const o = s.option!, stay = s.stay?.option;
  return o.legs.slice(0, -1).flatMap((l, i) => {
    if (o.legs[i + 1]!.from !== l.to || l.to === 'PNVL' || l.to === 'TNA' || s.said?.includes(`off:${l.tripId}`)) return [];
    const b = stay ? null : wayBack(s, l.tripId, l.to, { tt: a.tt, date, now: 0, settings: a.settings, days: a.days });
    return [{ tripId: l.tripId, stuck: stay ? stayText(stay) : b && stuckText(b), stay: i === 0 && stay ? stayText(stay) : null, stayArr: i === 0 && stay?.legs.length === 1 ? stay.legs[0]!.arr : null }];
  });
}
const stayText = (o: Option): string => { const z = o.legs.at(-1)!; return o.legs.length > 1 ? `Stay in this train to ${stationName(o.legs[0]!.to)}, as before. Then open GoLocal.` : `Stay in this train. It reaches ${stationName(z.to)} too, ${fmt(z.arr)} by the timetable.`; };

const bases = new WeakMap<Timetable, { key: string; days: WatchDay[]; routine: WatchDay }>();
/** The days as they are without a running trip and without the switch of today. Worked out again only when something changes. */
function baseOf(a: WeekArgs) {
  const key = JSON.stringify([a.date, a.settings, a.days ?? {}, a.asked ?? {}, a.boards ?? []]);
  const old = bases.get(a.tt);
  if (old?.key === key) return old;
  const list: WatchDay[] = [];
  for (let i = 0; i <= AHEAD; i++) {
    const date = addDays(a.date, i), d = plainDay(a, date, date), holiday = holidayOn(date)?.name ?? null, pass = passText(a.settings.passUntil, date);
    if (holiday && !a.days?.[date] && !a.asked?.[date]) d.extra.push(`Today is ${holiday}.`);
    if (pass && daysBetween(a.settings.passUntil, date) <= PASS_ENDED_DAYS) d.extra.push(pass);
    d.on = isOnDay(date, null, a.days);
    list.push({ ...d, holiday });
  }
  let usual = a.date;
  while (!isWorkday(usual) || holidayOn(usual)) usual = addDays(usual, 1);
  const out = { key, days: list, routine: plainDay(a, null, usual) };
  bases.set(a.tt, out);
  return out;
}

let lastTrip: { session: Session; base: WatchDay; settings: Settings; day: WatchDay } | null = null;
/** Today while a trip is running: his trains, or none when he is still choosing or already there. */
function withTrip(base: WatchDay, session: Session, a: WeekArgs): WatchDay {
  if (lastTrip?.session === session && lastTrip.base === base && lastTrip.settings === a.settings) return lastTrip.day;
  const o = session.done ? null : session.option, date = session.date;
  let day: WatchDay;
  if (!o?.legs.length) day = { ...base, dir: session.dir, ...NO_TRAINS, board: null, down: null, hops: [], ask: false };
  else if (session.dir === 'office') day = { ...base, ...morningOf(o, a.tt, date, a.settings, a.days, session) };
  else day = {
    ...base, dir: 'home', legs: o.legs.map((l) => watchLeg(l, a.tt, date)), next: null, sample: lineSample(a.tt, date, session.startedAt), leaveAt: null,
    windowFrom: session.startedAt, windowUntil: session.startedAt + EVENING_MAX, reachPlace: o.reachPlace,
  };
  // He has read the board already.
  const main = o?.legs[1];
  if (main) day.board = session.sameTrain || session.said?.includes(`on:${main.tripId}`) ? null : boardOf(o, date, a);
  else day.board = null;
  if (o?.legs.length) {
    // He is out, or he told that he could not: no more "Get down" for this train.
    const last = o.legs.at(-1)!.tripId, out = !!session.said?.some((x) => x === 'there' || x === `off:${last}`) || session.stuck?.tripId === last;
    day.down = out ? null : downOf(session, date, a); day.hops = hopsOf(session, date, a);
    if (o.gap != null) day.gap = o.gap;
    // Also in the first train, when he changes on the way.
    if (session.bag?.up && o.legs.some((l) => l.tripId === session.bag!.trip)) day.bag = session.bag.trip;
    day.ask = !session.out && !session.downs;
    const said = [...(session.said ?? []), ...(session.seat === 'seat' ? [`seat:${last}`] : [])];
    // Also when it is empty: so Android learns that he took his only answer back.
    day.said = said;
  }
  lastTrip = { session, base, settings: a.settings, day };
  return day;
}

/**
 * Today and the next 9 days for Android, and the usual morning for all days after them. Days that are off keep their
 * trains (on: false), so the switch on the widget works while the app is closed. windowUntil is the hard end: Android
 * sleeps earlier when the last train is over. Asked every minute; changes only when the plan does.
 */
export function watchWeek(a: WeekArgs): WatchWeek {
  const s = a.settings, base = baseOf(a), trip = a.session?.date === a.date ? a.session : null;
  let warned = !a.health || !healthText(a.health, a.date);
  const days = base.days.map((d, i): WatchDay => {
    let x = i === 0 && trip ? withTrip(d, trip, a) : d;
    const on = isOnDay(d.date!, a.today, a.days);
    x = { ...x, on, offText: on ? null : offText(d.date!, a.days) };
    if (!warned && on && x.leaveAt != null && (i > 0 || a.now <= x.leaveAt)) { warned = true; x.extra = [...x.extra, 'Live status is not working.']; }
    return x;
  });
  return {
    v: 2, days, routine: base.routine, changeMin: s.changeMin, lateAlertMin: s.lateAlertMin, leaveLeadMin: s.leaveLeadMin, lastCallMin: s.lastCallMin,
    alerts: s.alerts, vibrate: s.vibrate, lockStep: s.lockStep, location: s.location, walkEndMin: { office: s.digToOfficeMin, home: s.homeWalkMin },
    sounds: s.sounds, downLead: s.downLead,
  };
}
