import { formatCombo } from "@shared/shortcuts";
import { IS_MAC } from "../../services/platform";

/** " (⌥M here, ⌘⇧M from anywhere)" for tooltips, from the current shortcuts. */
export function keyHint(here: string, anywhere: string): string {
  const parts = [here && `${formatCombo(here, IS_MAC)} here`, anywhere && `${formatCombo(anywhere, IS_MAC)} from anywhere`].filter(Boolean);
  return parts.length ? ` (${parts.join(", ")})` : "";
}
