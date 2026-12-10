import { formatDuration } from "@lib/developer/heatmap";
import type { ActivityOverview } from "../../services/activityClient";
import { I, Icon, Stat } from "../ui";

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** The summary tiles: total time, coding time and the streaks. */
export function ActivityStats({ overview: o }: { overview: ActivityOverview }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3.5 [&_.tip-anchor]:flex">
      <Stat value={formatDuration(o.totals.activeS)} label="total time" hint="All the time you were at your Mac with Buddy running" />
      <Stat value={formatDuration(o.totals.codingS)} label="coding time" hint={`Time a coding app was in front, over ${o.totals.codingDays} ${plural(o.totals.codingDays, "day", "days")}`} />
      <Stat
        value={
          <>
            <Icon as={I.streak} className="text-warn" /> {o.streak.current}
          </>
        }
        label="day streak"
        hint="Days in a row you used Buddy at least once. It only breaks once a whole day passes without you."
      />
      <Stat value={o.streak.longest} label="longest streak" hint="Your best run of days in a row" />
      <Stat value={o.totals.daysVisited} label={plural(o.totals.daysVisited, "day visited", "days visited")} hint="Days with any time on record" />
    </div>
  );
}
