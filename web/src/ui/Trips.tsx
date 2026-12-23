import { useState } from 'react';
import { fmt, stationName, type TripRecord } from '../core/index.ts';
import { closeSheet, deleteTrip, openSheet } from '../state/actions.ts';
import { useApp } from '../state/store.ts';
import { Sheet, Title } from './kit.tsx';
import { cap, lateText, shortDate } from './text.ts';

const seatText = (r: TripRecord) => (r.seat === 'seat' ? 'Seat' : r.seat === 'standing' ? 'Standing' : null);
const place = (r: TripRecord) => `${r.dir === 'office' ? 'Office' : 'Home'} ${fmt(r.reachedAt)}`;

export function Trips() {
  const trips = useApp((s) => s.trips), officeBy = useApp((s) => s.settings.officeBy);
  if (!trips.length) return (
    <>
      <Title title="Trips" />
      <section className="offcard"><h1>No trips yet</h1><p>When you reach office or home, the trip is saved here by itself.</p></section>
    </>
  );
  const office = trips.filter((t) => t.dir === 'office'), early = office.filter((t) => t.reachedAt <= officeBy);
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
      <div className="triplist">
        {days.map((d) => (
          <section key={d.date}>
            <h2>{shortDate(d.date)}</h2>
            {d.list.map((t) => (
              <button type="button" className="trip" key={t.id} onClick={() => openSheet({ name: 'trip', id: t.id })}>
                <span>{fmt(t.mainDep)} from {stationName(t.mainFrom)}
                  <small>{seatText(t) && `${seatText(t)}, `}<b className={t.delayMin > 0 ? 'late' : undefined}>{seatText(t) ? (t.delayMin > 0 ? lateText(t.delayMin) : 'On time') : cap(lateText(t.delayMin))}</b></small>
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

export function TripSheet({ id }: { id: string }) {
  const t = useApp((s) => s.trips.find((x) => x.id === id));
  const [sure, setSure] = useState(false);
  if (!t) return null;
  const mid = t.trains.length > 1 ? stationName(t.trains.at(-1)!.from) : null;
  const facts: [string, string][] = [
    ['Day', shortDate(t.date)],
    ...t.trains.map((x, i): [string, string] => [t.trains.length > 1 ? (i ? 'Second train' : 'First train') : 'Train', `${fmt(x.dep)} from ${stationName(x.from)}`]),
    ['Train was', lateText(t.delayMin)],
    ['Reached', place(t)],
    ['Seat', seatText(t) ?? 'Not answered'],
    ...(mid && t.kind === 'seat' ? [[`At ${mid}`, t.sameTrain === 'same' ? 'Same train' : t.sameTrain === 'changed' ? 'Changed train' : 'Not answered'] as [string, string]] : []),
  ];
  return (
    <Sheet title={`${fmt(t.mainDep)} from ${stationName(t.mainFrom)}`} onClose={closeSheet}>
      <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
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
