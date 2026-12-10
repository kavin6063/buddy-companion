import { useEffect, useState } from "react";
import { z } from "zod";
import { EVENTS } from "@shared/constants";
import { req } from "@lib/net/sidecar";
import { onReconnect, onServerEvent } from "../services/socket";
import { useTauriRequest } from "./useTauriRequest";

/** What the buddy wears for the weather (accessories/slots.ts reads it); the backend's domain/weather/look.py builds it. */
export const WeatherLookSchema = z.object({
  hand: z.literal("umbrella").optional(),
  neck: z.literal("scarf").optional(),
  face: z.literal("sunglasses").optional(),
  rainParticles: z.boolean(),
});
export type WeatherLook = z.infer<typeof WeatherLookSchema>;

const WeatherEvent = z.object({ look: WeatherLookSchema.nullable(), lastError: z.string() });

export interface WeatherState {
  look: WeatherLook | null;
  lastError: string;
}

/** Weather Reaction (PRD Tier 2 §4), the drawing half: the Python backend refreshes the forecast, decides what to wear
 * and when to mention rain, and pushes `weather`; a weather_* setting changed anywhere makes it refresh now. */
export function useWeather(): WeatherState {
  const [state, setState] = useState<WeatherState>({ look: null, lastError: "" });
  useEffect(() => {
    const load = () =>
      void req<unknown>("GET", "/weather/state")
        .then((raw) => {
          const r = WeatherEvent.safeParse(raw);
          if (r.success) setState(r.data);
        })
        .catch(() => {});
    load();
    const offPush = onServerEvent<unknown>("weather", (raw) => {
      const r = WeatherEvent.safeParse(raw);
      if (r.success) setState(r.data);
    });
    const offReconnect = onReconnect(load);
    return () => {
      offPush();
      offReconnect();
    };
  }, []);
  useTauriRequest(EVENTS.configChanged, () => void req("POST", "/weather/refresh").catch(() => {}));
  return state;
}
