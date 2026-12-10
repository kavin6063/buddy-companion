import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { z } from "zod";
import { EVENTS } from "@shared/constants";
import { req } from "@lib/net/sidecar";
import type { SayText } from "./speech";
import { WeatherLookSchema, type WeatherLook } from "./useWeather";

/** One scenario stays up this long; "all" steps through every scenario at this pace. */
const SINGLE_MS = 15_000;
const STEP_MS = 6_000;

const Preview = z.object({ look: WeatherLookSchema, text: z.string() });
const Scenarios = z.array(z.object({ id: z.string(), label: z.string(), expect: z.string() }));

/**
 * Settings → Weather → Preview: dresses the buddy for a sample forecast for a few seconds and says what the real
 * feature would say (the backend computes both from its scenarios), without touching the network or the cache.
 */
export function useWeatherPreview(sayText: SayText): WeatherLook | null {
  const [look, setLook] = useState<WeatherLook | null>(null);
  const sayRef = useRef(sayText);
  sayRef.current = sayText;

  useEffect(() => {
    let timers: number[] = [];
    const clear = () => {
      timers.forEach((t) => clearTimeout(t));
      timers = [];
    };
    const show = (id: string, ms: number) =>
      void req<unknown>("POST", "/weather/preview", { scenario: id })
        .then((raw) => {
          const r = Preview.safeParse(raw);
          if (!r.success) return;
          setLook(r.data.look);
          sayRef.current(r.data.text, undefined, ms - 300);
        })
        .catch((e) => console.warn("weather preview failed", e));
    const un = listen<unknown>(EVENTS.weatherPreview, (e) => {
      clear();
      const v = typeof e.payload === "string" ? e.payload : "";
      if (v === "stop") return setLook(null);
      void req<unknown>("GET", "/weather/scenarios")
        .then((raw) => {
          const all = Scenarios.catch([]).parse(raw).map((sc) => sc.id);
          const ids = v === "all" ? all : all.includes(v) ? [v] : [];
          if (!ids.length) return console.warn("ignoring malformed weather preview", e.payload);
          const ms = ids.length > 1 ? STEP_MS : SINGLE_MS;
          ids.forEach((id, i) => timers.push(window.setTimeout(() => show(id, ms), i * ms)));
          timers.push(window.setTimeout(() => setLook(null), ids.length * ms));
        })
        .catch(() => {});
    });
    return () => {
      clear();
      void un.then((f) => f());
    };
  }, []);

  return look;
}
