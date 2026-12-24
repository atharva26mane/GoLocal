/** Short 3D films, one for each moment. The still picture is shown when the phone asks for less motion, and while the film loads. */
import arrive from './arrive.webp'; import arriveS from './arrive-still.webp'; import arriveeve from './arriveeve.webp'; import arriveeveS from './arriveeve-still.webp';
import crowd from './crowd.webp'; import crowdS from './crowd-still.webp'; import crowdeve from './crowdeve.webp'; import crowdeveS from './crowdeve-still.webp';
import door from './door.webp'; import doorS from './door-still.webp'; import dooreve from './dooreve.webp'; import dooreveS from './dooreve-still.webp';
import standing from './standing.webp'; import standingS from './standing-still.webp'; import street from './street.webp'; import streetS from './street-still.webp';
import windowday from './windowday.webp'; import windowdayS from './windowday-still.webp'; import windownight from './windownight.webp'; import windownightS from './windownight-still.webp';
import idleP from './idleP-still.webp'; import idleN from './idleN-still.webp'; import idleNe from './idleNe-still.webp'; import idleV from './idleV-still.webp'; import idleVe from './idleVe-still.webp';
import idleTe from './idleTe-still.webp'; import idleT from './idleT-still.webp'; import idlePe from './idlePe-still.webp';

/** film, still. idleX: a train that stands at Panvel, Nerul, Vashi or Thane; "e" = after sunset. */
export const SCENES = {
  street: [street, streetS], arrive: [arrive, arriveS], arriveeve: [arriveeve, arriveeveS], standing: [standing, standingS], windowday: [windowday, windowdayS], windownight: [windownight, windownightS],
  door: [door, doorS], dooreve: [dooreve, dooreveS], crowd: [crowd, crowdS], crowdeve: [crowdeve, crowdeveS],
  idleP: [idleP, idleP], idleN: [idleN, idleN], idleNe: [idleNe, idleNe], idleV: [idleV, idleV], idleVe: [idleVe, idleVe], idleTe: [idleTe, idleTe], idleT: [idleT, idleT], idlePe: [idlePe, idlePe],
} as const satisfies Record<string, readonly [string, string]>;
export type Scene = keyof typeof SCENES;
