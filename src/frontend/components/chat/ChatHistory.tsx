import { useEffect, useRef } from "react";
import Markdown from "react-markdown";
import type { ToolResult } from "../../services/chatClient";
import type { Correction } from "../../services/chatClient";
import type { Choice } from "@lib/ai/intent/types";
import type { DialogReply, DraftView } from "../../services/api";
import { Button, Chip, cn } from "../ui";
import { TaskDraftCard } from "./TaskDraftCard";
import { CorrectionNote } from "./CorrectionNote";

export interface UiMessage {
  id: string | number;
  role: "user" | "assistant";
  content: string;
  tools?: { name: string; result: ToolResult }[];
  pending?: boolean;
  error?: boolean;
  /** Task draft card (preview / created / delete confirmation). */
  draft?: DraftView;
  /** Quick-reply chips for the buddy's question. */
  choices?: Choice[];
  /** Buttons under a message (e.g. "Open Settings" after a microphone error). */
  actions?: { label: string; onClick: () => void }[];
  /** Grammar mode: the reply is this correction (original shown beneath, with Copy). */
  correction?: Correction;
}

/** Cards are shown once there is something to approve or a result; questions show text + chips only. */
const showCard = (v: DraftView) => v.status !== "asking" && !(v.status === "cancelled" && v.type === "create" && v.draft?.asking);

interface Props {
  messages: UiMessage[];
  /** A chip under message `messageId` was picked. */
  onChoice: (messageId: UiMessage["id"], c: Choice) => void;
  /** A card button finished: update that card and show the buddy's reply. */
  onDraftReply: (messageId: UiMessage["id"], r: DialogReply) => void;
}

const BODY =
  "rounded-xl border-2 border-ink px-[11px] py-[7px] text-[13px] leading-[1.4] [overflow-wrap:anywhere] " +
  "[&_p]:mb-1 [&_p:last-child]:mb-0 [&_ul]:my-0.5 [&_ol]:my-0.5 [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-[18px] [&_ol]:pl-[18px]";
const USER = "rounded-br-[3px] bg-brand-2 text-white [html[data-suit=noir]_&]:bg-panel-2";
const DOT = "size-1.5 animate-blink bg-brand";

/** Scrollable conversation with markdown + tool "entity" chips. */
export function ChatHistory({ messages, onChoice, onDraftReply }: Props) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => end.current?.scrollIntoView({ block: "end" }), [messages]);
  return (
    <div className="flex flex-1 flex-col gap-2 overflow-y-auto p-2.5">
      {messages.length === 0 && <div className="mt-10 text-center text-[13px] text-muted">Say hi! Try “remind me to stretch in 30 minutes”.</div>}
      {messages.map((m) => (
        <div key={m.id} className={cn("flex max-w-[85%] flex-col gap-1", m.role === "user" ? "items-end self-end" : "self-start")}>
          {m.tools?.filter((t) => t.result.summary).map((t, i) => (
            <span key={i} className={cn("inline-block rounded-full border-2 border-ink bg-panel-2 px-2 py-0.5 text-[11px] font-bold text-good", !t.result.ok && "text-warn")} title={t.result.result}>
              {t.result.summary || t.name}
            </span>
          ))}
          {m.content ? (
            <div className={cn(BODY, m.role === "user" ? USER : "rounded-bl-[3px] border-line bg-panel-2 text-fg", m.error && "border-warn text-warn")}>
              {m.pending && m.role === "assistant" ? (
                <>
                  {m.content}
                  <span className="ml-px inline-block animate-blink text-brand">▍</span>
                </>
              ) : (
                <Markdown>{m.content}</Markdown>
              )}
            </div>
          ) : m.pending ? (
            <div className="flex gap-1 rounded-[10px] border-2 border-line bg-panel-2 p-2.5">
              <span className={DOT} />
              <span className={cn(DOT, "[animation-delay:0.2s]")} />
              <span className={cn(DOT, "[animation-delay:0.4s]")} />
            </div>
          ) : null}
          {m.correction && !m.pending && <CorrectionNote correction={m.correction} />}
          {!!m.actions?.length && (
            <div className="flex flex-wrap gap-1">
              {m.actions.map((a) => (
                <Button key={a.label} className="px-2 py-0.5 text-[12px]" onClick={a.onClick}>
                  {a.label}
                </Button>
              ))}
            </div>
          )}
          {m.draft && showCard(m.draft) && <TaskDraftCard view={m.draft} onReply={(r) => onDraftReply(m.id, r)} />}
          {!!m.choices?.length && m === messages[messages.length - 1] && !m.pending && (
            <div className="flex flex-wrap gap-1">
              {m.choices.map((c) => (
                <Chip key={c.value} className="text-[12px]" onClick={() => onChoice(m.id, c)}>
                  {c.label}
                </Chip>
              ))}
            </div>
          )}
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}
