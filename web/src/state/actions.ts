/** What his taps do. Planning is always asked from core. */
import {
  chooseOption, fmt, isScheduleOn, missedCurrent, setSameTrain, setSeat, startHome, startOffice, stationName,
  type Option, type SameTrainAnswer, type SeatAnswer, type Settings,
} from '../core/index.ts';
import { native } from '../bridge.ts';
import { commit, ctxOf, getState, isOn, tripOf, type Page, type Session, type SheetName, type State, type Tab } from './store.ts';

const buzz = () => { if (getState().settings.vibrate) native().vibrate(10); };

/* ---------- moving around ---------- */
export const goTab = (tab: Tab) => commit({ tab, page: null, sheet: null });
export const openPage = (page: Page) => commit({ page, sheet: null });
export const openSheet = (sheet: SheetName) => commit({ sheet });
export const closeSheet = () => commit({ sheet: null });
/** Back arrow and the phone's back button. False when there is nothing to go back to. */
export function goBack(): boolean {
  const s = getState();
  if (s.sheet) { closeSheet(); return true; }
  if (s.page) { commit({ page: null }); return true; }
  if (s.tab !== 'today') { goTab('today'); return true; }
  if (isPickingHome(s)) { cancelTrip(); return true; }
  return false;
}
/** "Leaving at 6:00": he tapped I'm leaving and has not picked a train yet. */
export const isPickingHome = (s: State) => !!s.session && s.session.dir === 'home' && !s.session.option && !s.session.needChoice && isOn(s);

/* ---------- small message with Undo ---------- */
let snackId = 0;
let snackTimer: ReturnType<typeof setTimeout> | undefined;
function snack(text: string, before?: State) {
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => commit({ snack: null }), before ? 6000 : 4000);
  return { id: ++snackId, text, ...(before ? { undo: { session: before.session, learn: before.learn, trips: before.trips } } : {}) };
}
export const say = (text: string) => commit({ snack: snack(text) });
export function undo() {
  const u = getState().snack?.undo;
  clearTimeout(snackTimer);
  buzz();
  commit({ snack: null, ...u });
}

/* ---------- today ---------- */
export function setSchedule(on: boolean) {
  const s = getState();
  buzz();
  // No override when it is what the day does by itself (Mon-Fri on, Sat/Sun off).
  const today = isScheduleOn(s.date, null) === on ? null : { date: s.date, mode: on ? 'on' as const : 'off' as const };
  commit({ today, snack: null });
}

/** A new plan. With a text he can undo it for 6 seconds. */
const change = (session: Session, text: string | null) => {
  const before = getState();
  commit({ session, sheet: null, ...(text ? { snack: snack(text, before) } : { snack: null }) });
};

export function missed() {
  const s = getState(), t = tripOf(s);
  if (!s.session || !t) return;
  buzz();
  const i = t.phase === 'change' || t.phase === 'ride2' ? t.option.legs.length - 1 : 0, next = missedCurrent(s.session, ctxOf(s));
  if (next === s.session) closeSheet(); // the trip was over already
  else change(next, `${fmt(t.option.legs[i]!.dep)} missed`);
}
/** He takes one of the listed trains. */
export function take(option: Option, text = `${fmt(option.legs[0]!.dep)} picked`) {
  const s = getState();
  if (!s.session) return;
  buzz();
  change(chooseOption(s.session, option, s.now), text);
}
/** A row of "If you miss it": the train he waits for is marked as missed and this one becomes the plan. */
export function takeInstead(option: Option) {
  const s = getState(), t = tripOf(s);
  if (!s.session || !t) return;
  buzz();
  const from = t.phase === 'ride1' ? s.session : missedCurrent(s.session, ctxOf(s));
  change(chooseOption(from, option, s.now), `${fmt(option.legs[0]!.dep)} picked`);
}
/** The change looks too short, but he stays on his plan. */
export function keepPlan() {
  const s = getState();
  if (!s.session?.option) return;
  buzz();
  change(chooseOption(s.session, s.session.option, s.now), null);
}
/** The app followed the usual trains, but he is still at home, or already on the platform at Khandeshwar. */
export function stillAtStart(atStation: boolean) {
  buzz();
  const s = getState(), c = ctxOf(s);
  const settings = atStation ? { ...c.settings, homeWalkMin: 0 } : c.settings;
  change(startOffice({ ...c, settings, followRoutine: false }), 'New plan from Khandeshwar');
}
export function answerSeat(seat: SeatAnswer) {
  const s = getState();
  if (!s.session) return;
  buzz();
  const session = setSeat(s.session, seat) as Session;
  // After the trip is saved the answer goes into the saved trip too.
  const trips = s.session.done
    ? s.trips.map((r) => (r.date === s.session!.date && r.dir === s.session!.dir && r.mainDep === s.session!.option?.legs.at(-1)?.dep ? { ...r, seat } : r))
    : s.trips;
  commit({ session, trips });
}
export function answerSameTrain(a: NonNullable<SameTrainAnswer>, station: string) {
  const s = getState();
  if (!s.session) return;
  buzz();
  const old = s.learn[station] ?? { same: 0, changed: 0 };
  const learn = { ...s.learn, [station]: { same: old.same + (a === 'same' ? 1 : 0), changed: old.changed + (a === 'changed' ? 1 : 0) } };
  commit({ session: setSameTrain(s.session, a) as Session, learn, snack: snack(a === 'same' ? `${stationName(station)}: same train` : `${stationName(station)}: changed train`, s) });
}
export function leaveNow() { buzz(); commit({ session: startHome(ctxOf()), snack: null }); }
/** Tapped "I'm leaving" too early. */
export function cancelTrip() {
  const s = getState();
  commit({ session: null, sheet: null, snack: s.session?.option ? snack('Trip home stopped', s) : null });
}
/** Closes the "You reached office" card. */
export function closeReached() {
  buzz();
  const s = getState();
  if (s.session) commit({ session: { ...s.session, seen: true } });
}

/* ---------- trips and settings ---------- */
export function deleteTrip(id: string) {
  const s = getState();
  commit({ trips: s.trips.filter((t) => t.id !== id), sheet: null, snack: snack('Trip deleted', s) });
}
export const setSetting = <K extends keyof Settings>(key: K, value: Settings[K]) => commit({ settings: { ...getState().settings, [key]: value } });
let syncTimer: ReturnType<typeof setTimeout> | undefined;
export function updateTimetable(force: boolean) {
  commit({ syncing: true });
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => { if (getState().syncing) commit({ syncing: false, sync: { ...getState().sync, error: 'timeout' } }); }, 90000);
  native().syncTimetable(force);
}
export function syncFinished() { clearTimeout(syncTimer); }
