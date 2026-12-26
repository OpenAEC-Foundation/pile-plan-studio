import { pileConfigurationToken } from "../../core/pileConfigurationKey.ts";
import { evaluatePileCapProposalsCore } from "../../core/pileCapProposalCoreClient.ts";
import type { PilePlanData } from "../../core/projectFile.ts";
import { proposalCostSummary, summarizeProjectCosts } from "../../domain/pile-plans/projectCostSummary.ts";
import { projectDraftFromState } from "../project/projectLifecycleController.ts";
import { assignmentsForPlan, McpReadError } from "./readModel.ts";
import type { PlanAssessmentSnapshot } from "./planAssessments.ts";

// A proposed cap replaces the assignments at its locations. The Rust preview
// already totals both the replacements and all unaffected piles in each plan.
export async function planCosts(snapshot: PlanAssessmentSnapshot, plans: PilePlanData[]) {
  const { state, calculateCost } = snapshot;
  const evaluated = plans.some(plan => plan.pileCapProposals?.length)
    ? await evaluatePileCapProposalsCore(projectDraftFromState(state)) : null;
  const unitCosts = new Map<string, number | null>();
  const summaries = [];
  for (const plan of plans) {
    if (plan.pileCapProposals?.length) {
      const result = evaluated?.plans.find(item => item.plan_id === plan.id);
      if (!result) throw new McpReadError("cost_unavailable");
      summaries.push(proposalCostSummary(result));
      continue;
    }
    if (!calculateCost) throw new McpReadError("cost_unavailable");
    const costs = [];
    for (const configuration of assignmentsForPlan(state, plan).values()) {
      const token = pileConfigurationToken(configuration);
      if (!unitCosts.has(token)) {
        unitCosts.set(token, await calculateCost({
          pileSizeMm: configuration.pile_size_mm,
          pileTipLevelM: configuration.pile_tip_level_mm / 1000,
          pileHeadLevelM: state.pileHeadLevelM ?? 0,
          settings: state.pileCostSettings,
        }));
      }
      costs.push(unitCosts.get(token));
    }
    summaries.push(summarizeProjectCosts(costs));
  }
  if (snapshot.isCurrent && !snapshot.isCurrent()) throw new McpReadError("project_changed");
  return summaries;
}
