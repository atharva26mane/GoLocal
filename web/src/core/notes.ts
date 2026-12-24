/** What he told about a trip: reading it back from the phone or from a backup. A part that makes no sense is left out. */
import type { CrowdLevel, StationCode, TripNotes } from './types.ts';

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const code = (x: unknown): x is string => typeof x === 'string' && /^[A-Z]{1,8}$/.test(x);
const minute = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 3000;

export function notesOf(x: Record<string, unknown>): TripNotes {
  const out: TripNotes = {};
  if (Array.isArray(x.crowd)) {
    const list = x.crowd.filter((c) => isObj(c) && code(c.at) && minute(c.t) && [1, 2, 3, 4].includes(c.level as number)).slice(0, 40)
      .map((c) => ({ at: c.at as string, t: c.t as number, level: c.level as CrowdLevel }));
    if (list.length) out.crowd = list;
  }
  if (code(x.seatAt)) out.seatAt = x.seatAt;
  if (minute(x.stood)) out.stood = x.stood;
  if (x.out === 'easy' || x.out === 'push' || x.out === 'stuck') out.out = x.out;
  if (isObj(x.became) && code(x.became.to) && (x.became.dep === null || minute(x.became.dep))) out.became = { to: x.became.to, dep: x.became.dep as number | null };
  if (typeof x.pf === 'string' && /^\d{1,2}[A-Z]?$/.test(x.pf)) out.pf = x.pf;
  // A station is named once, so there are never more than on the line.
  if (Array.isArray(x.downs)) { const list = [...new Set(x.downs.filter(code))].slice(0, 30) as StationCode[]; if (list.length) out.downs = list; }
  if (code(x.overshot)) out.overshot = x.overshot;
  return out;
}
