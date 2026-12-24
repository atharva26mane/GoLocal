/**
 * Everything that asks the internet or the phone for his place. Only while he looks at the app and a trip is running:
 * the trains of his plan once a minute, the lines every 10 minutes, his place once per train and only if he wants that.
 */
import {
  guessTrains, healthAfter, judgePlace, lateCandidates, lineSample, liveTargets, neighbours, nextPollMs, parseLive, parseNews, placeCheckDue, quickerTargets, trainsRunningNow, withSample,
  type LineInfo, type LiveMap, type LiveTrain, type Option, type PlaceCheck, type Timetable,
} from '../core/index.ts';
import { httpGet, locate } from '../bridge.ts';
import { KEEP_PLACES } from './saved.ts';
import { nowOf, waysOf } from './now.ts';
import { choicesOf, clockMs, commit, ctxOf, getState, isOn, nextLeg, onCommit, tripOf, type State } from './store.ts';

type Target = { tripId: string; line: string };
const liveUrl = (t: Target) => `https://m-indicator.online/api/live?train=${encodeURIComponent(t.tripId)}&line=${encodeURIComponent(t.line)}`;
export async function askLive(t: Target): Promise<LiveTrain> {
  const r = await httpGet(liveUrl(t));
  return parseLive(t.tripId, r.status, r.body, Date.now());
}

function targetsOf(s: State): Target[] {
  // He is looking for the train he is in: the ones it can be by the timetable.
  if (s.page?.name === 'aboard' && isOn(s)) return s.page.station ? guessTrains({ ...ctxOf(s), live: undefined, dir: s.page.dir, where: s.page.where, station: s.page.station }).map((g) => ({ tripId: g.tripId, line: g.line })) : [];
  if (!s.session || s.session.done || !isOn(s)) return [];
  const trip = tripOf(s);
  if (trip) {
    const own = liveTargets(trip.session, trip.option, trip.ev, s.now);
    // "Which way today?" is open: the first train of every way, so that no late one is offered as on time.
    // "Go quicker" is open: the trains that he could change to, above all the late ones.
    if (s.page?.name === 'quicker') return [...own, ...quickerTargets(trip.session, ctxOf(s))].filter((t, i, l) => l.findIndex((x) => x.tripId === t.tripId) === i).slice(0, 8);
    if (nowOf(s, trip).id !== 'ways') return own;
    const more = waysOf(s).flatMap((w) => liveTargets(s.session, w.option, null, s.now).slice(0, 1));
    return [...own, ...more].filter((t, i, l) => l.findIndex((x) => x.tripId === t.tripId) === i).slice(0, 7);
  }
  // While he picks: the first two ways, trains that should have left but may be late, and the first trains of the other ways.
  const seen = new Set<string>(), list = choicesOf(s), of = (o: Option) => liveTargets(s.session, o, null, s.now);
  return [...list.slice(0, 2).flatMap(of), ...lateCandidates({ ...ctxOf(s), session: s.session }), ...list.slice(2).flatMap((o) => of(o).slice(0, 1))]
    .filter((t) => !seen.has(t.tripId) && seen.add(t.tripId)).slice(0, 10);
}

const sessionKey = (s: State) => (s.session ? `${s.session.date}|${s.session.dir}|${s.session.startedAt}` : 'none');
const idsOf = (t: Target[]) => t.map((x) => x.tripId).join();
let timer: ReturnType<typeof setTimeout> | undefined;
/** `wanted`: the trains of the last round. `notBefore`: the site asked for a break (429). */
let busy = false, refused = '', wanted = '', notBefore = 0;

/** The train he waits for sends nothing: do the trains around it? Asked only from 15 min before it comes. */
function othersOf(s: State, got: LiveTrain[]): Target[] {
  const leg = nextLeg(tripOf(s));
  if (!leg || leg.startsHere || leg.dep - s.now > 15 || leg.dep < s.now - 60 || got.some((g) => g.http === 429 || g.reason === 'offline' || g.reason === 'blocked' || g.reason === 'error')) return [];
  if (!got.some((g) => g.tripId === leg.tripId && !g.ok)) return [];
  return neighbours(leg, s.tt, s.date, s.now).slice(0, 4).filter((t) => !got.some((g) => g.tripId === t.tripId));
}

