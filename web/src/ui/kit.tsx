import { useEffect, useId, useRef, type ReactNode } from 'react';

export const cx = (...a: (string | false | null | undefined)[]) => a.filter(Boolean).join(' ');

export function Switch({ on, label, aria, onChange }: { on: boolean; label?: string; aria: string; onChange: (on: boolean) => void }) {
  return (
    <button type="button" className="switch" role="switch" aria-checked={on} aria-label={aria} onClick={() => onChange(!on)}>
      {label}
      <span className="track" />
    </button>
  );
}

export function Title({ title, sub, onBack }: { title: string; sub?: string; onBack?: () => void }) {
  return (
    <header className="title">
      {onBack && (
        <button type="button" className="back" aria-label="Back" onClick={onBack}>
          <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
      )}
      <div><h1>{title}</h1>{sub && <div className="sub num">{sub}</div>}</div>
    </header>
  );
}

export function PlatformBadge({ value }: { value: string }) {
  return <div className="badge"><span>Platform</span><b className={value.length > 2 ? 'small' : undefined}>{value}</b></div>;
}

/** The station board: what to do now. With a corner (platform, how late) the time stands under the title. */
export function Hero({ label, time, when, corner, title, sub, children }: { label: string; time?: string; when?: ReactNode; corner?: ReactNode; title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <section className="hero">
      <div className="hero-in">
        <div className="hero-top">
          <div><div className="hero-label">{label}</div><h1>{title}</h1></div>
          {corner ?? (time && <div className="hero-time">{time}</div>)}
        </div>
        {corner && time && <div className="hero-when num"><span className="hero-time">{time}</span>{when && <span>{when}</span>}</div>}
        {sub && <div className="hero-sub num">{sub}</div>}
        {children}
      </div>
    </section>
  );
}

/** One "7:32  text  Office 8:41" line. A button when it does something. */
export function Line({ t, text, right, late, onClick, aria, pressed }: { pressed?: boolean; t: string; text: ReactNode; right?: ReactNode; late?: boolean; onClick?: () => void; aria?: string }) {
  const body = <><span className="t">{t}</span><span className="m">{text}</span>{right && <span className={cx('r', late && 'late')}>{right}</span>}</>;
  return onClick ? <button type="button" className="line" onClick={onClick} aria-label={aria} aria-pressed={pressed}>{body}</button> : <span className="line">{body}</span>;
}

export function Card({ title, gap, action, children }: { title: string; gap?: 't10' | 't12'; action?: ReactNode; children: ReactNode }) {
  return <section className={cx('card', gap)}><div className="cardhead"><h2>{title}</h2>{action}</div><ul className="rows">{children}</ul></section>;
}

export function Seg<T extends string | number>({ value, options, label, even, onChange }: { value: T; options: { v: T; n: string }[]; label: string; even?: boolean; onChange: (v: T) => void }) {
  return (
    <div className={cx('seg', options.length > 3 ? 'many' : even ? 'even' : options.length === 3 ? 'three' : 'two')} role="group" aria-label={label}>
      {options.map((o) => <button key={o.v} type="button" aria-pressed={o.v === value} onClick={() => onChange(o.v)}>{o.n}</button>)}
    </div>
  );
}

