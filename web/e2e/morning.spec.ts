import type { Page } from '@playwright/test';
import { event, expect, hero, log, minute, nothingCut, open, screen, setLive, setOffline, stored, test, until } from './helpers.ts';
import type { Session, TripRecord } from '../src/core/index.ts';

const btn = (p: Page, n: string | RegExp) => p.getByRole('button', { name: n }).first();
const step = (p: Page) => p.locator('.step.now .name');

test('usual morning, minute by minute from 7:05 to 8:46', async ({ page }) => {
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, '7:05', { live: { 98029: { delay: 0, at: 'CBD BELAPUR' } } });
  /** minute -> [screen, big time, title, step he is at] */
  const expected = (m: number): [string, string, RegExp, RegExp] =>
    m <= 430 ? ['plan', '7:23', /Catch the train towards Panvel/, /Leave home/]
      : m <= 443 ? ['plan', '7:23', /Catch the train towards Panvel/, /Train to Panvel/]
        : m < 448 ? ['plan', '7:28', /^Panvel$/, /Reach Panvel/]
          : m <= 463 ? ['plan', '7:43', /Look at the indicator/, /Train to Thane/]
            : m < 485 ? ['train', '8:31', /^Digha Gaon$/, /./]
              : m < 515 ? ['train', '8:35', /^Digha Gaon$/, /./]
                : m < 525 ? ['plan', '8:45', /Walk to office/, /Office/]
                  : ['reached', '8:45', /You reached office/, /./];
  for (let m = 425; m <= 526; m++) {
    if (m === 463) await setLive(page, { 99018: { delay: 0, at: 'PANVEL' } });
    // The report comes with the next round, so a change of delay shows within a minute.
    if (m === 484) await setLive(page, { 99018: { delay: 4, at: 'CBD BELAPUR', next: 'SEAWOODS' } });
    const [view, time, title, at] = expected(m);
    if (m !== 484 && m !== 485) {
      await screen(page, view);
      await expect(hero(page).locator('.hero-time')).toHaveText(time);
      await expect(hero(page).locator('h1')).toHaveText(title);
      if (view !== 'reached') await expect(step(page)).toHaveText(at);
      await expect(page.locator('.step.now')).toHaveCount(view === 'reached' ? 0 : 1);
    }
    if (m % 10 === 5) await nothingCut(page);
    await minute(page);
  }
  const trips = await stored<TripRecord[]>(page, 'trips');
  expect(trips).toHaveLength(1);
  expect(trips[0]).toMatchObject({ dir: 'office', kind: 'seat', mainDep: 463, mainFrom: 'PNVL', reachedAt: 525, delayMin: 4 });
  await minute(page, 30);
  expect(await stored<TripRecord[]>(page, 'trips')).toHaveLength(1);
  await minute(page, 40); // an hour after reaching: "Going home?"
  await screen(page, 'leave');
  expect(errors).toEqual([]);
});

test('live words on the main screen', async ({ page }) => {
  await open(page, '7:17', { live: { 98029: { delay: 0, at: 'CBD BELAPUR' } } });
  await expect(hero(page)).toContainText('6 min left. Now at Belapur, on time');
  await expect(page.locator('.sidecard')).toContainText('Direct to Thane, platform 2');
  await expect(page.locator('.sidecard')).toContainText('Office 8:17');
  const rows = page.locator('.card .line');
  await expect(rows.nth(0)).toHaveText(/7:32Panvel, same seat trainOffice 8:41/);
  await expect(rows.nth(1)).toHaveText(/7:36Nerul, 1 changeOffice 8:36/);
});

