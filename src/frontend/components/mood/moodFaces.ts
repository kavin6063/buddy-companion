// The five pixel faces for the check-in chips (PRD Tier 2 §5.3): rough, low, okay, good, great. 12×12 grids.
export const MOOD_LABELS: Record<number, string> = { 1: "Rough", 2: "Low", 3: "Okay", 4: "Good", 5: "Great" };

const FACE = (mouth: string[]): string[] => [
  "...oooooo...",
  "..oyyyyyyo..",
  ".oyyyyyyyyo.",
  "oyyooyyooyyo",
  "oyyooyyooyyo",
  "oyyyyyyyyyyo",
  "oyyyyyyyyyyo",
  ...mouth,
  ".oyyyyyyyyo.",
  "..oyyyyyyo..",
  "...oooooo...",
];
export const MOOD_FACES: Record<number, string[]> = {
  1: FACE(["oyyyooooyyyo", "oyyoyyyyoyyo"]),
  2: FACE(["oyyyyyyyyyyo", "oyyyoooooyyo"]),
  3: FACE(["oyyyyyyyyyyo", "oyyyooooyyyo"]),
  4: FACE(["oyyoyyyyoyyo", "oyyyooooyyyo"]),
  5: FACE(["oyyoyyyyoyyo", "oyyyoooooyyo"]),
};

export const FACE_COLORS: Record<string, string> = { o: "#121316", y: "#ffd84a" };
