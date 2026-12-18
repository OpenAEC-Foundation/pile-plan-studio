import { it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canonicalProjectForTest, projectTipLevelKeysForTest } from "../../core/projectTestSupport.ts";
import { createInitialProjectState } from "../project/projectState.ts";
import { createManagedProjectState, projectHistoryReducer } from "../project/history/projectHistoryReducer.ts";
import { captureProjectContent, projectDocumentDraftFromContent } from "../project/projectContent.ts";
import { applyPileNumbers, captureNumberingScope } from "./pileNumbering.ts";

function fixture() {
  const project = canonicalProjectForTest(readFileSync("../../sample_project/sample_project.ifcpp", "utf8"));
  const state = createInitialProjectState(project, { initializeDefaultPiles: false }, projectTipLevelKeysForTest(project));
  const plan = state.pilePlans.find(p => p.id === state.activePilePlanId)!;
  const active = { ...plan, revitMarksByLoadPoint: new Map([[state.loadPoints[0].id, "OLD"]]) };
  return createManagedProjectState({ ...state, pilePlans: [active, { ...active, id: "another" }] });
}

it("stores only reviewed numbers on the active plan as one undoable IFCPP edit", () => {
  const initial = fixture();
  const scope = captureNumberingScope(initial.present)!;
  const [a, b] = scope.points;
  const updated = projectHistoryReducer(initial, {
    type: "commit", update: state => applyPileNumbers(state, scope, [
      { id: a.id, before: "OLD", after: null }, { id: b.id, after: "001" },
    ]), action: { kind: "pile-numbers", count: 2, pilePlanName: scope.plan.name },
  });
  assert.equal(updated.history.past.length, 1);
  assert.equal(scope.plan.revitMarksByLoadPoint?.get(a.id), "OLD");
  assert.equal(initial.present.pilePlans[1], updated.present.pilePlans[1]);
  assert.equal(initial.present.selectedPileConfigurationsByLoadPoint, updated.present.selectedPileConfigurationsByLoadPoint);
  const draft = projectDocumentDraftFromContent(captureProjectContent(updated.present), scope.plan.id);
  assert.deepEqual(draft.user_state.pile_plans[0].revit_marks_by_load_point, { [b.id]: "001" });
  const undone = projectHistoryReducer(updated, { type: "undo" });
  assert.equal(undone.present.pilePlans[0], scope.plan);
  assert.equal(projectHistoryReducer(undone, { type: "redo" }).present.pilePlans[0], updated.present.pilePlans[0]);
});

it("rejects stale previews and empty changes without touching plan state", () => {
  const { present } = fixture();
  const scope = captureNumberingScope(present)!;
  assert.equal(applyPileNumbers(present, scope, []), present);
  for (const state of [
    { ...present, activePilePlanId: "another" },
    { ...present, loadPoints: [...present.loadPoints] },
    { ...present, pilePlans: [{ ...scope.plan }] },
  ]) assert.equal(applyPileNumbers(state, scope, [{ id: scope.points[0].id, after: "1" }]), state);
});
