/** What else he should know, as one slim line. The whole card opens when he taps it. */
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { lineText } from '../../core/index.ts';
import { closeSheet, openSheet } from '../../state/actions.ts';
import { lineNow, useApp } from '../../state/store.ts';
import { cardLine, cardsOf, CardView } from '../Cards.tsx';
import { cx, Sheet } from '../kit.tsx';
import type { View } from '../../state/nav.ts';

const Arrow = () => <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>;
export function Strip({ view }: { view: View }) {
  const s = useApp((x) => x), open = s.sheet?.name === 'cards', ids = cardsOf(s, view), first = ids[0], line = lineNow(s), late = line && lineText(line);
  // In the store, so that the phone's back button closes it.
  useEffect(() => { if (!first && open) closeSheet(); }, [first, open]);
  if (!first) return late ? <button type="button" className="strip" onClick={() => openSheet({ name: 'line' })}><span>{late}</span><Arrow /></button> : null;
  const { title, hot } = cardLine(first, s);
  return (
    <>
      <button type="button" className={cx('strip', hot && 'hot')} data-card={first} onClick={() => openSheet({ name: 'cards' })}><span>{title}</span>{ids.length > 1 && <b>+{ids.length - 1}</b>}<Arrow /></button>
      {/* Outside of the screen, else the bar at the bottom would lie on its last button. */}
      {open && createPortal(<Sheet title={ids.length > 1 ? 'Good to know' : 'For you'} onClose={closeSheet}><div className="stripcards">{ids.map((id) => <CardView key={id} id={id} />)}</div><button type="button" className="btn plain" onClick={closeSheet}>Close</button></Sheet>, document.querySelector('.app') ?? document.body)}
    </>
  );
}
