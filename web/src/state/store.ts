/** The one store of the app. Everything the screens show comes from here, every change goes through commit(). */
import { useSyncExternalStore } from 'react';
import {
  choicesFor, defaultSettings, evaluate, ifMissed, isScheduleOn, localDate, minutesOf, phase, recordFrom, seedTimetable, startOffice, tick, watchPlanFor,
  type Ctx, type Evaluation, type LiveMap, type Option, type Phase, type Session as CoreSession, type Settings, type Timetable, type TodayOverride, type TripChange, type TripRecord,
} from '../core/index.ts';
import { load, native, save } from '../bridge.ts';

/**
 * `seen`: he closed the "You reached office" card. `off`: "Leave today" was switched on during this trip (the widget
 * writes it too, see SavedTrip in Kotlin). Both are kept inside the session so they survive a restart.
 */
export type Session = CoreSession & { seen?: boolean; off?: boolean };
export type Learn = Record<string, { same: number; changed: number }>;
export interface Sync { lastOkAt?: string | number | null; lastTryAt?: string | number | null; etag?: string | null; changes?: (TripChange & { at?: string | number })[]; error?: string | null }
export interface Perms { notifications: boolean; exactAlarms: boolean; battery: boolean }
export type Tab = 'today' | 'trips' | 'settings';
export type Page = { name: 'platforms'; station?: string } | { name: 'live' } | { name: 'test' } | { name: 'changes' };
export type SheetName =
  | { name: 'trip'; id: string } | { name: 'notOnTrain' }
  | { name: 'leaveLeadMin' | 'officeBy' | 'digToOfficeMin' | 'homeWalkMin' | 'changeMin' | 'officePlace' | 'widget' };
/** Test mode: a pretended clock. Lives only in memory, so nothing real is ever touched. */
export interface Test { offset: number; late: number; follow: boolean }
export interface Snack { id: number; text: string; undo?: Pick<State, 'session' | 'learn' | 'trips'> }

export interface State {
  date: string; now: number;
  settings: Settings; today: TodayOverride | null; session: Session | null; trips: TripRecord[]; learn: Learn;
  tt: Timetable; live: LiveMap; sync: Sync; syncing: boolean; perms: Perms;
  test: Test | null;
  tab: Tab; page: Page | null; sheet: SheetName | null; snack: Snack | null;
}

const MORNING_FROM = 300, MORNING_TO = 660;
const KEEP_TRIPS = 400;

/** Real time, or the pretended one in test mode. */
export const clockMs = (test: Test | null = state.test) => Date.now() + (test?.offset ?? 0);

function readTimetable(): Timetable {
  const t = load<Timetable | null>('timetable', null);
  return t && Array.isArray(t.trips) && t.trips.length > 20 ? t : seedTimetable;
}
const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export function readPerms(): Perms {
  const ok = { notifications: true, exactAlarms: true, battery: true };
  try { return { ...ok, ...(JSON.parse(native().permissions()) as Partial<Perms>) }; } catch { return ok; }
}
/** A session that cannot be read (half written, or from another version) is dropped. It must never stop the app. */
function readSession(): Session | null {
  const x = load<Session | null>('session', null);
  const ok = !!x && typeof x.date === 'string' && (x.dir === 'office' || x.dir === 'home') && Number.isFinite(x.startedAt) && Array.isArray(x.missed)
    && (x.option === null || (Array.isArray(x.option?.legs) && x.option.legs.length > 0 && x.option.legs.every((l) => !!l?.tripId && Number.isFinite(l.dep) && Number.isFinite(l.arr))));
  return ok ? x : null;
}
/** Only values of the right kind: one bad number would make every time on the screen wrong. */
function readSettings(): Settings {
  const x = load<Record<string, unknown> | null>('settings', null) ?? {}, out: Record<string, unknown> = { ...defaultSettings };
  for (const [k, v] of Object.entries(defaultSettings)) if (typeof x[k] === typeof v && (typeof v !== 'number' || Number.isFinite(x[k]))) out[k] = x[k];
  return out as unknown as Settings;
}
/** Everything that is saved on the phone. */
function readSaved() {
  return {
    settings: readSettings(),
    today: load<TodayOverride | null>('today', null),
    session: readSession(),
    trips: list<TripRecord>(load('trips', [])).filter((t) => t && typeof t.date === 'string' && Array.isArray(t.trains)),
    learn: load<Learn>('learn', {}) ?? {},
    tt: readTimetable(),
    sync: load<Sync>('sync', {}) ?? {},
  };
}

function clockOf(test: Test | null) { const d = new Date(Date.now() + (test?.offset ?? 0)); return { date: localDate(d), now: minutesOf(d) }; }

