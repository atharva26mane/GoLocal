import type { Timetable } from './types.ts';
import seed from './seed.json' with { type: 'json' };

/** The timetable inside the app, so it works before the first download. */
export const seedTimetable: Timetable = seed as unknown as Timetable;
