/** The trip itself: only his own train while he waits, the change, the seat, and what happens when he can not get down. */
import type { Page } from '@playwright/test';
import { atPlatform, back, big, btn, expect, go, minute, nothingCut, open, screen, setLive, stored, test, there, tab, until, words } from './helpers.ts';
import { TOLD, TRIPS } from './trips.ts';
import type { Session, TripRecord, WatchWeek } from '../src/core/index.ts';

const DAY = '2026-12-24', session = (p: Page) => stored<Session>(p, 'session'), trips = (p: Page) => stored<TripRecord[]>(p, 'trips');
/** He sits or stands in the 7:43. */
async function in743(page: Page, how: RegExp, o = {}) {
  await open(page, '7:41', o, DAY);
  await btn(page, 'No, something else').click();
  await btn(page, 'I got on').click();
  await btn(page, 'Skip').click();
  await btn(page, how).click();
}
async function in615(page: Page, how: RegExp, o = {}) {
  await open(page, '18:05', o, DAY);
  await btn(page, 'I’m at Digha Gaon').click();
  await go(page, 'Direct');
  await atPlatform(page);
  await until(page, '18:15', DAY);
  await btn(page, 'I got on').click();
  await btn(page, how).click();
}

test('the wait screen shows only his own train, where it is and when it comes', async ({ page }) => {
  await open(page, '7:16', { live: { 98029: { delay: 2, at: 'KHARGHAR' }, 98031: { delay: 1, at: 'NERUL' } } }, DAY);
  await there(page);
  await big(page, '7:23');
  await expect(words(page)).toContainText('comes 7:25, 2 min late');
  const line = page.getByRole('img', { name: /^Your train is/ });
  await expect(line).toHaveAccessibleName('Your train is 2 stations away');
  // No other time stands there, except the second 7:23 with its warning.
  const times = async () => (await words(page).innerText()).replace(/7\n:\n2\n3/, '7:23').match(/\d{1,2}:\d\d/g);
  expect([...new Set(await times())].sort()).toEqual(['7:16', '7:23', '7:25']);
  await expect(words(page)).toContainText(/The other 7:23, on platform.2, is not yours\./);
  await setLive(page, { 98029: { delay: 2, at: 'MANSAROVAR' } });
  await minute(page);
  await expect(line).toHaveAccessibleName('Your train is 1 station away');
  await setLive(page, {});
  await minute(page, 7);
});

test('without a report the train line says that it goes by the clock', async ({ page }) => {
  await open(page, '7:16', {}, DAY);
  await there(page);
  await expect(page.getByRole('img', { name: /^Your train is/ })).toHaveAccessibleName(/by the clock$/);
  await expect(words(page)).toContainText('By the clock, no live report');
  await expect(words(page)).toContainText('by the timetable');
});

test('No, something else: the next train counts down, the platform is asked after "I got on", once', async ({ page }) => {
  await open(page, '7:28', { live: { 99018: { delay: 3, at: 'PANVEL' } } }, DAY);
  await screen(page, 'look');
  await expect(words(page)).toContainText('Does the board say Thane?');
  await btn(page, 'No, something else').click();
  await screen(page, 'next');
  await big(page, '7:43');
  await until(page, '7:34', DAY);
  await expect(words(page)).toContainText(/12.min left, 3.min late/);
  await until(page, '7:46', DAY);
  await expect(words(page)).toContainText('leaving now');
  await btn(page, 'I got on').click();
  await screen(page, 'platform');
  await expect(page.getByRole('group', { name: 'Platform' }).getByRole('button')).toHaveText(['1', '2', '3', '4']);
  await btn(page, /^4$/).click();
  await screen(page, 'ask');
  expect(await session(page)).toMatchObject({ pf: '4', sameTrain: 'changed' });
  await page.reload();
  await screen(page, 'ask'); // never a second time
});

