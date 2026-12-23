import { describe, expect, it } from 'vitest';
import { fmt, liveTargets, matchStation, nextPollMs, parseHM, parseLive, startHome, startOffice, stationName } from './index.ts';
import type { LiveTrain } from './index.ts';
import { at, ctx, evalOf } from './testkit.ts';

const NOW = Date.parse('2026-12-23T04:36:00Z');
const body = (train: object, updatedAt: unknown = '2026-12-23T04:35:02.677Z') => JSON.stringify({ source: 'Mobond m-Tracker', updatedAt, trains: [train] });
const T = { id: '99026', line: 'trans', lastStop: 'KHARGHAR - BELPADA', status: 'At KHARGHAR', lat: null, lng: null, delayMinutes: 6, positionKind: 'at-station', nextStop: null, nextArrival: null };

describe('reading live answers', () => {
  it('a good report', () => {
    expect(parseLive('99026', 200, body(T), NOW)).toEqual({
      tripId: '99026', ok: true, http: 200, fetchedAt: NOW, updatedAt: Date.parse('2026-12-23T04:35:02.677Z'),
      status: 'At KHARGHAR', lastStop: 'KHAG', positionKind: 'at-station', delayMin: 6,
    });
  });
  it('other positions', () => {
    expect(parseLive('99026', 200, body({ ...T, status: 'Between MANKHURD - VASHI', lastStop: 'MANKHURD', positionKind: 'after-station' }), NOW)).toMatchObject({ ok: true, lastStop: 'MNKD' });
    expect(parseLive('99026', 200, body({ ...T, status: 'Arriving VASHI', lastStop: 'VASHI' }), NOW)).toMatchObject({ lastStop: 'VSH', status: 'Arriving VASHI' });
    expect(parseLive('99026', 200, body({ ...T, lastStop: 'SOMEWHERE' }), NOW)).toMatchObject({ ok: true, lastStop: null, delayMin: 6 });
  });
  it.each([
    ['fresh live update missing', 503, '{"message":"A fresh live update is unavailable from the provider."}', 'not-available'],
    ['the same with 200', 200, '{"message":"A fresh live update is unavailable from the provider."}', 'not-available'],
    ['no report', 404, '{"message":"The provider has no real-time report for this train."}', 'no-report'],
    ['no report as 400', 400, '{"message":"The provider has no real-time report for this train."}', 'no-report'],
    ['offline', 0, '', 'offline'],
    ['HTML page', 200, '<!doctype html><html><body>Just a moment...</body></html>', 'error'],
    ['empty', 200, '', 'error'], ['null', 200, 'null', 'error'], ['a list', 200, '[1,2]', 'error'], ['no trains field', 200, '{"ok":true}', 'error'],
    ['server error', 502, 'Bad gateway', 'error'], ['too many', 429, '{"message":"slow down"}', 'error'],
    ['bad request', 400, '{"message":"Invalid train"}', 'blocked'], ['401', 401, '', 'blocked'], ['403 page', 403, '<html>', 'blocked'],
    ['no trains', 200, '{"updatedAt":"2026-12-23T04:35:02.677Z","trains":[]}', 'no-report'],
    ['another train', 200, body({ ...T, id: '1' }), 'no-report'], ['broken train', 200, '{"updatedAt":"2026-12-23T04:35:02.677Z","trains":[null,5]}', 'no-report'],
  ])('%s', (_n, status, text, reason) => {
    expect(parseLive('99026', status, text, NOW)).toEqual({ tripId: '99026', ok: false, reason, http: status, fetchedAt: NOW });
  });
  it('old reports are stale, with or without a time', () => {
    expect(parseLive('99026', 200, body(T), NOW + 5 * 60000)).toMatchObject({ ok: false, reason: 'stale', delayMin: 6 });
    expect(parseLive('99026', 200, body(T), NOW + 4 * 60000)).toMatchObject({ ok: true });
    for (const bad of [null, 'yesterday', 12]) expect(parseLive('99026', 200, body(T, bad), NOW)).toMatchObject({ ok: false, reason: 'stale' });
  });
  it('strange delays', () => {
    const d = (delayMinutes: unknown) => parseLive('99026', 200, body({ ...T, delayMinutes }), NOW).delayMin;
    expect([d(-4), d(0), d('7'), d(3.6), d(null), d('x'), d(9999), d({})]).toEqual([0, 0, 7, 4, undefined, undefined, undefined, undefined]);
    expect(parseLive('99026', 200, body({ ...T, id: 99026 }), NOW).ok).toBe(true);
  });
});

