import { DndContext, useDraggable, useDroppable, type DragEndEvent } from "@dnd-kit/core";
import type { Action, Condition, RecipeDef } from "@shared/types/recipe";
import { ACTIONS, OPS, TRIGGERS } from "./catalog";
import { cva } from "class-variance-authority";
import { buttonStyles, cn, Code, controlStyles, HelpTip, I, Icon, IconButton, Muted, Tooltip } from "../ui";

type Lane = "trigger" | "if" | "then";

// one colour per lane, shared by the palette blocks and the placed rows
const LANE_COLOR: Record<Lane, string> = {
  trigger: "bg-[#ffd166] text-[#3d2a00]",
  if: "bg-[#b9b0ff] text-[#1d1650]",
  then: "bg-[#ff8a8a] text-[#3b0a0a]",
};

/** Inputs and selects inside a placed row sit on a light chip so they stay readable on every lane colour. */
const placedControl = cn(controlStyles(), "border-black/25 bg-white/90 px-2 py-1 text-[#1d1b2e]");
const placedInput = cn(placedControl, "min-w-[120px] flex-1");

const PlacedRow = ({ lane, className, ...p }: React.HTMLAttributes<HTMLDivElement> & { lane: Lane }) => (
  <div className={cn("flex flex-wrap items-center gap-1.5 rounded-lg border-2 border-ink p-2", LANE_COLOR[lane], className)} {...p} />
);

const laneBox = cva("flex min-h-16 flex-col gap-2 rounded-[10px] border-[3px] border-dashed border-line p-2.5 transition-[border-color,background-color] duration-100", {
  variants: { accepting: { true: "border-brand", false: "" }, over: { true: "bg-brand/12", false: "" } },
});

const PaletteHeading = ({ children }: { children: React.ReactNode }) => <h4 className="m-0 mt-1.5 font-comic text-[15px] font-normal tracking-[1px] text-muted">{children}</h4>;

