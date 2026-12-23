/** Which trains run today, and which ones he can use. */
import type { Trip } from './types.ts';
import { holidayOn } from './holidays.ts';
import { weekday } from './time.ts';

/** "Not on Sunday and Holidays", "Except public holidays" */
const NOT_ON_HOLIDAY = /\b(?:not|except|no\s+service|excluding)\b[^.;,()]*\bholidays?\b/i;

/** The weekday counts, and on a public holiday also what the note says. */
export function runsOn(trip: Trip, date: string): boolean {
  return trip.days.includes(weekday(date)) && !(trip.note && NOT_ON_HOLIDAY.test(trip.note) && holidayOn(date));
}

const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** "General on Sunday", "Non-AC on Saturday & Sunday": is today such a day? */
function openToday(note: string, date: string): boolean {
  const m = /(?:general|non[\s-]*a\.?c\.?)\s+(?:on|for)\s+([^.;()]*)/i.exec(note);
  if (!m) return false;
  const w = weekday(date), text = m[1]!.toLowerCase();
  if (/\bholidays?\b/.test(text) && !/\b(?:not|except)\b/.test(text) && holidayOn(date)) return true;
  if (/weekend/.test(text) && (w === 0 || w === 6)) return true;
  return new RegExp(`\\b${DAY_NAMES[w]}`).test(text);
}

const isAC = (s: string) => /\bA\.?C\b/.test(s.replace(/non[\s-]*a\.?c\.?/gi, ''));
const isLadies = (s: string) => /ladies\s*(?:spl|special)/i.test(s);

/** AC trains and ladies specials: he has a second class pass. "3 coaches for ladies" is a normal train. */
export function isHidden(trip: Trip, date: string): boolean {
  const note = trip.note ?? '', text = `${trip.type} ; ${note}`;
  if (!isAC(text) && !isLadies(text) && !/non[\s-]*a\.?c\.?\s+(?:on|for)/i.test(note)) return false;
  return !openToday(note, date);
}

export const mayNotRun = (trip: Trip): boolean => /may\s*not\s*run/i.test(trip.note ?? '');

/** "3 Coaches for Ladies from CSMT end" -> "Avoid the 3 coaches at the Thane end. They are ladies coaches." */
export function ladiesTip(trip: Trip): string | undefined {
  const m = /(\d+)\s*(?:ladies\s*coach(?:es)?|coach(?:es)?\s*(?:reserved\s*)?(?:for\s*)?ladies)(?:.*?\b(?:from|at|on|towards)\s+(?:the\s+)?([a-z. ]+?)\s+(?:end|side))?/i.exec(trip.note ?? '');
  if (!m) return undefined;
  let end = m[2]?.trim();
  // On the Thane line the Mumbai end of the train is the Thane end.
  if (end && trip.line === 'trans' && /^(csmt|cstm|mumbai|cst)$/i.test(end)) end = 'Thane';
  return `Avoid the ${m[1]} coaches${end ? ` at the ${end} end` : ''}. They are ladies coaches.`;
}
