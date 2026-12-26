import { pileConfigurationToken } from "../../core/pileConfigurationKey.ts";
import type { PileCapPlanPreview } from "../../core/pileCapProposalTypes.ts";
import type { PilePlanData } from "../../core/projectFile.ts";

export type ProjectCostSummary = {
  includesProposals?: boolean;
  proposalPending?: boolean;
  proposalError?: boolean;
  pileCount?: number;
  missingCount: number;
  totalCost: number;
};

export function proposalCostSummary(plan: PileCapPlanPreview): ProjectCostSummary {
  return { totalCost: plan.total_cost, missingCount: plan.missing_cost_count,
    includesProposals: true, pileCount: plan.pile_count };
}

export function summarizeProjectCosts(costs: Array<number | null | undefined>): ProjectCostSummary {
  return costs.reduce<ProjectCostSummary>(
    (summary, cost) => {
      if (cost === null || cost === undefined) {
        return { ...summary, missingCount: summary.missingCount + 1 };
      }

      return { ...summary, totalCost: summary.totalCost + cost };
    },
    { missingCount: 0, totalCost: 0 },
  );
}

export function summarizePilePlanCosts(
  pilePlans: PilePlanData[],
  pileCostByOptionKey: Map<string, number | null>,
): Map<string, ProjectCostSummary> {
  return new Map(pilePlans.map((plan) => [
    plan.id,
    summarizeProjectCosts(
      [...plan.selectedPileConfigurationsByLoadPoint.values()]
        .map((configuration) => pileCostByOptionKey.get(pileConfigurationToken(configuration))),
    ),
  ]));
}
