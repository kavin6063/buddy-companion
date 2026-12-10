// One proactive suggestion the backend offers (`GET /proactivity/suggestions`, or inside a `say` it pushes).
export interface Suggestion {
  text: string;
  kind: "task" | "habit" | "recipe" | "info";
  /** Optional chat prompt to run if the user accepts. */
  accept?: string;
}
