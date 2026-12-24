/** The one store of the app. Everything the screens show comes from here, every change goes through commit(). */
import { useSyncExternalStore } from 'react';
import {
  withAC, boardDays, choicesFor, daySettings, evaluate, ifMissed, isOnDay, localDate, minutesOf, noSign, phase, quicker, recordFrom, rideStops, stageOf, seedTimetable, startOffice, tick, travelled, watchWeek,
  type Backup, type Contact, type Ctx, type Days, type Evaluation, type Health, type Leg, type LineInfo, type LiveMap, type Option, type Phase, type PlaceCheck, type Reminder, type Session as CoreSession, type Stage, type StationCode, type Settings, type Timetable, type TodayOverride, type TripChange, type TripRecord,
} from '../core/index.ts';
import type { Dir, Where } from '../core/index.ts';
import { native, save } from '../bridge.ts';
import {
  readAC, readAsked, readContacts, readDays, readHealth, readLearn, readNoticeSeen, readPlaces, readRemind, readSession, readSettings, readSync, readTimetable, readToday, readTrips, readUpdate,
} from './saved.ts';

/**
 * `seen`: he closed the "You reached office" card. `off`: "Leave today" was switched on during this trip (the widget
 * writes it too, see SavedTrip in Kotlin). `leftHome`: he said so, no last call. `coming`: trains he sees coming although
 * they send no report. `stopped`: he stopped the trip to office, so no new one begins by itself this morning. All are kept
 * inside the session so they survive a restart.
 */
export type Session = CoreSession & { seen?: boolean; off?: boolean; leftHome?: boolean; coming?: string[]; stopped?: boolean };
export type Learn = Record<string, { same: number; changed: number }>;
export interface Sync { lastOkAt?: string | number | null; lastTryAt?: string | number | null; etag?: string | null; changes?: (TripChange & { at?: string | number })[]; error?: string | null }
export interface Perms { notifications: boolean; exactAlarms: boolean; battery: boolean; location: 'off' | 'open' | 'always' }
/** A new version of the app. `day`: when it was looked for by itself the last time. */
export interface UpdateInfo { versionCode?: number; versionName: string; notes: string[]; size?: number }
export interface Update { day: string; info: UpdateInfo | null; busy?: boolean; progress?: number | null; error?: string | null; /** he asked, and there is none */ none?: boolean }
export type Tab = 'today' | 'trips' | 'settings';
export type SettingsPage = 'works' | 'alerts' | 'location' | 'rules' | 'messages' | 'timetable' | 'backup' | 'update' | 'battery' | 'check';
/** `up`: the page he came from, for the back button. */
export type Page = ({ name: 'platforms'; station?: string } | { name: 'others'; tripId: string } | { name: 'quicker' } | { name: 'aboard'; dir: Dir; where: Where; station?: string } | { name: 'live' | 'test' | 'changes' | 'days' | 'crowd' | SettingsPage }) & { up?: Page };
export type SheetName =
  | { name: 'trip'; id: string } | { name: 'notOnTrain' }
  | { name: 'day'; date: string } | { name: 'contact'; id: Contact['id'] } | { name: 'restore'; backup: Backup }
  | { name: 'more'; tab?: 'map' | 'trains' | 'crowd' | 'help' }
  | { name: 'line' | 'tell' | 'pass' | 'update' | 'cards' }
  | { name: 'leaveLeadMin' | 'officeBy' | 'digToOfficeMin' | 'homeWalkMin' | 'changeMin' | 'wakeBeforeMin' | 'morningUntil' | 'officePlace' | 'widget' };
/** Test mode: a pretended clock. Lives only in memory, so nothing real is ever touched. */
export interface Test { offset: number; late: number; follow: boolean; show?: Show; /** every start of the test is a new run */ run?: number }
/** What the test pretends besides the time: the cards that come only on special days. */
export type Show = 'holiday' | 'sign' | 'line' | 'place' | 'pass' | 'call';
export interface Snack { id: number; text: string; undo?: Partial<State> }

export interface State {
  date: string; now: number;
  settings: Settings; today: TodayOverride | null; session: Session | null; trips: TripRecord[]; learn: Learn;
  days: Days; asked: Record<string, true>; health: Health; places: PlaceCheck[]; contacts: Contact[]; remind: Reminder | null; noticeSeen: string[];
  /** state of the lines, only as long as the app is open */
  line: LineInfo | null; lineBusy: boolean; update: Update;
  /** the timetable of the phone, with the trains in `ac` marked as AC trains */
  tt: Timetable; ac: string[]; live: LiveMap; sync: Sync; syncing: boolean; perms: Perms;
  test: Test | null;
  tab: Tab; page: Page | null; sheet: SheetName | null; snack: Snack | null;
  /** He went from the trip to the main screen, the trip goes on. The moment he left at: "look", "sit1". */
  away: string | null;
}