test('missed twice: next train by itself, then he picks', async ({ page }) => {
  await open(page, '7:23');
  await btn(page, 'Missed it').click();
  await expect(hero(page).locator('.hero-time')).toHaveText('7:32');
  await expect(page.locator('.step').first()).toHaveText(/7:23Missed/);
  await expect(hero(page)).toContainText('You still get the 7:43, the seat train');
  await btn(page, 'Missed it').click();
  await screen(page, 'choose');
  await expect(page.locator('.alertbox h1')).toHaveText('You missed the 7:32');
  await expect(page.locator('.opt h2')).toHaveText(['No change', 'Via Nerul']);
  await expect(page.locator('.opt').nth(1)).toContainText('Reach Nerul, 8 min to change');
  await btn(page, 'Take the 7:36').click();
  await screen(page, 'plan');
  await expect(hero(page).locator('h1')).toHaveText('Catch the train towards Nerul');
  await until(page, '7:55');
  await expect(hero(page)).toContainText('Nerul station');
  await expect(hero(page).locator('.badge')).toContainText('1, 2');
  await expect(btn(page, 'Missed it')).toBeVisible();
  await until(page, '8:10');
  await screen(page, 'train');
  await until(page, '8:37');
  await screen(page, 'reached');
  expect((await stored<TripRecord[]>(page, 'trips'))[0]).toMatchObject({ kind: 'nerul', mainFrom: 'NEU', reachedAt: 516 });
});

test('Missed it can be undone for 6 seconds', async ({ page }) => {
  await open(page, '7:20');
  await btn(page, 'Missed it').click();
  await page.clock.runFor(5000);
  await btn(page, 'Undo').click();
  await expect(hero(page).locator('.hero-time')).toHaveText('7:23');
  expect((await stored<Session>(page, 'session')).missed).toEqual([]);
  await btn(page, 'Missed it').click();
  await page.clock.runFor(6100);
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
  await expect(hero(page).locator('.hero-time')).toHaveText('7:32');
});

test('8 min late is still fine, 15 min late asks him', async ({ page }) => {
  await open(page, '7:16', { live: { 98029: { delay: 8, at: 'NERUL', next: 'SEAWOODS' } } });
  await screen(page, 'plan');
  await expect(hero(page).locator('.hero-time')).toHaveText('7:31');
  await expect(hero(page)).toContainText('Now between Nerul and Seawoods, 8 min late');
  await expect(hero(page)).toContainText('You still catch the 7:43 at Panvel');
  await expect(page.locator('.step', { hasText: 'Reach Panvel' })).toContainText('7 min to change');
  await setLive(page, { 98029: { delay: 15, at: 'CBD BELAPUR' } });
  await minute(page);
  await screen(page, 'choose');
  await expect(page.locator('.alertbox h1')).toHaveText('The 7:23 is 15 min late');
  await expect(page.locator('.alertbox p')).toHaveText('You would miss the 7:43 at Panvel. The 7:32 is behind it, so it will be late too. Pick one.');
  // It never switches by itself, and the old plan comes back when the train catches up.
  await setLive(page, { 98029: { delay: 5, at: 'CBD BELAPUR' } });
  await minute(page);
  await screen(page, 'plan');
  await setLive(page, { 98029: { delay: 15, at: 'CBD BELAPUR' } });
  await until(page, '7:30');
  await screen(page, 'choose');
  await expect(page.locator('.opt h2')).toHaveText(['No change', 'Via Nerul']);
  await expect(page.locator('.opt').first()).toContainText('Khandeshwar, platform 2');
  await btn(page, 'Take the 7:48').click();
  await expect(hero(page).locator('h1')).toHaveText('Catch the train towards Thane');
  await expect(hero(page).locator('.hero-time')).toHaveText('7:48');
});

test('15 min late, but he stays on his plan', async ({ page }) => {
  await open(page, '7:16', { live: { 98029: { delay: 15, at: 'NERUL' } } });
  await btn(page, 'Stay on the 7:23 plan').click();
  await screen(page, 'plan');
  await minute(page, 2);
  await screen(page, 'plan');
});

