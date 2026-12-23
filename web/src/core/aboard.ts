/** "I'm in a train": he knows a station and not the train. The time, the timetable and live reports say which ones it can be. */
import type { Days, Dir, LiveMap, Option, Settings, StationCode, Timetable } from './types.ts';
import { hasLeft, isFresh } from './delays.ts';
import { daySettings } from './holidays.ts';
import { finder } from './options.ts';
import { runsOf } from './runs.ts';
import type { Run } from './runs.ts';
import { sameStation } from './stations.ts';
import { epochOf } from './time.ts';

export type Where = 'last' | 'next';
export interface Guess {
  /** the rest of his way with this train, its delay counted in */
  option: Option;
  tripId: string; line: string; from: StationCode; to: StationCode;
  /** minute it was, or is, due at the station he named */
  due: number;
  /** minutes late: from the live report, or worked out from where he is now */
  delay: number; source: 'live' | 'station';
}

/** Stations of his way in the order they come, both branches between Turbhe and Nerul. */
const WAY: StationCode[] = ['TNA', 'DIGH', 'AIRL', 'RABE', 'GNSL', 'KPHN', 'TAPG', 'SNCR', 'VSH', 'JNJ', 'NEU', 'SWDV', 'BEPR', 'KHAG', 'MANR', 'KLMG', 'PNVL'];
export const wayStations = (dir: Dir): StationCode[] => (dir === 'home' ? WAY : [...WAY].reverse());

/** a train without a report can be this late, or early by the clock of the phone */
const LATE_MAX = 20, EARLY_MAX = 2;
/** a live report and his station may differ by this much */
const LIVE_OFF = 4;
/** trains stand at their first station for a while, and he sits in one already */
const STANDS = 10;
const MAX = 6;

const indexOf = (r: Run, code: StationCode) => r.stops.findIndex((s) => sameStation(s.code, code));

export function guessTrains(a: { tt: Timetable; date: string; now: number; settings: Settings; days?: Days; live?: LiveMap; dir: Dir; station: StationCode; where: Where }): Guess[] {
  const settings = daySettings(a.settings, a.days, a.date), out: (Guess & { off: number })[] = [];
  for (const r of runsOf(a.tt, a.date)) {
    const x = indexOf(r, a.station), i = a.where === 'last' ? x : x - 1, here = r.stops[i], next = r.stops[i + 1];
    if (r.hidden || x < 0 || !here || !next) continue;
    const l = a.live?.[r.trip.id], live = isFresh(l, a.date, a.now) && !l.told && l.delayMin != null ? Math.max(0, Math.round(l.delayMin)) : null;
    // How many minutes later than the timetable the train must be to stand between these two stations now.
    const need = a.now > next.arr ? a.now - next.arr : a.now < here.dep ? a.now - here.dep : 0;
    const starts = i === 0 && r.startsAt === here.code;
    let delay: number, off: number;
    if (live != null) {
      const lo = here.dep + live, hi = next.arr + live;
      off = a.now > hi ? a.now - hi : a.now < lo ? lo - a.now : 0;
      if (off > (starts && a.now < lo ? STANDS : LIVE_OFF)) continue;
      // A report that saw the train far behind the station he passed is about another train than his.
      if (a.where === 'last' && i + 2 < r.stops.length && hasLeft(l, r, r.stops[i + 2]!.code, a.date, a.now)) continue;
      delay = live;
    } else {
      if (need > LATE_MAX || need < -(starts ? STANDS : EARLY_MAX)) continue;
      delay = Math.max(0, need);
      off = Math.abs(need) + 0.5;
    }
    const at = epochOf(a.date, a.now);
    const withIt: LiveMap = { ...a.live, ...(live == null ? { [r.trip.id]: { tripId: r.trip.id, ok: true, told: true, delayMin: delay, updatedAt: at, fetchedAt: at } } : {}) };
    const option = finder({ tt: a.tt, date: a.date, settings, live: withIt }, a.now).rest(r, i, a.dir);
    if (option) out.push({ option, tripId: r.trip.id, line: r.trip.line, from: r.stops[0]!.code, to: r.stops[r.stops.length - 1]!.code, due: a.where === 'last' ? here.dep : next.arr, delay, source: live != null ? 'live' : 'station', off });
  }
  return out.sort((x, y) => x.off - y.off || x.due - y.due).slice(0, MAX).map(({ off: _off, ...g }) => g);
}
