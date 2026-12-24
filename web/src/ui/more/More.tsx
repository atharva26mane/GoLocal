/** "More": everything beside the one question of the trip screen. Map, trains, crowd and help in one sheet. */
import { useRef, useState } from 'react';
import '../../styles/more.css';
import { useModal } from '../kit.tsx';
import { CrowdTab } from './CrowdTab.tsx';
import { HelpTab } from './HelpTab.tsx';
import { MapTab } from './MapTab.tsx';
import { TrainsTab } from './TrainsTab.tsx';

export type MoreTab = 'map' | 'trains' | 'crowd' | 'help';
const TABS: { id: MoreTab; name: string }[] = [{ id: 'map', name: 'Map' }, { id: 'trains', name: 'Trains' }, { id: 'crowd', name: 'Crowd' }, { id: 'help', name: 'Help' }];

export function More({ onClose, tab: first = 'map' }: { onClose: () => void; tab?: MoreTab }) {
  const [tab, setTab] = useState<MoreTab>(first), box = useRef<HTMLDivElement>(null), from = useRef<number | null>(null);
  useModal(box, onClose);
  return (
    <>
      <div className="more-scrim" onClick={onClose} />
      <div className="more" role="dialog" aria-modal="true" aria-label="More" tabIndex={-1} ref={box}>
        {/* Pulled down at its top it closes, like every sheet of the phone. */}
        <div className="more-top" onTouchStart={(e) => { from.current = e.touches[0]!.clientY; }} onTouchEnd={(e) => { if (from.current != null && e.changedTouches[0]!.clientY - from.current > 70) onClose(); from.current = null; }}>
          <i className="grab" aria-hidden="true" />
          <div className="more-tabs" role="tablist" aria-label="More">
            {TABS.map((t) => <button key={t.id} type="button" role="tab" id={`more-${t.id}`} aria-selected={t.id === tab} aria-controls="more-body" onClick={() => setTab(t.id)}>{t.name}</button>)}
          </div>
        </div>
        <div className={`more-body ${tab}`} id="more-body" role="tabpanel" aria-labelledby={`more-${tab}`} key={tab}>
          {tab === 'map' ? <MapTab /> : tab === 'trains' ? <TrainsTab onClose={onClose} /> : tab === 'crowd' ? <CrowdTab onClose={onClose} /> : <HelpTab onClose={onClose} />}
        </div>
        <button type="button" className="more-close" onClick={onClose}>Close</button>
      </div>
    </>
  );
}
