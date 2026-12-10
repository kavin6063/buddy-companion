import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { EVENTS } from "@shared/constants";
import type { Config, ConfigKey } from "@shared/config";
import { avatars, useData } from "../services/api";
import { loadConfig, savePref } from "../services/storage";
import { Page, PageHead } from "../components/ui";
import { BuddySettings } from "../components/settings/BuddySettings";
import { DataSettings } from "../components/settings/DataSettings";
import { LookSettings } from "../components/settings/LookSettings";
import { MemoryViewer } from "../components/settings/MemoryViewer";
import { ModelPicker } from "../components/settings/ModelPicker";
import { SettingsTabs } from "../components/settings/SettingsTabs";
import { ShortcutsSettings } from "../components/settings/ShortcutsSettings";
import { SoundSettings } from "../components/settings/SoundSettings";
import { VoiceSettings } from "../components/settings/VoiceSettings";
import { TalkSettings } from "../components/settings/TalkSettings";
import { DndSettings } from "../components/settings/DndSettings";
import { BriefingSettings } from "../components/settings/BriefingSettings";
import { BatterySettings } from "../components/settings/BatterySettings";
import { AudioSettings } from "../components/settings/AudioSettings";
import { WeatherSettings } from "../components/settings/WeatherSettings";
import { MoodSettings } from "../components/settings/MoodSettings";
import { initialTab, TAB_KEY, type SectionId } from "../components/settings/sections";

// Habits imports this from here.
export { ImportExport } from "../components/settings/ImportExport";

export function Settings() {
  const [tab, setTabState] = useState<SectionId>(initialTab);
  const setTab = (id: SectionId) => {
    setTabState(id);
    try {
      sessionStorage.setItem(TAB_KEY, id);
    } catch {
      /* ignore */
    }
    // a long previous tab shouldn't leave the next one scrolled halfway down
    document.getElementById("main")?.scrollTo({ top: 0 });
  };
  const [cfg, setCfg] = useState<Config | null>(null);
  const [customs] = useData(() => avatars.list());
  useEffect(() => {
    const load = () =>
      loadConfig().then(setCfg);
    load();
    // Creating an avatar switches the suit from inside AvatarStudio.
    const un = listen(EVENTS.configChanged, () => void loadConfig().then((c) => setCfg((old) => (old ? { ...old, suit: c.suit } : c))));
    return () => void un.then((f) => f());
  }, []);
  if (!cfg) return <Page>Loading…</Page>;

  const set = async (k: ConfigKey, v: string) => {
    setCfg((c) => (c ? { ...c, [k]: v } : c));
    await savePref(k, v);
  };
  const onSet = (k: ConfigKey, v: string) => void set(k, v);

  return (
    <Page>
      <PageHead title="Settings" />
      <SettingsTabs tab={tab} onSelect={setTab} />

      {/* remounted on every switch (key), which replays the fade-in */}
      <div key={tab} id="settings-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="flex animate-tab-in flex-col gap-4">
        {tab === "set-buddy" && <BuddySettings cfg={cfg} onSet={onSet} onEdit={setCfg} />}
        {tab === "set-look" && <LookSettings cfg={cfg} customs={customs} onSet={set} />}
        {tab === "set-talk" && <TalkSettings cfg={cfg} onSet={onSet} />}
        {tab === "set-dnd" && <DndSettings cfg={cfg} onSet={onSet} />}
        {tab === "set-briefing" && <BriefingSettings cfg={cfg} onSet={onSet} />}
        {tab === "set-battery" && <BatterySettings cfg={cfg} onSet={onSet} />}
        {tab === "set-audio" && <AudioSettings cfg={cfg} onSet={onSet} />}
        {tab === "set-weather" && <WeatherSettings cfg={cfg} onSet={onSet} />}
        {tab === "set-mood" && <MoodSettings cfg={cfg} onSet={onSet} />}
        {tab === "set-ai" && <ModelPicker cfg={cfg} onSet={set} />}
        {tab === "set-voice" && <VoiceSettings cfg={cfg} onSet={onSet} />}
        {tab === "set-sounds" && <SoundSettings cfg={cfg} onSet={onSet} />}
        {tab === "set-shortcuts" && <ShortcutsSettings cfg={cfg} onSet={onSet} />}
        {tab === "set-memory" && <MemoryViewer />}
        {tab === "set-data" && <DataSettings />}
      </div>
    </Page>
  );
}
