import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { save } from "@tauri-apps/plugin-dialog";
import { analyzeSprite, avatars, expectedSize, mutate, SPRITE_SPEC, type SpriteReport } from "../../services/api";
import { decodeImage, imagePixels, readDataUrl } from "../../services/imageFile";
import { takePendingSheet } from "../../services/pendingSheet";
import { savePref } from "../../services/storage";
import { PixelCanvas } from "../character/PixelCanvas";
import { Button, Card, CardTitle, ErrorText, I, Icon, IconLabel, Input, Muted, Row, SECTION_ICONS, SuitCard, Tag } from "../ui";
import { CLASSIC_SHEET_URL, setPreviewSheet, type AnimName } from "../character/SpriteAnimations";

const MAX_BYTES = 2 * 1024 * 1024;
const PREVIEW_ANIMS: AnimName[] = ["idle", "walk", "sit", "hang"];
const SIZE = expectedSize();
const ROW_ORDER = Object.entries(SPRITE_SPEC.animations)
  .sort((a, b) => a[1].row - b[1].row)
  .map(([n, a]) => `${a.row + 1}. ${n} (${a.frames})`)
  .join(" · ");

interface Upload {
  name: string;
  dataUrl: string;
  img: HTMLImageElement;
  report: SpriteReport;
}

/** The uploaded sheet at half size with problem cells outlined (red = error, amber = warning). */
function SheetMap({ up }: { up: Upload }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const k = 0.5;
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const { frameWidth: W, frameHeight: H } = SPRITE_SPEC;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(up.img, 0, 0, c.width, c.height);
    const mark = (issues: SpriteReport["errors"], color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      for (const i of issues) {
        if (!i.anim) continue;
        const a = SPRITE_SPEC.animations[i.anim];
        const x = i.frame != null ? i.frame * W : 0;
        const w = i.frame != null ? W : a.frames * W;
        ctx.strokeRect(x * k + 1, a.row * H * k + 1, w * k - 2, H * k - 2);
      }
    };
    mark(up.report.warnings, "#f0a020");
    mark(up.report.errors, "#e5484d");
  }, [up]);
  if (up.img.naturalWidth !== SIZE.width || up.img.naturalHeight !== SIZE.height) return null;
  return <canvas ref={ref} className="max-h-[360px] rounded-lg border-2 border-line bg-[image:repeating-conic-gradient(var(--panel-2)_0_25%,var(--panel)_0_50%)] bg-[length:16px_16px] [image-rendering:pixelated]" width={SIZE.width * k} height={SIZE.height * k} />;
}

