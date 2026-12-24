import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import { big, btn, card, cards, event, expect, go, line, log, minute, more, open, screen, setLive, settings, sheet, stored, tab, test, there, until } from './helpers.ts';
import type { Settings, Timetable } from '../src/core/index.ts';

const theme = (p: Page) => p.evaluate(() => document.documentElement.dataset.theme);
const bg = (p: Page) => p.evaluate(() => getComputedStyle(document.body).backgroundColor);
const everything = (p: Page) => p.evaluate(() => Object.fromEntries(['session', 'trips', 'watch', 'today', 'learn'].map((k) => [k, localStorage.getItem('gl:' + k)])));

test('every setting is saved and used', async ({ page }) => {
  await open(page, '11:30');
  await settings(page, /^Alerts/);
  const set = async (row: RegExp, press: string, times: number) => { await btn(page, row).click(); for (let i = 0; i < times; i++) await btn(page, press).click(); await btn(page, 'Done').click(); };
  await set(/^Leave home \d/, '1 min earlier', 5);
  await settings(page, /^My rules/);
  await set(/^Reach office by/, '5 min later', 2);
  await set(/^Digha Gaon to office/, 'More', 2);
  await set(/^Khandeshwar to home/, 'Less', 1);
  await set(/^Time needed to change/, 'More', 1);
  await btn(page, /^Office place/).click();
  await page.getByRole('textbox').fill('Office Park, Airoli');
  await btn(page, 'Save').click();
  await settings(page, /^Alerts/);
  await page.getByRole('group', { name: 'My train is late by' }).getByRole('button', { name: '10 min' }).click();
  await page.getByRole('switch', { name: 'Vibration' }).click();
  const want: Partial<Settings> = { leaveLeadMin: 18, officeBy: 550, digToOfficeMin: 12, homeWalkMin: 4, changeMin: 6, lateAlertMin: 10, vibrate: false, officePlace: 'Office Park, Airoli' };
  expect(await stored(page, 'settings')).toMatchObject(want);
  expect(await stored(page, 'watch')).toMatchObject({ leaveLeadMin: 18, changeMin: 6, lateAlertMin: 10, vibrate: false, walkEndMin: { office: 12, home: 4 } });
  await page.reload();
  await settings(page, /^Alerts/);
  await expect(btn(page, /^Leave home \d/)).toContainText('7:25'); // 18 min before the 7:43, which is enough for 9:10
  await expect(page.getByRole('switch', { name: 'Vibration' })).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByRole('group', { name: 'My train is late by' }).getByRole('button', { name: '10 min' })).toHaveAttribute('aria-pressed', 'true');
  await settings(page, /^My rules/);
  await expect(btn(page, /^Reach office by/)).toContainText('9:10');
  await expect(btn(page, /^Office place/)).toContainText('Office Park, Airoli');
  // A change under 5 minutes can not be set.
  await btn(page, /^Time needed to change/).click();
  await btn(page, 'Less').click();
  await expect(btn(page, 'Less')).toBeDisabled();
});

