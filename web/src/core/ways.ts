/** The four ways: direct, over Panvel or Thane, over Nerul, over Vashi. One row for each, with its next train. */
import type { Dir, Option, Session, StationCode, TripRecord, WayId } from './types.ts';
import type { Ctx, Evaluation } from './params.ts';
import { evaluate } from './evaluate.ts';
import { daySettings } from './holidays.ts';
import { BEFORE_NERUL, bestMorning, dropLongWaits, finder, firstDep, morningOptions, reachOf, tidy, usualPlan } from './options.ts';
import { findRun, serves } from './runs.ts';
import { whereNow } from './session.ts';
import { sameStation, stationName } from './stations.ts';

/** start: the long train begins where he gets in. chance: it begins at the change (Nerul, Vashi). stand: neither */
export type SeatHope = 'start' | 'chance' | 'stand';
export interface Way {
  id: WayId; option: Option; usual: boolean; seat: SeatHope;
  /** minutes to change, null without a change */ gap: number | null;
  /** the next train of the same way, when he misses the first one */ next: Option | null;
}
export interface MapStop { code: StationCode; name: string; /** null: not on his way */ time: number | null; leg: number | null; role: 'from' | 'change' | 'to' | 'stop' | 'off' }

const AT: Partial<Record<StationCode, WayId>> = { PNVL: 'panvel', TNA: 'thane', NEU: 'nerul', VSH: 'vashi' };
export function wayOf(o: Option): WayId { return o.legs.length < 2 ? 'direct' : o.legs.length > 2 ? 'other' : AT[o.legs[1]!.from] ?? 'other'; }
const NAME: Record<WayId, string> = { direct: 'Direct', panvel: 'Via Panvel', thane: 'Via Thane', nerul: 'Via Nerul', vashi: 'Via Vashi', other: 'Another way' };
/** "Direct", "Via Panvel", ... */
export function wayName(id: WayId, o?: Option): string { return id === 'other' && o?.legs[1] ? `Via ${stationName(o.legs[1].from)}` : NAME[id]; }

/** stations from which a train brings him to Nerul and Vashi on the way home */
const HOME_SIDE: StationCode[] = ['TNA', 'DIGH', 'AIRL', 'RABE', 'GNSL', 'KPHN', 'TAPG'];
/** A way with a change is no reason to run: its first train leaves in 3 minutes or more, when there is a later one. */
const RUSH = 3;
/** except when the later one brings him there much later */
const RUSH_COSTS = 20;
/** his last trips home, to know the usual way */
const LAST_TRIPS = 10;

type Search = (at: number, exclude: string[]) => Option[];
/** One search for each way that exists from this station, in the order of the screen. */
function searches(dir: Dir, from: StationCode, c: Ctx): [WayId, Search][] {
  const { tt, date, settings, live, now } = c, to: StationCode = dir === 'office' ? 'DIGH' : 'KLMG';
  const f = (exclude: string[]) => finder({ tt, date, settings, live, exclude }, now);
  const direct: Search = (at, x) => f(x).single(dir, dir === 'office' && from === 'PNVL' ? 'seat' : 'direct', from, to, at, 3);
  const out: [WayId, Search][] = [['direct', direct]];
  if (dir === 'office') {
    if (from === 'KLMG') out.push(['panvel', (at, x) => dropLongWaits(f(x).viaStart(dir, 'seat', from, 'PNVL', to, at, 6))]);
    if (BEFORE_NERUL.includes(from)) for (const [id, mid] of [['nerul', 'NEU'], ['vashi', 'VSH']] as const)
      out.push([id, (at, x) => tidy(f(x).viaStart(dir, id, from, mid, to, at, 6, (r) => !serves(r, from, to)))]);
  } else {
    if (from === 'DIGH') out.push(['thane', (at, x) => f(x).viaStart(dir, 'seat', from, 'TNA', to, at, 8).sort((a, b) => reachOf(a) - reachOf(b) || firstDep(a) - firstDep(b))]);
    // A second train that he can take right here is no reason to change.
    if (HOME_SIDE.includes(from)) for (const [id, mid] of [['nerul', 'NEU'], ['vashi', 'VSH']] as const)
      out.push([id, (at, x) => tidy(f(x).viaStart(dir, 'via', from, mid, to, at, 6, (r) => !serves(r, from, to), (r) => !serves(r, from, to)))]);
  }
  return out;
}

