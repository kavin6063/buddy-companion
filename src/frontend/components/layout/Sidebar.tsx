import { NavLink } from "react-router-dom";
import logoUrl from "@assets/icons/logo-inverted.png";
import { Button, cn, comicShadow, grow, I, Icon, NAV_ICONS, Tooltip } from "../ui";
import { useSidebarCollapsed } from "./useSidebarCollapsed";

const NAV = [
  { to: "/", icon: NAV_ICONS.home, label: "Home", hint: "Today at a glance: due tasks, focus timer, suggestions" },
  { to: "/tasks", icon: NAV_ICONS.tasks, label: "Tasks", hint: "Tasks, reminders and alarms in one list" },
  { to: "/habits", icon: NAV_ICONS.habits, label: "Habits", hint: "Build streaks with daily or weekly habits" },
  { to: "/mood", icon: NAV_ICONS.mood, label: "Mood", hint: "A one-tap daily check-in and your trend over 30 days" },
  { to: "/recipes", icon: NAV_ICONS.recipes, label: "Recipes", hint: "Automations: when something happens, buddy does something" },
  { to: "/developer", icon: NAV_ICONS.developer, label: "Developer", hint: "Your activity: time at the Mac, coding time and streaks" },
  { to: "/settings", icon: NAV_ICONS.settings, label: "Settings", hint: "Buddy's look, personality, AI models and your data" },
];

/** Text that slides shut (rather than wrapping) while the sidebar collapses. */
function Reveal({ show, className, children }: { show: boolean; className?: string; children: string }) {
  return (
    <span
      className={cn("overflow-hidden whitespace-nowrap transition-[max-width,opacity] duration-200 ease-out motion-reduce:transition-none", show ? "max-w-[140px] opacity-100" : "max-w-0 opacity-0", className)}
      aria-hidden={!show}
    >
      {children}
    </span>
  );
}

export function Sidebar() {
  const { collapsed, toggle } = useSidebarCollapsed();
  const open = !collapsed;
  const label = open ? "Collapse sidebar" : "Expand sidebar";
  return (
    <aside
      className={cn(
        "flex shrink-0 flex-col gap-1 overflow-hidden border-r-[3px] border-ink bg-panel px-3 pb-3.5 pt-[38px] shadow-[3px_0_0_var(--accent)] transition-[width] duration-200 ease-out motion-reduce:transition-none",
        open ? "w-[206px]" : "w-[68px]",
      )}
      data-tauri-drag-region
    >
      <div className={cn("flex pb-3.5", open ? "items-center gap-2 px-1" : "flex-col items-center gap-2")} data-tauri-drag-region>
        <img src={logoUrl} alt="Buddy" className="size-10 shrink-0" draggable={false} data-tauri-drag-region />
        <Reveal show={open} className={cn("font-comic text-[28px] leading-none tracking-[2px] text-white", comicShadow, !open && "hidden")}>
          Buddy
        </Reveal>
        <Button
          variant="bare"
          className={cn("grid size-7 place-items-center rounded-md text-muted hover:enabled:bg-panel-2 hover:enabled:text-fg", open && "ml-auto")}
          aria-label={label}
          aria-expanded={open}
          aria-keyshortcuts="Meta+B Control+B"
          onClick={toggle}
        >
          <Icon as={open ? I.panelClose : I.panelOpen} className="text-[1.15em]" />
        </Button>
      </div>
      <div className="flex flex-col gap-1 [&_.tip-anchor]:flex" role="navigation" aria-label="Main">
        {NAV.map((n) => (
          <Tooltip key={n.to} text={open ? n.hint : `${n.label}: ${n.hint}`} side="bottom">
            <NavLink
              to={n.to}
              end={n.to === "/"}
              aria-label={n.label}
              className={({ isActive }) =>
                cn(
                  "flex flex-1 items-center gap-2 rounded-lg border-2 px-3 py-2 font-semibold no-underline",
                  isActive ? "border-ink bg-brand text-white shadow-[3px_3px_0_var(--ink)]" : "border-transparent text-fg hover:border-line hover:bg-panel-2",
                )
              }
            >
              <Icon as={n.icon} className="text-[1.1em]" />
              <Reveal show={open}>{n.label}</Reveal>
            </NavLink>
          </Tooltip>
        ))}
      </div>
      <div className={grow} />
      <Tooltip text="Everything stays on this Mac. Chat runs on your local Ollama.">
        <small className="flex items-center gap-1 px-3.5 text-muted" tabIndex={0}>
          <Icon as={NAV_ICONS.local} />
          <Reveal show={open}>Phase 2 · local only</Reveal>
        </small>
      </Tooltip>
    </aside>
  );
}
