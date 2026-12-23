/** Live reports from m-indicator.online: reading them, and asking politely (rule 15, "Manners"). */
import type { LiveMap, LiveTrain, Option, Session, Settings, Timetable } from './types.ts';
import type { Evaluation } from './params.ts';
import { matchStation } from './stations.ts';
import { wrapNow } from './time.ts';
import { hasLeft, LIVE_MAX_AGE_MS } from './delays.ts';
import { runsOf } from './runs.ts';

const MAX_PER_ROUND = 4;
/** no report exists long before a train runs, so do not ask */
const ASK_BEFORE = 120;
/** more than this is a broken report, not a late train */
const MAX_DELAY = 300;

type Json = Record<string, unknown>;
const isObj = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown): number | undefined => {
  const n = typeof x === 'string' && x.trim() ? Number(x) : x;
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
};

/** Never throws. ok = a report of this train that is at most 5 min old. */
export function parseLive(tripId: string, httpStatus: number, bodyText: string, nowMs: number): LiveTrain {
  const base = { tripId, fetchedAt: nowMs, http: httpStatus };
  const no = (reason: NonNullable<LiveTrain['reason']>): LiveTrain => ({ ...base, ok: false, reason });
  if (!httpStatus) return no('offline');
  if (httpStatus === 401 || httpStatus === 403) return no('blocked');
  if (httpStatus === 429) return no('error');

  let body: unknown;
  try { body = JSON.parse(bodyText); } catch { body = null; }
  const message = isObj(body) && typeof body.message === 'string' ? body.message : '';
  // The site answers "nothing to tell" with a message and sometimes an error status. That is not a refusal.
  if (/no real-?time report/i.test(message)) return no('no-report');
  if (/live update is unavailable/i.test(message)) return no('not-available');
  if (httpStatus === 400) return no('blocked');
  if (httpStatus < 200 || httpStatus > 299 || !isObj(body) || !Array.isArray(body.trains)) return no('error');

  const t = body.trains.find((x): x is Json => isObj(x) && String(x.id) === tripId);
  if (!t) return no('no-report');
  const at = typeof body.updatedAt === 'string' ? Date.parse(body.updatedAt) : NaN;
  const out: LiveTrain = { ...base, ok: true };
  if (typeof t.status === 'string' && t.status.trim()) out.status = t.status.trim();
  out.lastStop = matchStation(typeof t.lastStop === 'string' ? t.lastStop : null);
  if (typeof t.positionKind === 'string') out.positionKind = t.positionKind;
  const delay = num(t.delayMinutes);
  if (delay !== undefined && delay <= MAX_DELAY) out.delayMin = Math.max(0, Math.round(delay));
  if (Number.isFinite(at)) out.updatedAt = at;
  if (out.updatedAt === undefined || nowMs - out.updatedAt > LIVE_MAX_AGE_MS) return { ...out, ok: false, reason: 'stale' };
  return out;
}

/** Trains to ask for: only those of the plan that he still needs, at most 4. */
export function liveTargets(session: Session | null, option: Option | null, evaluation: Evaluation | null, now: number): { tripId: string; line: string }[] {
  if (!option || session?.done) return [];
  const t = wrapNow(now, option.legs[0]?.dep ?? now);
  return option.legs.filter((l, i) => {
    const e = evaluation?.legs[i] ?? l;
    return t <= e.arr && e.dep - t <= ASK_BEFORE;
  }).slice(0, MAX_PER_ROUND).map((l) => ({ tripId: l.tripId, line: l.line }));
}

/** a train that is later than this is on the list by other ways, or the whole line stands */
const LATE_WINDOW = 25;
/**
 * While he picks: trains that were due at his station before he can be there. When one is late he can still catch it, but
 * only a live report says so, and it is on no list yet. The ones due last come first.
 */
export function lateCandidates(a: { session: Session; tt: Timetable; date: string; now: number; settings: Settings; live?: LiveMap }): { tripId: string; line: string }[] {
  const s = a.session;
  if (s.done || s.option) return [];
  const from = s.from ?? (s.dir === 'office' ? 'KLMG' : 'DIGH');
  const walks = s.dir === 'home' && !s.here && !s.from ? s.startedAt + a.settings.digToOfficeMin : a.now + (s.walk ?? 0), at = Math.max(a.now, walks);
  return runsOf(a.tt, a.date).flatMap((r) => {
    const i = r.stops.findIndex((x) => x.code === from), dep = r.stops[i]?.dep ?? 0;
    const ok = i >= 0 && i < r.stops.length - 1 && dep < at + 3 && dep >= at - LATE_WINDOW && !r.hidden && !s.missed.includes(r.trip.id) && !hasLeft(a.live?.[r.trip.id], r, from, a.date, a.now);
    return ok ? [{ dep, t: { tripId: r.trip.id, line: r.trip.line } }] : [];
  }).sort((x, y) => y.dep - x.dep).slice(0, 6).map((x) => x.t);
}

/** ms until the next round, null = the site refused, do not ask again in this session */
export function nextPollMs(last: readonly (LiveTrain | undefined | null)[]): number | null {
  const r = last.filter((x): x is LiveTrain => !!x);
  if (r.some((x) => x.reason === 'blocked')) return null;
  if (r.some((x) => x.http === 429)) return 120000;
  if (r.some((x) => x.reason === 'error' || x.reason === 'offline')) return 30000;
  return 60000;
}
