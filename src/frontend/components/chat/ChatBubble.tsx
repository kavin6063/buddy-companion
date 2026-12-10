import { forwardRef, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { chatDrafts, dataChanged, memories, sendMessage } from "../../services/api";
import { savePref } from "../../services/storage";
import { IS_MAC } from "../../services/platform";
import { matchesEvent, type ShortcutMap } from "@shared/shortcuts";
import { openPrivacyPane, speak, startListening, stopListening, stopSpeaking, useVoice, voiceErrorText } from "../../services/voice";
import type { UiMessage } from "./ChatHistory";
import { lazyNamed } from "../../services/lazy";
import { Bubble } from "../ui";
import { ChatComposer } from "./ChatComposer";
import { ChatHeader } from "./ChatHeader";
import { typeReply } from "./typeReply";
import { useChatDrafts } from "./useChatDrafts";
import { useDraggable } from "./useDraggable";

// react-markdown is only needed once there is a conversation to render
const ChatHistory = lazyNamed(() => import("./ChatHistory"), "ChatHistory");

/** How long a spoken message waits in the box before it's sent on its own. */
const AUTO_SEND_MS = 1500;
/** The same words heard again this soon are probably an echo or a repeat, so they're not auto-sent. */
const REPEAT_MS = 5000;

const isChatRole = (role: string): role is UiMessage["role"] => role === "user" || role === "assistant";

interface Props {
  style: React.CSSProperties;
  buddyName: string;
  /** Chat task creation mode (config task_approval): "ask" = preview first, "auto" = create right away. */
  approval: string;
  /** Read replies aloud (config voice_reply). */
  voiceOn: boolean;
  /** Grammar mode: messages come back corrected instead of answered (config chat_grammar_mode). */
  grammarOn: boolean;
  /** speechSynthesis voice name, "" = best installed. */
  voiceName: string;
  /** Send a spoken message on its own after a pause (config voice_autosend). */
  autoSend: boolean;
  /** Fall back to Apple's servers when on-device recognition isn't installed (config voice_server). */
  allowServer: boolean;
  /** Message to send immediately when opened (from command bar / suggestion). */
  initialPrompt: string | null;
  onConsumedPrompt: () => void;
  /** Resolved shortcuts (Settings → Shortcuts). */
  shortcuts: ShortcutMap;
  /** The voice hotkey was pressed: start listening, or stop and send if already listening. */
  micRequest: boolean;
  onConsumedMic: () => void;
  onBusy: (busy: boolean) => void;
  onReply: (happy: boolean) => void;
  onClose: () => void;
}

export const ChatBubble = forwardRef<HTMLDivElement, Props>(function ChatBubble(
  { style, buddyName, approval, voiceOn, grammarOn, voiceName, autoSend, allowServer, shortcuts, initialPrompt, onConsumedPrompt, micRequest, onConsumedMic, onBusy, onReply, onClose },
  ref,
) {
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  /** A spoken message waiting to be sent (cancelled by typing or "Edit"). */
  const [armed, setArmed] = useState<string | null>(null);
  const self = useRef<HTMLDivElement | null>(null);
  const setRefs = useCallback(
    (node: HTMLDivElement | null) => {
      self.current = node;
      if (typeof ref === "function") ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  const home = { x: typeof style.left === "number" ? style.left : 8, y: typeof style.top === "number" ? style.top : 8 };
  const { pos, dragProps } = useDraggable(self, home);
  const abort = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastVoice = useRef<{ text: string; at: number } | null>(null);
  const { listening, partial, level, speaking, paused } = useVoice();
  const voiceRef = useRef({ voiceOn, voiceName });
  voiceRef.current = { voiceOn, voiceName };

  useEffect(() => {
    void Promise.all([memories.recentMessages(10), chatDrafts.open().catch(() => null)]).then(([rows, open]) => {
      const ms: UiMessage[] = rows.flatMap((r) => (isChatRole(r.role) ? [{ id: r.id, role: r.role, content: r.content }] : []));
      // bring back a draft that is still waiting for an answer or approval
      if (open) {
        const last = [...ms].reverse().find((m) => m.role === "assistant");
        if (last) Object.assign(last, { draft: open.view, choices: open.choices });
        else ms.push({ id: `d${open.view.id}`, role: "assistant", content: "", draft: open.view, choices: open.choices });
      }
      setMessages(ms);
    });
    void invoke("focus_overlay");
    setTimeout(() => inputRef.current?.focus(), 50);
    // closing the bubble ends any voice activity
    return () => {
      void stopListening(true);
      stopSpeaking();
    };
  }, []);

  useEffect(() => {
    if (initialPrompt) {
      onConsumedPrompt();
      void send(initialPrompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once per new prompt; send/onConsumedPrompt change every render
  }, [initialPrompt]);

  useEffect(() => {
    if (!micRequest) return;
    onConsumedMic();
    void toggleMic();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fire once per mic request; toggleMic/onConsumedMic change every render
  }, [micRequest]);

  // the auto-send countdown
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => {
      setArmed(null);
      void send(armed);
    }, AUTO_SEND_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- restart the countdown only when a new message is armed
  }, [armed]);

  /** Says a reply out loud when voice is on. */
  const voice = (text: string) => {
    if (voiceRef.current.voiceOn && text) void speak(text, voiceRef.current.voiceName);
  };

  async function send(text: string) {
    text = text.trim();
    if (!text || busy) return;
    setInput("");
    setArmed(null);
    const pendingId = `p${Date.now()}`;
    setMessages((m) => [...m, { id: `u${Date.now()}`, role: "user", content: text }, { id: pendingId, role: "assistant", content: "", pending: true, tools: [] }]);
    const patch = (fn: (m: UiMessage) => UiMessage) => setMessages((ms) => ms.map((m) => (m.id === pendingId ? fn(m) : m)));
    setBusy(true);
    onBusy(true);
    abort.current = new AbortController();
    const started = Date.now();
    try {
      const reply = await sendMessage(
        text,
        {
          signal: abort.current.signal,
          onTool: (name, result) => patch((m) => ({ ...m, tools: [...(m.tools ?? []), { name, result }] })),
        },
        { mode: grammarOn ? "grammar" : "chat" },
      );
      // voice and the typing animation run together
      voice(reply.text);
      await typeReply(
        reply.text,
        (partial) => patch((m) => ({ ...m, content: partial })),
        abort.current.signal,
        Date.now() - started,
      );
      patch((m) => ({ ...m, content: reply.text, pending: false, draft: reply.draft, choices: reply.choices, correction: reply.correction }));
      if (reply.tools.length || reply.changed) await dataChanged();
      onReply(reply.tools.some((t) => t.result.ok) || reply.draft?.status === "approved");
    } catch (e) {
      stopSpeaking();
      const msg = String(e).includes("AbortError") ? "_(stopped)_" : `Hmm, I couldn't think: ${String(e).replace(/^Error: /, "")}`;
      patch((m) => ({ ...m, content: msg, pending: false, error: true }));
      onReply(false);
    } finally {
      setBusy(false);
      onBusy(false);
      inputRef.current?.focus();
    }
  }

  const { onDraftReply, onChoose } = useChatDrafts({ messages, setMessages, voice, onReply, send: (text) => void send(text) });

  // ---------- microphone ----------

  async function toggleMic() {
    if (listening) {
      await stopListening(false);
      return;
    }
    if (busy) return;
    setArmed(null);
    await startListening(
      {
        onFinal: (text) => {
          const clean = text.trim();
          if (!clean) return;
          setInput(clean);
          const key = clean.toLowerCase().replace(/[^a-z0-9 ]+/g, "");
          const repeat = lastVoice.current && lastVoice.current.text === key && Date.now() - lastVoice.current.at < REPEAT_MS;
          lastVoice.current = { text: key, at: Date.now() };
          if (autoSend && !repeat) setArmed(clean);
          else inputRef.current?.focus();
        },
        onError: (code, message) => {
          const { text, settings } = voiceErrorText(code, message);
          setMessages((ms) => [
            ...ms,
            { id: `v${Date.now()}`, role: "assistant", content: text, error: code !== "no_speech", actions: settings ? [{ label: "Open Settings", onClick: () => void openPrivacyPane(settings) }] : undefined },
          ]);
        },
      },
      { pauseMs: AUTO_SEND_MS, allowServer },
    );
  }

  const auto = approval === "auto";
  const shown = listening ? partial : input;

  return (
    <Bubble
      ref={setRefs}
      className="flex flex-col overflow-hidden bg-panel text-fg shadow-[4px_4px_0_var(--ink),0_10px_30px_rgba(0,0,0,0.45)]"
      style={{ ...style, left: pos.x, top: pos.y }}
      onKeyDown={(e) => {
        const hit = (id: keyof ShortcutMap) => matchesEvent(shortcuts[id], e.nativeEvent, IS_MAC);
        if (hit("chat_close")) {
          if (listening) void stopListening(true);
          else if (speaking) stopSpeaking();
          else if (armed) setArmed(null);
          else onClose();
        } else if (hit("chat_mic")) {
          e.preventDefault(); // Alt+letter would otherwise type a symbol into the box
          void toggleMic();
        } else if (hit("chat_voice_replies")) {
          e.preventDefault();
          if (voiceOn) stopSpeaking();
          void savePref("voice_reply", voiceOn ? "no" : "yes");
        }
      }}
    >
      <ChatHeader
        dragProps={dragProps}
        buddyName={buddyName}
        auto={auto}
        speaking={speaking}
        paused={paused}
        voiceOn={voiceOn}
        grammarOn={grammarOn}
        shortcuts={shortcuts}
        onClear={async () => {
          await memories.clearChat();
          setMessages([]);
        }}
        onClose={onClose}
      />
      <Suspense fallback={<div className="flex-1" />}>
        <ChatHistory messages={messages} onChoice={onChoose} onDraftReply={onDraftReply} />
      </Suspense>
      <ChatComposer
        dragProps={dragProps}
        armed={armed}
        onDisarm={() => setArmed(null)}
        input={input}
        onInput={setInput}
        shown={shown}
        inputRef={inputRef}
        busy={busy}
        listening={listening}
        level={level}
        grammarOn={grammarOn}
        shortcuts={shortcuts}
        onSend={(text) => void send(text)}
        onToggleMic={() => void toggleMic()}
        onStop={() => abort.current?.abort()}
      />
    </Bubble>
  );
});
