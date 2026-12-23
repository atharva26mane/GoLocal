#!/usr/bin/env node
/**
 * Asks the live address about N random trains that are running right now (India time) and prints what came back.
 * Run: node --experimental-strip-types tools/live-check.mjs [N]
 * Exit code 1 only when not a single request got an answer.
 */
import { fileURLToPath } from 'node:url';
import { trainsRunningNow } from '../web/src/core/timetable.ts';
import { parseLive } from '../web/src/core/live.ts';
import { sameStation, stationName } from '../web/src/core/stations.ts';
import { fmt } from '../web/src/core/time.ts';
import { seedTimetable } from '../web/src/core/seed.ts';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** India is always 5:30 ahead of UTC, wherever this runs */
export function indiaTime(ms) { const d = new Date(ms + 330 * 60000); return { date: d.toISOString().slice(0, 10), now: d.getUTCHours() * 60 + d.getUTCMinutes() }; }

function placeOnRun(tt, train, live) {
  if (!live.lastStop) return '-';
  const stops = tt.trips.find((t) => t.id === train.tripId)?.stops ?? [];
  const i = stops.findIndex((s) => sameStation(s[0], live.lastStop));
  return i < 0 ? `${stationName(live.lastStop)}, not in our list` : `${stationName(live.lastStop)}, stop ${i + 1} of ${stops.length}`;
}

export async function liveCheck({ n = 8, tt = seedTimetable, nowMs = Date.now(), fetchImpl = fetch, random = Math.random, log = console.log, gapMs = 1000, timeoutMs = 15000 } = {}) {
  const { date, now } = indiaTime(nowMs), running = trainsRunningNow(tt, date, now);
  log(`India time ${date} ${fmt(now)}${now < 720 ? ' am' : ' pm'}, ${running.length} trains of our list are running.`);
  if (!running.length) { log('Nothing to check now.'); return { code: 0, rows: [] }; }
  const chosen = running.map((t) => [random(), t]).sort((a, b) => a[0] - b[0]).slice(0, n).map((x) => x[1]);
  const rows = [];
  for (const [i, t] of chosen.entries()) {
    if (i) await wait(gapMs);
    let status = 0, body = '';
    try {
      const url = `https://m-indicator.online/api/live?train=${encodeURIComponent(t.tripId)}&line=${encodeURIComponent(t.line)}`;
      const res = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
      body = await res.text(); status = res.status;
    } catch { status = 0; }
    const live = parseLive(t.tripId, status, body, nowMs + i * gapMs);
    rows.push({
      train: `${t.tripId} ${t.line}`, from: `${stationName(t.from)} ${fmt(t.dep)}`, to: stationName(t.to), http: status,
      status: live.ok ? live.status ?? 'report' : live.reason, late: live.delayMin == null ? '-' : live.delayMin ? `${live.delayMin} min` : 'on time',
      position: placeOnRun(tt, t, live), ok: live.ok,
    });
    if (live.reason === 'blocked' || status === 429) { log(`The site refused (${status}), stopping here.`); break; }
  }
  const cols = ['train', 'from', 'to', 'http', 'status', 'late', 'position'];
  const width = cols.map((c) => Math.max(c.length, ...rows.map((r) => String(r[c]).length)));
  const line = (get) => cols.map((c, k) => String(get(c)).padEnd(width[k])).join('  ').trimEnd();
  log([line((c) => c), width.map((w) => '-'.repeat(w)).join('  '), ...rows.map((r) => line((c) => r[c]))].join('\n'));
  const offline = rows.every((r) => r.http === 0);
  log(offline ? 'No request got an answer.' : `${rows.filter((r) => r.ok).length} of ${rows.length} trains have a fresh live report.`);
  return { code: offline ? 1 : 0, rows };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const n = Number(process.argv[2]);
  process.exitCode = (await liveCheck(Number.isInteger(n) && n > 0 ? { n } : {})).code;
}
