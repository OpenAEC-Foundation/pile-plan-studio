import {requestImportPreview} from "./importPreviewWorkerClient.ts";
import { writeProjectDocumentInWorker } from "./projectDocumentWriterClient.ts";
import { fromCoreProjectImportPreview, sourceImportErrorFromUnknown, type CoreProjectImportPreview, type ProjectImportPreview } from "./adviceImportContract.ts";
import initWasm, {
  import_project_from_files,
  preview_import_file,
  preview_project_import_files,
  read_project_document,
  read_project_document_with_advice,
  read_project_package,
  merge_project_document,
  refresh_project_from_files,
  write_project_document,
} from "./wasm/pile-plan-wasm/pile_plan_wasm.js";
import { toWasmNumberKeyedRecord } from "./coreSerialization.ts";
import type { IfcppProject } from "./projectFile.ts";
import type {LocationDecisions} from "./exportRevisionContract.ts";
import {
  fromCoreImportSourcePreview,
  toCoreImportSource,
  type ImportSourceInput,
  type ImportSourcePreview,
} from "./coreImportContract.ts";
import {
  ProjectDocumentReadError,
  projectDocumentErrorFromUnknown,
  projectDocumentOutcomeFromCore,
  toBrowserProjectDocumentDraft,
  toDesktopProjectDocumentDraft,
  type CoreValidatedProjectDocument,
  type ProjectDocumentDraft,
  type ProjectDocumentOutcome,
} from "./projectDocumentContract.ts";
import { initializeWasm, invokeDesktop, isTauriRuntime } from "./coreTransport.ts";

async function ensureWasm(): Promise<void> {
  return initializeWasm(initWasm);
}

export async function importProjectFromFilesCore(input: {
  projectName: string;
  pileHeadLevelM: number;
  currencyCode: string;
  sources: ImportSourceInput[];
}): Promise<Extract<ProjectDocumentOutcome, { status: "valid" }>> {
  try {
  const request = {
    project_name: input.projectName,
    pile_head_level_m: input.pileHeadLevelM,
    currency_code: input.currencyCode,
    sources: input.sources.map(toCoreImportSource),
  };
  if (!isTauriRuntime()) {
    await ensureWasm();
    return validProjectDocumentFromCore(
      import_project_from_files(request) as CoreValidatedProjectDocument,
    );
  }
  return validProjectDocumentFromCore(
    await invokeDesktop<CoreValidatedProjectDocument>("import_project_from_files", { request }),
  );
  } catch (error) { throw sourceImportErrorFromUnknown(error) ?? error; }
}

export async function refreshProjectFromFilesCore(input: {
  currentProject: IfcppProject;
  sources: ImportSourceInput[];
  locationDecisions?: LocationDecisions;
}): Promise<Extract<ProjectDocumentOutcome, { status: "valid" }>> {
  try {
  const sources = input.sources.map(toCoreImportSource);
  if (!isTauriRuntime()) {
    await ensureWasm();
    return validProjectDocumentFromCore(
      refresh_project_from_files({
        current_project: toWasmIfcppProject(input.currentProject),
        sources,
        location_decisions: input.locationDecisions,
      }) as CoreValidatedProjectDocument,
    );
  }
  return validProjectDocumentFromCore(
    await invokeDesktop<CoreValidatedProjectDocument>("refresh_project_from_files", {
      request: { current_project: input.currentProject, sources, location_decisions: input.locationDecisions },
    }),
  );
  } catch (error) { throw sourceImportErrorFromUnknown(error) ?? error; }
}

export function readProjectDocumentCore(contents: string): Promise<ProjectDocumentOutcome> {
  return readOutcome(async () => {
    if (isTauriRuntime()) return invokeDesktop("read_project_document", { request: { contents } });
    await ensureWasm();
    return read_project_document({ contents });
  });
}

/** Read a shared project with the foundation advices that the user chose from it, by path. */
export function readProjectWithAdviceCore(contents: string, advice: string[]): Promise<ProjectDocumentOutcome> {
  const request = { contents, advice };
  return readOutcome(async () => {
    if (isTauriRuntime()) return invokeDesktop("read_project_document_with_advice", { request });
    await ensureWasm();
    return read_project_document_with_advice(request);
  });
}

/** The bytes of an IFCX section package as the text of one project. */
export async function readProjectPackageCore(bytes: Uint8Array): Promise<{ text: string; layers: string[] }> {
  try {
    if (isTauriRuntime()) return await invokeDesktop("read_project_package", { data_base64: toBase64(bytes) });
    await ensureWasm();
    return read_project_package(bytes);
  } catch (error) {
    const projectError = projectDocumentErrorFromUnknown(error);
    throw projectError ? new ProjectDocumentReadError(projectError) : error;
  }
}

