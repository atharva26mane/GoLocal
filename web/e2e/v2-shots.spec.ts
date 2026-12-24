/** Pictures of all screens that are new or changed in V2, into docs/built2. Also checks that nothing is cut off. */
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { event, minute, NEWS, nothingCut, open, screen, test, until, type Live, type Setup } from './helpers.ts';
import { TRIPS } from './trips.ts';

const DIR = new URL('../../docs/built2/', import.meta.url).pathname;
mkdirSync(DIR, { recursive: true });
const btn = (n: string | RegExp) => (p: Page) => p.getByRole('button', { name: n }).first().click();
const tab = (n: string) => (p: Page) => p.getByRole('navigation').getByRole('button', { name: n }).click();
const page = (n: RegExp) => async (p: Page) => { await tab('Settings')(p); await btn(n)(p); };
const days = async (p: Page) => { await p.locator('.brandbtn').click(); };
const all = (...f: ((p: Page) => Promise<unknown>)[]) => async (p: Page) => { for (const x of f) await x(p); };
const testRow = (n: RegExp) => all(page(/^Check the app/), btn(/^Try another time/), btn(n));
const tick = (p: Page) => p.clock.runFor(200);

export const NEAR: Live = Object.fromEntries(Array.from({ length: 80 }, (_, i) => [String(98001 + i), { delay: 1, at: 'NERUL' }]).filter(([id]) => id !== '98029'));
const MARKS = { days: { '2026-12-24': { kind: 'work', officeBy: 510 }, '2026-12-28': { kind: 'leave' }, '2026-12-29': { kind: 'leave' }, '2026-12-30': { kind: 'leave' }, '2026-12-31': { kind: 'leave' }, '2027-01-01': { kind: 'leave' }, '2026-12-25': { kind: 'holiday' }, '2027-01-09': { kind: 'work' } } };
const BLOCK = { title: 'Harbour line mega block on 23.12.2026', content: 'Mega block between Panvel and Vashi on the Harbour line on 23.12.2026 from 11.05 am to 4.05 pm. Trains between Panvel and Vashi are cancelled in this time.' };
const UPDATE = { available: true, versionCode: 9, versionName: '2.0.9', notes: ['The 7:43 shows its platform earlier', 'Calmer text when a train is late'], size: 3400000, error: null };
const W = (hm: string, why: string, net: number, ms: number) => ({ at: Date.parse(`2026-12-23T0${hm}:00+05:30`), why, net, ms });
const WAKES = [W('7:46', 'step', 0, 300), W('7:43', 'step', 0, 400), W('7:40', 'check', 1, 1900), W('7:35', 'check', 1, 2100), W('7:28', 'step', 0, 300), W('7:23', 'step', 0, 300), W('7:20', 'check', 2, 2600), W('7:10', 'leave', 0, 500), W('7:05', 'check', 3, 4100)];
const contacts = [{ id: 'office', name: 'Office', phone: '98200 00000' }, { id: 'friend', name: 'Rahul', phone: '+91 98200 00001' }];
const BACKUP = (o: object) => JSON.stringify({ app: 'GoLocal', v: 1, savedAt: '2026-12-20T14:00:00.000Z', settings: {}, trips: TRIPS, learn: {}, days: MARKS.days, contacts, asked: {}, ...o });

const TEN = Array.from({ length: 10 }, (_, i) => ({ ...TRIPS[1]!, id: `t${i}`, date: `2026-12-${String(22 - i).padStart(2, '0')}`, seat: i === 4 ? 'standing' : 'seat', delayMin: 3 }));
const HOME = TEN.slice(0, 5).map((t) => ({ ...TRIPS[0]!, id: 'h' + t.id, date: t.date }));

