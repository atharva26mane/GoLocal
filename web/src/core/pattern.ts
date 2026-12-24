/** Where seats get free and which day is easier. Counted from his own trips, never guessed. */
import type { Dir, Option, StationCode, TripRecord } from './types.ts';
import type { Ctx, TrainQuery } from './params.ts';
import { MIN_TRIPS } from './crowd.ts';
import { runsOf } from './runs.ts';
import { sameStation } from './stations.ts';
import { weekday } from './time.ts';

export interface SeatPattern {
  n: number; ready: boolean;
  /** every stop of that train between his stations: trips on which he got his seat there, and trips on which many people got down there */
  rows: { at: StationCode; seats: number; downs: number }[];
  /** trips without a seat */ none: number;
  best: { at: StationCode; n: number } | null; stood: number | null;
}
/** minutes he stands on average, null = he never took that train on that weekday. days: Monday to Friday. tip.day: 1 = Monday */
export interface StandGrid { rows: { mainDep: number; mainFrom: StationCode; days: (number | null)[] }[]; /** the easiest train of a weekday when it saves 10 minutes or more */ tip: { day: number; dep: number; stood: number; than: number; thanStood: number } | null }

/** older trips say little about the train of today */
const LAST = 20;
/** one seat at a station can be luck */
const BEST_FROM = 2;
const SAVES = 10;
const mean = (l: number[]) => Math.round(l.reduce((a, b) => a + b, 0) / l.length);
const mainId = (t: TripRecord) => t.trains.find((x) => x.from === t.mainFrom && x.dep === t.mainDep)?.tripId ?? t.trains.at(-1)?.tripId ?? '';

/** Stops of the train from where he gets in to where he gets down. */
function stopsOf(q: TrainQuery, c: Ctx): StationCode[] {
  const to: StationCode = q.dir === 'office' ? 'DIGH' : 'KLMG';
  let run = q.tripId ? runsOf(c.tt, c.date).find((r) => r.trip.id === q.tripId && r.stops.some((s) => s.code === q.mainFrom)) : undefined;
  run ??= runsOf(c.tt, c.date).find((r) => r.stops.some((s) => s.code === q.mainFrom && s.dep === q.mainDep) && r.stops.some((s) => s.code === to));
  const a = run?.stops.findIndex((s) => s.code === q.mainFrom) ?? -1, b = run?.stops.findIndex((s, i) => i > a && s.code === to) ?? -1;
  return a >= 0 && b > a ? run!.stops.slice(a, b).map((s) => s.code) : [];
}

export function seatPattern(trips: TripRecord[], q: TrainQuery, c: Ctx): SeatPattern {
  const all = trips.filter((t) => t.seat && t.dir === q.dir && t.mainFrom === q.mainFrom && ((!!q.tripId && mainId(t) === q.tripId) || (q.mainDep != null && t.mainDep === q.mainDep)))
    .sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, LAST);
  const codes = stopsOf(q, c), add = (code: StationCode | undefined) => { if (code && !codes.some((x) => sameStation(x, code))) codes.push(code); };
  // Without that train in the timetable of today: the stations he named himself.
  if (!codes.length) for (const t of all) { add(t.seat === 'seat' ? t.seatAt : undefined); t.downs?.forEach(add); }
  const rows = codes.map((at) => ({
    at, seats: all.filter((t) => t.seat === 'seat' && t.seatAt && sameStation(t.seatAt, at)).length, downs: all.filter((t) => t.downs?.some((d) => sameStation(d, at))).length,
  }));
  const ready = all.length >= MIN_TRIPS, stood = all.flatMap((t) => (t.stood != null ? [t.stood] : []));
  const top = rows.reduce<(typeof rows)[number] | null>((a, b) => (b.seats > (a?.seats ?? 0) ? b : a), null);
  return {
    n: all.length, ready, rows, none: all.filter((t) => t.seat === 'standing').length,
    best: ready && top && top.seats >= BEST_FROM ? { at: top.at, n: top.seats } : null, stood: ready && stood.length ? mean(stood) : null,
  };
}

/** Rows: his trains of that way, the most used ones, by time. A tip only from days he knows well: MIN_TRIPS trips in both trains. */
export function standGrid(trips: TripRecord[], dir: Dir): StandGrid {
  const groups = new Map<string, TripRecord[]>();
  for (const t of trips) if (t.dir === dir && t.stood != null) { const k = `${t.mainFrom}${t.mainDep}`; groups.set(k, [...(groups.get(k) ?? []), t]); }
  const list = [...groups.values()].sort((a, b) => b.length - a.length).slice(0, 6).sort((a, b) => a[0]!.mainDep - b[0]!.mainDep);
  const on = (l: TripRecord[], d: number) => l.filter((t) => weekday(t.date) === d).map((t) => t.stood!);
  let tip: StandGrid['tip'] = null;
  for (const d of [1, 2, 3, 4, 5]) {
    const known = list.map((l) => ({ dep: l[0]!.mainDep, n: on(l, d).length, stood: on(l, d) })).filter((x) => x.n >= MIN_TRIPS).map((x) => ({ ...x, stood: mean(x.stood) }));
    if (known.length < 2) continue;
    const easy = known.reduce((a, b) => (b.stood < a.stood ? b : a));
    // Compared with the train he takes most on that day.
    const usual = known.filter((x) => x !== easy).reduce((a, b) => (b.n > a.n ? b : a));
    const saves = usual.stood - easy.stood;
    if (saves >= SAVES && (!tip || saves > tip.thanStood - tip.stood)) tip = { day: d, dep: easy.dep, stood: easy.stood, than: usual.dep, thanStood: usual.stood };
  }
  return { rows: list.map((l) => ({ mainDep: l[0]!.mainDep, mainFrom: l[0]!.mainFrom, days: [1, 2, 3, 4, 5].map((d) => { const x = on(l, d); return x.length ? mean(x) : null; }) })), tip };
}

/** Evening: stand in the direct train or go back to Thane for a seat. Null until the pattern is ready or when one of the two does not exist. */
export interface SeatOrSoon { soon: { option: Option; stand: number; sit: number; at: StationCode | null }; seat: { option: Option; ride: number; wait: number; sit: number }; later: number }
export function seatOrSoon(trips: TripRecord[], soon: Option | null, seat: Option | null, c: Ctx): SeatOrSoon | null {
  const a = soon?.legs[0], [x, y] = seat?.legs ?? [];
  if (!soon || !seat || !a || !x || !y || soon.legs.length > 1) return null;
  const p = seatPattern(trips, { dir: soon.dir, mainFrom: a.from, mainDep: a.dep, tripId: a.tripId }, c);
  if (!p.ready || p.stood == null) return null;
  const ride = a.arr - a.dep, stand = Math.min(p.stood, ride);
  return {
    soon: { option: soon, stand, sit: ride - stand, at: p.best && !sameStation(p.best.at, a.from) ? p.best.at : null },
    seat: { option: seat, ride: x.arr - x.dep, wait: y.dep - x.arr, sit: y.arr - y.dep }, later: (seat.expected ?? seat.reachPlace) - (soon.expected ?? soon.reachPlace),
  };
}