const MORNING_FROM = 300;
/** The trip to office begins by itself only before 11:00. */
export const MORNING_TO = 660;
const KEEP_TRIPS = 400;

/** Real time, or the pretended one in test mode. */
export const clockMs = (test: Test | null = state.test) => Date.now() + (test?.offset ?? 0);

export function readPerms(): Perms {
  const ok: Perms = { notifications: true, exactAlarms: true, battery: true, location: 'off' };
  try { return { ...ok, ...(JSON.parse(native().permissions()) as Partial<Perms>) }; } catch { return ok; }
}
/** Everything that is saved on the phone. */
const readSaved = () => ({
  ac: readAC(),
  settings: readSettings(), today: readToday(), session: readSession(), trips: readTrips(), learn: readLearn(), tt: withAC(readTimetable(), readAC()), sync: readSync(),
  days: readDays(), asked: readAsked(), health: readHealth(), places: readPlaces(), contacts: readContacts(), remind: readRemind(), noticeSeen: readNoticeSeen(), update: readUpdate(),
});

export function clockOf(test: Test | null) { const d = new Date(Date.now() + (test?.offset ?? 0)); return { date: localDate(d), now: minutesOf(d) }; }

let state: State = {
  ...clockOf(null), ...readSaved(), live: {}, line: null, lineBusy: false, syncing: false, perms: readPerms(), test: null, tab: 'today', page: null, sheet: null, snack: null, away: null,
};
function memo<A extends unknown[], R>(fn: (...a: A) => R) {
  let last: A | null = null, out: R;
  return (...a: A): R => { if (!last || a.some((x, i) => x !== last![i])) { out = fn(...a); last = a; } return out; };
}
const listeners = new Set<() => void>();
const after = new Set<(s: State, prev: State) => void>();
export const getState = () => state;
/** Runs after every change (live polling, theme). */
export const onCommit = (fn: (s: State, prev: State) => void) => { after.add(fn); return () => void after.delete(fn); };
export function useApp<T>(select: (s: State) => T): T {
  return useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l); }, () => select(state));
}

/** His settings with the office time of this day. */
export const prefsOf = memo((settings: Settings, days: Days, date: string) => daySettings(settings, days, date));
export const prefs = (s: State = state) => prefsOf(s.settings, s.days, s.date);
export const ctxOf = (s: State = state): Ctx => ({ tt: s.tt, date: s.date, now: s.now, settings: prefs(s), live: s.live, days: s.days });
export const isOn = (s: State = state) => isOnDay(s.date, s.today, s.days);
/** What the day does by itself, without the switch of today. */
export const dayIsOn = (s: State, date = s.date) => isOnDay(date, null, s.days);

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

/**
 * No net, or the app was closed in between: the last delay we saw counts until something newer comes. A late train does not
 * get faster because nobody can ask about it.
 */
function keepSeen(s: State, session: Session, live: LiveMap): LiveMap {
  const ms = clockMs(s.test);
  // Every train of this trip, also one that he does not take now: a list must not say something else than the plan.
  for (const [tripId, d] of Object.entries(session.delays ?? {})) {
    const seen = live[tripId];
    if (!d || typeof d !== 'number' || seen?.ok) continue;
    // Six minutes old: known, but not news.
    live = { ...live, [tripId]: { tripId, fetchedAt: seen?.fetchedAt ?? 0, ok: true, delayMin: d, updatedAt: ms - 6 * 60000, ...(seen?.reason ? { miss: seen.reason } : {}) } };
  }
  return live;
}

/** The train he said he is in sends no report: its delay stays the one worked out from the station he named. */
function keepTold(s: State, session: Session, live: LiveMap): LiveMap {
  const id = session.told, d = id && session.delays?.[id], l = id ? live[id] : undefined, ms = clockMs(s.test);
  if (!id || d == null || typeof d !== 'number' || (l?.ok && ms - (l.updatedAt ?? 0) <= (l.told ? 60000 : 5 * 60000))) return live;
  return { ...live, [id]: { tripId: id, fetchedAt: l?.fetchedAt ?? 0, ok: true, told: true, delayMin: d, updatedAt: ms } };
}