function toBase64(bytes: Uint8Array): string {
  let text = "";
  for (let start = 0; start < bytes.length; start += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  }
  return btoa(text);
}

async function readOutcome(read: () => Promise<unknown>): Promise<ProjectDocumentOutcome> {
  try {
    return projectDocumentOutcomeFromCore({ status: "valid", ...await read() as CoreValidatedProjectDocument });
  } catch (error) {
    const projectError = projectDocumentErrorFromUnknown(error);
    if (!projectError) throw error;
    return { status: "invalid", error: projectError };
  }
}

export async function mergeProjectDocumentCore(opened: string, current: string, edited: string): Promise<string> {
  if (opened === current) return edited;
  await ensureWasm();
  return merge_project_document(opened, current, edited);
}

export async function writeProjectDocumentCore(draft: ProjectDocumentDraft): Promise<string> {
  try {
    if (!isTauriRuntime()) {
      if (typeof Worker !== "undefined") return await writeProjectDocumentInWorker(draft);
      await ensureWasm();
      return write_project_document({ draft: toBrowserProjectDocumentDraft(draft) });
    }
    return await invokeDesktop<string>("write_project_document", {
      request: { draft: toDesktopProjectDocumentDraft(draft) },
    });
  } catch (error) {
    const projectError = projectDocumentErrorFromUnknown(error);
    if (!projectError) throw error;
    throw projectError;
  }
}

export async function previewImportSourceCore(source: ImportSourceInput): Promise<ImportSourcePreview> {
  const request = { source: toCoreImportSource(source) };
  if (!isTauriRuntime()) {
    if(typeof Worker!=="undefined")return fromCoreImportSourcePreview(await requestImportPreview("source",request));
    await ensureWasm();
    return fromCoreImportSourcePreview(preview_import_file(request));
  }
  return fromCoreImportSourcePreview(await invokeDesktop("preview_import_file", { request }));
}

function validProjectDocumentFromCore(
  result: CoreValidatedProjectDocument,
): Extract<ProjectDocumentOutcome, { status: "valid" }> {
  const outcome = projectDocumentOutcomeFromCore({ status: "valid", ...result });
  if (outcome.status !== "valid") {
    throw new Error("A validated project unexpectedly produced an invalid document outcome.");
  }
  return outcome;
}

export function toWasmIfcppProject(project: IfcppProject) {
  const userState = project.schema_version >= 2
    ? {
        pile_plans: (project.user_state.pile_plans ?? []).map((plan) => ({
          ...plan,
          selected_piles: toWasmNumberKeyedRecord(plan.selected_piles),
          revit_marks_by_load_point: toWasmNumberKeyedRecord(plan.revit_marks_by_load_point ?? {}),
          optimization_unassigned: toWasmNumberKeyedRecord(plan.optimization_unassigned ?? {}),
        })),
        active_pile_plan_id: project.user_state.active_pile_plan_id,
        manual_cpt_selections: toWasmNumberKeyedRecord(project.user_state.manual_cpt_selections),
      }
    : {
        selected_piles: toWasmNumberKeyedRecord(project.user_state.selected_piles ?? {}),
        manual_cpt_selections: toWasmNumberKeyedRecord(project.user_state.manual_cpt_selections),
      };

  return {
    ...project,
    settings: {
      ...project.settings,
      cpt_selection_by_load_point: toWasmNumberKeyedRecord(
        project.settings.cpt_selection_by_load_point,
      ),
    },
    user_state: userState,
  };
}

export async function previewProjectImportCore(input: {sources: ImportSourceInput[];currentProject: IfcppProject | null}): Promise<ProjectImportPreview> {
    const request={sources:input.sources.map(toCoreImportSource),current_project:input.currentProject ? (isTauriRuntime() ? input.currentProject : toWasmIfcppProject(input.currentProject)) : null};
    if (!isTauriRuntime()) {if(typeof Worker!=="undefined")return fromCoreProjectImportPreview(await requestImportPreview<CoreProjectImportPreview>("project",request));await ensureWasm();return fromCoreProjectImportPreview(preview_project_import_files(request) as CoreProjectImportPreview);}
    return fromCoreProjectImportPreview(await invokeDesktop<CoreProjectImportPreview>("preview_project_import_files",{request}));
}