async function round() {
  clearTimeout(timer);
  const s = getState();
  if (busy || s.test || document.hidden || refused === sessionKey(s)) return;
  const all = targetsOf(s);
  wanted = idsOf(all);
  if (!all.length) return;
  const now = Date.now();
  if (now < notBefore) { timer = setTimeout(() => void round(), notBefore - now); return; }
  const due = all.filter((t) => now - (s.live[t.tripId]?.fetchedAt ?? 0) > 25000);
  let wait: number | null = 60000;
  if (due.length) {
    busy = true;
    let got: LiveTrain[], more: LiveTrain[] = [];
    try {
      got = await Promise.all(due.map(askLive));
      if (!getState().test && !document.hidden) more = await Promise.all(othersOf(getState(), got).map(askLive));
    } finally { busy = false; }
    if ([...got, ...more].some((g) => g.http === 429)) notBefore = Date.now() + 120000;
    if (getState().test) return;
    wait = nextPollMs([...got, ...more]);
    if (wait === null) refused = sessionKey(getState());
    commit({ live: merge(getState().live, [...got, ...more]), health: healthAfter(getState().health, s.date, got) }); // has he picked another train meanwhile? Then onCommit asks for that one at once
  }
  clearTimeout(timer);
  // Nobody looks, or the trip is over: no more timer. Opening the app starts it again.
  if (wait !== null && !document.hidden && targetsOf(getState()).length) timer = setTimeout(() => void round(), wait);
}
function merge(before: LiveMap, got: LiveTrain[]): LiveMap {
  const live = { ...before };
  for (const g of got) {
    const old = live[g.tripId];
    // The site has only an older report: still better than the timetable, a late train does not get faster.
    const late = g.reason === 'stale' && !!g.delayMin && g.updatedAt != null && (!old?.ok || g.updatedAt > (old.updatedAt ?? 0));
    // A failed round keeps the last report for the rest of the trip. Core knows that it is old.
    live[g.tripId] = late ? { ...g, ok: true, miss: g.reason } : !g.ok && old?.ok ? { ...old, fetchedAt: g.fetchedAt, miss: g.reason } : g;
  }
  return live;
}
/** After a resume, and when his plan changes. */
export const pollNow = () => void round();
/** "Try again" on the card. Without a trip it asks for one train that runs now. */
export async function tryAgain(): Promise<boolean> {
  const s = getState(), t = targetsOf(s).length ? targetsOf(s).slice(0, 2) : trainsRunningNow(s.tt, s.date, s.now).slice(0, 2);
  if (s.test || !t.length) return false;
  refused = '';
  const got = await Promise.all(t.map(askLive));
  commit({ live: merge(getState().live, got), health: healthAfter(getState().health, s.date, got) });
  pollNow();
  return got.some((g) => g.ok);
}

/* ---------- how the lines run: every 10 minutes during a trip, once when he opens the app without one ---------- */
const NEWS = 'https://m-indicator.online/api/news?city=mumbai';
let newsBusy = false, newsTried = 0, opened = true;
const running = (s: State) => !!s.session && !s.session.done && isOn(s);
function newsDue(s: State): boolean {
  if (newsBusy || s.test || document.hidden || !isOn(s) || (refused !== '' && refused === sessionKey(s))) return false;
  const first = opened, age = Date.now() - Math.max(newsTried, s.line?.fetchedAt ?? 0);
  opened = false;
  if (running(s)) return age >= 10 * 60000;
  // In office before noon, or home already: he does not need it any more.
  if (s.session?.done && (s.session.dir === 'home' || s.now < 900)) return false;
  return first && age >= 30 * 60000 && (s.now < 600 || s.now >= 900);
}
/** `asked`: he has tapped "Try again". */
export async function news(asked = false) {
  const s = getState();
  if (asked ? newsBusy || !!s.test || document.hidden : !newsDue(s)) return;
  newsBusy = true;
  newsTried = Date.now();
  if (s.sheet?.name === 'line') commit({ lineBusy: true });
  try {
    const r = await httpGet(NEWS), at = Date.now();
    let info = parseNews(r.status, r.body, at, s.date);
    if (getState().test || document.hidden) return;
    if (r.status === 200) {
      const got = await Promise.all(lineSample(s.tt, s.date, s.now).slice(0, 3).map(askLive));
      if (getState().test) return;
      if (got.some((g) => g.reason === 'blocked')) refused = sessionKey(getState());
      const live = merge(getState().live, got);
      info = withSample(info, live);
      commit({ live, line: info });
    }
  } finally { newsBusy = false; if (getState().lineBusy) commit({ lineBusy: false }); }
}

