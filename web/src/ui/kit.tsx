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

export function Hero({ label, time, corner, title, sub, children }: { label: string; time: string; corner?: ReactNode; title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <section className="hero">
      <div className="hero-top">
        <div><div className="hero-label">{label}</div><div className="hero-time">{time}</div></div>
        {corner}
      </div>
      <div><h1>{title}</h1>{sub && <div className="hero-sub num">{sub}</div>}</div>
      {children}
    </section>
  );
}

/** One "7:32  text  Office 8:41" line. A button when it does something. */
export function Line({ t, text, right, late, onClick, aria }: { t: string; text: ReactNode; right?: ReactNode; late?: boolean; onClick?: () => void; aria?: string }) {
  const body = <><span className="t">{t}</span><span className="m">{text}</span>{right && <span className={cx('r', late && 'late')}>{right}</span>}</>;
  return onClick ? <button type="button" className="line" onClick={onClick} aria-label={aria}>{body}</button> : <span className="line">{body}</span>;
}

export function Card({ title, gap, action, children }: { title: string; gap?: 't10' | 't12'; action?: ReactNode; children: ReactNode }) {
  return <section className={cx('card', gap)}><div className="cardhead"><h2>{title}</h2>{action}</div><ul className="rows">{children}</ul></section>;
}

export function Seg<T extends string | number>({ value, options, label, even, onChange }: { value: T; options: { v: T; n: string }[]; label: string; even?: boolean; onChange: (v: T) => void }) {
  return (
    <div className={cx('seg', even ? 'even' : options.length === 3 ? 'three' : 'two')} role="group" aria-label={label}>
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
      const f = [...box.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input')];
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
