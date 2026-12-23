/**
 * Reads what is saved on the phone. A value that is damaged, half written or from another version is left out here, so
 * that no screen has to check it again: one bad row must never stop the app.
 */
import { defaultSettings, seedTimetable, type Settings, type Timetable, type TodayOverride, type TripRecord } from '../core/index.ts';
import { load } from '../bridge.ts';
import type { Learn, Session, Sync } from './store.ts';

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const str = (x: unknown): x is string => typeof x === 'string';
const all = (x: unknown, ok: (v: Json) => boolean) => Array.isArray(x) && x.every((v) => isObj(v) && ok(v));
const isDate = (x: unknown): x is string => str(x) && /^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(x);
const isDir = (x: unknown) => x === 'office' || x === 'home';
const read = (key: string) => load<unknown>(key, null);

export function readTimetable(): Timetable {
  const t = read('timetable');
  const ok = isObj(t) && Array.isArray(t.trips) && t.trips.length > 20 && all(t.trips, (x) => str(x.id) && str(x.line) && Array.isArray(x.days)
    && Array.isArray(x.stops) && x.stops.length > 0 && x.stops.every((s) => Array.isArray(s) && str(s[0]) && num(s[1])));
  return ok ? (t as unknown as Timetable) : seedTimetable;
}

export function readSession(): Session | null {
  const x = read('session');
  if (!isObj(x) || !isDate(x.date) || !isDir(x.dir) || !num(x.startedAt) || !Array.isArray(x.missed)) return null;
  const o = x.option, leg = (l: Json) => str(l.tripId) && !!l.tripId && str(l.from) && num(l.dep);
  if (o !== null && !(isObj(o) && isDir(o.dir) && num(o.reachPlace) && Array.isArray(o.legs) && o.legs.length > 0 && all(o.legs, (l) => leg(l) && str(l.to) && num(l.arr)))) return null;
  if (x.missedLegs !== undefined && !all(x.missedLegs, leg)) return null;
  return x as unknown as Session;
}

/** The numbers he can set, and how far they go. */
export const LIMITS = {
  leaveLeadMin: { min: 5, max: 60 }, officeBy: { min: 420, max: 720 }, digToOfficeMin: { min: 1, max: 45 }, homeWalkMin: { min: 1, max: 45 }, changeMin: { min: 5, max: 20 },
} as const;
/** One bad number would make every time on the screen wrong, so it goes back to the usual value. */
export function readSettings(): Settings {
  const saved = read('settings'), x: Json = isObj(saved) ? saved : {}, out: Json = { ...defaultSettings };
  for (const [k, v] of Object.entries(defaultSettings)) {
    const y = x[k], lim = k in LIMITS ? LIMITS[k as keyof typeof LIMITS] : null;
    const ok = k === 'theme' ? y === 'light' || y === 'dark' || y === 'phone' : k === 'lateAlertMin' ? y === 5 || y === 10
      : typeof y === typeof v && (typeof y !== 'number' || (num(y) && (!lim || (y >= lim.min && y <= lim.max))));
    if (ok) out[k] = y;
  }
  return out as unknown as Settings;
}

export function readToday(): TodayOverride | null {
  const x = read('today');
  return isObj(x) && isDate(x.date) && (x.mode === 'on' || x.mode === 'off') ? (x as unknown as TodayOverride) : null;
}
export function readTrips(): TripRecord[] {
  const x = read('trips');
  return Array.isArray(x) ? x.filter((t): t is TripRecord => isObj(t) && str(t.id) && isDate(t.date) && isDir(t.dir) && num(t.mainDep) && str(t.mainFrom) && num(t.reachedAt) && num(t.delayMin)
    && Array.isArray(t.trains) && t.trains.length > 0 && all(t.trains, (l) => str(l.tripId) && num(l.dep) && str(l.from))) : [];
}
export function readLearn(): Learn {
  const x = read('learn'), out: Learn = {};
  if (isObj(x)) for (const [k, v] of Object.entries(x)) if (isObj(v) && num(v.same) && num(v.changed)) out[k] = { same: v.same, changed: v.changed };
  return out;
}
export function readSync(): Sync {
  const x = read('sync');
  if (!isObj(x)) return {};
  const ok = (c: unknown) => isObj(c) && str(c.from) && num(c.oldDep) && (c.newDep == null || num(c.newDep));
  return { ...x, error: str(x.error) ? x.error : null, changes: Array.isArray(x.changes) ? x.changes.filter(ok) : [] } as Sync;
}
