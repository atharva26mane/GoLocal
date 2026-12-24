/** The way to office on Wednesday 23 Dec: over Panvel (his usual way), with everything that can go wrong on it. */
import { answers, atPlatform, back, big, btn, event, expect, go, liveAsked, log, minute, more, nothingCut, now, open, screen, setLive, setOffline, sheet, stored, tab, test, there, until, way, words } from './helpers.ts';
import type { Session, TripRecord } from '../src/core/index.ts';

const ON = { 98029: { delay: 0, at: 'CBD BELAPUR' } };
const trips = (page: Parameters<typeof stored>[0]) => stored<TripRecord[]>(page, 'trips');

test('he taps nothing: every minute from 7:05 to 8:46 has the right screen', async ({ page }) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, '7:05', { live: ON });
  const expected = (m: number): [string, string] =>
    m <= 443 ? ['leave', 'LEAVE'] : m < 448 ? ['unsure', '7:23'] : m <= 463 ? ['look', 'LOOK UP'] : m < 513 ? ['unsure', '7:43'] : m <= 519 ? ['down', 'GET DOWN'] : m < 525 ? ['done', 'DONE'] : ['reached', 'DONE'];
  for (let m = 425; m <= 526; m++) {
    if (m === 463) await setLive(page, { 99018: { delay: 0, at: 'PANVEL' } });
    // The report comes with the next round, so a change of delay shows within a minute.
    if (m === 484) await setLive(page, { 99018: { delay: 4, at: 'CBD BELAPUR', next: 'SEAWOODS' } });
    const [name, word] = expected(m);
    expect(`${m} ${await now(page)}`).toBe(`${m} ${name}`);
    await big(page, word);
    if (m === 500) await expect(words(page)).toContainText('It reaches Digha Gaon at 8:35');
    if (m % 10 === 5) await nothingCut(page);
    await minute(page);
  }
  expect(await trips(page)).toHaveLength(1);
  expect((await trips(page))[0]).toMatchObject({ dir: 'office', kind: 'seat', mainDep: 463, mainFrom: 'PNVL', reachedAt: 525, delayMin: 4 });
  await minute(page, 30);
  expect(await trips(page)).toHaveLength(1);
  await minute(page, 40); // an hour after reaching: "Home?"
  await screen(page, 'leave');
  await big(page, 'HOME?');
  expect(errors).toEqual([]);
});

test('he answers at every step: the whole trip is known to the minute', async ({ page }) => {
  await open(page, '7:08', { live: { 98029: { delay: 0, at: 'SANPADA' } } });
  await expect(words(page)).toContainText('Your 7:23 is on time. Go in 9 min.');
  await btn(page, 'I left').click();
  expect((await log(page)).filter((x) => x[0] === 'leftHome')).toHaveLength(1); // no last call
  await expect(way(page, 'Via Panvel')).toHaveAttribute('aria-pressed', 'true');
  await go(page, 'Via Panvel');
  await expect(words(page)).toContainText('Walk to Khandeshwar station. You have 15 min.');
  await setLive(page, { 98029: { delay: 0, at: 'MANSAROVAR' } });
  await until(page, '7:20');
  await btn(page, 'I’m at the station').click();
  await expect(words(page)).toContainText('Platform 1. The board says Panvel. You change at Panvel.');
  await btn(page, 'I got on').click(); // it is not 7:23 yet, his word counts
  await screen(page, 'look');
  await expect(words(page)).toContainText('Does the board say Thane?');
  await until(page, '7:27');
  await btn(page, 'No, something else').click();
  await big(page, '7:43');
  await expect(words(page)).toContainText('Catch this one. The board says Thane. It starts here.');
  await until(page, '7:40');
  await btn(page, 'I got on').click();
  await screen(page, 'platform');
  await btn(page, /^3$/).click();
  await btn(page, /^STANDING/).click();
  await btn(page, /^Put your bag/).click();
  await expect(btn(page, /^Bag is up/)).toHaveAttribute('aria-pressed', 'true');
  await until(page, '8:15');
  await btn(page, 'I got a seat').click();
  await expect(words(page)).toContainText('You stood 32 min.');
  await btn(page, 'Right').click();
  await btn(page, 'Pack').click();
  await btn(page, 'Full').click(); // the last word per station counts
  await expect(btn(page, 'Full')).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await screen(page, 'sit');
  await until(page, '8:29');
  await screen(page, 'down');
  await expect(words(page)).toContainText('Digha Gaon is next, in 2 min. Go to the door.');
  await expect(words(page)).toContainText('Take your bag from the rack');
  await btn(page, 'I got down').click();
  await btn(page, 'Had to push').click();
  await big(page, 'Where did many people get down?');
  await expect(btn(page, /^Turbhe/)).toHaveAttribute('aria-pressed', 'true'); // his own seat came there
  await btn(page, /^Nerul/).click();
  await btn(page, 'Save 2').click();
  await btn(page, 'I’m at office').click();
  await screen(page, 'reached');
  const [t] = await trips(page);
  expect(t).toMatchObject({ seat: 'seat', seatAt: 'TAPG', stood: 32, out: 'push', pf: '3', sameTrain: 'changed', crowd: [{ at: 'TAPG', level: 3 }] });
  expect([...t!.downs!].sort()).toEqual(['NEU', 'TAPG']);
  await btn(page, 'OK').click();
  await screen(page, 'leave');
  await tab(page, 'Trips');
  await page.locator('.trip').click();
  for (const x of ['Got it at Turbhe', 'You stood32', 'Had to push', 'Many got down atTurbhe, Nerul']) await expect(sheet(page)).toContainText(x);
  await back(page);
  // The next day it knows the platform.
  await tab(page, 'Today');
  await until(page, '7:29', '2026-12-24');
  await btn(page, 'No, something else').click();
  await expect(words(page)).toContainText('Look on platform 3 first, it stood there yesterday.');
});

