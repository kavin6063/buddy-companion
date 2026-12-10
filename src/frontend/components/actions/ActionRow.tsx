import type { ActionView } from "@shared/types/action";
import { actions, actionInput, mutate, reminders } from "../../services/api";
import { ActionMeta } from "./ActionMeta";
import { Button, cn, ConfirmButton, grow, I, Icon, IconButton, ItemMeta, ItemTitle, ListItem, RowActions, Select, Tooltip } from "../ui";

const SNOOZES = [
  { value: 15, label: "15 min" },
  { value: 60, label: "1 hour" },
  { value: 180, label: "3 hours" },
  { value: -1, label: "Tomorrow 9am" },
];

const snoozeUntil = (m: number): Date => {
  if (m > 0) return new Date(Date.now() + m * 60_000);
  const t = new Date();
  t.setDate(t.getDate() + 1);
  t.setHours(9, 0, 0, 0);
  return t;
};

/** A pixel-square checkbox for tasks; reminders and alarms show what Buddy brings instead. */
function Tick({ v }: { v: ActionView }) {
  const done = v.status === "done";
  if (v.type !== "task") {
    return (
      <span className="grid size-[26px] shrink-0 place-items-center rounded-[4px] border-2 border-ink bg-bg text-[15px] shadow-pop-sm" aria-hidden>
        {reminders.displayEmoji(v.emoji, v.type === "alarm" ? "⏰" : "🔔")}
      </span>
    );
  }
  const toggle = () => void mutate(() => (done ? actions.reopenAction(v.id) : actions.completeAction(v.id)));
  return (
    <Tooltip text={done ? "Mark as not done" : v.schedule?.kind === "repeat" ? "Done — the next one comes up by itself" : "Mark as done"}>
      <label className="relative size-[22px] shrink-0 cursor-pointer">
        <input type="checkbox" className="peer absolute inset-0 m-0 cursor-pointer opacity-0" checked={done} onChange={toggle} aria-label={`${done ? "Undo" : "Complete"} ${v.title}`} />
        <span
          className="absolute inset-0 grid place-items-center rounded-[4px] border-2 border-muted bg-bg text-[13px] font-black text-transparent shadow-pop-sm transition-[background-color,transform] duration-[120ms] hover:border-brand peer-checked:rotate-[-6deg] peer-checked:scale-[1.05] peer-checked:bg-good peer-checked:text-ink peer-focus-visible:outline-[3px] peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand-2"
          aria-hidden
        >
          <Icon as={I.check} />
        </span>
      </label>
    </Tooltip>
  );
}

export function ActionRow({ v, compact, onEdit }: { v: ActionView; compact: boolean; onEdit: () => void }) {
  const done = v.status === "done";
  const paused = v.status === "paused";
  const interval = actionInput.isInterval(v);
  const series = interval || v.schedule?.kind === "repeat";
  const water = v.emoji === "obj:bottle";
  return (
    <ListItem
      bar={interval ? "water" : actionInput.isOverdue(v) || v.priority === 3 || v.type === "alarm" ? "high" : v.priority === 1 ? "low" : "line"}
      className={cn("transition-[border-color,transform] duration-100 hover:translate-x-0.5", compact ? "px-2.5 py-[7px]" : "px-3 py-2.5", (done || paused) && "opacity-60")}
    >
      <Tick v={v} />
      <div className={cn(grow, "cursor-default")} onDoubleClick={onEdit}>
        <ItemTitle className={cn("text-[14.5px]", done && "text-muted line-through")}>{v.title}</ItemTitle>
        <ItemMeta>
          <ActionMeta v={v} />
        </ItemMeta>
        {v.notes && !compact && <div className="mt-[3px] max-w-[560px] truncate text-xs text-muted">{v.notes}</div>}
      </div>
      <RowActions>
        {!done && !paused && interval && v.next && (
          <Tooltip text={water ? "Log a glass and restart the clock" : "Did it: restart the clock"}>
            <Button onClick={() => void mutate(() => actions.completeAction(v.id))}>
              <Icon as={water ? I.water : I.check} className="mr-1" />
              {water ? "Drank" : "Did it"}
            </Button>
          </Tooltip>
        )}
        {!done && !paused && !interval && v.next && (
          <Tooltip text="Snooze — Buddy reminds you again later">
            <Select
              className="w-[96px] px-1 py-[3px]"
              value=""
              aria-label={`Snooze ${v.title}`}
              onChange={(e) => {
                const m = Number(e.target.value);
                if (m) void mutate(() => actions.snoozeAction(v.id, snoozeUntil(m)));
              }}
            >
              <option value="">Snooze…</option>
              {SNOOZES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Tooltip>
        )}
        {!done && series && (
          <IconButton tip={paused ? "Resume" : "Pause (keeps it, stops the alerts)"} onClick={() => void mutate(() => actions.setPaused(v.id, !paused))}>
            <Icon as={paused ? I.play : I.pause} />
          </IconButton>
        )}
        <IconButton tip="Edit (or double-click)" onClick={onEdit}>
          <Icon as={I.edit} />
        </IconButton>
        <ConfirmButton tip="Delete" onConfirm={() => void mutate(() => actions.deleteAction(v.id))} />
      </RowActions>
    </ListItem>
  );
}
