/** Everything around the trains: one question at a time, where he and the train are, and the list of steps. */
import { asksBoard, boardGuess, boardText, fmt, forecast, isSure, sideTrain, stationName, stepsFor, type OutAnswer } from '../core/index.ts';
import { boardChanged, boardSays, cancelTrip, leftHome, missed, openAboard, openPage, openSheet, say, take, takeInstead, tell, tellOut, tellPlatform } from '../state/actions.ts';
import { backupsOf, boardsOf, prefs, useApp, type Trip } from '../state/store.ts';
import { Cards } from './Cards.tsx';
import { Card, Hero, Line, PlatformBadge } from './kit.tsx';
import { Lines, MapButton, SeatRow, Steps, WayLine } from './parts.tsx';
import { PlatformCard } from './Platforms.tsx';
import { PLACES, platformsOf } from './platforms.ts';
import { firstTowards, forecastText, lateText, leftText, liveText, mainLeg, mins, NB, placeName, seatRecord, tipText, towards, whenDay } from './text.ts';
import { Track } from './Track.tsx';

const OUT: { v: OutAnswer; n: string; sub: string }[] = [
  { v: 'easy', n: 'Easy', sub: 'Walked out' }, { v: 'push', n: 'Had to push', sub: 'Got out, but it was hard' }, { v: 'stuck', n: 'Could not get down', sub: 'Missed my station' },
];
/** One big answer: a name, a line under it, a time. */
export const Answer = ({ name, sub, time, hot, onClick }: { name: string; sub: string; time?: string; hot?: boolean; onClick: () => void }) => (
  <button type="button" className={`answer${hot ? ' hot' : ''}`} onClick={onClick}><span>{name}<small>{sub}</small></span>{time && <b>{time}</b>}</button>
);