let state: State = {
  ...clockOf(null), ...readSaved(), live: {}, syncing: false, perms: readPerms(), test: null, tab: 'today', page: null, sheet: null, snack: null,
};
const listeners = new Set<() => void>();
const after = new Set<(s: State, prev: State) => void>();
export const getState = () => state;
/** Runs after every change (live polling, theme). */
export const onCommit = (fn: (s: State, prev: State) => void) => { after.add(fn); return () => void after.delete(fn); };
export function useApp<T>(select: (s: State) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l); }, () => select(state));
}

export const ctxOf = (s: State = state): Ctx => ({ tt: s.tt, date: s.date, now: s.now, settings: s.settings, live: s.live });
export const isOn = (s: State = state) => isScheduleOn(s.date, s.today);

/** Saves a finished trip once: the same trip is never added twice, not even after a restart in the middle. */
function addTrip(trips: TripRecord[], rec: TripRecord): TripRecord[] {
  const key = (r: TripRecord) => r.date + r.dir + r.trains.map((t) => t.tripId).join('+');
  if (trips.some((t) => key(t) === key(rec))) return trips;
  const id = trips.some((t) => t.id === rec.id) ? `${rec.id}-${rec.trains.map((t) => t.tripId).join('+')}` : rec.id;
  return [{ ...rec, id }, ...trips].slice(0, KEEP_TRIPS);
}

/**
 * A train that has already brought him there keeps the last delay we saw. Without this the times would jump back to
 * the timetable a few minutes after he gets down, because old reports are ignored.
 */
function keepArrived(s: State, session: Session | null): LiveMap {
  if (!session?.option || session.done || !session.delays) return s.live;
  let live = s.live;
  const ms = clockMs(s.test);
  for (const l of session.option.legs) {
    const d = session.delays[l.tripId];
    if (!d || l.arr + d > s.now) continue;
    const seen = live[l.tripId];
    if (seen?.ok && seen.delayMin === d && ms - (seen.updatedAt ?? 0) <= 60000) continue;
    live = { ...live, [l.tripId]: { tripId: l.tripId, fetchedAt: ms, ...seen, ok: true, delayMin: d, updatedAt: ms } };
  }
  return live;
}

/** The last minute something happened in a trip for which he has no train now. */
const lastMove = (x: Session) => Math.max(x.startedAt, x.chosenAt ?? 0, ...(x.missedLegs ?? []).map((l) => l.dep));

/** Brings the session in line with the clock, the live data and the timetable. All decisions are made by core. */
function settle(s: State): State {
  let session = s.session, trips = s.trips, live = s.live;
  if (session && session.date !== s.date) {
    // A trip from an earlier day that ended while the app was closed. There is no session on a day that was off.
    if (!session.done && session.option && !session.needChoice && !session.off)
      trips = addTrip(trips, recordFrom(session, evaluate(session.option, {}, s.tt, session.date, 1439, s.settings)));
    session = null;
  }
  if (!isOn(s)) {
    if (session && !session.done && !session.off) session = { ...session, off: true };
  } else {
    const c = ctxOf(s);
    if (session?.off) {
      const { off: _off, ...on } = session;
      // On again: the trip goes on, unless it would have ended in the meantime. Then he did not take it.
      session = on.option && phase(on, evaluate(on.option, live, s.tt, s.date, s.now, s.settings), s.now, s.settings) === 'done' ? null : on;
    }
    if (session && !session.done && !session.option && (session.dir === 'office' ? s.now >= MORNING_TO : s.now > lastMove(session) + 60)) session = null;
    if (!session && s.now >= MORNING_FROM && s.now < MORNING_TO && !trips.some((t) => t.date === s.date && t.dir === 'office')) {
      const fresh: Session = startOffice(s.test && !s.test.follow ? { ...c, followRoutine: false } : c);
      if (!fresh.done) session = fresh;
    }
    if (session && !session.done) {
      live = keepArrived(s, session);
      const next: Session = tick(session, { ...c, live });
      if (next.done && next.option)
        trips = addTrip(trips, recordFrom(next, evaluate(next.option, live, s.tt, s.date, s.now, s.settings)));
      session = next;
    }
  }
  return session === s.session && trips === s.trips && live === s.live ? s : { ...s, session, trips, live };
}
let lastUsual = '', lastWatch = '';
function tellWatch(json: string) { lastWatch = json; native().setWatch(json); }
/** What is on the phone now. A value that could not be saved stays different here and is tried again with the next change. */
const onPhone = (s: State) => ({ trips: s.trips, learn: s.learn, session: s.session, settings: s.settings, today: s.today });
let saved = onPhone(state);
function put<K extends keyof typeof saved>(key: K, value: (typeof saved)[K], write: () => void) {
  if (saved[key] === value) return;
  try { write(); saved = { ...saved, [key]: value }; } catch (e) { console.error(e); }
}
function persist(s: State) {
  for (const k of ['trips', 'learn', 'session', 'settings'] as const) put(k, s[k], () => save(k, s[k]));
  put('today', s.today, () => native().setToday(s.today ? JSON.stringify(s.today) : ''));
  // Android keeps the usual morning and the plan of today apart. It must know both, also when he only opens the app in
  // the middle of a trip: tomorrow morning the alert comes from the first one. "Leave today" is checked by Android.
  const usual = JSON.stringify(watchPlanFor(null, s.tt, s.date, s.settings)), watch = JSON.stringify(watchPlanFor(s.session, s.tt, s.date, s.settings));
  if (usual !== lastUsual) { lastUsual = usual; tellWatch(usual); }
  if (watch !== lastWatch) tellWatch(watch);
}

