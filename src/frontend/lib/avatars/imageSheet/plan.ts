// Every frame of a sheet made from one still image: how the figure is posed and what is drawn around it.
// Rows follow the app's sprite layout (animations.json); tests check the names and frame counts match.

export type MarkChar = "?" | "!" | "z" | "Z" | "dot" | "*";
/** A mark beside the figure, top-left corner in frame px. "*" is a yellow sparkle; the rest are white with an outline. */
export interface Mark {
  ch: MarkChar;
  x: number;
  y: number;
}
export type Extra = "webUp" | "laptop" | "shoot";
export interface FrameSpec {
  /** stand: upright on the ground. hang: upside down on a web from the top. swing: from a web held in the right hand. */
  kind: "stand" | "hang" | "swing";
  /** Frame px: > 0 sinks (squashing when standing), < 0 lifts off the ground. */
  bob?: number;
  /** Clockwise tilt in degrees. */
  deg?: number;
  sx?: number;
  sy?: number;
  /** Swing frames: sway step (-1, 0, 1). */
  sway?: number;
  /** Laptop frames: which hand is lifted while typing. */
  typing?: -1 | 0 | 1;
  marks?: Mark[];
  extras?: Extra[];
}
export interface PlanRow {
  name: string;
  frames: FrameSpec[];
}

const stand = (o: Omit<FrameSpec, "kind"> = {}): FrameSpec => ({ kind: "stand", ...o });
const hang = (o: Omit<FrameSpec, "kind"> = {}): FrameSpec => ({ kind: "hang", ...o });
const swing = (o: Omit<FrameSpec, "kind"> = {}): FrameSpec => ({ kind: "swing", ...o });
const m = (ch: MarkChar, x: number, y: number): Mark => ({ ch, x, y });
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

const WALK: FrameSpec[] = [
  [-4, 0],
  [-2, -1],
  [0, 0],
  [4, 0],
  [2, -1],
  [0, 0],
].map(([deg, bob]) => stand({ deg, bob }));

export const SHEET_PLAN: readonly PlanRow[] = [
  { name: "idle", frames: [0, 0, 1, 1, 0, 0].map((bob, i) => stand({ bob, deg: i === 5 ? 1 : 0 })) },
  {
    name: "happy",
    frames: [
      stand({ bob: 2, sy: 0.97 }),
      stand({ bob: -3, sy: 1.02 }),
      stand({ bob: -6, sy: 1.03, marks: [m("*", 3, 4)] }),
      stand({ bob: -5, sy: 1.02, marks: [m("*", 55, 8)] }),
      stand({ bob: -2 }),
      stand({ bob: 1, sy: 0.98 }),
    ],
  },
  { name: "thinking", frames: range(4).map((i) => stand({ deg: 4, marks: range(i).map((k) => m("dot", 50 + 5 * k, 6 - 3 * k)) })) },
  {
    name: "sleep",
    frames: [
      stand({ bob: 2, deg: 6, marks: [m("z", 50, 6)] }),
      stand({ bob: 2, deg: 6, marks: [m("z", 51, 4)] }),
      stand({ bob: 3, deg: 7, marks: [m("Z", 52, 0)] }),
      stand({ bob: 3, deg: 7, marks: [m("Z", 53, -2), m("z", 47, 8)] }),
    ],
  },
  { name: "alert", frames: range(4).map((i) => (i % 2 ? stand({ bob: -2, sy: 1.02, marks: [m("!", 54, -2)] }) : stand({ marks: [m("!", 54, 0)] }))) },
  { name: "walk", frames: WALK },
  { name: "walk_bottle", frames: WALK },
  { name: "show_bottle", frames: [0, -1, -2, -1].map((bob, i) => stand({ bob, marks: i === 2 ? [m("*", 6, 4)] : [] })) },
  { name: "sit", frames: [0.86, 0.87, 0.86, 0.87].map((sy) => stand({ sy, sx: 1.03 })) },
  { name: "hang", frames: [0, 0, 1, 1, 0, 0].map((bob) => hang({ bob })) },
  { name: "hang_bottle", frames: [0, 1, 0, 1].map((bob) => hang({ bob })) },
  { name: "drink", frames: range(4).map((i) => hang({ bob: i % 2, marks: i >= 2 ? [m("*", 4, i === 2 ? 30 : 18)] : [] })) },
  {
    name: "curious",
    frames: [stand({ deg: -5, marks: [m("?", 52, 0)] }), stand({ deg: -9, marks: [m("?", 52, -2)] }), stand({ deg: 5, marks: [m("?", 52, -1)] }), stand()],
  },
  { name: "work", frames: range(4).map((i) => stand({ typing: i % 2 ? 1 : -1, extras: ["laptop"] })) },
  { name: "talk", frames: [stand({ deg: 2 }), stand({ bob: 1 }), stand({ deg: -2 }), stand({ bob: 1 })] },
  { name: "jump", frames: [stand({ bob: 3, sy: 0.94 }), stand({ bob: -6, deg: -6, sy: 1.04, extras: ["webUp"] })] },
  { name: "drag", frames: [stand({ bob: -1, deg: -6 }), stand({ bob: -1, deg: 6 })] },
  {
    name: "hang_happy",
    frames: [0, 1, 2, 1].map((i) => hang({ bob: i === 2 ? 1 : 0, marks: i === 1 ? [m("*", 4, 34)] : i === 2 ? [m("*", 54, 30)] : [] })),
  },
  {
    name: "hang_curious",
    frames: [hang({ deg: -5, marks: [m("?", 52, 34)] }), hang({ bob: 1, deg: -8, marks: [m("?", 52, 32)] }), hang({ deg: 4, marks: [m("?", 52, 33)] }), hang()],
  },
  { name: "hang_alert", frames: [0, 1, 0, 1].map((bob) => hang({ bob, marks: [m("!", 54, 32 + bob)] })) },
  { name: "hang_think", frames: range(4).map((i) => hang({ deg: 3, marks: range(i).map((k) => m("dot", 52 + 4 * k, 44 - 4 * k)) })) },
  {
    name: "hang_sleep",
    frames: [
      hang({ marks: [m("z", 52, 40)] }),
      hang({ marks: [m("z", 53, 37)] }),
      hang({ bob: 1, marks: [m("Z", 53, 32)] }),
      hang({ bob: 1, marks: [m("Z", 54, 29), m("z", 49, 41)] }),
    ],
  },
  { name: "hang_talk", frames: [hang({ deg: 2 }), hang({ bob: 1 }), hang({ deg: -2 }), hang({ bob: 1 })] },
  { name: "hang_sad", frames: [0, 0, 1, 1].map((bob, i) => hang({ bob, deg: i % 2 ? -2 : 0 })) },
  { name: "swing", frames: [0, 1, 0, -1].map((sway) => swing({ sway })) },
  { name: "swing_shoot", frames: [0, 1].map((sway) => swing({ sway, extras: ["shoot"] })) },
  { name: "hang_laptop", frames: [-1, 1, -1, 1].map((typing, i) => hang({ bob: i === 2 ? 1 : 0, typing: typing === 1 ? 1 : -1, extras: ["laptop"] })) },
];