test('standing, bag, then a seat at another station than the clock says', async ({ page }) => {
  await in743(page, /^STANDING/);
  await screen(page, 'bag');
  await btn(page, 'Yes, on the rack').click();
  await expect(words(page)).toContainText('Quiet now until Digha Gaon, 8:31');
  expect((await stored<WatchWeek>(page, 'watch')).days[0]!.down).toMatchObject({ station: 'DIGH', bag: true });
  await until(page, '8:12', DAY);
  await expect(words(page)).toContainText('Next is Turbhe, 8:15');
  await btn(page, 'I got a seat').click();
  await screen(page, 'seat');
  await expect(page.getByRole('group', { name: 'Station' }).getByRole('button')).toHaveText(['Nerul', 'Juinagar', 'Turbhe']);
  await expect(btn(page, 'Juinagar')).toHaveAttribute('aria-pressed', 'true');
  await btn(page, 'Other station').click();
  await big(page, 'Where did you get the seat?');
  await expect(page.getByRole('list', { name: 'Stations' }).getByRole('button')).toHaveCount(13); // every stop before his own
  await nothingCut(page);
  await btn(page, /^Kharghar/).click();
  await btn(page, 'Save').click();
  await screen(page, 'sit');
  await expect(words(page)).toContainText('Stood 11 min');
  expect(await session(page)).toMatchObject({ seat: 'seat', seatAt: 'KHAG', bag: { trip: '99018', up: true } });
  // He sits, and the bag still lies up there.
  await expect(btn(page, /^Bag is on the rack/)).toHaveAttribute('aria-pressed', 'true');
  await until(page, '8:26', DAY);
  await expect(btn(page, /^Take your bag from the rack/)).toBeVisible();
  await until(page, '8:29', DAY);
  await expect(words(page)).toContainText('Take your bag from the rack');
});

test('sitting: it stays quiet until his stop is next', async ({ page }) => {
  await in743(page, /^SITTING/);
  await screen(page, 'sit');
  await expect(words(page)).toContainText('Sat all the way');
  await expect(words(page)).toContainText('Get down at Digha Gaon, 8:31.');
  await btn(page, 'Some').click();
  await until(page, '8:28', DAY);
  await screen(page, 'sit');
  await until(page, '8:29', DAY);
  await screen(page, 'down'); // his stop is next
  await expect(words(page)).not.toContainText('bag');
});

test('SEAT! closes after two stops when he does not look', async ({ page }) => {
  await in743(page, /^STANDING/);
  await btn(page, 'No').click();
  await until(page, '8:07', DAY);
  await btn(page, 'I got a seat').click();
  await screen(page, 'seat');
  await until(page, '8:20', DAY);
  await screen(page, 'sit');
  expect(await session(page)).toMatchObject({ seatAt: 'NEU' });
});

test('one stop before the place where he usually gets a seat it says so, once', async ({ page }) => {
  await in743(page, /^STANDING/, { storage: { trips: TOLD.map((t) => ({ ...t, seat: 'seat', seatAt: 'TAPG', stood: 32 })) } });
  await btn(page, 'No').click();
  await until(page, '8:10', DAY);
  await screen(page, 'stand');
  await until(page, '8:12', DAY);
  await screen(page, 'near');
  await big(page, 'Turbhe');
  await expect(words(page)).toContainText('You got a seat here on 12 of 12 trips.');
  await btn(page, 'Not yet').click();
  await expect(words(page)).toContainText('STAND INSIDE');
  await until(page, '8:16', DAY);
  await screen(page, 'stand');
});

/** The record of a trip on which he missed his stop. */
const missedStop = async (page: Page) => (await trips(page)).filter((t) => t.date === DAY);
test('morning: could not get down at Digha Gaon, back from Thane, in office 8:56', async ({ page }) => {
  await in743(page, /^STANDING/);
  await btn(page, 'No').click();
  await until(page, '8:30', DAY);
  await btn(page, 'Could not').click();
  await screen(page, 'stuck');
  await expect(words(page)).toContainText('Thane is next, 8:36. Everybody gets down there.');
  await expect(words(page)).toContainText('8:41Thane to Digha Gaon, 8:46');
  await expect(words(page)).toContainText('8:56Office, 4 min early');
  await btn(page, 'Tell office').click();
  await expect(page.getByLabel('Message')).toHaveValue(/8:56/);
  await back(page);
  await until(page, '8:36', DAY);
  await btn(page, 'I’m out at Thane').click();
  await big(page, '8:41');
  await expect(words(page)).toContainText('Get down at Digha Gaon, 8:46.');
  await until(page, '8:41', DAY);
  await btn(page, 'I got on').click();
  await until(page, '8:46', DAY);
  await screen(page, 'down');
  await btn(page, 'I got down').click();
  await expect(words(page)).toContainText('Even after missing your stop.');
  await btn(page, 'Yes, earlier').click();
  expect((await stored<{ downLead: { office: number } }>(page, 'settings')).downLead.office).toBeGreaterThan(2);
  expect((await stored<WatchWeek>(page, 'watch')).downLead!.office).toBeGreaterThan(2);
  await until(page, '8:57', DAY);
  await screen(page, 'reached');
  const [t, ...more] = await missedStop(page);
  expect(more).toEqual([]);
  expect(t).toMatchObject({ dir: 'office', mainDep: 463, mainFrom: 'PNVL', overshot: 'DIGH', out: 'stuck', reachedAt: 536 });
});

