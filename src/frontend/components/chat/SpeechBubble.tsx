import { forwardRef } from "react";
import { Bubble, Button, cn, Icon, type LucideIcon } from "../ui";
import { MoodFace } from "../mood/MoodFace";

interface SpeechProps {
  style: React.CSSProperties;
  text: string;
  actions?: { label: string; icon?: LucideIcon; face?: number; onClick: () => void }[];
  /** Bubble sits below the buddy, so the tail points up. */
  below?: boolean;
  /** A reminder scene: wider, centred, with the held emoji in front of the title. */
  variant?: "scene";
  emoji?: string;
  /** Smaller second line (the task's notes). */
  detail?: string;
}

export const SpeechBubble = forwardRef<HTMLDivElement, SpeechProps>(function SpeechBubble({ style, text, actions, below, variant, emoji, detail }, ref) {
  const scene = variant === "scene";
  return (
    <Bubble ref={ref} tail={below ? "top" : "bottom"} className={cn("px-3.5 py-2.5 text-[13.5px] leading-[1.35] font-semibold", scene && "w-[260px] text-center")} style={style}>
      {scene ? (
        <>
          <div className="font-comic text-[17px] tracking-[0.5px]">
            {emoji && <span className="mr-1.5 align-[-2px] text-[22px]">{emoji}</span>}
            {text}
          </div>
          {detail && <div className="mt-0.5 line-clamp-2 text-[12px] font-medium text-muted">{detail}</div>}
        </>
      ) : (
        <>
          <div>{text}</div>
          {detail && <div className="mt-0.5 text-[12px] font-medium text-muted">{detail}</div>}
        </>
      )}
      {actions?.length ? (
        <div className={cn("mt-2 flex flex-wrap gap-1.5", scene && "justify-center")}>
          {actions.map((a, i) => (
            <Button
              key={a.label}
              onClick={a.onClick}
              title={a.face ? a.label : undefined}
              aria-label={a.face ? a.label : undefined}
              className={cn(
                "rounded-md bg-brand px-3 py-1 font-comic text-sm tracking-[1px] text-white",
                i > 0 && i === actions.length - 1 && "bg-white text-ink",
                a.face && "bg-panel px-1.5 py-0.5",
              )}
            >
              {a.icon && <Icon as={a.icon} className="mr-1" />}
              {a.face ? <MoodFace score={a.face} cell={2} /> : a.label}
            </Button>
          ))}
        </div>
      ) : null}
    </Bubble>
  );
});
