// One pooled particle emitter (PRD Tier 2 §2.4): notes, rain, hearts and the equip sparkle share 16 pre-allocated
// slots and never allocate per frame. Pure: the simulation takes a clock and random source, the canvas draws it.
import type { HeadBox } from "../SpriteAnimations";
import type { RGB } from "./accessoryArt";

export type ParticleType = "notes" | "rain" | "hearts" | "sparkle";

export interface Particle {
  alive: boolean;
  type: ParticleType;
  x: number;
  y: number;
  born: number;
  life: number;
  /** Sideways drift phase (notes) or glyph variant (notes ♪/♫, frames). */
  seed: number;
}

export const POOL_SIZE = 16;
export const MAX_LIVE: Record<ParticleType, number> = { notes: 4, rain: 10, hearts: 3, sparkle: 5 };
export const LIFE_MS: Record<ParticleType, number> = { notes: 1500, rain: 600, hearts: 1200, sparkle: 250 };

export interface Emitter {
  pool: Particle[];
  nextNote: number;
  nextRain: number;
}

export const newEmitter = (): Emitter => ({
  pool: Array.from({ length: POOL_SIZE }, () => ({ alive: false, type: "notes", x: 0, y: 0, born: 0, life: 0, seed: 0 })),
  nextNote: 0,
  nextRain: 0,
});

const liveCount = (e: Emitter, t: ParticleType) => e.pool.reduce((n, p) => n + (p.alive && p.type === t ? 1 : 0), 0);

function spawn(e: Emitter, type: ParticleType, x: number, y: number, now: number, seed: number): void {
  if (liveCount(e, type) >= MAX_LIVE[type]) return;
  const slot = e.pool.find((p) => !p.alive);
  if (!slot) return;
  Object.assign(slot, { alive: true, type, x, y, born: now, life: LIFE_MS[type], seed });
}

/** Where particles come from on this frame: the crown for notes/hearts, a 48px band above the sprite for rain. */
export interface Sources {
  head: HeadBox;
  frameW: number;
}

/** Spawns what the look asks for; `now` in ms. Rain is spawned every 120 ms, notes every 700-1100 ms. */
export function emit(e: Emitter, s: Sources, want: { notes: boolean; rain: boolean }, now: number, rng: () => number): void {
  const crownY = s.head.upright ? s.head.top : s.head.bottom;
  if (want.notes && now >= e.nextNote) {
    e.nextNote = now + 700 + rng() * 400;
    const side = rng() < 0.5 ? -1 : 1;
    spawn(e, "notes", s.head.cx + side * (10 + rng() * 8), crownY - (s.head.upright ? 4 : -4), now, rng());
  }
  if (want.rain && now >= e.nextRain) {
    e.nextRain = now + 120;
    spawn(e, "rain", s.frameW / 2 - 24 + rng() * 48, -30, now, rng());
  }
}

/** A burst on an event: hearts rise from the crown, sparkles pop around a point. */
export function burst(e: Emitter, type: "hearts" | "sparkle", x: number, y: number, now: number, rng: () => number): void {
  const n = type === "hearts" ? 3 : 5;
  for (let i = 0; i < n; i++) spawn(e, type, x + (rng() - 0.5) * 16, y + (rng() - 0.5) * 8, now, rng());
}

/** Ages every particle; expired ones go back to the pool. */
export function step(e: Emitter, now: number): void {
  for (const p of e.pool) if (p.alive && now - p.born >= p.life) p.alive = false;
}

/** Draw position and fade for a particle at `now`. */
export function placement(p: Particle, now: number): { x: number; y: number; t: number; alpha: number } {
  const t = Math.min(1, (now - p.born) / p.life);
  switch (p.type) {
    case "notes":
      return { x: p.x + Math.sin(t * Math.PI * 2 + p.seed * 6) * 6, y: p.y - t * 20, t, alpha: 1 - t * t };
    case "rain":
      return { x: p.x, y: p.y + t * 24, t, alpha: 1 };
    case "hearts":
      return { x: p.x, y: p.y - t * 14, t, alpha: 1 - t };
    case "sparkle":
      return { x: p.x, y: p.y, t, alpha: 1 };
  }
}

/** The loop rate a mix of particles needs (PRD §2.4): rain 15 fps, notes 10 fps. */
export const fpsFor = (want: { notes: boolean; rain: boolean }, anyAlive: boolean): number => (want.rain ? 15 : want.notes || anyAlive ? 10 : 0);

// ---- glyphs (frame px) ----
export const NOTE1 = ["..1", "..1", "..1", "111", "111"];
export const NOTE2 = [".1111", ".1..1", ".1..1", "11.11", "11.11"];
export const DROP = ["1", "1", "1", "1"];
export const HEART = [".1.1.", "11111", "11111", ".111.", "..1.."];
export const SPARK: string[][] = [["..1..", ".....", "1...1", ".....", "..1.."], ["..1..", "..1..", "11111", "..1..", "..1.."], [".1.1.", "..1..", "1...1", "..1..", ".1.1."]];

export const PARTICLE_COLORS: Record<ParticleType, RGB> = { notes: [255, 226, 120], rain: [150, 196, 255], hearts: [240, 90, 120], sparkle: [255, 250, 200] };

export function glyphFor(p: Particle, t: number): string[] {
  switch (p.type) {
    case "notes":
      return p.seed < 0.5 ? NOTE1 : NOTE2;
    case "rain":
      return DROP;
    case "hearts":
      return HEART;
    case "sparkle":
      return SPARK[Math.min(2, Math.floor(t * 3))];
  }
}
