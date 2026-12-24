/**
 * At Panvel (and Thane) the train he comes with goes on as another train. Which one is decided on the day, and no
 * timetable says it. The timetable does say what can leave after it came in, so the app names those two to four places
 * and asks him to read the board. What he saw is kept, and tells him the next day what happened before.
 */
import type { Leg, Option, StationCode, Timetable, TripRecord } from './types.ts';
import type { BoardDay } from './params.ts';
import { runsOf } from './runs.ts';
import { sameStation, stationName } from './stations.ts';
import { daysBetween, fmt } from './time.ts';
import { dayName } from './messages.ts';

export type { BoardDay } from './params.ts';
/** `times`: how often it went there on his days. `mine`: the train he needs */
export interface GoesTo { to: StationCode; dep: number; tripId: string; mine: boolean; times: number }
export interface BoardGuess { station: StationCode; options: GoesTo[]; days: BoardDay[]; last: BoardDay | null; pf: { no: string; date: string } | null }

/** the driver changes ends: a train does not leave again earlier than this */
const TURN = 4;
/** trains after his own that can still be the one he sits in */
const BEHIND = 6;

/** What he told before the app could ask (24 Dec 2026). Left out once a trip of that day has its own answer. */
const TOLD: BoardDay[] = [
  { date: '2026-12-23', station: 'PNVL', first: { tripId: '98029', dep: 443 }, main: { tripId: '99018', dep: 463 }, became: { to: 'TNA', dep: 463 } },
  { date: '2026-12-24', station: 'PNVL', first: { tripId: '98029', dep: 443 }, main: { tripId: '99018', dep: 463 }, became: { to: 'GMN', dep: 459 }, pf: '3' },
];

/** His days with something about the board, the newest first. */
export function boardDays(trips: TripRecord[]): BoardDay[] {
  const own = trips.filter((t) => t.trains.length > 1 && (t.became || t.pf || (t.sameTrain === 'same' && t.kind === 'seat'))).map((t): BoardDay => ({
    date: t.date, station: t.mainFrom, first: t.trains[0]!, main: t.trains[t.trains.length - 1]!,
    // "Same train" says where it went too.
    ...(t.became ? { became: t.became } : t.sameTrain === 'same' ? { became: { to: t.dir === 'home' ? 'PNVL' : 'TNA', dep: t.mainDep } } : {}), ...(t.pf ? { pf: t.pf } : {}),
  }));
  return [...own, ...TOLD.filter((x) => !own.some((y) => y.date === x.date && y.station === x.station))].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

const same = (a: { tripId: string; dep: number }, b: { tripId: string; dep: number }) => a.tripId === b.tripId || a.dep === b.dep;
/** The app asks for the board only where trains end and start again. */
export const asksBoard = (o: Option | null | undefined): boolean => {
  const b = o?.legs[1];
  return !!b && o.legs[0]!.to === b.from && (b.from === 'PNVL' || b.from === 'TNA');
};

/** The last platform on which he found this train. */
export function platformDays(days: BoardDay[], leg: Pick<Leg, 'from' | 'tripId' | 'dep'>, before?: string): { no: string; date: string } | null {
  const d = days.find((x) => x.pf && x.station === leg.from && same(x.main, leg) && (!before || x.date < before));
  return d ? { no: d.pf!, date: d.date } : null;
}

/** `arr`: the minute his short train comes in, with its delay. */
export function boardGuess(a: { tt: Timetable; date: string; option: Option; arr: number; days: BoardDay[] }): BoardGuess {
  const [first, main] = a.option.legs as [Leg, Leg], at = main.from;
  const days = a.days.filter((d) => d.station === at && d.became && d.date < a.date && same(d.first, first));
  const times = (to: StationCode) => days.filter((d) => sameStation(d.became!.to, to)).length;
  const own: GoesTo = { to: main.terminus ?? (a.option.dir === 'home' ? 'PNVL' : 'TNA'), dep: main.dep, tripId: main.tripId, mine: true, times: 0 };
  const out: GoesTo[] = [own];
  for (const r of runsOf(a.tt, a.date).filter((x) => !x.hidden && x.startsAt === at).sort((x, y) => x.stops[0]!.dep - y.stops[0]!.dep)) {
    const dep = r.stops[0]!.dep, to = r.stops[r.stops.length - 1]!.code;
    if (dep < a.arr + TURN || dep > Math.max(main.dep, a.arr) + BEHIND || out.some((x) => sameStation(x.to, to))) continue;
    out.push({ to, dep, tripId: r.trip.id, mine: false, times: 0 });
  }
  return {
    station: at, options: out.slice(0, 4).map((x) => ({ ...x, times: times(x.to) })), days, last: days[0] ?? null, pf: platformDays(a.days, main, a.date),
  };
}

const day = (date: string, today: string): string => {
  const n = daysBetween(date, today);
  return n === 1 ? 'Yesterday' : n < 7 ? `On ${dayName(date)}` : 'Last time';
};
/** "It can go to Goregaon 7:39, Thane 7:43 or CSMT 7:47." and what happened the last time. Also the text of the alert. */
export function boardText(g: BoardGuess, today: string): string {
  const list = [...g.options].sort((x, y) => x.dep - y.dep).map((x) => `${stationName(x.to)} ${fmt(x.dep)}`), mine = g.options[0]!;
  const can = list.length > 1 ? `It can go to ${list.slice(0, -1).join(', ')} or ${list.at(-1)}.` : `You need the ${fmt(mine.dep)} to ${stationName(mine.to)}.`;
  const last = g.last ? `${day(g.last.date, today)} it went to ${stationName(g.last.became!.to)}.` : '';
  const pf = g.pf ? `${g.last?.date === g.pf.date ? 'Then the' : `${day(g.pf.date, today)} the`} ${fmt(mine.dep)} was on platform ${g.pf.no}.` : '';
  return [can, last, pf].filter(Boolean).join(' ');
}
