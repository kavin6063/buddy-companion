import { useState, type ReactNode } from "react";
import type { ActionView } from "@shared/types/action";
import { actions, groupActions, mutate } from "../../services/api";
import { ActionForm } from "./ActionForm";
import { ActionRow } from "./ActionRow";
import { CountBadge, Dialog, EmptyState, I, Icon, List, SectionTitle } from "../ui";

interface Props {
  items: ActionView[];
  /** Shown when there are no items: a string becomes the empty-state title. */
  empty?: ReactNode;
  /** Section headers (Overdue / Today / Coming up / On repeat / Someday / Paused / Done). */
  grouped?: boolean;
  compact?: boolean;
}

/** Tasks, reminders and alarms in one list; editing opens the same form in a dialog. */
export function ActionList({ items, empty = "Nothing here", grouped = false, compact = false }: Props) {
  const [editing, setEditing] = useState<ActionView | null>(null);
  if (!items.length) return typeof empty === "string" ? <EmptyState anim="hang_happy" title={empty} /> : <>{empty}</>;

  const rows = (list: ActionView[]) => (
    <List>
      {list.map((v) => (
        <ActionRow key={v.id} v={v} compact={compact} onEdit={() => setEditing(v)} />
      ))}
    </List>
  );

  return (
    <div className="flex flex-col gap-3">
      {grouped
        ? groupActions(items).map((g) => (
            <section key={g.key} className="flex flex-col gap-2">
              <SectionTitle tone={g.key === "overdue" ? "warn" : "muted"} className={g.key === "overdue" ? "animate-pop" : undefined}>
                {g.key === "overdue" && <Icon as={I.warning} className="mr-1 text-warn" />}
                {g.key === "every" && <Icon as={I.repeat} className="mr-1 text-water" />}
                {g.title} <CountBadge>{g.items.length}</CountBadge>
              </SectionTitle>
              {rows(g.items)}
            </section>
          ))
        : rows(items)}
      <Dialog open={!!editing} onClose={() => setEditing(null)} title={<><Icon as={I.edit} /> Edit</>}>
        {editing && (
          <ActionForm key={editing.id} initial={editing} onCancel={() => setEditing(null)} onSave={(input) => mutate(() => actions.updateAction(editing.id, input)).then(() => setEditing(null))} />
        )}
      </Dialog>
    </div>
  );
}
