/** On the long train: where it is now, a seat or not, how full it is, and every station until he gets down. */
import { fmt, forecast, isSure, MIN_TRIPS, rideStops, stationName, stepsFor } from '../core/index.ts';
import { gotSeatNow, missed, openSheet, tell } from '../state/actions.ts';
import { clockMs, prefs, useApp, type Trip } from '../state/store.ts';
import { Cards } from './Cards.tsx';
import { Icon } from './icons.tsx';
import { Card, Hero, Line } from './kit.tsx';
import { CrowdCard, crowdName, Lines, SeatRow, StepRow } from './parts.tsx';
import { agoText, forecastText, lateText, liveText, mainLeg, mins, towards, whereIs } from './text.ts';
import { Track } from './Track.tsx';

export function OnTrain({ trip }: { trip: Trip }) {
  const s = useApp((x) => x);
  const { session, option, ev } = trip, leg = mainLeg(option), e = ev.legs[ev.legs.length - 1]!, l = s.live[leg.tripId], sure = isSure(session, leg.tripId);
  const stops = rideStops(option, ev, s.tt, s.live, s.now);
  // Passed stations: only where he got in and the last one.
  const lastDone = stops.findLastIndex((x) => x.state === 'done');
  const shown = stops.filter((x, i) => x.state !== 'done' || i === 0 || i === lastDone);
  const place = stepsFor(session, ev, s.now, prefs(s)).at(-1);
  const next = stops.find((x) => x.state === 'now'), left = stops.filter((x) => x.state !== 'done').length;
  const where = e.source === 'live' && l ? whereIs(l) : null;
  const usual = forecast(s.trips, { dir: option.dir, mainFrom: leg.from, tripId: leg.tripId, mainDep: leg.dep }, s.date), notes = session.crowd ?? [];
  const sub = <Lines of={where ? [`Now ${where}, ${lateText(e.delay)}`, agoText(l?.updatedAt, clockMs(s.test))]
    : [e.source === 'none' ? 'Timetable only' : liveText(leg, e, l, s.tt), next && `Next is ${next.name} at ${fmt(next.time)}`]} />;
  const stand = session.seat === 'standing' ? `Standing since ${stationName(leg.from)}, ${mins(Math.max(0, s.now - e.dep))}` : session.seat === 'seat' && session.seatAt && session.seatAt !== leg.from ? `Seat since ${stationName(session.seatAt)}` : undefined;
  return (
    <>
      <div className="swap" key={String(sure)}>
        {sure ? (
          <Hero label={`You are on the ${towards(leg, option.dir)} train`} time={fmt(e.arr)} title={`Get down at ${stationName(leg.to)}`} sub={sub}>
            {session.seat === 'standing' ? <div className="btns"><button type="button" className="btn white" onClick={gotSeatNow}><Icon name="seat" />I got a seat now</button></div> : <SeatRow seat={session.seat} />}
            {left <= 2 && <div className="btns"><button type="button" className="btn ghost" onClick={() => tell(`off:${leg.tripId}`, `At ${stationName(leg.to)}`)}>I got down</button></div>}
          </Hero>
        ) : (
          <Hero label={`The ${fmt(leg.dep)} has left ${stationName(leg.from)}`} time={fmt(e.dep)} title={`Are you on the ${towards(leg, option.dir)} train?`} sub={sub}>
            <div className="btns"><button type="button" className="btn white" onClick={() => tell(`on:${leg.tripId}`, `On the ${fmt(leg.dep)}`)}>I got on</button><button type="button" className="btn ghost" onClick={missed}>Missed it</button></div>
          </Hero>
        )}
      </div>
      <Cards where="below" view="train" />
      <Track trip={trip} sure={sure} sub={stand} />
      {sure && <CrowdCard trip={trip} />}
      {notes.length > 0 && <Card title="Saved so far">{[...notes].reverse().map((c) => <li key={c.at}><Line t={fmt(c.t)} text={stationName(c.at)} right={crowdName(c.level)} /></li>)}</Card>}
      {sure && <p className="tip">{usual.ready ? <><b>Your other trips:</b> {forecastText(usual)}</> : `The app learns from your taps. After ${MIN_TRIPS} trips on this train it tells you the seat chance.${usual.n ? ` ${usual.n} so far.` : ''}`}</p>}
      <ol className="steps stops">
        {shown.map((x, i) => (
          <StepRow key={x.code} stop ride last={i === shown.length - 1} time={fmt(x.time)} state={x.state}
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
