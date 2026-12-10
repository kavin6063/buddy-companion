import { useState } from "react";
import type { Correction } from "../../services/chatClient";
import { Button, I, Icon } from "../ui";

interface Props {
  correction: Correction;
}

/** Under a grammar-mode reply: what was sent (struck through) and a Copy button for the corrected text. */
export function CorrectionNote({ correction }: Props) {
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle");
  const unchanged = correction.original.trim() === correction.corrected.trim();
  return (
    <div className="flex items-center gap-1.5 text-[11.5px] text-muted">
      <span className="flex-1 truncate" title={correction.original}>
        {unchanged ? "Looks right already 👍" : <s>{correction.original}</s>}
      </span>
      <Button
        className="px-2 py-0.5 text-[12px]"
        title="Copy the corrected text"
        onClick={() =>
          void navigator.clipboard.writeText(correction.corrected).then(
            () => setCopied("done"),
            () => setCopied("failed"),
          )
        }
      >
        <Icon as={copied === "done" ? I.check : I.copy} className="mr-0.5" />
        {copied === "done" ? "Copied" : copied === "failed" ? "Copy failed" : "Copy"}
      </Button>
    </div>
  );
}
