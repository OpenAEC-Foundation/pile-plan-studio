import { drivingRecords, previewDriving } from "./driving.ts";
import type { ProjectPileDriving } from "../core/pileDrivingCoreClient.ts";
import { preparePileCostCatalogDefaultEdit } from "../app/project/projectEditOperations.ts";
import { drivingStatus, caps, drawingSettings, freshPlan, numberPiles } from "./edits.ts";
import commands from "./commands.json" with { type: "json" };
import { host } from "../openaec-kit/host.ts";
import { getCostImportDefault, normalizeUserSettings } from "../domain/settings/userSettings.ts";
import type { Params } from "../openaec-kit/session.ts";
import { projectOpenFilter, projectSaveFilter } from "../domain/project/projectDestination.ts";
import { newId } from "../openaec-kit/ids.ts";
import { blank, inspect, read } from "./document.ts";
import { prepareProjectText, projectText } from "../app/project/projectBytes.ts";
import { chooseProjectAdvice } from "../app/project/adviceChoice.ts";
import { finishImport, snapshot } from "./analysis.ts";
import { exportPlan, preview } from "./outputs.ts";
import { mappedPlan, mappedSources } from "./imports.ts";
import { previewLoadPointGroupEditCore } from "../core/pilePlanCoreClient.ts";
import { reconcileLocationsCore, inspectPileTableCore } from "../core/exportRevisionCoreClient.ts";
import type { LocationMatchingRequest, RevisionSource } from "../core/exportRevisionContract.ts";
import type { LoadPointGroupEditAction } from "../core/loadPointGroupContract.ts";
import { optimize } from "./optimization.ts";
import { writeProjectDocumentCore } from "../core/projectCoreClient.ts";
import { sourceImportRequirements, pilePlanImportRequirements } from "../core/importRequirementsClient.ts";
import { analysisInvalidation, captureProjectContent } from "../domain/project/projectContent.ts";
import { applyAnalysisInvalidation } from "../domain/project/history/projectHistoryReducer.ts";
import type { PileCostSettings } from "../core/projectTypes.ts";
import { createInitialProjectState, type ProjectState } from "../domain/project/projectState.ts";
import { projectDraftFromState, projectStateSignature } from "../app/project/projectLifecycleController.ts";
import { routePileTool, type McpSnapshot } from "../app/mcp/protocol.ts";
import { prepareMcpWrite } from "../app/mcp/writeModel.ts";
import { createSourceImportOperations } from "../app/mcp/sourceImportOperations.ts";
import { createSourceImportSession } from "../app/mcp/sourceImportSession.ts";
import { createPilePlanImportOperations } from "../app/mcp/pilePlanImportOperations.ts";
import { createPilePlanImportSession } from "../app/mcp/pilePlanImportSession.ts";

// These attributes hold independent fields. Keep concurrent edits to different
// fields, but keep correlated engineering inputs and solver results atomic.
export const separate = ["openaec::project::metadata", "openaec::opps::planView"];

let project: ProjectState;
let marker = { project_instance_id: "", project_revision: 0 };
let serialized: string;
// Both shared sessions request the source-format baseline once during open,
// before asking for the IFCX undo snapshot. A legacy source is never a destination.
let openingKind: string | undefined;
// A newDocument command runs between create() and the session's first
// snapshot. A blank project that already has a snapshot is an existing document.
let initializing = false;
let currentOptimization: McpSnapshot["currentOptimization"];
let groups: McpSnapshot["groups"]["groups"] = [];

export const getProject = () => project;
export const getMarker = () => marker;
const encode = (state: ProjectState) => writeProjectDocumentCore(projectDraftFromState(state));

async function replace(state: ProjectState) {
  const text = await encode(state);
  initializing = false;
  openingKind = undefined;
  serialized = text;
  project = state;
  marker = { project_instance_id: newId(), project_revision: 0 };
  currentOptimization = undefined;
  staged = importView = undefined;
  sources.resetDocument(marker);
  plans.dispose();
  plans = planSession();
}

export async function create() { await replace(await blank()); initializing = true; }

