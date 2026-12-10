import { invoke } from "@tauri-apps/api/core";
import { flickOmega, releaseOmega, startReturn, stretchPose } from "./swing";
import { clampAx, clampLen, type BuddyRig, settleTraverse } from "./useBuddyRig";

interface DragOptions {
  W: number;
  H: number;
  scale: number;
  onActivate: () => void;
  /** Any touch of the buddy (press or drag): keeps it awake. */
  onInteract?: () => void;
  onMoved: (anchorFrac: number, len: number) => void;
}

export interface PointerHandlers {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: () => void;
}

/**
 * Drag & click on the buddy. A click activates; a drag carries it (normal mode) or, in play mode, stretches the web
 * from its pinned anchor and springs back with the flick's momentum on release.
 */
export function usePlayMode(s: BuddyRig, { W, H, scale, onActivate, onInteract, onMoved }: DragOptions): PointerHandlers {
  const { rig, pend, mode, ret, home, waveKick, drag, props } = s;

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || mode.current === "scene") return;
    onInteract?.();
    if (mode.current === "traverse") settleTraverse(s, W, H); // grabbed mid-swing: hang right here first
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = rig.current;
    const th = pend.current.theta;
    const bx = r.ax - Math.sin(th) * r.len;
    const by = Math.cos(th) * r.len;
    drag.current = {
      ox: e.clientX - bx,
      oy: e.clientY - by,
      sx: e.clientX,
      sy: e.clientY,
      moved: false,
      lastX: e.clientX,
      lastY: e.clientY,
      lastT: performance.now(),
      vx: 0,
      vy: 0,
    };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) {
      d.moved = true;
      onInteract?.();
      if (props.current.play) {
        // grabbing it again mid-flight keeps the original spot to return to
        if (!(mode.current === "return" && home.current)) home.current = { len: rig.current.len };
        ret.current = null;
        mode.current = "stretch";
      } else mode.current = "drag";
      void invoke("set_overlay_interactive", { interactive: true });
    }
    if (!d.moved || mode.current === "scene") return;
    const now = performance.now();
    const dt = Math.max(1, now - d.lastT) / 1000;
    d.vx = d.vx * 0.6 + ((e.clientX - d.lastX) / dt) * 0.4;
    d.vy = d.vy * 0.6 + ((e.clientY - d.lastY) / dt) * 0.4;
    d.lastX = e.clientX;
    d.lastY = e.clientY;
    d.lastT = now;
    if (mode.current === "stretch") {
      // the anchor stays pinned; the web stretches to wherever the buddy is pulled, in any direction
      const pose = stretchPose(rig.current.ax, e.clientX - d.ox, e.clientY - d.oy);
      pend.current = { theta: pose.theta, omega: 0 };
      rig.current.len = Math.max(8, pose.len);
      return;
    }
    // the web follows straight above the body, wherever it's carried
    rig.current.ax = clampAx(e.clientX - d.ox, W);
    rig.current.len = clampLen(e.clientY - d.oy, H);
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (!d.moved) {
      onActivate();
      return;
    }
    void invoke("set_overlay_interactive", { interactive: false });
    if (mode.current === "scene") return;
    const r = rig.current;
    if (mode.current === "stretch" && home.current) {
      // play mode: let go → spring back home with the flick's momentum, the silk wiggling as it snaps
      const theta = pend.current.theta;
      ret.current = startReturn(r.len, theta, flickOmega(d.vx, d.vy, theta, r.len));
      const pulled = Math.abs(r.len - home.current.len) + Math.abs(Math.sin(theta)) * r.len;
      waveKick.current = (Math.random() < 0.5 ? -1 : 1) * Math.min(9 * scale, 3 + pulled * 0.05);
      mode.current = "return";
      return;
    }
    // settle exactly here: start at rest position with the throw's momentum
    pend.current = { theta: 0, omega: props.current.idle ? 0 : releaseOmega(d.vx, r.len) };
    mode.current = "swing";
    onMoved(r.ax / window.innerWidth, r.len);
  };

  return { onPointerDown, onPointerMove, onPointerUp };
}
