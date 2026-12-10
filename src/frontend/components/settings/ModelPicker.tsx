import { useEffect, useState } from "react";
import { SUGGESTED_MODELS } from "@shared/constants";
import { ollama, type ModelInfo } from "../../services/api";
import { Button, Card, CardTitle, Code, ConfirmButton, ErrorText, Field, IconLabel, Input, Muted, Pick, PickLabel, Progress, Row, SECTION_ICONS, Select, Stack, Tag } from "../ui";
import type { SettingsSectionProps } from "./types";

const gb = (b: number) => `${(b / 1e9).toFixed(1)} GB`;

/** Ollama status, the chat model, downloads and the memory embedding model. */
export function ModelPicker({ cfg, onSet }: SettingsSectionProps) {
  const [online, setOnline] = useState<boolean | null>(null);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [pulling, setPulling] = useState<{ name: string; status: string; pct: number | null } | null>(null);
  const [custom, setCustom] = useState("");
  const [err, setErr] = useState("");

  const refresh = async () => {
    const s = await ollama.status();
    setOnline(s.online);
    setModels(s.models);
  };
  useEffect(() => void refresh(), []);

  const pull = async (name: string) => {
    setErr("");
    setPulling({ name, status: "starting", pct: null });
    try {
      await ollama.pull(name, (status, pct) => setPulling({ name, status, pct }));
      await refresh();
    } catch (e) {
      setErr(String(e));
    } finally {
      setPulling(null);
    }
  };

  const installed = (n: string) => models.some((m) => m.name === n || m.name === `${n}:latest`);
  const chatModels = models.filter((m) => !/embed/i.test(m.name));
  const embedModels = models.filter((m) => /embed|minilm|bge/i.test(m.name));

  return (
    <Card id="set-ai">
      <CardTitle>
        <IconLabel icon={SECTION_ICONS["set-ai"]}>AI models</IconLabel> <Tag tone={online ? "ok" : online === false ? "bad" : "default"} className="py-0.5 font-sans text-[11px] font-bold tracking-normal">{online == null ? "…" : online ? "Ollama online" : "Ollama offline"}</Tag>
      </CardTitle>
      {online === false && (
        <ErrorText>
          Start Ollama with <Code>brew services start ollama</Code> (or open the Ollama app), then <Button onClick={() => void refresh()}>retry</Button>.
        </ErrorText>
      )}
      <Field label="Chat model" help="The local model buddy talks with. Bigger models understand you better but reply slower and use more memory.">
        <div className="flex flex-col gap-1.5">
          {chatModels.map((m) => {
            const selected = cfg.chat_model === m.name || `${cfg.chat_model}:latest` === m.name;
            return (
              <PickLabel key={m.name} selected={selected}>
                <input type="radio" name="chat_model" className="accent-brand" checked={selected} onChange={() => onSet("chat_model", m.name)} />
                <b>{m.name}</b>
                <Muted className="flex-1 text-xs">
                  {m.details?.parameter_size} · {m.details?.quantization_level} · {gb(m.size)}
                </Muted>
                <ConfirmButton tip={`Delete ${m.name} from disk (${gb(m.size)})`} onConfirm={() => void ollama.remove(m.name).then(refresh)} />
              </PickLabel>
            );
          })}
          {!chatModels.length && online && <Muted>No models yet — download one below.</Muted>}
        </div>
      </Field>

      <Field label="Download a model" help="Downloads run through Ollama and stay on this Mac. Chat needs a model with tool calling.">
        <Stack className="gap-2">
          <div className="grid grid-cols-2 gap-1.5">
            {SUGGESTED_MODELS.map((s) => (
              <Pick key={s.name}>
                <b>{s.name}</b>
                <Muted className="flex-1 text-xs">
                  {s.size} · {s.note}
                </Muted>
                {installed(s.name) ? (
                  <Tag tone="ok" className="py-0.5 text-[11px] font-bold">installed</Tag>
                ) : (
                  <Button disabled={!!pulling || !online} onClick={() => void pull(s.name)}>
                    Download
                  </Button>
                )}
              </Pick>
            ))}
          </div>
          <Row>
            <Input className="min-w-0 flex-1" aria-label="Model name to download" placeholder="Any Ollama model, e.g. phi3:mini" value={custom} onChange={(e) => setCustom(e.target.value)} />
            <Button disabled={!custom || !!pulling || !online} onClick={() => void pull(custom.trim())}>
              Pull
            </Button>
          </Row>
          {pulling && (
            <Progress pct={pulling.pct ?? 5}>
              {pulling.name}: {pulling.status} {pulling.pct != null ? `${pulling.pct}%` : ""}
            </Progress>
          )}
          {err && <ErrorText>{err}</ErrorText>}
        </Stack>
      </Field>

      <Field label="Memory embedding model" help="A small helper model that lets buddy recall facts you've told it. nomic-embed-text is the default.">
        <Row>
          <Select aria-label="Embedding model" value={cfg.embed_model} onChange={(e) => onSet("embed_model", e.target.value)}>
            {[...new Set([cfg.embed_model, ...embedModels.map((m) => m.name)])].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </Select>
          {!installed(cfg.embed_model) && !embedModels.some((m) => m.name.startsWith(cfg.embed_model)) && (
            <Button disabled={!!pulling || !online} onClick={() => void pull(cfg.embed_model)}>
              Download
            </Button>
          )}
        </Row>
      </Field>
    </Card>
  );
}