test('the board shows his train: he stays in, and every answer is counted and can be undone', async ({ page }) => {
  await open(page, '7:30', { storage: { learn: { PNVL: { same: 3, changed: 2 } } } });
  await btn(page, 'Yes, Thane. I stay in').click();
  await screen(page, 'ask'); // no platform question, he did not change
  expect(await stored(page, 'learn')).toEqual({ PNVL: { same: 4, changed: 2 } });
  await btn(page, 'Undo').click();
  await screen(page, 'look');
  expect(await stored(page, 'learn')).toEqual({ PNVL: { same: 3, changed: 2 } });
  await btn(page, 'No, something else').click();
  await screen(page, 'next');
  expect(await stored(page, 'learn')).toEqual({ PNVL: { same: 3, changed: 3 } });
});

test('"I left" on the alert while the app was closed counts for that day only', async ({ page }) => {
  await open(page, '7:12');
  await screen(page, 'leave');
  await page.evaluate(() => localStorage.setItem('gl:left', '"2026-12-23"'));
  await event(page, 'resume');
  await screen(page, 'ways');
  await until(page, '7:12', '2026-12-24');
  await event(page, 'resume');
  await screen(page, 'leave');
  await answers(page, [['7:12', 'left']], '2026-12-24');
  await event(page, 'resume');
  await screen(page, 'ways');
});

test('missed twice: the next train by itself, then he picks, and changes at Nerul', async ({ page }) => {
  await open(page, '7:17');
  await there(page);
  await until(page, '7:23');
  await btn(page, 'Missed it').click();
  await big(page, '7:32');
  await expect(words(page)).toContainText('You change at Panvel.'); // he still gets the 7:43
  await btn(page, 'Missed it').click();
  await screen(page, 'choose');
  await big(page, 'You missed the 7:32');
  await expect(way(page, 'Via Nerul')).toHaveAccessibleName(/7:36 from Khandeshwar, then 8:01 from Nerul\. At office 8:36\. 8 min to change/);
  await go(page, 'Via Nerul');
  await big(page, '7:36');
  await expect(words(page)).toContainText('Platform 2.');
  await until(page, '7:36');
  await btn(page, 'I got on').click();
  await screen(page, 'ride'); // no board question on this way
  await big(page, 'Nerul');
  await expect(words(page)).toContainText('Get down at 7:53, in 17 min. Nothing to do now.');
  await expect(words(page)).toContainText('Then the 8:01');
  await until(page, '7:50');
  await screen(page, 'hop');
  await expect(words(page)).toContainText('Then the 8:01, you have 8 min.');
  await until(page, '7:53');
  await btn(page, 'I got down').click();
  await screen(page, 'next');
  await big(page, '8:01');
  await expect(words(page)).toContainText(/It starts here\.Platform.1 or 2\./);
  await btn(page, 'I got on').click();
  await btn(page, 'Skip').click();
  await btn(page, /^SITTING/).click();
  await screen(page, 'sit');
  await until(page, '8:24');
  await screen(page, 'down');
  await until(page, '8:37');
  await screen(page, 'reached');
  expect((await trips(page))[0]).toMatchObject({ kind: 'nerul', mainFrom: 'NEU', reachedAt: 516, seat: 'seat' });
});

