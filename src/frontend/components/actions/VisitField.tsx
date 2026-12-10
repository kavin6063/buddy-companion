import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { ActionDraft, Entrance } from "@lib/actions/draft";
import { reminders } from "../../services/api";
import { cachedConfig } from "../../services/storage";
import { ALERT_ICONS, EmojiPicker, IconLabel, Muted, Row, Segmented, Stack, Switch } from "../ui";

const ENTRANCES: { value: Entrance; label: ReactNode; hint: string }[] = [
  { value: "swing", label: <IconLabel icon={ALERT_ICONS.swing}>Swing</IconLabel>, hint: "Swings down on a web from the top of the screen" },
  { value: "walk", label: <IconLabel icon={ALERT_ICONS.walk}>Walk in</IconLabel>, hint: "Walks in from the side" },
  { value: "random", label: <IconLabel icon={ALERT_ICONS.random}>Surprise</IconLabel>, hint: "Buddy picks" },
];

/** How Buddy tells you: a visit holding an object (inline, no dialog), or a plain bubble + notification. */
export function VisitField({ d, set }: { d: ActionDraft; set: (p: Partial<ActionDraft>) => void }) {
  const alarm = d.type === "alarm";
  const visit = alarm || d.visit;
  const fallback = cachedConfig().held_emoji || "🔔";
  return (
    <Stack className="gap-2 rounded-[10px] border-2 border-dashed border-line p-2.5">
      <Row className="justify-between">
        <span className="font-comic text-[16px] tracking-[1px]">Buddy visits</span>
        {alarm ? <Muted className="text-xs">Alarms always swing in and ring</Muted> : <Switch label="Buddy visits" checked={d.visit} onChange={(v) => set({ visit: v, emoji: v && !d.emoji ? reminders.guessEmoji(d.title) : d.emoji })} />}
      </Row>
      {visit ? (
        <>
          <EmojiPicker value={d.emoji} onChange={(emoji) => set({ emoji })} allowDefault defaultGlyph={reminders.displayEmoji(fallback, "🔔")} />
          {!alarm && <Segmented label="Entrance" value={d.entrance} onChange={(entrance) => set({ entrance })} options={ENTRANCES} />}
          <Muted className="text-xs">
            Size and position of the held object: <Link to="/settings" className="text-brand-2">Settings → Look</Link>
          </Muted>
        </>
      ) : (
        <Muted className="text-xs">Off: a quiet bubble and a notification.</Muted>
      )}
    </Stack>
  );
}
