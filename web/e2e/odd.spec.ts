/** Odd things a real day brings: double taps, a full phone, broken files, a slow site, a new timetable on the way. */
import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { Session, Timetable, Trip, TripRecord, WatchWeek } from '../src/core/index.ts';
import { event, expect, hero, liveAsked, log, minute, nothingCut, open, own, screen, settings, stored, test, there, until } from './helpers.ts';

const btn = (p: Page, n: string | RegExp) => p.getByRole('button', { name: n }).first();
const big = (p: Page) => hero(p).locator('.hero-time');
const tab = (p: Page, n: string) => p.getByRole('navigation').getByRole('button', { name: n }).click();
const asked = liveAsked;
const exits = async (p: Page) => (await log(p)).filter((x) => x[0] === 'exit').length;
const phone = (p: Page) => p.evaluate(() => Object.fromEntries(['session', 'trips', 'watch', 'today', 'learn'].map((k) => [k, localStorage.getItem('gl:' + k)])));
const seed = () => JSON.parse(readFileSync(new URL('../src/core/seed.json', import.meta.url), 'utf8')) as Timetable;
/** Android has saved a new timetable. */
async function newTimetable(p: Page, id: string, edit: (t: Trip) => Trip | null) {
  const tt = seed();
  tt.trips = tt.trips.map((t) => (t.id === id ? edit(t) : t)).filter((t) => !!t);
  tt.fetchedAt = '2026-12-23T01:59:00.000Z';
  await p.evaluate((t) => { localStorage.setItem('gl:timetable', t); window.__golocal!.event('timetable', '{"ok":true,"updated":true}'); }, JSON.stringify(tt));
}
const trouble = (p: Page) => { const out: string[] = []; p.on('pageerror', (e) => out.push(e.message)); return out; };
const TRIP = (i: number): TripRecord => {
  const date = new Date(Date.UTC(2026, 11, 22 - Math.floor(i / 2))).toISOString().slice(0, 10), home = i % 2 === 0;
  return { id: `${date}-${home ? 'home' : 'office'}`, date, dir: home ? 'home' : 'office', kind: 'seat', trains: [{ tripId: 'a' + i, dep: 443, from: 'KLMG' }, { tripId: 'b' + i, dep: 463, from: 'PNVL' }], mainDep: 463, mainFrom: 'PNVL', reachedAt: 521 + (i % 30), delayMin: i % 7, seat: i % 3 ? 'seat' : 'standing', sameTrain: 'same' };
};

