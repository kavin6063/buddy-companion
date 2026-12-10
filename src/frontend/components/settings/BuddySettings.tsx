import { emit } from "@tauri-apps/api/event";
import { EVENTS } from "@shared/constants";
import type { Config } from "@shared/config";
import { SLEEP_OPTIONS_MIN } from "@lib/mood/sleep";
import { PERSONALITIES, PERSONALITY_IDS } from "../../services/api";
import { Button, Card, CardTitle, Chips, Field, FormGrid, IconLabel, Input, Row, SECTION_ICONS, Segmented, Switch, Tooltip } from "../ui";
import type { SettingsSectionProps } from "./types";

/** Speaking style of the chosen personality (unset means cheerful; an unknown id has no hint). */
function personalityHint(id: string | undefined): string | undefined {
  const wanted = id ?? "cheerful";
  const known = PERSONALITY_IDS.find((p) => p === wanted);
  return known ? PERSONALITIES[known].style : undefined;
}

/** Names, personality, proactivity, chat task approval, desktop movement and launch at login. */
export function BuddySettings({ cfg, onSet, onEdit }: SettingsSectionProps & { onEdit: (next: Config) => void }) {
  return (
    <Card webbed id="set-buddy">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-buddy"]}>Buddy</IconLabel>
      </CardTitle>
      <FormGrid>
        <Field label="Buddy's name" help="What your buddy calls itself. You can also just tell it: “your name is Spidey”.">
          <Input value={cfg.buddy_name} onChange={(e) => onEdit({ ...cfg, buddy_name: e.target.value })} onBlur={(e) => onSet("buddy_name", e.target.value || "Webby")} />
        </Field>
        <Field label="Your name" help="Used in greetings and reminders." hint={cfg.user_name ? undefined : "Buddy will ask if you leave this empty."}>
          <Input value={cfg.user_name} onChange={(e) => onEdit({ ...cfg, user_name: e.target.value })} onBlur={(e) => onSet("user_name", e.target.value)} />
        </Field>
        <Field label="Personality" help="Changes how buddy talks in chat and small talk. Reminders work the same." className="min-[820px]:col-span-2" hint={personalityHint(cfg.personality)}>
          <Chips
            label="Personality"
            value={cfg.personality}
            onChange={(v) => onSet("personality", v)}
            options={PERSONALITY_IDS.map((id) => ({ value: id, label: PERSONALITIES[id].label, hint: `“${PERSONALITIES[id].thanks("")[0]}”` }))}
          />
        </Field>
        <Field label="Proactive suggestions" help="How often buddy pops up on its own with ideas, like an overdue task or a habit at risk.">
          <Segmented
            label="Proactive suggestions"
            value={cfg.proactivity_hours}
            onChange={(v) => onSet("proactivity_hours", v)}
            options={[
              { value: "0", label: "Off" },
              { value: "1", label: "1 h" },
              { value: "2", label: "2 h" },
              { value: "4", label: "4 h" },
            ]}
          />
        </Field>
        <Field label="Sleep" help="Buddy dozes off when you haven't clicked or dragged it for this long, even while you work in other apps. Reminders and alarms still wake it.">
          <Segmented
            label="Sleep after"
            value={cfg.sleep_after_min}
            onChange={(v) => onSet("sleep_after_min", v)}
            options={SLEEP_OPTIONS_MIN.map((v) => ({ value: v, label: v === "0" ? "Never" : v === "60" ? "1 h" : `${v} min` }))}
          />
        </Field>
        <Field label="Chat task creation" help="When you ask buddy in chat for a task, reminder or alarm. Buddy always asks about missing details, and always asks before deleting.">
          <Segmented
            label="Chat task creation"
            value={cfg.task_approval}
            onChange={(v) => onSet("task_approval", v)}
            options={[
              { value: "ask", label: "Ask before creating", hint: "Shows a preview to approve, edit or cancel" },
              { value: "auto", label: "Create automatically", hint: "Creates it right away when nothing is missing, with an Undo button" },
            ]}
          />
        </Field>
        <Field
          label="On the desktop"
          help="Swinging gently is the default; Swing across the screen adds bursts of web-slinging every minute or two; Stay still freezes buddy in place (it can still doze off)."
        >
          <Row>
            <Segmented
              label="Movement"
              value={cfg.buddy_idle === "yes" ? "still" : cfg.buddy_roam === "yes" ? "roam" : "swing"}
              onChange={(v) => {
                onSet("buddy_idle", v === "still" ? "yes" : "no");
                onSet("buddy_roam", v === "roam" ? "yes" : "no");
              }}
              options={[
                { value: "swing", label: "Swing gently" },
                { value: "roam", label: "Swing across the screen" },
                { value: "still", label: "Stay still" },
              ]}
            />
            <Tooltip text="Lost your buddy off-screen? Bring it back to the top middle">
              <Button onClick={() => void emit(EVENTS.resetPosition)}>Reset position</Button>
            </Tooltip>
          </Row>
        </Field>
        <Field label="Launch at login" help="Start Buddy by itself when you log in to your Mac. Only the installed app does this, never a development build.">
          <Switch label="Launch at login" checked={cfg.launch_at_login !== "no"} onChange={(v) => onSet("launch_at_login", v ? "yes" : "no")} />
        </Field>
      </FormGrid>
    </Card>
  );
}
