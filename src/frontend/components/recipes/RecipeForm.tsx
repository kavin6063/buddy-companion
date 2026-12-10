import { Suspense, useState } from "react";
import { Button, Card, grow, I, Icon, IconLabel, Muted, Row, Segmented, Textarea, TitleInput, Tooltip } from "../ui";
import type { Recipe, RecipeDef } from "@shared/types/recipe";
import { mutate } from "../../services/api";
import { recipes as model } from "../../services/automationClient";
import { lazyNamed } from "../../services/lazy";

// pulls in @dnd-kit, only needed on the visual tab
const RecipeBuilder = lazyNamed(() => import("./RecipeBuilder"), "RecipeBuilder");

const EMPTY: RecipeDef = { trigger: { type: "task.completed" }, conditions: [], actions: [] };

const SAMPLE_PAYLOAD: Record<string, Record<string, unknown>> = {
  "task.created": { task: { title: "Write report", priority: 3, tags: "work" } },
  "task.completed": { task: { title: "Write report", priority: 3, tags: "work" } },
  "task.overdue": { task: { title: "Pay rent", priority: 3 } },
  "habit.logged": { habit: { name: "Read" }, streak: 5 },
  "habit.streak_broken": { habit: { name: "Read" }, streak: 0 },
  "focus.started": { minutes: 25, label: "Deep work" },
  "focus.ended": { minutes: 25, label: "Deep work" },
  "time.daily": { time: "09:00", hour: 9 },
  "git.pushed": { repo: "buddy", branch: "main", remote: "origin", commits: 2 },
};

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function RecipeForm({ initial, onDone }: { initial?: Recipe | { name: string; def: RecipeDef }; onDone: () => void }) {
  const init = initial && "def" in initial ? initial.def : initial ? { trigger: initial.trigger, conditions: initial.conditions, actions: initial.actions } : EMPTY;
  const [name, setName] = useState(initial?.name ?? "");
  const [def, setDef] = useState<RecipeDef>(init);
  const [tab, setTab] = useState<"visual" | "json">("visual");
  const [json, setJson] = useState(JSON.stringify(init, null, 2));
  const [error, setError] = useState("");
  const [log, setLog] = useState<string[]>([]);

  const current = (): RecipeDef | null => {
    if (tab === "visual") return def;
    try {
      return JSON.parse(json);
    } catch (e) {
      setError(`Invalid JSON: ${String(e)}`);
      return null;
    }
  };

  /** The editor's recipe checked by the backend, or null with the problems shown. */
  const checked = async (): Promise<RecipeDef | null> => {
    const d = current();
    if (!d) return null;
    try {
      const v = await model.validate(d);
      setError("");
      return v;
    } catch (e) {
      setError(message(e));
      return null;
    }
  };

  const switchTab = async (t: "visual" | "json") => {
    if (t === "json") setJson(JSON.stringify(def, null, 2));
    else {
      const v = await checked();
      if (!v) return;
      setDef(v);
    }
    setError("");
    setTab(t);
  };

  const test = async (live: boolean) => {
    const v = await checked();
    if (!v) return;
    const payload = { ...SAMPLE_PAYLOAD[v.trigger.type], ...(v.trigger.params ?? {}) };
    try {
      const res = await model.test(v, payload, live);
      setLog([`[${res.state}] sample ${v.trigger.type} ${JSON.stringify(payload)}`, ...res.steps.map((s) => "  • " + s), ...(res.error ? ["  ✗ " + res.error] : [])]);
    } catch (e) {
      setError(message(e));
    }
  };

  const save = async () => {
    if (!name.trim()) return setError("Give your recipe a name");
    const v = await checked();
    if (!v) return;
    try {
      await mutate(() => (initial && "id" in initial ? model.update(initial.id, name.trim(), v) : model.create(name.trim(), v)));
      onDone();
    } catch (e) {
      setError(message(e));
    }
  };

  return (
    <Card className="gap-3">
      <Row>
        <TitleInput aria-label="Recipe name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Recipe name, e.g. Celebrate wins" />
        <Segmented
          label="Editor"
          value={tab}
          onChange={(t) => void switchTab(t)}
          options={[
            { value: "visual" as const, label: <IconLabel icon={I.builder}>Builder</IconLabel>, hint: "Drag-and-drop blocks" },
            { value: "json" as const, label: "{ } JSON", hint: "Edit the raw recipe definition" },
          ]}
        />
      </Row>
      {tab === "visual" ? (
        <Suspense fallback={<Muted>Loading…</Muted>}>
          <RecipeBuilder def={def} onChange={setDef} />
        </Suspense>
      ) : (
        <Textarea className="font-mono text-xs" rows={14} value={json} onChange={(e) => setJson(e.target.value)} />
      )}
      {error && <div className="text-[13px] text-warn">{error}</div>}
      {log.length > 0 && <pre className="m-0 whitespace-pre-wrap rounded-lg border-2 border-ink bg-[#07070c] p-2.5 text-xs text-[#ffb3b3]">{log.join("\n")}</pre>}
      <Row className="justify-end">
        <Tooltip text="Check the recipe against a sample event — nothing actually happens">
          <Button onClick={() => void test(false)}>
            <Icon as={I.test} className="mr-1" /> Dry run
          </Button>
        </Tooltip>
        <Tooltip text="Run the actions for real with a sample event (you'll see notifications etc.)">
          <Button onClick={() => void test(true)}>
            <Icon as={I.play} className="mr-1" /> Test live
          </Button>
        </Tooltip>
        <span className={grow} />
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button variant="primary" onClick={() => void save()}>
          Save recipe
        </Button>
      </Row>
    </Card>
  );
}
