/** What his taps do. Planning is always asked from core. */
import {
  bestMorning, chooseOption, recordFrom, say as sayTo, eveningOptions, fmt, holidayOn, isOnDay, makeBackup, missedCurrent, morningOptions, readBackup, setSameTrain, setSeat, startAboard, startHome, startOffice, stationName,
  type Backup, type Contact, type CrowdLevel, type DayMark, type GoesTo, type OutAnswer, type TripRecord, type Days, type Dir, type Guess, type LeaveBy, type Leg, type Option, type SameTrainAnswer, type SeatAnswer, type Settings, type Where,
} from '../core/index.ts';
import { native, save } from '../bridge.ts';
import { readSettings } from './saved.ts';
import { addDays, clockMs, commit, ctxOf, dayIsOn, getState, isOn, MORNING_TO, stationNow, stillThere, tripOf, type Page, type Session, type SheetName, type State, type Update, type UpdateInfo } from './store.ts';

/** While old taps are put in after the fact the phone stays still. */
let quiet = false;
export const quietly = (f: () => void) => { quiet = true; try { f(); } finally { quiet = false; } };
export const buzz = () => { if (!quiet && getState().settings.vibrate) native().vibrate(10); };

/* ---------- moving around ---------- */
export const openPage = (page: Page) => { const from = getState().page; commit({ page: { ...page, ...(from ? { up: from } : {}) }, sheet: null }); };
export const openSheet = (sheet: SheetName) => commit({ sheet });
export const closeSheet = () => commit({ sheet: null });
/* ---------- small message with Undo ---------- */
let snackId = 0;
let snackTimer: ReturnType<typeof setTimeout> | undefined;
export function snack(text: string, before?: State, keys: readonly (keyof State)[] = ['session', 'learn', 'trips']) {
  clearTimeout(snackTimer);
  snackTimer = setTimeout(() => commit({ snack: null }), before ? 6000 : 4000);
  return { id: ++snackId, text, ...(before ? { undo: Object.fromEntries(keys.map((k) => [k, before[k]])) as Partial<State> } : {}) };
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
  // No override when it is what the day does by itself (Mon-Fri on, Sat/Sun off, and what he marked in the calendar).
  const today = dayIsOn(s) === on ? null : { date: s.date, mode: on ? 'on' as const : 'off' as const };
  // "Start today" also after he had stopped the trip: then it begins again.
  commit({ today, snack: null, ...(on && s.session?.stopped ? { session: null } : {}) });
}

/** A new plan. With a text he can undo it for 6 seconds. */
export const change = (session: Session, text: string | null) => {
  const before = getState();
  commit({ session, sheet: null, away: null, ...(text ? { snack: snack(text, before) } : { snack: null }) });
};

export function missed() {
  const s = getState(), t = tripOf(s);
  if (!s.session || !t) return;
  buzz();
  const i = t.phase === 'change' || t.phase === 'ride2' ? t.option.legs.length - 1 : 0, next = missedCurrent(s.session, ctxOf(s));
  if (next === s.session) closeSheet(); // the trip was over already
  else change(next, `${fmt(t.option.legs[i]!.dep)} missed`);
}
/**
 * "Missed it" on an alert or on the question of the place check: only for that train. When it is not the train of this
 * moment any more nothing happens, except that the phone has seen him at that station and he has not answered yet.
 */
