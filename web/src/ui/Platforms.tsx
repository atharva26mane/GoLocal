import { useState } from 'react';
import { fmt, sideTrain, stationName, usualPlan, type Leg, type StationCode } from '../core/index.ts';
import { goBack } from '../state/actions.ts';
import { backupsOf, choicesOf, prefs, tripOf, useApp, type State } from '../state/store.ts';
import { Icon } from './icons.tsx';
import { cx, Title } from './kit.tsx';
import { PLACES, platformsOf, type Pf } from './platforms.ts';
import { towards } from './text.ts';

const Arrow = ({ way }: { way: Pf['way'] }) => (
  <svg role="img" aria-label={way === 'left' ? 'Train goes left' : 'Train goes right'} width="40" height="24" viewBox="0 0 40 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
    <path d={way === 'left' ? 'M37 12H4M12 4l-8 8 8 8' : 'M3 12h33M28 4l8 8-8 8'} />
  </svg>
);

/** The usual platforms of a station, with his next trains on them where the timetable knows the number. */
function platforms(s: State, code: StationCode): Pf[] {
  const place = PLACES.find((p) => p.code === code)!, out = place.pf.map((p) => ({ ...p })), named = new Set<string>();
  const trip = tripOf(s), usual = usualPlan({ tt: s.tt, date: s.date, settings: prefs(s), days: s.days });
  const plan = trip && !trip.session.done ? trip.option : s.now < 660 ? usual : null;
  const others = plan?.dir === 'office' || !trip ? [...(plan ? [sideTrain({ tt: s.tt, date: s.date, plan, settings: prefs(s), days: s.days })] : []), ...backupsOf(s), ...choicesOf(s)] : [];
  const put = (l: Leg | undefined, text: string) => {
    if (!l || l.from !== code || l.dep < s.now) return;
    const nos = platformsOf(l);
    if (nos.length !== 1 || named.has(nos[0]!)) return;
    named.add(nos[0]!);
    let p = out.find((x) => x.no === nos[0]);
    if (!p) { p = { no: nos[0]!, to: towards(l, l.to === 'KLMG' ? 'home' : 'office'), way: out[0]!.way, note: '' }; out.push(p); }
    p.note = `${text} ${fmt(l.dep)}`;
  };
  plan?.legs.forEach((l) => put(l, 'Your'));
  others.forEach((o) => put(o?.legs[0], o?.kind === 'direct' ? 'Direct train' : 'Next'));
  return out;
}

/** The platforms of the station he stands at, his own one marked. */
export function PlatformCard({ code, mine }: { code: StationCode; mine: string[] }) {
  const s = useApp((x) => x), place = PLACES.find((p) => p.code === code);
  if (!place) return null;
  return (
    <section className="card pfcard">
      <h2>{stationName(code)} platforms</h2>
      <ul>{platforms(s, code).map((p) => (
        <li key={p.no} className={cx(mine.length === 1 && mine[0] === p.no && 'mine')}><b><span className="sr">Platform </span>{p.no}</b><span>{p.to}<small>{mine.length === 1 && mine[0] === p.no ? 'Your train stops here' : p.note}</small></span><Icon name={p.way} size={24} /></li>
      ))}</ul>
      <p>{place.tip}</p>
    </section>
  );
}

export function Platforms({ station }: { station?: string }) {
  const s = useApp((x) => x);
  const [code, setCode] = useState<StationCode>(PLACES.some((p) => p.code === station) ? station! : 'KLMG');
  return (
    <>
      <Title title="Platforms" onBack={goBack} />
      <div className="tabs" role="group" aria-label="Station">
        {PLACES.map((p) => <button key={p.code} type="button" aria-pressed={p.code === code} onClick={() => setCode(p.code)}>{stationName(p.code)}</button>)}
      </div>
      <h2 className="h2">{stationName(code)}</h2>
      <ul className="pfs">
        {platforms(s, code).map((p) => (
          <li className="pf" key={p.no}>
            <div><span className="no"><span className="sr">Platform </span>{p.no}</span><span className="to">{p.to}<small>{p.note}</small></span><Arrow way={p.way} /></div>
            <div className="track-strip" />
          </li>
        ))}
      </ul>
      <p className="pftip">{PLACES.find((p) => p.code === code)!.tip}</p>
    </>
  );
}
