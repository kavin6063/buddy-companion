import { useState } from "react";
import { format } from "date-fns";
import { actionInput, chatDrafts, defaultAction, describe, reminders, type ChatDraft, type DialogReply, type DraftView } from "../../services/api";
import { ActionToggle, Button, cn, EmojiPicker, I, Icon, Input, Select, Switch, Tag, type LucideIcon } from "../ui";

const KIND_TITLE = { task: "Create task", reminder: "Create reminder", alarm: "Set alarm", interval: "Create repeating reminder", water: "Create water reminder" } as const;
const STATUS: Partial<Record<DraftView["status"], { label: string; tone: "ok" | "bad" | "default"; icon?: LucideIcon }>> = {
  preview: { label: "Needs your OK", tone: "default" },
  approved: { label: "Created", tone: "ok", icon: I.check },
  cancelled: { label: "Cancelled", tone: "bad" },
  undone: { label: "Undone", tone: "bad" },
  expired: { label: "Expired", tone: "bad" },
};

/** Whether the buddy swings in for this draft, and what it holds (the guess the task will get on approval). */
const actionOf = (d: ChatDraft) => d.action ?? defaultAction(d.kind);
const heldOf = (d: ChatDraft) => d.emoji ?? reminders.guessEmoji(d.title ?? "") ?? (d.kind === "water" ? "obj:bottle" : null);

