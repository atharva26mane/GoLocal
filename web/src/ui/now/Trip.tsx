/** One moment, one screen, one question. Which one it is, is decided in core (screenOf). */
import { useState, type ReactNode } from 'react';
import {
  fmt, isHidden, mapsUrl, runsOn, stationName, trackOf,
  type CrowdLevel, type Leg, type Now, type Option, type StationCode,
} from '../../core/index.ts';
import { native } from '../../bridge.ts';
import { leftHome, missed, openAboard, openPage, openSheet, setSchedule, tellCrowd } from '../../state/actions.ts';
import {
  atStation, boardIsMine, boardIsOther, couldNotGetDown, gotDown, gotOn, gotSeat, nowOf, outThere, patternOf, platformWas, seatDone, seatWasAt, sits, stands, stayIn, bagIs, bagUp,
} from '../../state/now.ts';
import { prefs, stationNow, useApp, type State, type Trip } from '../../state/store.ts';
import { useBack } from '../../state/nav.ts';
import { cx } from '../kit.tsx';
import { orList, platformsOf } from '../platforms.ts';
import { mins, NB } from '../text.ts';
import { Done } from './Done.tsx';
import { Bag, Big, BigBtn, BigName, BigTime, Drain, Frame, Gap, Ln, Row, Scene, Sm, StationScene, StopList, type ListStop } from './kit.tsx';
import { Strip } from './Strip.tsx';
import { Ways } from './Ways.tsx';
import { boardOf, comesText, guessOf, isDusk, lastBoard, leftOf, longStops, pfOf, platformHint, stoodOf, stopsOf, tilesOf, trainName } from './words.ts';

/** What the screens share: the state, the trip, which moment it is. */
interface P { s: State; t: Trip; n: Now; dusk: boolean }
const legAt = ({ t, n }: P) => ({ l: t.option.legs[n.leg] ?? t.option.legs.at(-1)!, e: t.ev.legs[n.leg] ?? t.ev.legs.at(-1)!, last: n.leg >= t.option.legs.length - 1 });
const MissedIt = () => <BigBtn kind="line" flex={1.2} onClick={missed}>Missed it</BigBtn>;

export function TripScreen({ trip }: { trip: Trip }) {
  const s = useApp((x) => x), p: P = { s, t: trip, n: nowOf(s, trip), dusk: isDusk(s.now, trip.option.dir === 'home') };
  // A new train is a new screen: a second quick tap never lands on it.
  const id = `${trip.option.id}-${p.n.leg}`;
  switch (p.n.id) {
    case 'leave': return <Leave {...p} />;
    case 'ways': return <Ways />;
    case 'walk': return <Walk key={id} {...p} />;
    case 'wait': return trip.session.overshot ? <Next key={id} {...p} back /> : <Wait key={id} {...p} />;
    case 'look': return <Look {...p} />;
    case 'ride': return <Ride {...p} />;
    case 'hop': return <Hop {...p} />;
    case 'next': return <Next key={id} {...p} back={!!trip.session.overshot && p.n.leg === trip.option.legs.length - 1} />;
    case 'platform': return <Platform {...p} />;
    case 'unsure': return <Unsure key={id} {...p} />;
    case 'ask': return <Ask {...p} />;
    case 'bag': return <BagAsk {...p} />;
    case 'stand': return trip.session.before?.main ? <Back {...p} /> : <Stand {...p} />;
    case 'near': return <Near {...p} />;
    case 'seat': return <Seat {...p} />;
    case 'sit': return <Sit {...p} />;
    case 'down': return <Down {...p} />;
    case 'stuck': return <Stuck {...p} />;
    case 'done': return <Done trip={trip} />;
  }
}

