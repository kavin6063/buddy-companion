import { useState } from "react";
import type { HabitStats } from "@shared/types/habit";
import { habits as model, mutate } from "../../services/api";
import { HabitForm } from "./HabitForm";
import { HabitStreakView } from "./HabitStreakView";
import { Button, cn, ConfirmButton, EmptyState, grow, I, Icon, IconButton, IconLabel, ItemMeta, ItemTitle, List, ListItem, Muted, RowActions, Tooltip } from "../ui";

export function HabitList({ items }: { items: HabitStats[] }) {
  const [editing, setEditing] = useState<number | null>(null);
  if (!items.length)
    return (
      <EmptyState anim="hang_curious" title={<IconLabel icon={I.habit}>Plant your first habit</IconLabel>}>
        Add one above, or just tell your buddy “I want to read every day”.
      </EmptyState>
    );
  return (
    <List>
      {items.map((s) => {
        const h = s.habit;
        const done = s.doneThisPeriod >= h.target;
        const period = h.frequency === "weekly" ? "this week" : "today";
        if (editing === h.id)
          return (
            <li key={h.id}>
              <HabitForm initial={h} onCancel={() => setEditing(null)} onSave={(p) => mutate(() => model.updateHabit(h.id, p)).then(() => setEditing(null))} />
            </li>
          );
        return (
          <ListItem key={h.id}>
            <Tooltip text={done ? `Done ${period}! Tap to log an extra one` : `Log one · ${s.doneThisPeriod}/${h.target} ${period}`}>
              <Button className={cn("size-10 rounded-full border-[3px] p-0 text-lg font-extrabold", done && "bg-brand text-white")} aria-label={`Log ${h.name}`} onClick={() => void mutate(() => model.logHabit(h.id))}>
                <Icon as={done ? I.check : I.plus} />
              </Button>
            </Tooltip>
            <div className={grow}>
              <ItemTitle>{h.name}</ItemTitle>
              <ItemMeta>
                <span className="relative h-2 w-[70px] overflow-hidden rounded-full border border-line bg-panel-2" aria-label={`${s.doneThisPeriod} of ${h.target} ${period}`}>
                  <span className={cn("absolute inset-y-0 left-0 transition-[width] duration-300", done ? "bg-good" : "bg-brand")} style={{ width: `${Math.min(100, (s.doneThisPeriod / h.target) * 100)}%` }} />
                </span>
                <span>
                  {s.doneThisPeriod}/{h.target} {period}
                </span>
                {h.description && <Muted>{h.description}</Muted>}
              </ItemMeta>
            </div>
            <HabitStreakView s={s} />
            <RowActions>
              <IconButton tip="Undo the last check-in" onClick={() => void mutate(() => model.undoLastLog(h.id))}>
                <Icon as={I.undo} />
              </IconButton>
              <IconButton tip="Edit habit" onClick={() => setEditing(h.id)}>
                <Icon as={I.edit} />
              </IconButton>
              <ConfirmButton tip="Archive — hides it but keeps its history" label={<Icon as={I.archive} />} confirmLabel="Archive?" onConfirm={() => void mutate(() => model.updateHabit(h.id, { is_archived: 1 }))} />
            </RowActions>
          </ListItem>
        );
      })}
    </List>
  );
}
