import { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import type { Recipe } from "@shared/types/recipe";
import { mutate, useData } from "../../services/api";
import { recipes as model } from "../../services/automationClient";
import { ACTIONS, TRIGGERS } from "./catalog";
import { cn, ConfirmButton, EmptyState, grow, I, Icon, IconButton, ItemMeta, ItemTitle, List, ListItem, Muted, Row, RowActions, Switch, Tooltip } from "../ui";

function summary(r: Recipe) {
  const t = TRIGGERS.find((x) => x.type === r.trigger.type)?.label ?? r.trigger.type;
  const time = r.trigger.params?.time ? ` ${r.trigger.params.time}` : "";
  const acts = r.actions.map((a) => ACTIONS.find((x) => x.type === a.type)?.label ?? a.type).join(", ");
  return `When ${t.toLowerCase()}${time}${r.conditions.length ? ` (if ${r.conditions.length} condition${r.conditions.length > 1 ? "s" : ""})` : ""} → ${acts}`;
}

function Runs({ id }: { id: number }) {
  const [runs] = useData(() => model.runs(id, 20), [id]);
  if (!runs?.length) return <div className="pl-11 pt-1.5 text-xs text-muted">No runs yet — it will show up here the first time the trigger fires.</div>;
  return (
    <ul className="m-0 flex list-none flex-col gap-[3px] pb-0 pl-11 pr-0 pt-1.5 text-xs">
      {runs.map((r) => (
        <li key={r.id}>
          <span className={cn("text-[10px] font-bold uppercase", r.status === "success" && "text-good", r.status === "error" && "text-warn")}>{r.status}</span>{" "}
          <Muted>{formatDistanceToNow(new Date(r.ran_at), { addSuffix: true })}</Muted> — {r.detail}
        </li>
      ))}
    </ul>
  );
}

export function RecipeList({ items, onEdit }: { items: Recipe[]; onEdit: (r: Recipe) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  if (!items.length)
    return (
      <EmptyState anim="hang_think" title="No recipes yet">
        Start from a template above, or build your own with “+ New recipe”.
      </EmptyState>
    );
  return (
    <List>
      {items.map((r) => (
        <ListItem key={r.id} className={cn("flex-col items-stretch", !r.is_enabled && "opacity-65")}>
          <Row>
            <Tooltip text={r.is_enabled ? "On — click to pause this recipe" : "Paused — click to turn it on"}>
              <Switch label={`${r.name} enabled`} checked={!!r.is_enabled} onChange={(on) => void mutate(() => model.setEnabled(r.id, on))} />
            </Tooltip>
            <div className={grow}>
              <ItemTitle>{r.name}</ItemTitle>
              <ItemMeta>
                <span>{summary(r)}</span>
                <Muted>
                  ran {r.run_count}× {r.last_run_at ? `· last ${formatDistanceToNow(new Date(r.last_run_at), { addSuffix: true })}` : ""}
                </Muted>
              </ItemMeta>
            </div>
            <RowActions>
              <IconButton tip={open === r.id ? "Hide run history" : "Show run history (last 20)"} onClick={() => setOpen(open === r.id ? null : r.id)}>
                <Icon as={I.runLog} />
              </IconButton>
              <IconButton tip="Edit recipe" onClick={() => onEdit(r)}>
                <Icon as={I.edit} />
              </IconButton>
              <ConfirmButton tip="Delete recipe" onConfirm={() => void mutate(() => model.remove(r.id))} />
            </RowActions>
          </Row>
          {open === r.id && <Runs id={r.id} />}
        </ListItem>
      ))}
    </List>
  );
}