export function missedTrain(tripId: string) {
  const s = getState(), t = tripOf(s);
  if (!s.session || s.session.done || !t || !isOn(s)) return;
  const legs = t.option.legs, i = legs.findIndex((l) => l.tripId === tripId), there = stillThere(s);
  const cur = t.phase === 'change' || t.phase === 'ride2' ? legs.length - 1 : t.phase === 'walk' || t.phase === 'done' ? -1 : 0;
  if (i < 0) return;
  if (i === cur) { if (there?.check.tripId === tripId) answerPlace('missed'); missed(); return; }
  if (there?.check.tripId !== tripId) return;
  // The clock has moved him on, but he still stands at that station: plan from there, now.
  buzz();
  const leg = legs[i]!, gone = [...new Set([...s.session.missed, tripId])], c = ctxOf(s);
  const next: Session = { ...s.session, option: null, needChoice: 'missed', from: leg.from, seat: null, sameTrain: null, missed: gone, missedLegs: [...(s.session.missedLegs ?? []), { tripId, dep: leg.dep, from: leg.from }] };
  delete next.keep;
  const at = Math.max(c.now, leg.dep + 1);
  const homeFrom = (from: string) => { const r = eveningOptions({ ...c, leftAt: next.startedAt, from, at, exclude: gone }); return r.seat ?? r.direct; };
  const auto = next.dir === 'office'
    ? bestMorning(morningOptions({ ...c, from: leg.from === 'PNVL' || leg.from === 'NEU' ? leg.from : 'KLMG', at, exclude: gone }), c.settings)
    : leg.from === 'DIGH' ? null : homeFrom(leg.from);
  answerPlace('missed');
  change(auto ? chooseOption(next, auto, c.now) : next, `${fmt(leg.dep)} missed`);
}
/** The answer to "Did you miss the 7:23?" */
export function answerPlace(answer: 'on' | 'missed') {
  const s = getState(), there = stillThere(s);
  if (there) commit({ places: s.places.map((p) => (p === there.check ? { ...p, answer } : p)) });
}
export const onIt = () => { buzz(); answerPlace('on'); };

/** The train sends no report, but he sees it coming. */
export function itComes(leg: Leg) {
  const s = getState();
  buzz();
  if (s.session) commit({ session: { ...s.session, coming: [...(s.session.coming ?? []), leg.tripId] } });
}
/** On his way to the station: no last call. */
export function leftHome() {
  const s = getState();
  if (!s.session) return;
  buzz();
  if (!s.test) native().leftHome();
  change({ ...sayTo(s.session, 'left'), leftHome: true, leftAt: s.session.leftAt ?? s.now }, 'You left home');
}

