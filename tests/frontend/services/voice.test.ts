import { describe, expect, it } from "vitest";
import { cleanForSpeech, voiceErrorText } from "@frontend/services/voice";

describe("what the buddy reads aloud", () => {
  it("drops markdown, emoji and bullets but keeps the words", () => {
    expect(cleanForSpeech("Got it! I'll remind you to **call mom** today at 6:00 PM ⏰")).toBe("Got it! I'll remind you to call mom today at 6:00 PM");
    expect(cleanForSpeech("You've got 2 tasks:\n- Buy milk (today at 9:00 AM)\n- Stretch")).toBe("You've got 2 tasks:. Buy milk (today at 9:00 AM). Stretch");
    expect(cleanForSpeech("Added “Buy milk” to your list ✅")).toBe("Added “Buy milk” to your list");
    expect(cleanForSpeech("see [the docs](http://x) and `code`")).toBe("see the docs and code");
  });
  it("says nothing for emoji-only text", () => {
    expect(cleanForSpeech("🎉 ✅")).toBe("");
  });
});

describe("microphone errors", () => {
  it("points denied permissions at the right Privacy pane", () => {
    expect(voiceErrorText("mic_denied").settings).toBe("microphone");
    expect(voiceErrorText("speech_denied").settings).toBe("speech");
    expect(voiceErrorText("no_speech").settings).toBeUndefined();
    expect(voiceErrorText("recognition_failed", "boom").text).toContain("boom");
  });
});
