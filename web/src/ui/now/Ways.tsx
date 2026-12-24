/** "Which way today?" One card for each way, his usual one is picked already. Also when a train is missed or late. */
import { useState } from 'react';
import { evaluate, eveningOptions, fmt, mapsUrl, stationName, wayName, type Option, type StationCode, type Way } from '../../core/index.ts';
import { native } from '../../bridge.ts';
import { atStation as atDigha, cancelTrip, keepPlan, openAboard, take } from '../../state/actions.ts';
import { pickWay, seatOrSoonOf, waysOf } from '../../state/now.ts';
import { ctxOf, prefs, useApp, type State } from '../../state/store.ts';
import { cx } from '../kit.tsx';
import { lateBy, mins, NB, reachOf } from '../text.ts';
import { BigBtn, Frame, Row, Sm } from './kit.tsx';
import { Strip } from './Strip.tsx';
import { finOf, seatWords, whyChoose } from './words.ts';

/** The way as dots with a time and a name. */
export function Chain({ o }: { o: Option }) {
  const end = o.legs.at(-1)!, dots = [...o.legs.map((l, i) => ({ t: l.dep, n: i ? stationName(l.from) : 'You' })), { t: end.arr, n: stationName(end.to) }];
  return <span className="chain num">{dots.map((d, i) => <span key={i} className={i === dots.length - 1 ? 'end' : i ? 'chg' : undefined}><b>{fmt(d.t)}</b><span>{d.n}</span></span>)}</span>;
}
function WayCard({ w, on, s, onPick }: { w: Way; on: boolean; s: State; onPick: () => void }) {
  const o = w.option, p = prefs(s), home = o.dir === 'home', change: StationCode | null = o.legs[1]?.from ?? null, [seat, where] = seatWords(w.seat, w.seat === 'stand' ? null : change), late = lateBy(o, p), soon = home && !w.option.legs[1] ? seatOrSoonOf(s) : null;
  const name = wayName(w.id, o);
  return (
    <button type="button" className={cx('waybtn', on && 'on')} aria-pressed={on} onClick={onPick}
      aria-label={`${name}${w.usual ? ', your usual' : ''}. ${o.legs.map((l) => `${fmt(l.dep)} from ${stationName(l.from)}`).join(', then ')}. ${o.dir === 'office' ? 'At office' : `At ${stationName(o.legs.at(-1)!.to)}`} ${fmt(finOf(o))}${late ? `, ${late} min late` : ''}. ${w.gap == null ? 'No change' : `${w.gap} min to change`}. ${seat}`}>
      <span className="way-top"><span className="way-n">{name}{w.usual && <small>your usual</small>}</span><span className="way-t num">{fmt(finOf(o))}</span></span>
      <Chain o={o} />
      <span className="way-s">{w.gap == null ? 'No change' : `${mins(w.gap)} to change`}. {soon && soon.soon.stand > 0 ? <>You stand about {mins(soon.soon.stand)}</> : <>{seat}<span className="xtra">{where}</span></>}{late > 0 && <b>. {late}{NB}min late</b>}{o.legs.some((l) => l.mayNotRun) && '. May not run every day'}</span>
    </button>
  );
}

const lowerFirst = (n: string) => n.charAt(0).toLowerCase() + n.slice(1);
export function Ways() {
  const s = useApp((x) => x), [pick, setPick] = useState<string | null>(null), x = s.session!, home = x.dir === 'home', ways = waysOf(s), again = !!x.needChoice, picking = home && !x.option && !again;
  const own = x.option && ways.find((w) => w.option.id === x.option!.id), best = [...ways].sort((a, b) => reachOf(a.option) - reachOf(b.option))[0];
  // A way that has gone while he was looking is not picked any more.
  const p = prefs(s), late = (w?: Way) => !w || lateBy(w.option, p) > 0, usual = ways.find((w) => w.usual), mine = usual && late(usual) && !late(best) ? undefined : usual;
  const none = !home && !!best && late(best);
  const on = ways.find((w) => w.id === pick) ?? (none ? best : mine ?? own ?? best), why = again ? whyChoose(s) : null;
  const allLate = !home && ways.length > 0 && ways.every((w) => lateBy(w.option, p) > 0), first = ways[0]?.option.legs[0] ?? x.option?.legs[0];
  const place = first ? stationName(first.from) : stationName(x.from ?? (home ? 'DIGH' : 'KLMG')), from = !home && x.walk ? 'Home' : picking && !x.here ? 'Office' : place;
  const side = `Right side: ${home ? 'at Khandeshwar' : 'at office'}`, url = mapsUrl(s.settings);
  return (
    <Frame tone="white" place={from} className="ways">
      <h1 className="ask2">{why ? (allLate ? 'You will be late today' : why.title) : 'Which way today?'}</h1>
      <p className="tsub">{why ? `${allLate ? `No train reaches office by ${fmt(p.officeBy)} now.` : why.why} ${side}` : side}</p>
      <Strip view={picking ? 'pickhome' : 'choose'} />
      {picking && <Due s={s} />}
      <div className="waylist">{ways.map((w) => <WayCard key={w.id} w={w} s={s} on={w === on} onPick={() => setPick(w.id)} />)}</div>
      {!ways.length && <Sm>{home ? 'No more trains to Khandeshwar in the timetable for today.' : 'No more trains to Digha Gaon in the timetable for this morning.'}</Sm>}
      <div className="tunder">
        {x.needChoice === 'late' && x.option && <button type="button" onClick={keepPlan}>Stay on the {fmt(x.option.legs[0]!.dep)} plan</button>}
        {!home && (allLate || !ways.length) && <button type="button" onClick={() => native().openUrl(url)}>Cab to office in Google Maps</button>}
        {picking && !x.here && <button type="button" onClick={atDigha}>I’m at Digha Gaon already</button>}
        <button type="button" onClick={() => openAboard(x.dir)}>I’m in a train</button>
        {home && <button type="button" onClick={cancelTrip}>{picking ? 'Not leaving now' : 'Stop this trip'}</button>}
      </div>
      {on && <div className="stick"><Row><BigBtn onClick={() => pickWay(on.option)}>Go {on.id === 'other' ? wayName(on.id, on.option) : lowerFirst(wayName(on.id, on.option))}</BigBtn></Row></div>}
    </Frame>
  );
}
/** Its time is over and nobody reports it. He sees the platform, the app does not. */
function Due({ s }: { s: State }) {
  const x = s.session!, p = prefs(s), here = !!x.here, reach = x.startedAt + p.digToOfficeMin;
  const r = eveningOptions({ ...ctxOf(s), leftAt: x.startedAt, at: here || s.now > reach + 3 ? s.now : undefined }).unsure[0];
  if (!r) return null;
  const e = evaluate(r, s.live, s.tt, s.date, s.now, p).legs[0]!;
  return <button type="button" className="strip" onClick={() => take(r)}><span>The {fmt(e.dep)} is due just now. Is it there?</span><b>I’m on it</b></button>;
}