test('a double tap presses only what he saw', async ({ page }) => {
  await open(page, '7:20', { fast: true });
  await there(page);
  await page.waitForTimeout(500);
  const twice = async (n: string | RegExp) => {
    const b = (await btn(page, n).boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.touchscreen.tap(x, y); await page.waitForTimeout(80); await page.touchscreen.tap(x + 2, y + 1);
    await page.waitForTimeout(500);
  };
  await twice('Missed it');
  await screen(page, 'plan');
  await expect(big(page)).toHaveText('7:32');
  expect((await stored<Session>(page, 'session')).missed).toHaveLength(1);
  await btn(page, 'Undo').click();
  await until(page, '7:30');
  await twice(/^Thane/);
  await screen(page, 'plan');
  await expect(hero(page).locator('h1')).toHaveText('Stay in your seat');
  await until(page, '11:30');
  await settings(page, /^My rules/);
  await page.waitForTimeout(500);
  await twice(/^Reach office by/); // the sheet stays open
  await expect(page.getByRole('dialog')).toHaveCount(1);
  for (let i = 0; i < 6; i++) await btn(page, '5 min later').click(); // the same button counts every time
  await expect(page.locator('.stepper output')).toHaveText('9:30');
  await btn(page, 'Done').click();
  await tab(page, 'Today');
  await until(page, '18:00');
  await page.waitForTimeout(500);
  await twice('I’m leaving');
  await screen(page, 'pickhome');
  await twice(/^Take the/);
  await screen(page, 'plan');
  expect((await stored<Session>(page, 'session')).missed).toEqual([]);
});

test('Undo after the minute has changed', async ({ page }) => {
  await open(page, '7:43');
  await page.clock.runFor(57000);
  await btn(page, 'Missed it').click();
  await screen(page, 'choose');
  await page.clock.runFor(4000);
  await btn(page, 'Undo').click();
  await screen(page, 'train'); // it left in the meantime and he sits in it
  await expect(hero(page).locator('h1')).toHaveText('Are you on the Thane train?');
});

test('schedule off and on in the middle of a trip', async ({ page }) => {
  await open(page, '7:30');
  await btn(page, /^Somewhere else/).click();
  await page.getByRole('switch').click();
  await screen(page, 'off');
  await until(page, '7:50');
  await page.getByRole('switch').click();
  await screen(page, 'train');
  // A question about a train he has left closes by itself, so the back button works at the first press.
  await btn(page, 'Not on this train?').click();
  await until(page, '8:32');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await screen(page, 'plan');
  await event(page, 'back');
  expect(await exits(page)).toBe(1);
});

test('a new timetable on the way: the 7:43 leaves at 7:40, then it is gone', async ({ page }) => {
  await open(page, '7:25');
  await newTimetable(page, '99018', (t) => ({ ...t, stops: t.stops.map(([s, m, ...rest]) => [s, m - 3, ...rest] as Trip['stops'][0]) }));
  await expect(page.locator('.step', { hasText: 'the Thane train' })).toContainText('7:40');
  await expect(page.locator('.step.end')).toContainText('8:38');
  await until(page, '7:30');
  await expect(own(page)).toHaveText('7:40');
  await expect.poll(async () => (await stored<WatchWeek>(page, 'watch')).days[0]!.legs.map((l) => l.dep)).toEqual([443, 460]);
  const tt = seed();
  await page.evaluate((t) => { localStorage.setItem('gl:timetable', t); window.__golocal!.event('timetable', '{"ok":true,"updated":true}'); }, JSON.stringify({ ...tt, trips: tt.trips.filter((t) => t.id !== '99018'), fetchedAt: '2026-12-23T02:00:00.000Z' }));
  await screen(page, 'choose');
  await expect(page.locator('.alertbox h1')).toHaveText('The 7:40 is not in the timetable now');
  await page.locator('.opt .btn').first().click();
  await screen(page, 'plan');
});

test('the 7:43 vanishes while he sits in it: nothing jumps', async ({ page }) => {
  await open(page, '7:55');
  await newTimetable(page, '99018', () => null);
  await screen(page, 'train');
  await btn(page, 'I got on').click();
  await expect(big(page)).toHaveText('8:31');
  await until(page, '8:42');
  await screen(page, 'reached');
  expect(await stored<TripRecord[]>(page, 'trips')).toHaveLength(1);
});

test('the phone is full: the app goes on and saves again when there is room', async ({ page }) => {
  const bad = trouble(page);
  await open(page, '7:20');
  await page.evaluate(() => { const w = window as unknown as { __put: Storage['setItem'] }; w.__put = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await btn(page, 'Missed it').click();
  await btn(page, 'Missed it').click();
  await btn(page, 'Take the 7:36').click();
  await until(page, '8:37');
  await screen(page, 'reached');
  await tab(page, 'Trips');
  await expect(page.locator('.trip')).toHaveCount(1);
  await tab(page, 'Settings');
  await btn(page, 'Dark').click();
  expect(await stored(page, 'trips')).toBeNull();
  await page.evaluate(() => { Storage.prototype.setItem = (window as unknown as { __put: Storage['setItem'] }).__put; });
  await minute(page);
  expect(await stored<TripRecord[]>(page, 'trips')).toHaveLength(1);
  expect(await stored(page, 'settings')).toMatchObject({ theme: 'dark' });
  expect((await stored<WatchWeek>(page, 'watch')).days[0]).toMatchObject({ date: '2026-12-23', legs: [] }); // Android stops the alerts of today
  expect(bad).toEqual([]);
});

test('only Trips can not be saved: after a restart the finished trip is still there', async ({ page }) => {
  await open(page, '8:35');
  await page.evaluate(() => { const put = Storage.prototype.setItem; Storage.prototype.setItem = function (k: string, v: string) { if (k === 'gl:trips') throw new DOMException('full', 'QuotaExceededError'); put.call(this, k, v); }; });
  await until(page, '8:43');
  await screen(page, 'reached');
  await page.reload();
  await screen(page, 'reached');
  expect(await stored<TripRecord[]>(page, 'trips')).toHaveLength(1);
});

const BROKEN: Record<string, string[]> = {
  settings: ['{"officeBy":54', '5', '{"theme":"blue","officeBy":99999,"changeMin":-3,"lateAlertMin":7,"officePlace":4}'],
  today: ['{"date', '7', '{"date":"2026-12-23","mode":"maybe"}'],
  session: ['{', '[]', '{"date":"2026-12-23","dir":"office","startedAt":430,"missed":[],"missedLegs":"x","option":null}', '{"date":"2026-12-23","dir":"office","startedAt":430,"missed":[],"option":{"legs":[{"tripId":"1","dep":443,"arr":448}]}}'],
  trips: ['[{"id":"a"', '{"a":1}', '[{"id":"a","date":"soon","dir":"office","trains":[null]},{"id":"b","date":"2026-12-22","dir":"office","trains":[null],"mainDep":1}]'],
  learn: ['{"PNVL', '"text"', '{"PNVL":null,"TNA":5}'],
  timetable: ['{"trips":[', '{"trips":5}', JSON.stringify({ v: 1, fetchedAt: 'x', trips: Array(40).fill({ id: '1' }) }), JSON.stringify({ v: 1, fetchedAt: 'x', trips: Array(40).fill(null) })],
  sync: ['{"lastOkAt":', '3', '{"changes":"many","error":{}}', '{"changes":[null,{"from":5}]}'],
  watch: ['{', '9'],
};
for (const [key, values] of Object.entries(BROKEN)) test(`broken "${key}" on the phone`, async ({ page }) => {
  const bad = trouble(page);
  await open(page, '7:30');
  for (const v of values) {
    await page.evaluate(([k, x]) => { localStorage.clear(); localStorage.setItem('gl:' + k, x!); }, [key, v]);
    await page.reload();
    await screen(page, 'plan');
    await expect(own(page)).toHaveText('7:43');
    await expect(hero(page)).not.toContainText(/NaN|undefined/);
    await btn(page, /^Thane/).click();
    await tab(page, 'Trips');
    await screen(page, 'trips');
    await settings(page, /^My rules/);
    await expect(btn(page, /^Reach office by/)).toContainText('9:00');
    await settings(page, /^Timetable/);
    await btn(page, /^Changes to my trains/).click();
    await expect(page.locator('.offcard h1')).toHaveText('No changes');
    await expect(page.locator('.app')).not.toContainText(/NaN|undefined/);
  }
  expect(bad).toEqual([]);
});
test('broken timetable on a day off: the evening list still opens', async ({ page }) => {
  await open(page, '13:00', { storage: { timetable: { v: 1, fetchedAt: 'x', trips: Array(40).fill({ id: '1' }) } } }, '2026-12-26');
  await btn(page, 'Start today’s schedule').click();
  await screen(page, 'leave');
  await expect(page.locator('.card .line').first()).toContainText('Home');
});

test('the site refuses, is busy, breaks, or sends a web page', async ({ page }) => {
  await open(page, '6:55', { http: 403 });
  await expect(hero(page)).toContainText('Timetable only');
  const n = (await asked(page)).length;
  await minute(page, 5);
  await btn(page, 'Missed it').click();
  await minute(page, 3);
  expect(await asked(page)).toHaveLength(n); // refused: quiet for this trip
  const as = async (status: number, body = '<html><body>Too many</body></html>') => {
    await page.evaluate(([s, b]) => { localStorage.clear(); sessionStorage.setItem('answer', JSON.stringify({ status: s, body: b })); }, [status, body] as const);
    await page.addInitScript(() => { const a = sessionStorage.getItem('answer'); if (a) window.__mock!.http = () => JSON.parse(a); });
    await page.reload();
    await expect(hero(page)).toContainText('Timetable only');
    return (await asked(page)).length;
  };
  const busy = await as(429);
  await page.clock.runFor(20000);
  await btn(page, 'Missed it').click(); // another train is no reason to ask a busy site again
  await event(page, 'resume');
  await page.clock.runFor(85000);
  expect(await asked(page)).toHaveLength(busy);
  await page.clock.runFor(30000);
  expect((await asked(page)).length).toBeGreaterThan(busy);
  for (const [status, body] of [[500, 'oops'], [200, '<!doctype html><title>Login</title>'], [200, 'null'], [200, '{"trains":[null,5]}'], [0, '']] as const) {
    const first = await as(status, body);
    expect(first).toBeGreaterThan(0);
    await page.clock.runFor(31000);
    expect((await asked(page)).length).toBeGreaterThan(0);
    await screen(page, 'plan');
  }
});

test('a slow answer after he picked another train', async ({ page }) => {
  await open(page, '7:21', { live: { 98029: { delay: 0, at: 'CBD BELAPUR' } } });
  await page.evaluate(() => { const m = window.__mock!, now = m.http!; m.http = async (u) => { await new Promise((r) => setTimeout(r, 8000)); return now(u); }; });
  await minute(page); // the next round is on its way
  const before = (await asked(page)).length;
  await btn(page, 'Missed it').click();
  await page.clock.runFor(9000);
  await expect(big(page)).toHaveText('7:32'); // the old answer changes nothing
  const next = (await stored<Session>(page, 'session')).option!.legs[0]!.tripId;
  expect((await asked(page)).slice(before)).toContain(next); // and the new train is asked for at once
});

test('test mode: every row, a second late test, and the live reports go on after it', async ({ page }) => {
  await open(page, '7:17', { live: { 98029: { delay: 2, at: 'CBD BELAPUR' } }, storage: { trips: [TRIP(0), TRIP(1)], learn: { PNVL: { same: 3, changed: 1 } } } });
  await expect(hero(page)).toContainText('2 min late');
  const before = await phone(page);
  const start = async (row: string | RegExp) => { await page.clock.runFor(6100); await settings(page, /^Check the app/); await btn(page, /^Try another time/).click(); await btn(page, row).click(); };
  const rows: [RegExp, string][] = [
    [/^Before leaving home/, 'plan'], [/^At Khandeshwar/, 'plan'], [/^First train is late/, 'choose'], [/^Changing at Panvel/, 'plan'],
    [/^On the train to office/, 'train'], [/^Still at home, late/, 'choose'], [/^Leaving office/, 'leave'], [/^Weekend/, 'off'],
  ];
  for (const [row, view] of rows) {
    await start(row);
    await screen(page, view);
    // Everything he can tap there
    for (const n of ['Missed it', 'Same train', 'I’m leaving', /^Take the/, 'Standing', 'Start today’s schedule', 'Undo']) if (await btn(page, n).count()) await btn(page, n).click();
    if (await page.getByRole('switch').count()) await page.getByRole('switch').click();
    await tab(page, 'Trips');
    await page.locator('.trip').first().click();
    await btn(page, 'Delete trip').click();
    await btn(page, 'Yes, delete').click();
    await event(page, 'today');
    await event(page, 'resume');
    expect(await phone(page)).toEqual(before);
  }
  // A pretended trip that is over does not stop the next test of the same day.
  await start(/^On the train to office/);
  for (let i = 0; i < 9; i++) await btn(page, 'Go 5 minutes ahead').click();
  await screen(page, 'reached');
  await start(/^Before leaving home/);
  await screen(page, 'plan');
  // The late train of one test is not the late train of the next one.
  await start(/^First train is late/);
  await screen(page, 'choose');
  await settings(page, /^Check the app/);
  await btn(page, /^Try another time/).click();
  await page.getByLabel('Time').fill('18:00');
  await btn(page, '8 min late').click();
  await btn(page, 'Start').click();
  await btn(page, 'I’m leaving').click();
  await btn(page, 'Take the 6:15').click();
  await expect(hero(page)).toContainText('8 min late');
  const n = (await asked(page)).length;
  await btn(page, 'Stop').click();
  await screen(page, 'plan');
  await expect(hero(page)).toContainText('2 min late');
  expect((await asked(page)).length).toBeGreaterThan(n);
  expect(await phone(page)).toEqual(before);
});

test('test mode in the morning works after the real trip of today is saved', async ({ page }) => {
  await open(page, '8:35');
  await until(page, '8:45');
  expect(await stored<TripRecord[]>(page, 'trips')).toHaveLength(1);
  await settings(page, /^Check the app/);
  await btn(page, /^Try another time/).click();
  await btn(page, /^Changing at Panvel/).click();
  await screen(page, 'plan');
  await expect(own(page)).toHaveText('7:43');
  await btn(page, 'Stop').click();
  await screen(page, 'reached');
  expect(await stored<TripRecord[]>(page, 'trips')).toHaveLength(1);
});

test('back button on every page and sheet', async ({ page }) => {
  await open(page, '7:50', { storage: { trips: [TRIP(0)] } });
  await btn(page, 'Not on this train?').click();
  await event(page, 'back');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await tab(page, 'Trips');
  await page.locator('.trip').click();
  await event(page, 'back');
  await screen(page, 'trips');
  await tab(page, 'Settings');
  const PAGES: [RegExp, string, RegExp[]][] = [
    [/^Days/, 'days', [/^Thursday, 24 Dec/]], [/^When GoLocal works/, 'works', [/^Starts at/, /^Stops at/, /^Home screen widget/, /^Days/]], [/^Alerts/, 'alerts', [/^Leave home/]],
    [/^My rules/, 'rules', [/^Reach office by/, /^Digha Gaon to office/, /^Khandeshwar to home/, /^Time needed to change/, /^Office place/]], [/^Location/, 'location', []],
    [/^Messages/, 'messages', [/^Office/, /^Home/, /^Friend/]], [/^Timetable/, 'timetable', [/^Changes to my trains/]], [/^Backup/, 'backup', []], [/^App update/, 'update', []],
    [/^Battery/, 'battery', [/^When GoLocal works/]], [/^Check the app/, 'check', [/^Check live trains/, /^Try another time/]],
  ];
  for (const [group, view, rows] of PAGES) {
    await btn(page, group).click();
    await screen(page, view);
    for (const row of rows) {
      await btn(page, row).click();
      await event(page, 'back');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await screen(page, view);
    }
    await event(page, 'back');
    await screen(page, 'settings');
  }
  await btn(page, /^Train pass/).click();
  await event(page, 'back');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await screen(page, 'settings');
  await event(page, 'back');
  await screen(page, 'train');
  expect(await exits(page)).toBe(0);
  await event(page, 'back');
  expect(await exits(page)).toBe(1);
});

test('odd hours: 11:30, 1 PM, 4:15, 8:40, over midnight', async ({ page }) => {
  const bad = trouble(page);
  await open(page, '11:30');
  await screen(page, 'leave');
  await until(page, '13:00');
  await btn(page, 'I’m leaving').click();
  // The seat would cost 40 minutes at this hour, so the direct train comes first.
  await expect(page.locator('.opt h2')).toHaveText([/Faster by 4\d min|Faster by 39 min/, 'Seat chance']);
  await event(page, 'back');
  await until(page, '16:15');
  await btn(page, 'I’m leaving').click();
  await expect(page.locator('.opt h2')).toHaveText(['Seat chance', /Faster by 2\d min/]);
  await event(page, 'back');
  await until(page, '20:40');
  await btn(page, 'I’m leaving').click();
  await btn(page, 'Take the 8:55').click();
  await until(page, '20:56');
  await btn(page, 'Not on this train?').click();
  await btn(page, 'At Digha Gaon station').click();
  for (let i = 0; i < 40; i++) { // he misses them all
    await page.clock.runFor(6100); // the message with Undo is gone
    if (await btn(page, 'Missed it').count()) await btn(page, 'Missed it').click();
    else if (await page.locator('.opt .btn').count()) await page.locator('.opt .btn').first().click();
    else break;
  }
  await screen(page, 'choose');
  await expect(page.locator('.note')).toHaveText('No more trains in the timetable for today.');
  await btn(page, 'Stop this trip').click();
  await screen(page, 'leave');
  await until(page, '23:59');
  await screen(page, 'leave');
  await until(page, '0:01', '2026-12-24');
  await screen(page, 'early');
  await expect(page.locator('.brand-sub')).toHaveText('Thursday, 24 Dec');
  await until(page, '5:01', '2026-12-24');
  await screen(page, 'plan');
  expect(bad).toEqual([]);
});

for (const [day, date] of [['Saturday', '2026-12-26'], ['Sunday', '2026-12-27']] as const) test(`${day} started by hand`, async ({ page }) => {
  await open(page, '6:30', {}, date);
  await expect(page.locator('.offcard h1')).toHaveText(`${day}, off by itself`);
  await btn(page, 'Start today’s schedule').click();
  await screen(page, 'plan');
  expect(await stored(page, 'today')).toEqual({ date, mode: 'on' });
  await page.reload();
  await screen(page, 'plan');
  await page.getByRole('switch').click();
  await screen(page, 'off');
  expect(await stored(page, 'today')).toBeNull();
});

test('400 trips: opens at once, the oldest makes room, deleting can be undone', async ({ page }) => {
  await open(page, '8:35', { storage: { trips: Array.from({ length: 400 }, (_, i) => TRIP(i)) } });
  await until(page, '8:42');
  const t0 = await page.evaluate(() => performance.timeOrigin + performance.now());
  await tab(page, 'Trips');
  await expect(page.locator('.trip')).toHaveCount(400);
  expect(await page.evaluate(() => performance.timeOrigin + performance.now()) - t0).toBeLessThan(3000);
  await expect(page.locator('.title .sub')).toHaveText('400 trips saved in this phone');
  const all = await stored<TripRecord[]>(page, 'trips');
  expect([all[0]!.date, all.at(-1)!.id]).toEqual(['2026-12-23', TRIP(398).id]);
  await page.locator('.trip').last().click();
  await btn(page, 'Delete trip').click();
  await btn(page, 'Yes, delete').click();
  await expect(page.locator('.trip')).toHaveCount(399);
  await btn(page, 'Undo').click();
  await expect(page.locator('.trip')).toHaveCount(400);
});

test('very narrow, wide, low and with big text', async ({ page }) => {
  test.setTimeout(120000);
  const sizes = [[320, 640, 100], [430, 932, 100], [320, 640, 130], [320, 640, 200], [430, 932, 200], [780, 360, 100], [780, 360, 200]] as const;
  const check = async () => {
    for (const [width, height, text] of sizes) {
      await page.setViewportSize({ width, height });
      await page.evaluate((v) => { document.documentElement.style.fontSize = v === 100 ? '' : v + '%'; }, text);
      await nothingCut(page);
      expect(await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent))).toEqual([]);
      expect(await page.locator('.nav').evaluate((e) => Math.round(e.getBoundingClientRect().bottom))).toBe(height);
    }
  };
  await open(page, '7:17', { live: { 98029: { delay: 9, at: 'CBD BELAPUR' } }, perms: { notifications: false }, storage: { trips: [TRIP(0), TRIP(1)] } });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await check();
  for (const m of ['7:30', '7:50', '8:33', '8:43']) { await until(page, m); await check(); }
  for (const t of ['Trips', 'Settings']) { await tab(page, t); await check(); }
  for (const g of [/^Days/, /^When GoLocal works/, /^My rules/, /^Location/, /^Messages/, /^Timetable/, /^Backup/, /^App update/, /^Battery/, /^Check the app/]) { await settings(page, g); await check(); }
  await settings(page, /^Days/);
  await btn(page, /^Thursday, 24 Dec/).click();
  await check();
  await event(page, 'back');
  await settings(page);
  await btn(page, /^Train pass/).click();
  await check();
  await event(page, 'back');
  await settings(page, /^Alerts/);
  await check();
  await btn(page, /^Leave home/).click();
  await check();
  await event(page, 'back');
  await tab(page, 'Today');
  await until(page, '18:00');
  await btn(page, 'I’m leaving').click();
  await check();
});
