/** "Tell someone": the text is ready, he sends it himself in WhatsApp. */
import { useState } from 'react';
import { chooseOption, evaluate, messageFor, waUrl, type Contact, type MessageKind } from '../core/index.ts';
import { native } from '../bridge.ts';
import { closeSheet, openSheet, saveContact } from '../state/actions.ts';
import { choicesOf, prefs, tripOf, useApp, type State } from '../state/store.ts';
import { Seg, Sheet } from './kit.tsx';

export const KINDS: MessageKind[] = ['office', 'home', 'friend'];
const NAMES: Record<MessageKind, string> = { office: 'Office', home: 'Home', friend: 'Friend' };
export const nameOf = (list: Contact[], id: MessageKind) => list.find((c) => c.id === id)?.name || NAMES[id];
const digits = (phone: string) => phone.replace(/\D/g, '');

/** While he is still choosing, the text is about the first train on the list. */
function textFor(s: State, kind: MessageKind): string {
  const p = prefs(s), t = tripOf(s), first = !t || s.session!.needChoice ? choicesOf(s)[0] : null;
  if (first) return messageFor(kind, chooseOption(s.session!, first, s.now), evaluate(first, s.live, s.tt, s.date, s.now, p), p, s.now);
  // He could not get down: the time of the way back counts, not that of the old plan.
  const x = s.session!.stuck;
  if (x) return messageFor(kind, { ...s.session!, option: x.option, stuck: undefined }, x.option && evaluate(x.option, s.live, s.tt, s.date, s.now, p), p, s.now);
  return messageFor(kind, s.session!, t?.ev ?? null, p, s.now);
}
export function TellSheet() {
  const s = useApp((x) => x), dir = s.session?.dir === 'home' ? 'home' : 'office';
  const [kind, setKind] = useState<MessageKind>(dir), [own, setOwn] = useState<string | null>(null);
  if (!s.session) return null;
  const text = own ?? textFor(s, kind), c = s.contacts.find((x) => x.id === kind), name = nameOf(s.contacts, kind), number = c && digits(c.phone).length >= 10;
  const send = (phone: string) => { native().openUrl(waUrl(phone, text.trim())); closeSheet(); };
  return (
    <Sheet title="Tell someone" onClose={closeSheet}>
      <Seg even label="Who" value={kind} onChange={(k) => { setKind(k); setOwn(null); }} options={KINDS.map((k) => ({ v: k, n: nameOf(s.contacts, k) }))} />
      <label className="field">Message<textarea rows={3} value={text} maxLength={500} onChange={(e) => setOwn(e.target.value)} /></label>
      {number && <button type="button" className="btn solid" disabled={!text.trim()} onClick={() => send(c.phone)}>Open {name} in WhatsApp</button>}
      <button type="button" className={`btn ${number ? 'line' : 'solid'}`} disabled={!text.trim()} onClick={() => send('')}>Choose in WhatsApp</button>
      {!number && <button type="button" className="btn plain" onClick={() => openSheet({ name: 'contact', id: kind })}>Save a number for {name}</button>}
      <p>Nothing is sent by itself. You press send in WhatsApp.</p>
    </Sheet>
  );
}

export function ContactSheet({ id }: { id: Contact['id'] }) {
  const old = useApp((s) => s.contacts).find((c) => c.id === id);
  const [name, setName] = useState(old?.name || NAMES[id]), [phone, setPhone] = useState(old?.phone ?? '');
  const n = digits(phone), ok = !!name.trim() && (!n || (n.length >= 10 && n.length <= 15));
  return (
    <Sheet title={old?.name || NAMES[id]} onClose={closeSheet}>
      <form className="sheetform" onSubmit={(e) => { e.preventDefault(); if (ok) saveContact({ id, name: name.trim(), phone: phone.trim() }); }}>
        <label className="field">Name<input value={name} maxLength={14} autoComplete="off" onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">WhatsApp number<input type="tel" inputMode="tel" value={phone} maxLength={20} autoComplete="off" onChange={(e) => setPhone(e.target.value)} aria-describedby="tel-help" /></label>
        <p id="tel-help">{n && !ok ? 'A number has 10 digits, or more with the country in front.' : 'Without a number you pick the person in WhatsApp. It stays only in this phone.'}</p>
        <button type="submit" className="btn solid" disabled={!ok}>Save</button>
      </form>
    </Sheet>
  );
}
