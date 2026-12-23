/** Test mode: pretends another day and time. Nothing from it is saved. */
import { useState } from 'react';
import { fmt, HOLIDAYS, isOnDay, localDate, parseHM } from '../core/index.ts';
import { goBack } from '../state/actions.ts';
import { addDays, changeTest, clockMs, getState, startTest, stopTest, useApp, type Show } from '../state/store.ts';
import { Seg, Title } from './kit.tsx';
import { shortDate } from './text.ts';

const HMS = 60000;
function go(date: string, min: number, late: number, follow: boolean, show?: Show) {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  startTest({ offset: new Date(y, m - 1, d, 0, min).getTime() - Date.now(), late, follow, ...(show ? { show } : {}) });
}
/** The next day (today too) that is off by itself like a weekend, or a usual working day. */
function day(weekend: boolean): string {
  const today = localDate(new Date());
  for (let i = 0; i < 60; i++) { const d = addDays(today, i); if (weekend ? !isOnDay(d, null, {}) : isOnDay(d, null, {}) && isOnDay(d, null, getState().days)) return d; }
  return today;
}
/** Two days before the next public holiday on a weekday, so the question comes. */
function beforeHoliday(): string {
  const today = localDate(new Date()), h = HOLIDAYS.find((x) => addDays(x.date, -2) >= today && isOnDay(x.date, null, {}));
  return h ? addDays(h.date, -2) : today;
}
interface Quick { name: string; time: string; weekend?: boolean; late?: number; follow?: boolean; show?: Show }
const QUICK: Quick[] = [
  { name: 'Before leaving home', time: '07:05' }, { name: 'At Khandeshwar station', time: '07:17' }, { name: 'First train is late', time: '07:17', late: 15 },
  { name: 'Changing at Panvel', time: '07:30' }, { name: 'On the train to office', time: '08:05' }, { name: 'Still at home, late', time: '08:16', follow: false },
  { name: 'Leaving office', time: '18:00' }, { name: 'Weekend', time: '10:00', weekend: true },
];
/** The cards that come only on special days. */
const CARDS: Quick[] = [
  { name: 'Last call', time: '07:14', show: 'call' }, { name: 'No sign of my train', time: '07:17', show: 'sign' }, { name: 'Did I miss it?', time: '07:27', show: 'place' },
  { name: 'Problem on the line', time: '07:12', show: 'line' }, { name: 'Is the office closed?', time: '07:05', show: 'holiday' }, { name: 'Train pass ends soon', time: '07:05', show: 'pass' },
];
export function TestTime() {
  const real = useApp((s) => s.test === null);
  const [date, setDate] = useState(() => localDate(new Date())), [time, setTime] = useState('07:17'), [late, setLate] = useState(0);
  const row = (q: Quick) => (
    <li key={q.name}><button type="button" className="srow" onClick={() => go(q.show === 'holiday' ? beforeHoliday() : day(!!q.weekend), parseHM(q.time)!, q.late ?? 0, q.follow ?? true, q.show)}>
      <span>{q.name}</span><span className="v">{fmt(parseHM(q.time)!)}</span></button></li>
  );
  const min = parseHM(time), ok = min != null && /^\d{4}-\d\d-\d\d$/.test(date);
  return (
    <>
      <Title title="Try another time" sub="Nothing here is saved" onBack={goBack} />
      <ul className="group">{QUICK.map(row)}</ul>
      <h2 className="sec">Cards for special days</h2>
      <ul className="group">{CARDS.map(row)}</ul>
      <h2 className="sec">Any day and time</h2>
      <form className="group form" onSubmit={(e) => { e.preventDefault(); if (ok) go(date, min!, late, true); }}>
        <div className="fields">
          <label className="field">Day<input type="date" value={date} onChange={(e) => setDate(e.target.value)} required /></label>
          <label className="field">Time<input type="time" value={time} onChange={(e) => setTime(e.target.value)} required /></label>
        </div>
        <div className="field"><span>My first train is</span>
          <Seg even label="My first train is" value={late} onChange={setLate} options={[{ v: 0, n: 'On time' }, { v: 8, n: '8 min late' }, { v: 15, n: '15 min late' }]} /></div>
        <button type="submit" className="btn solid" disabled={!ok}>Start</button>
      </form>
      {!real && <div className="pagebtn below"><button type="button" className="btn line" onClick={stopTest}>Stop the test</button></div>}
    </>
  );
}

export function TestBar() {
  const test = useApp((s) => s.test), date = useApp((s) => s.date), now = useApp((s) => s.now);
  if (!test) return null;
  return (
    <div className="testbar" role="region" aria-label="Test mode">
      <div><b className="num">Test: {shortDate(date)}, {fmt(now)}</b><br />Nothing is saved</div>
      <button type="button" className="soft" aria-label="Go 5 minutes ahead" onClick={() => changeTest({ offset: clockMs(test) + 5 * HMS - Date.now() })}>+5 min</button>
      <button type="button" onClick={stopTest}>Stop</button>
    </div>
  );
}
