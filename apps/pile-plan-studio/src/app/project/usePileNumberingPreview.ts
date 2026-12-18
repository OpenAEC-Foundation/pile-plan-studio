import { useEffect, useState } from "react";
import { previewPileNumberingCore } from "../../core/exportRevisionCoreClient.ts";
import type { PileNumberingPreview, PileNumberingRequest } from "../../core/pileNumbering.ts";

type Result = { request: PileNumberingRequest; preview?: PileNumberingPreview; error?: string };

export function usePileNumberingPreview(request: PileNumberingRequest | null) {
  const [result, setResult] = useState<Result>();
  useEffect(() => {
    if (!request) return;
    let active = true;
    previewPileNumberingCore(request).then(
      preview => { if (active) setResult({ request, preview }); },
      cause => {
        const code = cause instanceof Error ? cause.message : String(cause);
        const error = code === "mark_overflow" || code === "invalid_mark_start"
          ? `exportTools.errors.${code}` : "pileNumbering.failed";
        if (active) setResult({ request, error });
      },
    );
    return () => { active = false; };
  }, [request]);
  // Never allow a previous result to be applied during a new request.
  return result?.request === request ? result : undefined;
}
