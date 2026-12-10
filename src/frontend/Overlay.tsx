import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { resolveShortcuts } from "@shared/shortcuts";
import { EVENTS } from "@shared/constants";
import { launchGreeting } from "@lib/launchGreeting";
import { MoodController, moodFor } from "@lib/mood/mood";
import { PixelBuddy, type BuddyHandle, type Rect } from "./components/character/PixelBuddy";
import { liveScale } from "./components/character/pixelScale";
import { loadOverlayOrigin } from "./components/character/screenOrigin";
import type { Held } from "./components/character/HeldProp";
import { heldLook } from "./components/character/heldObjects";
import { SpeechBubble } from "./components/chat/SpeechBubble";
import { lazyNamed } from "./services/lazy";
import { loadConfig, useSuit } from "./services/storage";
import { dnd as dndApi, ollama, openDashboard } from "./services/api";
import { briefingShownToday } from "./services/companionClient";
import type { Config } from "@shared/config";
import { CHAT_H, CHAT_W, placeNear, SPEECH_W, type SayText, type Speech, type SpeechAction } from "./overlay/speech";
import { useMoodFeed } from "./overlay/useMoodFeed";
import { useActiveApp } from "./overlay/useActiveApp";
import { useGitPush } from "./overlay/useGitPush";
import { useGlobalShortcuts } from "./overlay/useGlobalShortcuts";
import { useLaunchAtLogin } from "./overlay/useLaunchAtLogin";
import { useScene } from "./overlay/useScene";
import { useCompanion } from "./overlay/useCompanion";
import { useHitRects } from "./overlay/useHitRects";
import { useBuddyMenu } from "./overlay/useBuddyMenu";
import { useSavedSpot } from "./overlay/useSavedSpot";
import { useTraverse } from "./overlay/useTraverse";
import { useSleepMode } from "./overlay/useSleepMode";

// opened on demand, so keep them out of the overlay's first load
const ChatBubble = lazyNamed(() => import("./components/chat/ChatBubble"), "ChatBubble");
const CommandBar = lazyNamed(() => import("./components/chat/CommandBar"), "CommandBar");

