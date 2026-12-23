#!/usr/bin/env node
/**
 * Downloads the timetable, keeps the trains GoLocal needs and saves them as the offline timetable of the app.
 * Run: node --experimental-strip-types tools/fetch-timetable.mjs
 * When anything goes wrong the old file stays and the exit code is 0, so a build never fails because of the site.
 */
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { filterTimetable } from '../web/src/core/timetable.ts';
import { usualPlan } from '../web/src/core/options.ts';
import { defaultSettings } from '../web/src/core/settings.ts';
import { fmt } from '../web/src/core/time.ts';

export const URL_TRAINS = 'https://m-indicator.online/data/trains.json';
export const SEED = fileURLToPath(new URL('../web/src/core/seed.json', import.meta.url));
/** any working day: the check below is only about times */
const SOME_THURSDAY = '2026-12-24';

export async function fetchTimetable({ fetchImpl = fetch, file = SEED, nowMs = Date.now(), log = console.log, timeoutMs = 90000 } = {}) {
  try {
    const res = await fetchImpl(URL_TRAINS, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new Error(`the site answered ${res.status}`);
    const tt = filterTimetable(await res.json(), new Date(nowMs).toISOString(), res.headers.get('etag') ?? undefined);
    writeFileSync(file + '.new', JSON.stringify(tt));
    renameSync(file + '.new', file);
    const plan = usualPlan({ tt, date: SOME_THURSDAY, settings: defaultSettings });
    log(`Timetable updated: ${tt.trips.length} trains.`);
    log(plan ? `Usual plan: ${plan.legs.map((l) => `${fmt(l.dep)} ${l.from} (${l.tripId})`).join(', ')}, office ${fmt(plan.reachPlace)}.` : 'Warning: no way to office found in it.');
    return true;
  } catch (e) {
    let old = 'no old timetable';
    try { const t = JSON.parse(readFileSync(file, 'utf8')); old = `${t.trips.length} trains from ${t.fetchedAt}`; } catch { /* first run */ }
    log(`Timetable NOT updated: ${e instanceof Error ? e.message : e}. The old one stays (${old}).`);
    return false;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await fetchTimetable();
