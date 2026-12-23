/** Is he really on the train? One look at the place, 4 min after each departure (feature 5). Coordinates are never kept. */
import type { PlaceCheck, Session, StationCode } from './types.ts';
import type { Evaluation } from './params.ts';
import { wrapNow } from './time.ts';

export interface Pos { lat: number; lng: number }
/** Answer of the bridge. at = epoch ms */
export interface Fix { ok?: boolean; lat?: number; lng?: number; acc?: number | null; at?: number; why?: string }

/** OpenStreetMap */
export const STATION_POS: Record<StationCode, Pos | undefined> = {
  KLMG: { lat: 19.00735, lng: 73.09528 },
  PNVL: { lat: 18.98917, lng: 73.12122 },
  NEU: { lat: 19.03414, lng: 73.01968 },
  DIGH: { lat: 19.18031, lng: 72.99427 },
  TNA: { lat: 19.18461, lng: 72.97103 },
};

const NEAR_M = 900, FAR_M = 1500, MAX_ACC_M = 800;
const CHECK_AFTER = 4;

/** metres */
export function distance(a: Pos, b: Pos): number {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

const isNum = (x: unknown, max: number): x is number => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= max;

/** Compared with the station the train should have left. When in doubt 'unknown', so he is not asked for nothing. */
export function judgePlace(fix: Fix | null | undefined, station: StationCode): 'left' | 'still' | 'unknown' {
  const pos = Object.hasOwn(STATION_POS, station) ? STATION_POS[station] : undefined;
  if (!pos || !fix || typeof fix !== 'object' || fix.ok === false) return 'unknown';
  const { lat, lng, acc } = fix;
  if (!isNum(lat, 90) || !isNum(lng, 180) || (lat === 0 && lng === 0)) return 'unknown';
  if (acc != null && !(isNum(acc, MAX_ACC_M) && acc >= 0)) return 'unknown';
  const d = distance({ lat, lng }, pos);
  return d <= NEAR_M ? 'still' : d > FAR_M ? 'left' : 'unknown';
}

/** All looks at this leg of this day, as one: his answer counts most, then the newest look. */
function checkOf(places: readonly PlaceCheck[] | null | undefined, date: string, tripId: string, station: StationCode): PlaceCheck | undefined {
  const all = (Array.isArray(places) ? places : []).filter((p: PlaceCheck) => p && p.date === date && p.tripId === tripId && p.station === station);
  return all.reduce<PlaceCheck | undefined>((best, p) => (!best || (!!p.answer && !best.answer) || (!!p.answer === !!best.answer && p.at > best.at) ? p : best), undefined);
}

/**
 * The look that is due now: 4 min after the (delayed) departure, while that train is under way, once per leg. at = the minute it was due.
 * Not when he has told us already that he is on the way: by the seat question, the same-train question or "I'm on it".
 */
export function placeCheckDue(session: Session | null | undefined, evaluation: Evaluation | null | undefined, places: readonly PlaceCheck[] | null | undefined, now: number): { tripId: string; station: StationCode; at: number } | null {
  const o = session?.option;
  if (!session || !o?.legs.length || !evaluation || session.done || session.seat || !Number.isFinite(now)) return null;
  if (session.needChoice && session.needChoice !== 'late') return null;
  const t = wrapNow(now, o.legs[0]!.dep);
  for (const [i, leg] of o.legs.entries()) {
    const e = evaluation.legs[i];
    if (!e || t < e.dep + CHECK_AFTER || t > e.arr) continue;
    if (i > 0 && session.needChoice) return null; // the change did not hold: he is not on this one
    if (i < o.legs.length - 1 && session.sameTrain) return null; // asked at the change, so the first ride is behind him
    return checkOf(places, session.date, leg.tripId, leg.from) ? null : { tripId: leg.tripId, station: leg.from, at: e.dep + CHECK_AFTER };
  }
  return null;
}

/**
 * Did he travel at all? Without any look (location off) yes. The last ride decides, but "left Panvel" proves nothing
 * when he never left Khandeshwar: at home he is far from Panvel too.
 */
export function travelled(session: Session | null | undefined, places: readonly PlaceCheck[] | null | undefined): boolean {
  if (!session?.option) return false;
  if (session.seat || session.sameTrain) return true;
  const checks = session.option.legs.map((l) => checkOf(places, session.date, l.tripId, l.from));
  const last = checks[checks.length - 1];
  if (last?.answer) return last.answer === 'on';
  return !checks.some((c) => c && (c.answer === 'missed' || (c.result === 'still' && c.answer !== 'on')));
}
