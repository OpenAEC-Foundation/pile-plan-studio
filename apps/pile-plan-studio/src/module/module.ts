import { drivingStatus, caps, drawingSettings, freshPlan, numberPiles } from "./edits.ts";
import commands from "./commands.json" with { type: "json" };
import type { Params } from "../openaec-kit/session.ts";
import { projectOpenFilter } from "../domain/project/projectDestination.ts";
import { newId } from "../openaec-kit/ids.ts";
import { blank, inspect, read } from "./document.ts";
import { finishImport, snapshot } from "./analysis.ts";
import { exportPlan, preview } from "./outputs.ts";
import { optimize } from "./optimization.ts";
import { writeProjectDocumentCore } from "../core/projectCoreClient.ts";
import { sourceImportRequirements, pilePlanImportRequirements } from "../core/importRequirementsClient.ts";
import type { ProjectState } from "../domain/project/projectState.ts";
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
let fresh = false;
let currentOptimization: McpSnapshot["currentOptimization"];
let groups: McpSnapshot["groups"]["groups"] = [];

export const getProject = () => project;
export const getMarker = () => marker;
const encode = (state: ProjectState) => writeProjectDocumentCore(projectDraftFromState(state));

async function replace(state: ProjectState) {
  const text = await encode(state);
  fresh = false;
  serialized = text;
  project = state;
  marker = { project_instance_id: newId(), project_revision: 0 };
  currentOptimization = undefined;
  staged = importView = undefined;
  sources.dispose();
  plans.dispose();
  sources = sourceSession();
  plans = planSession();
}

export async function create() { await replace(await blank()); fresh = true; }

function checkKind(kind: string) {
  if (!projectOpenFilter.extensions.includes(kind)) throw new Error("Choose an IFCX or IFCPP project.");
}
export async function open(text: string, kind: string) {
  checkKind(kind);
  await replace(await read(text));
}
export function write(kind: string) {
  checkKind(kind);
  return serialized;
}

export async function commit(state: ProjectState) {
  const before = project;
  const text = await encode(state);
  if (before !== project) throw new Error("The project changed. Read it again before editing.");
  if (text === serialized) return;
  fresh = false;
  serialized = text;
  project = state;
  marker = { ...marker, project_revision: marker.project_revision + 1 };
  currentOptimization = undefined;
}

const access = { currentState: getProject, currentMarker: getMarker, canEdit: () => true };
let staged: ProjectState | undefined;
let importView: ProjectState | undefined;
function sourceSession() {
  return createSourceImportSession(createSourceImportOperations({
    ...access, requirements: sourceImportRequirements, defaultPlanName: () => "Base plan",
    // Import into a new document only. Never replace the identity of an open file.
    isDirty: () => !fresh,
    personalCostDefault: () => null, builtInCostDefault: { schema_version: 2, items: [] },
    installRefresh: state => { staged = state; },
    installNewProject: state => { staged = state; },
  }), true);
}
function planSession() {
  return createPilePlanImportSession(createPilePlanImportOperations({
    ...access, requirements: pilePlanImportRequirements, currentGroups: () => groups,
    // The import checks its staged result before publishing the transaction.
    currentState: () => staged ?? importView ?? project,
    commit: update => { staged = update(project); },
  }), true);
}
let sources = sourceSession();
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
  if (id === "plan.create") {
    await commit(await freshPlan(view));
    return { plan_id: project.activePilePlanId, ...marker };
  }
  if (id.startsWith("export.")) return exportPlan(view.state, id.slice(7), params);
  if (!command.operation) throw new Error(`The session handles ${id}.`);
  const args = "expected_project_instance_id" in command.params.properties ? {
    expected_project_instance_id: marker.project_instance_id, expected_project_revision: marker.project_revision, ...params,
  } : params;
  groups = view.groups.groups;
  importView = id === "planImport.validate" ? view.state : undefined;
  staged = undefined;
  const answer = await routePileTool(view, command.operation, args, async (input, name, values) => {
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
  }, (_, name, values) => sources.call(name, values, marker), undefined,
  (_, name, values) => plans.call(name, values, marker));
  if (staged) {
    if (!view.isCurrent()) throw new Error("The project changed during the command.");
    await commit(id === "source.apply" ? await finishImport(staged, marker) : staged);
  }
  staged = importView = undefined;
  return { ...answer.data, ...marker };
}
