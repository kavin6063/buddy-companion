import { forwardRef, useEffect, useRef, useState } from "react";
import { parseWhen } from "@lib/ai/time";
import { actionInput, actions, focus, habits, mutate, openDashboard, quick } from "../../services/api";

export const COMMANDS = [
  { cmd: "/task", hint: "/task <title> [@ when]", desc: "Add a task, e.g. /task Call Sam @ tomorrow 10am" },
  { cmd: "/habit", hint: "/habit <name>", desc: "Log a habit (creates it if new)" },
  { cmd: "/focus", hint: "/focus [minutes] [label]", desc: "Start a focus session" },
  { cmd: "/stop", hint: "/stop", desc: "End the focus session" },
  { cmd: "/dash", hint: "/dash [tasks|habits|recipes|developer|settings]", desc: "Open the dashboard" },
  { cmd: "/shh", hint: "/shh [for 1 hour|until 3pm]", desc: "Do Not Disturb: the buddy naps and stays quiet", server: true },
  { cmd: "/wake", hint: "/wake", desc: "End Do Not Disturb", server: true },
  { cmd: "/briefing", hint: "/briefing", desc: "Replay today's briefing", server: true },
  { cmd: "/music", hint: "/music [on|off]", desc: "Music mode: notes and a bop while you listen", server: true },
  { cmd: "/mood", hint: "/mood [1-5]", desc: "Log how you feel today", server: true },
  { cmd: "/weather", hint: "/weather", desc: "Current conditions for your city", server: true },
];

interface Props {
  onClose: () => void;
  /** Free text goes to the chat. */
  onChat: (text: string) => void;
  /** Feedback line from the buddy. */
  onDone: (text: string, ok: boolean) => void;
}

/** Runs a slash command; returns a feedback string. Exported for testing/reuse. */
export async function runCommand(line: string): Promise<{ text: string; ok: boolean } | null> {
  const [cmd, ...rest] = line.trim().split(/\s+/);
  if (COMMANDS.some((c) => c.cmd === cmd && "server" in c)) {
    // the buddy's own commands run in the backend; an announced one is said by the buddy itself
    const r = await quick.runSlash(line);
    return r && !r.announced ? { text: r.text, ok: true } : null;
  }
  const arg = rest.join(" ");
  switch (cmd) {
    case "/task": {
      const [title, when] = arg.split(/\s+@\s+/);
      if (!title) return { text: "Usage: /task <title> [@ when]", ok: false };
      const due = parseWhen(when);
      const t = await mutate(() => actions.createAction({ type: "task", title, schedule: due ? actionInput.scheduleAt(due, null, 0) : null }));
      return { text: `Added “${t.title}”${due ? ` for ${due.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : ""}`, ok: true };
    }
    case "/habit": {
      if (!arg) return { text: "Usage: /habit <name>", ok: false };
      const h = (await habits.findHabitByName(arg)) ?? (await habits.createHabit({ name: arg }));
      const s = await mutate(() => habits.logHabit(h.id));
      return { text: `${h.name}: streak ${s?.streak ?? 1} 🔥`, ok: true };
    }
    case "/focus": {
      const m = arg.match(/^(\d+)?\s*(.*)$/);
      const mins = Number(m?.[1] ?? 25);
      await mutate(() => focus.start(mins, m?.[2] ?? ""));
      return { text: `Focus mode for ${mins} min. You got this!`, ok: true };
    }
    case "/stop": {
      const s = await mutate(() => focus.end());
      return { text: s ? "Focus session ended." : "No focus session running.", ok: !!s };
    }
    case "/dash":
      await openDashboard(arg ? `/${arg}` : undefined);
      return null;
    default:
      return { text: `Unknown command ${cmd}`, ok: false };
  }
}

export const CommandBar = forwardRef<HTMLDivElement, Props>(function CommandBar({ onClose, onChat, onDone }, ref) {
  const [value, setValue] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setTimeout(() => input.current?.focus(), 30);
  }, []);

  const matches = value.startsWith("/") ? COMMANDS.filter((c) => c.cmd.startsWith(value.split(" ")[0])) : [];

  async function submit() {
    const v = value.trim();
    if (!v) return;
    if (!v.startsWith("/")) {
      // words are the chat's to understand ("shh for an hour" included)
      onChat(v);
      return;
    }
    try {
      const r = await runCommand(v);
      if (r) onDone(r.text, r.ok);
      else onClose();
    } catch (e) {
      onDone(String(e), false);
    }
  }

  return (
    <div className="fixed inset-0 flex justify-center bg-[rgba(5,6,15,0.35)] pt-[18vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} className="h-fit w-[min(640px,90vw)] animate-[pop_0.12s_steps(3)] overflow-hidden rounded-xl border-[3px] border-ink bg-balloon text-balloon-fg shadow-[6px_6px_0_var(--color-brand),var(--shadow)]">
        <input
          ref={input}
          className="w-full border-0 bg-transparent px-[18px] py-4 text-lg text-balloon-fg outline-none"
          value={value}
          placeholder="Ask your buddy, or type / for commands"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            if (e.key === "Enter") void submit();
            if (e.key === "Tab" && matches[0]) {
              e.preventDefault();
              setValue(matches[0].cmd + " ");
            }
          }}
        />
        {matches.length > 0 && (
          <ul className="m-0 list-none border-t-[3px] border-ink p-1">
            {matches.map((c) => (
              <li key={c.cmd} className="flex cursor-pointer items-baseline gap-3 rounded-md px-3 py-2 hover:bg-[#ececf4]" onMouseDown={() => setValue(c.cmd + " ")}>
                <code className="min-w-[220px] rounded-sm bg-transparent px-[5px] py-px font-mono text-xs font-bold text-brand-deep">{c.hint}</code>
                <span className="text-xs text-balloon-muted">{c.desc}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
});
