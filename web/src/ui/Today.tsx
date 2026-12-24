/** Which big state the day is in. Inside a trip core says which screen fits the moment (ui/now/Trip.tsx). */
import { recordFrom, travelled } from '../core/index.ts';
import { nowOf } from '../state/now.ts';
import { isOn, tripOf, useApp, type State } from '../state/store.ts';
import { Done } from './now/Done.tsx';
import { DayOff, GoingHome, Night } from './now/Start.tsx';
import { TripScreen } from './now/Trip.tsx';
import { Ways } from './now/Ways.tsx';

export type View = 'off' | 'early' | 'leave' | 'pickhome' | 'choose' | 'plan' | 'train' | 'reached';
export function viewOf(s: State): View {
  if (!isOn(s)) return 'off';
  const x = s.session;
  if (!x) return s.now < 300 ? 'early' : 'leave';
  const t = tripOf(s);
  if (x.done) {
    // The phone has seen him at the station all the time: he did not travel, so there is nothing to show.
    if (!t || x.seen || !travelled(x, s.places)) return 'leave';
    // The office card makes room for "Going home?" after an hour.
    return x.dir === 'office' && (s.now >= 660 || s.now >= recordFrom(x, t.ev).reachedAt + 60) ? 'leave' : 'reached';
  }
  if (x.needChoice || !t) return x.dir === 'home' && !x.needChoice ? 'pickhome' : 'choose';
  return t.phase === 'ride2' ? 'train' : 'plan';
}
/** The name of the screen he sees. A new name is a new screen, with its own colour. */
export function momentOf(s: State, view: View): string {
  const t = tripOf(s);
  if ((view !== 'plan' && view !== 'train') || !t) return view;
  const n = nowOf(s, t);
  return `${n.id}${n.leg || ''}`;
}
/** Screens with a white ground need dark signs in the bar of the phone. */
export const isLight = (moment: string) => /^(off|reached|choose|pickhome|ways|done)/.test(moment);
/** Nothing but this moment while he is on the way. Trips and Settings are behind "More" then. */
export const isBusy = (view: View) => view === 'pickhome' || view === 'choose' || view === 'plan' || view === 'train';

export function Today({ view }: { view: View }) {
  const trip = tripOf(useApp((x) => x));
  switch (view) {
    case 'off': return <DayOff />;
    case 'early': return <Night />;
    case 'leave': return <GoingHome />;
    case 'pickhome': case 'choose': return <Ways />;
    case 'reached': return trip && <Done trip={trip} />;
    default: return trip && <TripScreen trip={trip} />;
  }
}
