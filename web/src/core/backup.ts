/** His data in one file, and reading it back. A file that is not exactly right is refused: nothing half is ever brought back. */
import type { Backup, Contact, Days, Settings, TripRecord } from './types.ts';
import type { BackupInput } from './params.ts';
import { defaultSettings, downLeadOf, soundsOf } from './settings.ts';
import { addDays } from './time.ts';
import { notesOf } from './notes.ts';

const MAX_TEXT = 5_000_000, MAX_TRIPS = 400;

export function makeBackup(a: BackupInput): Backup {
  return { app: 'GoLocal', v: 1, savedAt: a.savedAt, settings: a.settings, trips: a.trips, learn: a.learn, days: a.days, contacts: a.contacts, asked: a.asked };
}

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const str = (x: unknown, max = 300): x is string => typeof x === 'string' && x.length <= max;
const int = (x: unknown, min: number, max: number): x is number => Number.isInteger(x) && (x as number) >= min && (x as number) <= max;
const one = (x: unknown, ...of: unknown[]) => of.includes(x);
const isDate = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(x) && addDays(x, 0) === x;
const bool = (x: unknown) => typeof x === 'boolean';
const minute = (x: unknown) => int(x, 0, 3000);

const SETTING: { [K in keyof Settings]: (x: unknown) => boolean } = {
  theme: (x) => one(x, 'light', 'dark', 'phone'), leaveLeadMin: (x) => int(x, 0, 120), lateAlertMin: (x) => one(x, 5, 10), officeBy: (x) => int(x, 0, 1439),
  digToOfficeMin: (x) => int(x, 0, 120), homeWalkMin: (x) => int(x, 0, 120), changeMin: (x) => int(x, 5, 60), seatExtraMaxMin: (x) => int(x, 0, 120),
  alerts: bool, vibrate: bool, officePlace: (x) => str(x), wakeBeforeMin: (x) => int(x, 0, 180), morningUntil: (x) => int(x, 0, 1439), lastCallMin: (x) => int(x, 0, 60),
  sounds: (x) => soundsOf(x, true) != null, downLead: (x) => downLeadOf(x, true) != null, lockStep: bool, location: (x) => one(x, 'off', 'open', 'always'), passUntil: (x) => x === '' || isDate(x), autoUpdate: bool,
};
/** Settings that did not exist in V1 get their usual value. A value that makes no sense: null. */
function readSettings(x: unknown): Settings | null {
  if (!isObj(x)) return null;
  const out: Json = { ...defaultSettings };
  for (const [k, ok] of Object.entries(SETTING)) {
    if (!Object.hasOwn(x, k)) continue;
    if (!ok(x[k])) return null;
    out[k] = k === 'sounds' ? soundsOf(x[k], true) : k === 'downLead' ? downLeadOf(x[k], true) : x[k];
  }
  return out as unknown as Settings;
}

const isTrain = (x: unknown) => isObj(x) && str(x.tripId, 40) && !!x.tripId && minute(x.dep) && str(x.from, 12);
const isTrip = (x: unknown): x is Json => isObj(x) && str(x.id) && !!x.id && isDate(x.date) && one(x.dir, 'office', 'home') && one(x.kind, 'seat', 'direct', 'nerul', 'vashi', 'via')
  && Array.isArray(x.trains) && x.trains.length > 0 && x.trains.length <= 6 && x.trains.every(isTrain) && minute(x.mainDep) && str(x.mainFrom, 12) && minute(x.reachedAt)
  && int(x.delayMin, 0, 1440) && one(x.seat, null, 'seat', 'standing') && one(x.sameTrain, null, 'same', 'changed');
const isContact = (x: unknown): x is Json => isObj(x) && one(x.id, 'office', 'home', 'friend') && str(x.name, 100) && str(x.phone, 30);

/** Every value checked and copied. Null as soon as one is wrong. */
function table<T>(x: unknown, key: (k: string) => boolean, value: (v: unknown) => T | null): Record<string, T> | null {
  if (!isObj(x)) return null;
  const out: Record<string, T> = {};
  for (const [k, v] of Object.entries(x)) {
    const y = key(k) ? value(v) : null;
    if (y === null) return null;
    out[k] = y;
  }
  return out;
}

export function readBackup(text: string): Backup | null {
  if (typeof text !== 'string' || text.length > MAX_TEXT) return null;
  let x: unknown;
  try { x = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return null; }
  if (!isObj(x) || x.app !== 'GoLocal' || x.v !== 1 || !str(x.savedAt, 60) || !Number.isFinite(Date.parse(x.savedAt))) return null;
  const settings = readSettings(x.settings);
  const count = (v: unknown) => int(v, 0, 100000);
  const learn = table(x.learn, (k) => /^[A-Z]{1,8}$/.test(k), (v) => (isObj(v) && count(v.same) && count(v.changed) ? { same: v.same as number, changed: v.changed as number } : null));
  const days = table(x.days, isDate, (v) => (isObj(v) && one(v.kind, 'leave', 'holiday', 'work') && (v.officeBy === undefined || int(v.officeBy, 0, 1439))
    ? { kind: v.kind, ...(v.officeBy === undefined ? {} : { officeBy: v.officeBy }) } as NonNullable<Days[string]> : null));
  const asked = table(x.asked, isDate, (v) => (v === true ? true as const : null));
  if (!settings || !learn || !days || !asked || !Array.isArray(x.trips) || !x.trips.every(isTrip) || !Array.isArray(x.contacts) || !x.contacts.every(isContact)) return null;
  const twice = (l: Json[]) => new Set(l.map((t) => t.id)).size !== l.length;
  if (twice(x.trips) || twice(x.contacts)) return null;
  const trips = x.trips.slice(0, MAX_TRIPS).map((t) => ({
    id: t.id, date: t.date, dir: t.dir, kind: t.kind, trains: (t.trains as Json[]).map((l) => ({ tripId: l.tripId, dep: l.dep, from: l.from })),
    mainDep: t.mainDep, mainFrom: t.mainFrom, reachedAt: t.reachedAt, delayMin: t.delayMin, seat: t.seat, sameTrain: t.sameTrain, ...notesOf(t),
  })) as TripRecord[];
  const contacts = x.contacts.map((c) => ({ id: c.id, name: c.name, phone: c.phone })) as Contact[];
  return { app: 'GoLocal', v: 1, savedAt: x.savedAt, settings, trips, learn, days, contacts, asked };
}