/** The last minute something happened in a trip for which he has no train now. */
const lastMove = (x: Session) => Math.max(x.startedAt, x.chosenAt ?? 0, ...(x.missedLegs ?? []).map((l) => l.dep));

/** Brings the session in line with the clock, the live data and the timetable. All decisions are made by core. */
function settle(s: State): State {
  let session = s.session, trips = s.trips, live = s.live;
  const settings = prefs(s);
  if (session && session.date !== s.date) {
    // A trip from an earlier day that ended while the app was closed. There is no session on a day that was off.
    if (!session.done && session.option && !session.needChoice && !session.off && travelled(session, s.places))
      trips = addTrip(trips, recordFrom(session, evaluate(session.option, {}, s.tt, session.date, 1439, prefsOf(s.settings, s.days, session.date))));
    session = null;
  }
  if (!isOn(s)) {
    if (session && !session.done && !session.off) session = { ...session, off: true };
  } else {
    const c = ctxOf(s);
    if (session?.off) {
      const { off: _off, ...on } = session;
      // On again: the trip goes on, unless it would have ended in the meantime. Then he did not take it.
      session = on.option && phase(on, evaluate(on.option, live, s.tt, s.date, s.now, settings), s.now, settings) === 'done' ? null : on;
    }
    if (session && !session.done && !session.option && (session.dir === 'office' ? s.now >= MORNING_TO : s.now > lastMove(session) + 60)) session = null;
    if (!session && s.now >= MORNING_FROM && s.now < MORNING_TO && !trips.some((t) => t.date === s.date && t.dir === 'office')) {
      const fresh: Session = startOffice(s.test && !s.test.follow ? { ...c, followRoutine: false } : c);
      if (!fresh.done) session = fresh;
    }
    if (session && !session.done) {
      live = keepTold(s, session, keepSeen(s, session, keepArrived(s, session)));
      const next: Session = tick(session, { ...c, live });
      // He was still at the station and never got in: nothing to save.
      if (next.done && next.option && travelled(next, s.places))
        trips = addTrip(trips, recordFrom(next, evaluate(next.option, live, s.tt, s.date, s.now, settings)));
      session = next;
    }
  }
  const remind = s.remind && (s.remind.date !== s.date || s.now > s.remind.leaveBy || !isOn(s)) ? null : s.remind;
  return session === s.session && trips === s.trips && live === s.live && remind === s.remind ? s : { ...s, session, trips, live, remind };
}
let lastWatch = '';
/** Kept only when Android really has it, so a failed one is told again with the next change. */
function tellWatch(json: string) { native().setWatch(json); lastWatch = json; }
/** What is on the phone now. A value that could not be saved stays different here and is tried again with the next change. */
const onPhone = (s: State) => ({
  trips: s.trips, learn: s.learn, session: s.session, settings: s.settings, today: s.today,
  days: s.days, asked: s.asked, health: s.health, places: s.places, contacts: s.contacts, noticeSeen: s.noticeSeen, remind: s.remind, ac: s.ac,
});
let saved = onPhone(state);
function put<K extends keyof typeof saved>(key: K, value: (typeof saved)[K], write: () => void) {
  if (saved[key] === value) return;
  try { write(); saved = { ...saved, [key]: value }; } catch (e) { console.error(e); }
}
function persist(s: State) {
  for (const k of ['trips', 'learn', 'session', 'settings', 'days', 'asked', 'health', 'places', 'contacts', 'noticeSeen', 'ac'] as const) {
    // A finished trip that could not be added to Trips stays open on the phone. Else it would be lost with a restart.
    if (k === 'session' && s.session?.done && saved.trips !== s.trips) continue;
    put(k, s[k], () => save(k, s[k]));
  }
  put('today', s.today, () => native().setToday(s.today ? JSON.stringify(s.today) : ''));
  put('remind', s.remind, () => native().setReminder(s.remind ? JSON.stringify(s.remind) : ''));
  // Today, the next days and the usual morning, so that every alarm is right without opening the app again.
  const watch = JSON.stringify(watchWeek({ session: s.session, tt: s.tt, date: s.date, settings: s.settings, days: s.days, today: s.today, health: s.health, now: s.now, asked: s.asked, boards: boardsOf(s) }));
  if (watch !== lastWatch) tellWatch(watch);
}