test('evening: could not get down at Khandeshwar, back from Panvel, saved once', async ({ page }) => {
  await in615(page, /^SITTING/);
  await until(page, '18:54', DAY);
  await btn(page, 'Could not').click();
  await expect(words(page)).toContainText('Panvel is next, 7:01. Everybody gets down there.');
  await expect(words(page)).toContainText('7:09Panvel to Khandeshwar, 7:14');
  await expect(words(page)).toContainText('+18min later than planned');
  await page.reload();
  await screen(page, 'stuck');
  await until(page, '19:01', DAY);
  await btn(page, 'I’m out at Panvel').click();
  await big(page, '7:09');
  await until(page, '19:09', DAY);
  await btn(page, 'I got on').click();
  await until(page, '19:14', DAY);
  await btn(page, 'I got down').click();
  await btn(page, 'No').click();
  await expect(words(page)).not.toContainText('Did you get a seat?'); // he said SITTING in the 6:15
  await big(page, 'Where did many people get down?');
  await btn(page, /^Nerul/).click();
  await btn(page, 'Save 1').click();
  await until(page, '19:20', DAY);
  await screen(page, 'reached');
  const [t, ...rest] = await missedStop(page);
  expect(rest).toEqual([]);
  expect(t).toMatchObject({ dir: 'home', mainDep: 1095, mainFrom: 'DIGH', overshot: 'KLMG', out: 'stuck', seat: 'seat', reachedAt: 1159, downs: ['NEU'] });
  await btn(page, 'OK').click();
  await tab(page, 'Trips');
  await expect(page.locator('.trip')).toContainText('missed the stop');
});

test('at the change he can not get down either: on to Juinagar and from there', async ({ page }) => {
  await open(page, '7:18', {}, DAY);
  await there(page, 'Via Nerul');
  await until(page, '7:36', DAY);
  await btn(page, 'I got on').click();
  await until(page, '7:53', DAY);
  await btn(page, 'Could not').click();
  await expect(words(page)).toContainText('Juinagar is next, 7:56. Go to the door now.');
  await expect(words(page)).toContainText(/8:06.*8:26/);
  await btn(page, 'I’m out at Juinagar').click();
  await big(page, '8:06');
});

test('after the trip: the list has every stop of his train, more than one can be marked, or none', async ({ page }) => {
  await in615(page, /^SITTING/, { storage: { trips: TRIPS } });
  await until(page, '18:56', DAY);
  await btn(page, 'I got down').click();
  await btn(page, 'Easy').click();
  await big(page, 'Where did many people get down?');
  const list = page.getByRole('list', { name: 'Stations' }).getByRole('button');
  await expect(list).toHaveCount(11); // Airoli to Mansarovar
  await expect(list.first()).toContainText('Airoli');
  await expect(list.last()).toContainText('Mansarovar');
  await nothingCut(page);
  await btn(page, /^Ghansoli/).click();
  await btn(page, /^Turbhe/).click();
  await btn(page, /^Ghansoli/).click();
  await btn(page, /^Kharghar/).click();
  await btn(page, 'Save 2').click();
  await expect(words(page)).not.toContainText('Where did many');
  await btn(page, 'I’m home').click();
  await screen(page, 'reached');
  const [t] = await trips(page);
  expect(t).toMatchObject({ dir: 'home', out: 'easy' });
  expect([...t!.downs!].sort()).toEqual(['KHAG', 'TAPG']);
});
