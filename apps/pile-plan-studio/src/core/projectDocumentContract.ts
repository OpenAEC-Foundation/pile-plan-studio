import type {
  IfcppImportLogEntry,
  IfcppPilePlan,
  IfcppProject,
} from "./projectFile.ts";
import type { ProjectTipLevelKeys } from "./projectDocumentTypes.ts";
import type { PileConfigurationKey } from "./projectTypes.ts";

export type PileTipLevelPrecisionReason = "non-finite" | "out-of-range" | "submillimetre";

type NumericCollection<T> = Map<number, T> | Record<string, T>;
type StringCollection<T> = Map<string, T> | Record<string, T>;

type CoreProjectImportLogEntry = IfcppImportLogEntry & {
  source_file: string;
  imported_at: string | null;
  sheet_name: string | null;
  mapped_columns: StringCollection<string>;
  schema_version: string | null;
  profile_details: StringCollection<string>;
};

type ProjectImportLogEntry = Omit<CoreProjectImportLogEntry, "mapped_columns" | "profile_details"> & {
  mapped_columns: Record<string, string>;
  profile_details: Record<string, string>;
};

type CorePilePlan = Omit<IfcppPilePlan, "selected_piles" | "optimization_unassigned" | "revit_marks_by_load_point"> & {
  revit_marks_by_load_point?: NumericCollection<string>;
  selected_piles: NumericCollection<IfcppPilePlan["selected_piles"][string]>;
  optimization_unassigned: NumericCollection<unknown>;
};

type CoreCanonicalProject = Omit<IfcppProject, "settings" | "user_state" | "import_log"> & {
  settings: Omit<IfcppProject["settings"], "cpt_selection_by_load_point"> & {
    cpt_selection_by_load_point: NumericCollection<
      IfcppProject["settings"]["cpt_selection_by_load_point"][string]
    >;
  };
  user_state: {
    pile_plans: CorePilePlan[];
    active_pile_plan_id: string;
    manual_cpt_selections: NumericCollection<number[]>;
  };
  import_log: CoreProjectImportLogEntry[];
};

/** What the core found in a file that is shared with other applications. */
export type ProjectOpenReport = {
  load_points: number;
  cpts: number;
  pile_plans: number;
  planned_piles: number;
  advice_rows: number;
  /** Piles of the building model that no pile plan assigns. */
  model_piles: number;
  skipped: Array<{ reason: ProjectSkipReason; count: number; paths: string[] }>;
  advice: SharedAdvice[];
  advice_choice_required: boolean;
};

export type SharedAdvice = {
  path: string;
  name: string;
  calculation?: string;
  pile_type?: string;
  standard?: string;
  pile_sizes_mm: number[];
  rows: number;
  used: boolean;
  /** Advices with a value for the same CPT, pile size and tip level: only one of them can be used. */
  overlaps: string[];
};

export type ProjectSkipReason =
  | "load-point-without-load"
  | "load-point-incomplete"
  | "cpt-without-position"
  | "cpt-already-in-plan"
  | "pile-incomplete"
  | "pile-without-load-point"
  | "pile-without-plan"
  | "several-piles-on-load-point"
  | "advice-row-without-cpt";

export type CoreProjectDocumentError =
  | { code: "invalid-ilp-settings" }
  | { code: "invalid-json"; message: string }
  | { code: "invalid-package"; message: string }
  | { code: "invalid-schema"; schema: string }
  | { code: "unsupported-schema-version"; schema_version: number }
  | { code: "duplicate-pile-plan-id"; pile_plan_id: string }
  | {
      code: "invalid-pile-costs";
      errors: Array<{
        index: number;
        pile_size_mm: number;
        reason: "non-positive-pile-size" | "non-finite-cost" | "negative-cost" | "duplicate-pile-size";
      }>;
    }
  | {
      code: "duplicate-load-point-positions";
      positions: Array<{
        x_mm: number;
        y_mm: number;
        load_points: Array<{ id: number; name: string }>;
      }>;
    }
  | {
      code: "invalid-pile-tip-levels";
      errors: CoreInvalidProjectPileTipLevel[];
    }
  | {
      code: "invalid-load-point-group-overrides";
      errors: CoreInvalidLoadPointGroupOverride[];
    };

type CoreInvalidProjectPileTipLevel = {
  value: string;
  reason: PileTipLevelPrecisionReason;
  context:
    | { kind: "bearing-capacity"; index: number; cpt_id: number; pile_size_mm: number }
    | { kind: "pile-plan-active"; plan_id: string; index: number }
    | { kind: "legend"; index: number };
};

type CoreInvalidLoadPointGroupOverride = {
  collection: string;
  index: number;
  load_point_ids: number[];
  reason:
    | "unknown_load_point"
    | "duplicate_member"
    | "duplicate_record"
    | "manual_group_too_small"
    | "overlapping_manual_groups"
    | "disconnected_manual_group";
};

