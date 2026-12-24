/** Small sentences for the screens. Short, calm words from the spec. Times and decisions come from core. */
import {
  fmt, matchStation, recordOf, stationName,
  type Forecast, type EvalLeg, type Evaluation, type Leg, type LiveTrain, type Option, type Settings, type Timetable, type TripRecord,
} from '../core/index.ts';
import { orList, platformsOf } from './platforms.ts';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parts = (date: string) => { const [y, m, d] = date.split('-').map(Number) as [number, number, number]; return { y, m, d, w: new Date(y, m - 1, d).getDay() }; };
export const dayName = (date: string) => DAYS[parts(date).w]!;
/** Wednesday, 23 Dec */
export const longDate = (date: string) => { const p = parts(date); return `${DAYS[p.w]}, ${p.d} ${MONTHS[p.m - 1]}`; };
/** Wed 23 Dec */
export const shortDate = (date: string) => { const p = parts(date); return `${DAYS[p.w]!.slice(0, 3)} ${p.d} ${MONTHS[p.m - 1]}`; };
/** 23 Dec 2026 */
export const fullDate = (date: string) => { const p = parts(date); return `${p.d} ${MONTHS[p.m - 1]} ${p.y}`; };

/** Keeps "platform 2" and "on time" on one line. */
export const NB = '\u00a0';
export const mins = (n: number) => (n < 60 ? `${n}${NB}min` : n % 60 ? `${Math.floor(n / 60)}${NB}h ${n % 60}${NB}min` : `${n / 60}${NB}h`);
export const lateText = (d: number) => (d > 0 ? `${d}${NB}min${NB}late` : `on${NB}time`);
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "between Belapur and Seawoods", "at Seawoods". Null when the report has no place in it. */
export function whereIs(l: LiveTrain): string | null {
  if (!l.lastStop) return null;
  const here = stationName(l.lastStop), status = l.status ?? '';
  if (/^\s*arriving/i.test(status)) return `arriving at ${stationName(matchStation(status) ?? l.lastStop)}`;
  if (l.positionKind === 'at-station') return `at ${here}`;
  // Names can have " - " inside ("KHARGHAR - BELPADA"), so every piece is matched by itself.
  const next = status.replace(/^\s*between/i, '').split(/\s+-\s+|\s+and\s+/i).map((p) => matchStation(p)).find((c) => c && c !== l.lastStop);
  return next ? `between ${here} and ${stationName(next)}` : `just left ${here}`;
}
export function agoText(updatedAt: number | undefined, nowMs: number): string {
  const m = Math.max(0, Math.floor((nowMs - (updatedAt ?? nowMs)) / 60000));
  return m ? `Updated ${m} min ago` : 'Updated just now';
}
/** "Now at Belapur, on time" */
export function liveText(leg: Leg, e: EvalLeg, live: LiveTrain | undefined, tt: Timetable, withLate = true): string {
  if (e.source === 'none') return 'Timetable only';
  if (e.source === 'behind') {
    const first = tt.trips.find((t) => t.id === e.behind)?.stops.find((s) => s[0] === leg.from)?.[1];
    return `Behind the late ${first != null ? fmt(first) : 'train'}, so ${lateText(e.delay)}`;
  }
  if (live?.told) return `By your station, ${lateText(e.delay)}`;
  const where = live && whereIs(live);
  return where ? `Now ${where}${withLate ? `, ${lateText(e.delay)}` : ''}` : cap(lateText(e.delay));
}
export const leftText = (dep: number, now: number) => (dep <= now ? 'Leaving now' : `${mins(dep - now)} left`);

/** The train he sits in for long, the last one of the plan. */
export const mainLeg = (o: Option): Leg => o.legs[o.legs.length - 1]!;
export const towards = (l: Leg, dir: Option['dir']) => stationName(l.terminus ?? (dir === 'home' ? 'PNVL' : 'TNA'));
export const placeName = (o: Option) => (o.dir === 'office' ? 'Office' : 'Home');
export const reachOf = (o: Option) => o.expected ?? o.reachPlace;
export const lateBy = (o: Option, s: Settings) => (o.dir === 'office' ? Math.max(0, reachOf(o) - s.officeBy) : 0);

/** Where the first train of a plan goes: the name on the indicator when it ends before his station. */
export const firstTowards = (o: Option) => (o.kind === 'via' || o.legs.length < 2 ? towards(o.legs[0]!, o.dir) : stationName(o.legs[0]!.to));

/** One line for "If you miss it" and "Next choice". `full` names the second train. */
export function wayText(o: Option, full: boolean, plan?: Option | null): string {
  const a = o.legs[0]!, b = o.legs[1];
  if (!b) {
    if (o.dir === 'home' && a.from !== 'DIGH' && !a.startsHere) return `Next train to ${towards(a, o.dir)}, may have to stand`;
    if (o.kind === 'direct') return a.from === 'NEU' ? 'Next train to Thane, may have to stand' : 'Direct, no change';
    return `Next train to ${towards(a, o.dir)}, starts here`;
  }
  const mid = stationName(b.from);
  if (plan && mainLeg(plan).tripId === b.tripId) return `${mid}, same seat train`;
  if (o.kind === 'via') return `${mid}, then ${fmt(b.dep)} to ${towards(b, o.dir)}`;
  return full || o.kind === 'seat' ? `${mid}, then ${fmt(b.dep)} which starts at ${mid}` : `${mid}, 1 change`;
}

