import { Card, CardTitle, Code, IconLabel, SECTION_ICONS } from "../ui";
import { ImportExport } from "./ImportExport";
import { PersonalData } from "./PersonalData";

/** Where data lives, plus task and habit import/export. */
export function DataSettings() {
  return (
    <Card id="set-data">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-data"]}>Data</IconLabel>
      </CardTitle>
      <p className="m-0 text-muted">
        Everything lives locally in <Code>~/.buddy</Code> (SQLite database + JSONL logs). Nothing leaves this Mac.
      </p>
      <p className="m-0 text-muted">
        <strong>Optional weather</strong> sends your chosen city's approximate coordinates to Open-Meteo about every 20 minutes. <strong>Optional music detection</strong> asks
        Spotify or Music only whether they are playing, never what. Mood entries and notes are stored only here, and you can export or delete them any time. The nudge, Do
        Not Disturb and check-in logs keep only ids, kinds and outcomes (never what was said) and are cleared after 90 days.
      </p>
      <ImportExport what="tasks" />
      <ImportExport what="habits" />
      <PersonalData />
    </Card>
  );
}