export type ProjectDocumentError =
  | { code: "invalid-ilp-settings" }
  | Extract<CoreProjectDocumentError, { code: "invalid-json" | "invalid-package" | "invalid-schema" }>
  | { code: "unsupported-schema-version"; schemaVersion: number }
  | { code: "duplicate-pile-plan-id"; pilePlanId: string }
  | {
      code: "invalid-pile-costs";
      errors: Array<{
        index: number;
        pileSizeMm: number;
        reason: "non-positive-pile-size" | "non-finite-cost" | "negative-cost" | "duplicate-pile-size";
      }>;
    }
  | {
      code: "duplicate-load-point-positions";
      positions: Array<{
        xMm: number;
        yMm: number;
        loadPoints: Array<{ id: number; name: string }>;
      }>;
    }
  | {
      code: "invalid-pile-tip-levels";
      errors: Array<{
        value: string;
        reason: CoreInvalidProjectPileTipLevel["reason"];
        context:
          | { kind: "bearing-capacity"; index: number; cptId: number; pileSizeMm: number }
          | { kind: "pile-plan-active"; planId: string; index: number }
          | { kind: "legend"; index: number };
      }>;
    }
  | {
      code: "invalid-load-point-group-overrides";
      errors: Array<{
        collection: string;
        index: number;
        loadPointIds: number[];
        reason: CoreInvalidLoadPointGroupOverride["reason"];
      }>;
    };

export type CoreProjectDocumentOutcome =
  | {
      status: "valid";
      project: CoreCanonicalProject;
      keys: {
        bearing_capacities: number[];
        pile_plans: Array<{ id: string; active: number[] }>;
        legend: number[];
      };
      open_report?: ProjectOpenReport;
    }
  | { status: "invalid"; error: CoreProjectDocumentError };

export type CoreValidatedProjectDocument = Omit<
  Extract<CoreProjectDocumentOutcome, { status: "valid" }>,
  "status"
>;

export type ProjectDocumentOutcome =
  | { status: "valid"; project: IfcppProject; keys: ProjectTipLevelKeys; openReport?: ProjectOpenReport }
  | { status: "invalid"; error: ProjectDocumentError };

export class ProjectDocumentReadError extends Error {
  readonly details: ProjectDocumentError;

  constructor(details: ProjectDocumentError) {
    super(`Project document could not be read: ${"message" in details ? `${details.message} (${details.code})` : details.code}`);
    this.name = "ProjectDocumentReadError";
    this.details = details;
  }
}

export type ProjectDocumentDraft = {
  ifcx_state?: string;
  metadata: IfcppProject["metadata"];
  units: NonNullable<IfcppProject["units"]>;
  inputs: IfcppProject["inputs"];
  settings: IfcppProject["settings"];
  user_state: {
    pile_plans: IfcppPilePlan[];
    active_pile_plan_id: string;
    manual_cpt_selections: Record<string, number[]>;
  };
  active_selected_piles: Record<string, PileConfigurationKey>;
  import_log: ProjectImportLogEntry[];
};

type BrowserProjectDocumentDraft = Omit<
  ProjectDocumentDraft,
  "settings" | "user_state" | "active_selected_piles" | "import_log"
> & {
  settings: Omit<ProjectDocumentDraft["settings"], "cpt_selection_by_load_point"> & {
    cpt_selection_by_load_point: Map<
      number,
      ProjectDocumentDraft["settings"]["cpt_selection_by_load_point"][string]
    >;
  };
  user_state: {
    pile_plans: Array<Omit<IfcppPilePlan, "selected_piles" | "optimization_unassigned" | "revit_marks_by_load_point"> & {
      revit_marks_by_load_point: Map<number, string>;
      selected_piles: Map<number, IfcppPilePlan["selected_piles"][string]>;
      optimization_unassigned: Map<number, unknown>;
    }>;
    active_pile_plan_id: string;
    manual_cpt_selections: Map<number, number[]>;
  };
  active_selected_piles: Map<number, PileConfigurationKey>;
  import_log: Array<Omit<ProjectImportLogEntry, "mapped_columns" | "profile_details"> & {
    mapped_columns: Map<string, string>;
    profile_details: Map<string, string>;
  }>;
};

export function projectDocumentOutcomeFromCore(
  outcome: CoreProjectDocumentOutcome,
): ProjectDocumentOutcome {
  if (outcome.status === "invalid") {
    return { status: "invalid", error: projectDocumentErrorFromCore(outcome.error) };
  }

  return {
    status: "valid",
    project: projectFromCore(outcome.project),
    keys: {
      bearingCapacities: [...outcome.keys.bearing_capacities],
      pilePlans: outcome.keys.pile_plans.map((plan) => ({
        id: plan.id,
        active: [...plan.active],
      })),
      legend: [...outcome.keys.legend],
    },
    ...(outcome.open_report && { openReport: outcome.open_report }),
  };
}