/* ---------- before the train ---------- */
function Leave(p: P) {
  const { s, t } = p, x = prefs(s), l = t.option.legs[0]!, e = t.ev.legs[0]!, latest = e.dep - x.homeWalkMin - 1, left = latest - s.now, go = e.dep - x.leaveLeadMin, early = go - s.now > 20;
  const sure = e.source === 'none' ? `Your ${fmt(l.dep)} goes by the timetable.` : e.delay > 0 ? `Your ${fmt(l.dep)} is ${e.delay}${NB}min late.` : `Your ${fmt(l.dep)} is on${NB}time.`;
  return (
    <Frame tone="leave" pic={<Scene name="street" />} place="Home">
      {early ? <BigTime min={go}>leave home</BigTime> : <Big size={122} wide={72}>LEAVE</Big>}
      <Ln>{left < 0 ? `Go now, or you miss the ${fmt(l.dep)}.` : early ? `${sure} You have ${mins(go - s.now)}.` : left < 1 ? `${sure} Go now.` : `${sure} Go in ${mins(left)}.`}</Ln>
      <Drain left={left / Math.max(15, x.leaveLeadMin)} />
      <div className="twoends num"><span>{fmt(s.now)} now</span><span>{fmt(latest)} at the latest</span></div>
      <Gap /><Strip view="plan" />
      <Row><BigBtn flex={2} onClick={leftHome}>I left</BigBtn><BigBtn kind="line" flex={1.2} onClick={() => setSchedule(false)}>Not today</BigBtn></Row>
    </Frame>
  );
}

function Walk(p: P) {
  const { s, t, dusk } = p, l = t.option.legs[0]!, e = t.ev.legs[0]!, home = t.option.dir === 'home', at = stationName(l.from), pf = pfOf(t, l);
  return (
    <Frame tone="wait" pic={home ? <StationScene code={l.from} dusk={dusk} /> : <Scene name="street" />} place={`To ${at}`}>
      <BigTime min={l.dep}>{comesText(l, e)}</BigTime>
      <Ln>Walk to {at} station. You have {mins(Math.max(0, e.dep - s.now))}.</Ln>
      <Sm>{pf.length ? `Platform${NB}${orList(pf)}. ` : ''}The board says {boardOf(t.option, 0)}.</Sm>
      <Drain left={(e.dep - s.now) / 15} />
      <Gap /><Strip view="plan" />
      <Row><BigBtn flex={2} onClick={atStation}>I’m at the station</BigBtn><MissedIt /></Row>
    </Frame>
  );
}

function Wait(p: P) {
  const { s, t, dusk } = p, { l, e, last } = legAt(p), pf = pfOf(t, l), next = t.option.legs[p.n.leg + 1], gone = s.now > e.dep, twin = otherTrain(s, l, pf);
  return (
    <Frame tone="wait" pic={<StationScene code={l.from} dusk={dusk} />} place={stationName(l.from)}>
      <BigTime min={l.dep}><Live on={e.source === 'live' && !e.old} />{comesText(l, e)}</BigTime>
      <Ln>{pf.length ? `Platform${NB}${orList(pf)}. ` : ''}The board says {boardOf(t.option, p.n.leg)}.{next && !last ? ` You change at ${stationName(l.to)}.` : ''}</Ln>
      {l.tip ? <Ladies tip={l.tip} /> : <><TrainLine s={s} t={t} />{twin && <div className="hint">{twin}</div>}</>}
      {l.startsHere && <Sm>It starts here{gone ? '' : `, ${leftOf(e.dep, s.now)}`}.</Sm>}
      <Gap /><Strip view="plan" />
      <Row><BigBtn flex={2} onClick={() => gotOn(p.n.leg)}>I got on</BigBtn><MissedIt /></Row>
    </Frame>
  );
}
/** A beating dot: the time comes from the train itself. */
const Live = ({ on }: { on: boolean }) => (on ? <i className="beat" role="img" aria-label="Live" /> : null);

