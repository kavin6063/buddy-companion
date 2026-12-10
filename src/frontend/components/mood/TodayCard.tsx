import { useEffect, useState } from "react";
import type { MoodRow as MoodLog } from "../../services/sensingClient";
import { Button, Card, CardTitle, I, IconLabel, Muted, Row, Stack, Textarea } from "../ui";
import { MoodFace } from "./MoodFace";
import { MOOD_LABELS } from "./moodFaces";

interface Props {
  today: MoodLog | null;
  onScore: (score: 1 | 2 | 3 | 4 | 5) => void;
  onNote: (note: string) => void;
}

/** Today's score as five faces, and the optional note (saved on blur, up to 140 characters). */
export function TodayCard({ today, onScore, onNote }: Props) {
  const [note, setNote] = useState(today?.note ?? "");
  useEffect(() => setNote(today?.note ?? ""), [today?.note]);
  return (
    <Card webbed>
      <CardTitle>
        <IconLabel icon={I.sparkles}>Today</IconLabel>
      </CardTitle>
      <Stack>
        <Row>
          {([1, 2, 3, 4, 5] as const).map((s) => (
            <Button key={s} variant={today?.score === s ? "primary" : "ghost"} aria-label={MOOD_LABELS[s]} aria-pressed={today?.score === s} title={MOOD_LABELS[s]} onClick={() => onScore(s)}>
              <MoodFace score={s} cell={3} />
            </Button>
          ))}
          <Muted>{today ? `${MOOD_LABELS[today.score]} today` : "How are you feeling today?"}</Muted>
        </Row>
        {today && (
          <Textarea aria-label="Note" placeholder="A few words about today (optional)" maxLength={140} rows={2} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (today.note ?? "") && onNote(note)} />
        )}
      </Stack>
    </Card>
  );
}
