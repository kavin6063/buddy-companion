import type { PointerEventHandler, RefObject } from "react";
import type { ShortcutMap } from "@shared/shortcuts";
import { savePref } from "../../services/storage";
import { Button, cn, controlStyles, I, Icon } from "../ui";
import { keyHint } from "./keyHint";

const SEND = "w-[38px] bg-brand p-0 font-extrabold text-white disabled:opacity-40";

interface Props {
  /** A spoken message waiting to be auto-sent. */
  armed: string | null;
  onDisarm: () => void;
  input: string;
  onInput: (text: string) => void;
  /** Text shown in the box (the live transcript while listening). */
  shown: string;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  busy: boolean;
  listening: boolean;
  /** Microphone level 0..1. */
  level: number;
  /** Grammar mode (config chat_grammar_mode): the "G" button is lit and messages come back corrected. */
  grammarOn: boolean;
  shortcuts: ShortcutMap;
  onSend: (text: string) => void;
  onToggleMic: () => void;
  onStop: () => void;
  /** Pointer handler that drags the whole chat window. */
  dragProps: { onPointerDown: PointerEventHandler };
}

/** Bottom of the chat bubble: the auto-send countdown bar, then mic button, message box and send / stop. */
export function ChatComposer({ armed, onDisarm, input, onInput, shown, inputRef, busy, listening, level, grammarOn, shortcuts, onSend, onToggleMic, onStop, dragProps }: Props) {
  return (
    <>
      {armed && (
        <div {...dragProps} className="flex cursor-grab select-none items-center gap-2 border-t-[3px] border-ink bg-panel-2 px-2.5 py-1 text-[12px] font-bold">
          <span className="flex-1 animate-pulse">Sending in a moment…</span>
          <Button className="px-2 py-0.5 text-[12px]" onClick={() => (onDisarm(), inputRef.current?.focus())}>
            Edit
          </Button>
          <Button variant="primary" className="px-2 py-0.5 text-[12px]" onClick={() => onSend(armed)}>
            Send now
          </Button>
        </div>
      )}
      <form
        className="flex gap-1.5 border-t-[3px] border-ink bg-panel p-2"
        onSubmit={(e) => {
          e.preventDefault();
          onSend(input);
        }}
      >
        <Button
          className={cn("relative w-[38px] overflow-hidden p-0", listening ? "bg-warn text-white" : "bg-panel-2 text-fg")}
          title={`${listening ? "Stop listening" : "Speak a message"}${keyHint(shortcuts.chat_mic, shortcuts.voice_input)}`}
          disabled={busy && !listening}
          onClick={onToggleMic}
        >
          {listening && <span className="absolute inset-x-0 bottom-0 bg-white/40" style={{ height: `${Math.round(level * 100)}%` }} aria-hidden />}
          <Icon as={I.mic} className={cn("relative", listening && "animate-pulse")} />
        </Button>
        <Button
          className={cn("w-[38px] p-0 font-comic text-lg", grammarOn ? "bg-brand text-white" : "bg-panel-2 text-muted hover:enabled:text-fg")}
          title={grammarOn ? "Grammar mode is on: messages come back corrected. Click to chat normally." : "Grammar mode: send a sentence, get it back corrected"}
          aria-pressed={grammarOn}
          disabled={busy}
          onClick={() => void savePref("chat_grammar_mode", grammarOn ? "no" : "yes")}
        >
          G
        </Button>
        <textarea
          ref={inputRef}
          className={cn(controlStyles(), "max-h-[90px] flex-1 resize-none border border-line bg-bg px-[9px] text-fg placeholder:text-muted focus:border-brand/60", listening && "border-warn/70")}
          rows={1}
          value={shown}
          readOnly={listening}
          placeholder={listening ? "Listening…" : busy ? "Thinking…" : grammarOn ? "Type a sentence to correct…" : "Message your buddy…"}
          onChange={(e) => {
            onDisarm();
            onInput(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onSend(input);
            }
          }}
        />
        {busy ? (
          <Button className={SEND} aria-label="Stop" title="Stop" onClick={onStop}>
            <Icon as={I.stop} />
          </Button>
        ) : (
          <Button type="submit" className={SEND} aria-label="Send" title="Send" disabled={!input.trim() || listening}>
            <Icon as={I.send} />
          </Button>
        )}
      </form>
    </>
  );
}
