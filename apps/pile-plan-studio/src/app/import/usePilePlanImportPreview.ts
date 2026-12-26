import { isTauriRuntime } from "../../core/coreTransport.ts";
import { mappedPlanFile, reviewedProject, type PlanFile } from "../session/commandInputs.ts";
import type { PilePlanImportPreview } from "../../core/pilePlanImportContract.ts";
import { useEffect, useRef } from "react";
import { previewPilePlanImportCore } from "../../core/coreClient.ts";
import type { PilePlanImportDraft } from "../../domain/imports/pilePlanImportModel.ts";
import { createPilePlanImportPreviewController, type PilePlanImportContext } from "./pilePlanImportPreviewController.ts";

export function usePilePlanImportPreview(context: PilePlanImportContext,
  update: (update: (draft: PilePlanImportDraft<File>) => PilePlanImportDraft<File>) => void,
) {
  const files = useRef(new WeakMap<PilePlanImportPreview, PlanFile>());
  const latest = useRef({ context, update });
  latest.current = { context, update };
  const controller = useRef<ReturnType<typeof createPilePlanImportPreviewController> | null>(null);
  if (controller.current === null) {
    controller.current = createPilePlanImportPreviewController({
      evaluate: async request => {
        if (!isTauriRuntime()) return previewPilePlanImportCore(request);
        const file = mappedPlanFile(request);
        const { execute } = await import("../../openaec-kit/session.ts");
        const { getMarker } = await import("../../module/module.ts");
        const preview = await execute("planImport.validate", { file }) as PilePlanImportPreview;
        files.current.set(preview, { file, ...reviewedProject(getMarker()) });
        return preview;
      },
      currentContext: () => latest.current.context,
      update: updateDraft => latest.current.update(updateDraft),
    });
  }
  const active = controller.current;
  useEffect(() => () => active.invalidate(), [active, context.loadPoints, context.cpts, context.availablePileConfigurations]);
  return { ...active, fileFor: (preview: PilePlanImportPreview) => files.current.get(preview) };
}
