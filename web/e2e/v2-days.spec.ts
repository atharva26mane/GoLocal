/** Leave, holidays, other office times, and what Android is told about them. */
import type { Page } from '@playwright/test';
import type { Days, WatchWeek } from '../src/core/index.ts';
import { event, expect, hero, log, minute, open, screen, stored, test, until } from './helpers.ts';

const btn = (p: Page, n: string | RegExp) => p.getByRole('button', { name: n }).first();
const radio = (p: Page, n: RegExp) => p.getByRole('radio', { name: n });
const dayOf = async (p: Page, date: string) => (await stored<WatchWeek>(p, 'watch')).days.find((d) => d.date === date)!;

test('leave until a date: every working day is off, weekends stay free, undo and take away', async ({ page }) => {
  await open(page, '11:30');
  await page.locator('.brandbtn').click();
  await screen(page, 'days');
  await expect(btn(page, /^Tuesday, 22 Dec/)).toBeDisabled(); // the past can not be changed
  await expect(page.locator('.day.today')).toHaveAccessibleName(/^Wednesday, 23 Dec, today/);
  await btn(page, /^Wednesday, 30 Dec/).click();
  await radio(page, /^Leave/).click();
  await page.getByLabel('Leave until').fill('2027-01-05');
  await btn(page, 'Save').click();
  await expect(page.locator('.snack')).toContainText('Leave until Tue 5 Jan');
  const want: Days = { '2026-12-30': { kind: 'leave' }, '2026-12-31': { kind: 'leave' }, '2027-01-01': { kind: 'leave' }, '2027-01-04': { kind: 'leave' }, '2027-01-05': { kind: 'leave' } };
  expect(await stored(page, 'days')).toEqual(want);
  expect((await dayOf(page, '2026-12-30')).on).toBe(false);
  expect((await dayOf(page, '2026-12-29')).on).toBe(true);
  await btn(page, 'Undo').click();
  expect(await stored(page, 'days')).toEqual({});
  await btn(page, /^Wednesday, 30 Dec/).click();
  await radio(page, /^Leave/).click();
  await page.getByLabel('Leave until').fill('2027-01-05');
  await btn(page, 'Save').click();
  await btn(page, 'Next month').click();
  await expect(page.locator('.calhead h2')).toHaveText('January 2027');
  await btn(page, /^Monday, 4 Jan, Leave/).click();
  await btn(page, /^Take away the whole leave, Wed 30 Dec to Tue 5 Jan/).click();
  expect(await stored(page, 'days')).toEqual({});
});

test('the calendar turns with a swipe and has an end', async ({ page }) => {
  await open(page, '11:30');
  await page.locator('.brandbtn').click();
  const swipe = (from: number, to: number) => page.locator('.cal').evaluate((e, [a, b]) => {
    const t = (x: number) => new Touch({ identifier: 1, target: e, clientX: x, clientY: 200 });
    e.dispatchEvent(new TouchEvent('touchstart', { touches: [t(a!)], changedTouches: [t(a!)], bubbles: true }));
    e.dispatchEvent(new TouchEvent('touchend', { touches: [], changedTouches: [t(b!)], bubbles: true }));
  }, [from, to]);
  await swipe(300, 100);
  await expect(page.locator('.calhead h2')).toHaveText('January 2027');
  await expect(page.locator('.cal-line')).toContainText('Republic Day');
  await swipe(100, 300);
  await expect(page.locator('.calhead h2')).toHaveText('December 2026');
  for (let i = 0; i < 18; i++) await btn(page, 'Next month').click();
  await expect(btn(page, 'Next month')).toBeDisabled();
});

test('Friday is Christmas: Closed switches that day off, Open keeps it', async ({ page }) => {
  await open(page, '7:17', { fresh: true });
  const card = page.locator('[data-card=holiday]');
  await expect(card).toContainText('Friday is Christmas');
  await expect(card).toContainText('Is your office closed?');
  await card.getByRole('button', { name: 'Closed' }).click();
  await expect(card).toHaveCount(0);
  expect(await stored(page, 'days')).toEqual({ '2026-12-25': { kind: 'holiday' } });
  expect((await dayOf(page, '2026-12-25')).on).toBe(false);
  await btn(page, 'Undo').click();
  await expect(card).toHaveCount(1);
  await card.getByRole('button', { name: 'Open' }).click();
  await expect(card).toHaveCount(0);
  expect(await stored(page, 'days')).toEqual({});
  expect(await stored(page, 'asked')).toEqual({ '2026-12-25': true });
  await page.reload();
  await expect(card).toHaveCount(0);
  // On the day itself the app is on.
  await until(page, '7:12', '2026-12-25');
  await screen(page, 'plan');
});

