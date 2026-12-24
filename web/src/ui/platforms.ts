/** The five stations of his way. Numbers come from the timetable when it has them, these are the usual ones. */
import type { Leg, StationCode } from '../core/index.ts';

export interface Pf { no: string; to: string; way: 'left' | 'right'; note: string }
export const PLACES: { code: StationCode; pf: Pf[]; tip: string }[] = [
  { code: 'KLMG', pf: [{ no: '1', to: 'Panvel', way: 'left', note: 'Going to Panvel' }, { no: '2', to: 'Thane and CSMT', way: 'right', note: 'Direct trains' }], tip: 'Both platforms are one island, so the same stairs work for both.' },
  { code: 'PNVL', pf: ['1', '2', '3', '4'].map((no) => ({ no, to: 'Local trains', way: 'right' as const, note: 'Check the indicator' })), tip: 'Platform changes daily. Get into a middle compartment, the stairs are near the middle.' },
  { code: 'NEU', pf: [{ no: '1', to: 'Starts for Thane', way: 'right', note: 'Check the indicator' }, { no: '2', to: 'Starts for Thane', way: 'right', note: 'Check the indicator' }, { no: '3', to: 'Panvel', way: 'left', note: 'Going home' }, { no: '4', to: 'CSMT side', way: 'right', note: 'You get down here' }], tip: 'Get down on 4, then go to 1 or 2. Take this only with 5 min or more.' },
  { code: 'DIGH', pf: [{ no: '2', to: 'Panvel', way: 'left', note: 'Going home' }, { no: '3', to: 'Thane', way: 'right', note: 'Back for a seat' }], tip: 'Platform 3 for Thane, platform 2 for Panvel.' },
  { code: 'TNA', pf: ['9', '10', '10A'].map((no) => ({ no, to: 'Panvel, Nerul, Vashi', way: 'left' as const, note: 'Check the indicator' })), tip: 'Platform changes, so read the indicator first.' },
];

/** Towards Panvel or towards Thane, from the order of the stations on the line. */
const ORDER = ['PNVL', 'KLMG', 'MANR', 'KHAG', 'BEPR', 'SWDV', 'NEU', 'JNJ', 'TAPG', 'KPHN', 'GNSL', 'RABE', 'AIRL', 'DIGH', 'TNA'];
const down = (l: Pick<Leg, 'from' | 'to'>) => ORDER.indexOf(l.to) < ORDER.indexOf(l.from);

/** Platforms where this train can come: one number when we know it. */
export function platformsOf(l: Pick<Leg, 'from' | 'to' | 'pfDep'>): string[] {
  if (l.pfDep != null) return [String(l.pfDep)];
  switch (l.from) {
    case 'KLMG': return [down(l) ? '1' : '2'];
    case 'DIGH': return [down(l) ? '2' : '3'];
    case 'PNVL': return ['1', '2', '3', '4'];
    case 'NEU': return down(l) ? ['3'] : ['1', '2'];
    case 'TNA': return ['9', '10', '10A'];
    default: return [];
  }
}
/** "9, 10 or 10A" */
export const orList = (a: string[]) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a.at(-1)}`);
