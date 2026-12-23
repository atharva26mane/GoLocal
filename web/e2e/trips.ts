/** Six trips of the last days. */
const trip = (date: string, dir: 'office' | 'home', dep: number, from: string, reachedAt: number, delayMin: number, seat: 'seat' | 'standing' | null, kind = 'seat') =>
  ({ id: `${date}-${dir}`, date, dir, kind, trains: [{ tripId: 'x' + dep, dep: dep - 20, from: dir === 'office' ? 'KLMG' : 'DIGH' }, { tripId: 'y' + dep, dep, from }], mainDep: dep, mainFrom: from, reachedAt, delayMin, seat, sameTrain: 'same' });
export const TRIPS = [
  trip('2026-12-22', 'home', 1114, 'TNA', 1168, 2, 'seat'), trip('2026-12-22', 'office', 463, 'PNVL', 523, 2, 'seat'),
  trip('2026-12-21', 'home', 1095, 'DIGH', 1147, 6, 'standing', 'direct'), trip('2026-12-21', 'office', 463, 'PNVL', 521, 0, 'seat'),
  trip('2026-12-18', 'home', 1090, 'TNA', 1141, 0, 'seat'), trip('2026-12-18', 'office', 481, 'NEU', 519, 3, 'standing', 'nerul'),
];
