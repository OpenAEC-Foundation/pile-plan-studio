import { validatePlanAssignments } from "../app/mcp/pilePlanImportOperations.ts";
import type { LoadPointGroup } from "../core/loadPointGroupContract.ts";
import { getImportSummary } from "../core/projectFile.ts";
import type { ImportSourceInput } from "../core/coreImportContract.ts";
import type { LocationDecisions } from "../core/exportRevisionContract.ts";
import type { PilePlanImportRequest } from "../core/pilePlanImportContract.ts";
import {
  importProjectFromFilesCore, previewProjectImportCore, readProjectDocumentCore, refreshProjectFromFilesCore,
} from "../core/projectCoreClient.ts";
import { previewPilePlanImportCore } from "../core/pilePlanCoreClient.ts";
import { prepareLoadPointRefreshCore } from "../core/exportRevisionCoreClient.ts";
import { getAvailablePileConfigurationCatalog } from "../domain/pile-plans/optimization/optimizationCandidates.ts";
import { applyPilePlanImportAsNewPlan, pilePlanNameFromFileName } from "../domain/pile-plans/pilePlanImport.ts";
import type { Params } from "../openaec-kit/session.ts";
import type { ProjectState } from "../domain/project/projectState.ts";

// A wizard sends the mapped files together, including binary spreadsheets.
// An assistant can also stage a large standard CSV in chunks.
export async function mappedSources(id: string, params: Params, document: string) {
  if (params.transaction_id || params.validation_id) throw new Error("Choose either mapped sources or a staged import.");
  const sources = (params.sources as ImportSourceInput[]).map(file => ({ ...file, bytes: Uint8Array.from(file.bytes) }));
  if (!sources.length) throw new Error("Provide at least one source.");
  if (id === "source.create") {
    const { project_name, pile_head_level_m, currency_code } = params;
    if (typeof project_name !== "string" || typeof pile_head_level_m !== "number" || typeof currency_code !== "string") {
      throw new Error("Provide project_name, pile_head_level_m and currency_code.");
    }
    const outcome = await importProjectFromFilesCore({
      projectName: project_name, pileHeadLevelM: pile_head_level_m, currencyCode: currency_code, sources,
    });
    return { outcome, answer: getImportSummary(outcome.project) };
  }
  if (id === "source.preview" && !params.refresh) {
    return { answer: await previewProjectImportCore({ sources, currentProject: null }) };
  }
  const current = await readProjectDocumentCore(document);
  if (current.status !== "valid") throw new Error("Cannot read the current project.");
  const currentProject = current.project;
  if (id === "source.preview") return { answer: await previewProjectImportCore({ sources, currentProject }) };
  const decisions = params.decisions as LocationDecisions | undefined;
  if (id === "source.match") {
    return { answer: await prepareLoadPointRefreshCore({ sources, currentProject, decisions, toleranceMm: Number(params.tolerance_mm) }) };
  }
  const outcome = await refreshProjectFromFilesCore({ sources, currentProject, locationDecisions: decisions });
  return { outcome, answer: getImportSummary(outcome.project) };
}

export async function mappedPlan(state: ProjectState, groups: LoadPointGroup[], params: Params, apply: boolean) {
  if (params.transaction_id || params.validation_id) throw new Error("Choose either a mapped file or a staged import.");
  const file = params.file as PilePlanImportRequest;
  const preview = await previewPilePlanImportCore({
    fileName: file.fileName, format: file.format, profile: file.profile, options: file.options,
    bytes: Uint8Array.from(file.bytes), loadPoints: state.loadPoints, cpts: state.cpts,
    availablePileConfigurations: getAvailablePileConfigurationCatalog(state.pileOptionsByLoadPointId),
  });
  if (!apply) return { preview };
  if (!preview.canApply || preview.matching?.complete === false) throw new Error("Resolve the plan import preview before applying.");
  if ((preview.summary.skippedRows || preview.summary.conflicts) && !params.allow_partial_import) {
    throw new Error("partial_import_requires_acceptance");
  }
  await validatePlanAssignments(state, preview.patch, () => groups);
  return { preview, next: applyPilePlanImportAsNewPlan(state, preview.patch, pilePlanNameFromFileName(file.fileName)) };
}