/** Only his train: where it is now, and where he stands. A hollow train is a guess by the clock. */
function TrainLine({ s, t }: { s: State; t: Trip }) {
  const k = trackOf({ session: t.session, option: t.option, ev: t.ev, tt: s.tt, live: s.live, now: s.now, stage: t.stage });
  if (!k || k.starts || k.together || k.train == null || k.nodes.length < 2) return null;
  const n = k.nodes.length - 1, at = (i: number) => `calc(8px + (100% - 16px) * ${i / n})`;
  const text = k.away < 0 ? 'Your train has left' : k.away ? `Your train is ${k.away} ${k.away === 1 ? 'station' : 'stations'} away` : 'Your train is at your station';
  return (
    <div className="tline" role="img" aria-label={text + (k.guess ? ', by the clock' : '')}>
      <div className="rail">
        {k.nodes.slice(1).map((x, i) => <u key={x.code} className={x.gap ? 'far' : undefined} style={{ left: at(i), width: `calc((100% - 16px) / ${n})` }} />)}
        {k.nodes.map((x, i) => <i key={x.code} className={i === k.you ? 'you' : undefined} style={{ left: at(i) }} />)}
        <b className={k.guess ? 'guess' : undefined} style={{ left: `clamp(22px, ${at(k.train)}, 100% - 22px)` }} />
      </div>
      <div className="tnames">{k.nodes.map((x, i) => <span key={x.code} className={i === k.you ? 'you' : undefined}>{i === k.you ? 'You' : x.name}</span>)}</div>
      {k.guess && <small>By the clock, no live report</small>}
    </div>
  );
}
/** 7:23 on platform 1 and 7:23 on platform 2: he must not get into the wrong one. */
function otherTrain(s: State, l: Leg, mine: string[]): string | null {
  if (mine.length !== 1) return null;
  for (const x of s.tt.trips) {
    const i = x.stops.findIndex((q) => q[0] === l.from), at = x.stops[i];
    if (!at || i === x.stops.length - 1 || x.id === l.tripId || Math.abs(at[1] - l.dep) > 2 || at[1] < s.now || !runsOn(x, s.date) || isHidden(x, s.date)) continue;
    const to = x.stops.at(-1)![0], pf = platformsOf({ from: l.from, to, pfDep: at[3] ?? null });
    if (pf.length === 1 && pf[0] !== mine[0]) return `The ${at[1] === l.dep ? 'other ' : ''}${fmt(at[1])}, on platform${NB}${pf[0]}, is not yours.`;
  }
  return null;
}
/** Ladies coaches, only when this train has them on one side. */
function Ladies({ tip }: { tip: string }) {
  const n = Math.min(6, Number(/\d+/.exec(tip)?.[0] ?? 3)), end = /at the (.+?) end/.exec(tip)?.[1];
  return (
    <div className="ladies"><b>{end ? `Don’t stand at the ${end} end: ${n} ladies coaches` : `${n} coaches are for ladies. Read the signs on the train.`}</b>
      {end && <div aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} className={i >= 12 - n ? 'on' : undefined} />)}</div>}</div>
  );
}

/* ---------- the change ---------- */
/** The board at Panvel or Thane in dots, with the places his train can go to from there. */
function Look(p: P) {
  const { s, t } = p, g = guessOf(s, t), last = t.option.legs.at(-1)!, mine = boardOf(t.option, t.option.legs.length - 1), pf = t.option.legs[0]!.pfArr, say = g && lastBoard(s, g);
  const words = (g ? [...g.options].sort((a, b) => a.dep - b.dep).map((x) => stationName(x.to)) : [mine]).map((x) => x.toUpperCase());
  const board = (
    <div className="ledbox"><div className="led">
      <div className="led-top"><span>{pf != null ? `PF ${pf}` : stationName(last.from).toUpperCase()}</span><span>LOCAL</span></div>
      <div className="led-win"><div className={`led-roll n${words.length}`}>{[...words, ...(words.length > 1 ? [words[0]!] : [])].map((w, i) => <div key={i} style={{ '--n': w.length } as React.CSSProperties}>{w}</div>)}</div></div>
    </div></div>
  );
  return (
    <Frame tone="look" className="dots" pic={board} place={stationName(last.from)}>
      <Big size={96} wide={62}>LOOK UP</Big>
      <Ln>Does the board say {mine}?</Ln>
      <Sm>Then you stay in this train.{say ? ` ${say}` : ''}</Sm>
      <Gap /><Strip view="plan" />
      <Row col><BigBtn onClick={boardIsMine}>Yes, {mine}. I stay in</BigBtn><BigBtn kind="line" onClick={boardIsOther}>No, something else</BigBtn></Row>
    </Frame>
  );
}

