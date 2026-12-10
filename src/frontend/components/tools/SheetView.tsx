import { PixelCanvas } from "../character/PixelCanvas";
import type { AnimName } from "../character/SpriteAnimations";
import { SuitCard } from "../ui";

const PREVIEW_ANIMS: AnimName[] = ["idle", "walk", "happy", "hang", "swing", "work"];
/** Transparency checkerboard behind images. */
export const CHECKER = "bg-[image:repeating-conic-gradient(var(--panel-2)_0_25%,var(--panel)_0_50%)] bg-[length:16px_16px]";

/** The generated sheet at half size next to a few of its animations playing (from the `custom:preview` slot). */
export function SheetView({ dataUrl }: { dataUrl: string }) {
  return (
    <div className="flex flex-wrap items-start gap-4">
      <img src={dataUrl} alt="Generated sprite sheet" className={`w-[192px] rounded-lg border-2 border-line ${CHECKER}`} />
      {/* Remount per sheet: the preview is cached under one suit id. */}
      <div className="flex max-w-[420px] flex-wrap gap-3" key={dataUrl}>
        {PREVIEW_ANIMS.map((a) => (
          <SuitCard key={a} preview>
            <PixelCanvas anim={a} scale={2} suit="custom:preview" />
            <span className="text-xs font-bold">{a}</span>
          </SuitCard>
        ))}
      </div>
    </div>
  );
}
