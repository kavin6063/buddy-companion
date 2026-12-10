/** Short “thinking” pause before the first character, then a little extra on punctuation. */
const THINK_MS_MIN = 800;
const THINK_MS_SPAN = 500;
const CHAR_MS = 22;
const PUNCT_MS = 90;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort);
  });
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Hold a loading beat (minus time already spent waiting for the reply), then reveal `text`
 * as if it were being typed. Instant small-talk still pauses; a slow model starts typing right away.
 */
export async function typeReply(
  text: string,
  onShown: (partial: string) => void,
  signal: AbortSignal,
  alreadyWaitedMs = 0,
): Promise<void> {
  if (!text) return;
  if (prefersReducedMotion()) {
    onShown(text);
    return;
  }
  const think = THINK_MS_MIN + Math.floor(Math.random() * THINK_MS_SPAN);
  await sleep(Math.max(0, think - alreadyWaitedMs), signal);
  let i = 0;
  while (i < text.length) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    const ch = text[i];
    const n = /[\s.,!?\n]/.test(ch) ? 1 : Math.min(2, text.length - i);
    i += n;
    onShown(text.slice(0, i));
    await sleep(/[.,!?]/.test(ch) ? PUNCT_MS : CHAR_MS, signal);
  }
}
