// The canned line bank (PRD §3.4): format, validation and the contexts it may use.
import { z } from "zod";

/** Contexts shown by small talk (§3.3) plus the other Tier 1 copy that shares the bank. */
export const CONTEXTS = [
  "morning", "afternoon", "evening", "late-night", "idle.return", "task.completed",
  "click", "click.double", "click.many", "monday", "friday", "dnd.sleep-poke",
  "dnd.enter", "dnd.exit", "dnd.already", "briefing.closing", "battery.plugged", "battery.charged",
  "headphones.on", "music.start", "rain", "cold", "hot", "mood.prompt", "mood.low", "mood.mid", "mood.high",
  "checkin.evening",
] as const;
export type LineCtx = (typeof CONTEXTS)[number];

export const LINE_ANIMS = ["hop", "cheer", "wave"] as const;
export type LineAnim = (typeof LINE_ANIMS)[number];

export const MAX_LINE_CHARS = 140;
export const MIN_LINES_PER_CTX = 6;

export const LineSchema = z.object({
  id: z.string().min(1),
  ctx: z.enum(CONTEXTS),
  text: z.string().min(1),
  weight: z.number().positive().optional(),
  anim: z.enum(LINE_ANIMS).optional(),
});
export type Line = z.infer<typeof LineSchema>;

/** Every problem with a line bank (the "CI step" of §3.4); empty when it is valid. */
export function validateLines(raw: unknown): string[] {
  const parsed = z.array(LineSchema).safeParse(raw);
  if (!parsed.success) return parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
  const errors: string[] = [];
  const ids = new Set<string>();
  const perCtx = new Map<LineCtx, number>();
  for (const l of parsed.data) {
    if (ids.has(l.id)) errors.push(`duplicate id ${l.id}`);
    ids.add(l.id);
    if (l.text.length > MAX_LINE_CHARS) errors.push(`${l.id} is longer than ${MAX_LINE_CHARS} characters`);
    const vars = l.text.match(/\{[^}]*\}/g) ?? [];
    for (const v of vars) if (v !== "{name}" && v !== "{buddy}") errors.push(`${l.id} uses unknown variable ${v}`);
    perCtx.set(l.ctx, (perCtx.get(l.ctx) ?? 0) + 1);
  }
  for (const c of CONTEXTS) if ((perCtx.get(c) ?? 0) < MIN_LINES_PER_CTX) errors.push(`context ${c} has fewer than ${MIN_LINES_PER_CTX} lines`);
  return errors;
}