/** He never looks at a dead screen: a plan that cannot be worked out is started again, at last with the timetable of the app. */
function settleSafely(s: State): State {
  try { return settle(s); } catch (e) { console.error(e); }
  try { return settle({ ...s, session: null }); } catch (e) { console.error(e); }
  return settle({ ...s, session: null, tt: seedTimetable });
}
export function commit(patch: Partial<State>) {
  const prev = state;
  state = settleSafely({ ...prev, ...patch });
  // A full phone does not stop the app.
  try {
    if (!state.test) persist(state);
    else put('settings', state.settings, () => save('settings', state.settings));
  } catch (e) { console.error(e); }
  listeners.forEach((l) => l());
  after.forEach((f) => f(state, prev));
}

/** Called every second. Does nothing until the minute (or the day) changes. */
export function clockTick() {
  const c = clockOf(state.test);
  if (c.now !== state.now || c.date !== state.date) commit(c);
}

export function startTest(test: Test) {
  commit({ test, ...clockOf(test), session: null, today: null, live: {}, tab: 'today', page: null, sheet: null, snack: null });
}
export function changeTest(p: Partial<Test>) {
  if (!state.test) return;
  const test = { ...state.test, ...p };
  commit({ test, ...clockOf(test), live: p.late === undefined ? state.live : {} });
}
/** Back to the real time: everything is read again from the phone, the pretended trip is thrown away. */
export function stopTest() {
  if (!state.test) return;
  const real = readSaved();
  saved = { ...saved, ...real };
  state = { ...state, ...real, test: null, live: {}, ...clockOf(null), page: null, sheet: null, snack: null, tab: 'today' };
  commit({});
}

/** Reads again what Android may have changed while the app was in the background. */
export function reloadFromPhone(what: 'today' | 'timetable' | 'all') {
  const p: Partial<State> = { ...clockOf(state.test) };
  if (what !== 'today') {
    p.sync = load<Sync>('sync', {}) ?? {};
    const tt = readTimetable();
    if (tt.fetchedAt !== state.tt.fetchedAt || tt.trips.length !== state.tt.trips.length) p.tt = tt;
  }
  if (what !== 'timetable') {
    p.perms = readPerms();
    const today = load<TodayOverride | null>('today', null);
    // It came from the phone, so it is not written back.
    if (!state.test && JSON.stringify(today) !== JSON.stringify(state.today)) { state = { ...state, today }; saved = { ...saved, today }; }
  }
  commit(p);
}

/* ---------- derived ---------- */
export interface Trip { session: Session; option: Option; ev: Evaluation; phase: Phase }
function memo<A extends unknown[], R>(fn: (...a: A) => R) {
  let last: A | null = null, out: R;
  return (...a: A): R => { if (!last || a.some((x, i) => x !== last![i])) { out = fn(...a); last = a; } return out; };
}
const derive = memo((session: Session | null, live: LiveMap, tt: Timetable, date: string, now: number, settings: Settings): Trip | null => {
  if (!session?.option) return null;
  const ev = evaluate(session.option, live, tt, date, now, settings);
  return { session, option: session.option, ev, phase: phase(session, ev, now, settings) };
});
/** The running trip with its delays and phase, or null. */
export const tripOf = (s: State) => derive(s.session, s.live, s.tt, s.date, s.now, s.settings);
const chooseList = memo((session: Session, live: LiveMap, tt: Timetable, date: string, now: number, settings: Settings) => {
  const list = choicesFor(session, { tt, date, now, settings, live });
  // Still at home: a train that leaves before he can walk to the station is no choice.
  if (session.dir !== 'office' || derive(session, live, tt, date, now, settings)?.phase !== 'before') return list;
  return list.filter((o) => evaluate(o, live, tt, date, now, settings).legs[0]!.dep >= now + settings.homeWalkMin);
});
export const choicesOf = (s: State): Option[] => (s.session ? chooseList(s.session, s.live, s.tt, s.date, s.now, s.settings) : []);
const missList = memo((session: Session, live: LiveMap, tt: Timetable, date: string, now: number, settings: Settings) => ifMissed(session, { tt, date, now, settings, live }));
/** Rows of "If you miss it". */
export const backupsOf = (s: State): Option[] => (s.session?.option ? missList(s.session, s.live, s.tt, s.date, s.now, s.settings) : []);
