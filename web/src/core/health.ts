/** Is the live status itself broken? (feature 6) */
import type { Health, LiveTrain } from './types.ts';
import { daysBetween, weekday } from './time.ts';

const MIN_ROUNDS = 3;
const MIN_DAYS = 2;
/** two bad days further apart than this are not "in a row" (a weekend with a holiday still is) */
const MAX_GAP = 7;
const KEEP = 14;

const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const isDate = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(x);
const count = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);

/** Saved data can be old or broken. Days after `date` come from a wrong clock and are dropped. */
function clean(h: Health | null | undefined, date: string): Health {
  const ok = isDate(h?.lastOkDay) && h.lastOkDay <= date ? h.lastOkDay : null;
  const bad = Array.isArray(h?.badDays) ? h.badDays.filter((d) => isDate(d) && d <= date && (!ok || d > ok)) : [];
  const out: Health = { lastOkDay: ok, badDays: [...new Set(bad)].sort().slice(-KEEP) };
  if (h?.day === date) { out.day = date; out.tried = count(h.tried); out.ok = count(h.ok); }
  return out;
}

/** Call once after every live round with all its answers. A good report clears the bad days before it. */
export function healthAfter(health: Health | null | undefined, date: string, results: readonly (LiveTrain | null | undefined)[] | null | undefined): Health {
  if (!isDate(date)) return health ?? { lastOkDay: null, badDays: [] };
  const h = clean(health, date);
  // no internet on the phone says nothing about the site
  const answers = (Array.isArray(results) ? results : []).filter((r): r is LiveTrain => !!r && r.reason !== 'offline');
  if (!answers.length) return h;
  const tried = (h.tried ?? 0) + 1, good = (h.ok ?? 0) + (answers.some((r) => r.ok) ? 1 : 0);
  if (good) return { lastOkDay: date, badDays: [], day: date, tried, ok: good };
  const badDays = tried >= MIN_ROUNDS && !h.badDays.includes(date) ? [...h.badDays, date].slice(-KEEP) : h.badDays;
  return { lastOkDay: h.lastOkDay, badDays, day: date, tried, ok: 0 };
}

/** "Live status has not worked since Monday. Times are from the timetable." or null when it works or we do not know. */
export function healthText(health: Health | null | undefined, date: string): string | null {
  if (!isDate(date)) return null;
  const bad = clean(health, date).badDays, last = bad[bad.length - 1];
  if (!last || daysBetween(last, date) > MAX_GAP) return null;
  let i = bad.length - 1;
  while (i > 0 && daysBetween(bad[i - 1]!, bad[i]!) <= MAX_GAP) i--;
  if (bad.length - i < MIN_DAYS) return null;
  const since = bad[i]!;
  const name = daysBetween(since, date) < 7 ? NAMES[weekday(since)] : `${Number(since.slice(8))} ${MONTHS[Number(since.slice(5, 7)) - 1]}`;
  return `Live status has not worked since ${name}. Times are from the timetable.`;
}
