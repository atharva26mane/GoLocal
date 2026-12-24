/** Building blocks of the trip screens: a film on top, a coloured panel over it, one huge word, one or two buttons. */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { fmt, stationName, type StationCode } from '../../core/index.ts';
import { openSheet } from '../../state/actions.ts';
import { goBack } from '../../state/nav.ts';
import { tripOf, useApp } from '../../state/store.ts';
import { SCENES, type Scene as SceneName } from '../../scenes/index.ts';
import { cx } from '../kit.tsx';

/** One colour for each step. The names are also the classes in now.css. */
export type Tone = 'leave' | 'wait' | 'look' | 'next' | 'seat' | 'stand' | 'down' | 'stuck' | 'white';

/* ---------- when films run ---------- */
const calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const seen = (fn: () => void) => { document.addEventListener('visibilitychange', fn); calm?.addEventListener('change', fn); return () => { document.removeEventListener('visibilitychange', fn); calm?.removeEventListener('change', fn); }; };
/** Films cost battery: none while the app is hidden, while a sheet covers them, or when the phone asks for less motion. */
export const Quiet = createContext(false);
const useFilm = () => { const covered = useContext(Quiet), awake = useSyncExternalStore(seen, () => !document.hidden && !calm?.matches); return awake && !covered; };

/* ---------- where he tapped: the next colour grows from there ---------- */
let tap: { x: number; y: number; at: number } | null = null;
let before: string | null = null;
if (typeof document !== 'undefined') document.addEventListener('click', (e) => {
  const b = (e.target as Element | null)?.closest?.('button');
  if (!b) return;
  const r = b.getBoundingClientRect();
  tap = { x: r.left + r.width / 2, y: r.top + r.height / 2, at: performance.now() };
}, true);

/** The coloured half. `full`: no picture above it. */
export function Panel({ tone, full, className, children }: { tone: Tone; full?: boolean; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!, from = tap && performance.now() - tap.at < 800 ? tap : null;
    tap = null;
    if (calm?.matches || !el.animate) return;
    const r = el.getBoundingClientRect(), at = from && `${Math.round(from.x - r.left)}px ${Math.round(from.y - r.top)}px`, ease = 'cubic-bezier(.2,.7,.2,1)';
    if (at) el.animate([{ clipPath: `circle(0px at ${at})` }, { clipPath: `circle(${Math.round(Math.hypot(r.width, r.height))}px at ${at})` }], { duration: 350, easing: ease });
    else if (!full) el.animate([{ transform: 'translateY(70px)' }, { transform: 'none' }], { duration: 420, easing: ease });
  }, []);
  return <section ref={ref} className={cx('pan', `t-${tone}`, full && 'full', className)}>{children}</section>;
}

/** What is on the photo when there is no picture of that station: the picture of Nerul with the right name on the sign. */
function Signed({ code, dusk }: { code: StationCode; dusk: boolean }) {
  const name = stationName(code).toUpperCase(), size = Math.min(17, 140 / name.length);
  return (
    <svg className="still" viewBox="0 0 486 583" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <image href={SCENES[dusk ? 'idleNe' : 'idleN'][1]} width="486" height="583" />
      <g transform="translate(153 239) skewY(-1)"><rect x="-57" y="-15" width="114" height="29" fill={dusk ? '#c79a1e' : '#e2bd3a'} /><text textAnchor="middle" y={size * 0.36} fontSize={size} fontWeight="700" fill="#2a2208">{name}</text></g>
    </svg>
  );
}
/** One film, one moment. The still picture lies under it, so there is never an empty place. */
export function Scene({ name, y = 55 }: { name: SceneName; y?: number }) {
  const film = useFilm(), [there, setThere] = useState(false), [move, still] = SCENES[name], at = { objectPosition: `50% ${y}%` };
  return (
    <>
      <img className="still" src={still} alt="" style={at} />
      {film && move !== still && <img className={cx('film', there && 'on')} src={move} alt="" style={at} onLoad={() => setThere(true)} />}
    </>
  );
}
/** A station: Khandeshwar and Digha Gaon as films, the places where he changes as pictures. */
export function StationScene({ code, dusk }: { code: StationCode; dusk: boolean }) {
  // The two films are at the right station first and at the right time of day second.
  if (code === 'KLMG') return <Scene name="arrive" />;
  if (code === 'DIGH') return <Scene name="arriveeve" />;
  const name = ({ PNVL: dusk ? 'idlePe' : 'idleP', NEU: dusk ? 'idleNe' : 'idleN', VSH: dusk ? 'idleVe' : 'idleV', TNA: dusk ? 'idleTe' : 'idleT' } as Record<string, SceneName>)[code];
  return name ? <Scene name={name} /> : <Signed code={code} dusk={dusk} />;
}

