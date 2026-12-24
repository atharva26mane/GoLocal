/** The way home, the switch of today, and the change of the day. */
import { atPlatform, back, big, btn, event, expect, go, log, nothingCut, open, screen, setLive, stored, tab, test, until, way, words } from './helpers.ts';
import type { Leg, Session, TripRecord, WatchWeek } from '../src/core/index.ts';

test('evening with a seat, back to Thane', async ({ page }) => {
  await open(page, '18:00', { live: { 99250: { delay: 0 } } });
  await screen(page, 'leave');
  await expect(btn(page, /^Leave by 6:11/)).toHaveAccessibleName(/seat train 6:34, home 7:26/);
  await btn(page, 'I’m leaving').click();
  await screen(page, 'pickhome');
  await big(page, 'Which way today?');
  await go(page, 'Via Thane');
  await screen(page, 'walk');
  const first = (await stored<Session>(page, 'session')).option!.legs[0]!, m = (n: number) => `18:${String(n - 1080).padStart(2, '0')}`;
  await until(page, m(first.dep - 1));
  await atPlatform(page);
  await expect(words(page)).toContainText(/Platform.3\. The board says Thane\. You change at Thane\./);
  expect((await stored<WatchWeek>(page, 'watch')).days[0]).toMatchObject({ dir: 'home', date: '2026-12-23', on: true, down: { station: 'KLMG' } });
  await until(page, '18:26');
  await screen(page, 'look');
  await expect(words(page)).toContainText('Does the board say Panvel?');
  await btn(page, 'Yes, Panvel. I stay in').click();
  expect(await stored(page, 'learn')).toEqual({ TNA: { same: 1, changed: 0 } });
  await btn(page, /^SITTING/).click();
  await setLive(page, { 99049: { delay: 6, at: 'AIROLI', next: 'RABALE' } });
  await until(page, '18:51');
  await screen(page, 'sit');
  await expect(words(page)).toContainText('Get down at Khandeshwar, 7:27.');
  await until(page, '19:33');
  await screen(page, 'reached');
  await expect(words(page)).toContainText('Home at 7:32. The train was 6 min late.');
  expect(await stored<TripRecord[]>(page, 'trips')).toMatchObject([{ dir: 'home', mainDep: 1114, mainFrom: 'TNA', reachedAt: 1172, delayMin: 6, seat: 'seat', sameTrain: 'same' }]);
  const w = await stored<WatchWeek>(page, 'watch'); // nothing more today, tomorrow the usual morning
  expect(w.days[0]!.legs).toEqual([]);
  expect(w.days[1]).toMatchObject({ date: '2026-12-24', on: true, dir: 'office', leaveAt: 430 });
  await until(page, '23:59');
  await screen(page, 'reached');
});

test('a change at Nerul or Vashi: both boards have the right words', async ({ page }) => {
  await open(page, '18:09');
  await btn(page, 'I’m at Digha Gaon').click();
  await go(page, 'Via Nerul');
  await until(page, '18:21');
  await atPlatform(page);
  await expect(words(page)).toContainText('The board says Nerul. You change at Nerul.');
  await until(page, '18:22');
  await btn(page, 'I got on').click();
  await screen(page, 'ride');
  await until(page, '18:45');
  await screen(page, 'hop');
  await expect(words(page)).toContainText('This train ends there, so no hurry.');
  await expect(page.getByRole('button', { name: 'Could not' })).toHaveCount(0);
  await btn(page, 'I got down').click();
  await big(page, '6:56');
  await expect(words(page)).toContainText('The board says Panvel.');
  await btn(page, 'Missed it').click(); // the next one from there
  expect((await stored<Session>(page, 'session')).option?.legs[0]?.from ?? 'NEU').toBe('NEU');
  await expect(words(page)).not.toContainText('6:56');
});

test('missed at Thane: the next train that starts there', async ({ page }) => {
  await open(page, '18:00');
  await btn(page, 'I’m leaving').click();
  await go(page, 'Via Thane');
  await until(page, '18:27');
  await btn(page, 'No, something else').click();
  await until(page, '18:34');
  await btn(page, 'Missed it').click();
  await big(page, '7:14');
  await expect(words(page)).toContainText('It starts here');
});

test('late first train in the evening asks him', async ({ page }) => {
  await open(page, '18:00');
  await btn(page, 'I’m leaving').click();
  await go(page, 'Via Thane');
  const [a, z] = (await stored<Session>(page, 'session')).option!.legs as [Leg, Leg];
  await setLive(page, { [a.tripId]: { delay: z.dep - a.arr } });
  await until(page, '18:08');
  await screen(page, 'choose');
  await big(page, new RegExp(`^The 6:${a.dep - 1080} is ${z.dep - a.arr}.min late$`));
  await expect(words(page)).toContainText('You would miss the 6:34 at Thane.');
});

