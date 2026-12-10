// The user's settings: every key and its default come from the Python backend's one list
// (python/buddy/domain/config/defaults.json), so a setting is added in one place.
import defaults from "@appconfig/defaults.json";

export type ConfigKey = keyof typeof defaults;
export type Config = Record<ConfigKey, string>;

export const CONFIG_DEFAULTS: Config = defaults;

export const isConfigKey = (k: string): k is ConfigKey => k in CONFIG_DEFAULTS;
