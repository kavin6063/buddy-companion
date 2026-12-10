// Voice: replies read aloud with the system voices (speechSynthesis), and microphone input through the
// speech-helper sidecar (Apple on-device recognition), relayed by lib.rs as `buddy:voice` events.
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { create } from "zustand";
import { EVENTS } from "@shared/constants";

export interface VoiceStore {
  speaking: boolean;
  paused: boolean;
  listening: boolean;
  /** Live transcript while listening. */
  partial: string;
  /** Microphone level 0–1 while listening. */
  level: number;
}

export const useVoice = create<VoiceStore>(() => ({ speaking: false, paused: false, listening: false, partial: "", level: 0 }));
const set = useVoice.setState;

// ---------- text to speech ----------

const synth = () => (typeof speechSynthesis !== "undefined" ? speechSynthesis : null);

let voiceList: SpeechSynthesisVoice[] = [];
let voicesReady: Promise<SpeechSynthesisVoice[]> | null = null;

/** premium > enhanced > compact > remote, by Apple's voice ids. */
function quality(v: SpeechSynthesisVoice): number {
  const u = v.voiceURI.toLowerCase();
  return u.includes("premium") ? 3 : u.includes("enhanced") ? 2 : v.localService ? 1 : 0;
}

/** Installed English voices, best first. The list is empty until the webview has loaded them. */
export function englishVoices(): Promise<SpeechSynthesisVoice[]> {
  const s = synth();
  if (!s) return Promise.resolve([]);
  voicesReady ??= new Promise((resolve) => {
    const grab = () => {
      voiceList = s
        .getVoices()
        .filter((v) => v.lang.toLowerCase().startsWith("en"))
        .sort((a, b) => quality(b) - quality(a) || a.name.localeCompare(b.name));
      if (voiceList.length) resolve(voiceList);
    };
    grab();
    if (!voiceList.length) {
      s.addEventListener("voiceschanged", grab, { once: true });
      setTimeout(() => resolve(voiceList), 1500);
    }
  });
  return voicesReady;
}

export function pickVoice(name: string): SpeechSynthesisVoice | null {
  return (name && voiceList.find((v) => v.name === name)) || voiceList[0] || null;
}

/** What gets read out: markdown, emoji and list bullets are dropped; the words stay. */
export function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_~#>]+/g, " ")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\p{Extended_Pictographic}|️|[⏰✓✅💧🔁🗑⚠]/gu, " ")
    .replace(/\s*\n+\s*/g, ". ")
    .replace(/\.\s*\./g, ".")
    .replace(/\s+/g, " ")
    .trim();
}

let current: SpeechSynthesisUtterance | null = null;

/** Reads `text` aloud, replacing anything still being spoken. No-op when there's nothing to say. */
export async function speak(text: string, voiceName = "") {
  const s = synth();
  const clean = cleanForSpeech(text);
  if (!s || !clean) return;
  await englishVoices();
  stopSpeaking();
  const u = new SpeechSynthesisUtterance(clean);
  const v = pickVoice(voiceName);
  if (v) u.voice = v;
  u.rate = 1.05;
  u.pitch = 1.1;
  u.onstart = () => set({ speaking: true, paused: false });
  u.onend = u.onerror = () => {
    if (current === u) current = null;
    set({ speaking: false, paused: false });
  };
  current = u;
  s.speak(u);
}

export function stopSpeaking() {
  const s = synth();
  if (!s) return;
  current = null;
  s.cancel();
  set({ speaking: false, paused: false });
}

export function pauseSpeaking() {
  const s = synth();
  if (s?.speaking && !s.paused) {
    s.pause();
    set({ paused: true });
  }
}

export function resumeSpeaking() {
  const s = synth();
  if (s?.paused) {
    s.resume();
    set({ paused: false });
  }
}

// ---------- speech to text ----------

export type VoiceErrorCode =
  | "speech_denied"
  | "speech_pending"
  | "mic_denied"
  | "on_device_unavailable"
  | "no_speech"
  | "no_input"
  | "audio_failed"
  | "recognition_failed"
  | "unavailable"
  | "helper_missing";

interface VoiceEvent {
  type: "listening" | "partial" | "level" | "final" | "error" | "ended";
  text?: string;
  value?: number;
  code?: VoiceErrorCode;
  message?: string;
  onDevice?: boolean;
}

export interface ListenHandlers {
  onPartial?: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (code: VoiceErrorCode, message: string) => void;
}

let unlisten: UnlistenFn | null = null;
let session = 0;

/** Starts the microphone. Any speech in progress is stopped first so the mic doesn't hear the buddy. */
export async function startListening(h: ListenHandlers, opts: { pauseMs?: number; allowServer?: boolean } = {}) {
  stopSpeaking();
  const mine = ++session;
  unlisten?.();
  unlisten = null;
  set({ listening: true, partial: "", level: 0 });
  let finished = false;
  const finish = (fn: () => void) => {
    if (finished || mine !== session) return;
    finished = true;
    set({ listening: false, partial: "", level: 0 });
    fn();
  };
  unlisten = await listen<VoiceEvent>(EVENTS.voice, (e) => {
    if (mine !== session) return;
    const p = e.payload;
    switch (p.type) {
      case "partial":
        set({ partial: p.text ?? "" });
        h.onPartial?.(p.text ?? "");
        break;
      case "level":
        set({ level: p.value ?? 0 });
        break;
      case "final":
        finish(() => h.onFinal(p.text ?? ""));
        break;
      case "error":
        finish(() => h.onError(p.code ?? "unavailable", p.message ?? ""));
        break;
      case "ended":
        // the helper exited without a result (cancelled, or crashed)
        finish(() => {});
        break;
    }
  });
  try {
    await invoke("voice_start", { pauseMs: opts.pauseMs ?? 1500, allowServer: !!opts.allowServer });
  } catch (err) {
    finish(() => h.onError("helper_missing", String(err)));
  }
}

/** `cancel` drops what was heard; otherwise the final transcript still arrives. */
export async function stopListening(cancel = false) {
  if (!useVoice.getState().listening) return;
  if (cancel) set({ listening: false, partial: "", level: 0 });
  await invoke("voice_stop", { cancel }).catch(() => {});
}

/** Friendly copy for a recognition error, and which Privacy pane fixes it (if any). */
export function voiceErrorText(code: VoiceErrorCode, message = ""): { text: string; settings?: "microphone" | "speech" } {
  switch (code) {
    case "mic_denied":
      return { text: "I can't use the microphone. Allow Buddy under Privacy & Security → Microphone, then try again.", settings: "microphone" };
    case "speech_denied":
    case "speech_pending":
      return { text: "Speech recognition isn't allowed for Buddy. Switch it on under Privacy & Security → Speech Recognition.", settings: "speech" };
    case "no_speech":
      return { text: "I didn't hear anything 🤔 Try again a little closer to the mic." };
    case "no_input":
      return { text: "I can't find a microphone. Is one connected?" };
    case "on_device_unavailable":
      return { text: "On-device speech recognition isn't installed for English. Enable Dictation in System Settings → Keyboard, or allow Apple's servers in Buddy's voice settings." };
    case "helper_missing":
      return { text: "Voice input isn't available in this build (the speech helper is missing)." };
    default:
      return { text: `Speech recognition didn't work${message ? `: ${message}` : ""}. Want to try again?` };
  }
}

export const openPrivacyPane = (pane: "microphone" | "speech") => invoke("open_system_settings", { pane }).catch(() => {});