test('Missed it can be undone for 6 seconds', async ({ page }) => {
  await open(page, '7:17');
  await there(page);
  await page.clock.runFor(6100);
  await btn(page, 'Missed it').click();
  await page.clock.runFor(5000);
  await btn(page, 'Undo').click();
  await big(page, '7:23');
  expect((await stored<Session>(page, 'session')).missed).toEqual([]);
  await btn(page, 'Missed it').click();
  await page.clock.runFor(6100);
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await big(page, '7:32');
});

test('8 min late is still fine, 15 min late asks him and never switches by itself', async ({ page }) => {
  await open(page, '7:16', { live: { 98029: { delay: 8, at: 'NERUL', next: 'SEAWOODS' } } });
  await there(page);
  await expect(words(page)).toContainText('comes 7:31, 8 min late');
  await setLive(page, { 98029: { delay: 15, at: 'CBD BELAPUR' } });
  await minute(page);
  await screen(page, 'choose');
  await big(page, 'The 7:23 is 15 min late');
  await expect(words(page)).toContainText('You would miss the 7:43 at Panvel. The 7:32 is behind it, so it will be late too. Pick one.');
  // The old plan comes back when the train catches up.
  await setLive(page, { 98029: { delay: 5, at: 'CBD BELAPUR' } });
  await minute(page);
  await screen(page, 'wait');
  await big(page, '7:23');
  await setLive(page, { 98029: { delay: 15, at: 'CBD BELAPUR' } });
  await minute(page);
  await btn(page, 'Stay on the 7:23 plan').click();
  await screen(page, 'wait');
  await minute(page, 2);
  await screen(page, 'wait');
  await btn(page, 'Missed it').click();
  await go(page, 'Direct');
  await expect(words(page)).toContainText('Platform 2. The board says Thane.');
});

test('late for office at 8:16, with Google Maps', async ({ page }) => {
  await open(page, '7:18');
  await there(page);
  await until(page, '7:24');
  await btn(page, 'Missed it').click();
  await btn(page, 'Missed it').click();
  await until(page, '8:16');
  await big(page, 'You will be late today');
  await expect(words(page)).toContainText('No train reaches office by 9:00 now.');
  await expect(way(page, 'Direct')).toHaveAccessibleName(/^Direct.*8:20 from Khandeshwar\. At office 9:13, 13 min late/);
  await expect(way(page, 'Direct')).toHaveAttribute('aria-pressed', 'true'); // all are late, so the fastest one is marked
  await btn(page, 'Cab to office in Google Maps').click();
  expect((await log(page)).filter((x) => x[0] === 'openUrl')).toEqual([['openUrl', 'https://www.google.com/maps/dir/?api=1&destination=Digha%20Gaon%20railway%20station%2C%20Navi%20Mumbai&travelmode=driving']]);
  await go(page, 'Direct');
  await big(page, '8:20');
});

test('opened late while still at home', async ({ page }) => {
  await open(page, '7:50');
  await screen(page, 'unsure');
  await more(page, 'Help');
  await btn(page, 'Not on this train').click();
  await btn(page, 'Still at home').click();
  await screen(page, 'choose');
  await big(page, 'You will be late today');
  await expect(way(page, 'Direct')).toHaveAccessibleName(/8:09 from Khandeshwar\. At office 9:01/); // no train that he can not reach on foot
  await btn(page, 'Undo').click();
  await screen(page, 'unsure');
});

test('missed the 7:43 at Panvel: new ways from there', async ({ page }) => {
  await open(page, '7:30');
  await btn(page, 'No, something else').click();
  await more(page, 'Trains');
  await expect(sheet(page)).toContainText('7:43');
  await back(page);
  await until(page, '7:43');
  await btn(page, 'Missed it').click();
  await big(page, 'You missed the 7:43');
  await expect(way(page, 'Direct')).toHaveAccessibleName(/8:04 from Panvel\. At office 9:01, 1 min late/);
  await expect(way(page, 'Via Nerul')).toHaveAccessibleName(/7:47 from Panvel, then 8:21 from Nerul\. At office 8:56/);
  await go(page, 'Via Nerul');
  await big(page, '7:47');
  await btn(page, 'Undo').click();
  await screen(page, 'choose');
  await go(page, 'Direct');
  await big(page, '8:04');
  await expect(words(page)).toContainText('It starts here');
});