test('late for office at 8:16, with Google Maps', async ({ page }) => {
  await open(page, '7:24');
  await btn(page, 'Missed it').click();
  await btn(page, 'Missed it').click();
  await until(page, '8:16');
  await expect(page.locator('.alertbox.red h1')).toHaveText('You will be late today');
  await expect(page.locator('.alertbox p')).toHaveText('It is 8:16. No train reaches office by 9:00 now.');
  await expect(page.locator('.opt').first()).toContainText('Fastest train');
  await expect(page.locator('.opt').first()).toContainText('13 min late');
  await expect(page.locator('.card .line').first()).toHaveText(/8:31Nerul, then 9:09 which starts at NerulOffice 9:4444 min late/);
  await page.getByRole('link', { name: 'Open Google Maps' }).click();
  const opened = (await log(page)).filter((x) => x[0] === 'openUrl');
  expect(opened).toEqual([['openUrl', 'https://www.google.com/maps/dir/?api=1&destination=Digha%20Gaon%20railway%20station%2C%20Navi%20Mumbai&travelmode=driving']]);
  await btn(page, 'Take the 8:20').click();
  await expect(page.locator('.step.end')).toContainText('13 min late');
});

test('opened late while still at home', async ({ page }) => {
  await open(page, '7:50');
  await screen(page, 'train');
  await btn(page, 'Not on this train?').click();
  await btn(page, 'Still at home').click();
  await screen(page, 'choose');
  await expect(page.locator('.alertbox')).toContainText('It is 7:50');
  await btn(page, 'Undo').click();
  await screen(page, 'train');
});

test('missed the 7:43 at Panvel', async ({ page }) => {
  await open(page, '7:30');
  const card = page.locator('.card');
  await expect(card.locator('h2')).toHaveText('If you miss the 7:43');
  await expect(card.locator('.line').nth(0)).toHaveText(/7:47Nerul, then 8:21 which starts at NerulOffice 8:56/);
  await expect(card.locator('.line').nth(1)).toHaveText(/8:04Next train to Thane, starts hereOffice 9:011 min late/);
  await until(page, '7:43');
  await btn(page, 'Missed it').click();
  await screen(page, 'choose');
  await expect(page.locator('.alertbox h1')).toHaveText('You missed the 7:43');
  await expect(page.locator('.opt')).toHaveCount(1);
  await expect(page.locator('.card .line')).toContainText('1 min late');
  await btn(page, 'Take the 7:47').click();
  await expect(hero(page)).toContainText('Panvel station');
  await btn(page, 'Undo').click();
  await screen(page, 'choose');
  await page.locator('.card button.line').click();
  await expect(hero(page).locator('.hero-time')).toHaveText('8:04');
  await expect(page.locator('.step.end')).toContainText('1 min late');
});

test('a tapped backup and the direct train become the plan', async ({ page }) => {
  await open(page, '7:18');
  await page.locator('.sidecard').click();
  await expect(hero(page).locator('h1')).toHaveText('Catch the train towards Thane');
  await expect(page.locator('.step.end')).toContainText('8:17');
  await btn(page, 'Undo').click();
  await page.locator('.card button.line').nth(1).click();
  await expect(hero(page).locator('.hero-time')).toHaveText('7:36');
  await expect(page.locator('.step').first()).toHaveText(/7:23Missed/);
});

