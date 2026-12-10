import { FACE_COLORS, MOOD_FACES, MOOD_LABELS } from "./moodFaces";

/** One pixel face, `cell` px per pixel. */
export function MoodFace({ score, cell = 2, className }: { score: number; cell?: number; className?: string }) {
  const grid = MOOD_FACES[score] ?? MOOD_FACES[3];
  const w = grid[0].length;
  return (
    <svg width={w * cell} height={grid.length * cell} shapeRendering="crispEdges" className={className} role="img" aria-label={MOOD_LABELS[score] ?? "Mood"}>
      {grid.flatMap((row, y) => [...row].map((k, x) => (FACE_COLORS[k] ? <rect key={`${x}-${y}`} x={x * cell} y={y * cell} width={cell} height={cell} fill={FACE_COLORS[k]} /> : null)))}
    </svg>
  );
}
