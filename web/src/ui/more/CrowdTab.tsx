/** Crowd in "More": what his trips say about the train of now. */
import type { Option } from '../../core/index.ts';
import { openPage } from '../../state/actions.ts';
import { pickWay, seatOrSoonOf } from '../../state/now.ts';
import { tripOf, useApp } from '../../state/store.ts';
import { CrowdCard } from '../parts.tsx';
import { dirNow, queryOf, SeatChoice, StandFacts, trainOf } from './Facts.tsx';

export function CrowdTab({ onClose }: { onClose: () => void }) {
  const s = useApp((x) => x), t = tripOf(s), dir = dirNow(s), both = dir === 'home' ? seatOrSoonOf(s) : null;
  const take = s.session && !s.session.done ? (o: Option) => { onClose(); pickWay(o); } : undefined;
  return (
    <>
      {t && !t.session.done && t.stage === 'ride2' && <CrowdCard trip={t} />}
      {both && <SeatChoice c={both} onTake={take} />}
      <StandFacts dir={dir} train={trainOf(s) ?? (both ? queryOf(both.soon.option) : null)} />
      <button type="button" className="btn line wide" onClick={() => { onClose(); openPage({ name: 'crowd' }); }}>Seat chance and crowd record</button>
    </>
  );
}
