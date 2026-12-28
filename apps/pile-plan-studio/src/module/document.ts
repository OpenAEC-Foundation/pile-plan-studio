import { newId } from "../openaec-kit/ids.ts";
import { readProjectDocumentCore, writeProjectDocumentCore } from "../core/projectCoreClient.ts";
import { prepareOpenedProject } from "../domain/project/openedProject.ts";
import { projectDraftFromState } from "../app/project/projectLifecycleController.ts";
import type { ProjectState } from "../domain/project/projectState.ts";

// Start through the same validated draft as a save. Rust fills the optional
// settings and derives the document paths from this unique first plan.
export async function blank() {
  const id = newId();
  return read(await writeProjectDocumentCore({
    metadata: { name: "Untitled", external_references: [] },
    units: { coordinates: "mm", design_loads: "kN", pile_tip_levels: "m", bearing_capacities: "kN", costs: "EUR" },
    inputs: { load_points: [], cpts: [], bearing_capacities: [] },
    settings: {
      global_cpt_selection: { algorithm: "quadrants", max_distance_m: 25, monopoly_distance_m: 1, max_angle_degrees: 120 },
      cpt_selection_by_load_point: {}, pile_costs: { schema_version: 2, items: [] },
    },
    user_state: {
      pile_plans: [{ id, name: "Pile plan 1", active_pile_sizes: [], active_pile_tip_levels: [], selected_piles: {}, locked_load_point_ids: [] }],
      active_pile_plan_id: id, manual_cpt_selections: {},
    },
    active_selected_piles: {}, import_log: [],
  }));
}

export function read(text: string) {
  return prepareOpenedProject(text, { initializeDefaultPiles: false }, { readProjectDocument: readProjectDocumentCore });
}

export function inspect(state: ProjectState) {
  const draft = projectDraftFromState(state);
  // Provenance contains the complete text from disk, including other applications' data.
  delete draft.ifcx_state;
  const { report, package: from } = state.fileSchema ?? {};
  return { name: state.name, ...draft, ...(report && { open_report: report }), ...(from && { opened_package: from }) };
}
