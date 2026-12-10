import { format } from "date-fns";
import { formatDay, formatDuration } from "@lib/developer/heatmap";
import type { ActivityDay } from "../../services/activityClient";
import { Card, CardTitle, IconLabel, Muted, NAV_ICONS, Row } from "../ui";

const TH = "sticky top-0 bg-panel py-1.5 pr-4 text-left text-[11px] font-bold uppercase tracking-[0.5px] text-muted";
const TD = "border-t border-line py-1.5 pr-4";

const clock = (ms: number | null): string => (ms === null ? "–" : format(new Date(ms), "HH:mm"));
const time = (s: number): string => (s > 0 ? formatDuration(s) : "–");

/** The same data as the grid, one row per day, newest first. */
export function ActivityTable({ days }: { days: readonly ActivityDay[] }) {
  const rows = [...days].reverse();
  return (
    <Card>
      <CardTitle>
        <IconLabel icon={NAV_ICONS.developer}>Daily log</IconLabel>
        <Row className="ml-auto">
          <Muted className="text-xs">{days.length} {days.length === 1 ? "day" : "days"} on record</Muted>
        </Row>
      </CardTitle>
      <div className="max-h-[320px] overflow-y-auto">
        <table className="w-full border-collapse text-sm tabular-nums">
          <thead>
            <tr>
              <th className={TH}>Date</th>
              <th className={TH}>Active</th>
              <th className={TH}>Coding</th>
              <th className={TH}>First seen</th>
              <th className={TH}>Last seen</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.day}>
                <td className={TD}>{formatDay(d.day)}</td>
                <td className={TD}>{time(d.activeS)}</td>
                <td className={TD}>{time(d.codingS)}</td>
                <td className={TD}>{clock(d.firstSeenAt)}</td>
                <td className={TD}>{clock(d.lastSeenAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}
