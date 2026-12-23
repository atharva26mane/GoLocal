/** Texts he sends to others, and the text about his train pass. */
import type { Session, Settings } from './types.ts';
import type { Evaluation, MessageKind } from './params.ts';
import { stationName } from './stations.ts';
import { phase } from './steps.ts';
import { daysBetween, fmt, weekday } from './time.ts';

/**
 * office and home get the time he arrives (office in the morning, home in the evening). friend: the train.
 * evaluation is null while he has no train; to send a choice first: chooseOption(session, option) and its evaluate().
 */
export function messageFor(kind: MessageKind, session: Session, evaluation: Evaluation | null, settings: Settings, now?: number): string {
  const o = session.option, office = session.dir === 'office';
  if (!o || !evaluation) return kind === 'friend' ? `I am looking for a train to ${office ? 'Digha Gaon' : 'Khandeshwar'}.` : office ? 'I will be a little late today.' : 'I am on my way home.';
  if (kind !== 'friend') {
    const at = fmt(evaluation.reachPlace);
    if (!office) return `I will reach home at about ${at}.`;
    if (evaluation.lateMin <= 0) return `I will reach office at about ${at}.`;
    return `${evaluation.legs.some((l) => l.delay > 0) ? 'My train is late.' : 'I am running late.'} I will reach office at about ${at}.`;
  }
  const p = phase(session, evaluation, now ?? session.startedAt, settings), last = o.legs[o.legs.length - 1]!, end = stationName(last.to), at = fmt(evaluation.reachStation);
  if (p === 'walk' || p === 'done') return `I reached ${end} at ${at}.`;
  const leg = p === 'before' || p === 'board1' || p === 'ride1' ? o.legs[0]! : last, train = `the ${fmt(leg.dep)} from ${stationName(leg.from)}`;
  return p === 'ride1' || p === 'ride2' ? `I am on ${train}, I reach ${end} at ${at}.` : `I am taking ${train}. Are you coming?`;
}

/** WhatsApp with the text filled in. Without a usable number he chooses the person in WhatsApp. */
export function waUrl(phone: string | null | undefined, text: string): string {
  let n = (phone ?? '').replace(/\D/g, '').replace(/^0+/, '');
  if (n.length === 10) n = `91${n}`; // an Indian number without the country
  return `https://wa.me/${n.length >= 11 && n.length <= 15 ? n : ''}?text=${encodeURIComponent(text)}`;
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const dayName = (date: string): string => WEEKDAYS[weekday(date)]!;

/** From 3 days before the end of his train pass, and after it. Null = nothing to say. */
export function passText(passUntil: string, date: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(passUntil)) return null;
  const left = daysBetween(date, passUntil);
  if (!Number.isFinite(left) || left > 3) return null;
  return left < 0 ? 'Your train pass has ended.' : left === 0 ? 'Your train pass ends today.' : left === 1 ? 'Your train pass ends tomorrow.' : `Your train pass ends on ${dayName(passUntil)}.`;
}
