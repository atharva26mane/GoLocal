/** "I'm in a train": he knows his last or next station, the app finds the trains that fit and he says which one it is. */
import { fmt, guessTrains, stationName, wayStations, type Dir, type Guess, type Where } from '../core/index.ts';
import { board, setAboard } from '../state/actions.ts';
import { goBack } from '../state/nav.ts';
import { ctxOf, useApp } from '../state/store.ts';
import { Card, Line, Seg, Title } from './kit.tsx';
import { lateText, placeName, reachOf, whereIs } from './text.ts';

export function Aboard({ dir, where, station }: { dir: Dir; where: Where; station?: string }) {
  const s = useApp((x) => x), way = wayStations(dir);
  // No train of his way comes from behind the first station, and at the last one he is there.
  const list = way.slice(0, where === 'last' ? -2 : -1);
  const trains = station ? guessTrains({ ...ctxOf(s), dir, where, station }) : [], name = station ? stationName(station) : '';
  return (
    <>
      <Title title="I’m in a train" sub={station ? `${where === 'last' ? 'Last' : 'Next'} station ${name}` : 'Tap a station and I’ll find your train'} onBack={goBack} />
      {!station ? (
        <>
          <div className="pad"><Seg<Dir> label="Where to" value={dir} options={[{ v: 'home', n: 'Going home' }, { v: 'office', n: 'To office' }]} onChange={(v) => setAboard({ dir: v })} /></div>
          <div className="pad"><Seg<Where> label="Which station" value={where} options={[{ v: 'last', n: 'Last station' }, { v: 'next', n: 'Next station' }]} onChange={(v) => setAboard({ where: v })} /></div>
          <div className="stations" role="group" aria-label={where === 'last' ? 'Last station' : 'Next station'}>
            {list.map((c) => <button key={c} type="button" onClick={() => setAboard({ station: c })}>{stationName(c)}</button>)}
          </div>
        </>
      ) : (
        <>
          {trains.length > 0 && <Card title="Which train are you in?">{trains.map((g) => <Row key={g.tripId} g={g} name={name} />)}</Card>}
          <p className="note">{trains.length ? `The time in front is when the train ${where === 'last' ? 'was' : 'is'} due at ${name}. The best match is on top.` : `No train on your way fits ${name} at ${fmt(s.now)}. Try the station before or after it.`}</p>
          <button type="button" className="btn line foot" onClick={() => setAboard({})}>Another station</button>
        </>
      )}
    </>
  );
}

function Row({ g, name }: { g: Guess; name: string }) {
  const s = useApp((x) => x), l = s.live[g.tripId], from = stationName(g.from), to = stationName(g.to), b = g.option.legs[1], t = fmt(g.due);
  const seen = g.source === 'live' && l ? whereIs(l) : null;
  const how = g.source === 'live' ? `Live: ${seen ? `${seen}, ` : ''}${lateText(g.delay)}` : g.delay ? `If so, it is ${lateText(g.delay)}` : 'Fits the timetable', home = `${placeName(g.option)} ${fmt(reachOf(g.option))}`;
  const change = b && `Change at ${stationName(b.from)} for the ${fmt(b.dep)}`;
  return (
    <li>
      <Line t={t} text={<>{from} to {to}<small>{how}</small>{change && <small>{change}</small>}</>} right={home} onClick={() => board(g)}
        aria={`I’m in the ${from} to ${to} train, due at ${name} ${t}. ${how}. ${change ? `${change}. ` : ''}${home}`} />
    </li>
  );
}
