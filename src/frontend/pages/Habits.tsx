import { habits, mutate, useData } from "../services/api";
import { HabitForm } from "../components/habits/HabitForm";
import { HabitList } from "../components/habits/HabitList";
import { ImportExport } from "./Settings";
import { I, Icon, Muted, Page, PageHead } from "../components/ui";

export function Habits() {
  const [items] = useData(() => habits.allHabitStats());
  return (
    <Page>
      <PageHead title="Habits">
        <Muted className="ml-auto text-xs">Small things, every day. Keep the <Icon as={I.streak} className="text-warn" /> alive.</Muted>
      </PageHead>
      <HabitForm onSave={(h) => mutate(() => habits.createHabit(h))} />
      <HabitList items={items ?? []} />
      <ImportExport what="habits" />
    </Page>
  );
}
