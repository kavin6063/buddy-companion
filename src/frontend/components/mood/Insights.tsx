import type { MoodOverview } from "../../services/sensingClient";
import { Card, CardTitle, HelpTip, I, IconLabel, Muted, Stack } from "../ui";

/** Honest insights: a tendency only with 14+ days and a clear correlation, the weekly average, the support note.
 * The numbers come from the backend (domain/mood/stats.py); this only lays them out. */
export function Insights({ overview }: { overview: MoodOverview }) {
  const { insight: ins, week, insightText: T, supportHint } = overview;
  return (
    <Card>
      <CardTitle>
        <IconLabel icon={I.info}>Patterns</IconLabel>
        <HelpTip text="Mood (1-5) against tasks you finished that day, compared by rank. Shown only with 14+ logged days and a clear tendency. Never a cause." />
      </CardTitle>
      <Stack>
        {ins.kind === "progress" ? (
          <Muted>Log {ins.need} days to see patterns ({ins.have}/{ins.need}).</Muted>
        ) : (
          <>
            <p className="m-0">{ins.kind === "positive" ? T.positive : ins.kind === "negative" ? T.negative : T.none}</p>
            <Muted>{T.disclaimer}</Muted>
          </>
        )}
        {week && (
          <p className="m-0">
            Last 7 days: <strong>{week.avg.toFixed(1)}</strong> on average
            {week.delta !== null && ` (${week.delta >= 0 ? "+" : ""}${week.delta.toFixed(1)} vs the week before)`}.
          </p>
        )}
        {supportHint && <p className="m-0 rounded-md border-2 border-line bg-panel-2 p-2">It's been a heavy week. If it keeps up, talking with someone you trust, or a professional, can help.</p>}
      </Stack>
    </Card>
  );
}