test('answers after the trip is saved go into the saved trip', async ({ page }) => {
  await open(page, '7:50');
  await until(page, '8:42');
  await screen(page, 'reached');
  await btn(page, 'Easy').click();
  await btn(page, 'Yes').click();
  await btn(page, /^Kharghar/).click();
  await btn(page, 'Save 1').click();
  await expect(words(page)).toContainText('Saved in Trips.');
  expect(await trips(page)).toHaveLength(1);
  expect((await trips(page))[0]).toMatchObject({ seat: 'seat', out: 'easy', downs: ['KHAG'] });
  await page.reload();
  await screen(page, 'reached');
  await btn(page, 'OK').click();
  await page.reload();
  await screen(page, 'leave');
  await tab(page, 'Trips');
  await expect(page.locator('.trip')).toContainText('7:43 from Panvel');
  await expect(page.locator('.stat b')).toHaveText(['1 of 1', '1 of 1']);
  await page.locator('.trip').click();
  await btn(page, 'Delete trip').click();
  await btn(page, 'Yes, delete').click();
  await expect(page.locator('.offcard h1')).toHaveText('No trips yet');
  await btn(page, 'Undo').click();
  await expect(page.locator('.trip')).toHaveCount(1);
});

test('restart in the middle keeps everything, the trip is saved once', async ({ page }) => {
  await open(page, '7:18');
  await there(page);
  await until(page, '7:24');
  await btn(page, 'Missed it').click();
  await until(page, '7:39');
  await btn(page, 'Yes, Thane. I stay in').click();
  await btn(page, /^SITTING/).click();
  await page.reload();
  await screen(page, 'sit');
  await until(page, '8:41');
  await screen(page, 'reached');
  await page.reload();
  await screen(page, 'reached');
  expect(await trips(page)).toHaveLength(1);
  expect((await trips(page))[0]).toMatchObject({ seat: 'seat', sameTrain: 'same', trains: [{ dep: 452 }, { dep: 463 }] });
});

test('app closed on the way: the trip is saved next morning, once', async ({ page }) => {
  const session = { date: '2026-12-22', dir: 'office', missed: [], startedAt: 430, seat: 'seat', sameTrain: null, needChoice: null, done: false, delays: { 99018: 3 } };
  await open(page, '7:17');
  const option = (await stored<Session>(page, 'session')).option;
  await page.evaluate((s) => localStorage.setItem('gl:session', s), JSON.stringify({ ...session, option }));
  await page.reload();
  await screen(page, 'leave');
  expect(await trips(page)).toHaveLength(1);
  expect((await trips(page))[0]).toMatchObject({ date: '2026-12-22', reachedAt: 524, delayMin: 3, seat: 'seat' });
  expect((await stored<Session>(page, 'session')).date).toBe('2026-12-23');
});

test('offline, old and missing reports: a small word, the plan stays', async ({ page }) => {
  await open(page, '7:17', { offline: true });
  await there(page);
  await expect(words(page)).toContainText('No net, by the clock');
  await expect(words(page)).toContainText('by the timetable');
  await setLive(page, ON);
  await setOffline(page, false);
  await minute(page); // tries again by itself
  await expect(words(page)).toContainText('on time');
  await expect(words(page)).not.toContainText('No net');
  await setOffline(page, true);
  await minute(page, 2);
  await expect(words(page)).toContainText('on time'); // last report, still fresh
  await minute(page, 5);
  await expect(words(page)).not.toContainText('on time');
  await screen(page, 'unsure');
});

test('polling is polite: his trains once a minute, and no more after a refusal', async ({ page }) => {
  await open(page, '7:14', { live: { ...ON, 99018: { delay: 0 } } });
  const count = async () => (await liveAsked(page)).length;
  expect(await count()).toBe(2); // the two trains of his plan
  await page.clock.runFor(55000);
  expect(await count()).toBe(2);
  await page.clock.runFor(6000);
  expect(await count()).toBe(4);
  await btn(page, 'I left').click(); // the first train of each way, so that no late one is offered as on time
  await minute(page);
  const n = await count();
  await minute(page);
  expect(await count() - n).toBeLessThanOrEqual(7);
  await go(page, 'Via Panvel');
  await atPlatform(page);
  const m = await count();
  await minute(page);
  expect(await count() - m).toBe(2);
  await page.evaluate(() => { (window as unknown as { __http: number }).__http = 403; });
  await minute(page);
  const stop = await count();
  await minute(page, 4);
  expect(await count()).toBe(stop); // refused: no more questions in this trip
  await event(page, 'resume');
  expect(await count()).toBe(stop);
});
