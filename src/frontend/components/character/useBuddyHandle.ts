import { useImperativeHandle, useRef, type Dispatch, type ForwardedRef, type RefObject, type SetStateAction } from "react";
import type { Held } from "./HeldProp";
import { canDrink } from "./heldObjects";
import { floorLift, screenMetrics } from "./ground";
import { HOP_ANIM, hopEnded } from "./hop";
import { SPRITE, type AnimName } from "./SpriteAnimations";
import { easeInOut, easeOut, easeOutBack, lerp } from "./swing";
import { ropeBody, ropeVel, startTraverse } from "./traverse";
import { clampAx, DEFAULT_LEN, MIN_LEN, settleTraverse, type BuddyRig } from "./useBuddyRig";

export type SceneEntrance = "swing" | "walk";
export type Corner = "bottom-left" | "bottom-right" | "bottom-center";

export interface BuddyHandle {
  /** Brings the buddy to the middle of the screen holding the `held` object out; resolves once it's in place. */
  playScene(entrance: SceneEntrance): Promise<void>;
  /** Plays the reaction ("done" drinks from the bottle, or cheers) and returns the buddy to exactly where it was. */
  endScene(result: "done" | "snooze"): Promise<void>;
  /** Back to the default spot (top centre on the web). */
  resetPosition(): void;
  /** Expression to show at rest (null = plain hang/idle). Scenes and dragging take precedence. */
  setMood(anim: AnimName | null): void;
  /** A burst of screen-wide web swinging; resolves when the buddy hangs still again (landed or cut short). */
  startTraverse(): Promise<void>;
  /** Cuts a swinging burst short: the buddy hangs from the top edge wherever it is. */
  stopTraverse(): void;
  /** Lowers itself to the bottom edge and stays still: a corner for Do Not Disturb, the centre for the battery sign. */
  napInCorner(corner: Corner): Promise<void>;
  /** Back from the nap corner to where it was before. */
  leaveCorner(): Promise<void>;
  /** A pose held while at rest (e.g. holding the battery sign); null = back to moods. */
  setHolding(anim: AnimName | null): void;
  /** A short happy bounce (click reactions, plugged in); skipped during scenes. */
  hop(): Promise<void>;
}

interface HandleOpts {
  W: number;
  H: number;
  scale: number;
  idle: boolean;
  heldRef: RefObject<Held>;
  setWalkerAnim: Dispatch<SetStateAction<AnimName | null>>;
  onMoved: (anchorFrac: number, len: number) => void;
}

