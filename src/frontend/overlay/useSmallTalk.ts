import { useCallback, useRef, type RefObject } from "react";
import type { Config } from "@shared/config";
import { clickAction, CLICKS, freshClicks, registerClick } from "@lib/lines/clicks";
import type { LineCtx } from "@lib/lines/schema";
import type { BuddyHandle } from "../components/character/PixelBuddy";
import { lines } from "../services/api";
import type { SayText, Speech } from "./speech";

interface SmallTalkDeps {
  cfgRef: RefObject<Config | null>;
  speechRef: RefObject<Speech | null>;
  buddy: RefObject<BuddyHandle | null>;
  sayText: SayText;
  /** True (and handled) when the buddy is napping: the click becomes a sleepy mumble. */
  poke: () => boolean;
  /** Opens or closes the chat (a double click opens it, a click while it's open closes it). */
  toggleChat: () => void;
  chatOpen: RefObject<boolean>;
}

export interface SmallTalk {
  /** Every click on the buddy: a single click gets a line, a double click opens the chat, rapid pokes "okay okay!". */
  onClick(): void;
}

const vars = (c: Config | null) => ({ name: c?.user_name ?? "", buddy: c?.buddy_name ?? "" });

/** Click reactions (PRD §3): instant lines when the user clicks the buddy. Ambient lines (welcome back, task cheers)
 * are chosen by the Python backend and arrive through the gatekeeper. */
export function useSmallTalk({ cfgRef, speechRef, buddy, sayText, poke, toggleChat, chatOpen }: SmallTalkDeps): SmallTalk {
  const clicks = useRef(freshClicks());
  const lastLine = useRef(0);
  const lastClick = useRef(0);

  /** A reaction the user asked for by clicking: instant (no waiting for a double click), never over a P1 bubble. */
  const react = useCallback(
    (ctx: LineCtx) => {
      const now = Date.now();
      const s = speechRef.current;
      void buddy.current?.hop();
      if (cfgRef.current?.click_reactions === "no" || now - lastLine.current < CLICKS.debounceMs) return;
      if (s && s.until > now && (s.nudge?.priority === 1 || s.scene)) return; // a tiny hop only
      const line = lines.pickLine(ctx, vars(cfgRef.current));
      if (!line) return;
      lastLine.current = now;
      sayText(line.text, undefined, Math.min(6000, Math.max(1800, 60 * line.text.length)));
    },
    [speechRef, buddy, cfgRef, sayText],
  );

  const onClick = useCallback(() => {
    if (poke()) return;
    const now = Date.now();
    const r = registerClick(clicks.current, now);
    clicks.current = r.track;
    const action = clickAction({ many: r.many, sinceLast: now - lastClick.current, chatOpen: chatOpen.current });
    // a click that opens or closes the chat doesn't start a double click
    lastClick.current = action === "line" ? now : 0;
    if (action === "many") react("click.many");
    else if (action === "line") react("click");
    else toggleChat();
  }, [poke, react, toggleChat, chatOpen]);

  return { onClick };
}
