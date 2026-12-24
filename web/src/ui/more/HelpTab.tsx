/** When something is wrong, and everything that is not needed every day. */
import { useState, type ReactNode } from 'react';
import { fmt, lineText, mapsUrl, stationName, type Leg, type Settings, type StationCode } from '../../core/index.ts';
import { native } from '../../bridge.ts';
import { boardChanged, missed, openAboard, openPage, openSheet, setSchedule } from '../../state/actions.ts';
import { goTab, onTheWay, stopTrip, useBack } from '../../state/nav.ts';
import { news } from '../../state/live.ts';
import { endsAt, isAC, nowOf, platformIsNow } from '../../state/now.ts';
import { getState, isOn, lineNow, tripOf, useApp, type State, type Trip } from '../../state/store.ts';
import { Icon, type IconName } from '../icons.tsx';
import { PLACES, platformsOf } from '../platforms.ts';
import { TestBar } from '../TestTime.tsx';
import { towards } from '../text.ts';

type View = 'list' | 'ac' | 'platform' | 'ends' | 'stopped';
const Tile = ({ icon, name, onClick, warn }: { icon: IconName; name: string; onClick: () => void; warn?: boolean }) => (
  <button type="button" className={`tile${warn ? ' warn' : ''}`} onClick={onClick}><Icon name={icon} size={24} /><span>{name}</span></button>
);
/** One problem fills the sheet, in its own colour, with one way out. */
const Problem = ({ kind, word, text, children, back }: { kind: string; word: string; text: ReactNode; children: ReactNode; back: () => void }) => (
  <section className={`problem ${kind}`} aria-label={word}><h2>{word}</h2><p className="num">{text}</p><div className="acts">{children}<button type="button" className="pbtn edge" onClick={back}>Back</button></div></section>
);

/** Stations where this train can still end before his: the ones behind it are gone. */
function endStations(s: State, t: Trip, i: number, rides: boolean): StationCode[] {
  const leg = t.option.legs[i]!, stops = s.tt.trips.find((x) => x.id === leg.tripId)?.stops ?? [];
  const a = stops.findIndex((x) => x[0] === leg.from), b = stops.findIndex((x) => x[0] === leg.to), late = t.ev.legs[i]!.delay;
  if (a < 0 || b < 0) return [];
  const base = leg.dep - stops[a]![1];
  return stops.slice(a + 1, b).filter((x) => !rides || x[1] + base + late >= s.now).map((x) => x[0]);
}
const homePlace = 'Khandeshwar railway station, Navi Mumbai';
const maps = (p: Settings, home: boolean, mode: 'driving' | 'transit') => mapsUrl(home ? { ...p, officePlace: homePlace } : p).replace('travelmode=driving', `travelmode=${mode}`);

