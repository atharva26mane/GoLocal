/** The two Node scripts, with a pretended network. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { HAND, rawFile } from './testkit.ts';

const path = (name: string) => fileURLToPath(new URL(`../../../tools/${name}`, import.meta.url));
const load = (name: string): Promise<any> => import(/* @vite-ignore */ path(name));
const answer = (body: string, status = 200, headers = {}) => async () => new Response(body, { status, headers });

describe('fetch-timetable.mjs', () => {
  const run = async (fetchImpl: unknown) => {
    const file = join(mkdtempSync(join(tmpdir(), 'golocal-')), 'seed.json'), log: string[] = [];
    writeFileSync(file, JSON.stringify(HAND));
    const ok = await (await load('fetch-timetable.mjs')).fetchTimetable({ fetchImpl, file, nowMs: Date.parse('2026-12-24T01:00:00Z'), log: (x: string) => log.push(x) });
    return { ok, saved: JSON.parse(readFileSync(file, 'utf8')), text: log.join('\n') };
  };
  it('saves the new timetable', async () => {
    const r = await run(answer(JSON.stringify(rawFile()), 200, { etag: '"e1"' }));
    expect(r.ok).toBe(true);
    expect(r.saved).toMatchObject({ v: 1, source: 'web', etag: '"e1"', fetchedAt: '2026-12-24T01:00:00.000Z' });
    expect(r.text).toContain('Usual plan: 7:23 KLMG (98029), 7:43 PNVL (99018), office 8:41.');
  });
  it.each([
    ['refused', answer('no', 403)], ['HTML', answer('<html></html>')], ['too small', answer('[]')], ['offline', async () => { throw new TypeError('fetch failed'); }],
  ])('keeps the old one: %s', async (_n, f) => {
    const r = await run(f);
    expect(r.ok).toBe(false);
    expect(r.saved).toEqual(HAND);
    expect(r.text).toContain('NOT updated');
  });
});

describe('live-check.mjs', () => {
  const NOW = Date.parse('2026-12-24T02:30:00Z'); // 8:00 in India
  const run = async (fetchImpl: unknown, more = {}) => {
    const log: string[] = [];
    const r = await (await load('live-check.mjs')).liveCheck({ n: 5, tt: HAND, nowMs: NOW, fetchImpl, gapMs: 0, log: (x: string) => log.push(x), ...more });
    return { ...r, text: log.join('\n') };
  };
  const report = async (url: string) => {
    const q = new URL(url).searchParams;
    return new Response(JSON.stringify({ updatedAt: '2026-12-24T02:29:00Z', trains: [{ id: q.get('train'), line: q.get('line'), lastStop: 'NERUL', status: 'At NERUL', delayMinutes: 3, positionKind: 'at-station' }] }));
  };
  it('prints a table of running trains', async () => {
    const r = await run(report);
    expect(r.code).toBe(0);
    expect(r.rows).toHaveLength(5);
    expect(r.text).toMatch(/India time 2026-12-24 8:00 am/);
    expect(r.text).toMatch(/At NERUL\s+3 min\s+Nerul, stop \d+ of \d+/);
    expect(r.text).toContain('5 of 5 trains have a fresh live report.');
  });
  it('fails only when nothing answers', async () => {
    const down = async () => { throw new TypeError('fetch failed'); };
    expect((await run(down)).code).toBe(1);
    let i = 0;
    expect((await run((u: string) => (i++ ? down() : report(u)))).code).toBe(0);
    const refused = await run(answer('<html>', 403));
    expect(refused).toMatchObject({ code: 0 });
    expect(refused.rows).toHaveLength(1);
    expect((await run(answer('{"message":"The provider has no real-time report for this train."}', 404))).text).toContain('no-report');
  });
  it('at night there is nothing to check', async () => { expect(await run(report, { nowMs: Date.parse('2026-12-24T21:00:00Z') })).toMatchObject({ code: 0, rows: [] }); });
});

it('plain Node can run the core and both scripts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'golocal-')), mock = join(dir, 'mock.mjs');
  writeFileSync(mock, "globalThis.fetch = async () => new Response('no', { status: 403 });");
  const node = (name: string) => execFileSync(process.execPath, ['--experimental-strip-types', '--no-warnings', '--import', mock, path(name)], { encoding: 'utf8' });
  const seed = fileURLToPath(new URL('./seed.json', import.meta.url)), before = readFileSync(seed, 'utf8');
  expect(node('fetch-timetable.mjs')).toContain('the site answered 403. The old one stays');
  expect(readFileSync(seed, 'utf8')).toBe(before);
  expect(node('live-check.mjs')).toMatch(/The site refused \(403\)|Nothing to check now/);
}, 20000);
