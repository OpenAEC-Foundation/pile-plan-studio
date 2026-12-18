import type { PileNumberChange } from "../../core/pileNumbering.ts";
import type { ProjectState } from "../project/projectState.ts";

export function captureNumberingScope(state: ProjectState) {
  const plan = state.pilePlans.find(item => item.id === state.activePilePlanId);
  if (!plan || !state.loadPoints.length) return null;
  return { plan, points: state.loadPoints, selection: [...state.selectedLoadPointIds] };
}

export type NumberingScope = NonNullable<ReturnType<typeof captureNumberingScope>>;

export function numberingScopeIsCurrent(state: ProjectState, scope: NumberingScope) {
  return state.loadPoints === scope.points && state.activePilePlanId === scope.plan.id
    && state.pilePlans.includes(scope.plan);
}

export function applyPileNumbers(state: ProjectState, scope: NumberingScope, changes: PileNumberChange[]): ProjectState {
  if (!changes.length || !numberingScopeIsCurrent(state, scope)) return state;
  const marks = new Map(scope.plan.revitMarksByLoadPoint);
  for (const { id, after } of changes) {
    if (after == null) marks.delete(id);
    else marks.set(id, after);
  }
  return {
    ...state,
    pilePlans: state.pilePlans.map(plan => plan === scope.plan ? { ...plan, revitMarksByLoadPoint: marks } : plan),
  };
}
