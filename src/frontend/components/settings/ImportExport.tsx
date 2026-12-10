import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import { io, mutate } from "../../services/api";
import { Button, Muted, Row, Tooltip } from "../ui";

export function ImportExport({ what }: { what: "tasks" | "habits" }) {
  const [msg, setMsg] = useState("");
  const doExport = async (kind: "csv" | "md") => {
    const path = await save({ defaultPath: `buddy-${what}.${kind}`, filters: [{ name: kind.toUpperCase(), extensions: [kind] }] });
    if (!path) return;
    const text = await io.exportText(what, kind);
    await invoke("write_text_file", { path, contents: text });
    setMsg(`Exported to ${path}`);
  };
  const doImport = async () => {
    const path = await open({ multiple: false, filters: [{ name: "CSV / Markdown", extensions: what === "tasks" ? ["csv", "md", "markdown", "txt"] : ["csv"] }] });
    if (!path || Array.isArray(path)) return;
    const text = await invoke<string>("read_text_file", { path });
    const kind = /\.(md|markdown|txt)$/i.test(path) ? "md" : "csv";
    const n = await mutate(() => io.importText(what, kind, text));
    setMsg(`Imported ${n} ${what}`);
  };
  return (
    <Row className="text-[13px]">
      <Muted>Import / export {what}:</Muted>
      <Tooltip text="Markdown checklist (- [ ] task) — handy for notes apps">
        <Button onClick={() => void doExport("md")}>Export .md</Button>
      </Tooltip>
      <Tooltip text="Spreadsheet-friendly CSV with every field">
        <Button onClick={() => void doExport("csv")}>Export .csv</Button>
      </Tooltip>
      <Tooltip text={what === "tasks" ? "Import a CSV export or a Markdown checklist" : "Import a CSV export"}>
        <Button onClick={() => void doImport()}>Import…</Button>
      </Tooltip>
      {msg && <Muted className="text-xs">{msg}</Muted>}
    </Row>
  );
}
