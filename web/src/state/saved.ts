/**
 * Reads what is saved on the phone. A value that is damaged, half written or from another version is left out here, so
 * that no screen has to check it again: one bad row must never stop the app.
 */
import {
  defaultSettings, downLeadOf, notesOf, soundsOf, seedTimetable,
  type Answer, type Contact, type DayMark, type Days, type Health, type PlaceCheck, type Reminder, type Settings, type Timetable, type TodayOverride, type TripRecord, type Wake,
} from '../core/index.ts';
import { load } from '../bridge.ts';
import type { Learn, Session, Sync, Update } from './store.ts';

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
  if (x.before !== undefined && !(isObj(x.before) && all(x.before.legs, leg))) delete x.before;
  // Half of a missed stop is worse than none: then he goes on with the plan he had.
  if (x.stuck !== undefined && !(isObj(x.stuck) && str(x.stuck.tripId) && str(x.stuck.at) && str(x.stuck.next) && num(x.stuck.arr) && o !== null && (x.stuck.option === null || (isObj(x.stuck.option) && Array.isArray(x.stuck.option.legs) && all(x.stuck.option.legs, leg))))) delete x.stuck;
  if (x.overshot !== undefined && !(isObj(x.overshot) && str(x.overshot.at) && str(x.overshot.tripId))) delete x.overshot;
  if (x.bag !== undefined && !(isObj(x.bag) && str(x.bag.trip) && typeof x.bag.up === 'boolean')) delete x.bag;
  if (x.lost !== undefined && !(isObj(x.lost) && num(x.lost.dep))) delete x.lost;
  if (x.stay !== undefined && !(isObj(x.stay) && isObj(x.stay.option) && isDir(x.stay.option.dir) && num(x.stay.option.reachPlace) && Array.isArray(x.stay.option.legs) && x.stay.option.legs.length > 0 && all(x.stay.option.legs, (l) => leg(l) && str(l.to) && num(l.arr)))) delete x.stay;
  if (x.said !== undefined && !(Array.isArray(x.said) && x.said.every(str))) delete x.said;
  if (x.downs !== undefined && !(Array.isArray(x.downs) && x.downs.every(str))) delete x.downs;
  return x as unknown as Session;
}