/** In the first train, the change is still far: nothing to do. */
function Ride(p: P) {
  const { s, t, n, dusk } = p, { l, e } = legAt(p), stops = stopsOf(s, t, n.leg), next = t.ev.legs[n.leg + 1], left = Math.max(0, e.arr - s.now);
  return (
    <Frame tone="wait" pic={<Scene name={dusk ? 'windownight' : 'windowday'} y={38} />} place={trainName(t.option, n.leg)}>
      <div className="over">Change at</div>
      <BigName name={stationName(l.to)} size={86} />
      <Ln>Get down at {fmt(e.arr)}, in {mins(left)}. Nothing to do now.</Ln>
      <Segs stops={stops.slice(1).map((x) => ({ code: x.code, state: x.state }))} />
      <div className="twoends"><span>{n.nextStop ? `Next is ${n.nextStop.name}` : ''}</span><span>{next ? `Then the ${fmt(next.dep - next.delay)}` : ''}</span></div>
      <Gap /><Strip view="plan" />
      <Tools p={p} bag={l.arr - l.dep >= 10} />
      <Row><BigBtn kind="line" onClick={gotDown}>I got down at {stationName(l.to)}</BigBtn></Row>
      {t.session.stay && <Row><BigBtn kind="text" onClick={stayIn}>No, I stay in this train</BigBtn></Row>}
    </Frame>
  );
}

function Hop(p: P) {
  const { s, t, n } = p, { l, e } = legAt(p), next = t.option.legs[n.leg + 1], x = t.ev.legs[n.leg + 1], ends = l.terminus === l.to, gap = x ? x.dep - e.arr : 0, here = s.now >= e.arr, pf = next ? pfOf(t, next) : [];
  return (
    <Frame tone="down" pic={<Scene name="standing" />} place={trainName(t.option, n.leg)}>
      <div className="over">Change at</div>
      <BigName name={stationName(l.to)} size={86} />
      <Ln>{here ? 'Get down now.' : `Get down at ${fmt(e.arr)}.`}{next && x ? ` Then the ${fmt(next.dep)}${pf.length === 1 ? ` on platform${NB}${pf[0]}` : ''}, you have ${mins(Math.max(0, gap))}.` : ''}</Ln>
      <Sm>{ends ? 'This train ends there, so no hurry.' : 'Go to the door now.'}</Sm>
      <Gap /><Strip view="plan" />
      {bagUp(t, n.leg) && <TakeBag />}
      <Row><BigBtn flex={2} onClick={gotDown}>I got down</BigBtn>{t.session.stay ? <BigBtn kind="line" flex={1.2} onClick={stayIn}>I stay in</BigBtn> : !ends && <BigBtn kind="line" flex={1.2} onClick={couldNotGetDown}>Could not</BigBtn>}</Row>
    </Frame>
  );
}

/** The train he must catch now. `back`: the one that brings him back after he missed his stop. */
function Next(p: P & { back?: boolean }) {
  const { s, t, n, dusk, back } = p, { l, e } = legAt(p), name = boardOf(t.option, n.leg), hint = platformHint(s, t, n.leg), prev = t.ev.legs[n.leg - 1], whole = Math.max(6, l.dep - (prev?.arr ?? l.dep - 15));
  return (
    <Frame tone="next" pic={<StationScene code={l.from} dusk={dusk} />} place={stationName(l.from)}>
      <BigTime min={l.dep}><Live on={e.source === 'live' && !e.old} />{leftOf(e.dep, s.now)}{e.delay > 0 && `, ${e.delay}${NB}min late`}</BigTime>
      <Ln>{back ? `The board says ${name}. Get down at ${stationName(l.to)}, ${fmt(e.arr)}.` : <>Catch this one. The board says {name}.{l.startsHere && ' It starts here.'}</>}</Ln>
      {(hint || back) && <Sm>{hint}{back && ' Stay near the door this time.'}</Sm>}
      {l.tip && <Ladies tip={l.tip} />}
      <Drain left={(e.dep - s.now) / whole} />
      <Gap /><Strip view="plan" />
      <Row><BigBtn flex={2} onClick={() => gotOn(n.leg)}>I got on</BigBtn><MissedIt /></Row>
    </Frame>
  );
}

