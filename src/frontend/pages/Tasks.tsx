import { useMemo, useState } from "react";
import { actions, mutate, useData } from "../services/api";
import { ActionForm } from "../components/actions/ActionForm";
import { ActionList } from "../components/actions/ActionList";
import { EmptyState, I, Icon, Input, Page, PageHead, Segmented, Tooltip } from "../components/ui";
import { ImportExport } from "../components/settings/ImportExport";

type Filter = "open" | "done";

export function Tasks() {
  const [filter, setFilter] = useState<Filter>("open");
  const [search, setSearch] = useState("");
  const [all] = useData(() => actions.listActions({ status: "all", limit: 2000 }), []);

  const { counts, items } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const found = (all ?? []).filter((v) => !q || v.title.toLowerCase().includes(q) || v.notes.toLowerCase().includes(q) || v.tags.toLowerCase().includes(q));
    const done = found.filter((v) => v.status === "done");
    const open = found.filter((v) => v.status !== "done");
    return { counts: { open: open.length, done: done.length }, items: filter === "done" ? done : open };
  }, [all, filter, search]);

  const empty = search.trim() ? (
    <EmptyState anim="hang_curious" title="No matches">
      Nothing matches “{search}”. Try another word, or clear the search.
    </EmptyState>
  ) : filter === "done" ? (
    <EmptyState anim="hang_think" title="Nothing finished yet">
      Tick a task off and it lands here.
    </EmptyState>
  ) : (
    <EmptyState anim="hang_happy" title="A clear web!">
      Add a task, reminder or alarm above — or tap a Quick start.
    </EmptyState>
  );

  return (
    <Page>
      <PageHead title="Tasks & Reminders">
        <Tooltip text="Searches titles, notes and tags">
          <span className="relative inline-flex">
            <Icon as={I.search} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted" />
            <Input className="w-[220px] pl-8" type="search" aria-label="Search" placeholder="Search…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </span>
        </Tooltip>
      </PageHead>
      <ActionForm onSave={(input) => mutate(() => actions.createAction(input))} />
      <Segmented
        label="Show"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "open", label: "To do", hint: "Everything not finished, grouped by when it's due", count: counts.open },
          { value: "done", label: "Done", hint: "Finished — untick a task to bring it back", count: counts.done },
        ]}
      />
      <ActionList items={items} grouped={filter === "open" && !search.trim()} empty={empty} />
      <ImportExport what="tasks" />
    </Page>
  );
}