export function HelpTab({ onClose }: { onClose: () => void }) {
  const s = useApp((x) => x), [view, setView] = useState<View>('list'), t = tripOf(s), on = isOn(s), runs = on && !!s.session && !s.session.done;
  const trip = runs && t && t.stage !== 'last' ? t : null, home = (s.session?.dir ?? 'office') === 'home';
  const i = trip ? Math.min(nowOf(s, trip).leg, trip.option.legs.length - 1) : 0, leg: Leg | undefined = trip?.option.legs[i], rides = trip?.stage === 'ride1' || trip?.stage === 'ride2' || trip?.stage === 'stay';
  const last = trip?.option.legs.at(-1);
  const early = trip ? endStations(s, trip, i, rides) : [];
  const back = () => setView('list');
  useBack(view !== 'list', back);
  const then = (f: () => void) => () => { onClose(); f(); };
  const train = leg && trip ? `the ${fmt(leg.dep)} to ${towards(leg, trip.option.dir)}` : '';

  if (view === 'ac' && leg) return (
    <Problem kind="ac" word="AC" back={back} text="A normal second class pass does not work in an AC train.">
      <button type="button" className="pbtn" onClick={then(() => isAC(i))}>Find me another train<small>This one is never shown again</small></button>
      <button type="button" className="pbtn soft" onClick={onClose}>I buy an AC ticket<small>Then stay with {train}</small></button>
    </Problem>
  );
  if (view === 'platform' && leg) {
    const place = PLACES.find((p) => p.code === leg.from), usual = platformsOf(leg), list = place?.pf.map((p) => p.no) ?? ['1', '2', '3', '4'];
    return (
      <Problem kind="pf" word="PLATFORM" back={back} text={<>Where does {train} come today?</>}>
        <div className="pnos">{list.map((no) => <button key={no} type="button" className="pbtn" aria-label={`Platform ${no}`} onClick={then(() => platformIsNow(no))}>{no}{usual.length === 1 && usual[0] === no && <small>usual</small>}</button>)}</div>
        {place && <p className="num">{place.code === 'KLMG' ? 'Both platforms are one island. You only turn around, no stairs.' : place.tip}</p>}
      </Problem>
    );
  }
  if (view === 'ends' && early.length) {
    return (
      <Problem kind="ends" word="ENDS EARLY" back={back} text={<>Where does {train} end today?</>}>
        <div className="pnos wide">{early.map((c) => <button key={c} type="button" className="pbtn" onClick={then(() => endsAt(c))}>{stationName(c)}</button>)}</div>
      </Problem>
    );
  }
  if (view === 'stopped') {
    const line = lineNow(s), said = line?.stopped ? 'Trains on the Harbour line are stopped or cancelled.' : (line && lineText(line)) ? `${lineText(line)}.` : 'No report about it yet. If nothing moves, go another way.';
    const to = home ? 'Khandeshwar' : 'office';
    return (
      <Problem kind="stopped" word="STOPPED" back={back} text={said}>
        <button type="button" className="pbtn go" onClick={() => native().openUrl(maps(s.settings, home, 'driving'))}>Cab to {to}<small>Distance and price in Google Maps</small></button>
        <button type="button" className="pbtn" onClick={() => native().openUrl(maps(s.settings, home, 'transit'))}>Bus to {to}<small>Which bus and when, in Google Maps</small></button>
        <button type="button" className="pbtn soft" onClick={then(() => openLine())}>How the lines run<small>Status and notices of today</small></button>
        {runs && <button type="button" className="pbtn soft" onClick={then(() => openSheet({ name: 'tell' }))}>{home ? 'Tell home I’m late' : 'Tell office I’m late'}</button>}
      </Problem>
    );
  }
  return (
    <>
      {s.test && <TestBar />}
      {trip && leg && (
        <>
          <h2 className="m-head num">What is wrong with the {fmt(leg.dep)}?</h2>
          <div className="tiles">
            <Tile icon="snow" name="It is an AC train" onClick={() => setView('ac')} />
            {!rides && <Tile icon="turn" name="Platform changed" onClick={() => setView('platform')} />}
            {early.length > 0 && <Tile icon="ends" name="It ends early" onClick={() => setView('ends')} />}
            <Tile icon="stop" name="Line stopped" onClick={() => setView('stopped')} />
            <Tile icon="miss" name="I missed it" onClick={then(missed)} />
            {leg === last && trip.session.sameTrain === 'same' && s.now <= trip.ev.legs[i]!.dep + 2 && <Tile icon="line" name="The board changed" onClick={then(() => boardChanged(leg.from))} />}
            <Tile icon="train" name="I’m in another train" onClick={then(() => openAboard(home ? 'home' : 'office'))} />
            <Tile icon="man" name="I’m somewhere else" onClick={then(() => openSheet({ name: 'notOnTrain' }))} />
          </div>
        </>
      )}
      {runs && onTheWay(s) && <button type="button" className="stoptrip" onClick={stopTrip}><Icon name="close" size={24} />Stop trip</button>}
      <h2 className="m-head">{trip ? 'More help' : 'Help'}</h2>
      <div className="tiles">
        {runs && <Tile icon="tell" name="Tell someone" onClick={then(() => openSheet({ name: 'tell' }))} />}
        <Tile icon="map" name="Platforms" onClick={then(() => openPage({ name: 'platforms', station: leg?.from }))} />
        <Tile icon="line" name="Line status" onClick={then(() => openLine())} />
        {!trip && <Tile icon="stop" name="Line stopped" onClick={() => setView('stopped')} />}
        {!trip && <Tile icon="train" name="I’m in a train" onClick={then(() => openAboard(s.now >= 660 ? 'home' : 'office'))} />}
      </div>
      <h2 className="m-head">The app</h2>
      <div className="tiles">
        <Tile icon={on ? 'off' : 'tick'} name={on ? 'Not today' : 'Start today'} onClick={then(() => setSchedule(!on))} />
        <Tile icon="days" name="Days" onClick={then(() => openPage({ name: 'days' }))} />
        <Tile icon="list" name="Trips" onClick={then(() => goTab('trips'))} />
        <Tile icon="gear" name="Settings" onClick={then(() => goTab('settings'))} />
      </div>
    </>
  );
}
/** The sheet shows what is known, and asks once when there is nothing. */
function openLine() { openSheet({ name: 'line' }); if (!lineNow(getState())) void news(true); }
