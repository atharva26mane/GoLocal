/** Waiting, changing and walking: the big next step, the list of steps and the other ways. */
import { fmt, sideTrain, stationName, stepsFor } from '../core/index.ts';
import { answerSameTrain, cancelTrip, leftHome, missed, openAboard, openSheet, take, takeInstead } from '../state/actions.ts';
import { backupsOf, prefs, useApp, type Trip } from '../state/store.ts';
import { Cards } from './Cards.tsx';
import { Card, Hero, Line, PlatformBadge } from './kit.tsx';
import { LatePill, Lines, MapButton, SeatRow, Steps, WayLine } from './parts.tsx';
import { platformsOf } from './platforms.ts';
import { firstTowards, leftText, liveText, mainLeg, mins, NB, placeName, seatRecord, tipText, towards } from './text.ts';

export function Plan({ trip }: { trip: Trip }) {
  const s = useApp((x) => x);
  const { session, option, ev, phase } = trip, { now, tt, live } = s, settings = prefs(s);
  const home = option.dir === 'home', two = option.legs.length > 1;
  const steps = stepsFor(session, ev, now, settings);
  const first = option.legs[0]!, last = mainLeg(option), eLast = ev.legs[ev.legs.length - 1]!, e0 = ev.legs[0]!;
  const waiting = phase === 'before' || phase === 'board1';
  const side = waiting && !home && !session.missedLegs?.length ? sideTrain({ tt, date: s.date, plan: option, settings, days: s.days }) : null;
  const backups = home && waiting ? [] : backupsOf(s);
  const tip = phase === 'walk' ? null : tipText(option);
  const seats = seatRecord(s.trips, option);
  const missBtn = <button type="button" className="btn white" onClick={missed}>Missed it</button>;

  let hero, canLeave = false;
  if (waiting) {
    const leave = steps[0]!, still = two && e0.delay > 0 && !ev.broken;
    // "Left home" only while it is of use: it stops the last call, which rings a few minutes after "Leave home".
    canLeave = !home && !session.leftHome && !session.missedLegs?.length && settings.alerts && settings.lastCallMin > 0 && leave.id === 'leave' && !/^At /.test(leave.title)
      && now >= first.dep - Math.max(settings.wakeBeforeMin, settings.leaveLeadMin) && now <= leave.time + settings.lastCallMin;
    const again = !!session.missedLegs?.length && two && last.startsHere && option.kind === 'seat';
    hero = (
      <Hero label={`${stationName(first.from)} station`} time={fmt(e0.dep)} corner={<PlatformBadge value={platformsOf(first).join(', ')} />}
        title={`Catch the train towards ${firstTowards(option)}`}
        sub={<Lines of={[
          phase === 'before' && !session.leftHome && (leave.time <= now ? 'Leave home now' : `Leave home at ${fmt(leave.time)}, in ${mins(leave.time - now)}`),
          again && `You still get the ${fmt(last.dep)}, the seat train`,
          `${leftText(e0.dep, now)}. ${liveText(first, e0, live[first.tripId], tt)}`,
          still && `You still catch the ${fmt(last.dep)} at ${stationName(last.from)}`,
          !two && seats,
        ]} />}>
        {canLeave ? (
          <div className="btns">
            <button type="button" className="btn white" onClick={leftHome}>Left home</button>
            <button type="button" className="btn ghost" onClick={missed}>Missed it</button>
            <MapButton station={first.from}><span className="sr">Platform map</span><span aria-hidden="true">Map</span></MapButton>
          </div>
        ) : <div className="btns">{missBtn}<MapButton station={first.from} /></div>}
      </Hero>
    );
  } else if (phase === 'ride1') {
    const gap = eLast.dep - e0.arr;
    hero = (
      <Hero label={`${firstTowards(option)} train, get down at`} time={fmt(e0.arr)} corner={<LatePill e={e0} />}
        title={stationName(first.to)} sub={<Lines of={[liveText(first, e0, live[first.tripId], tt, false), `Then ${gap} min to change`]} />}>
        <div className="btns">{missBtn}<MapButton station={first.to} /></div>
      </Hero>
    );
  } else if (phase === 'change') {
    const at = last.from, name = towards(last, option.dir), left = eLast.dep - now, l = s.learn[at];
    const ask = session.sameTrain === null && (at === 'PNVL' || at === 'TNA');
    const days = l ? l.same + l.changed : 0;
    const lateLine = eLast.delay > 0 && liveText(last, eLast, live[last.tripId], tt);
    hero = (
      <Hero label={`${stationName(at)} station`} time={fmt(eLast.dep)} corner={<PlatformBadge value={platformsOf(last).join(', ')} />}
        title={ask ? 'Look at the indicator' : session.sameTrain === 'same' ? 'Stay in your seat' : `Catch the train towards ${name}`}
        sub={ask
          ? <Lines of={[`If your train now says ${name}, stay in your seat. If not, change platform. ${left > 0 ? `You have ${mins(left)}.` : 'It leaves now.'}`, lateLine,
            days >= 3 && (l!.same >= l!.changed ? `Same train on ${l!.same} of ${days} days` : `You changed on ${l!.changed} of ${days} days`)]} />
          : <Lines of={[session.sameTrain === 'same' ? `This train goes to ${name}. ${leftText(eLast.dep, now)}` : `${last.startsHere ? 'It starts here, seat chance' : 'May have to stand'}. ${leftText(eLast.dep, now)}`, seats, lateLine]} />}>
        <div className="btns">
          {ask ? <>
            <button type="button" className="btn white" onClick={() => answerSameTrain('same', at)}>Same train</button>
            <button type="button" className="btn ghost" onClick={() => answerSameTrain('changed', at)}>I changed</button>
          </> : <>{missBtn}<MapButton station={at} /></>}
        </div>
      </Hero>
    );
  } else {
    const place = steps.at(-1);
    hero = (
      <Hero label={`From ${stationName(last.to)}`} time={fmt(ev.reachPlace)} title={home ? 'Walk home' : 'Walk to office'}
        sub={`${mins(Math.max(1, ev.reachPlace - now))} left${place?.right ? `. ${place.right}` : ''}`}>
        {session.seat === null && <SeatRow seat={null} />}
      </Hero>
    );
  }
  const asking = phase === 'change' && session.sameTrain === null && (last.from === 'PNVL' || last.from === 'TNA');

  // He has not said that he left, so the list does not say it for him.
  const list = canLeave ? steps.map((x) => (x.title === 'Left home' ? { ...x, title: 'Leave home' } : x)) : steps;
  return (
    <>
      <div className="swap" key={phase === 'before' ? 'board1' + option.id : phase + option.id}>{hero}</div>
      <Cards where="below" view="plan" />
      <Steps steps={list} option={option} seats={phase === 'change' ? null : seats} />
      {side && side.legs[0]!.dep >= now && (
        <button type="button" className="sidecard" onClick={() => take(side)} aria-label={`Take the direct train at ${fmt(side.legs[0]!.dep)}, ${placeName(side)} ${fmt(side.reachPlace)}`}>
          <Line t={fmt(side.legs[0]!.dep)} text={`Direct to ${towards(side.legs[0]!, 'office')}, platform${NB}${platformsOf(side.legs[0]!).join(', ')}`} right={`Office ${fmt(side.reachPlace)}`} />
        </button>
      )}
      {backups.length > 0 && (
        <Card gap={side ? 't10' : undefined} title={waiting ? 'If you miss it' : `If you miss the ${fmt(last.dep)}`}
          action={asking ? <button type="button" className="cardbtn" onClick={missed}>Missed it</button> : undefined}>
          {backups.map((o) => <WayLine key={o.id} o={o} settings={settings} full={!waiting} plan={option} onTake={takeInstead} />)}
        </Card>
      )}
      {tip && <p className="tip"><b>{tip.bold}</b> {tip.rest}</p>}
      {asking && <MapButton station={last.from} className="card-link">{stationName(last.from)} platform map</MapButton>}
      <div className="feet">
        <button type="button" className="btn plain" onClick={() => openSheet({ name: 'tell' })}>Tell someone</button>
        {home && waiting && <button type="button" className="btn plain" onClick={cancelTrip}>{first.from === 'DIGH' ? 'Not leaving now' : 'Stop this trip'}</button>}
        {!home && waiting && <button type="button" className="btn plain" onClick={() => openAboard('office')}>I’m in another train</button>}
        {(phase === 'ride1' || phase === 'change') && (
          <button type="button" className="btn plain" onClick={() => openSheet({ name: 'notOnTrain' })}>{phase === 'change' ? `Not at ${stationName(last.from)}?` : 'Not on this train?'}</button>
        )}
      </div>
    </>
  );
}