function Platform(p: P) {
  const { l } = legAt(p), nos = tilesOf(l.from);
  return (
    <Frame tone="next" place={trainName(p.t.option, p.n.leg)} className="pfpick">
      <Big size={124} wide={70}>SAVED</Big>
      <Ln>You are in. One quick tap: which platform was it?</Ln>
      <div className={cx('pftiles', `n${nos.length}`)} role="group" aria-label="Platform">{nos.map((x) => <button key={x} type="button" onClick={() => platformWas(x)}>{x}</button>)}</div>
      <Row><BigBtn kind="text" onClick={() => platformWas(null)}>Skip</BigBtn></Row>
    </Frame>
  );
}

/** The clock says that he is in it, he has not said so. */
function Unsure(p: P) {
  const { s, t, n, dusk } = p, { l, e } = legAt(p);
  return (
    <Frame tone="wait" pic={<StationScene code={l.from} dusk={dusk} />} place={`${trainName(t.option, n.leg)}?`}>
      <BigTime min={l.dep}>{s.now > e.dep ? `left ${stationName(l.from)}` : leftOf(e.dep, s.now)}</BigTime>
      <Ln>Are you in the {boardOf(t.option, n.leg)} train?</Ln>
      <Sm>By the clock you should be. It reaches {stationName(l.to)} at {fmt(e.arr)}.</Sm>
      <Gap /><Strip view="plan" />
      <Row><BigBtn flex={2} onClick={() => gotOn(n.leg)}>Yes, I’m in it</BigBtn><MissedIt /></Row>
      <Row>{t.session.stay ? <BigBtn kind="text" onClick={stayIn}>I stayed in the {fmt(t.option.legs[0]!.dep)}</BigBtn> : <BigBtn kind="text" onClick={() => openAboard(t.option.dir)}>I’m in another train</BigBtn>}</Row>
    </Frame>
  );
}

/* ---------- the long ride ---------- */
function Ask({ t, n, dusk }: P) {
  const half = (cls: string, pic: ReactNode, word: string, sub: string, go: () => void) => <button type="button" className={cls} onClick={go}><span className="pic" aria-hidden="true">{pic}</span><span className="txt"><b>{word}</b>{sub}</span></button>;
  return (
    <Frame tone="stuck" place={trainName(t.option, n.leg)} className="halves">
      <h1>Sitting or standing?</h1>
      {half('t-seat', <Scene name={dusk ? 'windownight' : 'windowday'} y={40} />, 'SITTING', 'It wakes you only when you must get down.', sits)}
      {half('t-stand', <Scene name="standing" y={60} />, 'STANDING', 'One tip, then it stays quiet.', stands)}
    </Frame>
  );
}

