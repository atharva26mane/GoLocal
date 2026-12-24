/** The screen of this moment: a main screen, or the trip on top of it. Which one it is, is decided in state/nav.ts. */
import { tripOf, useApp } from '../state/store.ts';
import type { View } from '../state/nav.ts';
import { Done } from './now/Done.tsx';
import { Running } from './now/Running.tsx';
import { DayOff, GoingHome, Night, ToOffice } from './now/Start.tsx';
import { TripScreen } from './now/Trip.tsx';
import { Ways } from './now/Ways.tsx';

export function Today({ view }: { view: View }) {
  const trip = tripOf(useApp((x) => x));
  switch (view) {
    case 'off': return <DayOff />;
    case 'early': return <Night />;
    case 'leave': return <GoingHome />;
    case 'office': return <ToOffice />;
    case 'running': return <Running />;
    case 'pickhome': case 'choose': return <Ways />;
    case 'reached': return trip && <Done trip={trip} />;
    default: return trip && <TripScreen trip={trip} />;
  }
}
