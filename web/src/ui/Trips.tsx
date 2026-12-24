import { useState } from 'react';
import { daySettings, fmt, stationName, yourTrains, type TripRecord } from '../core/index.ts';
import { closeSheet, deleteTrip, openPage, openSheet } from '../state/actions.ts';
import { useBack } from '../state/nav.ts';
import { useApp } from '../state/store.ts';
import { NavRow, Sheet, Title } from './kit.tsx';
import { CROWD } from './parts.tsx';
import { cap, lateText, mins, shortDate } from './text.ts';

const seatText = (r: TripRecord) => (r.seat === 'seat' ? 'Seat' : r.seat === 'standing' ? 'Standing' : null);
/** "Seat from Nerul", "Stood 24 min": the short fact for the list. */
const seatLong = (r: TripRecord) => (r.seat === 'seat' && r.seatAt && r.seatAt !== r.mainFrom ? `Seat from ${stationName(r.seatAt)}` : r.seat === 'standing' && r.stood ? `Stood ${mins(r.stood)}` : seatText(r));
const place = (r: TripRecord) => `${r.dir === 'office' ? 'Office' : 'Home'} ${fmt(r.reachedAt)}`;

export function Trips() {
  const trips = useApp((s) => s.trips), settings = useApp((s) => s.settings), marks = useApp((s) => s.days), officeBy = settings.officeBy;
  if (!trips.length) return (
    <>
      <Title title="Trips" />
      <section className="offcard"><h1>No trips yet</h1><p>When you reach office or home, the trip is saved here by itself.</p></section>
    </>
  );
  const office = trips.filter((t) => t.dir === 'office'), early = office.filter((t) => t.reachedAt <= daySettings(settings, marks, t.date).officeBy);
  const asked = trips.filter((t) => t.seat), seats = asked.filter((t) => t.seat === 'seat');
  const days: { date: string; list: TripRecord[] }[] = [];
  for (const t of trips) { const d = days.at(-1); if (d?.date === t.date) d.list.push(t); else days.push({ date: t.date, list: [t] }); }
  // Newest day first, inside a day the morning first.
  days.forEach((d) => d.list.sort((a, b) => a.reachedAt - b.reachedAt));
  return (
    <>
      <Title title="Trips" sub={trips.length === 1 ? '1 trip saved in this phone' : `${trips.length} trips saved in this phone`} />
      <div className="stats">
        <div className="stat"><b>{office.length ? `${early.length} of ${office.length}` : 'None'}</b><span>{office.length ? `days in office before ${fmt(officeBy)}` : 'office trips yet'}</span></div>
        <div className="stat"><b>{asked.length ? `${seats.length} of ${asked.length}` : 'None'}</b><span>{asked.length ? 'trips with a seat' : 'seat answers yet'}</span></div>
      </div>
      <ul className="group gap"><NavRow icon="seat" tone="blue" label="Which train has a seat?" sub="Seat chance and crowd, from your trips" onClick={() => openPage({ name: 'crowd' })} /></ul>
      <YourTrains trips={trips} />
      <div className="triplist">
        {days.map((d) => (
          <section key={d.date}>
            <h2>{shortDate(d.date)}</h2>
            {d.list.map((t) => (
              <button type="button" className="trip" key={t.id} onClick={() => openSheet({ name: 'trip', id: t.id })}>
                <span>{fmt(t.mainDep)} from {stationName(t.mainFrom)}
                  <small>{seatText(t) && `${seatLong(t)}, `}<b className={t.delayMin > 0 ? 'late' : undefined}>{seatText(t) ? (t.delayMin > 0 ? lateText(t.delayMin) : 'On time') : cap(lateText(t.delayMin))}</b>{t.overshot && <b className="late">, missed the stop</b>}</small>
                </span>
                <span>{place(t)}</span>
              </button>
            ))}
          </section>
        ))}
      </div>
    </>
  );
}

