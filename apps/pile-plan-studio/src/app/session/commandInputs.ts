import type { ProjectMarkerValue } from "../mcp/projectMarker.ts";
import type { ImportSourceInput } from "../../core/coreImportContract.ts";
import type { PilePlanImportRequest } from "../../core/pilePlanImportContract.ts";
import type { RevitRevisionInput } from "../../core/exportRevisionContract.ts";

// Keep binary input and column choices together. Only the module supplies the
// current project's load points, plan, assignments and calculated options.
export const mappedFiles = (sources: ImportSourceInput[]) =>
  sources.map(file => ({ ...file, bytes: Array.from(file.bytes) }));

export function mappedPlanFile({ fileName, format, profile, options, bytes }: PilePlanImportRequest) {
  return { fileName, format, profile, options, bytes: Array.from(bytes) };
}
export function reviewedProject({ project_instance_id, project_revision }: ProjectMarkerValue) {
  return { expected_project_instance_id: project_instance_id, expected_project_revision: project_revision };
}

export type PlanFile = { file: ReturnType<typeof mappedPlanFile> } & ReturnType<typeof reviewedProject>;

export function revisionParams({ newPlan, ...revision }: RevitRevisionInput) {
  return { revision, size_format: newPlan.pileSizeFormat };
}
