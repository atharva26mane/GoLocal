/** The end of a trip: how it went, one question after the other, then the calm last word. */
import { useState } from 'react';
import { fmt, recordFrom, stationName, type StationCode } from '../../core/index.ts';
import { answerSeat, closeReached, tell } from '../../state/actions.ts';
import { asksDowns, earlierOf, outWas, ringEarlier, saveDowns } from '../../state/now.ts';
import { prefs, useApp, type Trip } from '../../state/store.ts';
import { mins } from '../text.ts';
import { Big, BigBtn, Frame, Gap, Ln, Row, StopList } from './kit.tsx';
import { Strip } from './Strip.tsx';
import { longStops } from './words.ts';

const Tick = () => (
  <svg className="bigtick" aria-hidden="true" viewBox="0 0 180 180"><circle cx="90" cy="90" r="82" fill="#2FD07C" /><path d="M52 94l26 26 50-54" fill="none" stroke="#04260F" strokeWidth="16" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="120" /></svg>
);
export function Done({ trip }: { trip: Trip }) {
  const s = useApp((x) => x), x = trip.session, home = trip.option.dir === 'home', at = x.done ? recordFrom(x, trip.ev).reachedAt : trip.ev.reachPlace, off = prefs(s).officeBy - at;
  const earlier = earlierOf(s, trip), downs = !earlier && (x.out || x.overshot) && (x.seat !== null || x.before?.main) && asksDowns(s, trip);
  if (downs) return <Downs trip={trip} />;
  const over = !!x.overshot, noSeat = x.seat === null && !x.before?.main, delay = trip.ev.legs.at(-1)!.delay;
  const text = home ? `Home at ${fmt(at)}. ${over ? 'You missed your stop once.' : delay > 0 ? `The train was ${mins(delay)} late.` : 'Good trip.'}`
    : `${off > 0 ? `${mins(off)} early.` : off < 0 ? `${mins(-off)} late.` : 'On time.'} ${over ? (off >= 0 ? 'Even after missing your stop.' : 'You missed your stop once.') : off >= 0 ? 'Good trip.' : `In office at ${fmt(at)}.`}`;
  return (
    <Frame tone="white" more={!x.done} place={x.done ? (home ? 'Home' : 'Office') : stationName(trip.option.legs.at(-1)!.to)} className="done">
      <Big size={134} wide={70}>DONE</Big>
      <Ln>{text}</Ln>
      <Gap><Tick /></Gap>
      <Strip view="reached" />
      {earlier ? (
        <div className="askbox">
          <h2>Next time, ring already at {stationName(earlier.at)}, {earlier.min} min before?</h2><p>Then you have time to reach the door.</p>
          <Row><BigBtn onClick={() => ringEarlier(true)}>Yes, earlier</BigBtn><BigBtn kind="line" flex={0.7} onClick={() => ringEarlier(false)}>No</BigBtn></Row>
        </div>
      ) : !x.out && !over ? (
        <><div className="qst">Was it easy to get down?</div><Row><BigBtn onClick={() => outWas('easy')}>Easy</BigBtn><BigBtn kind="line" onClick={() => outWas('push')}>Had to push</BigBtn></Row></>
      ) : noSeat ? (
        <><div className="qst">Did you get a seat?</div><Row><BigBtn onClick={() => answerSeat('seat')}>Yes</BigBtn><BigBtn kind="line" onClick={() => answerSeat('standing')}>I was standing</BigBtn></Row></>
      ) : x.done ? (
        <><div className="qst">Saved in Trips.</div><Row><BigBtn onClick={closeReached}>OK</BigBtn></Row></>
      ) : <Row><BigBtn onClick={() => tell('there', home ? 'Home' : 'In office')}>{home ? 'I’m home' : 'I’m at office'}</BigBtn></Row>}
      {x.done && (earlier || (!x.out && !over) || noSeat) && <Row><BigBtn kind="text" onClick={closeReached}>Close</BigBtn></Row>}
    </Frame>
  );
}

/** Where did many people get down? Every stop of his train, the one where his seat came free is marked. */
function Downs({ trip }: { trip: Trip }) {
  const s = useApp((x) => x), stops = longStops(s, trip), at = trip.session.seatAt, mine = at && at !== stops[0]?.code && stops.some((x) => x.code === at) ? at : null;
  const [on, setOn] = useState<StationCode[]>(mine ? [mine] : []);
  const list = stops.slice(1, -1).map((x) => ({ code: x.code, name: x.name, right: x.code === mine ? 'you got a seat' : fmt(x.time) }));
  return (
    <Frame tone="white" place={stationName(trip.option.legs.at(-1)!.to)} className="listed">
      <h1 className="ask1">Where did many people get down?</h1>
      <p className="tsub">{mine ? `${stationName(mine)} is marked, your seat came there.` : 'Your train’s stops. Tap one or more.'}</p>
      <StopList stops={list} on={on} label="Stations" onPick={(c) => setOn(on.includes(c) ? on.filter((x) => x !== c) : [...on, c])} />
      <div className="stick"><Row><BigBtn flex={2} disabled={!on.length} onClick={() => saveDowns(on)}>{on.length ? `Save ${on.length}` : 'Save'}</BigBtn><BigBtn kind="line" flex={1.2} onClick={() => saveDowns([])}>Didn’t see</BigBtn></Row></div>
    </Frame>
  );
}