function checkKind(kind: string) {
  if (!projectOpenFilter.extensions.includes(kind)) throw new Error("Choose an IFCX, IFCGEO or IFCPP project.");
}
// The session gives a file that is not text as a data URL. A document with a file of its own
// is saved into that file, and this application cannot write a section package.
const BINARY = "data:;base64,";
/** The file is a section package: open it with `project.openPackage`. */
export class ProjectPackageError extends Error {}
export async function open(text: string, kind: string) {
  checkKind(kind);
  if (text.startsWith(BINARY + "UEsDB")) {
    throw new ProjectPackageError("This is an IFCX section package. project.openPackage opens it as a new JSON project; the package stays as it is.");
  }
  if (text.startsWith(BINARY)) throw new Error("This file is not a project: it is not UTF-8 text and not an IFCX section package.");
  await replace(await read(text));
  openingKind = kind;
}
export function write(kind: string) {
  initializing = false;
  const baseline = kind === openingKind;
  openingKind = undefined;
  if (!baseline && !projectSaveFilter.extensions.includes(kind)) {
    throw new Error("The imported file is read-only. Use Save As with a new IFCX path.");
  }
  return serialized;
}

export async function commit(state: ProjectState) {
  const before = project;
  const text = await encode(state);
  if (before !== project) throw new Error("The project changed. Read it again before editing.");
  if (text === serialized) return;
  initializing = false;
  openingKind = undefined;
  serialized = text;
  // A command bypasses the screen's history reducer. Use the same input
  // comparison as undo and redo before publishing any cached analysis.
  const scope = analysisInvalidation(captureProjectContent(before), captureProjectContent(state));
  project = applyAnalysisInvalidation(state, scope);
  marker = { ...marker, project_revision: marker.project_revision + 1 };
  currentOptimization = undefined;
}

const access = { currentState: getProject, currentMarker: getMarker, canEdit: () => true };
let staged: ProjectState | undefined;
let importView: ProjectState | undefined;
let desktopCosts: { builtIn: PileCostSettings; personal: () => PileCostSettings | null } | undefined;
export function setImportCosts(costs: typeof desktopCosts) {
  desktopCosts = costs;
}

// The desktop already loaded the bundled project. A headless import reads
// the same catalogue only when creating a project from source tables.
async function builtInCosts() {
  if (desktopCosts) return desktopCosts.builtIn;
  const sample = await import("../../../../sample_project/sample_project.ifcx?raw");
  return (await read(sample.default)).pileCostSettings;
}

async function personalCosts() {
  if (desktopCosts) return desktopCosts.personal();
  const defaults = await host.call("pile_cost_defaults", {});
  return getCostImportDefault(normalizeUserSettings({ defaults }));
}

function sourceOperations(planName = "Base plan") {
  return createSourceImportOperations({
    ...access, requirements: sourceImportRequirements, defaultPlanName: () => planName,
    // Import into a new document only. Never replace the identity of an open file.
    isDirty: () => !initializing,
    personalCostDefault: personalCosts, builtInCostDefault: builtInCosts,
    installRefresh: state => { staged = state; },
    installNewProject: state => { staged = state; },
  });
}
function planSession() {
  return createPilePlanImportSession(createPilePlanImportOperations({
    ...access, requirements: pilePlanImportRequirements, currentGroups: () => groups,
    // The import checks its staged result before publishing the transaction.
    currentState: () => staged ?? importView ?? project,
    commit: update => { staged = update(project); },
  }), true);
}
const sources = createSourceImportSession(sourceOperations(), true);
let plans = planSession();

// Derived results, selections and unfinished panel drafts belong to the window.
// Only accept those from the same saved content.
export function attachRuntime(state: ProjectState) {
  if (state !== project && projectStateSignature(state) === projectStateSignature(project)) project = state;
}