const quiet = (o: Option, arr: number) => `Quiet now until ${stationName(o.legs.at(-1)!.to)}, ${fmt(arr)}`;
const TakeBag = () => <button type="button" className="takebag" onClick={() => bagIs(false)}><Bag size={32} hop /><span>Take your bag from the rack</span><b>I have it</b></button>;
/** minutes before he gets down that the bag is called, here and by the alert */
const BAG_CALL = 5;
/** Right after "Standing", in every train. The answer stays when he sits down later. */
function BagAsk(p: P) {
  const { t, n } = p, { l } = legAt(p);
  return (
    <Frame tone="stand" pic={<Scene name="standing" />} place={trainName(t.option, n.leg)}>
      <Big size={92} wide={62} label="BAG">BAG</Big>
      <Ln>Is it on the rack?</Ln>
      <Sm>If yes, it calls you {BAG_CALL} min before {stationName(l.to)}, also when you sit.</Sm>
      <Gap><span className="bigbag" aria-hidden="true"><Bag size={76} /></span></Gap>
      <Row><BigBtn kind="green" onClick={() => bagIs(true)}>Yes, on the rack</BigBtn><BigBtn kind="line" onClick={() => bagIs(false)}>No</BigBtn></Row>
    </Frame>
  );
}
/** The two things he can always need in a train: his bag, and a quicker way. */
function Tools({ p, bag = true }: { p: P; bag?: boolean }) {
  const { s, t, n } = p, { e } = legAt(p), up = bagUp(t, n.leg);
  if (up && e.arr - s.now <= BAG_CALL) return <TakeBag />;
  return (
    <div className="tools">
      {bag && <button type="button" className="tool" aria-pressed={up} onClick={() => bagIs(!up)}><Bag size={24} /><span>{up ? 'Bag is on the rack' : 'Bag on the rack?'}</span></button>}
      <button type="button" className="tool" onClick={() => openPage({ name: 'quicker' })}><Fast /><span>Go quicker</span></button>
    </div>
  );
}
const Fast = () => <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M4 5l7 7-7 7M12 5l7 7-7 7" /></svg>;
/** He wanted to change, and that train can not be reached any more. */
const Lost = ({ p }: { p: P }) => (p.t.session.lost ? <Sm>You can’t catch the {fmt(p.t.session.lost.dep)} any more. Stay in this train.</Sm> : null);
function Stand(p: P) {
  const { t, n } = p, { e } = legAt(p);
  return (
    <Frame tone="stand" pic={<Scene name="standing" />} place={trainName(t.option, n.leg)}>
      <Big size={69} wide={62}>STAND{NB}INSIDE</Big>
      <Ln>Between the seats, under a fan. Not at the door.</Ln>
      {n.nextStop && <p className="then num">Next is {n.nextStop.name}, {fmt(n.nextStop.time)}</p>}
      <Lost p={p} />
      <Gap /><Strip view="train" />
      <Tools p={p} />
      <Row><BigBtn kind="green" onClick={gotSeat}>I got a seat</BigBtn></Row>
      <p className="hush num">{quiet(t.option, e.arr)}</p>
    </Frame>
  );
}

/** In the train back after a missed stop: one or two stations, so nothing about seats. */
function Back(p: P) {
  const { t, n } = p, { l, e } = legAt(p), to = stationName(l.to);
  return (
    <Frame tone="stand" pic={<Scene name="standing" />} place={trainName(t.option, n.leg)}>
      <BigName name={to} />
      <Ln>{n.stopsLeft > 1 ? `in ${n.stopsLeft} stops, ${fmt(e.arr)}.` : `is next, ${fmt(e.arr)}.`} Stay near the door this time.</Ln>
      <Gap /><Strip view="train" />
      <Row><BigBtn kind="green" onClick={gotDown}>I got down</BigBtn></Row>
    </Frame>
  );
}

/** One stop before the place where he usually gets a seat. */
function Near(p: P) {
  const { s, t, n } = p, x = n.nextStop, pattern = patternOf(s, t), row = pattern.rows.find((r) => r.at === x?.code);
  if (!x) return <Stand {...p} />;
  return (
    <Frame tone="stand" pic={<Scene name="standing" />} place={trainName(t.option, n.leg)}>
      <BigName name={x.name} size={118} />
      <Ln>Next stop{x.time > s.now ? `, ${fmt(x.time)}` : ''}. {row && row.downs > 1 ? 'Many get down here. ' : ''}Go near the seats now.</Ln>
      {row && <Sm>{row.seats > 0 ? `You got a seat here on ${row.seats} of ${pattern.n} trips.` : 'From your own trips.'}</Sm>}
      <Gap /><Strip view="train" />
      <Row><BigBtn kind="green" flex={2} onClick={gotSeat}>I got a seat</BigBtn><BigBtn kind="line" flex={1.2} onClick={stands}>Not yet</BigBtn></Row>
    </Frame>
  );
}

