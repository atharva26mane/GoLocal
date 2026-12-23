/** Public holidays, and which days the schedule is on. */
import type { Days, Holiday, Settings, TodayOverride } from './types.ts';
import { addDays, isWorkday } from './time.ts';

const h = (date: string, name: string, approx?: true): Holiday => ({ date, name, ...(approx ? { approx } : {}) });
/** Central government list for Maharashtra and the days of the state. approx: depends on the moon, the date may change. */
export const HOLIDAYS: readonly Holiday[] = [
  h('2026-12-25', 'Christmas'),
  h('2027-01-26', 'Republic Day'), h('2027-02-19', 'Shivaji Jayanti'), h('2027-03-06', 'Mahashivratri'), h('2027-03-10', 'Ramzan Id', true),
  h('2027-03-23', 'Holi (Dhulivandan)'), h('2027-03-26', 'Good Friday'), h('2027-04-07', 'Gudi Padwa'), h('2027-04-14', 'Ambedkar Jayanti'),
  h('2027-04-15', 'Ram Navami'), h('2027-04-19', 'Mahavir Jayanti'), h('2027-05-01', 'Maharashtra Day'), h('2027-05-17', 'Bakri Id', true),
  h('2027-05-20', 'Buddha Purnima'), h('2027-06-16', 'Muharram', true), h('2027-08-15', 'Independence Day'), h('2027-09-04', 'Ganesh Chaturthi'),
  h('2027-10-02', 'Gandhi Jayanti'), h('2027-10-09', 'Dussehra'), h('2027-10-29', 'Diwali'), h('2027-10-30', 'Balipratipada'),
  h('2027-11-14', 'Guru Nanak Jayanti'), h('2027-12-25', 'Christmas'),
];
const byDate = new Map(HOLIDAYS.map((x) => [x.date, x]));

export const holidayOn = (date: string): Holiday | null => byDate.get(date) ?? null;

/** What he decided himself for this day: the switch of today first, then the calendar. Null = nothing. */
const decided = (date: string, override: TodayOverride | null | undefined, days: Days | undefined): boolean | null => {
  if (override && override.date === date) return override.mode === 'on';
  const kind = days?.[date]?.kind;
  return kind === 'work' ? true : kind === 'leave' || kind === 'holiday' ? false : null;
};

/** Is the schedule on? Today's switch > the calendar > Mon-Fri. A public holiday alone does not switch it off. */
export function isOnDay(date: string, override?: TodayOverride | null, days?: Days): boolean {
  return decided(date, override, days) ?? isWorkday(date);
}

/** The name of V1. */
export const isScheduleOn = isOnDay;

const kept = new WeakMap<Settings, Map<number, Settings>>();
/** His settings with the office time of that day. Calling it twice gives the same. */
export function daySettings(settings: Settings, days: Days | undefined, date: string): Settings {
  const m = days?.[date], by = m?.officeBy;
  if (by == null || !Number.isFinite(by) || by === settings.officeBy || m!.kind === 'leave' || m!.kind === 'holiday') return settings;
  // The same object every time, so nothing is worked out or drawn again without a reason.
  let mine = kept.get(settings);
  if (!mine) kept.set(settings, mine = new Map());
  let out = mine.get(by);
  if (!out) mine.set(by, out = { ...settings, officeBy: by });
  return out;
}

/** "Friday is Christmas. Is your office closed?" From 2 days before, until he has answered. Only for days he would work. */
export function holidayQuestion(date: string, days: Days | undefined, asked: Record<string, true> | undefined): Holiday | null {
  for (let i = 0; i <= 2; i++) {
    const day = addDays(date, i), hit = holidayOn(day);
    if (hit && isWorkday(day) && !days?.[day] && !asked?.[day]) return hit;
  }
  return null;
}