/** This screen lies on top of the main screen: it has an arrow that leads back. */
export const OnTop = createContext(false);
const Up = ({ light }: { light: boolean }) => (
  <button type="button" className={cx('tchip', 'up', light && 'light')} aria-label="Back to the main screen" onClick={goBack}>
    <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.200" strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
  </button>
);
/** "Panvel 7:28". Tapping does nothing: it only says where he is. */
export const Chip = ({ children, time, light }: { children: ReactNode; time?: string; light?: boolean }) => <span className={cx('tchip', 'here', light && 'light')}><span>{children}</span>{time && <span className="num">{time}</span>}</span>;

export const openMore = (tab?: 'map' | 'trains' | 'crowd' | 'help') => openSheet({ name: 'more', ...(tab ? { tab } : {}) });
/** The whole screen: picture, chips, panel. `pic` left out: the colour fills everything. */
export function Frame({ tone, pic, place, more = true, chip, className, children }: { tone: Tone; pic?: ReactNode; place: string; more?: boolean; chip?: ReactNode; className?: string; children: ReactNode }) {
  const now = useApp((s) => s.now), offline = useOffline(), last = useApp((s) => offline && !!tripOf(s)?.ev.legs.some((l) => l.old && l.delay > 0)), light = tone === 'white', onTop = useContext(OnTop);
  // The colour of the screen before lies under the new one while that grows.
  const [was] = useState(before);
  useEffect(() => { before = tone; }, [tone]);
  return (
    <div className={cx('tp', className, was && `was-${was}`, offline && !pic && 'nonet')}>
      {pic && <div className="ph" aria-hidden="true">{pic}</div>}
      <Panel tone={tone} full={!pic}>{children}</Panel>
      <div className="chips">
        {onTop && <Up light={light} />}
        {chip ?? <Chip time={fmt(now)} light={light}>{place}</Chip>}
        <span className="gap" />
        {more && <button type="button" className={cx('tchip', light && 'light')} onClick={() => openMore()}>More</button>}
        {offline && <span className={cx('tchip', 'net', light && 'light')}>{last ? 'No net, last known time' : 'No net, by the clock'}</span>}
      </div>
    </div>
  );
}
const net = (fn: () => void) => { window.addEventListener('online', fn); window.addEventListener('offline', fn); return () => { window.removeEventListener('online', fn); window.removeEventListener('offline', fn); }; };
/** The phone says so, or the last question about one of his trains got no answer. */
export function useOffline(): boolean {
  const phone = useSyncExternalStore(net, () => !navigator.onLine);
  const dead = useApp((s) => { const l = s.session?.option?.legs.map((x) => s.live[x.tripId]).filter((x) => x && !x.told) ?? []; const x = l.sort((a, b) => b!.fetchedAt - a!.fetchedAt)[0]; return !s.test && !!x && (x.ok ? x.miss : x.reason) === 'offline'; });
  return phone || dead;
}

