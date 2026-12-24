/** The calendar: leave, holidays, a Saturday in office, another office time for one day. */
import { useRef, useState } from 'react';
import { fmt, HOLIDAYS, holidayOn, isOnDay, usualPlan, type DayKind, type Days as Marks, type Holiday } from '../core/index.ts';
import { closeSheet, leaveAround, markDays, openSheet } from '../state/actions.ts';
import { goBack } from '../state/nav.ts';
import { LIMITS } from '../state/saved.ts';
import { addDays, useApp, type State } from '../state/store.ts';
import { Chevron, Choice, cx, Sheet, Stepper, Title } from './kit.tsx';
import { longDate, monthName, shortDate } from './text.ts';

const ymd = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const WEEK = [['M', 'Monday'], ['T', 'Tuesday'], ['W', 'Wednesday'], ['T', 'Thursday'], ['F', 'Friday'], ['S', 'Saturday'], ['S', 'Sunday']] as const;
const WORD: Record<DayKind, string> = { leave: 'Leave', holiday: 'Holiday', work: 'Working day' };

/** What he marked: "Leave", "Holiday", "Working day", "Office by 8:30". Empty on a usual day. */
export function markText(days: Marks, date: string): string {
  const m = days[date];
  if (!m) return '';
  const by = m.officeBy != null && m.kind === 'work' ? `Office by ${fmt(m.officeBy)}` : '';
  return m.kind === 'work' && isOnDay(date, null, {}) ? by : [WORD[m.kind], by].filter(Boolean).join(', ');
}
/** Marked days from today on, for the row in Settings. */
export const marksAhead = (s: State) => Object.keys(s.days).filter((d) => d >= s.date && markText(s.days, d)).length;

export function Days() {
  const s = useApp((x) => x), [ty, tm] = s.date.split('-').map(Number) as [number, number];
  const [at, setAt] = useState({ y: ty, m: tm - 1 });
  const first = (at.y - ty) * 12 + at.m - (tm - 1), canBack = first > -12, canNext = first < 18;
  const move = (n: number) => { if (n < 0 ? canBack : canNext) setAt(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; }); };
  const touch = useRef<{ x: number; y: number } | null>(null);
  const lead = (new Date(at.y, at.m, 1).getDay() + 6) % 7, count = new Date(at.y, at.m + 1, 0).getDate();
  const month = Array.from({ length: count }, (_, i) => ymd(at.y, at.m, i + 1));
  // Days of one leave are one line: "Mon 28 Dec to Thu 31 Dec".
  const rows: { date: string; to: string; h?: Holiday; mark: string }[] = [];
  for (const date of month) {
    const h = HOLIDAYS.find((x) => x.date === date), mark = markText(s.days, date), last = rows.at(-1);
    if (!h && !mark) continue;
    if (last && !h && !last.h && mark === last.mark && mark === 'Leave' && leaveAround(s.days, date).from <= last.date) last.to = date; else rows.push({ date, to: date, h, mark });
  }
  return (
    <>
      <Title title="Days" sub="Tap a day to change it" onBack={goBack} />
      <section className="cal" aria-label="Calendar"
        onTouchStart={(e) => { const t = e.touches[0]!; touch.current = { x: t.clientX, y: t.clientY }; }}
        onTouchEnd={(e) => {
          const a = touch.current, b = e.changedTouches[0]!;
          touch.current = null;
          if (a && Math.abs(b.clientX - a.x) > 60 && Math.abs(b.clientY - a.y) < 50) move(b.clientX < a.x ? 1 : -1);
        }}>
        <div className="calhead">
          <button type="button" className="back" aria-label="Month before" disabled={!canBack} onClick={() => move(-1)}><Chevron back /></button>
          <h2 aria-live="polite">{monthName(at.y, at.m)}</h2>
          <button type="button" className="back" aria-label="Next month" disabled={!canNext} onClick={() => move(1)}><Chevron /></button>
        </div>
        <div className="grid" aria-hidden="true">{WEEK.map(([n, full]) => <span className="wd" key={full}>{n}</span>)}</div>
        <div className="grid days" key={`${at.y}-${at.m}`}>
          {month.map((date, i) => <Day key={date} date={date} s={s} col={i ? undefined : lead + 1} />)}
        </div>
        <ul className="legend">
          <li><i className="leave" />Leave</li><li><i className="holiday" />Holiday</li><li><i className="work" />Working day</li><li><i className="public" />Public holiday</li>
        </ul>
      </section>
      {rows.length > 0 ? (
        <section className="card"><h2>In this month</h2><ul className="rows">{rows.map((r) => (
          <li key={r.date}><span className="line cal-line"><span className="m">{shortDate(r.date)}{r.to > r.date ? ` to ${shortDate(r.to)}` : ''}{r.h && <small>{r.h.name}{r.h.approx ? ', date may change' : ''}</small>}</span>{r.mark && <span className="r">{r.mark}</span>}</span></li>
        ))}</ul></section>
      ) : <p className="note">No public holiday in this month.</p>}
      <p className="note">On a public holiday the app asks if your office is closed. Weekends are off by themselves.</p>
    </>
  );
}