type Shot = { name: string; at: string; date?: string; o?: Setup; do?: (p: Page) => Promise<unknown>; view: string; small?: boolean };
const SHOTS: Shot[] = [
  { name: '40-days', at: '11:30', o: { storage: MARKS }, do: days, view: 'days', small: true },
  { name: '41-days-january', at: '11:30', o: { storage: MARKS }, do: all(days, btn('Next month')), view: 'days' },
  { name: '42-day-sheet', at: '11:30', do: all(days, btn(/^Thursday, 24 Dec/)), view: 'days', small: true },
  { name: '43-day-leave-until', at: '11:30', do: all(days, btn(/^Monday, 28 Dec/), (p) => p.getByRole('radio', { name: /^Leave/ }).click()), view: 'days' },
  { name: '44-day-weekend', at: '11:30', do: all(days, btn(/^Saturday, 26 Dec/), (p) => p.getByRole('radio', { name: /^Working day/ }).click()), view: 'days', small: true },
  { name: '45-holiday-question', at: '7:17', o: { fresh: true, live: { 98029: { delay: 0, at: 'CBD BELAPUR' } } }, view: 'plan', small: true },
  { name: '46-holiday-off', at: '9:00', date: '2026-12-25', o: { storage: { days: { '2026-12-25': { kind: 'holiday' } } } }, view: 'off' },
  { name: '47-tomorrow-line', at: '17:52', o: { storage: MARKS }, view: 'leave' },
  { name: '48-no-sign', at: '7:17', o: { live: NEAR, news: NEWS('4min late', '3min late') }, view: 'plan', small: true },
  { name: '49-other-trains', at: '7:17', o: { live: NEAR }, do: btn('Show other trains'), view: 'others', small: true },
  { name: '50-line-problem', at: '7:17', o: { news: NEWS('22min late', '18min late', '7:10 AM', BLOCK), live: { 98029: { delay: 0, at: 'CBD BELAPUR' } } }, view: 'plan', small: true },
  { name: '51-line-sheet', at: '7:17', o: { news: NEWS('22min late', '18min late', '7:10 AM', BLOCK) }, do: (p) => p.locator('.lineinfo').click(), view: 'plan', small: true },
  { name: '52-left-home', at: '7:12', view: 'plan', small: true },
  { name: '53-missed-question', at: '7:26', o: { storage: { settings: { location: 'open' } }, perms: { location: 'open' }, place: { ok: true, lat: 19.00735, lng: 73.09528, acc: 30, at: 0 } }, do: (p) => until(p, '7:27'), view: 'plan', small: true },
  { name: '54-live-broken', at: '7:17', o: { storage: { health: { lastOkDay: '2026-12-18', badDays: ['2026-12-21', '2026-12-22'] } } }, view: 'plan', small: true },
  { name: '55-pass-and-update', at: '7:17', o: { storage: { settings: { passUntil: '2026-12-25' } }, update: UPDATE }, do: tick, view: 'plan', small: true },
  { name: '56-pass-sheet', at: '7:17', o: { storage: { settings: { passUntil: '2026-12-25' } } }, do: btn('Renewed'), view: 'plan', small: true },
  { name: '57-update-sheet', at: '7:50', o: { update: UPDATE }, do: all(tick, btn('See'), async (p) => { await event(p, 'update', { progress: 42 }); }), view: 'train' },
  { name: '58-leave-by', at: '17:52', do: btn(/^Leave by 6:11/), view: 'leave', small: true },
  { name: '59-tell-late', at: '7:10', o: { live: { 98029: { delay: 15, at: 'BELAPUR' } }, storage: { contacts } }, do: btn('Tell someone'), view: 'choose', small: true },
  { name: '60-tell-friend', at: '7:50', do: all(btn('Tell someone'), btn('Friend')), view: 'train' },
  { name: '61-contact', at: '11:30', do: all(page(/^Messages/), btn(/^Office/)), view: 'messages' },
  { name: '62-your-trains', at: '11:30', o: { storage: { trips: [...TEN, ...HOME, TRIPS[2]!] } }, do: tab('Trips'), view: 'trips', small: true },
  { name: '63-seat-record', at: '7:28', o: { storage: { trips: TEN } }, do: btn(/^Somewhere else/), view: 'plan' },
  { name: '63-seat-record-early', at: '7:17', o: { storage: { trips: TEN } }, view: 'plan' },
  { name: '64-choose-record', at: '18:00', o: { storage: { trips: HOME } }, do: btn('I’m leaving'), view: 'pickhome', small: true },
  { name: '65-settings', at: '11:30', o: { storage: { ...MARKS, contacts, settings: { passUntil: '2027-01-31' } } }, do: tab('Settings'), view: 'settings', small: true },
  { name: '66-works', at: '11:30', do: page(/^When GoLocal works/), view: 'works', small: true },
  { name: '67-alerts', at: '11:30', do: page(/^Alerts/), view: 'alerts', small: true },
  { name: '68-location', at: '11:30', do: page(/^Location/), view: 'location', small: true },
  { name: '69-location-step2', at: '11:30', o: { storage: { settings: { location: 'always' } }, perms: { location: 'open' } }, do: page(/^Location/), view: 'location', small: true },
  { name: '70-rules', at: '11:30', do: page(/^My rules/), view: 'rules' },
  { name: '71-messages', at: '11:30', o: { storage: { contacts } }, do: page(/^Messages/), view: 'messages' },
  { name: '72-timetable', at: '11:30', do: page(/^Timetable/), view: 'timetable' },
  { name: '73-backup', at: '11:30', o: { storage: { trips: TRIPS } }, do: page(/^Backup/), view: 'backup' },
  { name: '74-restore', at: '11:30', o: { file: BACKUP({}) }, do: all(page(/^Backup/), btn(/^Bring back/), tick), view: 'backup', small: true },
  { name: '75-app-update', at: '11:30', o: { update: UPDATE }, do: all(tick, page(/^App update/)), view: 'update' },
  { name: '76-battery', at: '11:30', o: { storage: { wakes: WAKES } }, do: page(/^Battery/), view: 'battery', small: true },
  { name: '77-check', at: '11:30', do: page(/^Check the app/), view: 'check' },
  { name: '78-try-another-time', at: '11:30', do: all(page(/^Check the app/), btn(/^Try another time/)), view: 'test', small: true },
  { name: '79-test-last-call', at: '21:00', do: testRow(/^Last call/), view: 'plan', small: true },
  { name: '80-test-no-sign', at: '21:00', do: testRow(/^No sign/), view: 'plan' },
  { name: '81-test-line', at: '21:00', do: testRow(/^Problem on the line/), view: 'plan' },
  { name: '82-test-missed', at: '21:00', do: testRow(/^Did I miss it/), view: 'plan' },
  { name: '83-morning-other-time', at: '6:00', date: '2026-12-24', o: { storage: MARKS }, view: 'plan' },
  { name: '84-old-timetable', at: '7:50', o: { storage: { sync: { lastOkAt: Date.parse('2026-12-16T06:10:00+05:30') } } }, view: 'train' },
  { name: '85-both-cards', at: '7:17', o: { fresh: true, live: NEAR, perms: { notifications: false }, news: NEWS('22min late', '18min late', '7:10 AM', BLOCK) }, view: 'plan', small: true },
];
for (const x of SHOTS) test(`shot ${x.name}`, async ({ page: p }) => {
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await open(p, x.at, x.o, x.date);
  await x.do?.(p);
  await screen(p, x.view);
  await minute(p, 0.01);
  for (const theme of ['light', 'dark'] as const) {
    await p.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    await p.screenshot({ path: `${DIR}${x.name}-${theme}.png`, animations: 'disabled' });
    await nothingCut(p);
  }
  if (x.small) {
    await p.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
    await p.setViewportSize({ width: 360, height: 740 });
    await p.screenshot({ path: `${DIR}${x.name}-small.png`, animations: 'disabled' });
    await nothingCut(p);
    await p.addStyleTag({ content: 'html{font-size:130%}' });
    await p.screenshot({ path: `${DIR}${x.name}-bigtext.png`, animations: 'disabled' });
    await nothingCut(p);
  }
});
