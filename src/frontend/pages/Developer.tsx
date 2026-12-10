import { activity } from "../services/activityClient";
import { useData } from "../services/api";
import { ActivityHeatmap } from "../components/developer/ActivityHeatmap";
import { ActivityStats } from "../components/developer/ActivityStats";
import { ActivityTable } from "../components/developer/ActivityTable";
import { EmptyState, Muted, Page, PageHead } from "../components/ui";

const DAYS = 371; // 53 weeks

export function Developer() {
  const [data] = useData(() => activity.overview(DAYS));
  return (
    <Page>
      <PageHead title="Developer">
        <Muted className="ml-auto text-xs">Time you spend at your Mac with Buddy running. Only seconds per day are saved, never what you used.</Muted>
      </PageHead>
      {data && (
        <>
          <ActivityStats overview={data} />
          <ActivityHeatmap overview={data} />
          {data.days.length > 0 ? (
            <ActivityTable days={data.days} />
          ) : (
            <EmptyState anim="hang_think" title="Nothing tracked yet">
              Buddy starts counting while it runs and you're at your Mac. Your first day shows up here within a minute or so.
            </EmptyState>
          )}
        </>
      )}
    </Page>
  );
}
