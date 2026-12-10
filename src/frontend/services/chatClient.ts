// Chat over HTTP: one POST to the Python backend per message (slash commands run there
// at once, everything else is one agent turn), plus the draft card's buttons and chips.
import { emit } from "@tauri-apps/api/event";
import { EVENTS } from "@shared/constants";
import type { Choice, DialogReply, DraftPatch, DraftView } from "@lib/ai/intent/types";
import { req } from "@lib/net/sidecar";

/** Grammar mode: the sentence and what it should read like. */
export interface Correction {
  original: string;
  corrected: string;
}

/** One tool call the backend ran for a chat turn, shown as a chip under the reply. */
export interface ToolResult {
  ok: boolean;
  /** Text fed back to the model. */
  result: string;
  /** Short human-readable line shown as a chip in chat. */
  summary: string;
  /** Friendly confirmation spoken by the buddy (built from real data, never by the model). */
  say?: string;
  /** Creating/deleting goes through a chat draft (questions, preview, approval) instead of writing directly. */
  draft?: DraftView;
  choices?: Choice[];
}

export interface ChatCallbacks {
  onToken?: (t: string) => void;
  onTool?: (name: string, r: ToolResult) => void;
  signal?: AbortSignal;
}

export interface ChatReply {
  text: string;
  tools: { name: string; result: ToolResult }[];
  /** A task draft to show as a card (question, preview, created, delete confirmation). */
  draft?: DraftView;
  /** Quick-reply chips for the buddy's question. */
  choices?: Choice[];
  /** Something in the DB changed (other windows should refresh). */
  changed?: boolean;
  /** Grammar mode: the sentence and its correction. */
  correction?: Correction;
}

export interface SendOptions {
  /** "grammar": correct the message instead of answering it. */
  mode?: "chat" | "grammar";
}

/** LLM turns are slow; give them room while still honouring the user's stop button. */
const CHAT_TIMEOUT_MS = 180_000;

export async function sendMessage(said: string, cb: ChatCallbacks = {}, send: SendOptions = {}): Promise<ChatReply> {
  const reply = await req<ChatReply>("POST", "/chat/send", { text: said, mode: send.mode ?? "chat" }, { signal: cb.signal, timeoutMs: CHAT_TIMEOUT_MS });
  for (const t of reply.tools) cb.onTool?.(t.name, t.result);
  cb.onToken?.(reply.text);
  return reply;
}

const refreshIf = async <T extends { changed: boolean }>(r: T): Promise<T> => {
  if (r.changed) await emit(EVENTS.dataChanged);
  return r;
};

/** Chat draft cards (preview buttons). Same surface the UI already imports. */
export const chatDrafts = {
  approve: (id: number): Promise<DialogReply> => req<DialogReply>("POST", `/chat/drafts/${id}/approve`).then(refreshIf),
  cancel: (id: number): Promise<DialogReply> => req<DialogReply>("POST", `/chat/drafts/${id}/cancel`),
  /** A chip under the draft's question: the backend applies its value and keeps the label in the chat history. */
  choose: (id: number, c: Choice): Promise<DialogReply> => req<DialogReply>("POST", `/chat/drafts/${id}/choose`, c).then(refreshIf),
  edit: (id: number, patch: DraftPatch): Promise<DialogReply> => req<DialogReply>("POST", `/chat/drafts/${id}/edit`, patch),
  undo: (id: number): Promise<DialogReply> => req<DialogReply>("POST", `/chat/drafts/${id}/undo`).then(refreshIf),
  open: (): Promise<DialogReply | null> => req<DialogReply | null>("GET", "/chat/drafts/open"),
};
