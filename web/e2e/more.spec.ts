/** "More": map, trains, crowd and help lie behind every trip screen, and everything that is wrong has a way out there. */
import type { Page } from '@playwright/test';
import { atPlatform, back, big, btn, event, expect, go, log, minute, more, nothingCut, open, screen, sheet, stored, test, there, until, way, words } from './helpers.ts';
import { TOLD } from './trips.ts';
import type { Session, WatchWeek } from '../src/core/index.ts';

const DAY = '2026-12-24';
const exits = async (p: Page) => (await log(p)).filter((x) => x[0] === 'exit').length;
/** More opens on this screen with all four tabs, and Android's back closes it without leaving the screen. */
async function check(page: Page, name: string) {
  await screen(page, name);
  const was = await page.locator('.screen').getAttribute('data-screen');
  await more(page);
  for (const t of ['Trains', 'Crowd', 'Help', 'Map']) {
    await page.getByRole('tab', { name: t }).click();
    await expect(page.getByRole('tabpanel')).not.toBeEmpty();
    await nothingCut(page);
  }
  await back(page);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await page.locator('.screen').getAttribute('data-screen')).toBe(was);
}

test('More opens from every screen of the way to office, back closes it', async ({ page }) => {
  test.setTimeout(90000);
  await open(page, '7:18', {}, DAY);
  await check(page, 'leave');
  await btn(page, 'I left').click();
  await check(page, 'ways');
  await go(page, 'Via Panvel');
  await check(page, 'walk');
  await atPlatform(page);
  await check(page, 'wait');
  await until(page, '7:24', DAY);
  await check(page, 'unsure');
  await btn(page, 'Yes, I’m in it').click();
  await check(page, 'look');
  await btn(page, 'No, something else').click();
  await check(page, 'next');
  await btn(page, 'I got on').click();
  await check(page, 'platform');
  await btn(page, 'Skip').click();
  await check(page, 'ask');
  await btn(page, /^STANDING/).click();
  await check(page, 'bag');
  await btn(page, 'No').click();
  await check(page, 'stand');
  await until(page, '8:07', DAY);
  await btn(page, 'I got a seat').click();
  await check(page, 'seat');
  await btn(page, 'Right').click();
  await check(page, 'sit');
  await until(page, '8:29', DAY);
  await check(page, 'down');
  await btn(page, 'Could not').click();
  await check(page, 'stuck');
  await back(page);
  await screen(page, 'running'); // the main screen first
  expect(await exits(page)).toBe(0);
  await back(page);
  expect(await exits(page)).toBe(1);
});
test('More opens from ride, hop, choose and done too', async ({ page }) => {
  await open(page, '7:18', {}, DAY);
  await there(page, 'Via Nerul');
  await btn(page, 'I got on').click();
  await check(page, 'ride');
  await until(page, '7:51', DAY);
  await check(page, 'hop');
  await until(page, '8:29', DAY);
  await btn(page, 'I got down').click();
  await check(page, 'done');
});

test('an AC train: he gets another one, and it is never offered again', async ({ page }) => {
  await open(page, '7:18', {}, DAY);
  await btn(page, 'I left').click();
  await go(page, 'Via Panvel');
  const id = (await stored<Session>(page, 'session')).option!.legs[0]!.tripId;
  await more(page, 'Help');
  await btn(page, 'It is an AC train').click();
  await expect(sheet(page)).toContainText('A normal second class pass does not work in an AC train.');
  await btn(page, /^Find me another train/).click();
  await big(page, '7:32');
  expect(await stored(page, 'ac')).toEqual([id]);
  await btn(page, 'Undo').click();
  await big(page, '7:23');
  expect(await stored(page, 'ac') ?? []).toEqual([]);
  await more(page, 'Help');
  await btn(page, 'It is an AC train').click();
  await btn(page, /^Find me another train/).click();
  const never = async () => {
    expect(JSON.stringify((await stored<Session>(page, 'session')).option)).not.toContain(`"${id}"`);
    expect(JSON.stringify((await stored<WatchWeek>(page, 'watch')).days.map((d) => d.legs.map((l) => l.tripId)))).not.toContain(`"${id}"`);
  };
  await never();
  await page.reload();
  await until(page, '7:10', '2026-12-28'); // the next working day
  await screen(page, 'leave');
  await never();
  await btn(page, 'I left').click();
  await expect(way(page, 'Via Panvel')).not.toHaveAccessibleName(/7:23 from Khandeshwar/);
});

test('platform changed: the new number stands on the screen', async ({ page }) => {
  await open(page, '7:18', {}, DAY);
  await there(page);
  await expect(words(page)).toContainText(/Platform.1\./);
  await more(page, 'Help');
  await btn(page, 'Platform changed').click();
  await btn(page, 'Platform 2').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(words(page)).toContainText(/Platform.2( today)?\./);
  await btn(page, 'Undo').click();
  await expect(words(page)).toContainText(/Platform.1\./);
  // At Panvel the platform he names is kept for the next days.
  await until(page, '7:28', DAY);
  await btn(page, 'No, something else').click();
  await more(page, 'Help');
  await btn(page, 'Platform changed').click();
  await btn(page, 'Platform 3').click();
  await expect(words(page)).toContainText(/Platform.3( today)?\./);
  await btn(page, 'I got on').click();
  await screen(page, 'ask'); // known already, so it does not ask
});