const WALK_SPEED = 150; // px/s for the walk-in scene

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The buddy's scripted moves (scenes, swinging bursts, naps), exposed through the component's ref. */
export function useBuddyHandle(ref: ForwardedRef<BuddyHandle>, s: BuddyRig, { W, H, scale, idle, heldRef, setWalkerAnim, onMoved }: HandleOpts): void {
  const { rig, pend, mode, ret, home, tweening, sceneAnim, moodAnim, holdAnim, walker, saveSpot, drag, traverse, onTraverseEnd } = s;
  const napSpot = useRef<{ ax: number; len: number } | null>(null);

  /** Runs `fn(eased t)` every frame for `ms`; physics pauses meanwhile. Reduced motion jumps straight to the end. */
  const tween = (ms: number, ease: (t: number) => number, fn: (t: number) => void) =>
    new Promise<void>((resolve) => {
      tweening.current = true;
      const start = performance.now();
      const dur = reducedMotion() ? 1 : Math.max(1, ms);
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / dur);
        fn(ease(t));
        if (t < 1) requestAnimationFrame(tick);
        else {
          tweening.current = false;
          resolve();
        }
      };
      requestAnimationFrame(tick);
    });

  /** Zip up the web, slide along the top edge to `ax`, then lower to `len`. */
  const travel = async (ax: number, len: number, drop: (t: number) => number = easeOut) => {
    const r = rig.current;
    const th0 = pend.current.theta;
    const len0 = r.len;
    await tween(450, easeInOut, (t) => {
      r.len = lerp(len0, MIN_LEN, t);
      pend.current.theta = lerp(th0, 0, t);
    });
    const ax0 = r.ax;
    await tween(Math.min(1100, 300 + Math.abs(ax - ax0) * 0.8), easeInOut, (t) => (r.ax = lerp(ax0, ax, t)));
    await tween(900, drop, (t) => (r.len = lerp(MIN_LEN, len, t)));
  };

  useImperativeHandle(ref, () => ({
    async playScene(entrance) {
      if (mode.current === "scene") return;
      if (mode.current === "traverse") settleTraverse(s, W, H);
      drag.current = null;
      const cx = window.innerWidth / 2;

      mode.current = "scene";
      const r = rig.current;
      const spot = { ax: r.ax, len: r.len };
      saveSpot.current = spot;
      const th0 = pend.current.theta;

      if (entrance === "walk") {
        // reel up out of sight, then walk in from the left carrying the object
        sceneAnim.current = "hang";
        await tween(600, easeInOut, (t) => {
          r.len = lerp(spot.len, -H - 20, t);
          pend.current.theta = lerp(th0, 0, t);
        });
        r.hidden = true;
        walker.current = { x: -W, visible: true };
        setWalkerAnim("walk_bottle");
        const from = -W,
          to = cx - W / 2;
        await tween(((to - from) / WALK_SPEED) * 1000, (t) => t, (t) => (walker.current.x = lerp(from, to, t)));
        setWalkerAnim("show_bottle");
        return;
      }

      // swing entrance: zip up, slide along the top to the middle, drop down holding the object out
      sceneAnim.current = "hang";
      await tween(450, easeInOut, (t) => {
        r.len = lerp(spot.len, MIN_LEN, t);
        pend.current.theta = lerp(th0, 0, t);
      });
      const ax0 = r.ax;
      await tween(Math.min(1100, 300 + Math.abs(cx - ax0) * 0.8), easeInOut, (t) => (r.ax = lerp(ax0, cx, t)));
      sceneAnim.current = "hang_bottle";
      const target = Math.max(MIN_LEN + 40, window.innerHeight * 0.38 - H / 2);
      await tween(1200, easeOutBack, (t) => (r.len = lerp(MIN_LEN, target, t)));
      pend.current = { theta: 0, omega: 0.12 }; // a little playful swing while it waits
    },

    async endScene(result) {
      if (mode.current !== "scene") return;
      const r = rig.current;
      const back = saveSpot.current ?? { ax: window.innerWidth / 2, len: DEFAULT_LEN };
      // only the bottle can be drunk from; anything else gets a happy little cheer
      const drink = canDrink(heldRef.current.object ?? heldRef.current.fallback);

      if (walker.current.visible) {
        setWalkerAnim(result === "done" ? "happy" : "talk");
        await wait(result === "done" ? 1400 : 700);
        setWalkerAnim("walk_bottle");
        const from = walker.current.x,
          to = window.innerWidth + 10;
        await tween(((to - from) / WALK_SPEED) * 1000, (t) => t, (t) => (walker.current.x = lerp(from, to, t)));
        walker.current.visible = false;
        setWalkerAnim(null);
        // drop back onto the old web spot
        r.ax = back.ax;
        r.len = -H - 20;
        r.hidden = false;
        pend.current = { theta: 0, omega: 0 };
        sceneAnim.current = "hang";
        await tween(900, easeOutBack, (t) => (r.len = lerp(-H - 20, back.len, t)));
      } else {
        if (result === "done") {
          sceneAnim.current = drink ? "drink" : "hang_happy";
          await wait(drink ? 1800 : 1200);
        }
        sceneAnim.current = "hang";
        await travel(back.ax, back.len);
      }
      pend.current = { theta: 0, omega: 0.05 };
      sceneAnim.current = null;
      saveSpot.current = null;
      mode.current = "swing";
    },

    setMood(anim) {
      moodAnim.current = anim;
    },

    startTraverse() {
      if (mode.current !== "swing" || idle) return Promise.resolve();
      const r = rig.current;
      const { theta, omega } = pend.current;
      // the swing frames pivot at the raised hand, the hang pose at the top of the head: keep the sprite where it is
      const [sx, sy] = SPRITE.pivot("swing");
      const [hx, hy] = SPRITE.pivot("hang");
      const dx = (sx - hx) * scale;
      const dy = (sy - hy) * scale;
      const top = ropeBody({ x: r.ax, y: 0 }, r.len, theta);
      const env = { w: window.innerWidth, h: window.innerHeight, W, H, scale, rng: Math.random };
      traverse.current = startTraverse({ x: r.ax + dx, y: dy }, { x: top.x + dx, y: top.y + dy }, ropeVel(r.len, theta, omega), env);
      mode.current = "traverse";
      return new Promise<void>((resolve) => {
        onTraverseEnd.current = () => {
          onMoved(rig.current.ax / window.innerWidth, rig.current.len);
          resolve();
        };
      });
    },

    stopTraverse() {
      if (mode.current === "traverse") settleTraverse(s, W, H);
    },

    resetPosition() {
      if (mode.current === "scene") return;
      if (mode.current === "traverse") settleTraverse(s, W, H);
      ret.current = null;
      home.current = null;
      mode.current = "swing";
      const r = rig.current;
      r.ax = window.innerWidth / 2;
      r.len = DEFAULT_LEN;
      pend.current = { theta: 0, omega: 0.1 };
      onMoved(0.5, DEFAULT_LEN);
    },

    async napInCorner(corner) {
      if (mode.current === "scene") return;
      if (mode.current === "traverse") settleTraverse(s, W, H);
      drag.current = null;
      const x = corner === "bottom-left" ? W / 2 + 12 : corner === "bottom-center" ? window.innerWidth / 2 : window.innerWidth - W / 2 - 12;
      const ax = clampAx(x, W);
      const r = rig.current;
      napSpot.current ??= { ax: r.ax, len: r.len };
      // down to the floor line, clear of an auto-hidden Dock
      await travel(ax, Math.max(MIN_LEN, window.innerHeight - floorLift(screenMetrics()) - H));
      pend.current = { theta: 0, omega: 0 };
    },

    async leaveCorner() {
      const back = napSpot.current;
      napSpot.current = null;
      if (!back || mode.current === "scene") return;
      if (mode.current === "traverse") settleTraverse(s, W, H);
      await travel(back.ax, back.len, easeOutBack);
      pend.current = { theta: 0, omega: 0.05 };
    },

    setHolding(anim) {
      holdAnim.current = anim;
    },

    async hop() {
      if (mode.current !== "swing" || sceneAnim.current) return;
      sceneAnim.current = HOP_ANIM;
      if (!reducedMotion()) pend.current = { theta: pend.current.theta, omega: pend.current.omega + 0.15 };
      await wait(900);
      sceneAnim.current = hopEnded(sceneAnim.current, mode.current);
    },
  }));
}
