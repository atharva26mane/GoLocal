/**
 * Whole days, minute by minute, with the real store: he misses trains at random, picks at random, ignores questions, the
 * app is killed and started again, trains run late, vanish or move. The checks hold for every minute of every day.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { eveningOptions, evaluate, isHidden, isOnDay, runsOn, seedTimetable, liveTargets, sideTrain, stepsFor, watchWeek } from '../core/index.ts';
import type { DayMark, Days, LiveMap, LiveTrain, Option, Settings, Timetable, WatchWeek } from '../core/index.ts';
import { addDays, epochOf } from '../core/time.ts';
import { edit, FULL, shift } from '../core/testkit.ts';

type Store = typeof import('./store.ts');
type Actions = typeof import('./actions.ts');
type Taps = typeof import('./now.ts');
type Nav = typeof import('./nav.ts');
interface App { st: Store; act: Actions; tap: Taps; nav: Nav }

/** The phone: what is saved, and what Android was told. */
const disk = new Map<string, string>();
let told: string | null = null;
const phone = {
  get: (k: string) => disk.get(k) ?? null, set: (k: string, v: string) => { disk.set(k, v); },
  setWatch: (j: string) => { told = j; disk.set('watch', j); },
  setToday: (j: string) => { if (j) disk.set('today', j); else disk.delete('today'); },
  httpGet: () => {}, syncTimetable: () => {}, permissions: () => '{}', request: () => {}, testAlert: () => {}, openUrl: () => {},
  systemBars: () => {}, vibrate: () => {}, version: () => 'test', pinWidget: () => false, exit: () => {}, leftHome: () => {}, forgetTrip: () => {}, setReminder: () => {},
};

function random(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { next, chance: (p: number) => next() < p, int: (from: number, to: number) => from + Math.floor(next() * (to - from + 1)), pick: <T,>(l: readonly T[]): T => l[Math.floor(next() * l.length)]! };
}
type Random = ReturnType<typeof random>;

const clock = (date: string, min: number) => vi.setSystemTime(epochOf(date, min) + 20000);
/** A fresh start of the app: only what is on the disk survives. */
async function start(): Promise<App> {
  vi.resetModules();
  const st = await import('./store.ts'), act = await import('./actions.ts'), tap = await import('./now.ts'), nav = await import('./nav.ts');
  tap.applyAnswers();
  st.commit({});
  return { st, act, tap, nav };
}

