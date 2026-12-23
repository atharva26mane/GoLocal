/** On the long train: where it is now, and every station until he gets down. */
import { fmt, rideStops, stationName, stepsFor } from '../core/index.ts';
import { openSheet } from '../state/actions.ts';
import { clockMs, prefs, useApp, type Trip } from '../state/store.ts';
import { Cards } from './Cards.tsx';
import { Hero } from './kit.tsx';
import { LatePill, Lines, SeatRow, StepRow } from './parts.tsx';
import { agoText, liveText, mainLeg, towards, whereIs } from './text.ts';

export function OnTrain({ trip }: { trip: Trip }) {
  const s = useApp((x) => x);
  const { session, option, ev } = trip, leg = mainLeg(option), e = ev.legs[ev.legs.length - 1]!, l = s.live[leg.tripId];
  const stops = rideStops(option, ev, s.tt, s.live, s.now);
  // Passed stations: only where he got in and the last one.
  const lastDone = stops.findLastIndex((x) => x.state === 'done');
  const shown = stops.filter((x, i) => x.state !== 'done' || i === 0 || i === lastDone);
  const place = stepsFor(session, ev, s.now, prefs(s)).at(-1);
  const next = stops.find((x) => x.state === 'now');
  const where = e.source === 'live' && l ? whereIs(l) : null;
  return (
    <>
      <Hero label={`${towards(leg, option.dir)} train, get down at`} time={fmt(e.arr)}
        corner={<LatePill e={e} />}
        title={stationName(leg.to)}
        sub={<Lines of={where ? [`Now ${where}`, agoText(l?.updatedAt, clockMs(s.test))]
          : [e.source === 'none' ? 'Timetable only' : liveText(leg, e, l, s.tt), next && `Next is ${next.name} at ${fmt(next.time)}`]} />}>
        <SeatRow seat={session.seat} />
      </Hero>
      <Cards where="below" view="train" />
      <ol className="steps">
        {shown.map((x, i) => (
          <StepRow key={x.code} stop last={i === shown.length - 1} time={fmt(x.time)} state={x.state}
            name={i === shown.length - 1 ? `Get down at ${x.name}` : x.name} right={x.state === 'now' && x.delay > 0 ? `${x.delay} min late` : undefined} />
        ))}
        {place && <StepRow stop last end time={fmt(place.time)} name={place.title} right={place.right} state="next" />}
      </ol>
      <div className="feet">
        <button type="button" className="btn plain" onClick={() => openSheet({ name: 'tell' })}>Tell someone</button>
        <button type="button" className="btn plain" onClick={() => openSheet({ name: 'notOnTrain' })}>Not on this train?</button>
      </div>
    </>
  );
}
