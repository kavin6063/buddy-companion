// Weighted, no-repeat line picker (PRD §3.5). Randomness and the recent buffer are injected for tests.
import raw from "@lines/lines.json";
import { z } from "zod";
import { LineSchema, type Line, type LineCtx } from "./schema";

export const LINES: Line[] = z.array(LineSchema).parse(raw);

export const RECENT_SIZE = 20;

export interface LineVars {
  name: string;
  buddy: string;
}

export interface PickedLine extends Line {
  text: string;
}

/** Ring buffer of recently shown line ids, shared by every context. */
export class RecentLines {
  private ids: string[] = [];
  has(id: string): boolean {
    return this.ids.includes(id);
  }
  /** The candidate shown longest ago (candidates not in the buffer count as oldest). */
  oldest<T extends { id: string }>(items: T[]): T | undefined {
    return [...items].sort((a, b) => this.ids.indexOf(a.id) - this.ids.indexOf(b.id))[0];
  }
  add(id: string): void {
    this.ids = this.ids.filter((x) => x !== id);
    this.ids.push(id);
    if (this.ids.length > RECENT_SIZE) this.ids.shift();
  }
}

const recentDefault = new RecentLines();

/** Fills `{name}` and `{buddy}`. */
export const fillVars = (text: string, v: LineVars): string => text.replaceAll("{name}", v.name).replaceAll("{buddy}", v.buddy);

/**
 * A line for `ctx`, avoiding the last 20 shown; when the pool is exhausted the least recently shown one repeats. Lines with `{name}` are
 * skipped when no name is set. Null when the context has no usable lines.
 */
export function pickLine(ctx: LineCtx, vars: LineVars, rng: () => number = Math.random, recent: RecentLines = recentDefault, bank: Line[] = LINES): PickedLine | null {
  const all = bank.filter((l) => l.ctx === ctx && (vars.name || !l.text.includes("{name}")));
  if (!all.length) return null;
  const fresh = all.filter((l) => !recent.has(l.id));
  let r = rng() * fresh.reduce((s, l) => s + (l.weight ?? 1), 0);
  const line = fresh.find((l) => (r -= l.weight ?? 1) <= 0) ?? fresh[0] ?? recent.oldest(all) ?? all[0];
  recent.add(line.id);
  return { ...line, text: fillVars(line.text, vars) };
}

/** Just the text of `pickLine`, with a fallback when the context is empty. */
export const lineText = (ctx: LineCtx, vars: LineVars, fallback = ""): string => pickLine(ctx, vars)?.text ?? fallback;
