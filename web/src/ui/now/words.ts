/** Small sentences and sums of the trip screens. Nothing is claimed that the app does not know. */
import {
  boardGuess, choicesFor, effectiveDelay, fmt, holidayOn, platformDays, rideStops, runsOn, stationName, usualPlan,
  type BoardGuess, type EvalLeg, type Leg, type Option, type RideStop, type SeatHope, type StationCode,
} from '../../core/index.ts';
import { addDays, boardsOf, ctxOf, prefsOf, tripOf, type State, type Trip } from '../../state/store.ts';
import { orList, PLACES, platformsOf } from '../platforms.ts';
import { mins, NB, reachOf, towards, whenDay } from '../text.ts';

/** After sunset, or before sunrise: the evening films. On the way home a bit earlier, so that no screen jumps back to daylight after Digha Gaon. */
export const isDusk = (now: number, home = false) => now >= (home ? 1065 : 1095) || now < 390;
/** Platforms of this train: the one he told today counts first. */
export const pfOf = (t: Trip, l: Leg): string[] => (t.session.pfNow?.tripId === l.tripId ? [t.session.pfNow.no] : platformsOf(l));
/** The name on the board of this train. A short train to his change ends there as far as we know. */
export const boardOf = (o: Option, i: number): string => { const l = o.legs[i]!; return l.terminus || i === o.legs.length - 1 ? towards(l, o.dir) : stationName(l.to); };
export const trainName = (o: Option, i: number) => `${boardOf(o, i)} train`;

/** "comes 7:25, 2 min late". Without a report it says that it does not know. */
export function comesText(l: Leg, e: EvalLeg): string {
  if (e.source === 'none') return 'by the timetable';
  return e.delay > 0 ? `comes ${fmt(l.dep + e.delay)}, ${e.delay}${NB}min late${e.old ? ', last known' : ''}` : `on${NB}time`;
}
export const leftOf = (dep: number, now: number) => (dep <= now ? 'leaving now' : `${mins(dep - now)} left`);

/** The board question of his first train: where it can go, and what happened the last time. */
export function guessOf(s: State, t: Trip): BoardGuess | null {
  if (t.option.legs.length < 2) return null;
  return boardGuess({ tt: s.tt, date: t.session.date, option: t.option, arr: t.ev.legs[0]!.arr, days: boardsOf(s) });
}
const lower = (d: string) => (d === 'Yesterday' || d === 'Today' ? d.toLowerCase() : `on ${d}`);
/** "Yesterday it went to Goregaon." */
export function lastBoard(s: State, g: BoardGuess): string | null { return g.last?.became ? `${/^\d|^[A-Z][a-z]{2} \d/.test(whenDay(g.last.date, s.date)) ? 'Last time' : cap(lower(whenDay(g.last.date, s.date)))} it went to ${stationName(g.last.became.to)}.` : null; }
const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
/** "Platform 2." or "Look on platform 3 first, it stood there on Thursday." */
export function platformHint(s: State, t: Trip, i: number): string | null {
  const l = t.option.legs[i]!, last = i === t.option.legs.length - 1;
  if (t.session.pfNow?.tripId === l.tripId) return `Platform${NB}${t.session.pfNow.no} today.`;
  if (last && t.session.pf) return `Platform${NB}${t.session.pf}.`;
  const nos = platformsOf(l), old = nos.length > 1 ? platformDays(boardsOf(s), l, t.session.date) : null;
  if (old) return `Look on platform${NB}${old.no} first, it stood there ${lower(whenDay(old.date, s.date))}.`;
  if (l.from === 'PNVL') return 'Read the board for the platform, it changes every day.';
  return nos.length ? `Platform${NB}${orList(nos)}.` : 'Read the board for the platform.';
}
/** The platforms he can pick from at that station. */
export const tilesOf = (code: StationCode): string[] => PLACES.find((p) => p.code === code)?.pf.map((p) => p.no) ?? ['1', '2', '3', '4'];

export const seatWords = (seat: SeatHope, at: StationCode | null): [string, string] => (seat === 'start' ? ['Seat', at ? `, it starts at ${stationName(at)}` : ', it starts there'] : seat === 'chance' ? ['Good seat chance', at ? `, it starts at ${stationName(at)}` : ''] : ['You may stand', '']);
/** The time on the right side of a way: at office, or at Khandeshwar. */
export const finOf = (o: Option) => (o.dir === 'office' ? reachOf(o) : o.reachStation + (reachOf(o) - o.reachPlace));

