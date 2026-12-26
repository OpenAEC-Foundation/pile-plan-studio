import { readPileTool, McpReadError, type PileToolName, type ToolPayload } from "./readModel.ts";
import { readProjectSourceTool, requireCurrentGroups, type ProjectSourceToolName, type SourceSnapshot } from "./projectSettingsSources.ts";
import { readPlanAssessment, type PlanAssessmentSnapshot, type PlanAssessmentToolName } from "./planAssessments.ts";
import type { SourceImportToolName } from "./sourceImportSession.ts";
import type { PilePlanImportToolName } from "./pilePlanImportSession.ts";

import type { ProjectDocumentEdit } from "../../core/projectDocumentEditContract.ts";
import type { IlpOptimizationSettings } from "../../core/ilpOptimizationTypes.ts";
import type { CptSelectionSettings, PileCostSettingsItem, PileConfigurationKey } from "../../core/projectTypes.ts";
import type { CostCatalogAction } from "../../core/settingsEditCoreClient.ts";
import type { ManualCptSelectionProposal, LoadPointLockProposal } from "../../core/locationBulkCoreClient.ts";

export type McpSnapshot = SourceSnapshot & PlanAssessmentSnapshot;
export type PileMcpWriteToolName =
  | "pile_duplicate_plan" | "pile_rename_plan" | "pile_assign_configuration" | "pile_clear_assignment"
  | "pile_activate_plan" | "pile_delete_plan" | "pile_set_load_point_lock"
  | "pile_set_manual_cpts" | "pile_use_automatic_cpts"
  | "pile_group_load_points" | "pile_ungroup_load_points"
  | "pile_set_assignments_bulk" | "pile_set_load_point_locks_bulk"
  | "pile_set_cpt_selections_bulk" | "pile_ungroup_load_points_bulk"
  | "pile_set_cpt_selection_settings" | "pile_set_cpt_selection_settings_bulk"
  | "pile_set_grouping_settings" | "pile_reset_group_overrides"
  | "pile_add_cost_item" | "pile_update_cost_item" | "pile_remove_cost_item"
  | "pile_edit_cost_catalog_bulk"
  | "pile_set_optimization_settings" | "pile_set_active_configurations"
  | "pile_set_legend_settings" | "pile_set_project_properties"
  | "pile_edit_load_points_bulk" | "pile_edit_cpts_bulk" | "pile_edit_foundation_advice_bulk";
export type PileMcpToolName = PileToolName | ProjectSourceToolName | PlanAssessmentToolName | PileMcpWriteToolName | SourceImportToolName;
export type McpWriteHandler = (snapshot: McpSnapshot, name: PileMcpWriteToolName, args: Record<string, unknown>) => Promise<ToolPayload>;
export type OptimizationControlToolName = "pile_start_optimization" | "pile_stop_optimization" | "pile_cancel_optimization";
export type OptimizationControlHandler = (snapshot: McpSnapshot, name: OptimizationControlToolName, args: Record<string, unknown>) => Promise<ToolPayload>;
export type SourceImportHandler = (snapshot: McpSnapshot, name: SourceImportToolName, args: Record<string, unknown>) => Promise<ToolPayload>;
export type FileOperationToolName = "pile_open_project" | "pile_save_project" | "pile_save_project_as" | "pile_export_plan" | "pile_get_file_operation_status";
export type FileOperationHandler = (snapshot: McpSnapshot, name: FileOperationToolName, args: Record<string, unknown>) => Promise<ToolPayload>;
export type PilePlanImportHandler = (snapshot: McpSnapshot, name: PilePlanImportToolName, args: Record<string, unknown>) => Promise<ToolPayload>;

