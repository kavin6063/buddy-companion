// Chat drafts: what the buddy has understood so far from "remind me…" / "set an alarm…" requests.
// Distinct from actions/draft.ts (the dashboard form); validate.ts turns a finished one into an action.

export type DraftKind = "task" | "reminder" | "alarm" | "interval" | "water";

/** A quick reply under the buddy's question: what the chip says, and the value a click applies to the draft. */
export interface Choice {
  label: string;
  value: string;
}

/** Something the buddy still has to ask about. */
export type Slot = "title" | "title_ref" | "when" | "meridiem" | "day" | "interval";

export interface ChatDraft {
  kind: DraftKind;
  title: string | null;
  /** Fully resolved due/ring time (ISO). */
  due: string | null;
  /** A date without a time yet ("on friday"), local "YYYY-MM-DD"; combined with the next time answer. */
  day: string | null;
  /** Remind at the due time (tasks may be plain to-dos). */
  remind: boolean;
  rrule: string | null;
  intervalMin: number | null;
  /** "Remind me at 4 to finish this task" → put a reminder on an existing task instead of creating one. */
  attachTaskId: number | null;
  /** The user referred to an existing task ("this task", "it") that still has to be picked. */
  titleRef: boolean;
  /** Ambiguous clock time ("at 5"): the AM/PM candidates (ISO), soonest first. */
  meridiemOptions: string[] | null;
  /** Ambiguous day ("tomorrow" said at 1 AM): candidates (ISO). */
  dayOptions: string[] | null;
  /** The time the user gave is already over. */
  past: boolean;
  /** A task the user said has no time: the buddy doesn't ask again. */
  noTime?: boolean;
  /** The current question and its quick-reply chips (label → value). */
  asking: Slot | null;
  choices: Choice[];
  asked: number;
  misses: number;
  /** An open task that looks like the same request. */
  duplicate: { id: number; title: string } | null;
  /** What the user originally said. */
  source: string;
  /** What the buddy holds when it reminds (emoji or "obj:bottle"); null = guess from the title / avatar default. */
  emoji?: string | null;
  /** Action reminder: the buddy swings in with `emoji` instead of a plain bubble. Missing on older drafts → kind default. */
  action?: boolean;
}

/** Water reminders and alarms come as a buddy scene unless the user turns it off. */
export const defaultAction = (kind: DraftKind) => kind === "water" || kind === "alarm";

export interface DeletePayload {
  taskId: number;
  title: string;
}

/** What the chat UI renders for a draft (create preview / created / delete confirmation). */
export interface DraftView {
  id: number;
  type: "create" | "delete";
  status: "asking" | "preview" | "approved" | "cancelled" | "undone" | "expired";
  draft: ChatDraft | null;
  del: DeletePayload | null;
  taskId: number | null;
}

export interface DialogReply {
  text: string;
  view: DraftView;
  /** Quick-reply chips for the current question. */
  choices: Choice[];
  /** A task was created, changed or deleted. */
  changed: boolean;
}

export function emptyDraft(kind: DraftKind, source: string): ChatDraft {
  return {
    kind,
    title: null,
    due: null,
    day: null,
    remind: kind !== "task",
    rrule: null,
    intervalMin: null,
    attachTaskId: null,
    titleRef: false,
    meridiemOptions: null,
    dayOptions: null,
    past: false,
    asking: null,
    choices: [],
    asked: 0,
    misses: 0,
    duplicate: null,
    source,
    emoji: null,
    action: defaultAction(kind),
  };
}

/** What the draft card's form (or a chip) changes; the backend applies it (`POST /chat/drafts/{id}/edit`). */
export type DraftPatch = Partial<Pick<ChatDraft, "title" | "due" | "rrule" | "intervalMin" | "remind" | "emoji" | "action">>;
