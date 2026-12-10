import { useMemo, useState } from "react";
import { buildGrid, formatDay, formatDuration, type HeatCell, type Metric } from "@lib/developer/heatmap";
import type { ActivityOverview } from "../../services/activityClient";
import { HeatmapGrid } from "../heatmap/HeatmapGrid";
import { Card, CardTitle, IconLabel, NAV_ICONS, Row, Segmented } from "../ui";

const WEEKS = 53;

const METRICS = [
  { value: "active" as const, label: "Active", hint: "Time you were at your Mac with Buddy running" },
  { value: "coding" as const, label: "Coding", hint: "Time a coding app (VS Code, Cursor, Terminal…) was in front" },
];

function cellLabel(c: HeatCell): string {
  if (c.activeS <= 0) return `${formatDay(c.day)}: no activity recorded`;
  return `${formatDay(c.day)}: active ${formatDuration(c.activeS)}${c.codingS > 0 ? `, coding ${formatDuration(c.codingS)}` : ""}`;
}

function cellDetail(c: HeatCell) {
  if (c.activeS <= 0) return "No activity recorded";
  return (
    <>
      Active <b className="text-fg">{formatDuration(c.activeS)}</b>
      {c.codingS > 0 && (
        <>
          {" · "}Coding <b className="text-fg">{formatDuration(c.codingS)}</b>
        </>
      )}
    </>
  );
}

/** The year grid: a day is lit if Buddy saw you at your Mac, brighter the more time (hover shows how much). */
export function ActivityHeatmap({ overview }: { overview: ActivityOverview }) {
  const [metric, setMetric] = useState<Metric>("active");
  const grid = useMemo(() => buildGrid(overview.todayKey, overview.days, overview.thresholds[metric], metric, WEEKS), [overview, metric]);
  return (
    <Card>
      <CardTitle>
        <IconLabel icon={NAV_ICONS.developer}>Activity</IconLabel>
        <Row className="ml-auto">
          <Segmented label="Shade by" value={metric} onChange={setMetric} options={METRICS} />
        </Row>
      </CardTitle>
      <HeatmapGrid grid={grid} label={cellLabel} detail={cellDetail} note={overview.trackingSince ? `Tracking since ${formatDay(overview.trackingSince)}` : "Tracking starts now"} />
    </Card>
  );
}