test('seat and same-train answers are saved in Trips', async ({ page }) => {
  await open(page, '7:30', { storage: { learn: { PNVL: { same: 3, changed: 2 } } } });
  await expect(hero(page)).toContainText('Same train on 3 of 5 days');
  await btn(page, 'Same train').click();
  await expect(hero(page).locator('h1')).toHaveText('Stay in your seat');
  expect(await stored(page, 'learn')).toEqual({ PNVL: { same: 4, changed: 2 } });
  await btn(page, 'Undo').click();
  expect(await stored(page, 'learn')).toEqual({ PNVL: { same: 3, changed: 2 } });
  await btn(page, 'I changed').click();
  expect(await stored(page, 'learn')).toEqual({ PNVL: { same: 3, changed: 3 } });
  await until(page, '7:50');
  await page.getByRole('button', { name: 'Standing' }).click();
  await page.getByRole('button', { name: 'Seat', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Seat', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await until(page, '8:42');
  await btn(page, 'Done').click();
  await screen(page, 'leave');
  await page.reload();
  await screen(page, 'leave');
  await btn(page, 'Trips').click();
  await expect(page.locator('.trip')).toHaveCount(1);
  await expect(page.locator('.trip')).toContainText('7:43 from Panvel');
  await expect(page.locator('.trip')).toContainText('Seat, On time');
  await expect(page.locator('.stat b')).toHaveText(['1 of 1', '1 of 1']);
  await page.locator('.trip').click();
  await expect(page.getByRole('dialog')).toContainText('Changed train');
  await btn(page, 'Delete trip').click();
  await btn(page, 'Yes, delete').click();
  await expect(page.locator('.offcard h1')).toHaveText('No trips yet');
  await btn(page, 'Undo').click();
  await expect(page.locator('.trip')).toHaveCount(1);
});

test('the seat can still be answered after the trip is saved', async ({ page }) => {
  await open(page, '7:50');
  await until(page, '8:42');
  await screen(page, 'reached');
  await page.getByRole('button', { name: 'Seat', exact: true }).click();
  await expect(hero(page)).toContainText('7:43 from Panvel, seat');
  const trips = await stored<TripRecord[]>(page, 'trips');
  expect(trips).toHaveLength(1);
  expect(trips[0]!.seat).toBe('seat');
});

test('restart in the middle keeps everything', async ({ page }) => {
  await open(page, '7:24');
  await btn(page, 'Missed it').click();
  await until(page, '7:39');
  await btn(page, 'Same train').click();
  await until(page, '8:00');
  await page.getByRole('button', { name: 'Seat', exact: true }).click();
  await page.reload();
  await screen(page, 'train');
  await expect(page.getByRole('button', { name: 'Seat', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await until(page, '8:41');
  await screen(page, 'reached');
  await page.reload();
  await screen(page, 'reached');
  const trips = await stored<TripRecord[]>(page, 'trips');
  expect(trips).toHaveLength(1);
  expect(trips[0]).toMatchObject({ seat: 'seat', sameTrain: 'same', trains: [{ dep: 452 }, { dep: 463 }] });
});

test('app closed on the way: the trip is saved next morning, once', async ({ page }) => {
  const session = { date: '2026-12-22', dir: 'office', missed: [], startedAt: 430, seat: 'seat', sameTrain: null, needChoice: null, done: false, delays: { 99018: 3 } };
  await open(page, '7:17');
  const option = (await stored<Session>(page, 'session')).option;
  await page.evaluate((s) => localStorage.setItem('gl:session', s), JSON.stringify({ ...session, option }));
  await page.reload();
  await screen(page, 'plan');
  const trips = await stored<TripRecord[]>(page, 'trips');
  expect(trips).toHaveLength(1);
  expect(trips[0]).toMatchObject({ date: '2026-12-22', reachedAt: 524, delayMin: 3, seat: 'seat' });
  expect((await stored<Session>(page, 'session')).date).toBe('2026-12-23');
});

test('offline, old and missing reports: only small words, the plan stays', async ({ page }) => {
  await open(page, '7:17', { offline: true });
  await expect(hero(page)).toContainText('6 min left. Timetable only');
  await setLive(page, { 98029: { delay: 0, at: 'CBD BELAPUR' } });
  await setOffline(page, false);
  await page.clock.runFor(31000); // tries again 30 seconds after an error
  await expect(hero(page)).toContainText('Now at Belapur, on time');
  await setOffline(page, true);
  await minute(page, 2);
  await expect(hero(page)).toContainText('Now at Belapur'); // last report, still fresh
  await minute(page, 5);
  await expect(hero(page)).not.toContainText('Belapur');
  await screen(page, 'plan');
});

test('polling is polite', async ({ page }) => {
  await open(page, '7:17', { live: { 98029: { delay: 0, at: 'CBD BELAPUR' } } });
  const count = async () => (await log(page)).filter((x) => x[0] === 'http').length;
  expect(await count()).toBe(2); // the two trains of his plan
  await page.clock.runFor(55000);
  expect(await count()).toBe(2);
  await page.clock.runFor(6000);
  expect(await count()).toBe(4);
  await page.evaluate(() => { (window as unknown as { __http: number }).__http = 403; });
  await minute(page, 1);
  const stop = await count();
  await minute(page, 4);
  expect(await count()).toBe(stop); // refused: no more questions in this trip
  await event(page, 'resume');
  expect(await count()).toBe(stop);
});
