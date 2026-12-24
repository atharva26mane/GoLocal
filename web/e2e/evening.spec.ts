import type { Page } from '@playwright/test';
import { event, expect, hero, log, nothingCut, open, screen, setLive, stored, test, until } from './helpers.ts';
import type { TripRecord, WatchWeek } from '../src/core/index.ts';

const btn = (p: Page, n: string | RegExp) => p.getByRole('button', { name: n }).first();
const leave = async (p: Page) => btn(p, 'I’m leaving').click();

test('evening with a seat, back to Thane', async ({ page }) => {
  await open(page, '18:00', { live: { 99250: { delay: 0 } } });
  await screen(page, 'leave');
  await expect(page.locator('.card .line').first()).toHaveText(/6:11Train 6:34Home 7:26/);
  await leave(page);
  await screen(page, 'pickhome');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Leaving at 6:00');
  await expect(page.locator('.title .sub')).toHaveText('You reach Digha Gaon at 6:10');
  await expect(page.locator('.opt h2')).toHaveText(['Seat chance', 'Faster by 25 min']);
  await expect(page.locator('.opt .big b')).toHaveText(['7:26', '7:01']);
  await expect(page.locator('.card .line')).toHaveText([
    /^6:22Nerul trainGet down at Nerul 6:47Then the 6:56 to PanvelNext ones 7:11, 7:21Home 7:18/, /^6:29Vashi trainGet down at Vashi 6:53Then the 7:01 to Panvel/, /^6:34Nerul train/, /^6:47Vashi trainGet down at Sanpada 7:07/]);
  await btn(page, 'Take the 6:19').click();
  await until(page, '18:11');
  await expect(hero(page).locator('h1')).toHaveText('Be there before 6:19');
  await btn(page, 'I reached the station').click();
  await expect(hero(page)).toContainText('8 min left. On time');
  await expect(page.locator('.step', { hasText: 'Reach Thane' })).toContainText('9 min to change, platform 9, 10 or 10A');
  await expect(page.locator('.tip').last()).toHaveText('On the 6:34, avoid the 3 coaches at the Thane end. They are ladies coaches.');
  expect((await stored<WatchWeek>(page, 'watch')).days[0]).toMatchObject({ dir: 'home', date: '2026-12-23', on: true });
  await until(page, '18:26');
  await expect(hero(page)).toContainText('Yours. Stay in your seat');
  await btn(page, /^Panvel/).click();
  expect(await stored(page, 'learn')).toEqual({ TNA: { same: 1, changed: 0 } });
  await setLive(page, { 99049: { delay: 6, at: 'AIROLI', next: 'RABALE' } });
  await until(page, '18:51');
  await screen(page, 'train');
  await expect(hero(page)).toContainText('You are on the Panvel train');
  await expect(hero(page)).toContainText('7:27');
  await expect(hero(page)).toContainText('6 min late');
  await btn(page, 'Seat').click();
  await until(page, '19:33');
  await screen(page, 'reached');
  await expect(hero(page)).toContainText('You are home');
  expect(await stored<TripRecord[]>(page, 'trips')).toMatchObject([{ dir: 'home', mainDep: 1114, mainFrom: 'TNA', reachedAt: 1172, delayMin: 6, seat: 'seat', sameTrain: 'same' }]);
  const w = await stored<WatchWeek>(page, 'watch'); // nothing more today, tomorrow the usual morning
  expect(w.days[0]!.legs).toEqual([]);
  expect(w.days[1]).toMatchObject({ date: '2026-12-24', on: true, dir: 'office', leaveAt: 430 });
  await until(page, '23:59');
  await screen(page, 'reached');
});