function Day({ date, s, col }: { date: string; s: State; col?: number }) {
  const m = s.days[date], h = holidayOn(date), past = date < s.date, today = date === s.date, on = isOnDay(date, null, s.days), mark = markText(s.days, date);
  const by = m?.kind === 'work' && m.officeBy != null ? fmt(m.officeBy) : '', weekendOn = on && !isOnDay(date, null, {});
  const label = [longDate(date), today && 'today', h?.name, mark || (on ? '' : 'off')].filter(Boolean).join(', ');
  return (
    <button type="button" className={cx('day', m && m.kind !== 'work' && m.kind, weekendOn && 'work', !on && !m && 'free', today && 'today')} disabled={past} aria-label={label}
      aria-current={today ? 'date' : undefined} style={col ? { gridColumnStart: col } : undefined} onClick={() => openSheet({ name: 'day', date })}>
      <b>{Number(date.slice(8))}</b>{by ? <small>{by}</small> : h ? <i /> : null}
    </button>
  );
}

type Pick = 'normal' | 'leave' | 'holiday';
/** One day: normal, leave, holiday or a working weekend, and the office time of only that day. */
export function DaySheet({ date }: { date: string }) {
  const s = useApp((x) => x), m = s.days[date], h = holidayOn(date), weekend = !isOnDay(date, null, {}), usual = s.settings.officeBy;
  const [kind, setKind] = useState<Pick>(!m || m.kind === 'work' ? 'normal' : m.kind);
  const [work, setWork] = useState(m?.kind === 'work'); // on a weekend there are only two ways
  const [by, setBy] = useState(m?.officeBy ?? usual), [until, setUntil] = useState(date);
  const on = weekend ? work : kind === 'normal', around = m?.kind === 'leave' ? leaveAround(s.days, date) : null, long = around && around.from !== around.until;
  const end = until >= date ? until : date, name = shortDate(date);
  const first = on ? usualPlan({ tt: s.tt, date, settings: { ...s.settings, officeBy: by }, days: { [date]: { kind: 'work' } } })?.legs[0] : null;
  const save = () => {
    const time = by !== usual ? { officeBy: by } : {};
    if (weekend) markDays(date, date, work ? { kind: 'work', ...time } : null, work ? `${name}: working day` : `${name}: off`);
    else if (kind === 'normal') markDays(date, date, by !== usual ? { kind: 'work', ...time } : null, by !== usual ? `${name}: office by ${fmt(by)}` : `${name}: normal day`);
    else markDays(date, kind === 'leave' ? end : date, { kind }, kind === 'leave' ? (end > date ? `Leave until ${shortDate(end)}` : `${name}: leave`) : `${name}: holiday`);
  };
  return (
    <Sheet title={longDate(date)} onClose={closeSheet}>
      {h && <p>{h.name}{h.approx ? '. The date may change.' : ''}</p>}
      {weekend ? (
        <Choice label="This day" value={work ? 'work' : 'off'} onChange={(v) => setWork(v === 'work')} options={[{ v: 'off', n: 'Off', sub: 'No alerts, like every weekend' }, { v: 'work', n: 'Working day', sub: 'Alerts like on a weekday' }]} />
      ) : (
        <Choice label="This day" value={kind} onChange={setKind} options={[{ v: 'normal', n: 'Normal day' }, { v: 'leave', n: 'Leave', sub: 'No alerts' }, { v: 'holiday', n: 'Holiday', sub: 'Office is closed, no alerts' }]} />
      )}
      {!weekend && kind === 'leave' && (
        <label className="field">Leave until<input type="date" value={until} min={date} max={addDays(date, 90)} onChange={(e) => setUntil(e.target.value || date)} /></label>
      )}
      {on && (
        <div className="field"><span>Reach office by, only this day</span>
          <Stepper text={fmt(by)} canLess={by - 5 >= LIMITS.officeBy.min} canMore={by + 5 <= LIMITS.officeBy.max} less={() => setBy(by - 5)} more={() => setBy(by + 5)} lessLabel="5 min earlier" moreLabel="5 min later" />
          <small className="under">{by === usual ? 'Your usual time.' : `Usually ${fmt(usual)}.`}{first ? ` Leave home at ${fmt(first.dep - s.settings.leaveLeadMin)} for the ${fmt(first.dep)}.` : ''}</small>
        </div>
      )}
      <button type="button" className="btn solid" onClick={save}>Save</button>
      {long && <button type="button" className="btn plain" onClick={() => markDays(around.from, around.until, null, 'Leave taken away')}>Take away the whole leave, {shortDate(around.from)} to {shortDate(around.until)}</button>}
    </Sheet>
  );
}