const SeatMan = () => (
  <svg className="seatman" aria-hidden="true" viewBox="0 0 150 130"><g fill="none" stroke="currentColor" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round"><path d="M44 30v58h54M50 88v30M92 88v30" /></g>
    <g className="sits" stroke="#fff" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" fill="none"><circle cx="70" cy="22" r="9" fill="#fff" /><path d="M70 44v30h28l4 30" /></g></svg>
);
function Seat(p: P) {
  const { s, t, n } = p, [list, setList] = useState(false), stops = longStops(s, t), i = Math.max(0, stops.findIndex((x) => x.code === t.session.seatAt)), stood = stoodOf(t);
  useBack(list, () => setList(false));
  // Its own station is no answer: there he gets down.
  const from = Math.max(0, Math.min(i - 1, stops.length - 4)), near = stops.slice(from, Math.min(from + 3, stops.length - 1));
  if (list) return <SeatStops stops={stops.slice(0, -1).map((x) => ({ code: x.code, name: x.name, right: fmt(x.time) }))} at={t.session.seatAt ?? null} place={trainName(t.option, n.leg)} onDone={() => { setList(false); seatDone(); }} />;
  return (
    <Frame tone="seat" pic={<Scene name={p.dusk ? 'windownight' : 'windowday'} y={38} />} place={trainName(t.option, n.leg)}>
      <Big size={118} wide={72}>SEAT!</Big>
      <Ln>{stood > 0 ? `You stood ${mins(stood)}. Now rest.` : 'From the start. Now rest.'}</Ln>
      <Gap><SeatMan /></Gap>
      <div className="qst">You got it at</div>
      <div className="three3" role="group" aria-label="Station">{near.map((x) => <button key={x.code} type="button" aria-pressed={x.code === t.session.seatAt} className={x.name.length > 9 ? 'long' : undefined} onClick={() => seatWasAt(x.code)}>{x.name}</button>)}</div>
      <Row><BigBtn flex={1.6} onClick={seatDone}>Right</BigBtn><BigBtn kind="line" onClick={() => setList(true)}>Other station</BigBtn></Row>
    </Frame>
  );
}
/** Every stop of the train, one tap for the right one. */
export function SeatStops({ stops, at, place, onDone }: { stops: ListStop[]; at: StationCode | null; place: string; onDone: () => void }) {
  return (
    <Frame tone="seat" place={place} className="listed">
      <h1 className="ask1">Where did you get the seat?</h1>
      <StopList stops={stops} on={at ? [at] : []} label="Stations" onPick={seatWasAt} />
      <div className="stick"><Row><BigBtn onClick={onDone}>Save</BigBtn></Row></div>
    </Frame>
  );
}

/** The ride as a row of blocks: orange he stood, white he sat, empty is still to come. */
function Segs({ stops }: { stops: { code: string; state: 'done' | 'now' | 'next'; stood?: boolean }[] }) {
  return <div className="segs" aria-hidden="true">{stops.map((x) => <i key={x.code} className={cx(x.state, x.stood && 'stood')} />)}</div>;
}
const CROWD: { v: CrowdLevel; n: string }[] = [{ v: 1, n: 'Empty' }, { v: 2, n: 'Some' }, { v: 3, n: 'Full' }, { v: 4, n: 'Pack' }];
function Sit(p: P) {
  const { s, t, n } = p, { l, e } = legAt(p), stops = longStops(s, t), seat = Math.max(0, stops.findIndex((x) => x.code === t.session.seatAt)), stood = stoodOf(t), at = stationNow(s, t), level = t.session.crowd?.find((c) => c.at === at)?.level;
  const to = stationName(l.to), next = n.nextStop?.name ?? to, left = stops.slice(1).filter((x) => x.state !== 'done').length;
  // Only the two ends are known: the timetable does not have his train any more.
  const lone = stops.length <= 2;
  return (
    <Frame tone="seat" pic={<Scene name={p.dusk ? 'windownight' : 'windowday'} y={38} />} place={trainName(t.option, n.leg)}>
      <BigName name={next} />
      <Ln>{lone ? '' : 'is next. '}{lone ? `Get down there, ${fmt(e.arr)}.` : next === to ? `Get down there, ${fmt(e.arr)}.` : `Get down at ${to}, ${fmt(e.arr)}.`}</Ln>
      {!lone && <Segs stops={stops.slice(1).map((x, i) => ({ code: x.code, state: x.state, stood: i < seat }))} />}
      <div className="twoends"><span>{stood > 0 ? `Stood ${mins(stood)}` : 'Sat all the way'}</span>{!lone && <span>{left} {left === 1 ? 'station' : 'stations'} left</span>}</div>
      <Lost p={p} />
      <Gap /><Strip view="train" />
      <Tools p={p} />
      <div className="qst">How full is it? Tap if you like</div>
      <div className="crowds" role="group" aria-label="How full is it?">
        {CROWD.map((c) => <button key={c.v} type="button" aria-pressed={level === c.v} onClick={() => tellCrowd(c.v)}><span aria-hidden="true">{[1, 2, 3, 4].map((k) => <i key={k} className={k <= c.v ? 'on' : undefined} />)}</span>{c.n}</button>)}
      </div>
    </Frame>
  );
}

