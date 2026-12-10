import { useEffect, useMemo, useState } from "react";
import type { ActionInput, ActionType, ActionView } from "@shared/types/action";
import type { ActionDraft } from "@lib/actions/draft";
import { draft as D } from "../../services/api";

export interface FormError {
  field: "title" | "when";
  msg: string;
}

/** The action form's state: the draft, its validation error, a ticking clock for "in 1h" previews, and submit. */
export function useActionForm(initial: ActionView | undefined, onSave: (input: ActionInput) => unknown) {
  const [d, setD] = useState<ActionDraft>(() => (initial ? D.viewToDraft(initial) : D.emptyDraft()));
  const [error, setError] = useState<FormError | null>(null);
  const [now, setNow] = useState(() => new Date());

  // keep relative previews ("in 1h") honest while the form sits open
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const set = (patch: Partial<ActionDraft>) => {
    setD((x) => ({ ...x, ...patch }));
    if (error && ("title" in patch ? error.field === "title" : error.field === "when")) setError(null);
  };
  const setType = (type: ActionType) => (setD((x) => D.withType(x, type)), setError(null));
  const usePreset = (patch: Partial<ActionDraft>) => (setD(() => ({ ...D.emptyDraft(patch.type), ...patch })), setError(null));

  const summary = useMemo(() => D.describeDraft(d, now), [d, now]);
  const when = D.resolveWhen(d, now);

  /** Validates and saves; returns the saved title, or null when the draft isn't ready. */
  const submit = async (): Promise<string | null> => {
    const r = D.draftToInput(d, new Date());
    if (!r.ok) {
      setError({ field: r.field, msg: r.error });
      return null;
    }
    await onSave(r.input);
    // a new form keeps the type and how the buddy visits (a preference); everything else starts fresh
    if (!initial) setD((x) => ({ ...D.emptyDraft(x.type), visit: x.visit, entrance: x.entrance }));
    return r.input.title;
  };

  return { d, set, setType, usePreset, error, summary, when, now, submit };
}
