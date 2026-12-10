// The draft card's buttons and the chips under the buddy's questions: both answer the open draft directly
// (no chat turn), and the card and the conversation follow what the backend says happened.
import type { Dispatch, SetStateAction } from "react";
import type { Choice } from "@lib/ai/intent/types";
import { chatDrafts, memories, type DialogReply } from "../../services/api";
import type { UiMessage } from "./ChatHistory";

interface Options {
  messages: UiMessage[];
  setMessages: Dispatch<SetStateAction<UiMessage[]>>;
  /** Says a reply out loud when voice replies are on. */
  voice: (text: string) => void;
  onReply: (happy: boolean) => void;
  /** No draft behind the chip (an old message): it's sent as a chat message instead. */
  send: (text: string) => void;
}

export interface ChatDrafts {
  /** A card button finished: update that card and show the buddy's answer. */
  onDraftReply: (messageId: UiMessage["id"], r: DialogReply) => void;
  /** A chip was clicked under message `messageId`. */
  onChoose: (messageId: UiMessage["id"], c: Choice) => void;
}

export function useChatDrafts({ messages, setMessages, voice, onReply, send }: Options): ChatDrafts {
  /** `logged`: the backend already put the answer in the chat history (chips do, card buttons don't). */
  function apply(id: UiMessage["id"], r: DialogReply, logged: boolean): void {
    setMessages((ms) => {
      const next = ms.map((m) => (m.id === id ? { ...m, draft: r.view, choices: r.choices } : m));
      return r.text ? [...next, { id: `d${Date.now()}`, role: "assistant", content: r.text }] : next;
    });
    if (r.text) {
      if (!logged) void memories.addAssistantMessage(r.text);
      voice(r.text);
    }
    if (r.view.status === "approved") onReply(true);
  }

  function onChoose(id: UiMessage["id"], c: Choice): void {
    const draft = messages.find((m) => m.id === id)?.draft;
    if (!draft) {
      send(c.label);
      return;
    }
    setMessages((ms) => [...ms.map((m) => (m.id === id ? { ...m, choices: [] } : m)), { id: `u${Date.now()}`, role: "user", content: c.label }]);
    chatDrafts.choose(draft.id, c).then(
      (r) => apply(id, r, true),
      (e: unknown) => setMessages((ms) => [...ms, { id: `e${Date.now()}`, role: "assistant", content: `Hmm, that didn't work: ${String(e)}`, error: true }]),
    );
  }

  return { onDraftReply: (id, r) => apply(id, r, false), onChoose };
}