function PaletteItem({ id, lane, label, hint, onAdd }: { id: string; lane: Lane; label: string; hint: string; onAdd: () => void }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id, data: { lane } });
  return (
    <Tooltip text={hint}>
      <button
        ref={setNodeRef}
        type="button"
        className={cn(buttonStyles(), "relative flex-1 cursor-grab touch-none rounded-md px-2.5 py-1.5 text-left text-xs font-bold", LANE_COLOR[lane], isDragging && "cursor-grabbing opacity-85")}
        style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)`, zIndex: 10 } : undefined}
        onClick={onAdd}
        {...listeners}
        {...attributes}
      >
        {label}
      </button>
    </Tooltip>
  );
}

function LaneBox({ lane, title, help, children }: { lane: Lane; title: string; help: string; children: React.ReactNode }) {
  const { setNodeRef, isOver, active } = useDroppable({ id: `lane:${lane}` });
  const accepts = active?.data.current?.lane === lane;
  return (
    <div ref={setNodeRef} className={laneBox({ over: isOver && accepts, accepting: !!active && accepts })}>
      <div className="flex items-center gap-1.5 font-comic text-base tracking-[2px] text-muted">
        {title} <HelpTip text={help} />
      </div>
      {children}
    </div>
  );
}

/** Drag-and-drop editor for a recipe's trigger / conditions / actions. */
export function RecipeBuilder({ def, onChange }: { def: RecipeDef; onChange: (d: RecipeDef) => void }) {
  const trig = TRIGGERS.find((t) => t.type === def.trigger.type);
  if (!trig) return null;

  const add = (id: string) => {
    const [kind, type] = id.split(":");
    if (kind === "trigger") {
      const t = TRIGGERS.find((x) => x.type === type);
      if (t) onChange({ ...def, trigger: { type: t.type, params: t.params ? { time: "09:00" } : undefined } });
    } else if (kind === "cond") {
      onChange({ ...def, conditions: [...def.conditions, { field: trig.fields[0], op: "contains", value: "" }] });
    } else if (kind === "action") {
      const a = ACTIONS.find((x) => x.type === type);
      if (a) onChange({ ...def, actions: [...def.actions, { type: a.type, params: {} }] });
    }
  };
  const setOp = (i: number, value: string) => {
    const o = OPS.find((x) => x.op === value);
    if (o) setCond(i, { op: o.op });
  };

  const onDragEnd = (e: DragEndEvent) => {
    if (!e.over) return;
    const lane = String(e.over.id).replace("lane:", "");
    if (e.active.data.current?.lane === lane) add(String(e.active.id));
  };

  const setCond = (i: number, c: Partial<Condition>) =>
    onChange({ ...def, conditions: def.conditions.map((x, j) => (j === i ? { ...x, ...c } : x)) });
  const setAction = (i: number, a: Partial<Action>) => onChange({ ...def, actions: def.actions.map((x, j) => (j === i ? { ...x, ...a } : x)) });

  return (
    <DndContext onDragEnd={onDragEnd}>
      <div className="grid grid-cols-[190px_1fr] gap-3.5">
        <aside className="flex flex-col gap-1.5 [&_.tip-anchor]:flex">
          <PaletteHeading>Triggers</PaletteHeading>
          {TRIGGERS.map((t) => (
            <PaletteItem key={t.type} id={`trigger:${t.type}`} lane="trigger" label={t.label} hint={t.hint} onAdd={() => add(`trigger:${t.type}`)} />
          ))}
          <PaletteHeading>Conditions</PaletteHeading>
          <PaletteItem id="cond:new" lane="if" label="If field…" hint="Only continue when a value from the event matches, e.g. task title contains “report”" onAdd={() => add("cond:new")} />
          <PaletteHeading>Actions</PaletteHeading>
          {ACTIONS.map((a) => (
            <PaletteItem key={a.type} id={`action:${a.type}`} lane="then" label={a.label} hint={a.hint} onAdd={() => add(`action:${a.type}`)} />
          ))}
          <Muted className="text-[80%]">Drag blocks into the lanes, or click to add.</Muted>
        </aside>

        <div className="flex flex-col gap-2.5">
          <LaneBox lane="trigger" title="WHEN" help="The event that starts this recipe. Pick one trigger.">
            <PlacedRow lane="trigger">
              <b>{trig.label}</b>
              {trig.params?.map((p) => (
                <input
                  className={placedInput}
                  key={p.key}
                  placeholder={p.label}
                  value={String(def.trigger.params?.[p.key] ?? "")}
                  onChange={(e) => onChange({ ...def, trigger: { ...def.trigger, params: { ...def.trigger.params, [p.key]: e.target.value } } })}
                />
              ))}
            </PlacedRow>
          </LaneBox>

          <LaneBox lane="if" title="IF (all)" help="Optional filters. Every condition must match, or the recipe skips this event.">
            {def.conditions.length === 0 && <Muted className="text-xs">Always</Muted>}
            {def.conditions.map((c, i) => (
              <PlacedRow key={i} lane="if">
                <select className={placedControl} aria-label="Field" value={c.field} onChange={(e) => setCond(i, { field: e.target.value })}>
                  {[...new Set([...trig.fields, c.field])].map((f) => (
                    <option key={f}>{f}</option>
                  ))}
                </select>
                <select className={placedControl} aria-label="Comparison" value={c.op} onChange={(e) => setOp(i, e.target.value)}>
                  {OPS.map((o) => (
                    <option key={o.op} value={o.op}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <input className={placedInput} aria-label="Value" value={String(c.value)} onChange={(e) => setCond(i, { value: e.target.value })} placeholder="value" />
                <IconButton className="ml-auto" tip="Remove condition" onClick={() => onChange({ ...def, conditions: def.conditions.filter((_, j) => j !== i) })}>
                  <Icon as={I.close} />
                </IconButton>
              </PlacedRow>
            ))}
          </LaneBox>

          <LaneBox lane="then" title="THEN" help="What buddy does, in order. Add as many actions as you like.">
            {def.actions.length === 0 && <Muted className="text-xs">Drop an action here</Muted>}
            {def.actions.map((a, i) => {
              const spec = ACTIONS.find((x) => x.type === a.type);
              if (!spec) return null;
              return (
                <PlacedRow key={i} lane="then">
                  <b>{spec.label}</b>
                  {spec.params.map((p) => (
                    <input
                      className={placedInput}
                      key={p.key}
                      placeholder={p.placeholder ?? p.label}
                      aria-label={p.label}
                      value={String(a.params[p.key] ?? "")}
                      onChange={(e) => setAction(i, { params: { ...a.params, [p.key]: e.target.value } })}
                    />
                  ))}
                  <IconButton className="ml-auto" tip="Remove action" onClick={() => onChange({ ...def, actions: def.actions.filter((_, j) => j !== i) })}>
                    <Icon as={I.close} />
                  </IconButton>
                </PlacedRow>
              );
            })}
          </LaneBox>
          <Muted className="text-[80%]">
            Use <Code>{"{{task.title}}"}</Code>-style placeholders to insert event values.
          </Muted>
        </div>
      </div>
    </DndContext>
  );
}