test('themes switch at once and are remembered', async ({ page }) => {
  await open(page, '7:17');
  expect(await theme(page)).toBe('light');
  await page.emulateMedia({ colorScheme: 'dark' }); // same as phone
  await expect.poll(() => theme(page)).toBe('dark');
  await tab(page, 'Settings');
  const dark = await bg(page);
  await btn(page, 'Light').click();
  expect(await theme(page)).toBe('light');
  await expect.poll(() => bg(page)).not.toBe(dark);
  await btn(page, 'Dark').click();
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  expect(await theme(page)).toBe('dark');
  expect((await log(page)).filter((x) => x[0] === 'bars').at(-1)).toEqual(['bars', true]);
  // White trip screens follow the theme, coloured ones stay as they are. The signs of the phone stay readable on both.
  await btn(page, 'I left').click();
  await expect(page.locator('.pan')).toHaveCSS('background-color', 'rgb(10, 20, 66)');
  await tab(page, 'Settings');
  await btn(page, 'Light').click();
  await event(page, 'back');
  await expect(page.locator('.pan')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  expect((await log(page)).filter((x) => x[0] === 'bars').at(-1)).toEqual(['bars', false]);
  await go(page, 'Via Panvel');
  await expect(page.locator('.pan')).toHaveCSS('background-color', 'rgb(18, 56, 232)');
  expect((await log(page)).filter((x) => x[0] === 'bars').at(-1)).toEqual(['bars', true]);
});

test('test mode shows everything and touches nothing', async ({ page }) => {
  await open(page, '7:17', { storage: { learn: { PNVL: { same: 1, changed: 1 } } }, live: { 98029: { delay: 0, at: 'CBD BELAPUR' } } });
  await there(page);
  await btn(page, 'Missed it').click();
  await minute(page);
  const before = await everything(page), asked = (await log(page)).length;
  await settings(page, /^Check the app/);
  await btn(page, /^Try another time/).click();
  await btn(page, /^First train is late/).click();
  await expect(page.locator('.testbar')).toContainText('Test: Wed 23 Dec, 7:17');
  await expect(page.locator('.testbar')).toContainText('Nothing is saved');
  await screen(page, 'choose');
  await big(page, /^The 7:23 is 15.min late$/);
  await go(page, 'Direct');
  await screen(page, 'leave'); // he has not said that he left
  await more(page, 'Help');
  await expect(sheet(page)).toContainText('Test: Wed 23 Dec, 7:17'); // the way out of the test is there too
  await event(page, 'back');
  for (let i = 0; i < 14; i++) await btn(page, 'Go 5 minutes ahead').click();
  await screen(page, 'reached');
  await btn(page, 'Easy').click();
  await tab(page, 'Trips');
  await expect(page.locator('.trip')).toHaveCount(1); // only pretended
  await tab(page, 'Today');
  await btn(page, /^Close$/).click();
  await btn(page, 'Not today').click();
  await screen(page, 'off');
  expect(await everything(page)).toEqual(before);
  expect((await log(page)).slice(asked).filter((x) => ['http', 'watch', 'today'].includes(x[0] as string))).toEqual([]);
  await btn(page, 'End test').click();
  await expect(page.locator('.testbar')).toHaveCount(0);
  await screen(page, 'wait');
  await big(page, '7:32');
  await tab(page, 'Trips');
  await expect(page.locator('.offcard h1')).toHaveText('No trips yet');
  expect((await everything(page)).learn).toBe(before.learn);
});

test('test mode with any day and time, and after a restart it is over', async ({ page }) => {
  await open(page, '12:00');
  await settings(page, /^Check the app/);
  await btn(page, /^Try another time/).click();
  await page.getByLabel('Day').fill('2027-01-02');
  await page.getByLabel('Time').fill('18:00');
  await btn(page, 'Start').click();
  await expect(page.locator('.testbar')).toContainText('Sat 2 Jan, 6:00');
  await screen(page, 'off');
  await btn(page, 'Start today').click();
  await screen(page, 'leave');
  await btn(page, 'I’m leaving').click();
  await screen(page, 'pickhome');
  await page.reload();
  await expect(page.locator('.testbar')).toHaveCount(0);
  await expect(btn(page, /Open your days$/)).toContainText('Wed 23 Dec');
  expect(await stored(page, 'today')).toBeNull();
});

test('phone back button', async ({ page }) => {
  await open(page, '11:30', { storage: {} });
  const exits = async () => (await log(page)).filter((x) => x[0] === 'exit').length;
  await btn(page, 'Settings').click();
  await btn(page, /^Alerts/).click();
  await btn(page, /^Leave home \d/).click();
  await event(page, 'back');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await event(page, 'back');
  await btn(page, /^Check the app/).click();
  await btn(page, /^Check live trains/).click();
  await event(page, 'back');
  await screen(page, 'check');
  await event(page, 'back');
  await screen(page, 'settings');
  await event(page, 'back');
  await screen(page, 'leave');
  expect(await exits()).toBe(0);
  await event(page, 'back');
  expect(await exits()).toBe(1);
});
test('back closes the opened cards first', async ({ page }) => {
  await open(page, '7:12', { storage: { settings: { passUntil: '2026-12-25' } } });
  await cards(page);
  await event(page, 'back');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await log(page)).filter((x) => x[0] === 'exit')).toEqual([]);
  await cards(page);
  await btn(page, 'Renewed').click();
  await event(page, 'back');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect((await log(page)).filter((x) => x[0] === 'exit')).toEqual([]);
  await screen(page, 'leave');
});

test('alerts not allowed: card, fix rows and the test alert', async ({ page }) => {
  await open(page, '7:05', { perms: { notifications: false, battery: false } });
  await expect(line(page, 'perm')).toContainText('Alerts are not allowed');
  await cards(page);
  await expect(card(page, 'perm')).toContainText('or the 7:10 alert cannot ring');
  await btn(page, /^Allow$/).click();
  expect((await log(page)).at(-1)).toEqual(['request', 'notifications']);
  await btn(page, /^Close$/).click();
  await settings(page, /^Alerts/);
  await btn(page, /^Run in background: not allowed/).click();
  expect((await log(page)).at(-1)).toEqual(['request', 'battery']);
  await btn(page, /^Send a test alert/).click();
  await expect(page.locator('.snack')).toContainText('Alerts are not allowed yet');
  await page.evaluate(() => { window.__mock!.permissions = { notifications: true, exactAlarms: true, battery: true }; window.__golocal!.event('permissions', ''); });
  await btn(page, /^Send a test alert/).click();
  expect((await log(page)).at(-1)).toEqual(['testAlert', undefined]);
  await tab(page, 'Today');
  await expect(line(page, 'perm')).toHaveCount(0);
});

