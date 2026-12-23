/** Answers copied from m-indicator.online on 23 Dec 2026, 11:27, for random running trains. */
import { describe, expect, it } from 'vitest';
import { parseLive } from './index.ts';
const T = Date.parse('2026-12-23T05:57:40Z');
const real = (id: string, line: string, lastStop: string, status: string, delay: number, kind: string, at: string) =>
  [id, JSON.stringify({ source: 'Mobond m-Tracker', updatedAt: at, trains: [{ id, line, lastStop, status, lat: null, lng: null, delayMinutes: delay, positionKind: kind, nextStop: null, nextArrival: null }] })] as const;
describe('real live answers', () => {
  it.each([
    [...real('99030', 'trans', 'RABALE', 'Between RABALE - AIROLI', 4, 'after-station', '2026-12-23T05:57:21.535Z'), 'RABE', 4],
    [...real('99032', 'trans', 'NERUL', 'Arriving JUINAGAR', -1, 'after-station', '2026-12-23T05:57:09.239Z'), 'NEU', 0],
    [...real('98082', 'harbour', 'NERUL', 'At station', -1, 'at-station', '2026-12-23T05:56:56.405Z'), 'NEU', 0],
    [...real('98084', 'harbour', 'KHARGHAR - BELPADA', 'Arriving BELAPUR', 4, 'after-station', '2026-12-23T05:57:18.258Z'), 'KHAG', 4],
    [...real('98079', 'harbour', 'KHARGHAR - BELPADA', 'At KHARGHAR', 26, 'at-station', '2026-12-23T05:57:21.021Z'), 'KHAG', 26],
    [...real('98081', 'harbour', 'KHARGHAR - BELPADA', 'At KHARGHAR', 15, 'at-station', '2026-12-23T05:57:15.900Z'), 'KHAG', 15],
  ])('%s', (id, body, stop, delay) => {
    expect(parseLive(id, 200, body, T)).toMatchObject({ ok: true, lastStop: stop, delayMin: delay });
  });
  it.each(['A fresh live update is unavailable from the provider.', 'The provider has no real-time report for this train.'])('%s', (message) => {
    for (const status of [200, 404, 502, 503]) expect(parseLive('98029', status, JSON.stringify({ message }), T).ok).toBe(false);
  });
});
