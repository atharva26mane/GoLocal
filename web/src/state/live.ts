/** Asks for live reports while the app is open: only trains of his plan, once a minute, and it stops when told to. */
import { liveTargets, nextPollMs, parseLive, type LiveTrain, type Timetable } from '../core/index.ts';
import { httpGet } from '../bridge.ts';
import { choicesOf, clockMs, commit, getState, isOn, onCommit, tripOf, type State } from './store.ts';

type Target = { tripId: string; line: string };
const liveUrl = (t: Target) => `https://m-indicator.online/api/live?train=${encodeURIComponent(t.tripId)}&line=${encodeURIComponent(t.line)}`;
export async function askLive(t: Target): Promise<LiveTrain> {
  const r = await httpGet(liveUrl(t));
  return parseLive(t.tripId, r.status, r.body, Date.now());
}

function targetsOf(s: State): Target[] {
  if (!s.session || s.session.done || !isOn(s)) return [];
  const trip = tripOf(s);
  if (trip) return liveTargets(trip.session, trip.option, trip.ev, s.now);
  // While he picks: the first trains on the list.
  const seen = new Set<string>();
  return choicesOf(s).slice(0, 2).flatMap((o) => liveTargets(s.session, o, null, s.now)).filter((t) => !seen.has(t.tripId) && seen.add(t.tripId)).slice(0, 4);
}

const sessionKey = (s: State) => (s.session ? `${s.session.date}|${s.session.dir}|${s.session.startedAt}` : '');
const idsOf = (t: Target[]) => t.map((x) => x.tripId).join();
let timer: ReturnType<typeof setTimeout> | undefined;
/** `wanted`: the trains of the last round. `notBefore`: the site asked for a break (429). */
let busy = false, refused = '', wanted = '', notBefore = 0;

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
    let got: LiveTrain[];
    try { got = await Promise.all(due.map(askLive)); } finally { busy = false; }
    if (got.some((g) => g.http === 429)) notBefore = Date.now() + 120000;
    if (getState().test) return;
    wait = nextPollMs(got);
    const live = { ...getState().live };
    for (const g of got) {
      const old = live[g.tripId];
      // A failed round keeps the last good report. Core ignores it once it is 5 minutes old.
      live[g.tripId] = !g.ok && old?.ok ? { ...old, fetchedAt: g.fetchedAt } : g;
    }
    if (wait === null) refused = sessionKey(getState());
    commit({ live }); // has he picked another train meanwhile? Then onCommit asks for that one at once
  }
  clearTimeout(timer);
  if (wait !== null) timer = setTimeout(() => void round(), wait);
}
/** After a resume, and when his plan changes. */
export const pollNow = () => void round();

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
function simulate(s: State) {
  if (!s.test) return;
  if (s.test.run !== simRun) { simRun = s.test.run ?? 0; simKey = ''; lateId = ''; }
  const all = targetsOf(s);
  if (!lateId && s.test.late && s.session?.option) lateId = s.session.option.legs[0]!.tripId;
  if (!s.test.late) lateId = '';
  const key = [s.date, s.now, s.test.late, lateId, ...all.map((t) => t.tripId)].join();
  if (key === simKey) return;
  simKey = key;
  const ms = clockMs(s.test), live = { ...s.live };
  for (const t of all) live[t.tripId] = pretend(s.tt, t, t.tripId === lateId ? s.test.late : 0, s.now, ms);
  commit({ live });
}

export function startLive() {
  onCommit((s, prev) => {
    if (s.test) { clearTimeout(timer); simulate(s); return; }
    // Round() remembers what it asked for. While one is still running this stays different, so nothing is forgotten.
    const want = idsOf(targetsOf(s));
    if (want && (want !== wanted || prev.test)) pollNow();
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(timer); else pollNow(); });
  pollNow();
}
