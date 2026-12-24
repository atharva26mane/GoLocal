/** "Show other trains": the train he waits for gives no sign. His plan stays until he picks another one. */
import { evaluate, fmt, stationName } from '../core/index.ts';
import { itComes, take } from '../state/actions.ts';
import { goBack } from '../state/nav.ts';
import { nextLeg, prefs, tripOf, useApp, waysWithout } from '../state/store.ts';
import { Card, Title } from './kit.tsx';
import { OptionCard, WayLine } from './parts.tsx';
import { lateBy } from './text.ts';

export function Others({ tripId }: { tripId: string }) {
  const s = useApp((x) => x), p = prefs(s), leg = s.session?.option?.legs.find((l) => l.tripId === tripId), waits = nextLeg(tripOf(s))?.tripId === tripId;
  const list = waits ? waysWithout(s, tripId) : [], kinds = new Set<string>(), firsts = list.filter((o) => !kinds.has(o.kind) && kinds.add(o.kind));
  const onTime = firsts.filter((o) => !lateBy(o, p)), cards = (onTime.length ? onTime : firsts).slice(0, 2), rows = firsts.filter((o) => !cards.includes(o)).slice(0, 2);
  return (
    <>
      <Title title="Other trains" sub={leg ? `If the ${fmt(leg.dep)} to ${stationName(leg.to)} does not come` : undefined} onBack={goBack} />
      {cards.map((o) => <OptionCard key={o.id} o={o} ev={evaluate(o, s.live, s.tt, s.date, s.now, p)} settings={p} onTake={take} />)}
      {rows.length > 0 && <Card gap="t12" title="Next choice">{rows.map((o) => <WayLine key={o.id} o={o} settings={p} full onTake={take} />)}</Card>}
      {!list.length && <p className="note">{waits ? 'No more trains in the timetable for today.' : 'That train has left already. Go back to see your plan.'}</p>}
      {leg && waits && <button type="button" className="btn plain foot" onClick={() => { itComes(leg); goBack(); }}>The {fmt(leg.dep)} to {stationName(leg.to)} is coming</button>}
    </>
  );
}
