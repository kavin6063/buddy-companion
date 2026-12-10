import { useEffect } from "react";
import { isSleepAnim, isWorkAnim, SPRITE, type AnimName } from "./SpriteAnimations";
import { floorLift, screenMetrics } from "./ground";
import { returnSettled, stepPendulum, stepReturn, stepSpring, type Spring } from "./swing";
import { bodyRotation, fromHand, releasedEnd, shotEnd, stepTraverse, type Traverse, type TraverseEnv } from "./traverse";
import { bowTarget, ropePath, threadUpdate } from "./webThread";
import { clampAx, clampLen, settleTraverse, type BuddyRig } from "./useBuddyRig";

interface LoopSize {
  W: number;
  H: number;
  scale: number;
}

interface LoopOut {
  setAnim: (a: AnimName) => void;
  /** Mirror the sprite (travelling right while traversing). */
  setFlip: (f: boolean) => void;
}

const setLine = (el: SVGLineElement, a: { x: number; y: number }, b: { x: number; y: number }, opacity = 1) => {
  el.setAttribute("x1", a.x.toFixed(1));
  el.setAttribute("y1", a.y.toFixed(1));
  el.setAttribute("x2", b.x.toFixed(1));
  el.setAttribute("y2", b.y.toFixed(1));
  el.style.opacity = String(opacity);
  el.style.display = "";
};

/**
 * The physics + render loop: steps the pendulum / drag lean / play-mode spring-back / traverse burst, writes
 * transforms straight to the DOM, reports the clickable rect, and calls `setAnim` only when the pose changes.
 */
