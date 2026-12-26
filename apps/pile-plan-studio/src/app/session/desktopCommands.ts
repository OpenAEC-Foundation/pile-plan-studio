import { cancelManualCptSelection } from "../../domain/cpt-selection/cptSettingsModel.ts";
import { finishPendingFields } from "./sessionShortcuts.ts";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { startAgent } from "../../openaec-kit/agent.ts";
import {
  execute, getState, mayClose, onCommand, runCommand, startSession, subscribe,
  type About, type Command, type State, type Params,
} from "../../openaec-kit/session.ts";
import commands from "../../module/commands.json" with { type: "json" };
import * as module from "../../module/module.ts";
import type { ProjectState } from "../../domain/project/projectState.ts";
import { prepareOptimizationStart, requireMatchingRunId } from "../mcp/optimizationControls.ts";
import { readPlanAssessment } from "../mcp/planAssessments.ts";
import type { ProjectMcpSessionDependencies } from "../mcp/projectSession.ts";

type Screen = Pick<ProjectMcpSessionDependencies, "currentState" | "derivedState" | "optimization" | "defaultTimeLimit"> & {
  focus: (ids: number[], fit?: number[]) => void;
  publish: (state: ProjectState, file: State, replaced: boolean) => void;
  mayDrop: () => Promise<boolean>;
  say: (message: string, wrong: boolean, about?: About) => void;
};

// Only the screen's own Save may consume its unfinished draft. Remote
// batches still meet the normal editing_in_progress guard.
const draftSubmissions = new WeakSet<object>();
export async function submitCptSelection(changes: readonly unknown[]) {
  draftSubmissions.add(changes);
  const marker = module.getMarker();
  await execute("cpt.selectBatch", {
    changes, expected_project_instance_id: marker.project_instance_id, expected_project_revision: marker.project_revision,
  });
}

// Only internal work, such as publishing a completed solver run, can pass
// an updater. Never expose raw project replacement to a remote caller.
const panelEdit: Command = {
  id: "editor.commit", description: "Commit a pending panel edit.", changes: true, needsApp: false,
  params: { type: "object", properties: { apply: {} }, required: ["apply"], additionalProperties: false },
};
export function commitPanel(apply: (current: ProjectState) => ProjectState, typing: boolean) {
  runCommand(typing ? "editor.type" : "editor.commit", { apply });
}

export async function connectScreen(screen: Screen) {
  await startSession({
    before: finishPendingFields,
    commands: [...commands as Command[], panelEdit, { ...panelEdit, id: "editor.type", typing: true }],
    module: { ...module, async run(id: string, params: Params) {
      if (id === "editor.commit" || id === "editor.type") {
        if (typeof params.apply !== "function") throw new Error("A local panel edit is required.");
        return module.commit(params.apply(screen.currentState()));
      }
      const state = screen.currentState();
      module.attachRuntime(id === "cpt.selectBatch" && draftSubmissions.has(params.changes as object)
        ? cancelManualCptSelection(state) : state);
      return module.run(id, params);
    } },
    kinds: ["ifcx"], name: () => module.getProject().name,
    mayDrop: screen.mayDrop, say: screen.say,
  });
  let instance = module.getMarker().project_instance_id;
  let shown = module.getProject();
  const stop = (params: Params, discard: boolean) => {
    const search = screen.optimization();
    requireMatchingRunId(params.run_id, search.getCurrentRunId());
    const accepted = discard ? search.cancelRun(String(params.run_id)) : search.stopRun(String(params.run_id));
    if (!accepted) throw new Error("The search has already finished.");
    return { status: "stopping" };
  };
  const ends = [
    subscribe(() => {
      const current = module.getMarker().project_instance_id;
      const replaced = current !== instance;
      instance = current;
      const next = module.getProject();
      // Saving must not reset selection, viewport or a pending preview.
      const state = shown === next ? screen.currentState() : next;
      shown = next;
      screen.publish(state, getState(), replaced);
    }),
    onCommand("view.focus", params => {
      const current = screen.currentState();
      const ids = params.load_point_ids as number[];
      const fit = params.fit as number[] | undefined;
      const known = new Set(current.loadPoints.map(point => point.id));
      if ([...ids, ...(fit ?? [])].some(id => !known.has(id))) throw new Error("Unknown load point.");
      if (current.cptSelectionEditDraft || current.loadPointLockDraft) throw new Error("Finish editing first.");
      screen.focus(ids, fit);
      return { load_point_ids: ids };
    }),
    onCommand("optimization.start", async (params) => {
      // Window handlers run outside the session queue. Wait for settings
      // committed by the field that lost focus when Start was clicked.
      await execute("document.inspect");
      const marker = module.getMarker();
      if ((params.expected_project_instance_id !== undefined && params.expected_project_instance_id !== marker.project_instance_id)
        || (params.expected_project_revision !== undefined && params.expected_project_revision !== marker.project_revision)) {
        throw new Error("The project changed. Inspect it again.");
      }
      const options = prepareOptimizationStart({ state: screen.currentState(), marker, ...screen.derivedState() },
        params, screen.defaultTimeLimit());
      const run = screen.optimization().startWithOptions(options);
      return { run_id: run.runId, destination_plan_id: run.destinationPlanId, status: "running" };
    }),
    onCommand("optimization.status", async params => (await readPlanAssessment({
      state: screen.currentState(), marker: module.getMarker(), ...screen.derivedState(),
    }, "pile_get_current_optimization", params)).data),
    onCommand("optimization.stop", params => stop(params, false)),
    onCommand("optimization.cancel", params => stop(params, true)),
    await getCurrentWindow().onCloseRequested(async event => {
      if (!(await mayClose())) event.preventDefault();
    }),
    await startAgent(),
  ];
  return () => ends.forEach(end => end());
}
