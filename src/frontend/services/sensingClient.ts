// Audio, weather, mood and the Tier-2 data controls over HTTP — the Python backend owns
// them; these are the calls Settings and the Mood page make.
import { z } from "zod";
import { req } from "@lib/net/sidecar";

export type Output = "headphones" | "speakers";
export interface AudioDevice {
  name: string;
  transport: string;
}
const AudioCurrent = z.object({
  device: z.object({ name: z.string(), transport: z.string() }).nullable(),
  kind: z.enum(["headphones", "speakers"]).optional(),
  override: z.enum(["headphones", "speakers", "auto"]).optional(),
});

export const audio = {
  /** The output right now, how it's classified, and the user's correction for it. */
  current: async () => AudioCurrent.parse(await req<unknown>("GET", "/audio/current")),
  setOverride: (deviceName: string, treatAs: Output | "auto"): Promise<void> => req("POST", "/audio/overrides", { device_name: deviceName, treat_as: treatAs }),
};

const Place = z.object({ name: z.string(), region: z.string(), country: z.string(), lat: z.number(), lon: z.number(), timezone: z.string(), label: z.string() });
export type Place = z.infer<typeof Place>;
const Location = z.object({ lat: z.number(), lon: z.number(), label: z.string(), timezone: z.string() }).nullable();
const Thresholds = z.object({ cold_c: z.number(), hot_c: z.number() });
const Scenario = z.object({ id: z.string(), label: z.string(), expect: z.string() });

export const weather = {
  location: async () => Location.parse(await req<unknown>("GET", "/weather/location")),
  search: async (q: string): Promise<Place[]> => z.array(Place).parse(await req<unknown>("GET", `/weather/search?q=${encodeURIComponent(q)}`)),
  setLocation: (p: Place): Promise<void> => req("POST", "/weather/location", p),
  forgetLocation: (): Promise<void> => req("DELETE", "/weather/location"),
  thresholds: async (climate: string, cold = "", hot = "") =>
    Thresholds.parse(await req<unknown>("GET", `/weather/thresholds?climate=${encodeURIComponent(climate)}&cold=${encodeURIComponent(cold)}&hot=${encodeURIComponent(hot)}`)),
  scenarios: async () => z.array(Scenario).parse(await req<unknown>("GET", "/weather/scenarios")),
};

const ScoreSchema = z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]);
const MoodRow = z.object({ day: z.string(), score: ScoreSchema, note: z.string().nullable(), logged_at: z.number(), source: z.string(), edited_at: z.number().nullable() });
export type MoodRow = z.infer<typeof MoodRow>;
const DayPoint = z.object({ day: z.string(), score: ScoreSchema, tasks: z.number() });
export type DayPoint = z.infer<typeof DayPoint>;
const Overview = z.object({
  today: MoodRow.nullable(),
  todayKey: z.string(),
  points: z.array(DayPoint),
  logs: z.array(MoodRow),
  insight: z.object({ kind: z.enum(["progress", "none", "positive", "negative"]), have: z.number().optional(), need: z.number().optional() }),
  insightText: z.record(z.string(), z.string()),
  week: z.object({ avg: z.number(), delta: z.number().nullable() }).nullable(),
  supportHint: z.boolean(),
});
export type MoodOverview = z.infer<typeof Overview>;
export type Score = 1 | 2 | 3 | 4 | 5;

export const mood = {
  overview: async (days: number): Promise<MoodOverview> => Overview.parse(await req<unknown>("GET", `/mood/overview?days=${days}`)),
  /** Today's score from the dashboard; the buddy replies in the overlay. */
  logToday: (score: Score): Promise<unknown> => req("POST", "/mood/answer", { score, source: "panel" }),
  saveDay: (day: string, score: Score, note?: string): Promise<void> => req("PUT", `/mood/${day}`, { score, note: note ?? null }),
  setNote: (day: string, note: string): Promise<void> => req("PUT", `/mood/${day}/note`, { note }),
  deleteDay: (day: string): Promise<void> => req("DELETE", `/mood/${day}`),
};

export const tier2 = {
  exportMood: async (kind: "csv" | "md"): Promise<string> => (await req<{ text: string }>("GET", `/tier2/export?kind=${kind}`)).text,
  wipe: (): Promise<void> => req("POST", "/tier2/wipe"),
};