export function useSpriteLoop(s: BuddyRig, { W, H, scale }: LoopSize, { setAnim, setFlip }: LoopOut): void {
  const { rigEl, webHalo, webSilk, bodyEl, walkerEl, shotEl, releasedEl, rig, pend, tilt, mode, ret, home, waveKick, tweening, sceneAnim, moodAnim, holdAnim, walker, drag, traverse, props } = s;
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    let curAnim: AnimName = "hang";
    let curFlip = false;
    const env = (): TraverseEnv => ({ w: window.innerWidth, h: window.innerHeight, W, H, scale, rng: Math.random });
    /** The hanging buddy's walk-in scene walks on the same floor (clear of an auto-hidden Dock). */
    const walkerTop = () => window.innerHeight - floorLift(screenMetrics()) - SPRITE.groundY * scale;
    // silk thread: straight at rest; bows into a curve while swinging or dragged, easing back as it settles;
    // in play mode a let-go also sets off an S-shaped wiggle that dies down as the buddy settles
    let bow: Spring = { x: 0, v: 0 };
    let wave: Spring = { x: 0, v: 0 };
    let drawn: string | null = null;
    const drawThread = (len: number, dt: number, omega: number, dragVx: number) => {
      const target = props.current.idle && mode.current === "swing" ? 0 : bowTarget(omega, len, dragVx, scale);
      bow = stepSpring(bow, target, dt, 30, 7);
      if (waveKick.current) {
        wave = { x: waveKick.current, v: 0 };
        waveKick.current = 0;
      }
      wave = stepSpring(wave, 0, dt, 70, 2.2);
      // between two webs (flying) there is no thread at all
      const d = threadUpdate(drawn, len <= 0 ? "" : ropePath(len, Math.abs(bow.x) < 0.25 ? 0 : bow.x, Math.abs(wave.x) < 0.25 ? 0 : wave.x));
      if (d == null) return;
      drawn = d;
      webHalo.current?.setAttribute("d", d);
      webSilk.current?.setAttribute("d", d);
    };
    /** The web being shot from the free hand and the one just let go, in window coordinates. */
    const drawWebs = (t: Traverse | null, flip: boolean) => {
      const shot = shotEl.current;
      const rel = releasedEl.current;
      if (!shot || !rel) return;
      if (!t || !t.shot) shot.style.display = "none";
      if (!t || !t.released) rel.style.display = "none";
      if (!t) return;
      const rot = bodyRotation(t);
      if (t.shot) setLine(shot, fromHand(t.body, rot, SPRITE.shootHand, scale, flip), shotEnd(t.shot, fromHand(t.body, rot, SPRITE.shootHand, scale, flip)));
      if (t.released) {
        const { at, opacity } = releasedEnd(t.released, t.body);
        setLine(rel, t.released.to, at, opacity);
      }
    };
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const r = rig.current;
      let m = mode.current;

      if (m === "traverse" && traverse.current) {
        const t = stepTraverse(traverse.current, dt, env());
        if (t.landing) {
          settleTraverse(s, W, H); // lands at the bottom of the last swing, hanging from the top edge again
          m = mode.current;
        } else {
          const onRope = t.phase !== "fly";
          r.ax = onRope ? t.anchor.x : t.body.x;
          r.ay = onRope ? t.anchor.y : t.body.y;
          r.len = onRope ? t.len : 0;
          pend.current = { theta: bodyRotation(t), omega: onRope ? t.omega : 0 };
          tilt.current = { x: 0, v: 0 };
        }
      }
      if (m === "drag" || m === "stretch") {
        if (m === "drag") pend.current = { theta: 0, omega: 0 }; // stretched: the pointer sets the angle
        const d = drag.current;
        // carried: the body leans against the motion like a dangling toy
        const target = Math.max(-0.21, Math.min(0.21, (d?.vx ?? 0) * 0.0006));
        tilt.current = stepSpring(tilt.current, target, dt, 40, 6);
        if (d) {
          d.vx *= Math.pow(0.02, dt); // velocity fades when the cursor stops
          d.vy *= Math.pow(0.02, dt);
        }
      } else if (m === "return" && ret.current && home.current) {
        // let go in play mode: spring back up the web and swing to rest, then hand over to the normal sway
        ret.current = stepReturn(ret.current, home.current.len, dt);
        r.len = ret.current.len.x;
        pend.current = { theta: ret.current.ang.x, omega: ret.current.ang.v };
        tilt.current = stepSpring(tilt.current, 0, dt, 18, 3.2);
        if (returnSettled(ret.current, home.current.len)) {
          r.len = home.current.len;
          pend.current = { theta: ret.current.ang.x, omega: props.current.idle ? 0 : ret.current.ang.v };
          ret.current = null;
          home.current = null;
          mode.current = "swing";
        }
      } else if (m !== "traverse") {
        if (!tweening.current) pend.current = stepPendulum(pend.current, dt, props.current.idle && m === "swing");
        tilt.current = stepSpring(tilt.current, 0, dt, 18, 3.2); // slow, wobbly settle
      }
      if (props.current.idle && m === "swing") tilt.current = { x: 0, v: 0 };

      if (m !== "traverse") r.ay = 0;
      r.ax = clampAx(r.ax, W);
      if (m === "swing" || m === "drag") r.len = clampLen(r.len, H); // a stretched web may reach anywhere
      const theta = pend.current.theta;
      const trav = m === "traverse" ? traverse.current : null;
      const flip = trav?.dir === 1;

      const [px, py] = SPRITE.pivot(curAnim, flip).map((v) => v * scale);
      if (rigEl.current) {
        rigEl.current.style.transform = `translate(${r.ax}px, ${r.ay}px) rotate(${theta}rad)`;
        rigEl.current.style.visibility = r.hidden ? "hidden" : "visible";
      }
      const carried = m === "drag" || m === "stretch";
      // a stretched web is taut, so it only bows a little with the pull
      drawThread(r.len, dt, carried ? 0 : pend.current.omega, carried ? (drag.current?.vx ?? 0) * (m === "stretch" ? 0.4 : 1) : 0);
      drawWebs(trav, flip);
      if (bodyEl.current) {
        bodyEl.current.style.transformOrigin = `${px}px ${py}px`;
        bodyEl.current.style.transform = `translate(${-px}px, ${r.len - py}px) rotate(${tilt.current.x}rad)`;
      }
      // clickable/anchor rect for click-through + bubble placement
      if (walker.current.visible) {
        props.current.onRect({ x: walker.current.x + scale * 8, y: walkerTop(), w: W - scale * 16, h: SPRITE.groundY * scale });
      } else if (!r.hidden) {
        const bx = r.ax - Math.sin(theta) * r.len;
        const by = r.ay + Math.cos(theta) * r.len;
        props.current.onRect({ x: bx - px + scale * 8, y: by - py + scale * 2, w: W - scale * 16, h: H - scale * 6 });
      } else props.current.onRect({ x: -9999, y: -9999, w: 0, h: 0 });
      if (walkerEl.current) {
        walkerEl.current.style.display = walker.current.visible ? "block" : "none";
        walkerEl.current.style.transform = `translate(${Math.round(walker.current.x)}px, ${Math.round(walkerTop())}px)`;
      }

      // stay-still mode only lets sleep and the laptop through (held still), so the buddy doesn't fidget when told to be idle
      const ma = moodAnim.current;
      const calm = ma != null && (isSleepAnim(ma) || isWorkAnim(ma));
      const atRest = m === "swing";
      const mood = atRest && (!props.current.idle || calm) ? ma : null;
      const travAnim: AnimName | null = trav ? (trav.phase === "swing" ? "swing" : "swing_shoot") : null;
      const hold = atRest ? holdAnim.current : null;
      // the buddy keeps the plain hang pose while dragged (mood is null then)
      const next: AnimName = sceneAnim.current ?? travAnim ?? hold ?? mood ?? "hang";
      if (next !== curAnim) {
        curAnim = next;
        setAnim(next);
      }
      if (flip !== curFlip) {
        curFlip = flip;
        setFlip(flip);
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- everything else is a stable ref, a setState or derived from scale; only a size change restarts the loop
  }, [W, H, scale]);
}