test('timetable: update now, no internet, and a new time from the phone', async ({ page }) => {
  await open(page, '7:12');
  await settings(page, /^Timetable/);
  await btn(page, /^Update now/).click();
  await page.clock.runFor(100);
  await expect(page.locator('.snack')).toHaveText('Could not update. The saved timetable still works.');
  // Android has saved a new timetable: the 7:43 now leaves at 7:41.
  const next = JSON.parse(readFileSync(new URL('../src/core/seed.json', import.meta.url), 'utf8')) as Timetable;
  next.trips = next.trips.map((t) => (t.id === '99018' ? { ...t, stops: t.stops.map((s) => (s[0] === 'PNVL' ? ['PNVL', s[1] - 2] : s)) } : t));
  next.fetchedAt = '2026-12-23T01:40:00.000Z';
  await page.evaluate((tt) => {
    const seed = '99018';
    localStorage.setItem('gl:timetable', tt);
    localStorage.setItem('gl:sync', JSON.stringify({ lastOkAt: Date.now(), lastTryAt: Date.now(), etag: null, error: null, changes: [{ tripId: seed, from: 'PNVL', oldDep: 463, newDep: 461, at: Date.now() }] }));
    window.__golocal!.event('timetable', '{"ok":true,"updated":true,"changes":[],"error":null}');
  }, JSON.stringify(next));
  await expect(btn(page, /^Changes to my trains/)).toContainText('1');
  await expect(btn(page, /^Update now/)).toContainText('Last update Wed 23 Dec, 7:12');
  await btn(page, /^Changes to my trains/).click();
  await expect(page.locator('.srow')).toContainText('Now 7:41');
  await tab(page, 'Today');
  await until(page, '7:30');
  await btn(page, 'No, something else').click();
  await big(page, '7:41');
});

test('platforms: his trains on the right platform', async ({ page }) => {
  await open(page, '7:17');
  await more(page, 'Help');
  await btn(page, 'Platforms').click();
  await expect(page.locator('.pf').first()).toContainText('Your 7:23');
  await expect(page.locator('.pf').nth(1)).toContainText('Direct train 7:23');
  for (const [name, n] of [['Panvel', 4], ['Nerul', 4], ['Digha Gaon', 2], ['Thane', 3]] as const) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect(page.locator('.h2')).toHaveText(name);
    await expect(page.locator('.pf')).toHaveCount(n);
  }
  await page.getByRole('button', { name: 'Back' }).click();
  await screen(page, 'leave');
  await until(page, '7:30');
  await btn(page, 'No, something else').click();
  await more(page, 'Help');
  await btn(page, 'Platforms').click();
  await expect(page.locator('.h2')).toHaveText('Panvel');
});

test('check live trains', async ({ page }) => {
  await open(page, '8:05', { live: { 99018: { delay: 6, at: 'KHARGHAR - BELPADA' }, 99020: 'old' } });
  await settings(page, /^Check the app/);
  await btn(page, /^Check live trains/).click();
  await btn(page, /^Check the 7:43 Panvel to Thane/).click();
  await expect(btn(page, /^Check the 7:43 Panvel to Thane/)).toContainText('At Kharghar, 6 min late. Updated 1 min ago');
  await btn(page, /^Check the 8:04 Panvel to Thane/).click();
  await expect(btn(page, /^Check the 8:04 Panvel to Thane/)).toContainText('The last report is too old');
  await btn(page, 'Check 5 random trains').click();
  await expect(page.locator('.card').first().locator('h2')).toHaveText(/\d of 5 have a live report/);
  await expect(page.locator('.card').first().locator('.line')).toHaveCount(5);
  await setLive(page, {});
});

test('keyboard: sheet keeps the focus, Escape closes it', async ({ page }) => {
  await open(page, '11:30');
  await settings(page, /^My rules/);
  const row = btn(page, /^Reach office by/);
  await row.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Reach office by' })).toBeFocused();
  for (let i = 0; i < 5; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('[role=dialog]'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(row).toBeFocused();
});

test('damaged saved data never stops the app', async ({ page }) => {
  await open(page, '7:17', { storage: { session: { date: '2026-12-23', dir: 'office', option: { legs: [null] } }, trips: [null, { date: 5 }], timetable: { trips: 'x' }, settings: null, learn: null, sync: null } });
  await screen(page, 'leave');
  await tab(page, 'Trips');
  await expect(page.locator('.offcard h1')).toHaveText('No trips yet');
  await tab(page, 'Settings');
  await screen(page, 'settings');
});
