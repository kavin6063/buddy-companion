import type { PointerEventHandler, ReactNode } from "react";
import type { ShortcutMap } from "@shared/shortcuts";
import { openDashboard } from "../../services/api";
import { savePref } from "../../services/storage";
import { pauseSpeaking, resumeSpeaking, stopSpeaking } from "../../services/voice";
import { Button, cn, I, Icon, Tooltip, type LucideIcon } from "../ui";
import { keyHint } from "./keyHint";

interface Props {
  buddyName: string;
  /** Chat tasks are created right away (config task_approval "auto"). */
  auto: boolean;
  speaking: boolean;
  paused: boolean;
  voiceOn: boolean;
  /** Grammar mode is on (config chat_grammar_mode). */
  grammarOn: boolean;
  shortcuts: ShortcutMap;
  onClear: () => Promise<void>;
  onClose: () => void;
  /** Pointer handler that drags the whole chat window. */
  dragProps: { onPointerDown: PointerEventHandler };
}

/** Two-line tooltip: what the state is (bold), then what a click does. */
function Tip({ title, body }: { title: string; body: string }) {
  return (
    <>
      <span className="block font-extrabold">{title}</span>
      <span className="block font-medium">{body}</span>
    </>
  );
}

/** A header icon button with the comic tooltip; `on` lights it in the "good" colour with a small dot. */
function HeaderIcon({ icon, tip, label, onClick, on, pressed, className }: { icon: LucideIcon; tip: ReactNode; label: string; onClick: () => void; on?: boolean; pressed?: boolean; className?: string }) {
  return (
    <Tooltip text={tip} side="bottom" delay={150}>
      <Button
        variant="icon"
        aria-label={label}
        aria-pressed={pressed}
        className={cn("relative", on ? "text-good" : "text-muted hover:enabled:text-fg", className)}
        onClick={onClick}
      >
        <Icon as={icon} />
        {on && <span aria-hidden className="absolute right-0.5 top-0.5 size-1.5 rounded-full bg-good ring-1 ring-ink" />}
      </Button>
    </Tooltip>
  );
}

/** Title bar of the chat bubble: name, mode toggles (grammar, task approval), voice controls, dashboard / clear / close. */
export function ChatHeader({ buddyName, auto, speaking, paused, voiceOn, grammarOn, shortcuts, onClear, onClose, dragProps }: Props) {
  return (
    <div {...dragProps} className="flex cursor-grab touch-none select-none items-center gap-0.5 border-b-[3px] border-ink border-b-brand bg-panel-2 bg-[image:var(--web)] bg-[length:260px] px-2.5 py-1.5 text-fg">
      <span className="min-w-0 flex-1 truncate font-comic text-xl tracking-[1.5px] text-brand [text-shadow:2px_2px_0_var(--ink)]">{buddyName}</span>

      {/* modes: what the chat does with your messages */}
      {grammarOn && (
        <HeaderIcon
          icon={I.grammar}
          on
          pressed
          label="Grammar mode on"
          tip={<Tip title="Grammar mode is on" body="Your messages come back corrected instead of answered. Click to chat normally." />}
          onClick={() => void savePref("chat_grammar_mode", "no")}
        />
      )}
      <HeaderIcon
        icon={auto ? I.auto : I.approval}
        on={auto}
        pressed={auto}
        label={auto ? "Auto-create tasks" : "Ask before creating tasks"}
        tip={
          auto ? (
            <Tip title="Auto-create tasks" body="Tasks from chat are created right away, with Undo. Click to ask first." />
          ) : (
            <Tip title="Ask before creating tasks" body="Tasks from chat wait for your OK. Click to create them right away." />
          )
        }
        onClick={() => void savePref("task_approval", auto ? "ask" : "auto")}
      />
      <span aria-hidden className="mx-1 h-5 w-px bg-line" />

      {/* voice and window actions */}
      {speaking && (
        <>
          <HeaderIcon icon={paused ? I.play : I.pause} label={paused ? "Resume" : "Pause"} tip={paused ? "Resume reading" : "Pause reading"} className="text-fg" onClick={() => (paused ? resumeSpeaking() : pauseSpeaking())} />
          <HeaderIcon icon={I.stop} label="Stop talking" tip="Stop talking" className="text-fg" onClick={() => stopSpeaking()} />
        </>
      )}
      <HeaderIcon
        icon={voiceOn ? I.volumeOn : I.volumeOff}
        label={voiceOn ? "Voice replies on" : "Voice replies off"}
        pressed={voiceOn}
        className={voiceOn ? "text-brand hover:enabled:text-brand" : undefined}
        tip={<Tip title={voiceOn ? "Voice replies are on" : "Voice replies are off"} body={`${voiceOn ? "Click for text only." : "Click to read replies aloud."}${keyHint(shortcuts.chat_voice_replies, "")}`} />}
        onClick={() => {
          if (voiceOn) stopSpeaking();
          void savePref("voice_reply", voiceOn ? "no" : "yes");
        }}
      />
      <HeaderIcon icon={I.dashboard} label="Open dashboard" tip="Open the dashboard" onClick={() => void openDashboard()} />
      <HeaderIcon icon={I.reset} label="Clear conversation" tip="Clear the conversation" className="text-white" onClick={() => void onClear()} />
      <HeaderIcon icon={I.close} label="Close" tip={`Close the chat${keyHint(shortcuts.chat_close, shortcuts.toggle_chat)}`} onClick={onClose} />
    </div>
  );
}
