import {
  chooseDefaultPileOptionsCore, assessLoadPointGroupAssignmentsCore, assessTechnicalAssignmentCore, calculatePileCostCore,
  calculatePileOptionAnalysisCore, deriveLoadPointGroupsCore,
} from "../core/coreClient.ts";
import { mergeDefaultPileChoices } from "../domain/pile-plans/defaultPileChoices.ts";
import type { ProjectState } from "../domain/project/projectState.ts";
import type { McpSnapshot } from "../app/mcp/protocol.ts";
import type { ProjectMarkerValue } from "../app/mcp/projectMarker.ts";

export async function snapshot(state: ProjectState, marker: ProjectMarkerValue, id: string, imported = false): Promise<McpSnapshot> {
  const groups = await deriveLoadPointGroupsCore(state.loadPoints, state.loadPointGroupingSettings);
  const result: McpSnapshot = {
    state, marker, groups: { ...groups, pending: false, error: null },
    calculateCost: calculatePileCostCore, assessGroupAssignments: assessLoadPointGroupAssignmentsCore,
  };
  if (!imported && !id.startsWith("export.") && !["planImport.validate", "planImport.apply", "driving.preview", "plan.create", "project.overview", "loadPoint.get", "pile.options", "project.assess",
    "pile.assign", "pile.assignBatch", "optimization.start", "optimization.settings", "plan.configurations"].includes(id)) return result;
  const analysis = await calculatePileOptionAnalysisCore({
    loadPoints: state.loadPoints, cpts: state.cpts, bearingCapacities: state.bearingCapacities,
    globalSettings: state.globalCptSelectionSettings, settingsByLoadPoint: state.cptSelectionSettingsByLoadPoint,
    manualCptIdsByLoadPoint: state.manualCptIdsByLoadPoint, groupingSettings: state.loadPointGroupingSettings,
    includeCptFrdRows: false,
  });
  result.state = { ...state, ...analysis, cptFrdRowsByCptId: analysis.cptFrdRowsByCptId ?? new Map() };
  result.analysisReady = true;
  if (id === "project.assess") {
    const assessment = await assessTechnicalAssignmentCore({ groups: groups.groups, optionsByLoadPoint: analysis.pileOptionsByLoadPointId });
    const plan = state.pilePlans.find(p => p.id === state.activePilePlanId)!;
    const conflicts = await assessLoadPointGroupAssignmentsCore({
      groups: groups.groups, assignments: state.selectedPileConfigurationsByLoadPoint, lockedLoadPointIds: plan.lockedLoadPointIds,
    });
    result.technicalAssignment = { status: assessment.availability === "available" ? "ready" : "unavailable",
      assessment, issuesByLoadPointId: new Map(), error: null };
    result.groupAssignmentAssessment = { conflicts, conflictsByLoadPointId: new Map(), pending: false, error: null };
  }
  return result;
}

// Settle the automatic choices before publishing the import, including in a
// session without React effects. Keep explicit choices from a refresh.
export async function finishImport(project: ProjectState, marker: ProjectMarkerValue) {
  if (!project.defaultPileSelectionPending) return project;
  const { state, groups } = await snapshot(project, marker, "source.apply", true);
  const choices = await chooseDefaultPileOptionsCore({
    groups: groups.groups, optionsByLoadPointId: state.pileOptionsByLoadPointId,
    pileHeadLevelM: state.pileHeadLevelM ?? 0, costSettings: state.pileCostSettings,
  });
  return { ...state, defaultPileSelectionPending: false,
    selectedPileConfigurationsByLoadPoint: mergeDefaultPileChoices(state.selectedPileConfigurationsByLoadPoint, choices) };
}
