// The Developer tab's data over HTTP — the Python backend turns the overlay's heartbeat into seconds of use per day.
import { z } from "zod";
import { req } from "@lib/net/sidecar";

const Day = z.object({ day: z.string(), activeS: z.number(), codingS: z.number(), firstSeenAt: z.number().nullable(), lastSeenAt: z.number().nullable() });
/** The three seconds-per-day cut points between the four heat levels (they follow the user's own days). */
const Thresholds = z.tuple([z.number(), z.number(), z.number()]);
const Overview = z.object({
  todayKey: z.string(),
  trackingSince: z.string().nullable(),
  /** Only days with time on record, oldest first. */
  days: z.array(Day),
  totals: z.object({ activeS: z.number(), codingS: z.number(), daysVisited: z.number(), codingDays: z.number() }),
  streak: z.object({ current: z.number(), longest: z.number() }),
  thresholds: z.object({ active: Thresholds, coding: Thresholds }),
});

export type ActivityDay = z.infer<typeof Day>;
export type ActivityOverview = z.infer<typeof Overview>;
export type HeatThresholds = z.infer<typeof Thresholds>;

export const activity = {
  overview: async (days = 371): Promise<ActivityOverview> => Overview.parse(await req<unknown>("GET", `/activity/overview?days=${days}`)),
};