/** Facts about the trains he takes, the most used first. */
function YourTrains({ trips }: { trips: TripRecord[] }) {
  const [all, setAll] = useState(false), list = yourTrains(trips);
  const text = (r: (typeof list)[number]) => [r.answered ? `Seat ${r.seats} of ${r.answered}` : 'No seat answers', `${r.n > 2 ? 'usually ' : ''}${lateText(r.avgDelay)}`].join(', ');
  return (
    <section className="card trains">
      <div className="cardhead"><h2>Your trains</h2>{list.length > 3 && <button type="button" className="cardbtn" onClick={() => setAll(!all)}>{all ? 'Less' : 'Show all'}</button>}</div>
      <ul className="rows">{(all ? list.slice(0, 20) : list.slice(0, 3)).map((r) => (
        <li key={r.dir + r.mainFrom + r.tripId + r.mainDep}><div className="trainrow"><span>{fmt(r.mainDep)} from {stationName(r.mainFrom)}<small>{text(r)}</small></span><span>{r.n === 1 ? '1 trip' : `${r.n} trips`}</span></div></li>
      ))}</ul>
    </section>
  );
}

export function TripSheet({ id }: { id: string }) {
  const t = useApp((s) => s.trips.find((x) => x.id === id));
  const [sure, setSure] = useState(false);
  useBack(sure, () => setSure(false));
  if (!t) return null;
  const mid = t.trains.length > 1 ? stationName(t.trains.at(-1)!.from) : null;
  const facts: [string, string][] = [
    ['Day', shortDate(t.date)],
    ...t.trains.map((x, i): [string, string] => [t.trains.length > 1 ? (i ? 'Second train' : 'First train') : 'Train', `${fmt(x.dep)} from ${stationName(x.from)}`]),
    ['Train was', lateText(t.delayMin)],
    ['Reached', place(t)],
    ['Seat', t.seat === 'seat' && t.seatAt ? (t.seatAt === t.mainFrom ? 'From the start' : `Got it at ${stationName(t.seatAt)}`) : seatText(t) ?? 'Not answered'],
    ...(t.stood != null && t.seat ? [['You stood', t.stood ? mins(t.stood) : 'Not at all'] as [string, string]] : []),
    ...(t.out ? [['Getting down', { easy: 'Easy', push: 'Had to push', stuck: 'Could not get down' }[t.out]] as [string, string]] : []),
    ...(t.overshot ? [['Missed your stop', stationName(t.overshot)] as [string, string]] : []),
    ...(t.downs?.length ? [['Many got down at', t.downs.map((c) => stationName(c)).join(', ')] as [string, string]] : []),
    ...(mid && t.kind === 'seat' ? [[`At ${mid}`, t.sameTrain === 'same' ? 'Same train' : t.sameTrain === 'changed' ? 'Changed train' : 'Not answered'] as [string, string]] : []),
    ...(t.became ? [['First train went on to', `${stationName(t.became.to)}${t.became.dep == null ? '' : ` ${fmt(t.became.dep)}`}`] as [string, string]] : []),
    ...(t.pf ? [[`Platform of the ${fmt(t.mainDep)}`, t.pf] as [string, string]] : []),
  ];
  return (
    <Sheet title={`${fmt(t.mainDep)} from ${stationName(t.mainFrom)}`} onClose={closeSheet}>
      <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      {t.crowd && <section className="crowdlist"><h3>Crowd at each station</h3>{t.crowd.map((c) => <div key={c.at}><span className="t">{fmt(c.t)}</span><span>{stationName(c.at)}</span><span className="meter" aria-hidden="true"><i className={`l${c.level}`} /></span><b>{CROWD[c.level - 1]!.short}</b></div>)}</section>}
      {sure ? (
        <div className="btns">
          <button type="button" className="btn mute" onClick={() => setSure(false)}>Keep it</button>
          <button type="button" className="btn danger" onClick={() => deleteTrip(t.id)}>Yes, delete</button>
        </div>
      ) : (
        <div className="btns">
          <button type="button" className="btn mute" onClick={() => setSure(true)}>Delete trip</button>
          <button type="button" className="btn solid" onClick={closeSheet}>Close</button>
        </div>
      )}
    </Sheet>
  );
}
