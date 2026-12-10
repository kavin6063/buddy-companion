import { useEffect, useState } from "react";
import { format } from "date-fns";
import { Link } from "react-router-dom";
import { actions, actionInput, focus, habits, mutate, proactivity, useData } from "../services/api";
import { ActionList } from "../components/actions/ActionList";
import { ActionForm } from "../components/actions/ActionForm";
import { PixelCanvas } from "../components/character/PixelCanvas";
import { Button, Card, CardTitle, Chips, cn, comicShadow, EmptyState, FormGrid, grow, HelpTip, I, Icon, IconLabel, Input, Muted, Page, Row, Stack, Stat } from "../components/ui";
import { cachedConfig, useSuit } from "../services/storage";

const FOCUS_MINS = [15, 25, 45, 60, 90];

/** Circular countdown drawn as an SVG ring. */
function Ring({ frac, children }: { frac: number; children: React.ReactNode }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative size-[132px] shrink-0">
      <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
        <circle cx="60" cy="60" r={r} className="fill-none stroke-panel-2 [stroke-width:10]" />
        <circle cx="60" cy="60" r={r} className="fill-none stroke-brand transition-[stroke-dashoffset] duration-1000 ease-linear [stroke-linecap:round] [stroke-width:10]" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

function FocusCard() {
  const [session, reload] = useData(() => focus.active());
  const [now, setNow] = useState(Date.now());
  const [mins, setMins] = useState(25);
  const [label, setLabel] = useState("");
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const total = session ? new Date(session.ends_at).getTime() - new Date(session.started_at).getTime() : 1;
  const left = session ? Math.max(0, new Date(session.ends_at).getTime() - now) : 0;
  return (
    <Card webbed>
      <CardTitle>
        <IconLabel icon={I.focus}>Focus</IconLabel> <HelpTip text="A timer for deep work. Buddy keeps chat replies extra short and cheers when you finish." />
      </CardTitle>
      {session ? (
        <div className="flex items-center gap-4">
          <Ring frac={left / total}>
            <div className="font-comic text-[34px] leading-none tracking-[2px] tabular-nums [text-shadow:3px_3px_0_var(--accent)]">{`${Math.floor(left / 60000)}:${String(Math.floor((left % 60000) / 1000)).padStart(2, "0")}`}</div>
          </Ring>
          <Stack className="gap-2">
            <b>{session.label || "Deep work"}</b>
            <Muted className="text-xs">ends {format(new Date(session.ends_at), "HH:mm")}</Muted>
            <Button onClick={() => void mutate(() => focus.end()).then(reload)}>End session</Button>
          </Stack>
        </div>
      ) : (
        <Stack className="gap-2">
          <Chips label="Focus length" value={mins} onChange={setMins} options={FOCUS_MINS.map((m) => ({ value: m, label: `${m} min`, hint: m === 25 ? "A classic pomodoro" : undefined }))} />
          <Row>
            <Input className={grow} aria-label="What are you focusing on?" placeholder="What are you focusing on? (optional)" value={label} onChange={(e) => setLabel(e.target.value)} />
            <Button variant="primary" onClick={() => void mutate(() => focus.start(mins, label.trim())).then(() => (setLabel(""), reload()))}>
              Start
            </Button>
          </Row>
        </Stack>
      )}
    </Card>
  );
}

export function Home() {
  const suit = useSuit();
  const [stats] = useData(() => actions.actionStats());
  const [today] = useData(() => {
    const end = new Date();
    end.setHours(23, 59, 59, 999);
    return actions.listActions({ status: "open", dueBefore: end.toISOString() }).then((l) => l.filter((v) => !actionInput.isInterval(v) && v.status === "active"));
  });
  const [risk] = useData(() => habits.atRiskHabits());
  const [water] = useData(async () => ({
    n: await actions.waterCountToday(),
    has: (await actions.listActions({ status: "open" })).some((v) => actionInput.isInterval(v) && v.emoji === "obj:bottle"),
  }));
  const [suggestions] = useData(() => proactivity.suggestions());
  const [summary, setSummary] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const name = cachedConfig().user_name;

  return (
    <Page>
      <header className="flex items-center gap-4">
        <PixelCanvas anim="happy" scale={2} suit={suit} />
        <div>
          <h1 className={cn("m-0 font-comic text-[40px] font-normal tracking-[1.5px]", comicShadow)}>
            {greeting()}
            {name ? `, ${name}` : ""}!
          </h1>
          <p className="mb-0 mt-0.5 text-muted">
            {format(new Date(), "EEEE, d MMMM")} · {heroLine(stats?.overdue ?? 0, today?.length ?? 0)}
          </p>
        </div>
      </header>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3.5 [&_.tip-anchor]:flex">
        <Stat value={stats?.open ?? "–"} label="open" hint="Tasks and reminders not done yet" />
        <Stat value={stats?.overdue ?? "–"} label="overdue" hint="Past their due time and not done" tone={stats?.overdue ? "warn" : undefined} />
        <Stat value={stats?.doneToday ?? "–"} label="done today" hint="Tasks you finished today — nice!" />
        <Stat value={risk?.length ?? "–"} label="streaks at risk" hint="Habits with a live streak that aren't logged yet this period" />
        {water?.has && <Stat value={
              <>
                <Icon as={I.water} className="text-water" /> {water.n}
              </>
            } label="glasses today" hint="Times you tapped “I drank” today" />}
      </div>

      <section className="flex flex-col gap-1">
        <ActionForm compact onSave={(input) => mutate(() => actions.createAction(input))} />
        <Link className="self-end text-xs text-muted no-underline hover:text-fg" to="/tasks">
          Repeat, Buddy visits, “every N min” and more → Tasks & Reminders
        </Link>
      </section>

      <FormGrid>
        <Card>
          <CardTitle>
            <IconLabel icon={I.date}>Due today</IconLabel>
          </CardTitle>
          <ActionList
            compact
            items={today ?? []}
            empty={
              <EmptyState anim="hang_happy" title="Nothing due today">
                Enjoy it — or add something above.
              </EmptyState>
            }
          />
        </Card>
        <Stack>
          <FocusCard />
          <Card>
            <CardTitle>
              <IconLabel icon={I.tip}>Buddy suggests</IconLabel> <HelpTip text="Ideas based on your overdue tasks and habit streaks. Ask for a one-line summary of your day, written by your local AI." />
            </CardTitle>
            {suggestions?.length ? (
              <ul className="m-0 flex list-disc flex-col gap-1.5 pl-[18px]">
                {suggestions.map((s, i) => (
                  <li key={i}>{s.text}</li>
                ))}
              </ul>
            ) : (
              <EmptyState anim="hang_think" title="All good for now" />
            )}
            <Button
              disabled={loading}
              onClick={async () => {
                setLoading(true);
                setSummary(await proactivity.summarizeDay().catch(() => "I couldn't reach Ollama just now."));
                setLoading(false);
              }}
            >
              {loading ? "Thinking…" : <IconLabel icon={I.sparkles}>Summarize my day</IconLabel>}
            </Button>
            {summary && <p className="m-0 rounded-xl border-2 border-ink bg-balloon px-3 py-2.5 font-semibold text-balloon-fg">{summary}</p>}
          </Card>
        </Stack>
      </FormGrid>
    </Page>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Up late" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function heroLine(overdue: number, dueToday: number) {
  if (overdue) return `${overdue} overdue — let's untangle that web 🕸️`;
  if (dueToday) return `${dueToday} thing${dueToday === 1 ? "" : "s"} on today's web`;
  return "a clear web today 🕸️";
}
