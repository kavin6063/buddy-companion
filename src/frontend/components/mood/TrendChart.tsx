import type { DayPoint } from "../../services/sensingClient";
import { MoodFace } from "./MoodFace";

interface Props {
  /** Oldest first; only logged days (gaps stay gaps). */
  points: DayPoint[];
  /** Every day of the range, oldest first, for the x axis. */
  days: string[];
}

const W = 640;
const H = 200;
const PAD = { l: 28, r: 36, t: 10, b: 22 };

/** 30 days of mood (line with dots on logged days) over tasks completed (light bars). Hand-written SVG, no library. */
export function TrendChart({ points, days }: Props) {
  const innerW = W - PAD.l - PAD.r;
  const innerH = H - PAD.t - PAD.b;
  const step = innerW / Math.max(1, days.length);
  const x = (i: number) => PAD.l + i * step + step / 2;
  const maxTasks = Math.max(4, ...points.map((p) => p.tasks));
  const yTasks = (n: number) => PAD.t + innerH - (n / maxTasks) * innerH;
  const yMood = (s: number) => PAD.t + innerH - ((s - 1) / 4) * innerH;
  const byDay = new Map(points.map((p) => [p.day, p]));
  const logged = days.map((d, i) => ({ i, p: byDay.get(d) })).filter((e): e is { i: number; p: DayPoint } => !!e.p);
  const line = logged.map((e, k) => `${k ? "L" : "M"}${x(e.i).toFixed(1)},${yMood(e.p.score).toFixed(1)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label="Mood and tasks completed over the last 30 days">
      {[1, 2, 3, 4, 5].map((s) => (
        <line key={s} x1={PAD.l} x2={W - PAD.r} y1={yMood(s)} y2={yMood(s)} className="stroke-line" strokeWidth={1} strokeDasharray="2 4" />
      ))}
      {logged.map((e) => (
        <rect key={`t${e.i}`} x={x(e.i) - step * 0.3} y={yTasks(e.p.tasks)} width={step * 0.6} height={PAD.t + innerH - yTasks(e.p.tasks)} className="fill-panel-2" />
      ))}
      <text x={PAD.l - 6} y={PAD.t + 10} textAnchor="end" className="fill-muted text-[10px]">
        {maxTasks}
      </text>
      <text x={PAD.l - 6} y={PAD.t + innerH} textAnchor="end" className="fill-muted text-[10px]">
        0
      </text>
      {line && <path d={line} fill="none" className="stroke-brand" strokeWidth={2.5} strokeLinejoin="round" />}
      {logged.map((e) => (
        <circle key={`m${e.i}`} cx={x(e.i)} cy={yMood(e.p.score)} r={4} className="fill-brand stroke-ink" strokeWidth={1.5}>
          <title>{`${e.p.day}: mood ${e.p.score}, ${e.p.tasks} tasks`}</title>
        </circle>
      ))}
      {[1, 2, 3, 4, 5].map((s) => (
        <foreignObject key={`f${s}`} x={W - PAD.r + 6} y={yMood(s) - 12} width={24} height={24}>
          <MoodFace score={s} cell={2} />
        </foreignObject>
      ))}
      {days.map((d, i) => (i % 7 === 0 || i === days.length - 1 ? (
        <text key={d} x={x(i)} y={H - 6} textAnchor="middle" className="fill-muted text-[10px]">
          {d.slice(5)}
        </text>
      ) : null))}
    </svg>
  );
}