type JsonSchema = { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
type ToolDefinition = { name: PileMcpToolName | OptimizationControlToolName | FileOperationToolName | PilePlanImportToolName; description: string; inputSchema: JsonSchema; annotations: { readOnlyHint: boolean; destructiveHint: boolean; openWorldHint: false } };

// The embedded site still speaks the original protocol. Its domain schemas
// come from the same catalogue as the CLI. Only its file dialogs differ.
import commands from "../../module/commands.json" with { type: "json" };

const expected = {
  expected_project_instance_id: { type: "string" },
  expected_project_revision: { type: "integer", minimum: 0 },
};
const expectedFields = Object.keys(expected);
const planField = { plan_id: { type: "string" } };
function definition(name: PileMcpToolName | OptimizationControlToolName | FileOperationToolName | PilePlanImportToolName, description: string, properties: Record<string, unknown> = {}, required: string[] = [], readOnly = true): ToolDefinition {
  return {
    name, description,
    inputSchema: { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false },
    annotations: { readOnlyHint: readOnly, destructiveHint: !readOnly, openWorldHint: false },
  };
}

const toolSchemas: ToolDefinition[] = [
  ...commands.flatMap(({ operation, description, params }) => {
    if (!operation) return [];
    // The embedded site uses staged transactions. Mapped files go straight
    // through the command module and never through this legacy transport.
    if (operation === "pile_apply_source_import" || operation === "pile_validate_pile_plan_import" || operation === "pile_apply_pile_plan_import") {
      const fields = ["transaction_id"];
      if (operation !== "pile_validate_pile_plan_import") fields.push("validation_id");
      const required = [...fields];
      if (operation === "pile_apply_pile_plan_import") fields.push("allow_partial_import");
      const source: Record<string, unknown> = params.properties;
      const stagedDescription = {
        pile_apply_source_import: "Apply a validated CSV transaction. A refresh updates the current project. Save any changes before a new_project import.",
        pile_validate_pile_plan_import: "Validate a staged pile-plan CSV. Poll import status for counts and diagnostics.",
        pile_apply_pile_plan_import: "Apply a validated CSV transaction as a new plan. Allow partial import explicitly for skipped or conflicting rows.",
      }[operation];
      return [definition(operation, stagedDescription, Object.fromEntries(fields.map(key => [key, source[key]])), required, false)];
    }
    const properties: Record<string, unknown> = params.properties;
    const guarded = "expected_project_instance_id" in properties;
    const readOnly = !guarded && !/^pile_(append|validate|apply|discard|stop|cancel)_/.test(operation);
    return [definition(operation as ToolDefinition["name"], description, properties,
      [...("required" in params ? params.required ?? [] : []), ...(guarded ? expectedFields : [])], readOnly)];
  }),
  definition("pile_open_project", "Open an IFCX project or import a legacy IFCPP project selected in the app's native file dialog. Returns an operation ID immediately; poll pile_get_file_operation_status. Unsaved project changes require the user's decision in the app.", expected, expectedFields, false),
  definition("pile_save_project", "Save the current project to its existing file or show a native Save dialog. Returns an operation ID; poll status. Does not create an Undo step.", expected, expectedFields, false),
  definition("pile_save_project_as", "Show the native Save dialog and save the current project. Returns an operation ID; poll status. Does not create an Undo step.", expected, expectedFields, false),
  definition("pile_export_plan", "Export an explicit pile plan to CSV or XLSX through the app's native Save dialog. Returns an operation ID; poll status. Does not change the project or active plan.", {
    ...planField, format: { type: "string", enum: ["csv", "xlsx"] }, ...expected,
  }, ["plan_id", "format", ...expectedFields], false),
  definition("pile_get_file_operation_status", "Read a file operation's pending, completed, cancelled, or failed status. Local paths are never returned.", { operation_id: { type: "string" } }, ["operation_id"]),
];

const definitions = new Map(toolSchemas.map((tool) => [tool.name, tool]));
const sourceNames = new Set<ProjectSourceToolName>([
  "pile_get_project_settings", "pile_list_cpts", "pile_get_cpt_advice", "pile_list_groups", "pile_get_technical_assessment",
]);
const planNames = new Set<PlanAssessmentToolName>([
  "pile_get_plan", "pile_get_plan_costs", "pile_get_plan_optimization", "pile_get_current_optimization", "pile_compare_plans",
]);
const writeNames = new Set<PileMcpWriteToolName>([
  "pile_duplicate_plan", "pile_rename_plan", "pile_assign_configuration", "pile_clear_assignment",
  "pile_activate_plan", "pile_delete_plan", "pile_set_load_point_lock",
  "pile_set_manual_cpts", "pile_use_automatic_cpts", "pile_group_load_points", "pile_ungroup_load_points",
  "pile_set_assignments_bulk", "pile_set_load_point_locks_bulk", "pile_set_cpt_selections_bulk", "pile_ungroup_load_points_bulk",
  "pile_set_cpt_selection_settings", "pile_set_cpt_selection_settings_bulk",
  "pile_set_grouping_settings", "pile_reset_group_overrides",
  "pile_add_cost_item", "pile_update_cost_item", "pile_remove_cost_item", "pile_edit_cost_catalog_bulk",
  "pile_set_optimization_settings", "pile_set_active_configurations", "pile_set_legend_settings",
  "pile_set_project_properties", "pile_edit_load_points_bulk", "pile_edit_cpts_bulk",
  "pile_edit_foundation_advice_bulk",
]);
const optimizationControlNames = new Set<OptimizationControlToolName>([
  "pile_start_optimization", "pile_stop_optimization", "pile_cancel_optimization",
]);
const sourceImportNames = new Set<SourceImportToolName>([
  "pile_get_import_requirements", "pile_begin_source_import", "pile_append_import_source",
  "pile_validate_source_import", "pile_get_source_import_status", "pile_apply_source_import", "pile_discard_source_import",
]);
const sourceImportWriteNames = new Set<SourceImportToolName>([
  "pile_begin_source_import", "pile_append_import_source", "pile_validate_source_import",
  "pile_apply_source_import", "pile_discard_source_import",
]);
const fileOperationNames = new Set<FileOperationToolName>([
  "pile_open_project", "pile_save_project", "pile_save_project_as", "pile_export_plan", "pile_get_file_operation_status",
]);
const fileOperationWriteNames = new Set<FileOperationToolName>([
  "pile_open_project", "pile_save_project", "pile_save_project_as", "pile_export_plan",
]);
const pilePlanImportNames = new Set<PilePlanImportToolName>([
  "pile_get_pile_plan_import_requirements", "pile_begin_pile_plan_import", "pile_append_pile_plan_import",
  "pile_validate_pile_plan_import", "pile_get_pile_plan_import_status", "pile_apply_pile_plan_import",
  "pile_discard_pile_plan_import",
]);
const pilePlanImportWriteNames = new Set<PilePlanImportToolName>([
  "pile_begin_pile_plan_import", "pile_append_pile_plan_import", "pile_validate_pile_plan_import",
  "pile_apply_pile_plan_import", "pile_discard_pile_plan_import",
]);
const sourceImportErrorMessages: Record<string, string> = {
  project_changed: "The open project changed. Read its current instance ID and revision, then begin again.",
  write_access_disabled: "Enable MCP editing in Pile Plan Studio before changing a project.",
  import_not_found: "The source import transaction was not found in this MCP session.",
  import_expired: "The source import expired. Begin a new transaction.",
  invalid_chunk_order: "Send CSV chunks in order, starting at zero; a completed role may be restaged from zero.",
  invalid_import_source_name: "Use a .csv display filename without a directory path.",
  import_chunk_too_large: "The CSV chunk exceeds 128 KiB; split it into smaller chunks.",
  import_source_too_large: "This CSV source exceeds the 8 MiB limit.",
  import_transaction_too_large: "The staged sources exceed the 16 MiB transaction limit.",
  import_busy: "Wait for the current validation or apply operation to finish.",
  missing_import_roles: "Complete every required CSV role before validating.",
  import_not_validated: "Validate the current staged data and use its successful validation ID.",
  import_content_changed: "The staged CSV no longer matches the validated content; validate it again.",
  too_many_imports: "Discard an older source import before beginning another one.",
  unsaved_project_changes: "Save or discard the open project's changes in the app before creating a new project.",
  partial_import_requires_acceptance: "Review skipped or conflicting rows, then explicitly set allow_partial_import to true if acceptable.",
  group_assignment_expansion_required: "The imported pile choices would change other members of a load-point group. Include those rows with the same configuration in the CSV.",
  unknown_plan: "The requested pile plan does not exist in the open project.",
};

type ValueSchema = {
  type?: string;
  anyOf?: ValueSchema[];
  properties?: Record<string, ValueSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: ValueSchema;
  minimum?: number;
  maximum?: number;
  minProperties?: number;
  enum?: unknown[];
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
};

function validateValue(schema: ValueSchema, value: unknown): boolean {
  if (schema.anyOf) return schema.anyOf.filter((part) => validateValue(part, value)).length === 1;
  if (schema.enum && !schema.enum.includes(value)) return false;
  if (schema.type === "null") return value === null;
  if (schema.type === "string") return typeof value === "string" && value.length > 0;
  if (schema.type === "boolean") return typeof value === "boolean";
  if (schema.type === "number") return typeof value === "number" && Number.isFinite(value)
    && value >= (schema.minimum ?? -Number.MAX_VALUE) && value <= (schema.maximum ?? Number.MAX_VALUE);
  if (schema.type === "integer") return Number.isSafeInteger(value)
    && (value as number) >= (schema.minimum ?? 0)
    && (value as number) <= (schema.maximum ?? Number.MAX_SAFE_INTEGER);
  if (schema.type === "array") return Array.isArray(value)
    && value.length >= (schema.minItems ?? 0) && value.length <= (schema.maxItems ?? Number.MAX_SAFE_INTEGER)
    && (!schema.uniqueItems || new Set(value).size === value.length)
    && !!schema.items && value.every((item) => validateValue(schema.items!, item));
  if (schema.type === "object") {
    if (!value || typeof value !== "object" || Array.isArray(value)) return false;
    const entries = Object.entries(value);
    if (entries.length < (schema.minProperties ?? 0)) return false;
    const properties = schema.properties ?? {};
    if (schema.required?.some((key) => !Object.prototype.hasOwnProperty.call(value, key))) return false;
    return entries.every(([key, item]) => Object.prototype.hasOwnProperty.call(properties, key)
      ? validateValue(properties[key], item) : schema.additionalProperties !== false);
  }
  return false;
}


type EditArguments<K extends ProjectDocumentEdit["kind"]> = Omit<Extract<ProjectDocumentEdit, { kind: K }>, "kind">;
type OptimizationPatch = Omit<Partial<IlpOptimizationSettings>, "transition_weights"> & {
  transition_weights?: Partial<IlpOptimizationSettings["transition_weights"]>;
};
type CptSettingsArguments = {
  algorithm?: CptSelectionSettings["algorithm"];
  max_distance_m?: number;
  monopoly_distance_m?: number;
  max_angle_degrees?: number;
};
type CptSettingsChangeArguments = { settings: CptSettingsArguments; overwrite_manual_selections?: boolean };
type PlanArguments = { plan_id: string };
type LoadPointArguments = { load_point_id: number };

export type WriteToolArguments = {
  pile_duplicate_plan: PlanArguments;
  pile_rename_plan: PlanArguments & { name: string };
  pile_assign_configuration: PlanArguments & LoadPointArguments & PileConfigurationKey;
  pile_clear_assignment: PlanArguments & LoadPointArguments;
  pile_activate_plan: PlanArguments;
  pile_delete_plan: PlanArguments;
  pile_set_load_point_lock: PlanArguments & LoadPointArguments & { locked: boolean };
  pile_set_manual_cpts: LoadPointArguments & { cpt_ids: number[] };
  pile_use_automatic_cpts: LoadPointArguments;
  pile_group_load_points: { load_point_ids: number[] };
  pile_ungroup_load_points: LoadPointArguments;
  pile_set_assignments_bulk: PlanArguments & { changes: Array<LoadPointArguments & { configuration: PileConfigurationKey | null }> };
  pile_set_load_point_locks_bulk: PlanArguments & { changes: LoadPointLockProposal[] };
  pile_set_cpt_selections_bulk: { changes: ManualCptSelectionProposal[] };
  pile_ungroup_load_points_bulk: { load_point_ids: number[] };
  pile_set_cpt_selection_settings: CptSettingsChangeArguments;
  pile_set_cpt_selection_settings_bulk: { changes: Array<LoadPointArguments & CptSettingsChangeArguments> };
  pile_set_grouping_settings: { automatic?: boolean; max_edge_distance_m?: number };
  pile_reset_group_overrides: Record<string, never>;
  pile_add_cost_item: { item: PileCostSettingsItem };
  pile_update_cost_item: Omit<Extract<CostCatalogAction, { action: "update" }>, "action">;
  pile_remove_cost_item: { pile_size_mm: number };
  pile_edit_cost_catalog_bulk: { actions: CostCatalogAction[] };
  pile_set_optimization_settings: { settings: OptimizationPatch };
  pile_set_active_configurations: EditArguments<"active_configurations">;
  pile_set_legend_settings: EditArguments<"legend_settings"> & { configurations?: EditArguments<"active_configurations"> };
  pile_set_project_properties: EditArguments<"project_properties">;
  pile_edit_load_points_bulk: EditArguments<"load_points">;
  pile_edit_cpts_bulk: EditArguments<"cpts">;
  pile_edit_foundation_advice_bulk: EditArguments<"bearing_capacities">;
};

export type WriteOperation = {
  [K in PileMcpWriteToolName]: { name: K; args: WriteToolArguments[K] }
}[PileMcpWriteToolName];

export function writeOperation(name: PileMcpWriteToolName, raw: unknown): WriteOperation {
  return { name, args: writeArguments(name, raw) } as WriteOperation;
}

// The dispatcher checks revision fields; direct operation callers need only the edit fields.
// Narrowing reuses the published tool schema rather than maintaining a second validator.
function writeArguments<K extends keyof WriteToolArguments>(
  name: K, raw: unknown,
): WriteToolArguments[K] {
  const schema = definitions.get(name)!.inputSchema as ValueSchema;
  const editSchema = { ...schema,
    required: schema.required?.filter(key => !expectedFields.includes(key)),
  };
  if (!validateValue(editSchema, raw)) throw new McpReadError("invalid_arguments");
  return raw as WriteToolArguments[K];
}

function validateArgs(name: string, raw: unknown): Record<string, unknown> {
  const definition = definitions.get(name as PileMcpToolName);
  if (!definition) throw new McpReadError("unknown_tool");
  if (raw === undefined) raw = {};
  if (!validateValue(definition.inputSchema as ValueSchema, raw)) throw new McpReadError("invalid_arguments");
  const args = raw as Record<string, unknown>;
  if (Array.isArray(args.changes)) {
    const ids = args.changes.map((item) => (item as Record<string, unknown>).load_point_id);
    if (new Set(ids).size !== ids.length) throw new McpReadError("invalid_arguments");
  }
  if (name === "pile_set_grouping_settings" && args.automatic === undefined && args.max_edge_distance_m === undefined) {
    throw new McpReadError("invalid_arguments");
  }
  if (name === "pile_update_cost_item" && args.shape === undefined && args.cost_per_m3 === undefined) {
    throw new McpReadError("invalid_arguments");
  }
  if (name === "pile_begin_source_import" && args.mode === "new_project"
    && (typeof args.project_name !== "string" || typeof args.pile_head_level_m !== "number"
      || typeof args.currency_code !== "string")) {
    throw new McpReadError("invalid_arguments");
  }
  return args;
}

export async function routePileTool(snapshot: McpSnapshot, name: string, rawArgs: unknown, write?: McpWriteHandler, optimize?: OptimizationControlHandler, importSource?: SourceImportHandler, fileOperation?: FileOperationHandler, importPilePlan?: PilePlanImportHandler): Promise<ToolPayload> {
  const args = validateArgs(name, rawArgs);
  let result: ToolPayload;
  if (pilePlanImportNames.has(name as PilePlanImportToolName)) {
    if (!importPilePlan) throw new McpReadError("unavailable");
    return importPilePlan(snapshot, name as PilePlanImportToolName, args);
  } else if (fileOperationNames.has(name as FileOperationToolName)) {
    if (fileOperationWriteNames.has(name as FileOperationToolName) && (args.expected_project_instance_id !== snapshot.marker.project_instance_id
      || args.expected_project_revision !== snapshot.marker.project_revision
      || (snapshot.isCurrent && !snapshot.isCurrent()))) throw new McpReadError("project_changed");
    if (!fileOperation) throw new McpReadError("unavailable");
    return fileOperation(snapshot, name as FileOperationToolName, args);
  } else if (sourceImportNames.has(name as SourceImportToolName)) {
    if (name === "pile_begin_source_import" && (args.expected_project_instance_id !== snapshot.marker.project_instance_id
      || args.expected_project_revision !== snapshot.marker.project_revision)) throw new McpReadError("project_changed");
    if (!importSource) throw new McpReadError("unavailable");
    return importSource(snapshot, name as SourceImportToolName, args);
  } else if (optimizationControlNames.has(name as OptimizationControlToolName)) {
    if (name === "pile_start_optimization" && (args.expected_project_instance_id !== snapshot.marker.project_instance_id
      || args.expected_project_revision !== snapshot.marker.project_revision
      || (snapshot.isCurrent && !snapshot.isCurrent()))) throw new McpReadError("project_changed");
    if (!optimize) throw new McpReadError("unavailable");
    return optimize(snapshot, name as OptimizationControlToolName, args);
  } else if (writeNames.has(name as PileMcpWriteToolName)) {
    if (args.expected_project_instance_id !== snapshot.marker.project_instance_id
      || args.expected_project_revision !== snapshot.marker.project_revision
      || (snapshot.isCurrent && !snapshot.isCurrent())) throw new McpReadError("project_changed");
    if (!write) throw new McpReadError("unavailable");
    result = await write(snapshot, name as PileMcpWriteToolName, args);
    return result;
  } else if (sourceNames.has(name as ProjectSourceToolName)) {
    result = await readProjectSourceTool(snapshot, name as ProjectSourceToolName, args);
  } else if (planNames.has(name as PlanAssessmentToolName)) {
    result = await readPlanAssessment(snapshot, name as PlanAssessmentToolName, args);
  } else {
    result = readPileTool(snapshot.state, snapshot.marker, name as PileToolName, args, snapshot.analysisReady !== false);
    if (name === "pile_get_load_point") {
      const groups = requireCurrentGroups(snapshot.groups);
      const id = args.load_point_id as number;
      result.data.effective_group = groups.find((group) => group.load_point_ids.includes(id)) ?? null;
    }
  }
  if (snapshot.isCurrent && !snapshot.isCurrent()) throw new McpReadError("project_changed");
  return result;
}

function response(id: string | number | null, result: unknown) {
  return JSON.stringify({ jsonrpc: "2.0", id, result });
}

function error(id: string | number | null, code: number, message: string) {
  return JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } });
}

