/** "Where am I, where is the train": two or three stations in a row, one marker each. */
import { fmt, trackOf, type Track as T } from '../core/index.ts';
import { useApp, type Trip } from '../state/store.ts';
import { Icon } from './icons.tsx';
import { NB } from './text.ts';

const stationsText = (n: number) => `${n}${NB}station${n === 1 ? '' : 's'}`;
function headOf(t: T, sure: boolean): string {
  if (t.together) return !sure ? 'By the clock you are here' : t.away > 1 ? `${stationsText(t.away)} to go` : 'Next stop is yours';
  if (t.away < 0) return 'Your train has left';
  if (t.starts) return 'Your train starts here';
  return t.away ? `Your train is ${stationsText(t.away)} away` : 'Your train is at your station';
}

export function Track({ trip, sure = true, sub }: { trip: Trip; sure?: boolean; sub?: string }) {
  const s = useApp((x) => x), t = trackOf({ session: trip.session, option: trip.option, ev: trip.ev, tt: s.tt, live: s.live, now: s.now, stage: trip.stage });
  if (!t || (t.starts && !t.together && t.leg !== trip.option.legs[0])) return null;
  const n = t.nodes.length, at = (p: number) => `${((p + 0.5) / n) * 100}%`, cols = { gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` };
  const you = <span className="chip you" style={{ left: at(t.you) }}><Icon name={t.together ? 'train' : t.walking ? 'walk' : 'man'} size={18} />You</span>;
  return (
    <section className="trackcard" aria-label="Where you and your train are">
      <h2>{headOf(t, sure)}</h2>
      {(sub || t.guess) && <p>{sub ?? 'By the timetable, no live report'}</p>}
      <div className="tk-top">{t.together ? you : t.train != null && <span className="chip train" style={{ left: at(t.train) }}><Icon name="train" size={18} />Train</span>}</div>
      <div className="tk-rail" style={cols}>
        <i style={{ left: at(0), right: at(0) }} />
        {t.together && <i className="gone" style={{ left: at(0), width: `calc(${at(t.you)} - ${at(0)})` }} />}
        {t.nodes.map((x) => <b key={x.code} />)}
      </div>
      <div className="tk-names num" style={cols}>{t.nodes.map((x) => <span key={x.code}>{x.gap > 0 && <em>{x.gap} more</em>}{x.name}<small>{fmt(x.time)}</small></span>)}</div>
      {!t.together && <div className="tk-low">{you}</div>}
    </section>
  );
}