/* ---------- one look at the place, 4 minutes after a train left, only when he has switched it on ---------- */
let looking = false;
async function look() {
  const s = getState(), t = tripOf(s);
  if (looking || document.hidden || !t || !running(s) || s.session!.needChoice) return;
  if (s.test ? s.test.show !== 'place' : s.settings.location === 'off' || s.perms.location === 'off') return;
  const due = placeCheckDue(t.session, t.ev, s.places, s.now);
  if (!due) return;
  const add = (result: PlaceCheck['result']) => commit({ places: [{ date: s.date, tripId: due.tripId, station: due.station, result, at: s.now }, ...getState().places].slice(0, KEEP_PLACES) });
  if (s.test) { add('still'); return; }
  looking = true;
  try {
    const fix = await locate();
    if (!getState().test) add(fix.ok ? judgePlace(fix, due.station) : 'unknown');
  } finally { looking = false; }
}

/* ---------- test mode: a pretended live report, no internet ---------- */
let simKey = '', lateId = '', simRun = 0;
export function pretend(tt: Timetable, t: Target, delay: number, now: number, ms: number): LiveTrain {
  const out: LiveTrain = { tripId: t.tripId, ok: true, delayMin: delay, updatedAt: ms - 60000, fetchedAt: ms };
  const stops = tt.trips.find((x) => x.id === t.tripId)?.stops ?? [];
  const i = stops.findLastIndex((x) => x[1] + delay <= now);
  if (i < 0) return out;
  const here = stops[i]!, next = stops[i + 1];
  const at = !next || here[1] + delay === now;
  return { ...out, lastStop: here[0], positionKind: at ? 'at-station' : 'after-station', status: at ? `At ${here[0]}` : `Between ${here[0]} - ${next[0]}` };
}
const BAD_LINE = (ms: number): LineInfo => ({
  at: ms - 4 * 60000, harbourUp: 22, harbourDown: 18, thane: 3, level: 'bad', fetchedAt: ms,
  notices: [{ id: 'test', title: 'Block on the Harbour line (test)', text: 'This is only an example. Trains between Panvel and Vashi run 20 to 25 minutes late until noon.' }],
});
function simulate(s: State) {
  if (!s.test) return;
  if (s.test.run !== simRun) { simRun = s.test.run ?? 0; simKey = ''; lateId = ''; }
  const all = targetsOf(s);
  if (!lateId && s.test.late && s.session?.option) lateId = s.session.option.legs[0]!.tripId;
  if (!s.test.late) lateId = '';
  const show = s.test.show, key = [s.date, s.now, s.test.late, lateId, show, ...all.map((t) => t.tripId)].join();
  if (key === simKey) return;
  simKey = key;
  const ms = clockMs(s.test), live = { ...s.live };
  for (const t of all) live[t.tripId] = pretend(s.tt, t, t.tripId === lateId ? s.test.late : 0, s.now, ms);
  const leg = show === 'sign' ? nextLeg(tripOf(s)) : null;
  if (leg && !leg.startsHere) {
    live[leg.tripId] = { tripId: leg.tripId, ok: false, reason: 'no-report', fetchedAt: ms };
    for (const t of neighbours(leg, s.tt, s.date, s.now)) live[t.tripId] = pretend(s.tt, t, 0, s.now, ms);
  }
  commit({ live, line: show === 'line' ? BAD_LINE(ms) : s.line });
}

export function startLive() {
  onCommit((s, prev) => {
    if (s.test) {
      clearTimeout(timer);
      simulate(s);
      void look();
      return;
    }
    if (document.hidden) return;
    if (prev.test) opened = true;
    // Round() remembers what it asked for. While one is still running this stays different, so nothing is forgotten.
    const want = idsOf(targetsOf(s));
    if (!want) clearTimeout(timer);
    else if (want !== wanted || prev.test) pollNow();
    if (s.now !== prev.now || s.session !== prev.session || prev.test) { void news(); void look(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(timer); else wakeUp(); });
  wakeUp();
}
/** He looks at the app again. */
export function wakeUp() {
  if (document.hidden) return;
  opened = true;
  pollNow();
  void news();
  void look();
}
