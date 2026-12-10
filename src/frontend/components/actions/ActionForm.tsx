import type { ReactNode } from "react";
import type { ActionInput, ActionPriority, ActionView } from "@shared/types/action";
import { actions, draft as D, useData, when as W } from "../../services/api";
import { TypePicker } from "./TypePicker";
import { WhenField } from "./WhenField";
import { RepeatField } from "./RepeatField";
import { EveryField } from "./EveryField";
import { VisitField } from "./VisitField";
import { useActionForm } from "./useActionForm";
import { Button, cardStyles, Chip, Chips, cn, controlStyles, Disclosure, Field, FieldError, Flash, FormGrid, I, Icon, IconLabel, Muted, Row, Segmented, TagInput, TitleInput, TitleRow, useFlash } from "../ui";

const PLACEHOLDER = { task: "What needs doing? e.g. Pay rent", reminder: "What should I remind you about? e.g. Call mom", alarm: "Label (optional) e.g. Wake up" } as const;

const PRIORITIES: { value: ActionPriority; label: ReactNode; hint: string }[] = [
  { value: 1, label: <IconLabel icon={I.down}>Low</IconLabel>, hint: "Nice to have" },
  { value: 2, label: <IconLabel icon={I.minus}>Normal</IconLabel>, hint: "The default" },
  { value: 3, label: <IconLabel icon={I.up}>High</IconLabel>, hint: "A red bar in the list, sorted first" },
];

const MODES = [
  { value: "at" as const, label: <IconLabel icon={I.due}>At a time</IconLabel>, hint: "Once, or repeating on a calendar" },
  { value: "every" as const, label: <IconLabel icon={I.repeat}>Every…</IconLabel>, hint: "Every N minutes, like drink water" },
];

interface Props {
  /** Editing an existing action (opened from the list). */
  initial?: ActionView;
  onSave: (input: ActionInput) => unknown;
  onCancel?: () => void;
  /** Home's quick add: type, title and when only. */
  compact?: boolean;
}

/** One form for tasks, reminders and alarms: pick the type first, and only that type's fields show. */
export function ActionForm({ initial, onSave, onCancel, compact = false }: Props) {
  const f = useActionForm(initial, onSave);
  const { d, set } = f;
  const [flash, setFlash] = useFlash(3500);
  const [tags] = useData(() => actions.allTags(), []);
  const every = D.isEvery(d);
  const hasTime = f.when instanceof Date;

  const submit = async () => {
    const title = await f.submit();
    if (title && !initial) setFlash(`Added “${title}”`);
  };

  return (
    <form
      className={cn(cardStyles({ tone: d.type === "reminder" ? "water" : "default", webbed: true }), compact ? "gap-2.5" : "gap-3.5")}
      onSubmit={(e) => (e.preventDefault(), void submit())}
      onKeyDown={(e) => e.key === "Escape" && onCancel && (e.preventDefault(), onCancel())}
    >
      <TypePicker value={d.type} onChange={f.setType} />
      {!initial && !compact && (
        <Row className="gap-1.5">
          <Muted className="text-xs font-bold">Quick start</Muted>
          {D.PRESETS.map((p) => (
            <Chip key={p.id} className="px-2.5 py-[3px] text-[12px]" onClick={() => f.usePreset(p.draft)}>
              {p.label}
            </Chip>
          ))}
        </Row>
      )}

      <TitleRow>
        <TitleInput compact={compact} autoFocus={!!initial} aria-label="Title" aria-invalid={f.error?.field === "title" || undefined} value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder={PLACEHOLDER[d.type]} />
        <Button type="submit" variant="primary" className="px-5 py-1.5 text-lg">
          {initial ? "Save" : "Add"}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </TitleRow>
      {f.error?.field === "title" && <FieldError>{f.error.msg}</FieldError>}

      {d.type === "reminder" && !compact && <Segmented label="How often" value={d.mode} onChange={(mode) => set({ mode })} options={MODES} />}
      {every ? <EveryField d={d} set={set} /> : <WhenField d={d} set={set} when={f.when} now={f.now} error={f.error?.field === "when" ? f.error.msg : null} />}

      {!compact && !every && hasTime && (
        <FormGrid>
          <RepeatField d={d} set={set} />
          {d.type === "task" && hasTime && (
            <Field label="Remind me" help="When Buddy shows up. “Overdue” still goes by the due time.">
              <Chips label="Remind me" value={d.lead} onChange={(lead) => set({ lead })} options={W.LEAD_CHOICES.map((o) => ({ value: o.value, label: o.label }))} />
            </Field>
          )}
        </FormGrid>
      )}

      {!compact && (d.type !== "task" || hasTime) && <VisitField d={d} set={set} />}

      {!compact && (
        <Disclosure summary={<><Icon as={I.options} /> Notes{d.type === "task" ? ", priority & tags" : ""}</>} defaultOpen={!!initial && (!!d.notes || !!d.tags)}>
          <FormGrid>
            {d.type === "task" && (
              <>
                <Field label="Priority">
                  <Segmented label="Priority" value={d.priority} onChange={(priority) => set({ priority })} options={PRIORITIES} />
                </Field>
                <Field label="Tags" help="Group tasks, e.g. work, home. Enter or comma adds one.">
                  <TagInput value={d.tags} onChange={(t) => set({ tags: t })} suggestions={tags ?? []} />
                </Field>
              </>
            )}
            <Field label="Notes" className="min-[820px]:col-span-2">
              <textarea className={controlStyles()} rows={2} value={d.notes} placeholder="Links, details, anything future-you needs" onChange={(e) => set({ notes: e.target.value })} />
            </Field>
          </FormGrid>
        </Disclosure>
      )}

      <div className="flex flex-wrap items-center gap-2.5 border-t-2 border-dashed border-line pt-2.5">
        <span className="min-w-[220px] flex-1 text-[13px] font-semibold text-muted" aria-live="polite">
          <Icon as={I.info} className="mr-1" />
          {f.summary}
        </span>
        <Flash msg={flash} />
      </div>
    </form>
  );
}
