/** His own record with each long train. Facts only, no prediction. */
import type { TripRecord } from './types.ts';
import type { TrainQuery, TrainRecord, YourTrain } from './params.ts';

const LATE_FROM = 5;
const mainId = (t: TripRecord): string => t.trains[t.trains.length - 1]?.tripId ?? '';

function sum(list: TripRecord[]): TrainRecord {
  const n = list.length;
  return {
    n, seats: list.filter((t) => t.seat === 'seat').length, answered: list.filter((t) => t.seat).length,
    avgDelay: n ? Math.round(list.reduce((a, t) => a + t.delayMin, 0) / n) : 0, onTime: list.filter((t) => t.delayMin < LATE_FROM).length,
  };
}

/** What happened on this train until now. The train counts as the same when its number or its time is the same. */
export function recordOf(trips: TripRecord[], q: TrainQuery): TrainRecord {
  return sum(trips.filter((t) => t.dir === q.dir && t.mainFrom === q.mainFrom && ((!!q.tripId && mainId(t) === q.tripId) || (q.mainDep != null && t.mainDep === q.mainDep))));
}

/** One row per long train, the most used first. The time is that of the last trip. */
export function yourTrains(trips: TripRecord[]): YourTrain[] {
  const groups = new Map<string, TripRecord[]>();
  for (const t of trips) {
    const key = [t.dir, t.mainFrom, mainId(t) || t.mainDep].join();
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return [...groups.values()].map((list) => {
    const last = list.reduce((a, b) => (b.date > a.date ? b : a));
    return { tripId: mainId(last), dir: last.dir, mainFrom: last.mainFrom, mainDep: last.mainDep, lastDate: last.date, ...sum(list) };
  }).sort((a, b) => b.n - a.n || (a.lastDate < b.lastDate ? 1 : a.lastDate > b.lastDate ? -1 : 0) || a.mainDep - b.mainDep);
}