test('he stays in, then the board changes: the question comes back', async ({ page }) => {
  await open(page, '7:30', {}, DAY);
  await btn(page, 'Yes, Thane. I stay in').click();
  await btn(page, /^SITTING/).click();
  await more(page, 'Help');
  await btn(page, 'The board changed').click();
  await screen(page, 'look');
  expect(await stored(page, 'learn')).toEqual({ PNVL: { same: 0, changed: 0 } });
  expect((await stored<Session>(page, 'session')).seat).toBeNull();
  await btn(page, 'No, something else').click();
  await screen(page, 'next');
});

test('his train ends early: a new plan from that station', async ({ page }) => {
  await open(page, '7:50', {}, DAY);
  await btn(page, 'Yes, I’m in it').click();
  await btn(page, 'Skip').click();
  await btn(page, /^STANDING/).click();
  await more(page, 'Help');
  await btn(page, 'It ends early').click();
  await expect(sheet(page)).toContainText('Where does the 7:43 to Thane end today?');
  await expect(sheet(page).getByRole('button', { name: 'Khandeshwar' })).toHaveCount(0); // that one is behind him
  await sheet(page).getByRole('button', { name: 'Nerul' }).click();
  await screen(page, 'wait');
  expect((await stored<Session>(page, 'session')).option!.legs[0]!.from).toBe('NEU');
  await expect(words(page)).toContainText('Nerul');
});

test('line stopped: cab, bus, tell someone, and only then an address is opened', async ({ page }) => {
  await open(page, '7:18', {}, DAY);
  await more(page, 'Help');
  await btn(page, 'Line stopped').click();
  await btn(page, /^Cab to office/).click();
  await btn(page, /^Bus to office/).click();
  const urls = (await log(page)).filter((x) => x[0] === 'openUrl').map((x) => x[1] as string);
  expect(urls).toHaveLength(2);
  expect(urls[0]).toContain('google.com/maps');
  expect(urls[1]).toContain('travelmode=transit');
  await btn(page, 'Tell office I’m late').click();
  await expect(page.getByLabel('Message')).toBeVisible();
  await back(page);
  await more(page, 'Help');
  await btn(page, 'Line status').click();
  await expect(page.getByRole('dialog', { name: 'Your lines now' })).toBeVisible();
});

test('Help leads to everything else, and back brings him to the trip', async ({ page }) => {
  await open(page, '7:18', {}, DAY);
  await btn(page, 'I left').click();
  await go(page, 'Via Panvel');
  for (const [name, view] of [['Platforms', 'platforms'], ['Days', 'days'], ['Trips', 'trips'], ['Settings', 'settings'], ['I’m in another train', 'aboard']] as const) {
    await more(page, 'Help');
    await sheet(page).getByRole('button', { name, exact: true }).click();
    await screen(page, view);
    await back(page);
    await screen(page, 'walk');
  }
  await more(page, 'Help');
  await btn(page, 'Tell someone').click();
  await expect(page.getByLabel('Message')).toBeVisible();
  await back(page);
  await more(page, 'Help');
  await btn(page, 'Not today').click();
  await screen(page, 'off');
  expect(await stored(page, 'today')).toEqual({ date: DAY, mode: 'off' });
});

test('alerts open the right place of More', async ({ page }) => {
  await open(page, '7:18', {}, DAY);
  await event(page, 'open', { screen: 'more-map' });
  await expect(page.getByRole('tab', { name: 'Map' })).toHaveAttribute('aria-selected', 'true');
  await event(page, 'open', { screen: 'more-trains' });
  await expect(page.getByRole('tab', { name: 'Trains' })).toHaveAttribute('aria-selected', 'true');
  await event(page, 'open', { screen: 'settings-alerts' });
  await screen(page, 'alerts');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await event(page, 'open', { screen: 'main' });
  await screen(page, 'leave');
});

test('his train stands on the map where it is, and moves with the report', async ({ page }) => {
  await open(page, '7:18', { live: { 98029: { delay: 0, at: 'KHARGHAR' } } }, DAY);
  await there(page);
  await more(page, 'Map');
  const place = () => sheet(page).locator('.mytrain').evaluate((e) => (e as unknown as SVGElement).style.transform);
  await expect(sheet(page)).toContainText('The 7:23 is at Kharghar, on time.');
  const was = await place();
  await page.evaluate(() => { (window as unknown as { __live: unknown }).__live = { 98029: { delay: 0, at: 'MANSAROVAR' } }; });
  await minute(page);
  await expect(sheet(page)).toContainText('The 7:23 is at Mansarovar, on time.');
  expect(await place()).not.toBe(was);
});

test('crowd: still learning, then minutes he stands and where seats come, never a guess', async ({ page }) => {
  await open(page, '7:18', { storage: { trips: TOLD.slice(0, 1) } }, DAY);
  await more(page, 'Crowd');
  await expect(sheet(page)).toContainText('Still learning, 1 of 3 trips.');
  await page.evaluate((t) => localStorage.setItem('gl:trips', t), JSON.stringify(TOLD));
  await page.reload();
  await more(page, 'Crowd');
  await expect(sheet(page)).toContainText(/You usually get a seat .*(Panvel|Turbhe)/);
  const row = sheet(page).getByRole('row', { name: /7:43/ });
  await expect(row).toBeVisible();
  await expect(sheet(page)).not.toContainText(/NaN|undefined/);
  await sheet(page).getByRole('button', { name: 'Going home' }).click();
  await expect(sheet(page)).toContainText('Nothing here yet.');
  await sheet(page).getByRole('button', { name: 'Seat chance and crowd record' }).click();
  await screen(page, 'crowd');
  await nothingCut(page);
});
