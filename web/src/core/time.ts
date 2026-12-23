import type { TodayOverride } from './types.ts';

export const DAY = 1440;

/** 443 -> "7:23", 1085 -> "6:05". Works past midnight too. */
export function fmt(min: number): string {
  if (!Number.isFinite(min)) return '';
  const m = ((Math.round(min) % DAY) + DAY) % DAY;
  return `${Math.floor(m / 60) % 12 || 12}:${String(m % 60).padStart(2, '0')}`;
}

/** "7:10" -> 430, "18:05" -> 1085, anything else -> null */
export function parseHM(s: string): number | null {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(s ?? ''));
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

const two = (n: number) => String(n).padStart(2, '0');

export function localDate(d: Date): string { return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; }
export function minutesOf(d: Date): number { return d.getHours() * 60 + d.getMinutes(); }

function utc(date: string): number { const [y, m, d] = date.split('-').map(Number); return Date.UTC(y!, m! - 1, d!); }

/** 0 = Sunday */
export function weekday(date: string): number { return new Date(utc(date)).getUTCDay(); }
export function addDays(date: string, n: number): string { return new Date(utc(date) + n * 86400000).toISOString().slice(0, 10); }
export function daysBetween(from: string, to: string): number { return Math.round((utc(to) - utc(from)) / 86400000); }

/** real time (epoch ms) of a minute of that day, on the clock of the phone */
export function epochOf(date: string, min: number): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y!, m! - 1, d!, 0, Math.floor(min)).getTime();
}

/** `now` restarts at 0 at midnight, but an evening plan does not: 0:05 becomes 1445 for a plan that began at 23:40. */
export function wrapNow(now: number, ref: number): number { return ref - now > 900 ? now + DAY : now; }

export const isWorkday = (date: string): boolean => { const w = weekday(date); return w >= 1 && w <= 5; };

export function isScheduleOn(date: string, override: TodayOverride | null | undefined): boolean {
  return override && override.date === date ? override.mode === 'on' : isWorkday(date);
}