/** The huge word. `size` and `wide` as in the design on a phone of 390 px, smaller phones scale it down. */
export const Big = ({ children, size, wide = 66, label }: { children: ReactNode; size: number; wide?: number; label?: string }) => <h1 className="huge" aria-label={label} style={{ '--fs': size, fontStretch: `${wide}%` } as React.CSSProperties}>{children}</h1>;
/** A station name fits on one line, however long it is. */
export const BigName = ({ name, size = 92 }: { name: string; size?: number }) => { const n = name.length; return <Big wide={66} label={name} size={Math.min(size, n > 11 ? 47 : n > 10 ? 56 : n > 9 ? 58 : n > 7 ? 66 : n > 6 ? 72 : 92)}>{name.toUpperCase()}</Big>; };
/** A time that changes rolls like the numbers on an old station board, so he notices it. */
export function Roll({ text }: { text: string }) {
  const last = useRef(text), [old, setOld] = useState<string | null>(null);
  useEffect(() => { if (last.current !== text) { setOld(last.current); last.current = text; const t = setTimeout(() => setOld(null), 600); return () => clearTimeout(t); } }, [text]);
  return <span className="roll" aria-hidden="true">{[...text].map((c, i) => <span key={i} className={old && old[i] !== c ? 'turn' : undefined}>{old && old[i] !== c && <i>{old[i]}</i>}<b key={c}>{c}</b></span>)}</span>;
}
/** "7:23  comes 7:25, 2 min late" */
export const BigTime = ({ min, children }: { min: number; children?: ReactNode }) => { const t = fmt(min); return <div className="bigrow"><Big size={t.length > 4 ? 92 : 112} wide={72} label={t}><Roll text={t} /></Big>{children && <div className="side">{children}</div>}</div>; };
export const Ln = ({ children }: { children: ReactNode }) => <p className="ln">{children}</p>;
export const Sm = ({ children }: { children: ReactNode }) => <p className="sm">{children}</p>;
/** Pushes the buttons down to the thumb. */
export const Gap = ({ children }: { children?: ReactNode }) => <div className="fill">{children}</div>;
export const Row = ({ children, col }: { children: ReactNode; col?: boolean }) => <div className={cx('tacts', col && 'col')}>{children}</div>;
export function BigBtn({ kind = 'solid', children, onClick, flex, disabled }: { kind?: 'solid' | 'line' | 'text' | 'green'; children: ReactNode; onClick: () => void; flex?: number; disabled?: boolean }) {
  return <button type="button" className={cx('act', kind === 'line' ? 'out' : kind)} style={flex ? { flexGrow: flex } : undefined} onClick={onClick} disabled={disabled}>{children}</button>;
}
/** Time that runs out, `left` from 1 to 0. */
export const Drain = ({ left }: { left: number }) => <div className="drain" aria-hidden="true"><i style={{ transform: `scaleX(${Math.min(1, Math.max(0.02, left))})` }} /></div>;

export interface ListStop { code: StationCode; name: string; right: string }
/** Every stop of his train on one line. `on`: the marked ones. */
export function StopList({ stops, on, label, onPick }: { stops: ListStop[]; on: StationCode[]; label: string; onPick: (code: StationCode) => void }) {
  return (
    <ol className="stoplist" aria-label={label} style={{ '--n': stops.length } as React.CSSProperties}>
      {stops.map((x) => (
        <li key={x.code}><button type="button" aria-pressed={on.includes(x.code)} onClick={() => onPick(x.code)}>
          <span className="sd" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24"><path d="M4 12.500l5.500 5.500L20 6.500" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
          <span className="sn"><b>{x.name}</b><span className="num">{x.right}</span></span>
        </button></li>
      ))}
    </ol>
  );
}
export const Bag = ({ size = 28, hop }: { size?: number; hop?: boolean }) => (
  <svg className={hop ? 'hop' : undefined} aria-hidden="true" width={size} height={size} viewBox="0 0 36 38"><path d="M8 12h20a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V16a4 4 0 0 1 4-4zM12 12V8a6 6 0 0 1 12 0v4M11 22h14" fill="none" stroke="currentColor" strokeWidth="3.500" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
