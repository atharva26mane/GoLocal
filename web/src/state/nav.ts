/**
 * Where he is in the app, and the ways between the screens. Three rules, for every screen:
 *   1. There is one main screen, "Today", with the bar at the bottom. A trip lies on top of it.
 *   2. The arrow on the screen and the back button of the phone do the same: one step up, at last to the main screen.
 *   3. "Stop the trip" ends it at once. Nothing of it stays: no page, no alert, no saved trip.
 */
import { useEffect, useRef } from 'react';
import { recordFrom, startOffice, travelled } from '../core/index.ts';
import { native } from '../bridge.ts';
import { buzz, cancelTrip, change, closeSheet, noTrip, snack } from './actions.ts';
import { nowOf } from './now.ts';
import { commit, ctxOf, getState, isOn, MORNING_TO, stopTest, tripOf, type Page, type SheetName, type State, type Tab } from './store.ts';

/* ---------- which screen is it ---------- */
/** `leave`: "Home?", nothing runs. `office`: the same in the morning, after he has stopped the trip. `running`: the main screen while a trip goes on. */
export type View = 'off' | 'early' | 'leave' | 'office' | 'pickhome' | 'choose' | 'plan' | 'train' | 'reached' | 'running';

/** The big state of the day, as if he looked at the trip. */
function stateOf(s: State): Exclude<View, 'running'> {
  if (!isOn(s)) return 'off';
  const x = s.session;
  if (!x) return s.now < 300 ? 'early' : 'leave';
  const t = tripOf(s);
  if (x.done) {
    if (x.stopped && s.now < MORNING_TO) return 'office';
    // The phone has seen him at the station all the time: he did not travel, so there is nothing to show.
    if (!t || x.seen || !travelled(x, s.places)) return 'leave';
    // The office card makes room for "Going home?" after an hour.
    return x.dir === 'office' && (s.now >= 660 || s.now >= recordFrom(x, t.ev).reachedAt + 60) ? 'leave' : 'reached';
  }
  if (x.needChoice || !t) return x.dir === 'home' && !x.needChoice ? 'pickhome' : 'choose';
  return t.phase === 'ride2' ? 'train' : 'plan';
}
/** The moment of the running trip: "look", "sit1". Null when none runs, or when it still has to be picked. */
const stepOf = (s: State): string | null => { const t = tripOf(s); if (!t || t.session.done) return null; const n = nowOf(s, t); return `${n.id}${n.leg || ''}`; };
/** At home before he leaves, and after he got down: these are main screens, although a plan is there. */
const isMain = (step: string | null) => !!step && /^(leave|done)\d*$/.test(step);
/** A trip is on top of the main screen now, or he has just gone from it to the main screen. */
export function onTheWay(s: State): boolean {
  const v = stateOf(s);
  return v === 'pickhome' || v === 'choose' || ((v === 'plan' || v === 'train') && !isMain(stepOf(s)));
}
export function viewOf(s: State): View { const v = stateOf(s); return s.away && v !== 'pickhome' && onTheWay(s) ? 'running' : v; }
/** The name of the screen he sees. A new name is a new screen, with its own colour. */
export function momentOf(s: State, view: View): string { return view === 'plan' || view === 'train' ? stepOf(s) ?? view : view; }
/** Nothing but this moment while he is on the way: no bar at the bottom, but always the arrow to the main screen. */
export const isBusy = (view: View, moment: string) => view === 'pickhome' || view === 'choose' || ((view === 'plan' || view === 'train') && !isMain(moment));
/** Screens with a white ground need dark signs in the bar of the phone. */
export const isLight = (moment: string) => /^(off|reached|choose|pickhome|ways|done|running)/.test(moment);

/** The trip goes on while he looks at another page or at the main screen. */
export const isRunning = (s: State) => onTheWay(s) && stateOf(s) !== 'pickhome';
/** He is on the main screen, and now he must get down: the trip comes back by itself, once for each time. */
export const mustSee = (s: State) => !!s.away && isRunning(s) && s.away !== stepOf(s) && /^(down|hop|stuck)/.test(stepOf(s) ?? '');

/* ---------- moving around ---------- */
const moment = (s: State) => stepOf(s) ?? 'choose';
/** The bar at the bottom. "Today" is always the main screen, also while a trip runs. */
export const goTab = (tab: Tab) => { const s = getState(); commit({ tab, page: null, sheet: null, ...(tab === 'today' && isRunning(s) ? { away: moment(s) } : {}) }); };
/** Back to the trip that runs. Also when he opens the app again, or taps an alert. */
export const openTrip = () => commit({ tab: 'today', page: null, sheet: null, away: null });

/** Lists and questions inside a screen, the newest last. `under`: what lay there when it opened, so a sheet above it closes first. */
const inside: { close: () => void; sheet: SheetName | null; page: Page | null }[] = [];
/** Back closes this part of the screen first, and only then the screen. */
export function useBack(open: boolean, close: () => void) {
  const now = useRef(close);
  now.current = close;
  useEffect(() => {
    if (!open) return;
    const { sheet, page } = getState(), x = { close: () => now.current(), sheet, page };
    inside.push(x);
    return () => { inside.splice(inside.indexOf(x), 1); };
  }, [open]);
}

/** The arrow on the screen and the back button of the phone. False when there is nothing to go back to: then the app goes to the background. */
export function goBack(): boolean {
  const s = getState(), part = inside.at(-1);
  if (part && part.sheet === s.sheet && part.page === s.page) { part.close(); return true; }
  if (s.sheet) { closeSheet(); return true; }
  if (s.page) { commit({ page: s.page.up ?? null }); return true; }
  if (s.tab !== 'today') { commit({ tab: 'today' }); return true; }
  if (!s.away && onTheWay(s)) {
    // He has not picked a way yet, so there is no trip to leave: he goes back to the button he has tapped.
    if (stateOf(s) === 'pickhome') cancelTrip(); else if (stepOf(s) === 'ways' && stateOf(s) === 'plan') notLeft(); else commit({ away: moment(s), snack: null });
    return true;
  }
  if (s.test) { stopTest(); return true; }
  return false;
}

/* ---------- stop and start ---------- */
/** "Which way today?" in the morning, and he goes back: he is still at home, whatever he had tapped. */
export function notLeft() {
  const x = getState().session;
  if (!x) return;
  const { leftHome: _h, leftAt: _l, ...rest } = x;
  commit({ session: { ...rest, said: (x.said ?? []).filter((w) => w !== 'left' && !w.startsWith('at:')) }, away: null, sheet: null, snack: null });
  // His plan begins on the way, so there is no "at home" to go back to: then the main screen of a running trip.
  if (stepOf(getState()) === 'ways') commit({ away: moment(getState()) });
}
/** Ends the trip and shows the main screen, from wherever he is. Nothing is saved in Trips and nothing rings any more. */
export function stopTrip() {
  const s = getState(), x = s.session;
  if (!x || x.done) return;
  buzz();
  commit({ session: noTrip(s), tab: 'today', page: null, sheet: null, away: null, snack: snack('Trip stopped', s, ['session', 'learn', 'trips', 'away']) });
  // After the new plan is on the phone: then nothing of the old one can come back.
  if (!s.test) native().forgetTrip();
}
/** After a stop in the morning: the way to office from now on, beginning at home. */
export function startAgain() { buzz(); change(startOffice({ ...ctxOf(), followRoutine: false }), null); }
