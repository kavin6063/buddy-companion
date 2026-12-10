import { useRef, type RefObject } from "react";
import type { AnimName } from "./SpriteAnimations";
import { SPRITE } from "./SpriteAnimations";
import type { Pendulum, ReturnState, Spring } from "./swing";
import type { Traverse } from "./traverse";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * swing = hanging; drag = being moved (normal mode); stretch / return = pulled and springing back (play mode);
 * traverse = screen-wide web swinging.
 */
export type RigMode = "swing" | "drag" | "scene" | "stretch" | "return" | "traverse";

export interface DragState {
  ox: number;
  oy: number;
  sx: number;
  sy: number;
  moved: boolean;
  lastX: number;
  lastY: number;
  lastT: number;
  vx: number;
  vy: number;
}

/** The latest props the rAF loop and pointer handlers read without re-rendering. */
export interface LiveProps {
  idle: boolean;
  play: boolean;
  onRect: (r: Rect) => void;
}

/** Everything the buddy's loop, scenes and drag share. World state lives in refs so the rAF loop never re-renders React. */
export interface BuddyRig {
  rigEl: RefObject<HTMLDivElement | null>;
  /** The silk thread (dark halo + light strand); its curve is rewritten from the rAF loop. */
  webHalo: RefObject<SVGPathElement | null>;
  webSilk: RefObject<SVGPathElement | null>;
  bodyEl: RefObject<HTMLDivElement | null>;
  walkerEl: RefObject<HTMLDivElement | null>;
  /** Web anchor (ay is 0 except while traversing, when the web sticks anywhere on screen). */
  rig: RefObject<{ ax: number; ay: number; len: number; hidden: boolean }>;
  /** The webs being shot / let go while traversing, drawn in window coordinates. */
  shotEl: RefObject<SVGLineElement | null>;
  releasedEl: RefObject<SVGLineElement | null>;
  traverse: RefObject<Traverse | null>;
  /** Resolves the pending startTraverse() once the burst lands or is cut short. */
  onTraverseEnd: RefObject<(() => void) | null>;
  pend: RefObject<Pendulum>;
  tilt: RefObject<Spring>;
  mode: RefObject<RigMode>;
  /** Play mode: the spring-back in progress, the rope length to return to, and a wiggle to start on the silk. */
  ret: RefObject<ReturnState | null>;
  home: RefObject<{ len: number } | null>;
  waveKick: RefObject<number>;
  tweening: RefObject<boolean>;
  sceneAnim: RefObject<AnimName | null>;
  moodAnim: RefObject<AnimName | null>;
  /** A pose held while hanging at rest, above moods (setHolding: the battery sign). */
  holdAnim: RefObject<AnimName | null>;
  walker: RefObject<{ x: number; visible: boolean }>;
  saveSpot: RefObject<{ ax: number; len: number } | null>;
  drag: RefObject<DragState | null>;
  props: RefObject<LiveProps>;
}

export const DEFAULT_LEN = 120;
export const MIN_LEN = 24;

/** Keeps the web's anchor on screen for a sprite `W` px wide. */
export const clampAx = (ax: number, W: number): number => Math.max(W / 2, Math.min(window.innerWidth - W / 2, ax));
/** Keeps the rope long enough to see and short enough that a sprite `H` px tall stays on screen. */
export const clampLen = (len: number, H: number): number => Math.max(MIN_LEN, Math.min(window.innerHeight - H - 4, len));

/** Creates the shared refs once; `live` is copied into `props` on every render. */
export function useBuddyRig(live: LiveProps): BuddyRig {
  const props = useRef(live);
  props.current = live;
  return {
    rigEl: useRef<HTMLDivElement>(null),
    webHalo: useRef<SVGPathElement>(null),
    webSilk: useRef<SVGPathElement>(null),
    bodyEl: useRef<HTMLDivElement>(null),
    walkerEl: useRef<HTMLDivElement>(null),
    rig: useRef({ ax: window.innerWidth / 2, ay: 0, len: DEFAULT_LEN, hidden: false }),
    shotEl: useRef<SVGLineElement>(null),
    releasedEl: useRef<SVGLineElement>(null),
    traverse: useRef<Traverse | null>(null),
    onTraverseEnd: useRef<(() => void) | null>(null),
    pend: useRef<Pendulum>({ theta: 0, omega: 0 }),
    tilt: useRef<Spring>({ x: 0, v: 0 }),
    mode: useRef<RigMode>("swing"),
    ret: useRef<ReturnState | null>(null),
    home: useRef<{ len: number } | null>(null),
    waveKick: useRef(0),
    tweening: useRef(false),
    sceneAnim: useRef<AnimName | null>(null),
    moodAnim: useRef<AnimName | null>(null),
    holdAnim: useRef<AnimName | null>(null),
    walker: useRef({ x: -999, visible: false }),
    saveSpot: useRef<{ ax: number; len: number } | null>(null),
    drag: useRef<DragState | null>(null),
    props,
  };
}

/**
 * Ends a traverse burst (landed, grabbed, or a scene/bubble needs the buddy): hangs the body where it is from a
 * web to the top edge and hands over to the normal sway.
 */
export function settleTraverse(s: BuddyRig, W: number, H: number, omega = 0): void {
  const t = s.traverse.current;
  if (!t) return;
  const body = t.landing ? { x: t.landing.ax, y: t.landing.len } : t.body;
  // the swing frames pivot at the raised hand, the hang pose at the top of the head: keep the sprite where it is
  const scale = W / SPRITE.frameW;
  const [sx, sy] = SPRITE.pivot("swing", t.dir === 1);
  const [hx, hy] = SPRITE.pivot("hang");
  s.rig.current.ax = clampAx(body.x + (hx - sx) * scale, W);
  s.rig.current.ay = 0;
  s.rig.current.len = clampLen(body.y + (hy - sy) * scale, H);
  s.pend.current = { theta: 0, omega: t.landing?.omega ?? omega };
  s.tilt.current = { x: 0, v: 0 };
  s.traverse.current = null;
  s.mode.current = "swing";
  const done = s.onTraverseEnd.current;
  s.onTraverseEnd.current = null;
  done?.();
}
