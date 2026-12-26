import {
  assessLoadPointGroupAssignmentsCore, assessTechnicalAssignmentCore, calculatePileCostCore,
  calculatePileOptionAnalysisCore, deriveLoadPointGroupsCore,
} from "../core/coreClient.ts";
import type { ProjectState } from "../domain/project/projectState.ts";
import type { McpSnapshot } from "../app/mcp/protocol.ts";
import type { ProjectMarkerValue } from "../app/mcp/projectMarker.ts";

export async function snapshot(state: ProjectState, marker: ProjectMarkerValue, id: string): Promise<McpSnapshot> {
  const groups = await deriveLoadPointGroupsCore(state.loadPoints, state.loadPointGroupingSettings);
  const result: McpSnapshot = {
    state, marker, groups: { ...groups, pending: false, error: null },
    calculateCost: calculatePileCostCore, assessGroupAssignments: assessLoadPointGroupAssignmentsCore,
  };
  if (!id.startsWith("export.") && !["plan.create", "project.overview", "loadPoint.get", "pile.options", "project.assess",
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