/** He takes one of the listed trains. */
export function take(option: Option, text = `${fmt(option.legs[0]!.dep)} picked`) {
  const s = getState();
  if (!s.session) return;
  buzz();
  change(chooseOption(s.session, option, s.now), text);
  if (getState().page?.name === 'others') commit({ page: null });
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
  const settings = atStation ? { ...c.settings, homeWalkMin: 0 } : c.settings, next: Session = startOffice({ ...c, settings, followRoutine: false });
  change(atStation ? { ...sayTo(sayTo(next, 'left'), 'at:KLMG'), leftHome: true } : next, 'New plan from Khandeshwar');
  if (!s.test) { if (atStation) native().leftHome(); else native().forgetTrip(); }
}
export function answerSeat(seat: SeatAnswer) {
  const s = getState();
  if (!s.session) return;
  buzz();
  const { seatAt: _a, seatT: _t, ...rest } = setSeat(s.session, seat) as Session, from = s.session.option?.legs.at(-1);
  told({ ...rest, ...(seat === 'seat' && from ? { seatAt: from.from, seatT: from.dep } : {}) });
}
/** Saves an answer about the trip. After the trip is over it goes into the saved trip too. */
export function told(session: Session, text?: string) {
  const s = getState();
  let trips = s.trips;
  if (session.done && session.option) {
    const t = tripOf({ ...s, session }), mine = (r: TripRecord, n: TripRecord) => r.date === session.date && r.dir === session.dir && r.mainDep === n.mainDep;
    const n = t && recordFrom(session, t.ev);
    if (n) trips = trips.map((r) => { if (!mine(r, n)) return r; return { ...n, id: r.id, reachedAt: r.reachedAt, delayMin: r.delayMin }; });
  }
  commit({ session, trips, sheet: null, ...(text ? { snack: snack(text, s) } : {}) });
}
/** One of his answers on the way: "I got on", "I reached the station". */
export function tell(what: string, text: string) { const s = getState(); if (!s.session) return; buzz(); if (what.startsWith('at:') && s.session.dir === 'office' && !s.test) native().leftHome(); change({ ...sayTo(s.session, what), ...(what.startsWith('at:') ? { leftHome: true } : {}) }, text); }
/** He stood until now. */
export function gotSeatNow() {
  const s = getState(), t = tripOf(s);
  if (!s.session || !t) return;
  buzz();
  const at = stationNow(s, t);
  told({ ...s.session, seat: 'seat', seatAt: at, seatT: s.now }, `Seat at ${stationName(at)}`);
}
/** One tap per station counts, the last one. */
export function tellCrowd(level: CrowdLevel) {
  const s = getState(), t = tripOf(s);
  if (!s.session || !t) return;
  buzz();
  const at = stationNow(s, t);
  told({ ...s.session, crowd: [...(s.session.crowd ?? []).filter((c) => c.at !== at), { at, t: s.now, level }] });
}
export function tellOut(out: OutAnswer) { const s = getState(); if (!s.session) return; buzz(); told({ ...s.session, out }); }
export function tellPlatform(pf: string) { const s = getState(); if (!s.session) return; buzz(); const { pf: old, ...rest } = s.session; told(old === pf ? rest : { ...rest, pf }); }
/** What the board shows for the train he came with. Null: somewhere else. */
export function boardSays(g: GoesTo | null, station: string) {
  const s = getState();
  if (!s.session) return;
  const { became: _b, ...rest } = s.session;
  commit({ session: { ...rest, ...(g ? { became: { to: g.to, dep: g.dep } } : {}) } });
  answerSameTrain(g?.mine ? 'same' : 'changed', station, s);
}
/** He sat in the right train, and then the board changed. */
export function boardChanged(station: string) {
  const s = getState(), old = s.learn[station];
  if (!s.session) return;
  buzz();
  const { became: _b, seatAt: _a, seatT: _t, ...rest } = s.session, z = s.session.option?.legs.at(-1)?.tripId;
  // He is not in the long train yet, whatever he said while the board still showed it.
  commit({ session: { ...rest, sameTrain: null, seat: null, said: (rest.said ?? []).filter((x) => x !== `on:${z}`) }, snack: snack('Read the board again', s), ...(old?.same ? { learn: { ...s.learn, [station]: { ...old, same: old.same - 1 } } } : {}) });
}
export function answerSameTrain(a: NonNullable<SameTrainAnswer>, station: string, before?: State) {
  const s = getState();
  if (!s.session) return;
  buzz();
  const old = s.learn[station] ?? { same: 0, changed: 0 };
  const learn = { ...s.learn, [station]: { same: old.same + (a === 'same' ? 1 : 0), changed: old.changed + (a === 'changed' ? 1 : 0) } };
  commit({ session: setSameTrain(s.session, a) as Session, learn, snack: snack(a === 'same' ? `${stationName(station)}: same train` : `${stationName(station)}: changed train`, before ?? s) });
}
export function leaveNow() { buzz(); commit({ session: startHome(ctxOf()), away: null, snack: null, remind: null }); }
/** "I'm in a train": he names a station, the app names the trains it can be. */
export const openAboard = (dir: Dir) => openPage({ name: 'aboard', dir, where: 'last' });
export const setAboard = (p: { dir?: Dir; where?: Where; station?: string }) => { const page = getState().page; if (page?.name === 'aboard') commit({ page: { ...page, station: undefined, ...p } }); };
export function board(g: Guess) {
  const s = getState(), told = g.source === 'station' ? g.tripId : null, ms = clockMs(s.test);
  buzz();
  commit({
    session: startAboard(ctxOf(s), g.option, told), page: null, sheet: null, tab: 'today', away: null, remind: null, snack: snack('Your trip starts here', s),
    ...(told ? { live: { ...s.live, [told]: { tripId: told, ok: true, told: true, delayMin: g.delay, updatedAt: ms, fetchedAt: s.live[told]?.fetchedAt ?? 0 } } } : {}),
  });
}
/** "I'm at Digha Gaon": no walk is counted, so a train that comes this minute is on the list too. */
export function atStation() { buzz(); commit({ session: startHome(ctxOf(), true), sheet: null, away: null, snack: null, remind: null }); }
/** "Leave by 6:11": one alert 10 minutes before, for today only. A second tap takes it away. */
export const REMIND_MIN = 10;
export function toggleReminder(row: LeaveBy) {
  const s = getState(), at = row.leaveBy - REMIND_MIN;
  buzz();
  if (s.remind?.leaveBy === row.leaveBy) { commit({ remind: null, snack: snack('Reminder taken away') }); return; }
  if (at <= s.now) { say(`Too late for a reminder. Leave office by ${fmt(row.leaveBy)}.`); return; }
  commit({ remind: { date: s.date, at, leaveBy: row.leaveBy, seatDep: row.seatDep, home: row.home }, snack: snack(s.perms.notifications ? `I’ll remind you at ${fmt(at)}` : 'Alerts are not allowed yet. See Settings.') });
}
/** What stays when a trip is stopped. In the morning one to office begins by itself, so it is remembered that he does not want it today. */
export const noTrip = (s: State): Session | null => (s.session?.dir === 'home' || s.now >= MORNING_TO || s.trips.some((t) => t.date === s.date && t.dir === 'office') ? null
  : { date: s.date, dir: 'office', option: null, missed: [], startedAt: s.now, seat: null, sameTrain: null, needChoice: null, done: true, seen: true, stopped: true });
