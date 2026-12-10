import type { Config, ConfigKey } from "@shared/config";

/** Props shared by the settings sections that read and write config values. */
export interface SettingsSectionProps {
  cfg: Config;
  onSet: (k: ConfigKey, v: string) => void;
}