beforeEach(() => { disk.clear(); told = null; vi.useFakeTimers(); vi.stubGlobal('window', { GoLocalNative: phone }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** What the live site says about every train of one day. */
const KINDS = ['none', 'none', 'stale', 'minus', 'on time', '3', '8', '15', '40', 'shrinks', 'grows', 'comes and goes'] as const;
type Kinds = Map<string, (typeof KINDS)[number]>;
function liveOf(kinds: Kinds, date: string, now: number): LiveMap {
  const out: LiveMap = {}, ms = epochOf(date, now);
  const good = (id: string, delay: number, age = 1): LiveTrain => ({ tripId: id, ok: true, delayMin: Math.max(0, delay), updatedAt: ms - age * 60000, fetchedAt: ms });
  for (const [id, k] of kinds) {
    if (k === 'stale') out[id] = good(id, 12, 9);
    else if (k === 'minus') out[id] = good(id, -1);
    else if (k === 'on time') out[id] = good(id, 0);
    else if (k === '3' || k === '8' || k === '15' || k === '40') out[id] = good(id, Number(k));
    else if (k === 'shrinks') out[id] = good(id, 25 - (now % 60) / 2);
    else if (k === 'grows') out[id] = good(id, (now % 60) / 2);
    else if (k === 'comes and goes') out[id] = now % 7 < 3 ? good(id, 9) : { tripId: id, ok: false, reason: 'offline', fetchedAt: ms };
  }
  return out;
}

/** Like state/live.ts: only trains he still needs are asked for, and a failed round keeps the last good report. */
function asked(app: App, kinds: Kinds, date: string, now: number): LiveMap {
  const s = app.st.getState(), t = app.st.tripOf(s), all = liveOf(kinds, date, now), live = { ...s.live };
  const want = t ? liveTargets(t.session, t.option, t.ev, now) : app.st.choicesOf(s).slice(0, 2).flatMap((o) => liveTargets(s.session, o, null, now));
  for (const { tripId } of want) if (all[tripId]?.ok || !live[tripId]?.ok) live[tripId] = all[tripId];
  return live;
}

const fail = (why: string, x: unknown): never => { throw new Error(`${why}: ${JSON.stringify(x)}`); };
const own = (live: LiveMap, id: string, date: string, now: number) => {
  const l = live[id];
  return l?.ok && l.delayMin != null && epochOf(date, now) - (l.updatedAt ?? 0) <= 5 * 60000 ? l.delayMin : 0;
};

/** A train he is told he can take: it stops there, runs today, has not left, and the change is never under 5 min. */
function catchable(why: string, o: Option, s: ReturnType<Store['getState']>, earliest: number) {
  const e = evaluate(o, s.live, s.tt, s.date, s.now, s.settings), info = { why, now: s.now, earliest, o, legs: e.legs };
  if (e.legs[0]!.dep < earliest) fail('a train he can not catch', info);
  o.legs.forEach((l, i) => {
    const t = s.tt.trips.find((x) => x.id === l.tripId && runsOn(x, s.date)) ?? fail('does not run today', info);
    if (isHidden(t, s.date)) fail('AC or ladies train', info);
    if (l.dep + own(s.live, l.tripId, s.date, s.now) > e.legs[i]!.dep) fail('its own report says later', info);
    if (i && (l.dep - o.legs[i - 1]!.arr < 5 || e.legs[i]!.dep - e.legs[i - 1]!.arr < 5)) fail('change under 5 min', info);
  });
}

/** Does any train still go to where he wants, from where he is? Found the slow way, without the planner. */
function anyTrain(tt: Timetable, date: string, from: string, to: string, at: number, missed: string[]): boolean {
  return tt.trips.some((t) => {
    if (!runsOn(t, date) || isHidden(t, date) || missed.includes(t.id)) return false;
    const i = t.stops.findIndex((x) => x[0] === from), j = t.stops.findIndex((x, k) => k > i && x[0] === to);
    return i >= 0 && j > i && t.stops[i]![1] >= at && t.stops[i]![1] < 1439;
  });
}

const SCREENS = ['leave', 'ways', 'walk', 'wait', 'look', 'ride', 'hop', 'next', 'platform', 'unsure', 'ask', 'bag', 'stand', 'near', 'seat', 'sit', 'down', 'stuck', 'done'];
const seen = new Map<string, number>();
let switched = 0;
/** The new screens: always exactly one, about a train of the plan, and every way it offers can be caught. */
function checkScreen(app: App) {
  const s = app.st.getState(), t = app.st.tripOf(s);
  if (t) {
    const n = app.tap.nowOf(s, t), info = { now: s.now, n, x: t.session };
    if (!SCREENS.includes(n.id) || !t.option.legs[n.leg] || !Number.isFinite(n.stopsLeft) || (n.nextStop && !Number.isFinite(n.nextStop.time))) fail('no screen', info);
    seen.set(n.id, (seen.get(n.id) ?? 0) + 1);
    if (t.session.stuck && !t.session.done && n.id !== 'stuck') fail('he could not get down, and the screen shows something else', info);
    if (t.option.legs.length < 2 && ['look', 'ride', 'hop', 'next', 'platform'].includes(n.id)) fail('a change on a way without one', info);
    if (n.id === 'down' && t.ev.reachStation - s.now > Math.max(4, s.settings.downLead[t.option.dir])) fail('get down too early', info);
    if (['sit', 'stand', 'near', 'seat', 'ask'].includes(n.id) && t.ev.reachStation - s.now <= s.settings.downLead[t.option.dir]) fail('get down is missing', info);
    if (t.session.stuck?.option) { const o = t.session.stuck.option; if (o.legs.length > 3 || o.legs.some((l, i) => i > 0 && l.dep - o.legs[i - 1]!.arr < 4) || o.legs[0]!.dep < Math.min(t.session.stuck.arr, s.now)) fail('way back', info); }
    app.tap.earlierOf(s, t); app.tap.asksDowns(s, t); app.tap.patternOf(s, t);
  }
  const x = s.session;
  if (x && !x.done && !x.off) {
    const list = app.tap.waysOf(s), walking = x.dir === 'home' && !x.said?.includes('at:DIGH') && !x.here && !x.from && s.now < x.startedAt + s.settings.digToOfficeMin + 3 ? x.startedAt + s.settings.digToOfficeMin + 3 : s.now;
    if (new Set(list.map((w) => w.id)).size !== list.length) fail('a way twice', list);
    for (const w of list) {
      catchable(`way ${w.id}`, w.option, s, x.stuck ? 0 : walking);
      if (w.next) catchable(`next of ${w.id}`, w.next, s, walking);
      if (w.option.legs.some((l) => s.ac.includes(l.tripId) || x.missed.includes(l.tripId))) fail('a way with an AC train or a missed one', w);
    }
  }
}

const MAIN = ['off', 'early', 'leave', 'office', 'reached', 'running'];
/** The bar at the bottom is there on every main screen and on no other. The arrow or Back leads to a main screen, and never out of the app from a trip. */
function checkWays(app: App) {
  const { nav, st } = app, s = st.getState(), v = nav.viewOf(s), m = nav.momentOf(s, v), busy = nav.isBusy(v, m), info = { now: s.now, v, m, x: s.session };
  if (busy === (MAIN.includes(v) || /^(leave|done)/.test(m))) fail('the bar at the bottom is on the wrong screens', info);
  if (busy !== (nav.onTheWay(s) && !(s.away && v === 'running'))) fail('the trip is not where the app thinks', info);
  if (s.away && (!s.session || s.session.done)) fail('he is away from a trip that is over', info);
  if (v === 'running' && nav.isBusy(v, m)) fail('no bar on the main screen', info);
}
/** Goes back until the app would close, and looks where he is then. Afterwards everything is as before. */
function backToMain(app: App) {
  const { nav, st } = app, was = st.getState(), at = nav.viewOf(was);
  let n = 0;
  for (; n < 6 && nav.goBack(); n++);
  const s = st.getState(), v = nav.viewOf(s), info = { now: s.now, at, v, n, x: was.session };
  if (n === 6) fail('Back never ends', info);
  if (s.page || s.sheet || s.tab !== 'today') fail('something still lies on the main screen', info);
  if (!MAIN.includes(v) && !/^(leave|done)/.test(nav.momentOf(s, v))) fail('Back ends on a screen that is not a main screen', info);
  // A trip with a train goes on, whatever he presses.
  if (was.session?.option && !was.session.done && nav.onTheWay(was) && nav.momentOf({ ...was, away: null }, 'plan') !== 'ways' && s.session !== was.session) fail('Back has changed the trip', info);
  st.commit({ session: was.session, tab: was.tab, page: was.page, sheet: was.sheet, away: was.away, snack: was.snack });
}

function check(app: App, schedule: { offNow: boolean }) {
  const s = app.st.getState(), x = s.session, t = app.st.tripOf(s);
  if (x && x.date !== s.date) fail('a trip of another day', x);
  checkScreen(app);
  checkWays(app);
  if (x?.stopped && (!x.done || x.option || !x.seen)) fail('a stopped trip still runs', x);
  const running = !schedule.offNow && !!x && !x.done;
  if (x && !x.done && !!x.off !== schedule.offNow) fail('the trip does not know that the schedule is off', x);
  if (t) {
    if (t.option.legs.some((l) => !Number.isFinite(l.dep))) fail('no time', t.option);
    const steps = stepsFor(t.session, t.ev, s.now, s.settings), info = { now: s.now, phase: t.phase, steps };
    // He may keep a plan with a change that does not hold. Then the screen says so at that step.
    if (steps.some((a, i) => i > 0 && a.time < steps[i - 1]!.time && !(t.ev.broken && /^You would miss/.test(steps[i - 1]!.sub ?? '')))) fail('step times go back', info);
    if (steps.filter((a) => a.state === 'now').length !== (t.phase === 'done' ? 0 : 1)) fail('not exactly one current step', info);
    const last = t.option.legs[t.option.legs.length - 1]!, e = t.ev.legs[t.ev.legs.length - 1]!;
    const walk = t.option.dir === 'office' ? s.settings.digToOfficeMin : s.settings.homeWalkMin;
    if (t.ev.reachPlace !== last.arr + e.delay + walk || steps[steps.length - 1]!.time !== t.ev.reachPlace) fail('time at the end does not fit the trains', { ...info, option: t.option });
    if (running && t.phase === 'done') fail('over, but not marked as done', info);
    if (running && !x.stuck && !x.needChoice && x.keep !== t.option.id && (t.phase === 'before' || t.phase === 'board1' || t.phase === 'ride1' || t.phase === 'change') && t.ev.broken) fail('broken change without a question', info);
  }
  if (running) {
    const home = x.dir === 'home', walking = home && !x.said?.includes('at:DIGH') && s.now < x.startedAt + s.settings.digToOfficeMin + 3 ? x.startedAt + s.settings.digToOfficeMin + 3 : s.now;
    const list = x.option || x.needChoice || !home ? app.st.choicesOf(s) : [];
    if (x.needChoice || !x.option) for (const o of list) catchable('choice', o, s, t?.phase === 'before' ? s.now + s.settings.homeWalkMin : walking);
    for (const o of app.st.backupsOf(s)) catchable('if you miss it', o, s, walking);
    if (t && (t.phase === 'before' || t.phase === 'board1')) {
      const side = sideTrain({ tt: s.tt, date: s.date, plan: t.option, settings: s.settings });
      if (side && side.legs[0]!.dep >= s.now) catchable('direct train', side, s, s.now);
    }
    if (!x.option && home && !x.needChoice) {
      const r = eveningOptions({ tt: s.tt, date: s.date, leftAt: x.startedAt, settings: s.settings, live: s.live, now: s.now, at: s.now > x.startedAt + s.settings.digToOfficeMin + 3 ? s.now : undefined });
      for (const o of [r.seat, r.direct]) if (o) catchable('way home', o, s, walking);
    }
    if (!x.option && (x.needChoice || !home) && !list.length) {
      const from = x.from ?? (home ? 'DIGH' : 'KLMG'), at = Math.max(walking, x.missedLegs?.at(-1)?.dep ?? 0) + (x.walk ?? 0) + 1;
      if (anyTrain(s.tt, s.date, from, home ? 'KLMG' : 'DIGH', at, x.missed)) fail('nothing to choose although a train still runs', { now: s.now, x });
    }
  }
  // What Android watches is what he sees.
  const w = JSON.parse(told!) as WatchWeek, d = w.days[0]!;
  if (d.date !== s.date || d.on === schedule.offNow || w.days.length !== 10) fail('Android has another day', { now: s.now, d });
  if (x && !x.done && t) {
    const text = (l: { tripId: string; from: string; dep: number }) => `${l.tripId} ${l.from}${running ? ` ${l.dep}` : ''}`; // a stopped trip is not kept up to date
    const same = d.legs.map(text).join() === t.option.legs.map(text).join();
    if (!same || d.dir !== t.option.dir) fail('Android watches other trains', { now: s.now, d, option: t.option });
  } else if (x && d.legs.length) fail('no train is picked or the trip is over, but Android watches trains', { now: s.now, d, x });
  if (w.alerts !== s.settings.alerts || w.changeMin !== s.settings.changeMin || w.leaveLeadMin !== s.settings.leaveLeadMin) fail('settings of the watch plan', w);
  const usual = watchWeek({ session: null, tt: s.tt, date: s.date, settings: s.settings, days: s.days, today: s.today, health: s.health, now: s.now, asked: s.asked, boards: app.st.boardsOf(s) });
  if (JSON.stringify([w.days.slice(1), w.routine]) !== JSON.stringify([usual.days.slice(1), usual.routine])) fail('Android has old plans for the next days', { w, usual });
  if (!x && JSON.stringify(d) !== JSON.stringify(usual.days[0])) fail('Android has an old usual morning', { d, usual: usual.days[0] });
  // Saved trips.
  const keys = s.trips.map((r) => r.date + r.dir + r.trains.map((l) => l.tripId).join());
  if (new Set(keys).size !== keys.length || new Set(s.trips.map((r) => r.id)).size !== s.trips.length) fail('a trip is saved twice', s.trips);
  if (disk.has('trips') && JSON.stringify(s.trips) !== disk.get('trips')) fail('trips are not on the disk', s.trips);
}

const MARKS: DayMark[] = [{ kind: 'leave' }, { kind: 'holiday' }, { kind: 'work' }, { kind: 'work', officeBy: 510 }, { kind: 'work', officeBy: 570 }, { kind: 'work', officeBy: 615 }];
/** One day. Returns how many trips were saved. */
async function day(r: Random, date: string, base: Timetable) {
  let tt = base, offNow = false, offFrom = Infinity;
  const kinds = new Map(tt.trips.map((t) => [t.id, r.chance(0.5) ? 'none' as const : r.pick(KINDS)]));
  const calm = r.chance(0.5), leaves = r.int(900, 1290), opened = r.pick([300, 300, 420, 470, 690, 1000]);
  disk.set('timetable', JSON.stringify(tt));
  // Some days are marked in the calendar: leave, a working day, another office time.
  const mark = r.chance(0.4) ? r.pick(MARKS) : null, days: Days = mark ? { [date]: mark, [addDays(date, 2)]: r.pick(MARKS) } : {};
  disk.set('days', JSON.stringify(days));
  const itself = isOnDay(date, null, days);
  offNow = !itself;
  if (offNow) offFrom = 0;
  clock(date, opened);
  let app = await start();
  let stopped = -1; // since when he has stopped a trip and begun no new one
  const before = app.st.getState().trips.length, log: string[] = [];
  for (let m = opened; m <= 1380; m++) {
    clock(date, m);
    if (r.chance(0.004)) { app = await start(); log.push(`${m} restart`); } else app.st.clockTick();
    app.st.commit({ live: asked(app, kinds, date, m) });
    const act = (name: string, f: () => void) => { log.push(`${m} ${name}`); f(); };
    try {
      check(app, { offNow });
      if (r.chance(0.02)) backToMain(app);
      // Around in the app, also where he should not be able to get lost.
      if (r.chance(0.02)) {
        const { nav } = app, n = r.int(0, 6);
        if (n === 0) act('nav back', () => nav.goBack()); else if (n === 1) act('nav today', () => nav.goTab('today')); else if (n === 2) act('nav trips', () => nav.goTab('trips'));
        else if (n === 3) act('nav open', () => nav.openTrip()); else if (n === 4) act('nav days', () => app.act.openPage({ name: 'days' })); else if (n === 5) act('nav more', () => app.act.openSheet({ name: 'more', tab: 'help' })); else act('nav where', () => app.act.openSheet({ name: 'notOnTrain' }));
        if (n < 2 || n === 3) { const v = nav.viewOf(app.st.getState()), y = app.st.getState(); if (n && (y.page || y.sheet || y.tab !== 'today')) fail('an old screen is still there', { n, v }); if (n === 1 && nav.isBusy(v, nav.momentOf(y, v)) && v !== 'pickhome') fail('Today does not show the main screen', { v }); }
      }
      if (!offNow && r.chance(0.002) && app.st.getState().session && !app.st.getState().session!.done) {
        const old = app.st.getState();
        act('STOP', () => app.nav.stopTrip());
        const y = app.st.getState(), v = app.nav.viewOf(y);
        if (y.page || y.sheet || y.away || y.tab !== 'today' || !['leave', 'office'].includes(v) || app.nav.onTheWay(y) || y.trips !== old.trips) fail('Stop does not end on a clean main screen', { v, y: y.session });
        if (r.chance(0.3)) { act('take the stop back', () => app.act.undo()); if (JSON.stringify(app.st.getState().session) !== JSON.stringify(old.session)) fail('Undo does not bring the trip back', old.session); } else stopped = m;
      }
      else if (stopped >= 0) {
        const y = app.st.getState(), v = app.nav.viewOf(y);
        if (y.session && !y.session.done) stopped = -1; // he has begun a new one, or switched the day off and on
        else if (!offNow && (v !== (m < 660 && y.session?.stopped ? 'office' : 'leave') && v !== 'reached')) fail('after Stop it does not stay on the main screen', { m, v, x: y.session });
        else if (v === 'office' && r.chance(0.02)) { act('start again', () => app.nav.startAgain()); if (app.nav.viewOf(app.st.getState()) === 'office') fail('Start again does nothing', {}); stopped = -1; }
      }
      const s = app.st.getState(), x = s.session, t = app.st.tripOf(s);
      if (r.chance(0.002)) {
        // The switch: in the app, or on the widget while the app is in the background.
        const on = offNow, widget = r.chance(0.5);
        act(`schedule ${on ? 'on' : 'off'}${widget ? ' by widget' : ''}`, () => {
          if (widget) { phone.setToday(itself === on ? '' : JSON.stringify({ date, mode: on ? 'on' : 'off' })); app.st.reloadFromPhone('today'); }
          else app.act.setSchedule(on);
        });
        offNow = !on; offFrom = offNow ? m : Infinity;
      }
      else if (r.chance(0.002)) {
        const id = r.pick(tt.trips).id, by = r.int(-4, 4);
        const plan = x?.option?.legs.map((l) => l.tripId) ?? [], hit = plan.length && r.chance(0.7) ? r.pick(plan) : id;
        tt = { ...edit(tt, (y) => (y.id !== hit ? y : r.chance(0.3) ? null : shift(y, by))), fetchedAt: `${date} ${m}` };
        disk.set('timetable', JSON.stringify(tt));
        act(`timetable ${hit} ${by}`, () => app.st.reloadFromPhone('timetable'));
      }
      else if (!offNow && m === leaves) act('leaving', () => app.act.leaveNow());
      else if (!offNow && x && !x.done) {
        if (!x.option && x.dir === 'home' && !x.needChoice) {
          const w = eveningOptions({ tt: s.tt, date, leftAt: x.startedAt, settings: s.settings, live: s.live, now: m, at: m > x.startedAt + 13 ? m : undefined }), l = [w.seat, w.direct].filter((o): o is Option => !!o);
          if (l.length && r.chance(0.4)) act('way home', () => app.act.take(r.pick(l)));
          else if (r.chance(0.02)) act('back', () => app.nav.goBack());
        } else if (x.needChoice || !x.option) {
          const l = app.st.choicesOf(s);
          if (l.length && r.chance(0.15)) act('choice', () => app.act.take(r.pick(l)));
          else if (x.needChoice === 'late' && r.chance(0.05)) act('keep', () => app.act.keepPlan());
        } else if (t && !calm) {
          const b = app.st.backupsOf(s);
          if (t.phase !== 'walk' && r.chance(0.02)) act('missed', () => app.act.missed());
          else if (b.length && r.chance(0.01)) act('backup', () => app.act.takeInstead(r.pick(b)));
          else if (x.dir === 'office' && r.chance(0.004)) act('still at home', () => app.act.stillAtStart(r.chance(0.5)));
          else if (x.dir === 'home' && r.chance(0.002)) act('not leaving', () => app.act.cancelTrip());
          else if (t.phase === 'change' && r.chance(0.1)) act('same train', () => app.act.answerSameTrain(r.pick(['same', 'changed']), t.option.legs[1]!.from));
        }
        // What he tells on the way, in the order the screen asks, sometimes too early.
        if (t && r.chance(0.08)) {
          const legs = t.option.legs, a = legs[0]!, z = legs[legs.length - 1]!, sayIt = (w: string) => act(w, () => app.act.tell(w, w));
          if (t.stage === 'home') act('left', () => app.act.leftHome());
          else if (t.stage === 'walk') sayIt(`at:${a.from}`);
          else if (t.stage === 'station') sayIt(`on:${a.tripId}`);
          else if (t.stage === 'ride1') sayIt(r.chance(0.5) ? `on:${a.tripId}` : `off:${a.tripId}`);
          else if (t.stage === 'where') act('board', () => app.act.boardSays(r.chance(0.6) ? { to: 'GMN', dep: 459, tripId: 'x', mine: r.chance(0.5), times: 0 } : null, z.from));
          else if (t.stage === 'stay') act('board changed', () => app.act.boardChanged(z.from));
          else if (t.stage === 'change') { if (r.chance(0.5)) act('platform', () => app.act.tellPlatform(r.pick(['1', '3']))); else sayIt(`on:${z.tripId}`); }
          else if (t.stage === 'ride2') r.pick([() => sayIt(`on:${z.tripId}`), () => act('crowd', () => app.act.tellCrowd(r.pick([1, 2, 3, 4]))), () => act('seat now', () => app.act.gotSeatNow()), () => s.now > t.ev.reachStation - 5 && sayIt(`off:${z.tripId}`)])();
          else if (t.stage === 'last') { if (r.chance(0.6)) act('out', () => app.act.tellOut(r.pick(['easy', 'push', 'stuck']))); else sayIt('there'); }
        }
        // The new screens: he taps what the screen of this minute offers, or takes a rare way through Help.
        if (t && app.st.getState().session === x && r.chance(0.12)) {
          const T = app.tap, n = T.nowOf(s, t), tapIt = (name: string, f: () => void) => act(`${n.id}: ${name}`, f), dest = t.option.legs[n.leg]!.to;
          const quickerTap = () => {
            const q = T.quickerOf(s);
            if (!q) return;
            const all = [...q.best, ...q.stops.flatMap((y) => y.trains)], info = { now: s.now, q };
            for (const y of all) {
              const b = y.option.legs[1]!, tr = s.tt.trips.find((z) => z.id === b.tripId && runsOn(z, s.date));
              if (!tr || isHidden(tr, s.date) || y.dep - y.arr < 2 || y.arr < s.now || y.dep !== b.dep + y.delay || b.from !== y.at || b.to !== t.option.legs.at(-1)!.to || b.tripId === q.leg.tripId) fail('a quicker train that is none', { y, ...info });
            }
            if (q.best.some((y) => y.diff > 5)) fail('too late for the quicker list', info);
            if (q.stay && r.chance(0.4)) { tapIt('stay in', () => T.stayIn()); if (app.st.getState().session!.stay || app.st.tripOf(app.st.getState())!.ev.reachStation !== q.reach) fail('staying does not bring the old plan back', { x: app.st.getState().session, q }); }
            else if (all.length) {
              const y = r.pick(all);
              tapIt(`quicker by ${y.leg.dep} from ${y.at}`, () => T.switchTo(y));
              const z = app.st.tripOf(app.st.getState())!;
              if (z.option.legs.length !== 2 || z.option.legs[1]!.tripId !== y.leg.tripId || z.ev.reachStation !== y.reach || z.phase !== 'ride1' && z.phase !== 'change') fail('the quicker train is not the plan', { y, z, q });
              switched++;
            }
          };
          const of: Partial<Record<typeof n.id, (() => void)[]>> = {
            ways: [() => { const l = T.waysOf(s); if (l.length) tapIt('way', () => T.pickWay(r.pick(l).option)); }], walk: [() => tapIt('station', () => T.atStation())],
            wait: [() => tapIt('on', () => T.gotOn(n.leg))], next: [() => tapIt('on', () => T.gotOn(n.leg))], unsure: [() => tapIt('on', () => T.gotOn(n.leg))],
            look: [() => tapIt('mine', () => T.boardIsMine()), () => tapIt('other', () => T.boardIsOther())], platform: [() => tapIt('pf', () => T.platformWas(r.pick(['1', '3', null])))],
            hop: [() => tapIt('off', () => T.gotDown()), () => tapIt('could not', () => T.couldNotGetDown())], ask: [() => tapIt('sits', () => T.sits()), () => tapIt('stands', () => T.stands())],
            bag: [() => tapIt('bag up', () => T.bagIs(true)), () => tapIt('no bag', () => T.bagIs(false))],
            stand: [() => tapIt('seat', () => T.gotSeat()), () => tapIt('bag', () => T.bagIs(true)), quickerTap], near: [() => tapIt('not yet', () => T.stands())],
            seat: [() => tapIt('at', () => T.seatWasAt(r.pick(['NEU', 'TAPG', 'JNJ']))), () => tapIt('ok', () => T.seatDone())], sit: [() => tapIt('crowd', () => app.act.tellCrowd(2)), quickerTap], ride: [quickerTap],
            down: [() => tapIt('off', () => T.gotDown()), () => tapIt('could not', () => T.couldNotGetDown())], stuck: [() => tapIt('out', () => T.outThere())],
            done: [() => tapIt('easy', () => T.outWas(r.pick(['easy', 'push']))), () => tapIt('earlier', () => T.ringEarlier(r.chance(0.5))), () => tapIt('downs', () => T.saveDowns(r.pick([[], ['NEU'], ['TAPG', 'NEU']])))],
          };
          if (r.chance(0.05)) act('AC', () => T.isAC(r.int(0, t.option.legs.length - 1)));
          else if (r.chance(0.05)) act('platform', () => T.platformIsNow('4'));
          else if (r.chance(0.05)) act('ends', () => T.endsAt(r.pick(['NEU', 'TAPG', 'BEPR', 'JNJ', 'VSH', dest])));
          else if (of[n.id]) r.pick(of[n.id]!)();
        }
        if (r.chance(0.02)) act('seat', () => app.act.answerSeat(r.pick(['seat', 'standing'])));
      }
      if (r.chance(0.01) && app.st.getState().snack?.undo) act('undo', () => app.act.undo());
      check(app, { offNow });
      const last = app.st.getState().trips[0];
      if (last && last.date === date && app.st.getState().trips.length > before && !log.includes('saved ' + last.id)) {
        log.push('saved ' + last.id);
        if (offFrom < m) fail('saved while the schedule is off', last);
      }
    } catch (e) { throw new Error(`${date} at ${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}, after ${log.slice(-12).join(', ')}\n${(e as Error).message.slice(0, 3000)}`, { cause: e }); }
  }
  return app.st.getState().trips.length - before;
}

const AC = edit(FULL, (t) => (Number(t.id) % 6 === 0 ? { ...t, type: 'AC' } : Number(t.id) % 11 === 0 ? { ...t, note: 'Ladies Special. General on Sunday' } : t));
const SETTINGS: Partial<Settings>[] = [{}, {}, { changeMin: 8, homeWalkMin: 10, leaveLeadMin: 20 }, { digToOfficeMin: 20, officeBy: 570, alerts: false }, { homeWalkMin: 2, leaveLeadMin: 5, seatExtraMaxMin: 40 }];

/** One week by default. By hand, before a release: GOLOCAL_DAYS=300 npx vitest run src/state/day.test.ts */
const DAYS = Number(process.env.GOLOCAL_DAYS) || 7;

describe('days at random', () => {
  it.each([['full runs', FULL], ['with AC trains', AC], ['inside the app', seedTimetable]] as [string, Timetable][])('%s', async (name, tt) => {
    let trips = 0;
    for (let i = 0; i < DAYS; i++) {
      const r = random(i * 7919 + name.length * 104729);
      disk.set('settings', JSON.stringify(r.pick(SETTINGS)));
      trips += await day(r, addDays('2026-12-24', i), tt);
    }
    expect(trips).toBeGreaterThan(DAYS / 5);
  }, 60000 + DAYS * 5000);
  // 'near' needs three trips with a seat at the same station in the same train: see now.test.ts.
  it('these days have used the quicker trains', () => { expect(switched).toBeGreaterThan(3); });
  it('these days have shown every screen', () => { expect(SCREENS.filter((x) => x !== 'near' && !seen.has(x))).toEqual([]); });
});
