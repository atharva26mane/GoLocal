/** Pictures of the trip step by step, and of the crowd pages (docs/built2). Also checks that nothing is cut off. */
import type { Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { nothingCut, open, screen, test, minute, until, type Setup } from './helpers.ts';
import { TRIPS } from './trips.ts';

const DIR = new URL('../../docs/built2/', import.meta.url).pathname;
mkdirSync(DIR, { recursive: true });
const btn = (n: string | RegExp) => (p: Page) => p.getByRole('button', { name: n }).first().click();
const all = (...f: ((p: Page) => Promise<unknown>)[]) => async (p: Page) => { for (const x of f) await x(p); };
const to = (hm: string) => (p: Page) => until(p, hm);
const LIVE = (at: string, delay = 2, next?: string): Setup => ({ live: { 98029: { delay, at, ...(next ? { next } : {}) } } });
export const TOLD = Array.from({ length: 12 }, (_, i) => ({
  ...TRIPS[1]!, id: `n${i}`, date: `2026-12-${String(22 - i).padStart(2, '0')}`, seat: i % 4 === 3 ? 'standing' : 'seat', stood: i % 4 === 3 ? 48 : i % 2 ? 0 : 32, seatAt: i % 2 ? 'PNVL' : 'TAPG',
  crowd: [{ at: 'PNVL', t: 463, level: 2 }, { at: 'BEPR', t: 478, level: 3 }, { at: 'NEU', t: 486, level: i % 3 ? 4 : 3 }, { at: 'AIRL', t: 508, level: 2 }], out: i % 3 ? 'easy' : 'push', pf: i % 2 ? '1' : '2', became: i % 3 ? { to: 'TNA', dep: 463 } : { to: 'GMN', dep: 459 },
}));
const SHOTS: { name: string; at: string; date?: string; o?: Setup; do?: (p: Page) => Promise<unknown>; view: string }[] = [
  { name: '90-leave', at: '7:08', o: LIVE('SANPADA', 0), view: 'plan' },
  { name: '91-walk', at: '7:11', o: LIVE('BELAPUR'), do: btn('Yes, I left'), view: 'plan' },
  { name: '92-station', at: '7:16', o: LIVE('MANSAROVAR'), do: all(btn('Yes, I left'), to('7:21'), btn('I reached the station')), view: 'plan' },
  { name: '93-first-train', at: '7:22', o: LIVE('KHANDESHWAR', 0, 'PANVEL'), do: all(to('7:24'), btn('I got on')), view: 'plan' },
  { name: '94-where', at: '7:29', date: '2026-12-25', view: 'plan' },
  { name: '95-goregaon', at: '7:29', date: '2026-12-25', do: btn(/^Goregaon/), view: 'plan' },
  { name: '96-platform-3', at: '7:29', do: all(btn(/^Goregaon/), (p) => p.getByRole('group', { name: 'Platform' }).getByText('3').click()), view: 'plan' },
  { name: '97-stay', at: '7:29', do: btn(/^Thane/), view: 'plan' },
  { name: '98-standing', at: '8:07', do: all(btn('I got on'), btn('Standing'), btn(/Packed/)), view: 'train' },
  { name: '99-getting-down', at: '8:07', do: all(btn('I got on'), btn('Standing'), to('8:15'), btn('I got a seat now'), to('8:32')), view: 'plan' },
  { name: 'a0-walk-office', at: '8:32', do: btn(/^Had to push/), view: 'plan' },
  { name: 'a1-crowd', at: '6:50', date: '2026-12-24', o: { storage: { trips: TOLD } }, do: btn('Which train has a seat?'), view: 'crowd' },
  { name: 'a2-crowd-empty', at: '6:50', do: btn('Which train has a seat?'), view: 'crowd' },
  { name: 'a3-trip', at: '11:30', o: { storage: { trips: TOLD } }, do: all(btn('Trips'), btn(/^7:43 from Panvel/)), view: 'trips' },
  { name: 'a4-leave-known', at: '7:08', date: '2026-12-24', o: { storage: { trips: TOLD } }, view: 'plan' },
  { name: 'a5-thane', at: '18:00', do: all(btn('I’m leaving'), btn('Take the 6:19'), to('18:26')), view: 'plan' },
  { name: 'a6-home-walk', at: '18:00', do: all(btn('I’m leaving'), btn('Take the 6:19')), view: 'plan' },
];
for (const x of SHOTS) test(`shot ${x.name}`, async ({ page: p }) => {
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await open(p, x.at, x.o, x.date);
  await x.do?.(p);
  await screen(p, x.view);
  await minute(p, 0.01);
  for (const [n, w, h, big, dark] of [['light', 390, 844, 0, 0], ['dark', 390, 844, 0, 1], ['long', 390, 1500, 0, 0], ['small', 360, 740, 0, 0], ['bigtext', 360, 740, 1, 0]] as const) {
    await p.emulateMedia({ colorScheme: dark ? 'dark' : 'light', reducedMotion: 'reduce' });
    await p.setViewportSize({ width: w, height: h });
    if (big) await p.addStyleTag({ content: 'html{font-size:130%}' });
    await p.screenshot({ path: `${DIR}${x.name}-${n}.png`, animations: 'disabled' });
    await nothingCut(p);
  }
});