/** The stops of the train he is in, the first and his own included. */
export const stopsOf = (s: State, t: Trip, leg: number): RideStop[] => rideStops(t.option, t.ev, s.tt, s.live, s.now, leg);
/** All stops of the long train, also before the clock says that he is in it. */
export function longStops(s: State, t: Trip): RideStop[] {
  const main = t.session.before?.main;
  // On the way back after a missed stop: the train he was in for long, not the one that brings him back.
  if (main) return rideStops({ ...t.option, legs: [main] }, { ...t.ev, legs: [{ dep: main.dep, arr: main.arr, delay: 0, source: 'none' }] }, s.tt, undefined, s.now, 0);
  return rideStops(t.option, t.ev, s.tt, s.live, s.now, t.option.legs.length - 1);
}
/** Minutes he stood in the long train. */
export function stoodOf(t: Trip): number {
  const l = t.option.legs.at(-1)!, e = t.ev.legs.at(-1)!, x = t.session;
  return !x.seatAt || x.seatAt === l.from ? 0 : Math.max(0, Math.min((x.seatT ?? e.dep) - e.dep, l.arr - l.dep));
}

/** Why he is asked again. "The 7:32 is behind it, so it will be late too." */
export function whyChoose(s: State): { title: string; why: string } {
  const x = s.session!, t = tripOf(s), m = x.missedLegs?.at(-1);
  if (x.needChoice === 'late' && t) {
    const i = t.ev.brokenAt ?? 1, a = t.option.legs[i - 1]!, b = t.option.legs[i]!, d = t.ev.legs[i - 1]!.delay;
    return { title: d > 0 ? `The ${fmt(a.dep)} is ${d}${NB}min late` : 'Too short to change', why: `You would miss the ${fmt(b.dep)} at ${stationName(b.from)}.${behind(s, t.option)} Pick one.` };
  }
  if (x.needChoice === 'gone' && t) {
    const l = t.option.legs.find((y) => !s.tt.trips.some((z) => z.id === y.tripId && runsOn(z, s.date))) ?? t.option.legs[0]!;
    return { title: `No ${fmt(l.dep)} today`, why: 'It is not in the timetable now. Pick another train.' };
  }
  if (m) return { title: `You missed the ${fmt(m.dep)}`, why: 'No problem. Pick your next train.' };
  return { title: 'Pick your train', why: `It is ${fmt(s.now)}. Your usual train is gone.` };
}
function behind(s: State, late: Option): string {
  const a = late.legs[0]!, c = ctxOf(s);
  const later = choicesFor({ ...s.session!, option: null, needChoice: 'missed', from: a.from, missed: [...s.session!.missed, a.tripId] }, { ...c, live: undefined })
    .filter((o) => o.legs.length > 1 && o.legs[0]!.to === a.to && o.legs[0]!.dep > a.dep).sort((x, y) => x.legs[0]!.dep - y.legs[0]!.dep)[0];
  if (!later || effectiveDelay(later.legs[0]!, s.live, s.tt, s.date, s.now).source !== 'behind') return '';
  return ` The ${fmt(later.legs[0]!.dep)} is behind it, so it will be late too.`;
}

/** "Tomorrow: reach office by 9:30, leave home 7:40". Only when that day is not a usual one. */
export function dayNote(s: State): string | null {
  const next = s.now >= 900, date = next ? addDays(s.date, 1) : s.date, m = s.days[date], day = next ? 'Tomorrow' : 'Today';
  if (!next && s.now >= 660) return null;
  if (m?.kind === 'leave') return `${day}: leave, no alerts.`;
  if (m?.kind === 'holiday') return `${day}: ${holidayOn(date)?.name ?? 'holiday'}, no alerts.`;
  if (m?.officeBy == null) return null;
  const p = prefsOf(s.settings, s.days, date), first = usualPlan({ tt: s.tt, date, settings: p, days: s.days })?.legs[0];
  return `${day}: office by ${fmt(m.officeBy)}${first && next ? `, leave home ${fmt(first.dep - p.leaveLeadMin)}` : ''}.`;
}
