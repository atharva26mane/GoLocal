/** Six trips of the last days. */
const trip = (date: string, dir: 'office' | 'home', dep: number, from: string, reachedAt: number, delayMin: number, seat: 'seat' | 'standing' | null, kind = 'seat') =>
  ({ id: `${date}-${dir}`, date, dir, kind, trains: [{ tripId: 'x' + dep, dep: dep - 20, from: dir === 'office' ? 'KLMG' : 'DIGH' }, { tripId: 'y' + dep, dep, from }], mainDep: dep, mainFrom: from, reachedAt, delayMin, seat, sameTrain: 'same' });
export const TRIPS = [
  trip('2026-12-22', 'home', 1114, 'TNA', 1168, 2, 'seat'), trip('2026-12-22', 'office', 463, 'PNVL', 523, 2, 'seat'),
  trip('2026-12-21', 'home', 1095, 'DIGH', 1147, 6, 'standing', 'direct'), trip('2026-12-21', 'office', 463, 'PNVL', 521, 0, 'seat'),
  trip('2026-12-18', 'home', 1090, 'TNA', 1141, 0, 'seat'), trip('2026-12-18', 'office', 481, 'NEU', 519, 3, 'standing', 'nerul'),
];
/** Twelve mornings in the 7:43 with every answer he can give. */
export const TOLD = Array.from({ length: 12 }, (_, i) => ({
  ...TRIPS[1]!, id: `n${i}`, date: `2026-12-${String(22 - i).padStart(2, '0')}`, seat: i % 4 === 3 ? 'standing' : 'seat', stood: i % 4 === 3 ? 48 : i % 2 ? 0 : 32, seatAt: i % 2 ? 'PNVL' : 'TAPG',
  crowd: [{ at: 'PNVL', t: 463, level: 2 }, { at: 'BEPR', t: 478, level: 3 }, { at: 'NEU', t: 486, level: i % 3 ? 4 : 3 }, { at: 'AIRL', t: 508, level: 2 }], out: i % 3 ? 'easy' : 'push', pf: i % 2 ? '1' : '2', became: i % 3 ? { to: 'TNA', dep: 463 } : { to: 'GMN', dep: 459 },
}));
