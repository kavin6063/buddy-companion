// The sounds played for alarms (looped until stopped), water reminders and git pushes (once); chosen in Settings → Sounds.
import spiderMan from "@assets/audio/spider-man.mp3";
import spiderMan2099 from "@assets/audio/spider-man-2099.mp3";
import spiderNotification from "@assets/audio/spider-notification.mp3";
import heyBoyy from "@assets/audio/hey-boyy.mp3";

export const SOUNDS = [
  { id: "spider-man", label: "Spider-Man", seconds: 14, url: spiderMan },
  { id: "spider-man-2099", label: "Spider-Man 2099", seconds: 16, url: spiderMan2099 },
  { id: "spider-notification", label: "Spider Notification", seconds: 2, url: spiderNotification },
  { id: "hey-boyy", label: "Hey Boyy", seconds: 5, url: heyBoyy },
] as const;
export type SoundId = (typeof SOUNDS)[number]["id"];

/** The chosen sound, or the first one for an unknown / empty setting. */
export const soundFor = (id: string | undefined) => SOUNDS.find((s) => s.id === id) ?? SOUNDS[0];

let current: { audio: HTMLAudioElement; timer: ReturnType<typeof setTimeout>; onEnd?: () => void } | null = null;

function stopCurrent() {
  if (!current) return;
  const { audio, timer, onEnd } = current;
  current = null;
  clearTimeout(timer);
  audio.pause();
  audio.currentTime = 0;
  onEnd?.();
}

/** Plays a sound (only one at a time); returns a function that stops it. Never throws: no sound beats a broken reminder. */
function playClip(id: string | undefined, { loop, maxMs, onEnd }: { loop: boolean; maxMs: number; onEnd?: () => void }): () => void {
  stopCurrent();
  let audio: HTMLAudioElement;
  try {
    audio = new Audio(soundFor(id).url);
  } catch {
    onEnd?.();
    return () => {};
  }
  audio.loop = loop;
  const mine = { audio, onEnd, timer: setTimeout(() => current === mine && stopCurrent(), maxMs) };
  current = mine;
  audio.onended = () => current === mine && stopCurrent();
  void audio.play().catch(() => current === mine && stopCurrent());
  return () => {
    if (current === mine) stopCurrent();
  };
}

/** Alarm: the sound on repeat until stopped, for at most `maxMs`. */
export const playAlarm = (id: string | undefined, maxMs = 60_000) => playClip(id, { loop: true, maxMs });

/** Action reminder: the sound once (it ends by itself, or when the scene is answered). */
export const playChime = (id: string | undefined) => playClip(id, { loop: false, maxMs: 20_000 });

/** Settings preview: plays once; `onEnd` fires when it finishes, is stopped, or another sound starts. */
export const previewSound = (id: SoundId, onEnd: () => void) => playClip(id, { loop: false, maxMs: 20_000, onEnd });