/** The way he took most on his last trips home. */
function usualHome(trips: TripRecord[]): WayId {
  const last = trips.filter((t) => t.dir === 'home' && t.trains[0]?.from === 'DIGH').sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, LAST_TRIPS);
  const n = new Map<WayId, number>();
  for (const t of last) { const id = t.kind === 'direct' || t.trains.length < 2 ? 'direct' : AT[t.trains[1]!.from] ?? 'other'; n.set(id, (n.get(id) ?? 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'direct';
}

/** Best first option of every way from where he is now, in the order direct, panvel/thane, nerul, vashi, other. Never a way he cannot catch. */
export function waysNow(s: Session | null, dir: Dir, ctx: Ctx, trips: TripRecord[] = []): Way[] {
  const w = whereNow(s, dir, ctx);
  if (!w) return [];
  const { from, at, c } = w, missed = s?.missed ?? [], list: Way[] = [];
  const settings = daySettings(c.settings, c.days, c.date), day = { ...c, settings };
  const usual = dir === 'home' ? (from === 'DIGH' ? usualHome(trips) : 'direct') : usualMorning(from, at, missed, day);
  for (const [id, search] of searches(dir, from, day)) {
    const all = search(at, missed);
    const o = (id === 'direct' ? undefined : all.find((x) => real(x, day).legs[0]!.dep >= day.now + RUSH && reachOf(x) - reachOf(all[0]!) <= RUSH_COSTS)) ?? all[0];
    if (o) list.push(row(id, o, usual, day, search(Math.max(at, firstDep(o) + 1), [...missed, o.legs[0]!.tripId]).find((x) => firstDep(x) > firstDep(o)) ?? null));
  }
  if (!list.length) {
    const o = finder({ ...day, exclude: missed }, day.now).fastest(dir, from, dir === 'office' ? 'DIGH' : 'KLMG', at, Math.max(5, settings.changeMin));
    if (o) list.push(row(wayOf(o), o, usual, day, null));
  }
  return list;
}
const real = (o: Option, c: Ctx) => evaluate(o, c.live, c.tt, c.date, c.now, c.settings);
function row(id: WayId, option: Option, usual: WayId | null, c: Ctx, next: Option | null): Way {
  const e = real(option, c), last = option.legs.at(-1)!;
  const seat = !last.startsHere ? 'stand' : last.from === 'NEU' || last.from === 'VSH' ? 'chance' : 'start';
  return { id, option, usual: id === usual, seat, gap: e.legs.length > 1 ? e.legs[1]!.dep - e.legs[0]!.arr : null, next };
}
/** The plan the app picks by itself. */
function usualMorning(from: StationCode, at: number, exclude: string[], c: Ctx): WayId | null {
  const o = from === 'KLMG' ? usualPlan(c) : bestMorning(morningOptions({ ...c, from, at, exclude }), c.settings);
  return o ? wayOf(o) : null;
}

/** Both lines he uses, from Thane down to Panvel. Sanpada has two codes, the picture of the map knows this one. */
const MAP: StationCode[] = ['TNA', 'DIGH', 'AIRL', 'RABE', 'GNSL', 'KPHN', 'TAPG', 'SNPD', 'VSH', 'JNJ', 'NEU', 'SWDV', 'BEPR', 'KHAG', 'MANR', 'KLMG', 'PNVL'];
/** All stations of the map (both lines he uses, Thane to Panvel with Sanpada and Vashi), with the times of this way. */
export function mapStops(o: Option, ev: Evaluation, c: Ctx): MapStop[] {
  const at = new Map<StationCode, { time: number; leg: number }>(), same = (code: StationCode) => MAP.find((m) => sameStation(m, code));
  o.legs.forEach((l, i) => {
    const run = findRun(c.tt, c.date, l.tripId, l.from, l.dep), d = ev.legs[i]?.delay ?? 0;
    const a = run?.stops.findIndex((x) => x.code === l.from) ?? -1, b = run?.stops.findIndex((x, k) => k > a && x.code === l.to) ?? -1;
    const stops = run && a >= 0 && b > a ? run.stops.slice(a, b + 1).map((x, k) => ({ code: x.code, time: k ? x.arr : x.dep })) : [{ code: l.from, time: l.dep }, { code: l.to, time: l.arr }];
    // He goes back over a station he has passed (Khandeshwar on the way over Panvel): the first time counts, as he gets in there.
    for (const x of stops) { const code = same(x.code); if (code && !at.has(code)) at.set(code, { time: x.time + d, leg: i }); }
  });
  const first = o.legs[0]?.from ?? '', last = o.legs.at(-1)?.to ?? '', changes = o.legs.slice(1).map((l) => l.from);
  return MAP.map((code) => {
    const x = at.get(code);
    const role = !x ? 'off' : sameStation(code, first) ? 'from' : sameStation(code, last) ? 'to' : changes.some((y) => sameStation(y, code)) ? 'change' : 'stop';
    return { code, name: stationName(code), time: x?.time ?? null, leg: x?.leg ?? null, role };
  });
}