test('a closed holiday is off, and it starts again on Monday', async ({ page }) => {
  await open(page, '9:00', { storage: { days: { '2026-12-25': { kind: 'holiday' } } } }, '2026-12-25');
  await screen(page, 'off');
  await expect(page.locator('.offcard h1')).toHaveText('Holiday, Christmas');
  await expect(page.locator('.offcard p')).toContainText('again by itself on Monday');
  await btn(page, 'Start today’s schedule').click();
  await expect(page.getByRole('switch')).toHaveAttribute('aria-checked', 'true');
  expect(await stored(page, 'today')).toEqual({ date: '2026-12-25', mode: 'on' });
  // The calendar is the newer word for today.
  await page.locator('.brandbtn').click();
  await btn(page, /^Friday, 25 Dec/).click();
  await btn(page, 'Save').click();
  expect(await stored(page, 'today')).toBeNull();
});

test('another office time for one day: line the evening before, plan and alert of that day', async ({ page }) => {
  await open(page, '15:30');
  await page.locator('.brandbtn').click();
  await btn(page, /^Thursday, 24 Dec/).click();
  for (let i = 0; i < 6; i++) await btn(page, '5 min earlier').click();
  await expect(page.locator('.stepper output')).toHaveText('8:30');
  await expect(page.locator('.sheet .under')).toContainText('Usually 9:00. Leave home at 6:45 for the 6:58.');
  await btn(page, 'Save').click();
  expect(await stored(page, 'days')).toEqual({ '2026-12-24': { kind: 'work', officeBy: 510 } });
  await expect(page.locator('.day', { hasText: '8:30' })).toHaveCount(1);
  await event(page, 'back');
  await expect(page.locator('.dayline')).toHaveText('Tomorrow: reach office by 8:30, leave home 6:45');
  const d = await dayOf(page, '2026-12-24');
  expect(d).toMatchObject({ on: true, leaveAt: 405 });
  expect(d.legs[0]!.dep).toBe(418);
  await until(page, '6:30', '2026-12-24');
  await expect(hero(page).locator('.hero-time')).toHaveText('6:58');
  await expect(page.locator('.dayline')).toHaveText('Today: reach office by 8:30, leave home 6:45');
  await until(page, '6:30', '2026-12-28');
  await expect(hero(page).locator('.hero-time')).toHaveText('7:23');
});

test('a Saturday in office works like a weekday, a day off can be started by hand', async ({ page }) => {
  await open(page, '11:30');
  await page.locator('.brandbtn').click();
  await btn(page, /^Saturday, 26 Dec, off/).click();
  await radio(page, /^Working day/).click();
  await btn(page, 'Save').click();
  await expect(btn(page, /^Saturday, 26 Dec, Working day/)).toBeVisible();
  await until(page, '7:15', '2026-12-26');
  await event(page, 'back');
  await screen(page, 'plan');
  expect((await dayOf(page, '2026-12-26')).on).toBe(true);
  await page.getByRole('switch').click();
  await screen(page, 'off');
  expect(await stored(page, 'today')).toEqual({ date: '2026-12-26', mode: 'off' });
  await btn(page, 'Start today’s schedule').click();
  expect(await stored(page, 'today')).toBeNull();
});

test('leave by, with one reminder', async ({ page }) => {
  await open(page, '17:35');
  const row = page.locator('.card .line');
  await expect(row.first()).toHaveText(/5:43Train 6:10Home 7:01/);
  await expect(row.first()).toHaveJSProperty('tagName', 'SPAN'); // 8 min before: too late for a reminder
  await btn(page, /^Leave by 6:11/).click();
  expect(await stored(page, 'remind')).toEqual({ date: '2026-12-23', at: 1081, leaveBy: 1091, seatDep: 1114, home: 1166 });
  await expect(btn(page, /^Leave by 6:11/)).toContainText('Alert 6:01');
  await btn(page, /^Leave by 6:36/).click(); // only one
  await expect(page.locator('.line[aria-pressed=true]')).toHaveCount(1);
  expect(await stored(page, 'remind')).toMatchObject({ leaveBy: 1116 });
  await btn(page, /^Leave by 6:36/).click();
  expect(await stored(page, 'remind')).toBeNull();
  await btn(page, /^Leave by 6:11/).click();
  await btn(page, 'I’m leaving').click(); // on his way: no reminder any more
  expect(await stored(page, 'remind')).toBeNull();
  expect((await log(page)).filter((x) => x[0] === 'reminder').at(-1)).toEqual(['reminder', '']);
  await minute(page);
});
