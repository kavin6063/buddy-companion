import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { tier2 } from "../../services/sensingClient";
import { Button, ConfirmButton, Muted, Row, Tooltip } from "../ui";

/** Mood export, and one button that deletes mood entries, the weather city and cache, audio device corrections and the activity history. */
export function PersonalData() {
  const [msg, setMsg] = useState("");
  const doExport = async (kind: "csv" | "md") => {
    const path = await save({ defaultPath: `buddy-mood.${kind}`, filters: [{ name: kind.toUpperCase(), extensions: [kind] }] });
    if (!path) return;
    await invoke("write_text_file", { path, contents: await tier2.exportMood(kind) });
    setMsg(`Exported to ${path}`);
  };
  const wipe = async () => {
    await tier2.wipe();
    setMsg("Deleted mood entries, the weather location and cache, audio device corrections and the activity history.");
  };
  return (
    <Row className="text-[13px]">
      <Muted>Mood, weather, audio & activity data:</Muted>
      <Tooltip text="Every mood entry with its note, one line per day">
        <Button onClick={() => void doExport("md")}>Export mood .md</Button>
      </Tooltip>
      <Tooltip text="Spreadsheet-friendly CSV">
        <Button onClick={() => void doExport("csv")}>Export mood .csv</Button>
      </Tooltip>
      <ConfirmButton tip="Delete mood entries, weather location, audio corrections and the Developer tab's activity history" label="Delete all…" confirmLabel="Really delete?" onConfirm={() => void wipe()} />
      {msg && <Muted className="text-xs">{msg}</Muted>}
    </Row>
  );
}
