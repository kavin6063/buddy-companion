import { useState } from "react";
import { emit } from "@tauri-apps/api/event";
import { EVENTS } from "@shared/constants";
import { useData } from "../../services/api";
import { weather, type Place } from "../../services/sensingClient";
import { Button, Card, CardTitle, Field, FormGrid, IconLabel, Input, Muted, Row, SECTION_ICONS, Segmented, Switch, Tooltip } from "../ui";
import type { SettingsSectionProps } from "./types";

/** Weather (opt-in): city, climate preset, units, the rain heads-up and the briefing line. */
export function WeatherSettings({ cfg, onSet }: SettingsSectionProps) {
  const on = cfg.weather_enabled === "yes";
  const [loc] = useData(() => weather.location(), [cfg.weather_location]);
  const [t] = useData(() => weather.thresholds(cfg.weather_climate, cfg.weather_cold_c, cfg.weather_hot_c), [cfg.weather_climate, cfg.weather_cold_c, cfg.weather_hot_c]);
  const [scenarios] = useData(() => weather.scenarios(), []);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[] | null>(null);
  const [error, setError] = useState("");
  const custom = cfg.weather_climate === "custom";

  const search = async () => {
    if (!query.trim()) return;
    setError("");
    try {
      setResults(await weather.search(query.trim()));
    } catch (e) {
      setError(`Search failed: ${String(e)}`);
    }
  };
  const pick = (p: Place) => {
    setResults(null);
    setQuery("");
    // the backend saves the city and refreshes; onSet re-reads config so this card shows it
    void weather.setLocation(p).then(() => onSet("weather_location", cfg.weather_location)).catch((e) => setError(`Saving failed: ${String(e)}`));
  };

  return (
    <Card id="set-weather">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-weather"]}>Weather</IconLabel>
      </CardTitle>
      <Muted>Buddy holds an umbrella in the rain, wears a scarf when it's cold and sunglasses when it's hot. Type “weather” to hear the conditions.</Muted>
      <FormGrid>
        <Field label="Weather" className="min-[820px]:col-span-2" help="Buddy will send your chosen city's approximate coordinates (about 1 km) to Open-Meteo every 20 minutes. Nothing else is sent, and nothing is sent while this is off.">
          <Switch label="Weather" checked={on} onChange={(v) => onSet("weather_enabled", v ? "yes" : "no")} />
        </Field>
        <Field label="City" className="min-[820px]:col-span-2" hint={loc ? `Using ${loc.label}` : "No city chosen yet."} error={error || undefined}>
          <Row>
            <Input placeholder="Search a city…" value={query} disabled={!on} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && void search()} />
            <Button disabled={!on || !query.trim()} onClick={() => void search()}>
              Search
            </Button>
            {loc && (
              <Button variant="ghost" onClick={() => void weather.forgetLocation().then(() => onSet("weather_location", ""))}>
                Forget location
              </Button>
            )}
          </Row>
          {results && (
            <ul className="m-0 mt-2 list-none p-0">
              {results.length === 0 && <Muted>No matches.</Muted>}
              {results.map((p) => (
                <li key={`${p.lat},${p.lon}`}>
                  <Button variant="ghost" className="my-0.5" onClick={() => pick(p)}>
                    {p.label}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Field>
        <Field label="Climate" help="Sets when it counts as cold (scarf) and hot (sunglasses), by feels-like temperature." hint={t ? `Cold ≤ ${t.cold_c} °C · hot ≥ ${t.hot_c} °C` : undefined}>
          <Segmented
            label="Climate"
            value={cfg.weather_climate}
            onChange={(v) => {
              onSet("weather_climate", v);
              if (v !== "custom")
                void weather.thresholds(v).then((p) => {
                  onSet("weather_cold_c", String(p.cold_c));
                  onSet("weather_hot_c", String(p.hot_c));
                });
            }}
            options={[
              { value: "tropical", label: "Tropical" },
              { value: "temperate", label: "Temperate" },
              { value: "cold", label: "Cold" },
              { value: "custom", label: "Custom" },
            ]}
          />
        </Field>
        <Field label="Thresholds (°C)" help="Cold at or below, hot at or above. Cold must be lower than hot.">
          <Row>
            <Input type="number" className="w-20" aria-label="Cold at or below" disabled={!custom} value={cfg.weather_cold_c} onChange={(e) => onSet("weather_cold_c", e.target.value)} />
            <span>to</span>
            <Input type="number" className="w-20" aria-label="Hot at or above" disabled={!custom} value={cfg.weather_hot_c} onChange={(e) => onSet("weather_hot_c", e.target.value)} />
          </Row>
        </Field>
        <Field label="Units">
          <Segmented label="Units" value={cfg.weather_units} onChange={(v) => onSet("weather_units", v)} options={[{ value: "C", label: "°C" }, { value: "F", label: "°F" }]} />
        </Field>
        <Field label="Refresh every" help="Minutes between forecast checks (10-60).">
          <Input type="number" min={10} max={60} className="w-20" value={cfg.weather_refresh_min} onChange={(e) => onSet("weather_refresh_min", e.target.value)} />
        </Field>
        <Field label="Rain heads-up" help="One “rain expected around 4 pm” line before rain, at most twice a day.">
          <Switch label="Rain heads-up" checked={cfg.weather_rain_nudge !== "no"} onChange={(v) => onSet("weather_rain_nudge", v ? "yes" : "no")} />
        </Field>
        <Field label="In the briefing" help="A short weather clause in the morning briefing.">
          <Switch label="In the briefing" checked={cfg.weather_briefing_line !== "no"} onChange={(v) => onSet("weather_briefing_line", v ? "yes" : "no")} />
        </Field>
        <Field label="Preview" className="min-[820px]:col-span-2" help="Dress buddy for a sample forecast for a few seconds, with what it would say. Works with weather off; nothing is sent anywhere.">
          <Row className="flex-wrap">
            <Button variant="primary" onClick={() => void emit(EVENTS.weatherPreview, "all")}>
              Play all
            </Button>
            {(scenarios ?? []).map((s) => (
              <Tooltip key={s.id} text={`Buddy wears: ${s.expect}`}>
                <Button variant="ghost" onClick={() => void emit(EVENTS.weatherPreview, s.id)}>
                  {s.label}
                </Button>
              </Tooltip>
            ))}
            <Button variant="ghost" onClick={() => void emit(EVENTS.weatherPreview, "stop")}>
              Stop
            </Button>
          </Row>
        </Field>
      </FormGrid>
    </Card>
  );
}
