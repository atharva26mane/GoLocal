/** Ways home (rules 8 to 10). */
import type { Days, Option, Settings, Timetable } from './types.ts';
import type { EveningArgs, EveningResult, LeaveBy, SeatTrainHome } from './params.ts';
import { mayNotRun } from './rules.ts';
import { finder, firstDep, reachOf } from './options.ts';
import { runsOf, serves, serving, stopAt } from './runs.ts';

/** minutes he needs from the station gate to the platform: at least 3, better 5 */
const PLATFORM_MIN = 3, PLATFORM_GOOD = 5;

export function eveningOptions(a: EveningArgs): EveningResult {
  const at = a.at ?? a.leftAt + a.settings.digToOfficeMin + PLATFORM_MIN;
  const calm = a.at ?? at + PLATFORM_GOOD - PLATFORM_MIN;
  const f = finder(a, a.now ?? a.leftAt);

  if (a.from === 'TNA') {
    const list = f.single('home', 'seat', 'TNA', 'KLMG', at, 4, (r) => r.startsAt === 'TNA');
    return { seat: list[0] ?? null, direct: null, more: list.slice(1), endsEarly: [] };
  }

  const seats = f.viaStart('home', 'seat', 'DIGH', 'TNA', 'KLMG', at, 12);
  const hurry = (o: Option) => (firstDep(o) >= calm ? 0 : 1);
  const seat = [...seats].sort((x, y) => reachOf(x) - reachOf(y) || hurry(x) - hurry(y) || firstDep(x) - firstDep(y))[0] ?? null;
  const directs = f.single('home', 'direct', 'DIGH', 'KLMG', at, 3);
  const direct = directs[0] ?? null;

  const more = [
    ...seats.filter((o) => seat && o.id !== seat.id && firstDep(o) > firstDep(seat)).slice(0, 3),
    ...directs.slice(1),
  ].sort((x, y) => firstDep(x) - firstDep(y) || reachOf(x) - reachOf(y));

  // The same period: until the seat train comes back through Digha Gaon.
  const until = seat ? seat.legs[seat.legs.length - 1]!.dep : direct ? firstDep(direct) + 20 : at + 30;
  const endsEarly = runsOf(a.tt, a.date).flatMap((r) => {
    const s = stopAt(r, 'DIGH'), i = r.stops.findIndex((x) => x.code === 'DIGH'), first = r.stops[i + 1];
    if (r.hidden || !s || !first || !r.endsAt || r.trip.direction !== 'down' || r.stops.some((x, k) => k > i && x.code === 'KLMG')) return [];
    const dep = f.effDep(r, 'DIGH');
    return dep >= at && s.dep <= until ? [{ tripId: r.trip.id, dep: s.dep, terminus: r.endsAt }] : [];
  }).sort((x, y) => x.dep - y.dep);

  return { seat, direct, more, endsEarly };
}

/** Trains that start at Thane and stop at his station, for the Leaving office screen. */
export function seatTrainsHome(a: { tt: Timetable; date: string; from: number; settings: Settings }): SeatTrainHome[] {
  return runsOf(a.tt, a.date)
    .filter((r) => !r.hidden && r.startsAt === 'TNA' && serves(r, 'TNA', 'DIGH') && serves(r, 'DIGH', 'KLMG') && stopAt(r, 'TNA')!.dep >= a.from)
    .map((r) => ({ tripId: r.trip.id, depThane: stopAt(r, 'TNA')!.dep, depDigha: stopAt(r, 'DIGH')!.dep, atKhandeshwar: stopAt(r, 'KLMG')!.arr }))
    .sort((x, y) => x.depThane - y.depThane);
}

/** "Leave by 6:11 for the 6:34 seat train": the last minute he can walk out of office, for every train that starts at Thane. */
export function leaveByList(a: { tt: Timetable; date: string; from: number; settings: Settings; days?: Days }): LeaveBy[] {
  const { settings } = a, gap = Math.max(5, settings.changeMin), out: LeaveBy[] = [];
  const hops = serving(a.tt, a.date, 'DIGH', 'TNA').filter((r) => !r.hidden && !mayNotRun(r.trip));
  for (const t of seatTrainsHome({ ...a, from: 0 })) {
    const hop = hops.findLast((r) => r.trip.id !== t.tripId && stopAt(r, 'TNA')!.arr + gap <= t.depThane);
    if (!hop) continue;
    const hopDep = stopAt(hop, 'DIGH')!.dep, leaveBy = hopDep - settings.digToOfficeMin - PLATFORM_MIN;
    // Two trains for the same minute: the first one brings him home earlier.
    if (leaveBy < a.from || out.some((x) => x.leaveBy === leaveBy)) continue;
    out.push({ leaveBy, hopDep, seatDep: t.depThane, seatTripId: t.tripId, home: t.atKhandeshwar + settings.homeWalkMin });
  }
  return out;
}
