/** The main screen while a trip runs: what is now, the whole way, and the way out. */
import { fmt, stationName, stepsFor, type Step } from '../../core/index.ts';
import { openPage, openSheet } from '../../state/actions.ts';
import { openTrip, stopTrip } from '../../state/nav.ts';
import { nowOf, quickerOf } from '../../state/now.ts';
import { prefs, tripOf, useApp, type State, type Trip } from '../../state/store.ts';
import { cx } from '../kit.tsx';
import { mins, NB } from '../text.ts';
import { BigBtn, Frame, Gap, Row, type Tone } from './kit.tsx';
import { DayChip } from './Start.tsx';
import { Strip } from './Strip.tsx';
import { boardOf, whyChoose } from './words.ts';

/** The screen he would see in the trip, in one word and one line, in its own colour. */
export function inShort(s: State, t: Trip | null): { tone: Tone; word: string; text: string } {
  if (!t || s.session!.needChoice) return { tone: 'wait', word: 'PICK A TRAIN', text: whyChoose(s).title };
  const n = nowOf(s, t), o = t.option, l = o.legs[n.leg] ?? o.legs.at(-1)!, e = t.ev.legs[n.leg] ?? t.ev.legs.at(-1)!, from = stationName(l.from), to = stationName(l.to), out = `Get down at ${to}, ${fmt(e.arr)}`, train = `The ${fmt(l.dep)} to ${boardOf(o, n.leg)}`;
  switch (n.id) {
    case 'ways': return { tone: 'wait', word: 'WHICH WAY?', text: 'Pick your way to office' };
    case 'walk': return { tone: 'wait', word: 'WALK', text: `To ${from} station, for the ${fmt(l.dep)}` };
    case 'look': return { tone: 'look', word: 'LOOK UP', text: `Read the board at ${to}` };
    case 'ride': return { tone: 'wait', word: 'RIDE', text: `Change at ${to}, ${fmt(e.arr)}` };
    case 'hop': return { tone: 'down', word: 'CHANGE', text: out };
    case 'next': return { tone: 'next', word: 'CATCH IT', text: `${train}, from ${from}` };
    case 'platform': return { tone: 'next', word: 'YOU ARE IN', text: `${train}. Which platform was it?` };
    case 'unsure': return { tone: 'wait', word: 'ARE YOU IN?', text: train };
    case 'ask': return { tone: 'stuck', word: 'SEAT?', text: 'Are you sitting or standing?' };
    case 'bag': return { tone: 'stand', word: 'BAG?', text: 'Is your bag on the rack?' };
    case 'stand': case 'near': return { tone: 'stand', word: 'STAND', text: out };
    case 'seat': case 'sit': return { tone: 'seat', word: 'SIT', text: out };
    case 'down': return { tone: 'down', word: 'GET DOWN', text: `${to} is next` };
    case 'stuck': return { tone: 'stuck', word: 'STAY CALM', text: `Get down at ${stationName(t.session.stuck?.next ?? l.to)}` };
    default: return { tone: 'wait', word: 'WAIT', text: `${train}, from ${from}` };
  }
}
/** "There at 8:41, 19 min early." Null while he still has to pick a train, or sits in the wrong place. */
function thereText(s: State, t: Trip | null): string | null {
  if (!t || s.session!.needChoice) return null;
  const at = t.session.stuck ? t.session.stuck.option?.reachPlace : t.ev.reachPlace, off = at == null ? 0 : prefs(s).officeBy - at;
  if (at == null) return null;
  return t.option.dir === 'home' ? `Home at ${fmt(at)}.` : `Office at ${fmt(at)}, ${off > 0 ? `${mins(off)} early` : off < 0 ? `${mins(-off)} late` : `on${NB}time`}.`;
}
const Dot = ({ x }: { x: Step }) => (
  <li className={x.state} aria-current={x.state === 'now' ? 'step' : undefined}><b>{fmt(x.time)}</b><i aria-hidden="true" /><span>{x.title}{x.delay > 0 && x.id === 'board' && <small>{x.delay} min late</small>}</span></li>
);

export function Running() {
  const s = useApp((x) => x), t = tripOf(s), x = s.session!, home = x.dir === 'home', quick = !!quickerOf(s), now = inShort(s, t), there = thereText(s, t);
  // After a missed stop the old list is wrong, and the way back is only one or two stations.
  const steps = t && !x.needChoice && !x.stuck ? stepsFor(x, t.ev, s.now, prefs(s), s.days) : [];
  return (
    <Frame tone="white" place="" chip={<DayChip s={s} light />} className="running">
      <h1 className="ask2">{home ? 'On the way home' : 'On the way to office'}</h1>
      {there && <p className="tsub num">{there}</p>}
      <button type="button" className={cx('nowcard', `t-${now.tone}`)} onClick={openTrip}>
        <span><small>Now</small><b>{now.word}</b><span className="num">{now.text}</span></span>
        <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
      </button>
      {steps.length > 0 && <ol className="wholeway num" aria-label="The whole way">{steps.map((y) => <Dot key={y.key} x={y} />)}</ol>}
      <Gap /><Strip view="running" />
      <Row><BigBtn onClick={openTrip}>Open trip</BigBtn><BigBtn kind="line" onClick={stopTrip}>Stop trip</BigBtn></Row>
      <div className="tunder">{quick && <button type="button" onClick={() => openPage({ name: 'quicker' })}>Go quicker</button>}<button type="button" onClick={() => openSheet({ name: 'notOnTrain' })}>I’m somewhere else</button></div>
    </Frame>
  );
}