/** Tapped "I'm leaving" too early. */
export function cancelTrip() { commit({ session: noTrip(getState()), sheet: null, away: null, snack: null }); }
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
/** Marks one day, or every working day until `until`. Null = a normal day again. */
export function markDays(from: string, until: string, mark: DayMark | null, text: string) {
  const s = getState(), days: Days = { ...s.days };
  for (let d = from, i = 0; d <= until && i < 370; d = addDays(d, 1), i++) {
    if (d < s.date) continue;
    // Inside a longer leave only days that would be on. Weekends are off by themselves.
    if (!mark) delete days[d];
    else if (d === from || isOnDay(d, null, days)) days[d] = mark;
  }
  buzz();
  // The calendar is the newer word for today, so the switch of today does not stand against it.
  const today = s.today && s.today.date >= from && s.today.date <= until ? null : s.today;
  commit({ days, today, sheet: null, snack: snack(text, s, ['days', 'today']) });
}
/** All days of the same leave that hang together with this one. Weekends in between do not cut it. */
export function leaveAround(days: Days, date: string): { from: string; until: string } {
  const same = (d: string) => days[d]?.kind === days[date]?.kind, walk = (step: 1 | -1) => {
    let end = date;
    for (let d = addDays(date, step), gap = 0; gap < 3; d = addDays(d, step)) if (same(d)) { end = d; gap = 0; } else if (isOnDay(d, null, days)) break; else gap++;
    return end;
  };
  return { from: walk(-1), until: walk(1) };
}
/** The answer to "Friday is Christmas. Is your office closed?" */
export function answerHoliday(date: string, closed: boolean) {
  const s = getState(), name = holidayOn(date)?.name ?? 'Holiday';
  buzz();
  if (closed) commit({ days: { ...s.days, [date]: { kind: 'holiday' } }, asked: { ...s.asked, [date]: true }, today: s.today?.date === date ? null : s.today, snack: snack(`${name}: no alerts`, s, ['days', 'asked', 'today']) });
  else commit({ asked: { ...s.asked, [date]: true }, snack: snack(`${name}: a normal office day`, s, ['asked']) });
}
export const hideNotice = (id: string) => { buzz(); commit({ noticeSeen: [...getState().noticeSeen, id].slice(-60) }); };
export function saveContact(c: Contact) { const s = getState(); commit({ contacts: [...s.contacts.filter((x) => x.id !== c.id), c], sheet: null }); }
export function setPass(until: string) {
  const s = getState();
  if (s.test?.show === 'pass') { commit({ test: { ...s.test, show: undefined }, sheet: null, snack: snack('Test: nothing is saved') }); return; }
  commit({ settings: { ...s.settings, passUntil: until }, sheet: null, snack: snack(until ? 'Train pass saved' : 'Train pass date taken away', s, ['settings']) });
}