export function Overlay() {
  const suit = useSuit();
  const [cfg, setCfg] = useState<Config | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [speech, setSpeech] = useState<Speech | null>(null);
  const [, setBusy] = useState(false);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  /** The voice hotkey was pressed: the chat starts (or stops) listening, then clears this. */
  const [micRequest, setMicRequest] = useState(false);
  const [anchor, setAnchor] = useState<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const charRect = useRef<Rect>({ x: 0, y: 0, w: 0, h: 0 });
  const chatEl = useRef<HTMLDivElement>(null);
  const speechEl = useRef<HTMLDivElement>(null);
  const buddy = useRef<BuddyHandle>(null);
  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;
  const speechRef = useRef(speech);
  speechRef.current = speech;
  const idle = cfg?.buddy_idle === "yes";
  const play = cfg?.play_mode === "yes";
  const roam = cfg?.buddy_roam === "yes";
  const moods = useMemo(() => new MoodController(), []);
  // speech bubbles (greeting, reminders, suggestions) are text only; voice replies are for the chat window
  const sayText: SayText = useCallback((text: string, actions?: SpeechAction[], ms = 9000) => setSpeech({ text, actions, until: Date.now() + ms }), []);

  // ---------- moods: talking, automation bus, idle/back → expressions ----------
  useMoodFeed(moods, buddy);
  // a coding app in front → typing on a laptop
  const { fullscreen, coding } = useActiveApp(moods);

  // boot
  useEffect(() => {
    document.documentElement.classList.add("overlay");
    loadConfig()
      .then(async (c) => {
        setCfg(c);
        const status = await ollama.status();
        if (!status.online) sayText("I can't reach Ollama — is it running? (brew services start ollama)", undefined, 15000);
        else if (!status.models.some((m) => m.name === c.chat_model || m.name === `${c.chat_model}:latest`))
          sayText(`I need a brain! Download “${c.chat_model}” in Settings.`, [{ label: "Open Settings", onClick: () => openDashboard("/settings") }], 20000);
        // no greeting while napping, or when the day's briefing is about to say hello instead
        else if (!(await dndApi.loadDnd()) && (c.briefing_enabled === "no" || (await briefingShownToday()))) sayText(launchGreeting(c), undefined, 7000);
      })
      .catch((e) => sayText(`Startup error: ${String(e)}`, undefined, 20000));
    const un = listen(EVENTS.configChanged, () => loadConfig().then(setCfg));
    return () => void un.then((f) => f());
  }, [sayText]);

  // the floor line (clear of an auto-hidden Dock) needs the work area's exact place on the screen
  useEffect(() => {
    void loadOverlayOrigin();
  }, []);

  // "Reset to top centre" from the dashboard
  useEffect(() => {
    const un = listen(EVENTS.resetPosition, () => buddy.current?.resetPosition());
    return () => void un.then((f) => f());
  }, []);

  // global hotkey → command bar, chat, voice
  useLaunchAtLogin(cfg);
  useGlobalShortcuts(cfg, sayText, { setCmdOpen, setChatOpen, setMicRequest, setAnchor, charRect });

  // the command bar captures the whole screen so outside clicks dismiss it
  useEffect(() => {
    void invoke("set_overlay_interactive", { interactive: cmdOpen });
  }, [cmdOpen]);

  // ---------- action-reminder scene + speech expiry ----------
  const onExpired = useRef<((id: string) => void) | null>(null);
  const { sceneHeld, sceneBusy, startScene } = useScene({ buddy, onExpired, cfgRef, moods, setSpeech, setChatOpen, setCmdOpen });

  // the buddy's own voice: every unprompted line goes through the nudge gatekeeper; Do Not Disturb
  const toggleChat = useRef(() => {});
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;
  const { dnd, onBuddyClick, look, holding, burst, gentle } = useCompanion({ moods, buddy, cfgRef, speechRef, fullscreen, coding, charRect, sceneBusy, sayText, setSpeech, setAnchor, setChatOpen, setPendingPrompt, startScene, toggleChat, chatOpen: chatOpenRef, onExpired });

  // report clickable regions to the native side
  useHitRects(charRect, chatEl, speechEl);

  // dozes off after a while without touching the buddy; reminders still wake it for their scene
  const { touch, asleep } = useSleepMode({ moods, cfg, buddy, sceneBusy });

  useEffect(() => {
    if (cmdOpen) touch();
  }, [cmdOpen, touch]);

  // successful `git push` → the "hey boyy" clip and a cheerful line (quiet only while napping)
  useGitPush(dnd.mode);

  // "Swing across the screen": bursts of web swinging whenever nothing is pinned next to the buddy
  useTraverse({ cfg, suit, buddy, sceneBusy, asleep, quiet: chatOpen || cmdOpen || speech != null || dnd.asleep, gentle });

  const held: Held = useMemo(() => ({ object: sceneHeld ?? holding, fallback: cfg?.held_emoji || "🔔", ...heldLook(cfg) }), [sceneHeld, holding, cfg]);

  const openChat = () => {
    touch();
    setAnchor({ ...charRect.current });
    setSpeech(null);
    setChatOpen((o) => !o);
  };
  toggleChat.current = openChat;
  const showMenu = useBuddyMenu({ napping: dnd.asleep, idle, play, roam, setCfg, cfgRef, buddy, openChat, sayText });
  const { saved: savedSpot, onMoved } = useSavedSpot(cfg);

  const speechPos = speech ? placeNear(charRect.current, speech.scene ? 270 : SPEECH_W, speech.scene ? 120 : 90) : null;

  return (
    <div className="pointer-events-none fixed inset-0 [&>*]:pointer-events-auto">
      <PixelBuddy
        ref={buddy}
        suit={suit}
        held={held}
        look={look}
        burstKey={burst}
        scale={liveScale(Number(cfg?.buddy_scale) || 1, dnd.asleep)}
        idle={idle}
        play={play}
        saved={savedSpot}
        onActivate={onBuddyClick} onInteract={touch}
        onContextMenu={() => void showMenu()}
        onMoved={onMoved}
        onRect={(r) => (charRect.current = r)}
      />
      {speech && speechPos && !chatOpen && (
        <SpeechBubble
          ref={speechEl}
          style={speechPos.style}
          below={speechPos.below}
          variant={speech.scene ? "scene" : undefined}
          emoji={speech.scene?.emoji}
          detail={speech.scene?.detail ?? speech.detail}
          text={speech.text}
          actions={speech.actions}
        />
      )}
      <Suspense fallback={null}>
      {chatOpen && (
        <ChatBubble
          ref={chatEl}
          style={{ ...placeNear(anchor, CHAT_W, CHAT_H).style, height: CHAT_H }}
          buddyName={cfg?.buddy_name ?? "Buddy"}
          approval={cfg?.task_approval ?? "ask"}
          voiceOn={cfg?.voice_reply === "yes"}
          grammarOn={cfg?.chat_grammar_mode === "yes"}
          voiceName={cfg?.voice_name ?? ""}
          autoSend={cfg?.voice_autosend !== "no"}
          allowServer={cfg?.voice_server === "yes"}
          initialPrompt={pendingPrompt}
          onConsumedPrompt={() => setPendingPrompt(null)}
          shortcuts={resolveShortcuts(cfg ?? {})}
          micRequest={micRequest}
          onConsumedMic={() => setMicRequest(false)}
          onBusy={(b) => (setBusy(b), b && moods.apply(moodFor("chat.thinking")))}
          onReply={(ok) => moods.apply(moodFor(ok ? "chat.success" : "chat.reply"))}
          onClose={() => setChatOpen(false)}
        />
      )}
      {cmdOpen && (
        <CommandBar
          onClose={() => setCmdOpen(false)}
          onChat={(text) => {
            setCmdOpen(false);
            setAnchor({ ...charRect.current });
            setPendingPrompt(text);
            setChatOpen(true);
          }}
          onDone={(text, ok) => {
            setCmdOpen(false);
            moods.apply(moodFor(ok ? "chat.success" : "chat.error"));
            sayText(text, undefined, 5000);
          }}
        />
      )}
      </Suspense>
    </div>
  );
}
