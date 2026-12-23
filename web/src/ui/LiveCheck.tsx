/** Which trains run now on his two lines, and what the live site says about them. Always the real time. */
import { useEffect, useRef, useState } from 'react';
import { localDate, minutesOf, stationName, trainsRunningNow, fmt, type LiveTrain, type RunningTrain } from '../core/index.ts';
import { goBack } from '../state/actions.ts';
import { askLive } from '../state/live.ts';
import { useApp } from '../state/store.ts';
import { Line, Title } from './kit.tsx';
import { agoText, cap, lateText, whereIs } from './text.ts';

const WHY: Record<NonNullable<LiveTrain['reason']>, string> = {
  'no-report': 'No live report for this train', 'not-available': 'The live report is not available now', stale: 'The last report is too old',
  offline: 'No internet', error: 'The live site did not answer', blocked: 'The live site refused. Try again later',
};
function result(l: LiveTrain): string {
  if (!l.ok) return WHY[l.reason ?? 'error'];
  const where = whereIs(l);
  return `${where ? `${cap(where)}, ` : ''}${where ? lateText(l.delayMin ?? 0) : cap(lateText(l.delayMin ?? 0))}. ${agoText(l.updatedAt, Date.now())}`;
}
const key = (t: RunningTrain) => t.tripId + t.dep;

export function LiveCheck() {
  const tt = useApp((s) => s.tt);
  useApp((s) => s.now); // a new list every minute
  const d = new Date(), trains = trainsRunningNow(tt, localDate(d), minutesOf(d));
  const [seen, setSeen] = useState<Record<string, LiveTrain | 'asking'>>({});
  const [picked, setPicked] = useState<RunningTrain[]>([]);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const ask = async (t: RunningTrain) => {
    setSeen((x) => ({ ...x, [key(t)]: 'asking' }));
    const r = await askLive(t);
    if (alive.current) setSeen((x) => ({ ...x, [key(t)]: r }));
    return r;
  };
  const random = async () => {
    const pool = [...trains], five: RunningTrain[] = [];
    while (five.length < 5 && pool.length) five.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]!);
    setPicked(five);
    for (const t of five) {
      const r = await ask(t);
      if (!alive.current || r.reason === 'blocked' || r.reason === 'offline' || r.http === 429) break; // no point in asking more
    }
  };
  const row = (t: RunningTrain) => {
    const r = seen[key(t)], text = `${stationName(t.from)} to ${stationName(t.to)}`;
    return (
      <li key={key(t)}><Line t={fmt(t.dep)} onClick={() => void ask(t)} aria={`Check the ${fmt(t.dep)} ${text}`}
        text={<>{text}{r && <small className={r !== 'asking' && r.ok ? 'good' : undefined}>{r === 'asking' ? 'Asking the live site' : result(r)}</small>}</>}
        right={r ? undefined : <span className="link">Check</span>} /></li>
    );
  };
  const done = picked.map((t) => seen[key(t)]).filter((r): r is LiveTrain => !!r && r !== 'asking'), good = done.filter((r) => r.ok).length;
  const rest = trains.filter((t) => !picked.some((p) => key(p) === key(t)));
  return (
    <>
      <Title title="Check live trains" sub={trains.length ? `${trains.length} trains running at ${fmt(minutesOf(d))}` : undefined} onBack={goBack} />
      {!trains.length ? <section className="offcard"><h1>No trains now</h1><p>None of the saved trains runs at {fmt(minutesOf(d))}. Try again in the day.</p></section> : (
        <>
          <div className="pagebtn"><button type="button" className="btn solid" onClick={() => void random()} disabled={picked.some((t) => seen[key(t)] === 'asking')}>Check 5 random trains</button></div>
          {picked.length > 0 && (
            <section className="card"><h2 role="status">{done.length < picked.length ? `Checked ${done.length} of ${picked.length}` : `${good} of ${picked.length} have a live report`}</h2><ul className="rows live">{picked.map(row)}</ul></section>
          )}
          {rest.length > 0 && <section className="card"><h2>Running now, tap to check</h2><ul className="rows live">{rest.map(row)}</ul></section>}
          <p className="note">Trains start sending live reports a few minutes after they leave. No report does not mean the train is not running.</p>
        </>
      )}
    </>
  );
}