test('evening direct train', async ({ page }) => {
  await open(page, '18:00');
  await leave(page);
  await btn(page, 'Take the 6:15').click();
  await btn(page, 'I reached the station').click();
  await expect(hero(page).locator('h1')).toHaveText('Go to platform\u00a02 and wait');
  await expect(hero(page).locator('.badge')).toContainText('2');
  await until(page, '18:30');
  await screen(page, 'train');
  await until(page, '19:02');
  await btn(page, 'Done').click();
  await screen(page, 'leave');
  expect(await stored<TripRecord[]>(page, 'trips')).toMatchObject([{ kind: 'direct', mainDep: 1095, mainFrom: 'DIGH', reachedAt: 1021 + 120 - 0 }].map((t) => ({ ...t, reachedAt: 19 * 60 + 1 })));
});

test('a slip of the finger: back, undo and not leaving now', async ({ page }) => {
  await open(page, '16:00');
  await leave(page);
  await page.getByRole('button', { name: 'Back' }).click();
  await screen(page, 'leave');
  await leave(page);
  await event(page, 'back');
  await screen(page, 'leave');
  await leave(page);
  await page.locator('.opt .btn').first().click();
  await screen(page, 'plan');
  await btn(page, 'Undo').click();
  await screen(page, 'pickhome');
  await page.locator('.opt .btn').first().click();
  await btn(page, 'Not leaving now').click();
  await screen(page, 'leave');
  expect(await stored(page, 'session')).toBeNull();
  expect(await stored(page, 'trips')).toBeNull();
});

test('late first train in the evening asks him', async ({ page }) => {
  await open(page, '18:00');
  await leave(page);
  await btn(page, 'Take the 6:19').click();
  await setLive(page, { 99250: { delay: 12 } });
  await until(page, '18:12');
  await screen(page, 'choose');
  await expect(page.locator('.alertbox h1')).toHaveText('The 6:19 is 12 min late');
  await expect(page.locator('.alertbox p')).toContainText('You would miss the 6:34 at Thane.');
  await expect(page.locator('.opt').first()).toBeVisible();
});

test('missed at Thane: the next train that starts there', async ({ page }) => {
  await open(page, '18:00');
  await leave(page);
  await btn(page, 'Take the 6:19').click();
  await until(page, '18:34');
  await btn(page, 'Missed it').click();
  await expect(hero(page)).toContainText('Thane station');
  await expect(hero(page).locator('.hero-time')).toHaveText('7:14');
  await expect(page.locator('.step.end')).toContainText('8:06');
});

test('leave today, and the schedule comes back by itself', async ({ page }) => {
  await open(page, '7:12');
  const sw = page.getByRole('switch');
  await expect(sw).toHaveAttribute('aria-checked', 'true');
  await sw.click();
  await screen(page, 'off');
  await expect(page.locator('.offcard h1')).toHaveText('Leave today');
  expect(await stored(page, 'today')).toEqual({ date: '2026-12-23', mode: 'off' });
  const before = (await log(page)).filter((x) => x[0] === 'http').length;
  await until(page, '7:20');
  expect((await log(page)).filter((x) => x[0] === 'http').length).toBe(before); // no live checking
  await page.reload();
  await screen(page, 'off');
  await btn(page, 'Start today’s schedule').click();
  await screen(page, 'plan');
  expect(await stored(page, 'today')).toBeNull();
  await sw.click();
  await until(page, '7:17', '2026-12-24');
  await screen(page, 'plan');
  await expect(page.locator('.brand-sub')).toHaveText('Thursday, 24 Dec');
  expect(await stored(page, 'trips')).toBeNull(); // a day off is not a trip
});

test('weekend is off by itself and can be started', async ({ page }) => {
  await open(page, '7:00', {}, '2026-12-26');
  await screen(page, 'off');
  await expect(page.locator('.offcard h1')).toHaveText('Saturday, off by itself');
  await expect(page.locator('.offcard p')).toContainText('It starts again by itself on Monday.');
  await btn(page, 'Start today’s schedule').click();
  expect(await stored(page, 'today')).toEqual({ date: '2026-12-26', mode: 'on' });
  await screen(page, 'plan');
  await until(page, '7:00', '2026-12-27');
  await screen(page, 'off');
  await expect(page.locator('.offcard h1')).toHaveText('Sunday, off by itself');
});