export function Plan({ trip }: { trip: Trip }) {
  const s = useApp((x) => x);
  const { session, option, ev, phase, stage } = trip, { now, tt, live } = s, settings = prefs(s);
  const home = option.dir === 'home', two = option.legs.length > 1;
  const steps = stepsFor(session, ev, now, settings);
  const first = option.legs[0]!, last = mainLeg(option), eLast = ev.legs[ev.legs.length - 1]!, e0 = ev.legs[0]!, at = stationName(first.from);
  const waiting = phase === 'before' || phase === 'board1', atChange = stage === 'where' || stage === 'stay' || stage === 'change';
  const side = waiting && !home && !session.missedLegs?.length ? sideTrain({ tt, date: s.date, plan: option, settings, days: s.days }) : null;
  const backups = home && waiting ? [] : backupsOf(s);
  const tip = phase === 'walk' ? null : tipText(option);
  const seats = seatRecord(s.trips, option);
  const guess = asksBoard(option) && (stage === 'ride1' || atChange) ? boardGuess({ tt, date: session.date, option, arr: e0.arr, days: boardsOf(s) }) : null;
  const again = !!session.missedLegs?.length && two && last.startsHere && option.kind === 'seat';
  const usual = forecast(s.trips, { dir: option.dir, mainFrom: last.from, tripId: last.tripId, mainDep: last.dep }, s.date);
  const missGhost = <button type="button" className="btn ghost" onClick={missed}>Missed it</button>;
  const comes = `${leftText(e0.dep, now)}. ${liveText(first, e0, live[first.tripId], tt)}`;
  const still = waiting && two && e0.delay > 0 && !ev.broken && `You still catch the ${fmt(last.dep)} at ${stationName(last.from)}`;

  let hero, hasMissed = true;
  if (stage === 'home') {
    const leave = steps[0]!.time, latest = e0.dep - settings.homeWalkMin - 1, ask = now >= leave - 5;
    hasMissed = false;
    hero = (
      <Hero label={`It is ${fmt(now)}`} title={ask ? 'Did you leave home?' : `Leave home at ${fmt(leave)}`} time={ask ? fmt(leave) : undefined}
        sub={<Lines of={[now > latest ? `Leave now, or you miss the ${fmt(first.dep)}` : ask ? `Leave by ${fmt(latest)} at the latest for the ${fmt(first.dep)}` : `In ${mins(leave - now)}, for the ${fmt(first.dep)} from ${at}, platform${NB}${platformsOf(first).join(', ')}`, liveText(first, e0, live[first.tripId], tt), still, !two && seats]} />}>
        <div className="btns">
          <button type="button" className="btn white" onClick={leftHome}>{ask ? 'Yes, I left' : 'I left already'}</button>
          {ask && <button type="button" className="btn ghost" onClick={() => say(now > latest ? 'Hurry, or tap Missed it below' : `Fine. Leave by ${fmt(latest)} for the ${fmt(first.dep)}.`)}>Not yet</button>}
        </div>
      </Hero>
    );
  } else if (stage === 'walk') {
    const walk = home ? Math.max(0, steps[1]!.sched - now) : settings.homeWalkMin, left = e0.dep - now;
    hero = (
      <Hero label={`${at} station`} title={`Be there before ${fmt(e0.dep)}`} time={fmt(e0.dep)}
        sub={<Lines of={[left <= walk ? `The walk is ${mins(settings.homeWalkMin)}, so be quick` : `You have ${mins(left)}${home && !walk ? '' : `, the walk is ${mins(walk)}`}`, liveText(first, e0, live[first.tripId], tt), still, !two && seats]} />}>
        <div className="btns"><button type="button" className="btn white" onClick={() => tell(`at:${first.from}`, `At ${at}`)}>I reached the station</button>{missGhost}</div>
      </Hero>
    );
  } else if (stage === 'station') {
    const pf = platformsOf(first);
    hero = (
      <Hero label={`${at} station`} time={fmt(e0.dep)} when={`${firstTowards(option)} train`} corner={<PlatformBadge value={pf.join(', ')} />}
        title={pf.length === 1 ? `Go to platform${NB}${pf[0]} and wait` : `Wait for the ${firstTowards(option)} train`}
        sub={<Lines of={[comes, again && `You still get the ${fmt(last.dep)}, the seat train`, still, !two && seats]} />}>
        <div className="btns"><button type="button" className="btn white" onClick={() => tell(`on:${first.tripId}`, `On the ${fmt(first.dep)}`)}>I got on</button>{missGhost}</div>
      </Hero>
    );
  } else if (stage === 'ride1') {
    const gap = eLast.dep - e0.arr, to = stationName(first.to);
    hero = isSure(session, first.tripId) ? (
      <Hero label={`You are on the ${firstTowards(option)} train`} time={fmt(e0.arr)} title={`Get down at ${to}`}
        sub={<Lines of={[`Then ${gap} min to change`, liveText(first, e0, live[first.tripId], tt)]} />}>
        <div className="btns"><button type="button" className="btn white" onClick={() => tell(`off:${first.tripId}`, `At ${to}`)}>I’m at {to}</button><button type="button" className="btn ghost" onClick={() => openSheet({ name: 'notOnTrain' })}>Wrong train</button></div>
      </Hero>
    ) : (
      <Hero label={`The ${fmt(first.dep)} has left ${at}`} title={`Are you on the ${firstTowards(option)} train?`} time={fmt(e0.dep)} sub={<Lines of={[`It reaches ${to} at ${fmt(e0.arr)}`, liveText(first, e0, live[first.tripId], tt)]} />}>
        <div className="btns"><button type="button" className="btn white" onClick={() => tell(`on:${first.tripId}`, `On the ${fmt(first.dep)}`)}>I got on</button>{missGhost}</div>
      </Hero>
    );
    hasMissed = !isSure(session, first.tripId);
  } else if (stage === 'where' && guess) {
    const st = last.from, n = guess.days.length, often = (x: number) => (n && x ? `. ${x} of ${n} ${n === 1 ? 'day' : 'days'}` : '');
    hasMissed = false;
    hero = (
      <Hero label={`${stationName(st)} station`} title="Where does your train go now?" sub="Read the board on the platform, then tap what it shows.">
        <div className="answers">
          {guess.options.map((g) => <Answer key={g.tripId} hot={g.mine} name={stationName(g.to)} time={fmt(g.mine ? eLast.dep : g.dep)} sub={`${g.mine ? 'Yours. Stay in your seat' : 'Not yours. Get down'}${often(g.times)}`} onClick={() => boardSays(g, st)} />)}
          <Answer name="Somewhere else" sub={`Get down, look for the ${fmt(last.dep)}`} onClick={() => boardSays(null, st)} />
        </div>
      </Hero>
    );
  } else if (stage === 'stay') {
    hero = (
      <Hero label={`Your train goes to ${towards(last, option.dir)} now`} time={fmt(eLast.dep)} title="Stay in your seat" sub={<Lines of={[leftText(eLast.dep, now), eLast.delay > 0 && lateText(eLast.delay)]} />}>
        <SeatRow seat={session.seat} />
        <div className="btns"><button type="button" className="btn ghost" onClick={() => boardChanged(last.from)}>The board changed</button></div>
      </Hero>
    );
  } else if (stage === 'change' || stage === 'where') {
    const name = towards(last, option.dir), pf = session.pf ? [session.pf] : platformsOf(last), old = guess?.pf;
    hero = (
      <Hero label={`${stationName(last.from)} station`} time={fmt(eLast.dep)} when={`${name} train`} corner={<PlatformBadge value={pf.join(', ')} />}
        title={pf.length === 1 ? `Go to platform${NB}${pf[0]}` : `Find the ${fmt(last.dep)} to ${name}`}
        sub={<Lines of={[`${leftText(eLast.dep, now)}. ${last.startsHere ? 'It starts here, seat chance' : 'May have to stand'}`, pf.length > 1 && 'Look at the board for its platform', !session.pf && old && `${whenDay(old.date, s.date)} it was on platform${NB}${old.no}`, seats, eLast.source !== 'none' && liveText(last, eLast, live[last.tripId], tt)]} />}>
        <div className="btns"><button type="button" className="btn white" onClick={() => tell(`on:${last.tripId}`, `On the ${fmt(last.dep)}`)}>I got on</button>{missGhost}</div>
      </Hero>
    );
  } else {
    const place = steps.at(-1), there = <button type="button" className={`btn ${session.out ? 'white' : 'ghost'}`} onClick={() => tell('there', home ? 'Home' : 'In office')}>{home ? 'I’m home' : 'I’m at office'}</button>;
    const left = `${mins(Math.max(1, ev.reachPlace - now))} left${place?.right ? `. ${place.right}` : ''}`;
    hasMissed = false;
    hero = session.out ? (
      <Hero label={`From ${stationName(last.to)}`} time={fmt(ev.reachPlace)} title={home ? 'Walk home' : 'Walk to office'} sub={left}>
        {session.seat === null && <SeatRow seat={null} />}
        <div className="btns">{there}</div>
      </Hero>
    ) : (
      <Hero label={stationName(last.to)} time={fmt(ev.reachPlace)} title="Was it easy to get down?" sub={`${home ? 'Home' : 'Office'} at ${fmt(ev.reachPlace)}, ${left}`}>
        <div className="answers">{OUT.map((x) => <Answer key={x.v} name={x.n} sub={x.sub} onClick={() => tellOut(x.v)} />)}</div>
        {session.seat === null && <SeatRow seat={null} />}
        <div className="btns">{there}</div>
      </Hero>
    );
  }
  const missedBtn = hasMissed || stage === 'last' || stage === 'stay' ? null : <button type="button" className="cardbtn" onClick={missed}>Missed it</button>;
  const other = stage === 'change' && session.became && session.sameTrain === 'changed' ? session.became : null, choose = atChange && stage === 'change' && PLACES.find((p) => p.code === last.from && p.pf.length > 2);
  const missTitle = waiting ? 'If you miss it' : `If you miss the ${fmt(last.dep)}`;
  return (
    <>
      <div className="swap" key={stage + option.id}>{hero}</div>
      <Cards where="below" view="plan" />
      {stage === 'where' && guess && <p className="tip">{boardText(guess, session.date)}{eLast.dep > now && ` You have ${mins(eLast.dep - now)}.`}</p>}
      {stage !== 'where' && stage !== 'stay' && <Track trip={trip} sure={stage !== 'ride1' || isSure(session, first.tripId)} />}
      {stage === 'ride1' && guess && <p className="tip"><b>At {stationName(last.from)}, read the board.</b> {boardText(guess, session.date)}</p>}
      {other && (
        <Card title="Two trains, do not mix them up">
          <li><Line t={other.dep == null ? '' : fmt(other.dep)} text={`Your old train, to ${stationName(other.to)}`} /></li>
          <li><Line t={fmt(last.dep)} text={<b>Your next train, to {towards(last, option.dir)}</b>} right={session.pf ? `Platform${NB}${session.pf}` : undefined} /></li>
        </Card>
      )}
      {choose && (
        <section className="card pick-pf">
          <h2>On which platform is the {fmt(last.dep)}?<small>I’ll keep it for the next days</small></h2>
          <div className="nos" role="group" aria-label="Platform">{choose.pf.map((p) => <button key={p.no} type="button" aria-pressed={session.pf === p.no} onClick={() => tellPlatform(p.no)}>{p.no}</button>)}</div>
        </section>
      )}
      <Steps steps={steps} option={option} seats={atChange ? null : seats} />
      {stage === 'home' && usual.ready && <p className="tip"><b>Your {fmt(last.dep)}:</b> {forecastText(usual)}</p>}
      {stage === 'station' && <PlatformCard code={first.from} mine={platformsOf(first)} />}
      {side && side.legs[0]!.dep >= now && (
        <button type="button" className="sidecard" onClick={() => take(side)} aria-label={`Take the direct train at ${fmt(side.legs[0]!.dep)}, ${placeName(side)} ${fmt(side.reachPlace)}`}>
          <Line t={fmt(side.legs[0]!.dep)} text={`Direct to ${towards(side.legs[0]!, 'office')}, platform${NB}${platformsOf(side.legs[0]!).join(', ')}`} right={`Office ${fmt(side.reachPlace)}`} />
        </button>
      )}
      {(backups.length > 0 || missedBtn) && (
        <Card gap={side ? 't10' : undefined} title={missTitle} action={missedBtn}>
          {backups.map((o) => <WayLine key={o.id} o={o} settings={settings} full={!waiting} plan={option} onTake={takeInstead} />)}
        </Card>
      )}
      {tip && <p className="tip"><b>{tip.bold}</b> {tip.rest}</p>}
      {(stage === 'home' || stage === 'walk' || atChange) && <MapButton station={atChange ? last.from : first.from} className="card-link">{atChange ? stationName(last.from) : at} platform map</MapButton>}
      <div className="feet">
        <button type="button" className="btn plain" onClick={() => openSheet({ name: 'tell' })}>Tell someone</button>
        {waiting && <button type="button" className="btn plain" onClick={() => openPage({ name: 'crowd' })}>Which train has a seat?</button>}
        {home && waiting && <button type="button" className="btn plain" onClick={cancelTrip}>{first.from === 'DIGH' ? 'Not leaving now' : 'Stop this trip'}</button>}
        {!home && waiting && <button type="button" className="btn plain" onClick={() => openAboard('office')}>I’m in another train</button>}
        {(phase === 'ride1' || phase === 'change') && (
          <button type="button" className="btn plain" onClick={() => openSheet({ name: 'notOnTrain' })}>{phase === 'change' ? `Not at ${stationName(last.from)}?` : 'Not on this train?'}</button>
        )}
      </div>
    </>
  );
}
