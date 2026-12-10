import { useState } from "react";
import type { MoodRow as MoodLog } from "../../services/sensingClient";
import { Button, Card, CardTitle, I, IconButton, Icon, IconLabel, Input, List, ListItem, Muted, Row, Switch } from "../ui";
import { MoodFace } from "./MoodFace";
import { MOOD_LABELS } from "./moodFaces";
import { TrendChart } from "./TrendChart";
import type { DayPoint } from "../../services/sensingClient";

interface Props {
  logs: MoodLog[];
  points: DayPoint[];
  days: string[];
  onEdit: (day: string, score: 1 | 2 | 3 | 4 | 5, note: string) => void;
  onDelete: (day: string) => void;
}

/** The chart (or an accessible table), and the entries with edit / delete. */
export function History({ logs, points, days, onEdit, onDelete }: Props) {
  const [table, setTable] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const tasksOf = new Map(points.map((p) => [p.day, p.tasks]));
  return (
    <Card>
      <CardTitle>
        <IconLabel icon={I.due}>Last 30 days</IconLabel>
        <Row className="ml-auto text-xs">
          <span>Table view</span>
          <Switch label="Table view" checked={table} onChange={setTable} />
        </Row>
      </CardTitle>
      {!table && <TrendChart points={points} days={days} />}
      {logs.length === 0 && <Muted>No entries yet. Buddy will ask once a day, or type “mood 4”.</Muted>}
      {(table || logs.length > 0) && (
        <List>
          {[...logs].reverse().map((l) => (
            <ListItem key={l.day}>
              <MoodFace score={l.score} cell={2} />
              <span className="min-w-[88px] font-semibold">{l.day}</span>
              <span>{MOOD_LABELS[l.score]}</span>
              <Muted>{tasksOf.get(l.day) ?? 0} tasks</Muted>
              {editing === l.day ? (
                <Row className="ml-auto">
                  {([1, 2, 3, 4, 5] as const).map((s) => (
                    <Button key={s} variant="ghost" aria-label={MOOD_LABELS[s]} onClick={() => (onEdit(l.day, s, note), setEditing(null))}>
                      <MoodFace score={s} cell={2} />
                    </Button>
                  ))}
                  <Input aria-label="Note" value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (onEdit(l.day, l.score, note), setEditing(null))} />
                  <Button variant="ghost" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                </Row>
              ) : (
                <Row className="ml-auto">
                  {l.note && <Muted className="max-w-[260px] truncate">{l.note}</Muted>}
                  <IconButton tip="Edit" onClick={() => (setEditing(l.day), setNote(l.note ?? ""))}>
                    <Icon as={I.edit} />
                  </IconButton>
                  <IconButton tip="Delete" onClick={() => onDelete(l.day)}>
                    <Icon as={I.delete} />
                  </IconButton>
                </Row>
              )}
            </ListItem>
          ))}
        </List>
      )}
    </Card>
  );
}