test('the widget can switch the day while the app is open', async ({ page }) => {
  await open(page, '7:12');
  await page.evaluate(() => { localStorage.setItem('gl:today', '{"date":"2026-12-23","mode":"off"}'); window.__golocal!.event('today', ''); });
  await screen(page, 'off');
  expect((await log(page)).filter((x) => x[0] === 'today')).toEqual([]); // not written back
});

test('a new day starts clean', async ({ page }) => {
  await open(page, '23:50');
  await screen(page, 'leave');
  await until(page, '0:30', '2026-12-24');
  await screen(page, 'early');
  await until(page, '5:01', '2026-12-24');
  await screen(page, 'plan');
  await expect(hero(page)).toContainText('In 2 h 9 min, for the 7:23 from Khandeshwar');
});

test('home with a train that ends at Vashi, and a change', async ({ page }) => {
  await open(page, '16:10');
  await leave(page);
  const row = page.locator('.card .line').first(), text = await row.innerText();
  const [, dep, to] = /^(\d+:\d+)\s+(\w+) train/.exec(text)!, [, mid, arr, second] = /Get down at (.+) (\d+:\d+)\s+Then the (\d+:\d+) to Panvel/.exec(text)!;
  await row.click();
  await btn(page, 'I reached the station').click();
  await expect(hero(page)).toContainText(`${to} train`);
  await expect(hero(page)).toContainText(dep!);
  await expect(page.locator('.step', { hasText: `Reach ${mid}` })).toContainText('to change');
  const pm = (t: string) => { const [h, m] = t.split(':').map(Number) as [number, number]; return `${h + 12}:${String(m).padStart(2, '0')}`; };
  await until(page, pm(arr!));
  await expect(hero(page)).toContainText(`${mid} station`);
  await expect(hero(page)).toContainText(second!);
  await expect(hero(page)).toContainText('May have to stand');
  await expect(hero(page).getByRole('button')).toHaveText(['I got on', 'Missed it']); // no platform map of that station
  await btn(page, 'Missed it').click();
  await expect(hero(page)).toContainText(`${mid} station`);
  await expect(hero(page)).not.toContainText(second!);
});

const LATE = { 99047: { delay: 4, at: 'THANE', next: 'DIGHA GAON' } };
test('at the station: the late train that should have left is on the list (his 6:15 of 23 Dec)', async ({ page }) => {
  await open(page, '18:17', { live: LATE });
  await btn(page, 'I’m at the station').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('At Digha Gaon');
  const card = page.locator('.opt', { hasText: 'No change' });
  await expect(card.locator('.legs li').first()).toHaveText(/^6:19Digha Gaon, platform.2\. The 6:15, 4.min.late$/);
  await expect(card.locator('.big b')).toHaveText('7:05');
  await nothingCut(page);
  await btn(page, 'Take the 6:15').click();
  await screen(page, 'plan');
  await expect(hero(page)).toContainText('6:19');
  await expect(page.locator('.step').first()).toContainText('At Digha Gaon');
  await setLive(page, { 99047: { delay: 4, at: 'DIGHA GAON', next: 'AIROLI' } });
  await until(page, '18:21');
  await screen(page, 'train');
});

test('tapped I’m leaving on the platform: one tap puts it right', async ({ page }) => {
  await open(page, '18:17', { live: LATE });
  await leave(page);
  await expect(page.getByRole('button', { name: 'Take the 6:15' })).toHaveCount(0);
  await btn(page, 'I’m at the station already').click();
  await expect(btn(page, 'Take the 6:15')).toBeVisible();
  await page.reload();
  await expect(btn(page, 'Take the 6:15')).toBeVisible();
});

test('a train that was due just now and has no report is not hidden', async ({ page }) => {
  await open(page, '18:17');
  await btn(page, 'I’m at the station').click();
  await expect(page.locator('.card', { hasText: 'Due just now' }).locator('.line')).toHaveText(/6:15To Panvel, platform 2No live report. Look at the indicatorI’m on it/);
  await nothingCut(page);
  await btn(page, /I’m on the 6:15/).click();
  await screen(page, 'train');
});