/** The numbers he can set, and how far they go. */
export const LIMITS = {
  leaveLeadMin: { min: 5, max: 60 }, officeBy: { min: 420, max: 720 }, digToOfficeMin: { min: 1, max: 45 }, homeWalkMin: { min: 1, max: 45 }, changeMin: { min: 5, max: 20 },
  wakeBeforeMin: { min: 5, max: 60 }, morningUntil: { min: 480, max: 660 }, lastCallMin: { min: 0, max: 15 },
} as const;
/** One bad number would make every time on the screen wrong, so it goes back to the usual value. */
export function readSettings(saved: unknown = read('settings')): Settings {
  const x: Json = isObj(saved) ? saved : {}, out: Json = { ...defaultSettings };
  for (const [k, v] of Object.entries(defaultSettings)) {
    const y = x[k], lim = k in LIMITS ? LIMITS[k as keyof typeof LIMITS] : null;
    const ok = k === 'theme' ? y === 'light' || y === 'dark' || y === 'phone' : k === 'lateAlertMin' ? y === 5 || y === 10
      : k === 'location' ? y === 'off' || y === 'open' || y === 'always' : k === 'passUntil' ? y === '' || isDate(y)
      : typeof y === typeof v && (typeof y !== 'number' || (num(y) && (!lim || (y >= lim.min && y <= lim.max))));
    if (k === 'sounds') out[k] = soundsOf(y); else if (k === 'downLead') out[k] = downLeadOf(y); else if (ok) out[k] = y;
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
    && Array.isArray(t.trains) && t.trains.length > 0 && all(t.trains, (l) => str(l.tripId) && num(l.dep) && str(l.from)))
    .map((t) => { const { crowd: _1, seatAt: _2, stood: _3, out: _4, became: _5, pf: _6, downs: _7, overshot: _8, ...rest } = t; return { ...rest, ...notesOf(t as unknown as Json) }; }) : [];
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

/* ---------- since V2. Nothing of it is on a phone that comes from V1. ---------- */
export function readDays(): Days {
  const x = read('days'), out: Days = {};
  if (isObj(x)) for (const [date, m] of Object.entries(x)) {
    if (!isDate(date) || !isObj(m) || (m.kind !== 'leave' && m.kind !== 'holiday' && m.kind !== 'work')) continue;
    const by = num(m.officeBy) && m.officeBy >= LIMITS.officeBy.min && m.officeBy <= LIMITS.officeBy.max ? { officeBy: m.officeBy } : {};
    out[date] = { kind: m.kind, ...by } satisfies DayMark;
  }
  return out;
}
export function readAsked(): Record<string, true> {
  const x = read('asked');
  return isObj(x) ? Object.fromEntries(Object.keys(x).filter((k) => isDate(k) && x[k] === true).map((k) => [k, true as const])) : {};
}
export function readHealth(): Health {
  const x = read('health');
  if (!isObj(x)) return { lastOkDay: null, badDays: [] };
  const today = isDate(x.day) && num(x.tried) && num(x.ok) ? { day: x.day, tried: x.tried, ok: x.ok } : {};
  return { lastOkDay: isDate(x.lastOkDay) ? x.lastOkDay : null, badDays: Array.isArray(x.badDays) ? x.badDays.filter(isDate) : [], ...today };
}
/** trains he found out to be AC trains */
export function readAC(): string[] { const x = read('ac'); return Array.isArray(x) ? [...new Set(x.filter((i): i is string => str(i) && !!i))].slice(-200) : []; }
const WHAT = ['left', 'on', 'off', 'stuck', 'thane', 'elsewhere', 'seat', 'easy', 'push', 'bag'];
/** Taps while the app was closed. Unknown ones are dropped here. */
export function readAnswers(): Answer[] {
  const x = read('answers');
  return Array.isArray(x) ? x.filter((a): a is Answer => isObj(a) && isDate(a.date) && Number.isInteger(a.at) && (a.at as number) >= 0 && (a.at as number) < 1440 && WHAT.includes(a.what as string) && (a.tripId === undefined || str(a.tripId))) : [];
}
export const KEEP_PLACES = 40;
export function readPlaces(): PlaceCheck[] {
  const x = read('places');
  return Array.isArray(x) ? x.filter((p): p is PlaceCheck => isObj(p) && isDate(p.date) && str(p.tripId) && str(p.station) && num(p.at) && (p.result === 'left' || p.result === 'still' || p.result === 'unknown')).slice(0, KEEP_PLACES) : [];
}
export function readContacts(): Contact[] {
  const x = read('contacts');
  return Array.isArray(x) ? x.filter((c): c is Contact => isObj(c) && (c.id === 'office' || c.id === 'home' || c.id === 'friend') && str(c.name) && str(c.phone)) : [];
}
export function readRemind(): Reminder | null {
  const x = read('remind');
  return isObj(x) && isDate(x.date) && num(x.at) && num(x.leaveBy) && num(x.seatDep) && num(x.home) ? (x as unknown as Reminder) : null;
}
export function readNoticeSeen(): string[] {
  const x = read('noticeSeen');
  return Array.isArray(x) ? x.filter(str).slice(-60) : [];
}
export function readWakes(): Wake[] {
  const x = read('wakes');
  return Array.isArray(x) ? x.filter((w): w is Wake => isObj(w) && num(w.at) && str(w.why) && num(w.net) && num(w.ms)) : [];
}
export function readUpdate(): Update {
  const x = read('update');
  if (!isObj(x) || !str(x.day)) return { day: '', info: null };
  const i = x.info;
  return { day: x.day, info: isObj(i) && str(i.versionName) && i.versionName ? { versionName: i.versionName, notes: Array.isArray(i.notes) ? i.notes.filter(str) : [], ...(num(i.versionCode) ? { versionCode: i.versionCode } : {}), ...(num(i.size) ? { size: i.size } : {}) } : null };
}
