// Hands a freshly generated sprite sheet from the Tools page to the Avatar Studio (both live in the dashboard window).

export interface PendingSheet {
  /** PNG data URL of the sheet. */
  dataUrl: string;
  /** Suggested avatar name. */
  name: string;
}

let pending: PendingSheet | null = null;

export function setPendingSheet(sheet: PendingSheet | null): void {
  pending = sheet;
}

/** Returns the waiting sheet once, then clears it. */
export function takePendingSheet(): PendingSheet | null {
  const p = pending;
  pending = null;
  return p;
}