/** Bottom sheet: focus goes in, stays in, and comes back. Closed by the scrim, Escape or the phone's back button. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const box = ref.current!;
    box.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); return; }
      if (e.key !== 'Tab') return;
      const f = [...box.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input, textarea')];
      if (!f.length) return;
      const first = f[0]!, last = f[f.length - 1]!, at = document.activeElement;
      if (e.shiftKey && (at === first || at === box)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); if (before?.isConnected) before.focus(); };
  }, []);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={ref}>
        <h2 id={id}>{title}</h2>
        {children}
      </div>
    </>
  );
}

export function Stepper({ text, canLess, canMore, less, more, lessLabel, moreLabel }: { text: string; canLess: boolean; canMore: boolean; less: () => void; more: () => void; lessLabel: string; moreLabel: string }) {
  return (
    <div className="stepper">
      <button type="button" aria-label={lessLabel} disabled={!canLess} onClick={less}>
        <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 13h14" /></svg>
      </button>
      <output aria-live="polite">{text}</output>
      <button type="button" aria-label={moreLabel} disabled={!canMore} onClick={more}>
        <svg aria-hidden="true" width="26" height="26" viewBox="0 0 26 26" stroke="currentColor" strokeWidth="3" strokeLinecap="round"><path d="M6 13h14M13 6v14" /></svg>
      </button>
    </div>
  );
}

/* ---------- small drawings, all with the line of the back arrow ---------- */
const pen = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
export const Chevron = ({ back }: { back?: boolean }) => <svg className="chev" aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" {...pen}><path d={back ? 'M12.5 4.5L7 10l5.5 5.5' : 'M7.5 4.5L13 10l-5.5 5.5'} /></svg>;
export const CalendarIcon = () => <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" {...pen} strokeWidth="1.7"><rect x="2" y="3.2" width="14" height="12.6" rx="2.6" /><path d="M2 7.4h14M5.8 1.6v3M12.2 1.6v3" /></svg>;
export const Bell = ({ on }: { on: boolean }) => (
  <svg aria-hidden="true" className={cx('bell', on && 'on')} width="22" height="22" viewBox="0 0 22 22" {...pen} strokeWidth="1.8">
    <path d="M11 3a5.2 5.2 0 0 0-5.2 5.2c0 4.6-1.8 5.9-1.8 7.1h14c0-1.2-1.8-2.5-1.8-7.1A5.2 5.2 0 0 0 11 3z" fill={on ? 'currentColor' : 'none'} /><path d="M9 18.4c.5.7 1.2 1 2 1s1.5-.3 2-1" />
  </svg>
);
const Tick = () => <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" {...pen} strokeWidth="2.4"><path d="M4 10.5l4 4 8-9" /></svg>;

/** A row that opens a page or a sheet. */
export function NavRow({ label, sub, value, warn, onClick }: { label: string; sub?: ReactNode; value?: string; warn?: boolean; onClick: () => void }) {
  return (
    <li><button type="button" className="srow" onClick={onClick}><span>{label}{sub && <small>{sub}</small>}</span>
      <span className="nav-r">{value && <span className={cx('v', warn && 'warn')}>{value}</span>}<Chevron /></span></button></li>
  );
}
/** One of a few, one under the other, with a line of explanation. */
export function Choice<T extends string>({ value, options, label, onChange }: { value: T | null; options: { v: T; n: string; sub?: string }[]; label: string; onChange: (v: T) => void }) {
  return (
    <ul className="group pick" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <li key={o.v} role="none"><button type="button" role="radio" aria-checked={o.v === value} className="srow" onClick={() => onChange(o.v)}>
          <span>{o.n}{o.sub && <small>{o.sub}</small>}</span><span className="tick">{o.v === value && <Tick />}</span></button></li>
      ))}
    </ul>
  );
}
export const SwitchRow = ({ label, sub, on, onChange }: { label: string; sub?: string; on: boolean; onChange: (on: boolean) => void }) => (
  <li><div className="srow"><span>{label}{sub && <small>{sub}</small>}</span><Switch on={on} aria={label} onChange={onChange} /></div></li>
);
/** A compact card with a question or a hint. `hot`: it is about the train he is waiting for now. */
export function Notice({ id, title, text, hot, children }: { id: string; title: string; text?: ReactNode; hot?: boolean; children?: ReactNode }) {
  return (
    <section className={cx('perm', 'ask', hot && 'hot')} data-card={id} role={hot ? 'alert' : undefined} aria-label={title}>
      <div><b>{title}</b>{text}</div>
      {children && <div className="askbtns">{children}</div>}
    </section>
  );
}