/** He never looks at a dead screen: a plan that cannot be worked out is started again, at last with the timetable of the app. */
function settleSafely(s: State): State {
  try { return settle(s); } catch (e) { console.error(e); }
  try { return settle({ ...s, session: null }); } catch (e) { console.error(e); }
  return settle({ ...s, session: null, tt: withAC(seedTimetable, s.ac) });
}
/** A sheet about something that is over closes. Else it would take one press of the back button, or open again by itself later. */
function fitSheet(s: State): State {
  const name = s.sheet?.name;
  // The trip he had left for the main screen is over: the next one begins on its own screen.
  if (s.away && (!s.session || s.session.done || !isOn(s))) s = { ...s, away: null };
  if (name === 'tell' && (!s.session || s.session.done || !isOn(s))) return { ...s, sheet: null };
  // Out of the train, or the trip is over: that list is about nothing.
  if (s.page?.name === 'quicker' && (!s.session || !isOn(s) || !quicker(s.session, ctxOf(s)))) s = { ...s, page: null };
  if (s.page?.name === 'others' && !s.session?.option?.legs.some((l) => l.tripId === (s.page as { tripId: string }).tripId)) s = { ...s, page: null };
  if (name === 'trip' ? s.trips.some((t) => t.id === (s.sheet as { id: string }).id) : name !== 'notOnTrain') return s;
  return name === 'notOnTrain' && isOn(s) && s.session && !s.session.done ? s : { ...s, sheet: null };
}
export function commit(patch: Partial<State>) {
  const prev = state;
  state = fitSheet(settleSafely({ ...prev, ...patch }));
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

let runs = 0;
export function startTest(t: Test) {
  const test = { ...t, run: ++runs }, c = clockOf(test);
  // His real trips are shown, but nothing of the pretended day: a trip saved today, or in the last test, would end this one before it begins.
  const days = readDays();
  if (t.show !== undefined) delete days[c.date];
  commit({
    test, ...c, session: null, today: null, trips: readTrips().filter((x) => x.date !== c.date), learn: readLearn(), live: {}, tab: 'today', page: null, sheet: null, snack: null, away: null,
    line: null, places: [], noticeSeen: [], remind: null, health: { lastOkDay: null, badDays: [] }, days: t.show === 'holiday' ? {} : days, asked: t.show === 'holiday' ? {} : readAsked(),
  });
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
  commit({ ...real, test: null, live: {}, line: null, ...clockOf(null), page: null, sheet: null, snack: null, away: null, tab: 'today' });
}

/** Reads again what Android may have changed while the app was in the background. */
export function reloadFromPhone(what: 'today' | 'timetable' | 'all') {
  const p: Partial<State> = { ...clockOf(state.test) };
  if (what !== 'today') {
    p.sync = readSync();
    const tt = readTimetable();
    if (tt.fetchedAt !== state.tt.fetchedAt || tt.trips.length !== state.tt.trips.length) p.tt = withAC(tt, state.ac);
  }
  if (what !== 'timetable') {
    p.perms = readPerms();
    const today = readToday();
    // It came from the phone, so it is not written back.
    if (!state.test && JSON.stringify(today) !== JSON.stringify(state.today)) { state = { ...state, today }; saved = { ...saved, today }; }
  }
  // Checks that Android made while the app was closed.
  if (what === 'all' && !state.test) {
    const got = { health: readHealth(), places: readPlaces(), remind: readRemind() };
    for (const k of ['health', 'places', 'remind'] as const) if (saved[k] === state[k] && JSON.stringify(got[k]) !== JSON.stringify(state[k])) { state = { ...state, [k]: got[k] }; saved = { ...saved, [k]: got[k] }; }
  }
  commit(p);
}
/* ---------- derived ---------- */
export interface Trip { session: Session; option: Option; ev: Evaluation; phase: Phase; stage: Stage }
const derive = memo((session: Session | null, live: LiveMap, tt: Timetable, date: string, now: number, settings: Settings): Trip | null => {
  if (!session?.option) return null;
  const ev = evaluate(session.option, live, tt, date, now, settings);
  const p = phase(session, ev, now, settings);
  return { session, option: session.option, ev, phase: p, stage: stageOf(session, p, settings) };
});
/** The running trip with its delays and phase, or null. */
export const tripOf = (s: State) => derive(s.session, s.live, s.tt, s.date, s.now, prefs(s));
const chooseList = memo((session: Session, live: LiveMap, tt: Timetable, date: string, now: number, settings: Settings) => {
  const list = choicesFor(session, { tt, date, now, settings, live });
  // Still at home: a train that leaves before he can walk to the station is no choice.
  if (session.dir !== 'office' || derive(session, live, tt, date, now, settings)?.phase !== 'before') return list;
  return list.filter((o) => evaluate(o, live, tt, date, now, settings).legs[0]!.dep >= now + settings.homeWalkMin);
});
export const choicesOf = (s: State): Option[] => (s.session ? chooseList(s.session, s.live, s.tt, s.date, s.now, prefs(s)) : []);
const missList = memo((session: Session, live: LiveMap, tt: Timetable, date: string, now: number, settings: Settings) => ifMissed(session, { tt, date, now, settings, live }));
/** Rows of "If you miss it". */
export const backupsOf = (s: State): Option[] => (s.session?.option ? missList(s.session, s.live, s.tt, s.date, s.now, prefs(s)) : []);

/** What the boards at Panvel and Thane showed on his days. */
const boards = memo((trips: TripRecord[]) => boardDays(trips));
export const boardsOf = (s: State) => boards(s.trips);
/** The station of the long ride he is at now, or passed last. */
export function stationNow(s: State, t: Trip): StationCode {
  const stops = rideStops(t.option, t.ev, s.tt, s.live, s.now), at = stops.find((x) => x.state === 'now');
  return (at && at.time <= s.now ? at : stops.findLast((x) => x.state === 'done') ?? stops[0])?.code ?? t.option.legs.at(-1)!.from;
}

/** The train he gets into next. Null when he sits in the last one or walks. */
export function nextLeg(t: Trip | null): Leg | null {
  if (!t || t.session.done) return null;
  return t.phase === 'before' || t.phase === 'board1' ? t.option.legs[0]! : t.phase === 'ride1' || t.phase === 'change' ? t.option.legs[t.option.legs.length - 1]! : null;
}
/** The train he waits for sends nothing while the others do. */
export function lostTrain(s: State): Leg | null {
  const leg = nextLeg(tripOf(s));
  return leg && !s.session!.needChoice && !s.session!.coming?.includes(leg.tripId) && noSign(leg, s.live, s.tt, s.date, s.now) ? leg : null;
}
/** The ways without that train, for "Show other trains". */
export const waysWithout = (s: State, tripId: string): Option[] => (s.session ? choicesFor({ ...s.session, missed: [...s.session.missed, tripId] }, ctxOf(s)) : []);
/** He seems to be at the station his train has left. Null when he has answered, or a later look says that he is on the way. */
export function stillThere(s: State): { check: PlaceCheck; leg: Leg } | null {
  if (!s.session || s.session.done || !isOn(s)) return null;
  const check = s.places.find((p) => p.date === s.session!.date && p.result !== 'unknown'), leg = s.session.option?.legs.find((l) => l.tripId === check?.tripId);
  return check && leg && check.result === 'still' && !check.answer ? { check, leg } : null;
}
/** The status of the lines, while it is new enough to be true. */
export const lineNow = (s: State): LineInfo | null => (s.line && clockMs(s.test) - s.line.fetchedAt < 3600000 ? s.line : null);
/** End of his train pass. In a test it ends in two days. */
export const passOf = (s: State): string => (s.test?.show === 'pass' ? addDays(s.date, 2) : s.settings.passUntil);
/** The new version he can get. Null when this one is as new. */
export function newVersion(s: State): UpdateInfo | null {
  const a = s.update.info, mine = native().version().split('.').map(Number), other = a?.versionName.split('.').map(Number) ?? [];
  if (!a || mine.some(Number.isNaN) || other.some(Number.isNaN)) return a;
  const i = other.findIndex((n, k) => n !== (mine[k] ?? 0));
  return i >= 0 && other[i]! > (mine[i] ?? 0) ? a : null;
}
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return localDate(new Date(y, m - 1, d + n));
}
/** The day of the last timetable update when more than 3 working days have passed since. */
export const oldTimetable = memo((lastOk: Sync['lastOkAt'], date: string, days: Days): string | null => {
  const at = lastOk == null || lastOk === '' ? null : new Date(lastOk);
  if (!at || Number.isNaN(at.getTime())) return null;
  const from = localDate(at);
  for (let d = addDays(from, 1), n = 0, i = 0; d <= date && i < 60; d = addDays(d, 1), i++) if (isOnDay(d, null, days) && ++n > 3) return from;
  return null;
});