// Keep the embedded site's existing transport limit. The command module
// also handles a person's entire selection as a single validated edit.
const siteBatchLimit = 500;
export const SITE_TOOL_SCHEMAS: ToolDefinition[] = toolSchemas.map(tool => {
  const { properties } = tool.inputSchema;
  if (!properties.changes) return tool;
  const changes = { ...properties.changes, maxItems: siteBatchLimit };
  return { ...tool, inputSchema: { ...tool.inputSchema, properties: { ...properties, changes } } };
});

export function createMcpDispatcher(getSnapshot: () => McpSnapshot, write?: McpWriteHandler, canWrite: () => boolean = () => true, optimize?: OptimizationControlHandler, importSource?: SourceImportHandler, fileOperation?: FileOperationHandler, importPilePlan?: PilePlanImportHandler) {
  return async (body: string): Promise<string> => {
    let request: Record<string, unknown>;
    try { request = JSON.parse(body); }
    catch { return error(null, -32700, "Parse error"); }
    if (!request || typeof request !== "object" || Array.isArray(request) || request.jsonrpc !== "2.0"
      || typeof request.method !== "string") return error(null, -32600, "Invalid request");
    const id = request.id;
    if (id === undefined) return "";
    if (id !== null && typeof id !== "string" && typeof id !== "number") return error(null, -32600, "Invalid request");
    if (request.method === "initialize") {
      return response(id, {
        protocolVersion: "2025-11-25", capabilities: { tools: {} },
        serverInfo: { name: "open-pile-plan-studio", version: "0.4.2" },
        instructions: "Read pile_project_overview before editing. Copy its project_instance_id and project_revision into expected_project_instance_id and expected_project_revision for every write. Writes require the user to enable editing in Pile Plan Studio and return a new revision. Content edits are undoable; pile_activate_plan follows UI navigation without an undo step. Re-read after project_changed or pending analysis/grouping. Assignment writes apply to the full effective group and only to the active plan. For source imports, call pile_get_import_requirements first, convert source content to standard-table CSV, then begin, append, validate, poll status, and apply. Chat attachments are not visible to the app automatically. Optimization first computes a cost-only reference without coherence optimization; budget_basis_points allows extra cost above that reference, not above the current plan. Repeating a run starts a new search and does not guarantee further improvement.",
      });
    }
    if (request.method === "ping") return response(id, {});
    if (request.method === "tools/list") return response(id, { tools: SITE_TOOL_SCHEMAS });
    if (request.method !== "tools/call") return error(id, -32601, "Method not found");
    const params = request.params;
    if (!params || typeof params !== "object" || Array.isArray(params)
      || typeof (params as Record<string, unknown>).name !== "string") return error(id, -32602, "Invalid params");
    try {
      const values = params as { name: string; arguments?: unknown };
      if ((writeNames.has(values.name as PileMcpWriteToolName)
        || optimizationControlNames.has(values.name as OptimizationControlToolName)
        || sourceImportWriteNames.has(values.name as SourceImportToolName)
        || fileOperationWriteNames.has(values.name as FileOperationToolName)
        || pilePlanImportWriteNames.has(values.name as PilePlanImportToolName)) && !canWrite()) throw new McpReadError("write_access_disabled");
      const changes = (values.arguments as Record<string, unknown> | undefined)?.changes;
      if (Array.isArray(changes) && changes.length > siteBatchLimit) throw new McpReadError("invalid_arguments");
      const payload = await routePileTool(getSnapshot(), values.name, values.arguments, write, optimize, importSource, fileOperation, importPilePlan);
      return response(id, {
        content: [{ type: "text", text: JSON.stringify(payload) }],
        structuredContent: payload,
        isError: false,
      });
    } catch (failure) {
      const code = failure instanceof McpReadError ? failure.code : "unavailable";
      const ids = failure instanceof McpReadError ? failure.ids : undefined;
      const message = sourceImportErrorMessages[code];
      return response(id, { content: [{ type: "text", text: JSON.stringify({ code,
        ...(message ? { message } : {}), ...(ids ? { ids } : {}) }) }], isError: true });
    }
  };
}

export type McpSession = { dispatch: (body: string) => Promise<string>; dispose: () => void };