export function projectDocumentErrorFromCore(
  error: CoreProjectDocumentError,
): ProjectDocumentError {
  switch (error.code) {
    case "invalid-ilp-settings":
    case "invalid-json":
    case "invalid-package":
    case "invalid-schema":
      return { ...error };
    case "unsupported-schema-version":
      return { code: error.code, schemaVersion: error.schema_version };
    case "duplicate-pile-plan-id":
      return { code: error.code, pilePlanId: error.pile_plan_id };
    case "invalid-pile-costs":
      return {
        code: error.code,
        errors: error.errors.map((item) => ({
          index: item.index,
          pileSizeMm: item.pile_size_mm,
          reason: item.reason,
        })),
      };
    case "duplicate-load-point-positions":
      return {
        code: error.code,
        positions: error.positions.map((position) => ({
          xMm: position.x_mm,
          yMm: position.y_mm,
          loadPoints: position.load_points.map((member) => ({ ...member })),
        })),
      };
    case "invalid-pile-tip-levels":
      return {
        code: error.code,
        errors: error.errors.map((item) => ({
          value: item.value,
          reason: item.reason,
          context: projectPileTipLevelContextFromCore(item.context),
        })),
      };
    case "invalid-load-point-group-overrides":
      return {
        code: error.code,
        errors: error.errors.map((item) => ({
          collection: item.collection,
          index: item.index,
          loadPointIds: [...item.load_point_ids],
          reason: item.reason,
        })),
      };
  }
}

export function projectDocumentErrorFromUnknown(error: unknown): ProjectDocumentError | null {
  return isCoreProjectDocumentError(error)
    ? projectDocumentErrorFromCore(error)
    : null;
}

export function toBrowserProjectDocumentDraft(
  draft: ProjectDocumentDraft,
): BrowserProjectDocumentDraft {
  return {
    ...draft,
    settings: {
      ...draft.settings,
      cpt_selection_by_load_point: numericMap(draft.settings.cpt_selection_by_load_point),
    },
    user_state: {
      ...draft.user_state,
      pile_plans: draft.user_state.pile_plans.map((plan) => ({
        ...plan,
        selected_piles: numericMap(plan.selected_piles),
        revit_marks_by_load_point: numericMap(plan.revit_marks_by_load_point ?? {}),
        optimization_unassigned: numericMap(plan.optimization_unassigned ?? {}),
      })),
      manual_cpt_selections: numericMap(draft.user_state.manual_cpt_selections),
    },
    active_selected_piles: numericMap(draft.active_selected_piles),
    import_log: draft.import_log.map((entry) => ({
      ...entry,
      mapped_columns: stringMap(entry.mapped_columns ?? {}),
      profile_details: stringMap(entry.profile_details ?? {}),
    })),
  };
}

export function toDesktopProjectDocumentDraft(
  draft: ProjectDocumentDraft,
): ProjectDocumentDraft {
  return {
    ...draft,
    settings: {
      ...draft.settings,
      cpt_selection_by_load_point: { ...draft.settings.cpt_selection_by_load_point },
    },
    user_state: {
      ...draft.user_state,
      pile_plans: draft.user_state.pile_plans.map((plan) => ({
        ...plan,
        selected_piles: { ...plan.selected_piles },
        ...(plan.revit_marks_by_load_point && {
          revit_marks_by_load_point: { ...plan.revit_marks_by_load_point },
        }),
        optimization_unassigned: { ...(plan.optimization_unassigned ?? {}) },
      })),
      manual_cpt_selections: { ...draft.user_state.manual_cpt_selections },
    },
    active_selected_piles: { ...draft.active_selected_piles },
    import_log: draft.import_log.map((entry) => ({
      ...entry,
      mapped_columns: { ...(entry.mapped_columns ?? {}) },
      profile_details: { ...(entry.profile_details ?? {}) },
    })),
  };
}

function projectFromCore(project: CoreCanonicalProject): IfcppProject {
  return {
    ...project,
    settings: {
      ...project.settings,
      cpt_selection_by_load_point: numericRecord(
        project.settings.cpt_selection_by_load_point,
      ),
    },
    user_state: {
      ...project.user_state,
      pile_plans: project.user_state.pile_plans.map(({ revit_marks_by_load_point, ...plan }) => ({
        ...plan,
        ...(revit_marks_by_load_point && {
          revit_marks_by_load_point: numericRecord(revit_marks_by_load_point),
        }),
        selected_piles: numericRecord(plan.selected_piles),
        optimization_unassigned: numericRecord(plan.optimization_unassigned),
      })),
      manual_cpt_selections: numericRecord(project.user_state.manual_cpt_selections),
    },
    import_log: project.import_log.map((entry) => ({
      ...entry,
      mapped_columns: stringRecord(entry.mapped_columns),
      profile_details: stringRecord(entry.profile_details),
    })),
  };
}