/* ---------- backup ---------- */
let file: 'save' | 'open' | null = null;
export function saveBackup() {
  const s = getState();
  if (s.test) { say('Stop the test first'); return; }
  file = 'save';
  const b = makeBackup({ savedAt: new Date().toISOString(), settings: s.settings, trips: s.trips, learn: s.learn, days: s.days, contacts: s.contacts, asked: s.asked });
  native().saveFile(`golocal-backup-${s.date}.json`, JSON.stringify(b));
}
export function pickBackup() {
  if (getState().test) { say('Stop the test first'); return; }
  file = 'open';
  native().openFile();
}
/** Android has closed its file window. Not ok = he went back without a file. */
export function gotFile(r: { ok?: boolean; text?: string; error?: string } | null) {
  const was = file;
  file = null;
  if (was === 'save') { if (r?.ok) say('Backup saved'); else if (r?.error) say('The backup could not be saved'); return; }
  if (was !== 'open' || !r?.ok) { if (r?.error) say('The file could not be read'); return; }
  const backup = readBackup(r.text ?? '');
  if (backup) openSheet({ name: 'restore', backup }); else say('This file is not a GoLocal backup');
}
export function restore(b: Backup) {
  const s = getState();
  commit({
    settings: readSettings(b.settings), trips: b.trips, learn: b.learn, days: b.days, contacts: b.contacts, asked: b.asked, sheet: null,
    snack: snack('Backup is back', s, ['settings', 'trips', 'learn', 'days', 'contacts', 'asked']),
  });
}

/* ---------- a new version of the app ---------- */
const putUpdate = (u: Partial<Update>) => commit({ update: { ...getState().update, ...u } });
let updateTimer: ReturnType<typeof setTimeout> | undefined;
/** By itself once a day when he opens the app, or because he asks. */
export function lookForUpdate(asked: boolean) {
  const s = getState();
  if (s.test || s.update.busy || (!asked && s.update.day === s.date)) return;
  putUpdate({ busy: true, error: null, none: false });
  clearTimeout(updateTimer);
  updateTimer = setTimeout(() => { if (getState().update.busy) putUpdate({ busy: false, error: asked ? 'No answer' : null }); }, 30000);
  askedUpdate = asked;
  native().checkUpdate();
}
let askedUpdate = false;
export function installUpdate() { buzz(); putUpdate({ progress: 0, error: null }); native().installUpdate(); }
export function gotUpdate(r: (Partial<UpdateInfo> & { available?: boolean; error?: string | null; progress?: number }) | null) {
  if (!r) return;
  if (typeof r.progress === 'number') { putUpdate({ error: null, progress: Math.min(100, Math.max(0, Math.round(r.progress))) }); return; }
  if (typeof r.available !== 'boolean') { putUpdate({ progress: null, error: r.error ?? 'error' }); return; }
  clearTimeout(updateTimer);
  if (r.error) { putUpdate({ busy: false, error: askedUpdate ? r.error : null }); return; }
  const day = getState().date;
  const info: UpdateInfo | null = r.available && r.versionName ? { versionName: r.versionName, notes: Array.isArray(r.notes) ? r.notes.map(String) : [], ...(r.versionCode ? { versionCode: r.versionCode } : {}), ...(r.size ? { size: r.size } : {}) } : null;
  putUpdate({ busy: false, error: null, info, day, none: !info && askedUpdate });
  if (!getState().test) try { save('update', { day, info }); } catch (e) { console.error(e); }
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
