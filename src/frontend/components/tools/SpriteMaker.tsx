import { imageSheet } from "../../services/api";
import { Button, Card, CardTitle, ErrorText, I, Icon, IconLabel, Input, Muted, Progress, Row, Tag } from "../ui";
import { IssueList } from "./IssueList";
import { CHECKER, SheetView } from "./SheetView";
import { useSpriteMaker } from "./useSpriteMaker";

/** Turn one character image into a full buddy sprite sheet, preview it, and save it or use it as an avatar. */
export function SpriteMaker() {
  const { source, result, progress, error, msg, pick, generate, download, useAsAvatar } = useSpriteMaker();
  const busy = progress != null;
  const report = result?.report;

  return (
    <Card>
      <CardTitle>
        <IconLabel icon={I.sparkles}>Image to sprite sheet</IconLabel>
      </CardTitle>
      <p className="m-0 text-xs text-muted">
        Pick a picture of a character and get a complete buddy sheet: every pose (standing, walking, hanging, swinging, working…) made from your image,
        in the exact format the Avatar Studio expects.
      </p>

      <div className="rounded-lg border-2 border-line bg-panel-2 px-3 py-2">
        <div className="mb-1 text-xs font-bold">How the image should be</div>
        <ul className="m-0 flex list-disc flex-col gap-0.5 pl-5 text-xs">
          {imageSheet.SOURCE_RULES.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </div>

      <Row className="text-[13px]">
        <Input type="file" accept={imageSheet.SOURCE_LIMITS.types.join(",")} disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} />
      </Row>
      {error && <ErrorText>{error}</ErrorText>}

      {source && (
        <div className="flex flex-wrap items-start gap-4">
          <img src={source.url} alt="Picked character" className={`max-h-[200px] max-w-[160px] rounded-lg border-2 border-line object-contain ${CHECKER}`} />
          <div className="flex min-w-[220px] flex-1 flex-col gap-2">
            <Row className="gap-2.5">
              <Tag tone={source.check.ok ? "ok" : "bad"} className="py-0.5 text-[11px] font-bold">
                {source.check.ok ? "Image looks usable" : "Can't use this image"}
              </Tag>
              <Muted className="text-xs">{source.name}</Muted>
            </Row>
            <IssueList errors={source.check.errors} warnings={source.check.warnings} okText="Every rule passed." />
            <Row>
              <Button disabled={!source.check.ok || busy} onClick={() => void generate()}>
                <Icon as={I.sparkles} /> {result ? "Generate again" : "Generate sprite sheet"}
              </Button>
            </Row>
            {progress != null && <Progress pct={progress}>Drawing frames… {progress}%</Progress>}
          </div>
        </div>
      )}

      {result && report && (
        <div className="mt-2.5 flex flex-col gap-2.5">
          <Row className="gap-2.5">
            <Tag tone={report.verdict === "good" ? "ok" : "bad"} className="py-0.5 text-[11px] font-bold">
              {report.verdict === "good" ? "Sheet ready" : "Sheet has problems"}
            </Tag>
            <b>Score {report.score}/100</b>
          </Row>
          <IssueList errors={report.errors} warnings={report.warnings} />
          <SheetView dataUrl={result.dataUrl} />
          <Row>
            <Button onClick={() => void download()}>Download PNG</Button>
            <Button disabled={report.verdict !== "good"} onClick={useAsAvatar}>
              Use as avatar <Icon as={I.arrowRight} />
            </Button>
          </Row>
          {msg && <div className="text-xs text-muted">{msg}</div>}
        </div>
      )}
    </Card>
  );
}
