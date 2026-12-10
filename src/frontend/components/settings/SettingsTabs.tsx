import { Chip, IconLabel, SECTION_ICONS } from "../ui";
import { SECTIONS, type SectionId } from "./sections";

/** The sticky tab strip; arrow keys, Home and End move between tabs. */
export function SettingsTabs({ tab, onSelect }: { tab: SectionId; onSelect: (id: SectionId) => void }) {
  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    const to = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? SECTIONS.length - 1 : null;
    if (to == null) return;
    e.preventDefault();
    const next = SECTIONS[(to + SECTIONS.length) % SECTIONS.length];
    onSelect(next.id);
    document.getElementById(`tab-${next.id}`)?.focus();
  };
  return (
    <nav role="tablist" className="sticky top-7 z-[4] flex flex-wrap gap-1.5 rounded-xl border-2 border-line bg-[color-mix(in_srgb,var(--bg)_88%,transparent)] px-2.5 py-2 backdrop-blur-[6px]" aria-label="Settings sections">
      {SECTIONS.map((s, i) => (
        <Chip
          key={s.id}
          id={`tab-${s.id}`}
          role="tab"
          aria-selected={tab === s.id}
          aria-controls="settings-panel"
          tabIndex={tab === s.id ? 0 : -1}
          on={tab === s.id}
          onClick={() => onSelect(s.id)}
          onKeyDown={(e) => onTabKey(e, i)}
        >
          <IconLabel icon={SECTION_ICONS[s.id]}>{s.label}</IconLabel>
        </Chip>
      ))}
    </nav>
  );
}
