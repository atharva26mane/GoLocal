/** Leave, holidays, other office times, and what Android is told about them. */
import type { Page } from '@playwright/test';
import type { Days, WatchWeek } from '../src/core/index.ts';
import { back, big, btn, card, cards, expect, line, log, minute, open, openDays, screen, stored, test, until, words } from './helpers.ts';

const radio = (p: Page, n: RegExp) => p.getByRole('radio', { name: n });
const dayOf = async (p: Page, date: string) => (await stored<WatchWeek>(p, 'watch')).days.find((d) => d.date === date)!;

test('leave until a date: every working day is off, weekends stay free, undo and take away', async ({ page }) => {
  await open(page, '11:30');
  await openDays(page);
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
  await openDays(page);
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
  await expect(line(page, 'holiday')).toContainText('Friday is Christmas');
  await cards(page);
  await expect(card(page, 'holiday')).toContainText('Is your office closed?');
  await btn(page, 'Closed').click();
  await expect(line(page, 'holiday')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await stored(page, 'days')).toEqual({ '2026-12-25': { kind: 'holiday' } });
  expect((await dayOf(page, '2026-12-25')).on).toBe(false);
  await btn(page, 'Undo').click();
  await cards(page);
  await card(page, 'holiday').getByRole('button', { name: 'Open' }).click();
  await expect(line(page, 'holiday')).toHaveCount(0);
  expect(await stored(page, 'days')).toEqual({});
  expect(await stored(page, 'asked')).toEqual({ '2026-12-25': true });
  await page.reload();
  await expect(line(page, 'holiday')).toHaveCount(0);
  // On the day itself the app is on.
  await until(page, '7:12', '2026-12-25');
  await screen(page, 'leave');
  await big(page, 'LEAVE');
});

test('a closed holiday is off, and it starts again on Monday', async ({ page }) => {
  await open(page, '9:00', { storage: { days: { '2026-12-25': { kind: 'holiday' } } } }, '2026-12-25');
  await screen(page, 'off');
  await expect(words(page)).toContainText('Holiday, Christmas.');
  await expect(words(page)).toContainText('again by itself on Monday');
  await btn(page, 'Start today').click();
  await screen(page, 'choose'); // at 9:00 his usual train is gone
  expect(await stored(page, 'today')).toEqual({ date: '2026-12-25', mode: 'on' });
  // The calendar is the newer word for today.
  await openDays(page);
  await btn(page, /^Friday, 25 Dec/).click();
  await btn(page, 'Save').click();
  expect(await stored(page, 'today')).toBeNull();
});

test('another office time for one day: line the evening before, plan and alert of that day', async ({ page }) => {
  await open(page, '15:30');
  await openDays(page);
  await btn(page, /^Thursday, 24 Dec/).click();
  for (let i = 0; i < 6; i++) await btn(page, '5 min earlier').click();
  await expect(page.locator('.stepper output')).toHaveText('8:30');
  await expect(page.locator('.sheet .under')).toContainText('Usually 9:00. Leave home at 6:45 for the 6:58.');
  await btn(page, 'Save').click();
  expect(await stored(page, 'days')).toEqual({ '2026-12-24': { kind: 'work', officeBy: 510 } });
  await expect(page.locator('.day', { hasText: '8:30' })).toHaveCount(1);
  await back(page);
  await expect(words(page)).toContainText('Tomorrow: office by 8:30, leave home 6:45.');
  const d = await dayOf(page, '2026-12-24');
  expect(d).toMatchObject({ on: true, leaveAt: 405 });
  expect(d.legs[0]!.dep).toBe(418);
  await until(page, '6:30', '2026-12-24');
  await expect(words(page)).toContainText('Your 6:58 ');
  await until(page, '6:30', '2026-12-28');
  await expect(words(page)).toContainText('Your 7:23 ');
  await big(page, '7:10');
});

test('a Saturday in office works like a weekday, a day off can be started by hand', async ({ page }) => {
  await open(page, '11:30');
  await openDays(page);
  await btn(page, /^Saturday, 26 Dec, off/).click();
  await radio(page, /^Working day/).click();
  await btn(page, 'Save').click();
  await expect(btn(page, /^Saturday, 26 Dec, Working day/)).toBeVisible();
  await until(page, '7:15', '2026-12-26');
  await back(page);
  await screen(page, 'leave');
  expect((await dayOf(page, '2026-12-26')).on).toBe(true);
  await btn(page, 'Not today').click();
  await screen(page, 'off');
  expect(await stored(page, 'today')).toEqual({ date: '2026-12-26', mode: 'off' });
  await btn(page, 'Start today').click();
  expect(await stored(page, 'today')).toBeNull();
});

test('leave by, with one reminder', async ({ page }) => {
  await open(page, '17:35');
  const list = page.getByRole('region', { name: 'Leave by, for a seat' });
  await expect(list.getByRole('listitem').first()).toHaveText(/5:43Train 6:10, home 7:01/);
  await expect(list.getByRole('listitem').first().getByRole('button')).toHaveCount(0); // 8 min before: too late for a reminder
  await btn(page, /^Leave by 6:11/).click();
  expect(await stored(page, 'remind')).toEqual({ date: '2026-12-23', at: 1081, leaveBy: 1091, seatDep: 1114, home: 1166 });
  await expect(btn(page, /^Leave by 6:11/)).toContainText('Alert 6:01');
  await btn(page, /^Leave by 6:36/).click(); // only one
  await expect(list.locator('[aria-pressed=true]')).toHaveCount(1);
  expect(await stored(page, 'remind')).toMatchObject({ leaveBy: 1116 });
  await btn(page, /^Leave by 6:36/).click();
  expect(await stored(page, 'remind')).toBeNull();
  await btn(page, /^Leave by 6:11/).click();
  await btn(page, 'I’m leaving').click(); // on his way: no reminder any more
  expect(await stored(page, 'remind')).toBeNull();
  expect((await log(page)).filter((x) => x[0] === 'reminder').at(-1)).toEqual(['reminder', '']);
  await minute(page);
});
