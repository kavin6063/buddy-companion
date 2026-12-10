import { useCallback, useEffect, useState } from "react";

const KEY = "buddy.sidebar.collapsed";

/** Stored flag is "1" when collapsed; anything else (missing, garbled) means expanded. */
export const parseCollapsed = (raw: string | null): boolean => raw === "1";

function readStored(): boolean {
  try {
    return parseCollapsed(localStorage.getItem(KEY));
  } catch {
    return false;
  }
}

/** Sidebar collapsed state, remembered across launches; ⌘B / Ctrl+B toggles it. */
export function useSidebarCollapsed(): { collapsed: boolean; toggle: () => void } {
  const [collapsed, setCollapsed] = useState(readStored);
  const toggle = useCallback(() => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(KEY, c ? "0" : "1");
      } catch {
        /* storage unavailable: the choice just won't persist */
      }
      return !c;
    });
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle]);
  return { collapsed, toggle };
}
