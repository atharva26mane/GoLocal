/** Which one screen fits this moment. One moment, one screen, one question. */
import type { Session, Settings, StationCode } from './types.ts';
import type { Evaluation, RideStop } from './params.ts';
import type { SeatPattern } from './pattern.ts';
import { asksBoard } from './board.ts';
import { hasSaid, isSure, legNow, phase } from './steps.ts';
import { wrapNow } from './time.ts';

/**
 * leave: yellow, at home   ways: which way today?   walk: on his way to the station   wait: only his first train
 * look: the board at Panvel or Thane   ride: in the first train, the change is still far   hop: change here, get down now
 * next: the second train, catch it   platform: which one was it (once)   ask: sitting or standing?   stand / near / seat / sit
 * bag: is it on the rack? Right after "Standing", once in every train   unsure: "Are you in the 7:43?"   down: get down now   stuck: could not   done: got down, walk to office or home
 */
export type ScreenId = 'leave' | 'ways' | 'walk' | 'wait' | 'look' | 'ride' | 'hop' | 'next' | 'platform' | 'unsure' | 'ask' | 'bag' | 'stand' | 'near' | 'seat' | 'sit' | 'down' | 'stuck' | 'done';
export interface Now {
  id: ScreenId;
  /** the train this screen is about */ leg: number;
  /** the next stop of the train he is in */ nextStop: { code: StationCode; name: string; time: number } | null;
  /** stops still to go, his own included */ stopsLeft: number;
}
/** He is on the platform and the train comes: no more "walk". */
const COMES = 2;
/** minutes before the change that it says "Change here" */
const HOP = 3;
/** his stop is next and this near: time to go to the door */
const NEAR = 4;
/** "Get down" stays so long after the arrival, when he has not said that he is out */
const STILL = 4;
/** "SEAT!" closes by itself after so many stops, or minutes since his tap */
const SEAT_STOPS = 2, SEAT_MIN = 8;

/** `stops`: rideStops() of the train that this screen is about (legOf below). */
export function screenOf(s: Session, ev: Evaluation, now: number, settings: Settings, stops: RideStop[], pattern?: SeatPattern | null): Now {
  const o = s.option, p = phase(s, ev, now, settings), last = (o?.legs.length ?? 1) - 1;
  // He is on his way to the first station of `stops`, or stands in it: that one is not a "next stop".
  const i = stops.findIndex((x, k) => k > 0 && x.state !== 'done'), at = i < 0 ? stops.length - 1 : i;
  const next = stops[at], nextStop = next ? { code: next.code, name: next.name, time: next.time } : null;
  const show = (id: ScreenId, leg: number): Now => ({ id, leg, nextStop, stopsLeft: Math.max(0, stops.length - at) });
  if (!o || p === 'done') return show('done', last);
  const said = (x: string) => hasSaid(s, x), t = wrapNow(now, o.legs[0]!.dep), a = o.legs[0]!, z = o.legs[last]!, e = ev.legs;
  if (s.stuck) return show('stuck', Math.max(0, o.legs.findIndex((l) => l.tripId === s.stuck!.tripId)));

  const in2 = legNow(s, p) === last && last > 0 && (p === 'ride2' || p === 'walk' || s.sameTrain === 'same' || said(`on:${z.tripId}`));
  if (last > 0 ? !in2 && !said(`off:${z.tripId}`) : p === 'before' || p === 'board1') {
    if (p === 'before' || p === 'board1') {
      // A morning trip that starts in Panvel or later: he is on the way already, never at home.
      const there = said(`at:${a.from}`) || !!s.here || !!s.missedLegs?.length || (s.dir === 'office' && a.from !== 'KLMG');
      if (!there && s.dir === 'office' && !said('left')) return show('leave', 0);
      if (!s.way && s.dir === 'office' && !s.missed.length && t <= e[0]!.dep) return show('ways', 0);
      return show(!there && e[0]!.dep - t > COMES ? 'walk' : 'wait', 0);
    }
    // In the first train, or at the change.
    const change = o.legs[1]!, off = said(`off:${a.tripId}`), on = said(`on:${a.tripId}`) || off || s.sameTrain != null;
    if (p === 'ride1' && !on) return show('unsure', 0);
    if (off || s.sameTrain === 'changed') return show('next', last > 1 ? 1 : last);
    if (asksBoard(o)) return show('look', 0);
    if (p === 'ride1' && e[0]!.arr - t > HOP) return show('ride', 0);
    return on ? show('hop', 0) : show('next', change ? 1 : last);
  }

  // The long train.
  const left = ev.reachStation - t;
  if (said(`off:${z.tripId}`) || left < -STILL) return show('done', last);
  // Before "Are you in the 7:43?": a missed stop is worse than a call for nothing.
  if (left <= settings.downLead[s.dir] || (left <= NEAR && next?.code === z.to)) return show('down', last);
  if (!isSure(s, z.tripId)) return show('unsure', last);
  // On the way back after a missed stop nothing is asked, it is one or two stations.
  const back = !!s.before?.main;
  if (last > 0 && !back && z.pfDep == null && !s.pf && !s.pfAsked && s.sameTrain !== 'same' && said(`on:${z.tripId}`) && s.seat == null) return show('platform', last);
  if (s.seat == null && !back) return show('ask', last);
  if (s.seat === 'standing' && !back && s.bag?.trip !== z.tripId) return show('bag', last);
  if (s.seat !== 'seat') return show(nextStop && pattern?.ready && pattern.best?.at === nextStop.code && nextStop.code !== z.to && !said(`near:${nextStop.code}`) ? 'near' : 'stand', last);
  if (s.seatAt && s.seatAt !== z.from && !s.seatOk) {
    const got = stops.findIndex((x) => x.code === s.seatAt);
    if (s.seatTap != null ? t - s.seatTap <= SEAT_MIN : got >= 0 && at - got <= SEAT_STOPS) return show('seat', last);
  }
  return show('sit', last);
}
/** Which train the screens are about: the one he sits in, else the next one. */
export function legFor(s: Session, ev: Evaluation, now: number, settings: Settings): number {
  const p = phase(s, ev, now, settings), i = legNow(s, p), last = (s.option?.legs.length ?? 1) - 1;
  return i >= 0 ? i : p === 'before' || p === 'board1' ? 0 : last;
}
