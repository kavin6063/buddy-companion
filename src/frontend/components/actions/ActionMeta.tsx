import { format } from "date-fns";
import type { ActionType, ActionView } from "@shared/types/action";
import { actionInput, describe, reminders } from "../../services/api";
import { cn, I, Icon, Tag, Tooltip, type LucideIcon } from "../ui";

const TYPE_TAG: Record<ActionType, { label: string; icon: LucideIcon; className: string }> = {
  task: { label: "Task", icon: I.check, className: "border-line text-muted" },
  reminder: { label: "Reminder", icon: I.bell, className: "border-brand-2 text-brand-2 [html[data-suit=noir]_&]:text-fg" },
  alarm: { label: "Alarm", icon: I.alarm, className: "border-brand text-brand" },
};

export function TypeTag({ type }: { type: ActionType }) {
  const t = TYPE_TAG[type];
  return (
    <Tag className={cn("font-comic text-[12px] tracking-[0.5px]", t.className)}>
      <Icon as={t.icon} /> {t.label}
    </Tag>
  );
}

const fullTime = (d: Date) => format(d, "EEEE d MMM yyyy, HH:mm");

/** The meta line of a row: type, when, repeat, lead time, snooze, what Buddy holds, tags. */
export function ActionMeta({ v }: { v: ActionView }) {
  const s = v.schedule;
  const due = actionInput.dueOf(v);
  const overdue = actionInput.isOverdue(v);
  const interval = s?.kind === "interval";
  const snoozed = v.next?.state === "snoozed" && v.next.fire_at ? new Date(v.next.fire_at) : null;
  return (
    <>
      <TypeTag type={v.type} />
      {interval ? (
        <span className="font-bold text-water">
          <Icon as={v.emoji === "obj:bottle" ? I.water : I.repeat} /> {describe.scheduleLabel(s)}
          {v.status === "paused" ? " · paused" : due ? ` · next ${format(due, "HH:mm")}` : ""}
        </span>
      ) : (
        due && (
          <Tooltip text={`${overdue ? "Was due" : "Due"} ${fullTime(due)} (${describe.relativeLabel(due.toISOString())})`}>
            <span className={cn("inline-flex gap-[3px] font-bold", overdue ? "text-warn" : "text-brand-2")} tabIndex={0}>
              <Icon as={overdue ? I.warning : I.due} className="self-center" />
              {describe.whenLabel(due)}
            </span>
          </Tooltip>
        )
      )}
      {s?.kind === "repeat" && (
        <Tag>
          <Icon as={I.recurring} /> {describe.repeatLabel(s)}
        </Tag>
      )}
      {v.type === "task" && s && s.kind !== "interval" && v.status !== "done" && (
        <Tag className={s.lead_min == null ? "text-muted" : ""}>
          <Icon as={s.lead_min == null ? I.bellOff : I.bell} /> {s.lead_min == null ? "no reminder" : s.lead_min ? describe.leadLabel(s.lead_min) : "at time"}
        </Tag>
      )}
      {snoozed && (
        <Tag>
          <Icon as={I.sleep} /> until {format(snoozed, "HH:mm")}
        </Tag>
      )}
      {v.alert_style && v.alert_style !== "bubble" && v.type !== "alarm" && (
        <Tooltip text="Buddy visits holding this">
          <Tag tone="water">
            <Icon as={I.play} /> {reminders.displayEmoji(v.emoji, "🔔")}
          </Tag>
        </Tooltip>
      )}
      {v.tags
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean)
        .map((x) => (
          <Tag key={x} className="py-px text-[11px] font-normal">
            #{x}
          </Tag>
        ))}
    </>
  );
}