const every = (m: number) => (m % 60 === 0 ? (m === 60 ? "Every hour" : `Every ${m / 60} hours`) : `Every ${m} min`);
/** The chat's repeat choices, as the RRULE bodies the chat parser produces. */
const REPEAT_PRESETS: { label: string; rule: string | null }[] = [
  { label: "None", rule: null },
  { label: "Daily", rule: "FREQ=DAILY" },
  { label: "Weekdays", rule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR" },
  { label: "Weekly", rule: "FREQ=WEEKLY" },
  { label: "Monthly", rule: "FREQ=MONTHLY" },
];
function repeatLabel(rule: string | null, due: Date | null): string {
  const r = actionInput.parseRule(rule);
  if (!r) return "None";
  return REPEAT_PRESETS.find((p) => p.rule === rule)?.label ?? describe.repeatLabel(actionInput.scheduleAt(due ?? new Date(), r, 0));
}
/** ISO → value for <input type="datetime-local">. */
const toLocalInput = (iso: string | null) => (iso ? format(new Date(iso), "yyyy-MM-dd'T'HH:mm") : "");

function Rows({ rows }: { rows: [string, string][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12.5px]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="font-bold text-muted">{k}</dt>
          <dd className="m-0 [overflow-wrap:anywhere]">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Preview / confirmation card for a chat draft: Approve & Create, Edit, Cancel (and Undo after auto-create). */
export function TaskDraftCard({ view, onReply }: { view: DraftView; onReply: (r: DialogReply) => void }) {
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const run = async (fn: () => Promise<DialogReply>) => {
    if (busy) return;
    setBusy(true);
    try {
      onReply(await fn());
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };
  const status = STATUS[view.status];
  const open = view.status === "preview";

  if (view.type === "delete" && view.del) {
    return (
      <Shell title="Delete task" status={status}>
        <Rows rows={[["Task", view.del.title]]} />
        {open && (
          <div className="flex gap-1.5">
            <Button variant="danger" disabled={busy} onClick={() => run(() => chatDrafts.approve(view.id))}>
              Delete
            </Button>
            <Button disabled={busy} onClick={() => run(() => chatDrafts.cancel(view.id))}>
              Keep it
            </Button>
          </div>
        )}
      </Shell>
    );
  }

  const d = view.draft;
  if (!d) return null;
  const due = d.due ? new Date(d.due) : d.day ? new Date(`${d.day}T09:00:00`) : null;
  const interval = d.kind === "interval" || d.kind === "water";
  const rows: [string, string][] = [[d.kind === "alarm" ? "Alarm" : "Task", d.title ?? "?"]];
  if (interval) {
    rows.push(["Repeat", every(d.intervalMin ?? 0)], ["Active", "08:00–22:00"]);
  } else {
    rows.push(["Date", due ? format(due, "EEE, d MMMM yyyy") : "No date"]);
    if (due) rows.push(["Time", format(due, "h:mm a")]);
    rows.push([d.kind === "alarm" ? "Rings" : "Reminder", d.kind === "alarm" ? "Until you stop it" : d.remind && due ? "Enabled" : "Off"]);
    rows.push(["Repeat", repeatLabel(d.rrule, due)]);
  }
  if (d.kind !== "task" || d.remind) rows.push(["Buddy", actionOf(d) ? `Swings in with ${reminders.displayEmoji(heldOf(d), "🔔")}` : "Bubble + notification"]);
  if (d.attachTaskId) rows.push(["Note", "Adds the reminder to this existing task"]);

  return (
    <Shell title={KIND_TITLE[d.kind]} status={status}>
      {editing ? (
        <EditForm draft={d} busy={busy} onSave={(patch) => run(() => chatDrafts.edit(view.id, patch))} onClose={() => setEditing(false)} />
      ) : (
        <Rows rows={rows} />
      )}
      {open && d.duplicate && (
        <div className="flex items-center gap-1 text-[12px] font-bold text-warn">
          <Icon as={I.warning} /> You already have “{d.duplicate.title}” like this.
        </div>
      )}
      {open && !editing && (
        <div className="flex flex-wrap gap-1.5">
          <Button variant="primary" disabled={busy} onClick={() => run(() => chatDrafts.approve(view.id))}>
            Approve &amp; Create
          </Button>
          <Button disabled={busy} onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => run(() => chatDrafts.cancel(view.id))}>
            Cancel
          </Button>
        </div>
      )}
      {view.status === "approved" && view.taskId && !d.attachTaskId && (
        <div className="flex gap-1.5">
          <Button variant="ghost" disabled={busy} onClick={() => run(() => chatDrafts.undo(view.id))}>
            <Icon as={I.undo} /> Undo
          </Button>
        </div>
      )}
    </Shell>
  );
}

function Shell({ title, status, children }: { title: string; status?: { label: string; tone: "ok" | "bad" | "default"; icon?: LucideIcon }; children: React.ReactNode }) {
  return (
    <div className={cn("flex w-[260px] max-w-full flex-col gap-2 rounded-xl border-2 border-ink bg-panel p-2.5 text-fg shadow-[3px_3px_0_var(--ink)]")}>
      <div className="flex items-center gap-2">
        <span className="flex-1 font-comic text-[16px] tracking-[1px] text-brand">{title}</span>
        {status && (
          <Tag tone={status.tone}>
            {status.icon && <Icon as={status.icon} />}
            {status.label}
          </Tag>
        )}
      </div>
      {children}
    </div>
  );
}

function EditForm({
  draft: d,
  busy,
  onSave,
  onClose,
}: {
  draft: NonNullable<DraftView["draft"]>;
  busy: boolean;
  onSave: (p: import("../../services/api").DraftPatch) => void;
  onClose: () => void;
}) {
  const interval = d.kind === "interval" || d.kind === "water";
  const [title, setTitle] = useState(d.title ?? "");
  const [when, setWhen] = useState(toLocalInput(d.due));
  const [rrule, setRrule] = useState(d.rrule);
  const [mins, setMins] = useState(String(d.intervalMin ?? 60));
  const [remind, setRemind] = useState(d.remind);
  const [action, setAction] = useState(actionOf(d));
  const [emoji, setEmoji] = useState<string | null>(heldOf(d));
  const label = "flex flex-col gap-0.5 text-[11.5px] font-bold text-muted";
  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          title,
          action: d.kind === "alarm" ? true : action,
          emoji,
          ...(interval
            ? { intervalMin: Math.max(1, Math.min(1440, Number(mins) || 60)) }
            : { due: when ? new Date(when).toISOString() : null, rrule, remind }),
        });
      }}
    >
      <label className={label}>
        {d.kind === "alarm" ? "Label" : "Task"}
        <Input value={title} onChange={(e) => setTitle(e.target.value)} disabled={d.kind === "water"} />
      </label>
      {interval ? (
        <label className={label}>
          Every (minutes)
          <Input type="number" min={1} max={1440} value={mins} onChange={(e) => setMins(e.target.value)} />
        </label>
      ) : (
        <>
          <label className={label}>
            Date &amp; time
            <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />
          </label>
          <label className={label}>
            Repeat
            <Select value={String(rrule)} onChange={(e) => setRrule(e.target.value === "null" ? null : e.target.value)}>
              {REPEAT_PRESETS.map((p) => (
                <option key={p.label} value={String(p.rule)}>
                  {p.label}
                </option>
              ))}
              {rrule && !REPEAT_PRESETS.some((p) => p.rule === rrule) && <option value={rrule}>{repeatLabel(rrule, when ? new Date(when) : null)}</option>}
            </Select>
          </label>
          {d.kind === "task" && (
            <div className="flex items-center justify-between text-[12px] font-bold text-muted">
              Remind me at that time
              <Switch label="Remind me" checked={remind} onChange={setRemind} />
            </div>
          )}
        </>
      )}
      {d.kind !== "alarm" && <ActionToggle on={action} onChange={setAction} className="self-start" />}
      {(action || d.kind === "alarm") && <EmojiPicker value={emoji} onChange={setEmoji} />}
      <div className="flex gap-1.5">
        <Button type="submit" variant="primary" disabled={busy}>
          Save
        </Button>
        <Button variant="ghost" disabled={busy} onClick={onClose}>
          Back
        </Button>
      </div>
    </form>
  );
}