/* ---------- get down ---------- */
function Down(p: P) {
  const { s, t } = p, { l, e } = legAt(p), stops = longStops(s, t), before = stops.at(-2), left = e.arr - s.now, to = stationName(l.to);
  return (
    <Frame tone="down" pic={<Scene name={t.option.dir === 'home' ? 'dooreve' : 'door'} y={62} />} place={left <= 0 ? to : before ? `${before.state === 'done' ? 'Left' : 'Near'} ${before.name}` : trainName(t.option, p.n.leg)}>
      <Big size={90} wide={60} label="GET DOWN">GET<br />DOWN</Big>
      <Ln>{left > 0 ? `${to} is next, in ${mins(left)}. Go to the door.` : `This is ${to}. Get down now.`}</Ln>
      <Gap /><Strip view="train" />
      {bagUp(t, p.n.leg) && <TakeBag />}
      <Row><BigBtn flex={2} onClick={gotDown}>I got down</BigBtn><BigBtn kind="line" flex={1.2} onClick={couldNotGetDown}>Could not</BigBtn></Row>
    </Frame>
  );
}

function Stuck({ s, t, dusk }: P) {
  const x = t.session.stuck, home = t.option.dir === 'home', settings = prefs(s);
  if (!x) return null;
  const at = stationName(x.next), o = x.option, more = o ? Math.max(0, o.reachPlace - t.option.reachPlace) : 0, off = o ? settings.officeBy - o.reachPlace : 0, url = mapsUrl(settings);
  return (
    <Frame tone="stuck" pic={<Scene name={dusk ? 'crowdeve' : 'crowd'} y={62} />} place={`After ${stationName(x.at)}`}>
      <Big size={88} wide={60} label="STAY CALM">STAY<br />CALM</Big>
      <Ln>It happens. {at} is next, {fmt(x.arr)}. {x.ends ? 'Everybody gets down there.' : 'Go to the door now.'}</Ln>
      <ol className="backplan num">
        {o?.legs.map((l) => <li key={l.tripId}><b>{fmt(l.dep)}</b><span>{stationName(l.from)} to {stationName(l.to)}, {fmt(l.arr)}</span></li>)}
        {o ? <li><b>{home ? `+${more}` : fmt(o.reachPlace)}</b><span>{home ? 'min later than planned' : off >= 0 ? `Office, ${off ? `${off} min early` : 'on time'}` : `Office, ${-off} min late`}</span></li> : <li><span>No train back in the timetable. Take a cab or a bus from {at}.</span></li>}
      </ol>
      <Gap />
      <Row><BigBtn flex={2} onClick={outThere}>I’m out at {at}</BigBtn>
        {o ? <BigBtn kind="line" flex={1.2} onClick={() => openSheet({ name: 'tell' })}>{home ? 'Tell home' : 'Tell office'}</BigBtn> : <BigBtn kind="line" flex={1.2} onClick={() => native().openUrl(url)}>Open Maps</BigBtn>}</Row>
    </Frame>
  );
}