export async function run(id: string, params: Params) {
  if (id === "document.inspect") return { ...inspect(project), ...marker };
  if (id === "document.preview") return preview(project);
  const command = commands.find(entry => entry.id === id);
  if (!command) throw new Error(`Unknown command ${id}.`);
  if ((id.startsWith("export.") || id === "source.apply" || id === "planImport.apply")
    && ((params.expected_project_instance_id !== undefined && params.expected_project_instance_id !== marker.project_instance_id)
      || (params.expected_project_revision !== undefined && params.expected_project_revision !== marker.project_revision))) {
    throw new Error("The project changed. Review the preview again.");
  }
  if (id === "project.sample") {
    const sample = await import("../../../../sample_project/sample_project.ifcx?raw");
    await commit(await read(sample.default));
    return { name: project.name, ...marker };
  }
  if (id === "project.openPackage") {
    const path = String(params.path);
    const { contents, layers } = await projectText(await host.readBytes(path));
    await commit(await prepareProjectText(contents, layers, path));
    return { name: project.name, layers: layers ?? [], ...marker };
  }
  if (id === "advice.choose") {
    await commit(await chooseProjectAdvice(project, params.advice as string[]));
    return { open_report: project.fileSchema?.report, ...marker };
  }
  if (id === "group.preview") {
    return previewLoadPointGroupEditCore({ loadPoints: project.loadPoints, settings: project.loadPointGroupingSettings,
      selectedLoadPointIds: params.load_point_ids as number[], action: params.action as LoadPointGroupEditAction });
  }
  if (id === "location.match") return reconcileLocationsCore(params.request as LocationMatchingRequest);
  if (id === "export.inspect") return inspectPileTableCore(params.source as RevisionSource);
  if (["source.create", "source.apply", "planImport.validate", "planImport.apply"].includes(id)
    && !params.transaction_id && !params.sources && !params.file) {
    throw new Error("Provide mapped files or a staged import transaction.");
  }
  if (["source.create", "source.apply", "source.preview", "source.match"].includes(id) && params.sources) {
    const result = await mappedSources(id, params, serialized);
    if (!result.outcome) return result.answer;
    const creating = id === "source.create";
    if (creating) {
      await sourceOperations(params.plan_name as string | undefined).apply({
        mode: "new_project", validated: { outcome: result.outcome }, marker,
      });
      if (!staged) throw new Error("The new project was not initialized.");
      await commit(await finishImport(staged, marker));
      staged = undefined;
    } else {
      await commit(createInitialProjectState(result.outcome.project, { initializeDefaultPiles: false }, result.outcome.keys));
    }
    return result.answer;
  }
  if (id === "cost.load") {
    const prepared = await preparePileCostCatalogDefaultEdit(project, { schema_version: 2, items: params.items as PileCostSettings["items"] });
    if (prepared.changed) await commit(prepared.update(project));
    return { ...marker };
  }
  if (id === "driving.update") {
    await commit(drivingRecords(project, params.records as ProjectPileDriving | null));
    return { ...marker };
  }
  if (id === "driving.status") {
    await commit(drivingStatus(project, params));
    return { ...marker };
  }
  if (id === "drawing.update") {
    await commit(drawingSettings(project, params));
    return { ...marker };
  }
  if (id === "cap.edit" || id === "cap.reset") {
    const { next, plan } = await caps(project, params, id === "cap.reset");
    await commit(next);
    return plan;
  }
  if (id === "pile.number") {
    const { next, preview } = await numberPiles(project, params);
    await commit(next);
    return preview;
  }
  const before = project;
  const view = await snapshot(before, marker, id);
  view.isCurrent = () => before === project;
  view.currentOptimization = currentOptimization;
  if ((id === "planImport.validate" || id === "planImport.apply") && params.file) {
    const result = await mappedPlan(view.state, view.groups.groups, params, id === "planImport.apply");
    if (!result.next) return result.preview;
    await commit(result.next);
    return { plan_id: project.activePilePlanId, ...marker };
  }
  if (id === "driving.preview") return previewDriving(view.state);
  if (id === "plan.create") {
    await commit(await freshPlan(view));
    return { plan_id: project.activePilePlanId, ...marker };
  }
  if (id.startsWith("export.")) return exportPlan(view.state, id.slice(7), params);
  const operation = id === "source.create" ? "pile_apply_source_import" : command.operation;
  if (!operation) throw new Error(`The session handles ${id}.`);
  const stagedImport = id === "source.apply" || id === "planImport.apply";
  const args = stagedImport ? Object.fromEntries(Object.entries(params).filter(([key]) => !key.startsWith("expected_project_")))
    : "expected_project_instance_id" in command.params.properties ? {
    expected_project_instance_id: marker.project_instance_id, expected_project_revision: marker.project_revision, ...params,
  } : params;
  groups = view.groups.groups;
  importView = id === "planImport.validate" ? view.state : undefined;
  staged = undefined;
  const answer = await routePileTool(view, operation, args, async (input, name, values) => {
    const prepared = await prepareMcpWrite(input, name, values, { language: "en" });
    if (prepared.changed) staged = prepared.update(before);
    return { ...marker, data: prepared.data };
  }, async (input, name, values) => {
    if (name !== "pile_start_optimization") throw new Error("Only a running search in the app can be stopped.");
    const result = await optimize(input, values);
    if (!view.isCurrent!()) throw new Error("The project changed during optimization.");
    if (result.next !== before) await commit(result.next);
    currentOptimization = result.current;
    return { ...marker, data: result.data };
  }, (_, name, values) => sources.call(name, values, marker, id === "source.create" ? "new_project" : "refresh"), undefined,
  (_, name, values) => plans.call(name, values, marker));
  if (staged) {
    if (!view.isCurrent()) throw new Error("The project changed during the command.");
    await commit(operation === "pile_apply_source_import" ? await finishImport(staged, marker) : staged);
  }
  staged = importView = undefined;
  return { ...answer.data, ...marker };
}
