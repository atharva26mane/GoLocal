/** He has to pick: the train is late, he missed it, or nothing reaches the office in time. */
import { choicesFor, effectiveDelay, evaluate, fmt, mapsUrl, runsOn, stationName, type Option } from '../core/index.ts';
import { native } from '../bridge.ts';
import { cancelTrip, keepPlan, openAboard, openSheet, take } from '../state/actions.ts';
import { choicesOf, ctxOf, prefs, tripOf, useApp, type State } from '../state/store.ts';
import { Cards } from './Cards.tsx';
import { Card, cx } from './kit.tsx';
import { OptionCard, WayLine } from './parts.tsx';
import { lateBy, reachOf } from './text.ts';

/** "The 7:32 is behind it, so it will be late too." */
function behindText(s: State, late: Option): string {
  const a = late.legs[0]!, c = ctxOf(s);
  const later = choicesFor({ ...s.session!, option: null, needChoice: 'missed', from: a.from, missed: [...s.session!.missed, a.tripId] }, { ...c, live: undefined })
    .filter((o) => o.legs.length > 1 && o.legs[0]!.to === a.to && o.legs[0]!.dep > a.dep).sort((x, y) => x.legs[0]!.dep - y.legs[0]!.dep)[0];
  if (!later || effectiveDelay(later.legs[0]!, s.live, s.tt, s.date, s.now).source !== 'behind') return '';
  return ` The ${fmt(later.legs[0]!.dep)} is behind it, so it will be late too.`;
}
function words(s: State): { title: string; text: string } {
  const session = s.session!, trip = tripOf(s);
  if (session.needChoice === 'late' && trip) {
    const i = trip.ev.brokenAt ?? 1, a = trip.option.legs[i - 1]!, b = trip.option.legs[i]!, d = trip.ev.legs[i - 1]!.delay;
    return { title: d > 0 ? `The ${fmt(a.dep)} is ${d} min late` : `Too short to change at ${stationName(b.from)}`, text: `You would miss the ${fmt(b.dep)} at ${stationName(b.from)}.${behindText(s, trip.option)} Pick one.` };
  }
  if (session.needChoice === 'gone' && trip) {
    const l = trip.option.legs.find((x) => !s.tt.trips.some((t) => t.id === x.tripId && runsOn(t, s.date))) ?? trip.option.legs[0]!;
    return { title: `The ${fmt(l.dep)} is not in the timetable now`, text: 'Pick another train.' };
  }
  const m = session.missedLegs?.at(-1);
  if (m) return { title: `You missed the ${fmt(m.dep)}`, text: 'Pick your next train.' };
  return { title: 'Pick your train', text: `It is ${fmt(s.now)}. Your usual train is gone.` };
}

export function Choose() {
  const s = useApp((x) => x);
  const settings = prefs(s), session = s.session!, list = choicesOf(s), home = session.dir === 'home', w = words(s);
  const kinds = new Set<string>(), firsts = list.filter((o) => !kinds.has(o.kind) && kinds.add(o.kind));
  const ev = (o: Option) => evaluate(o, s.live, s.tt, s.date, s.now, settings);
  const allLate = !home && list.length > 0 && list.every((o) => lateBy(o, settings) > 0);
  const cards = home ? firsts.slice(0, 2) : allLate ? firsts.slice(0, 1) : firsts.filter((o) => !lateBy(o, settings)).slice(0, 2);
  const rows = (home ? list : firsts).filter((o) => !cards.includes(o)).slice(0, home ? 4 : 2);
  const seat = cards.find((o) => o.kind === 'seat'), direct = cards.find((o) => o.kind === 'direct');
  const faster = home && seat && direct ? reachOf(seat) - reachOf(direct) : 0;
  const lateFirst = session.needChoice === 'late' && s.session!.option;
  return (
    <>
      <div className={cx('alertbox', allLate && 'red')} role="status">
        <h1>{allLate ? 'You will be late today' : w.title}</h1>
        <p>{allLate ? `${lateFirst ? `${w.title}.` : `It is ${fmt(s.now)}.`} No train reaches office by ${fmt(settings.officeBy)} now.` : w.text}</p>
      </div>
      {cards.map((o) => (
        <OptionCard key={o.id} o={o} ev={ev(o)} settings={settings} onTake={take}
          title={allLate ? 'Fastest train' : o.kind === 'direct' && faster > 0 ? `Faster by ${faster} min` : undefined}
          tag={allLate && o.kind === 'direct' ? 'No change, may have to stand' : undefined} />
      ))}
      {rows.length > 0 && <Card gap="t12" title="Next choice">{rows.map((o) => <WayLine key={o.id} o={o} settings={settings} full onTake={take} />)}</Card>}
      {!list.length && <p className="note">No more trains in the timetable for today.</p>}
      <Cards where="below" view="choose" />
      {(allLate || (!home && !list.length)) && <CabCard />}
      {home && !list.length && <button type="button" className="btn plain foot" onClick={cancelTrip}>Stop this trip</button>}
      {lateFirst && <button type="button" className="btn plain foot" onClick={keepPlan}>Stay on the {fmt(lateFirst.legs[0]!.dep)} plan</button>}
      <div className="feet">
        <button type="button" className="btn plain" onClick={() => openAboard(session.dir)}>I’m in a train</button>
        <button type="button" className="btn plain" onClick={() => openSheet({ name: 'tell' })}>Tell someone</button>
      </div>
    </>
  );
}

function CabCard() {
  const url = mapsUrl(useApp((s) => s.settings));
  return (
    <section className="opt cab">
      <div><h2>Cab to office</h2><div className="tag">Google Maps shows the distance and time from where you are.</div></div>
      <a className="btn line" href={url} target="_blank" rel="noreferrer" onClick={(e) => { e.preventDefault(); native().openUrl(url); }}>Open Google Maps</a>
    </section>
  );
}