function projectPileTipLevelContextFromCore(
  context: CoreInvalidProjectPileTipLevel["context"],
): Extract<ProjectDocumentError, { code: "invalid-pile-tip-levels" }>["errors"][number]["context"] {
  switch (context.kind) {
    case "bearing-capacity":
      return {
        kind: context.kind,
        index: context.index,
        cptId: context.cpt_id,
        pileSizeMm: context.pile_size_mm,
      };
    case "pile-plan-active":
      return { kind: context.kind, planId: context.plan_id, index: context.index };
    case "legend":
      return { kind: context.kind, index: context.index };
  }
}

function numericMap<T>(values: Record<string, T>): Map<number, T> {
  return new Map(Object.entries(values).map(([key, value]) => [numericKey(key), value]));
}

function numericRecord<T>(values: NumericCollection<T>): Record<string, T> {
  return Object.fromEntries(
    [...collectionEntries(values)].map(([key, value]) => [String(numericKey(key)), value]),
  );
}

function stringMap<T>(values: Record<string, T>): Map<string, T> {
  return new Map(Object.entries(values));
}

function stringRecord<T>(values: StringCollection<T>): Record<string, T> {
  return Object.fromEntries(collectionEntries(values));
}

function collectionEntries<K extends string | number, T>(
  values: Map<K, T> | Record<string, T>,
): Array<[K | string, T]> {
  return values instanceof Map
    ? [...values.entries()]
    : Object.entries(values);
}

function numericKey(value: string | number): number {
  const key = Number(value);
  if (!Number.isInteger(key)) {
    throw new Error(`Expected an integer map key, got ${value}`);
  }
  return key;
}

function isCoreProjectDocumentError(value: unknown): value is CoreProjectDocumentError {
  if (!isRecord(value) || typeof value.code !== "string") return false;
  switch (value.code) {
    case "invalid-ilp-settings":
      return true;
    case "invalid-json":
    case "invalid-package":
      return typeof value.message === "string";
    case "invalid-schema":
      return typeof value.schema === "string";
    case "unsupported-schema-version":
      return typeof value.schema_version === "number";
    case "duplicate-pile-plan-id":
      return typeof value.pile_plan_id === "string";
    case "invalid-pile-costs":
      return Array.isArray(value.errors) && value.errors.every(isInvalidPileCost);
    case "duplicate-load-point-positions":
      return Array.isArray(value.positions) && value.positions.every(isDuplicatePosition);
    case "invalid-pile-tip-levels":
      return Array.isArray(value.errors) && value.errors.every(isInvalidPileTipLevel);
    case "invalid-load-point-group-overrides":
      return Array.isArray(value.errors) && value.errors.every(isInvalidLoadPointGroupOverride);
    default:
      return false;
  }
}

function isInvalidLoadPointGroupOverride(value: unknown): boolean {
  return isRecord(value)
    && typeof value.collection === "string"
    && typeof value.index === "number"
    && Array.isArray(value.load_point_ids)
    && value.load_point_ids.every((id) => typeof id === "number")
    && [
      "unknown_load_point",
      "duplicate_member",
      "duplicate_record",
      "manual_group_too_small",
      "overlapping_manual_groups",
      "disconnected_manual_group",
    ].includes(String(value.reason));
}

function isInvalidPileCost(value: unknown): boolean {
  return isRecord(value)
    && typeof value.index === "number"
    && typeof value.pile_size_mm === "number"
    && [
      "non-positive-pile-size",
      "non-finite-cost",
      "negative-cost",
      "duplicate-pile-size",
    ].includes(String(value.reason));
}

function isDuplicatePosition(value: unknown): boolean {
  return isRecord(value)
    && typeof value.x_mm === "number"
    && typeof value.y_mm === "number"
    && Array.isArray(value.load_points)
    && value.load_points.every((member) => (
      isRecord(member)
      && typeof member.id === "number"
      && typeof member.name === "string"
    ));
}

function isInvalidPileTipLevel(value: unknown): boolean {
  if (
    !isRecord(value)
    || typeof value.value !== "string"
    || !["non-finite", "out-of-range", "submillimetre"].includes(String(value.reason))
    || !isRecord(value.context)
    || typeof value.context.kind !== "string"
    || typeof value.context.index !== "number"
  ) return false;

  switch (value.context.kind) {
    case "bearing-capacity":
      return typeof value.context.cpt_id === "number"
        && typeof value.context.pile_size_mm === "number";
    case "pile-plan-active":
      return typeof value.context.plan_id === "string";
    case "legend":
      return true;
    default:
      return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