test('a slip of the finger: back, undo and not leaving now', async ({ page }) => {
  await open(page, '16:00');
  await btn(page, 'I’m leaving').click();
  await back(page);
  await screen(page, 'leave');
  await btn(page, 'I’m leaving').click();
  await go(page, 'Direct');
  await screen(page, 'walk');
  await btn(page, 'Undo').click();
  await screen(page, 'pickhome');
  await btn(page, 'Not leaving now').click();
  await screen(page, 'leave');
  expect(await stored(page, 'session')).toBeNull();
  expect(await stored(page, 'trips')).toBeNull();
});

const LATE = { 99047: { delay: 4, at: 'THANE', next: 'DIGHA GAON' } };
test('at the station: the late train that should have left is still offered (his 6:15 of 23 Dec)', async ({ page }) => {
  await open(page, '18:17', { live: LATE });
  await btn(page, 'I’m leaving').click();
  await expect(page.getByRole('button', { name: /6:15 from Digha Gaon/ })).toHaveCount(0); // the walk takes 10 min
  await btn(page, 'I’m at Digha Gaon already').click(); // tapped on the platform: one tap puts it right
  await expect(way(page, 'Direct')).toHaveAccessibleName(/6:15 from Digha Gaon\. At Khandeshwar 7:00/);
  await page.reload();
  await nothingCut(page);
  await go(page, 'Direct');
  await screen(page, 'wait');
  await expect(words(page)).toContainText(/comes 6:19, 4.min late/);
  await setLive(page, { 99047: { delay: 4, at: 'DIGHA GAON', next: 'AIROLI' } });
  await until(page, '18:21');
  await screen(page, 'unsure');
});

test('a train that was due just now and has no report is not hidden', async ({ page }) => {
  await open(page, '18:17');
  await btn(page, 'I’m at Digha Gaon').click();
  await expect(words(page)).toContainText('The 6:15 is due just now. Is it there?');
  await nothingCut(page);
  await btn(page, /I’m on it$/).click();
  await big(page, '6:15');
  await btn(page, 'Yes, I’m in it').click();
  await screen(page, 'ask');
});

test('leave today, and the schedule comes back by itself', async ({ page }) => {
  await open(page, '7:12');
  await btn(page, 'Not today').click();
  await screen(page, 'off');
  await expect(words(page)).toContainText('Leave today.');
  expect(await stored(page, 'today')).toEqual({ date: '2026-12-23', mode: 'off' });
  const asked = async () => (await log(page)).filter((x) => x[0] === 'http').length, before = await asked();
  await until(page, '7:20');
  expect(await asked()).toBe(before); // no live checking
  await page.reload();
  await screen(page, 'off');
  await btn(page, 'Start today').click();
  await screen(page, 'leave');
  expect(await stored(page, 'today')).toBeNull();
  await btn(page, 'Not today').click();
  await until(page, '7:17', '2026-12-24');
  await screen(page, 'leave');
  await big(page, 'LEAVE');
  expect(await stored(page, 'trips')).toBeNull(); // a day off is not a trip
});

test('weekend is off by itself and can be started, for that day only', async ({ page }) => {
  await open(page, '7:00', {}, '2026-12-26');
  await screen(page, 'off');
  await expect(words(page)).toContainText('It is Saturday, off by itself.');
  await expect(words(page)).toContainText('It starts again by itself on Monday.');
  await btn(page, 'Start today').click();
  expect(await stored(page, 'today')).toEqual({ date: '2026-12-26', mode: 'on' });
  await screen(page, 'leave');
  await page.reload();
  await screen(page, 'leave');
  await btn(page, 'I left').click();
  await expect(way(page, 'Direct')).toBeVisible();
  await until(page, '7:00', '2026-12-27');
  await screen(page, 'off');
  await expect(words(page)).toContainText('It is Sunday, off by itself.');
});

test('the widget can switch the day while the app is open', async ({ page }) => {
  await open(page, '7:12');
  await page.evaluate(() => { localStorage.setItem('gl:today', '{"date":"2026-12-23","mode":"off"}'); window.__golocal!.event('today', ''); });
  await screen(page, 'off');
  expect((await log(page)).filter((x) => x[0] === 'today')).toEqual([]); // not written back
});

test('over midnight: a new day starts clean', async ({ page }) => {
  await open(page, '23:50');
  await screen(page, 'leave');
  await until(page, '0:01', '2026-12-24');
  await screen(page, 'early');
  await big(page, '7:10');
  await expect(words(page)).toContainText('Catch the 7:23 from Khandeshwar');
  await until(page, '5:01', '2026-12-24');
  await screen(page, 'leave');
  await big(page, '7:10');
  await expect(words(page)).toContainText('You have 2 h 9 min.');
  await btn(page, 'Not today').click();
  await tab(page, 'Trips');
  await event(page, 'back');
  await screen(page, 'off');
});