describe('asking politely', () => {
  const r = (reason?: LiveTrain['reason'], http = 200): LiveTrain => ({ tripId: '1', ok: !reason, reason, fetchedAt: 0, http });
  it('waits', () => {
    expect(nextPollMs([])).toBe(60000);
    expect(nextPollMs([r(), r('no-report'), r('not-available', 503), r('stale')])).toBe(60000);
    expect(nextPollMs([r(), r('error', 502)])).toBe(30000);
    expect(nextPollMs([r('offline', 0)])).toBe(30000);
    expect(nextPollMs([r('offline', 0), r('error', 429)])).toBe(120000);
    expect(nextPollMs([r(), r('blocked', 403), r('error', 429)])).toBeNull();
    expect(nextPollMs([undefined, null])).toBe(60000);
  });
  it('asks only for trains he still needs', () => {
    const s = startOffice(ctx(at('6:50')));
    const ids = (hm: string) => { const c = ctx(at(hm)); return liveTargets(s, s.option, evalOf(s, c), c.now).map((x) => x.tripId); };
    expect(ids('5:00')).toEqual([]);
    expect(ids('7:15')).toEqual(['98029', '99018']);
    expect(ids('7:28')).toEqual(['98029', '99018']);
    expect(ids('7:29')).toEqual(['99018']);
    expect(ids('8:32')).toEqual([]);
    expect(liveTargets(s, s.option, null, at('7:15'))).toEqual([{ tripId: '98029', line: 'harbour' }, { tripId: '99018', line: 'trans' }]);
    expect(liveTargets(startHome(ctx(at('18:00'))), null, null, at('18:00'))).toEqual([]);
    expect(liveTargets({ ...s, done: true }, s.option, null, at('7:15'))).toEqual([]);
  });
});

describe('names and times', () => {
  it('station names', () => {
    expect(['DIGH', 'BEPR', 'SWDV', 'KPHN', 'TNA', 'TAPG', 'ZZZ'].map(stationName)).toEqual(['Digha Gaon', 'Belapur', 'Seawoods', 'Koparkhairane', 'Thane', 'Turbhe', 'ZZZ']);
  });
  it('live names', () => {
    const want: Record<string, string | null> = {
      'KHARGHAR - BELPADA': 'KHAG', 'CBD BELAPUR': 'BEPR', 'BELAPUR CBD': 'BEPR', 'SEAWOODS DARAVE - KARAVE': 'SWDV', 'KOPAR KHAIRNE': 'KPHN', 'JUI NAGAR': 'JNJ', TURBHE: 'TAPG',
      'DIGHA GAON': 'DIGH', 'DIGHE': 'DIGH', Thane: 'TNA', PANVEL: 'PNVL', KHANDESHWAR: 'KLMG', MANSAROVAR: 'MANR', RABALE: 'RABE', AIROLI: 'AIRL', GHANSOLI: 'GNSL', NERUL: 'NEU',
      'Between MANKHURD - VASHI': 'MNKD', 'Arriving VASHI': 'VSH', 'TILAK NAGAR': 'TKNG', 'CSMT': 'CSMT', KLMG: 'KLMG', '': null, 'KALYAN': null,
    };
    for (const [text, code] of Object.entries(want)) expect([text, matchStation(text)]).toEqual([text, code]);
    expect(matchStation(null as unknown as string)).toBeNull();
  });
  it('times', () => {
    expect([443, 0, 720, 1085, 1445, 599.6, -5].map(fmt)).toEqual(['7:23', '12:00', '12:00', '6:05', '12:05', '10:00', '11:55']);
    expect(fmt(NaN)).toBe('');
    expect(['7:10', '18:05', ' 9:00 ', '24:00', '7:60', 'x', ''].map(parseHM)).toEqual([430, 1085, 540, null, null, null, null]);
  });
});
