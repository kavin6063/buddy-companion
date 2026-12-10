import { logicalDayKey, startOfLogicalDay } from "@shared/time";
import { useData } from "../services/api";
import { mood, type Score } from "../services/sensingClient";
import { History } from "../components/mood/History";
import { Insights } from "../components/mood/Insights";
import { TodayCard } from "../components/mood/TodayCard";
import { Muted, Page, PageHead } from "../components/ui";

const DAYS = 30;

export function Mood() {
  // history, insights and the support hint are worked out by the backend; this page only shows and edits them
  const [data, reload] = useData(() => mood.overview(DAYS));
  const todayKey = data?.todayKey ?? logicalDayKey();
  const days = Array.from({ length: DAYS }, (_, i) => logicalDayKey(new Date(startOfLogicalDay().getTime() - (DAYS - 1 - i) * 86_400_000)));
  const run = (p: Promise<unknown>) => void p.then(reload).catch((e) => console.error("saving mood failed", e));
  return (
    <Page>
      <PageHead title="Mood">
        <Muted className="ml-auto text-xs">One tap a day. Your entries stay on this Mac.</Muted>
      </PageHead>
      <TodayCard today={data?.today ?? null} onScore={(s: Score) => run(mood.logToday(s))} onNote={(n) => run(mood.setNote(todayKey, n))} />
      {data && <Insights overview={data} />}
      <History logs={data?.logs ?? []} points={data?.points ?? []} days={days} onEdit={(d, s, n) => run(mood.saveDay(d, s, n))} onDelete={(d) => run(mood.deleteDay(d))} />
    </Page>
  );
}
