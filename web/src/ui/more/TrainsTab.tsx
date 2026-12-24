/** All his ways with the time he gets there, and what happens when he misses the first train. A tap takes it. */
import { effectiveDelay, evaluate, fmt, stationName, wayName, wayOf, type Option, type Way } from '../../core/index.ts';
import { openPage } from '../../state/actions.ts';
import { pickWay, quickerOf, waysOf } from '../../state/now.ts';
import { choicesOf, ctxOf, prefs, tripOf, useApp, type State } from '../../state/store.ts';
import { cx } from '../kit.tsx';
import { WayLine } from '../parts.tsx';
import { lateBy, NB, reachOf } from '../text.ts';

const legsText = (o: Option) => o.legs.map((l) => `${fmt(l.dep)} from ${stationName(l.from)} to ${stationName(l.to)}`).join(', ');
const key = (o: Option) => o.legs.map((l) => l.tripId + l.from).join('+');
/** "the 7:32 and the 7:43" */
const trainsText = (o: Option) => o.legs.map((l) => `the ${fmt(l.dep)}`).join(' and ');

function WayCard({ s, w, mine, onTake }: { s: State; w: Pick<Way, 'option' | 'id'> & { next?: Option | null }; mine: boolean; onTake?: (o: Option) => void }) {
  const c = ctxOf(s), was = evaluate(w.option, c.live ?? {}, c.tt, c.date, c.now, c.settings), o: Option = { ...w.option, expected: was.reachPlace }, d = effectiveDelay(o.legs[0]!, c.live ?? {}, c.tt, c.date, c.now).delay, late = lateBy(o, c.settings), first = fmt(o.legs[0]!.dep);
  const body = (
    <>
      <span className="top"><b>{wayName(w.id, o)}</b><b className="fin num">{fmt(reachOf(o))}</b></span>
      <span className="legline num">{legsText(o)}</span>
      {d > 0 && <span className="num">The {first} comes {fmt(o.legs[0]!.dep + d)}, {d}{NB}min{NB}late</span>}
      {late > 0 && <span className="warn num">{late} min late at office</span>}
      {w.next !== undefined && <span className="num">{w.next ? `If you miss it: take ${trainsText(w.next)}, there at ${fmt(reachOf(w.next))}` : 'If you miss it: no other train this way'}</span>}
    </>
  );
  return <li>{onTake ? <button type="button" className={cx('waycard', mine && 'mine')} aria-pressed={mine} onClick={() => onTake(w.option)}>{body}</button> : <div className={cx('waycard', mine && 'mine')}>{body}</div>}</li>;
}

export function TrainsTab({ onClose }: { onClose: () => void }) {
  const s = useApp((x) => x), t = tripOf(s), plan = t && !t.session.done ? t.option : null, sits = t?.stage === 'ride2' || t?.stage === 'stay' || t?.stage === 'last';
  const ways = sits ? [] : waysOf(s), take = s.session && !s.session.done ? (o: Option) => { onClose(); if (!plan || key(o) !== key(plan)) pickWay(o); } : undefined;
  const dir = ways[0]?.option.dir ?? plan?.dir ?? 'office', seen = new Set([...ways.map((w) => key(w.option)), ...(plan ? [key(plan)] : [])]);
  // Still at home: a train that goes before he can be there is no choice.
  const soonest = s.now + (t?.stage === 'home' ? prefs(s).homeWalkMin : 0), later = sits || !take ? [] : choicesOf(s).filter((o) => o.legs[0]!.dep + effectiveDelay(o.legs[0]!, s.live, s.tt, s.date, s.now).delay >= soonest && !seen.has(key(o)) && seen.add(key(o))).slice(0, 6).sort((a, b) => a.legs[0]!.dep - b.legs[0]!.dep);
  const own = plan && !ways.some((w) => key(w.option) === key(plan)), p = prefs(s);
  return (
    <>
      <h2 className="m-head">{!ways.length && !plan ? 'No trains now' : sits ? 'The way you are on' : `All your ways, with the time ${dir === 'office' ? 'at office' : 'at home'}`}</h2>
      <ul className="waycards">
        {own && <WayCard s={s} mine w={{ option: plan, id: wayOf(plan) }} />}
        {ways.map((w) => <WayCard key={w.id + key(w.option)} s={s} w={w} mine={!!plan && key(plan) === key(w.option)} onTake={take} />)}
      </ul>
      {later.length > 0 && <><h3 className="m-sub">Other trains</h3><ul className="rows laters">{later.map((o) => <WayLine key={o.id} o={o} settings={p} full onTake={take!} />)}</ul></>}
      {ways.length > 0 && !take && <p className="m-note">{dir === 'home' ? 'To take one, tap “I’m leaving” first.' : 'Your next trip starts by itself.'}</p>}
      {!!quickerOf(s) && <button type="button" className="btn solid quickbtn" onClick={() => { onClose(); openPage({ name: 'quicker' }); }}>Go quicker</button>}
      {!ways.length && <p className="m-note">{sits ? 'Got down already, or in another train? Tap Help.' : 'When the next trip starts, your ways stand here.'}</p>}
    </>
  );
}