/** Upload a sprite sheet, get an instant quality report, and turn a good one into a selectable avatar. */
export function AvatarStudio() {
  const [up, setUp] = useState<Upload | null>(null);
  const [name, setName] = useState("");
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const clear = () => {
    setErr("");
    setMsg("");
    setUp(null);
    setPreviewSheet(null);
  };

  /** Checks a sheet (from the file picker or the Tools page) and shows its report and preview. */
  const loadSheet = async (dataUrl: string, fileName: string, suggested: string) => {
    try {
      const img = await decodeImage(dataUrl);
      const report = analyzeSprite(imagePixels(img));
      setPreviewSheet(dataUrl);
      setUp({ name: fileName, dataUrl, img, report });
      setName(suggested);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  // A sheet generated on the Tools page ("Use as avatar") arrives loaded and scrolled into view.
  useEffect(() => {
    const pending = takePendingSheet();
    if (pending) {
      void loadSheet(pending.dataUrl, "Generated on the Tools page", pending.name);
      cardRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    return () => setPreviewSheet(null);
  }, []);

  const onFile = async (f: File | undefined) => {
    clear();
    if (!f) return;
    if (f.type !== "image/png") return setErr("Please choose a PNG file (transparency is required).");
    if (f.size > MAX_BYTES) return setErr("That file is over 2 MB. A 384×1088 pixel-art sheet is usually under 300 KB.");
    try {
      await loadSheet(await readDataUrl(f), f.name, f.name.replace(/\.png$/i, "").replace(/[-_]+/g, " ").trim());
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };

  const create = async () => {
    if (!up || up.report.verdict !== "good") return;
    setBusy(true);
    try {
      const id = await mutate(() => avatars.create({ name, sprite: up.dataUrl, score: up.report.score }));
      await savePref("suit", avatars.avatarSuit(id));
      setMsg(`Created “${name || "My avatar"}” and switched your buddy to it.`);
      setUp(null);
      setPreviewSheet(null);
      if (fileRef.current) fileRef.current.value = "";
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  const downloadTemplate = async () => {
    const path = await save({ defaultPath: "buddy-sprite-template.png", filters: [{ name: "PNG", extensions: ["png"] }] });
    if (!path) return;
    const bytes = new Uint8Array(await (await fetch(CLASSIC_SHEET_URL)).arrayBuffer());
    await invoke("write_binary_file", { path, bytes: Array.from(bytes) });
    setMsg(`Template saved to ${path}`);
  };

  const r = up?.report;
  return (
    <div ref={cardRef} className="scroll-mt-8">
      <Card>
        <CardTitle>
          <IconLabel icon={SECTION_ICONS["set-look"]}>Create an avatar from a sprite sheet</IconLabel>
        </CardTitle>
        <p className="m-0 text-xs text-muted">
          PNG with a transparent background, {SIZE.width}×{SIZE.height}px: {SPRITE_SPEC.columns} columns × {SPRITE_SPEC.rows} rows of {SPRITE_SPEC.frameWidth}px frames,
          one animation per row, feet on pixel row {SPRITE_SPEC.groundY}. Rows: {ROW_ORDER}.
        </p>
        <Row className="text-[13px]">
          <Input ref={fileRef} type="file" accept="image/png" onChange={(e) => void onFile(e.target.files?.[0])} />
          <Button onClick={() => void downloadTemplate()}>Download template</Button>
        </Row>
        {err && <ErrorText>{err}</ErrorText>}
        {msg && <div className="text-xs text-muted">{msg}</div>}

        {up && r && (
          <div className="mt-2.5 flex flex-col gap-2.5">
            <Row className="gap-2.5">
              <Tag tone={r.verdict === "good" ? "ok" : "bad"} className="py-0.5 text-[11px] font-bold">{r.verdict === "good" ? "Looks good" : "Can't use this sheet"}</Tag>
              <b>Score {r.score}/100</b>
              <Muted className="text-xs">{up.name}</Muted>
            </Row>
            {r.errors.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-1 p-0 pl-1 text-[13px] [&>li]:font-bold [&>li]:text-warn">
                {r.errors.map((i, n) => (
                  <li key={n}>
                    <Icon as={I.error} /> {i.message}
                  </li>
                ))}
              </ul>
            )}
            {r.warnings.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-1 p-0 pl-1 text-[13px]">
                {r.warnings.map((i, n) => (
                  <li key={n}>
                    <Icon as={I.warning} className="text-warn" /> {i.message}
                  </li>
                ))}
              </ul>
            )}
            {!r.errors.length && !r.warnings.length && <div className="text-xs text-muted">No problems found.</div>}

            <div className="flex flex-wrap items-start gap-4">
              <SheetMap up={up} />
              {r.verdict === "good" && (
                // Remount per upload: the preview sheet is cached under one suit id.
                <div className="flex flex-wrap gap-3" key={up.dataUrl}>
                  {PREVIEW_ANIMS.map((a) => (
                    <SuitCard key={a} preview>
                      <PixelCanvas anim={a} scale={2} suit="custom:preview" />
                      <span className="text-xs font-bold">{a}</span>
                    </SuitCard>
                  ))}
                </div>
              )}
            </div>

            <Row>
              <Input className="min-w-0 flex-1" placeholder="Avatar name" value={name} onChange={(e) => setName(e.target.value)} />
              <Button disabled={r.verdict !== "good" || busy} onClick={() => void create()}>
                Create avatar
              </Button>
            </Row>
          </div>
        )}
      </Card>
    </div>
  );
}
