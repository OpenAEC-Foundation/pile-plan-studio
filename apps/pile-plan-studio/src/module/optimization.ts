import { ilpCandidateCatalog, ilpCandidates } from "../domain/pile-plans/ilp-optimization/ilpCandidates.ts";
import { createIlpPlanRun, completeIlpPlanRun } from "../domain/pile-plans/ilp-optimization/ilpPlanRun.ts";
import { projectDraftFromState } from "../app/project/projectLifecycleController.ts";
import { resolveOptimizationRunOptions, type OptimizationStartOptions } from "../app/optimization/optimizationRunOptions.ts";
import { prepareOptimizationStart } from "../app/mcp/optimizationControls.ts";
import type { McpSnapshot } from "../app/mcp/protocol.ts";
import type { ProjectState } from "../domain/project/projectState.ts";
import type { LoadPointGroup } from "../core/loadPointGroupContract.ts";
import { invokeDesktop } from "../core/coreTransport.ts";
import { toDesktopIlpOptimizationRequest, ilpOptimizationOutcomeFromCore } from "../core/ilpOptimizationContract.ts";
import { newId } from "../openaec-kit/ids.ts";

export function prepareRun(state: ProjectState, groups: LoadPointGroup[], options: OptimizationStartOptions, language: "nl" | "en") {
  const active = state.pilePlans.find(p => p.id === state.activePilePlanId)!;
  const resolved = resolveOptimizationRunOptions(state, options);
  const candidates = ilpCandidates(state.ilpOptimizationSettings, ilpCandidateCatalog(state.pileOptionsByLoadPointId), active);
  const run = createIlpPlanRun(state, language, options.localOnly, resolved.newPlanName, resolved.createNewPlan,
    resolved.limitScope, resolved.includeBoundaryTransitions);
  const request = { runId: newId(), timeLimitMs: resolved.timeLimitMs, localOnly: options.localOnly, input: {
    pileCapContext: projectDraftFromState(state), loadPoints: state.loadPoints, groups, optionsByLoadPoint: state.pileOptionsByLoadPointId,
    targetLoadPointIds: resolved.targetLoadPointIds, lockedLoadPointIds: active.lockedLoadPointIds,
    currentAssignments: state.selectedPileConfigurationsByLoadPoint, candidateConfigurations: candidates,
    pileHeadLevelM: state.pileHeadLevelM, costSettings: state.pileCostSettings, settings: run.settings,
    limitScope: resolved.limitScope, includeBoundaryTransitions: resolved.includeBoundaryTransitions,
  } };
  return { run, request };
}

export async function optimize(snapshot: McpSnapshot, args: Record<string, unknown>) {
  const { state, groups } = snapshot;
  const options = prepareOptimizationStart(snapshot, args, 600);
  const { request, run } = prepareRun(state, groups.groups, options, "en");
  const outcome = ilpOptimizationOutcomeFromCore(await invokeDesktop("optimize", { request: toDesktopIlpOptimizationRequest(request) }));
  if (outcome.status === "failed") throw new Error(outcome.code);
  return {
    next: outcome.status === "solved" ? completeIlpPlanRun(state, run, outcome, true) : state,
    current: { run, runId: request.runId, valid: true, timeLimitSeconds: options.timeLimitSeconds,
      targetLoadPointIds: request.input.targetLoadPointIds, runState: { running: false, stopping: false, progress: null, outcome } },
    data: { run_id: request.runId, destination_plan_id: run.target.id, ...outcome },
  };
}
