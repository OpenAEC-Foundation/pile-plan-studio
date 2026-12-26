import { setManualPileDrivingReason, setManualPileDrivingStatuses } from "../domain/pile-driving/pileDrivingStatuses.ts";
import type { PileDrivingStatus } from "../core/pileDrivingCoreClient.ts";
import { previewPileNumberingCore } from "../core/exportRevisionCoreClient.ts";
import { DEFAULT_EXPORT_OPTIONS } from "../core/exportRevisionContract.ts";
import type { PileNumberingRequest } from "../core/pileNumbering.ts";
import { applyPileNumbers, captureNumberingScope } from "../domain/pile-plans/pileNumbering.ts";
import { installPileCapProposals } from "../domain/pile-plans/pileCapProposals.ts";
import { evaluatePileCapProposalsCore } from "../core/pileCapProposalCoreClient.ts";
import type { PileCapProposal } from "../core/pileCapProposalTypes.ts";
import { projectDraftFromState } from "../app/project/projectLifecycleController.ts";
import { chooseDefaultPileOptionsCore } from "../core/analysisCoreClient.ts";
import { createNewPilePlanController } from "../app/project/newPilePlanController.ts";
import type { McpSnapshot } from "../app/mcp/protocol.ts";
import type { ProjectState } from "../domain/project/projectState.ts";
import type { Params } from "../openaec-kit/session.ts";

export function drawingSettings(state: ProjectState, params: Params) {
  const values = { ...state.viewerUtilizationSettings };
  if (params.minimum !== undefined) values.minimum = Number(params.minimum);
  if (params.maximum !== undefined) values.maximum = Number(params.maximum);
  if (values.minimum > values.maximum) throw new Error("Minimum utilization must not exceed the maximum.");
  const next = { ...state, viewerUtilizationSettings: values };
  for (const key of ["showGrid", "showTipLevelRegions", "filledTipLevelRegions", "showLoadPointGroups",
    "showGroupConflicts", "showDrivingColors"] as const) {
    if (typeof params[key] === "boolean") next[key] = params[key];
  }
  if (typeof params.symbolScalePercent === "number") next.symbolScalePercent = params.symbolScalePercent;
  if (params.foregroundLayer === "load-points" || params.foregroundLayer === "cpts") next.foregroundLayer = params.foregroundLayer;
  return next;
}

export async function freshPlan({ state, groups }: McpSnapshot) {
  let next = state;
  const controller = createNewPilePlanController({
    snapshot: () => ({ state, groups: groups.groups, options: state.pileOptionsByLoadPointId, ready: true }),
    choose: chooseDefaultPileOptionsCore, language: () => "en",
    commit: update => { next = update(state); },
    setPending: () => {}, failed: error => { throw error; },
  });
  await controller.create();
  if (next === state) throw new Error("The project is not ready to create a plan.");
  return next;
}

export async function caps(state: ProjectState, params: Params, reset: boolean) {
  const id = state.activePilePlanId;
  const draft = projectDraftFromState(reset ? installPileCapProposals(state, id, []) : state);
  const result = await evaluatePileCapProposalsCore(draft, reset ? null : {
    plan_id: id, proposal: params.proposal as PileCapProposal, remove: params.remove === true,
  });
  const plan = result.plans.find(p => p.plan_id === id);
  if (!plan || (reset && plan.proposals.length)) throw new Error("Cannot apply the requested pile cap edit.");
  return { next: installPileCapProposals(state, id, plan.proposals), plan };
}

export async function numberPiles(state: ProjectState, params: Params) {
  const scope = captureNumberingScope(state);
  if (!scope) throw new Error("Add load points before numbering the piles.");
  const preview = await previewPileNumberingCore({
    points: scope.points, marks: scope.plan.revitMarksByLoadPoint ?? new Map(),
    selection: (params.selection ?? null) as number[] | null,
    mode: (params.mode ?? "fill") as PileNumberingRequest["mode"],
    start: String(params.start ?? "1"), prefix: String(params.prefix ?? ""), suffix: String(params.suffix ?? ""),
    rule: { ...DEFAULT_EXPORT_OPTIONS.mark.rule, ...params.rule as object },
  });
  return { next: applyPileNumbers(state, scope, preview.changes), preview };
}

export function drivingStatus(state: ProjectState, params: Params) {
  const ids = params.load_point_ids as number[];
  const known = new Set(state.loadPoints.map(point => point.id));
  if (!ids.length || ids.some(id => !known.has(id))) throw new Error("Choose existing load points.");
  const old = state.pileDriving ?? { files: [] };
  let next = old;
  if (params.status !== undefined) next = setManualPileDrivingStatuses(old, ids, params.status as PileDrivingStatus | null);
  if (typeof params.reason === "string") {
    const manual = new Set(next.manual_statuses?.map(entry => entry.load_point_id));
    if (ids.some(id => !manual.has(id))) throw new Error("Set a manual status before adding a reason.");
    next = setManualPileDrivingReason(next, ids, params.reason);
  } else if (params.status === undefined) throw new Error("Choose a status or edit its reason.");
  if (next === old) return state;
  const keep = next.files.length || next.shared_match_by || next.shared_table || next.check_settings
    || next.shared_ignore_csv_leading_zeros !== undefined || next.manual_statuses?.length;
  return { ...state, pileDriving: keep ? next : undefined };
}
