import { useEffect, useState } from "react";

/** The music head bob: alternates every 500 ms while `on` (PRD Tier 2 §3.1), the music counterpart of the zzz. */
export function useMusicBob(on: boolean): boolean {
  const [down, setDown] = useState(false);
  useEffect(() => {
    if (!on) {
      setDown(false);
      return;
    }
    const id = window.setInterval(() => setDown((d) => !d), 500);
    return () => clearInterval(id);
  }, [on]);
  return on && down;
}