/** "The 6:15, 4 min late" */
export const lateTrain = (l: Leg, delay: number) => `The ${fmt(l.dep)}, ${lateText(delay)}`;

export interface CardText { title: string; tag: string; legs: { t: string; text: string }[] }
/** Words of one choice card, with today's delays in the times. */
export function cardText(o: Option, ev: Evaluation): CardText {
  const a = o.legs[0]!, b = o.legs[1], home = o.dir === 'home';
  const pf = (l: Leg) => { const p = platformsOf(l); return p.length ? `, platform${NB}${orList(p)}` : ''; };
  // The time in front is the real one, the button and the station name the train by the timetable: say both.
  const late = (i: number) => (ev.legs[i]!.delay > 0 ? `. ${lateTrain(o.legs[i]!, ev.legs[i]!.delay)}` : '');
  const legs: CardText['legs'] = [];
  let title: string, tag: string;
  if (b) {
    const mid = stationName(b.from), gap = ev.legs[1]!.dep - ev.legs[0]!.arr;
    const via = o.kind === 'via';
    title = via ? `Change at ${mid}` : o.kind === 'nerul' ? 'Via Nerul' : 'Seat chance';
    tag = via ? `1 change, ${b.startsHere ? `second train starts at ${mid}` : 'may have to stand'}` : o.kind === 'nerul' ? '1 change, second train starts at Nerul' : `Go back to ${mid}, train starts there`;
    legs.push(
      { t: fmt(ev.legs[0]!.dep), text: (via ? `${towards(a, o.dir)} train` : home ? `${stationName(a.from)} to ${mid}` : stationName(a.from)) + pf(a) + late(0) },
      { t: fmt(ev.legs[0]!.arr), text: `Reach ${mid}, ${gap} min to change` },
      { t: fmt(ev.legs[1]!.dep), text: `${towards(b, o.dir)} train, ${b.startsHere ? 'starts here' : `platform${NB}${orList(platformsOf(b))}`}${late(1)}` },
    );
  } else {
    const from = a.origin && a.origin !== a.from ? stationName(a.origin) : null;
    title = a.startsHere ? 'Seat chance' : 'No change';
    tag = a.startsHere ? `Next train to ${towards(a, o.dir)}, starts here` : from && !home ? `Comes from ${from}, may have to stand` : 'No change, may have to stand';
    legs.push({ t: fmt(ev.legs[0]!.dep), text: stationName(a.from) + pf(a) + late(0) });
  }
  if (o.legs.some((l) => l.mayNotRun)) tag += '. May not run every day';
  legs.push({ t: fmt(ev.reachStation), text: home ? stationName(mainLeg(o).to) : `Get down at ${stationName(mainLeg(o).to)}` });
  return { title, tag, legs };
}
/** "On the 6:34, avoid the 3 coaches at the Thane end." + "They are ladies coaches." */
export function tipText(o: Option): { bold: string; rest: string } | null {
  const l = o.legs.find((x) => x.tip);
  if (!l?.tip) return null;
  const i = l.tip.indexOf('. ');
  const first = i < 0 ? l.tip : l.tip.slice(0, i + 1);
  return { bold: `On the ${fmt(l.dep)}, ${first.charAt(0).toLowerCase()}${first.slice(1)}`, rest: i < 0 ? '' : l.tip.slice(i + 2) };
}

/** "Today is", "Tomorrow is", "Friday is" */
export const whenDay = (date: string, today: string) => {
  const p = parts(date), t = parts(today), n = Math.round((Date.UTC(p.y, p.m - 1, p.d) - Date.UTC(t.y, t.m - 1, t.d)) / 86400000);
  return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n > 0 && n < 7 ? DAYS[p.w]! : `${shortDate(date)}`;
};
const LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (y: number, m: number) => `${LONG_MONTHS[m]} ${y}`;
/** "Seat on 9 of 10 trips", only when he has answered at least 3 times. */
export function seatRecord(trips: TripRecord[], o: Option): string | null {
  const l = mainLeg(o), r = recordOf(trips, { mainFrom: l.from, tripId: l.tripId, mainDep: l.dep, dir: o.dir });
  return r.n >= 3 && r.answered >= 3 ? `Seat on ${r.seats} of ${r.answered} trips` : null;
}
/** "1.2 MB" */
export const sizeText = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;

export const seatTag = (f: Forecast) => (!f.seat.n ? 'Seat not known' : f.seat.yes * 10 >= f.seat.n * 6 ? 'Seat likely' : f.seat.yes * 10 >= f.seat.n * 4 ? 'Sometimes a seat' : 'Mostly standing');
const LEVEL = ['empty', 'half full', 'full', 'packed'];
/** "Seat on 4 of 5 trips, usually at Turbhe. Packed near Nerul. Easy to get down, 4 of 5." */
export function forecastText(f: Forecast): string {
  const outs = f.out.easy + f.out.push + f.out.stuck, out: string[] = [];
  if (f.seat.n) out.push(`Seat on ${f.seat.yes} of ${f.seat.n} trips${f.seatAt ? `, usually at ${stationName(f.seatAt)}` : ''}.`);
  if (f.peak) out.push(`${cap(LEVEL[f.peak.level - 1]!)} near ${stationName(f.peak.at)}.`);
  if (outs) out.push(f.out.easy * 2 >= outs ? `Easy to get down, ${f.out.easy} of ${outs}.` : `You had to push out, ${outs - f.out.easy} of ${outs}. Go to the door early.`);
  return out.join(' ');
}
