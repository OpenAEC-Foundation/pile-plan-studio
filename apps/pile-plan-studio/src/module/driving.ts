import { resolvePileDrivingMatchField } from "../domain/pile-driving/pileDrivingMatchField.ts";
import { previewPileDrivingFilesCore, type PileDrivingMatchField, type ProjectPileDrivingFile,
  type ProjectPileDriving, type PileDrivingTarget } from "../core/pileDrivingCoreClient.ts";
import type { ProjectState } from "../domain/project/projectState.ts";

export function fileMatchField(
  targets: Parameters<typeof resolvePileDrivingMatchField>[0],
  source: ProjectPileDrivingFile | undefined,
  sharedMatchBy: PileDrivingMatchField | undefined,
) {
  return resolvePileDrivingMatchField(targets, (source?.overrides ? source.overrides.match_by : sharedMatchBy) ?? null);
}

export function fileCsvLeadingZeros(source: ProjectPileDrivingFile | undefined, shared: boolean | undefined) {
  if (source?.format !== "csv") return undefined;
  return source.overrides ? source.overrides.ignore_csv_leading_zeros : shared;
}

function decodeFile(data: string): Uint8Array {
  try {
    return Uint8Array.from(atob(data), character => character.charCodeAt(0));
  } catch {
    return new Uint8Array();
  }
}

export function checkDrivingFiles(request: {
  files: ProjectPileDrivingFile[];
  targets: PileDrivingTarget[];
  pileHeadLevelM: number | null;
  settings?: ProjectPileDriving["check_settings"];
  sharedMatchBy?: PileDrivingMatchField;
  sharedIgnoreCsvLeadingZeros?: boolean;
  sharedTable?: ProjectPileDriving["shared_table"];
}) {
  const sources = request.files.map(source => ({
    file_name: source.file_name,
    format: source.format,
    bytes: decodeFile(source.data_base64),
    match_by: fileMatchField(request.targets, source, request.sharedMatchBy),
    ignore_csv_leading_zeros: fileCsvLeadingZeros(source, request.sharedIgnoreCsvLeadingZeros),
    independent: source.overrides !== undefined,
    table: source.overrides?.table,
  }));
  return previewPileDrivingFilesCore({
    files: sources, targets: request.targets,
    pile_head_level_m: request.pileHeadLevelM,
    shared_table: request.sharedTable,
    ...(request.settings ? { settings: request.settings } : {}),
  });
}

export function previewDriving(state: ProjectState) {
  const records = state.pileDriving;
  if (!records?.files.length) throw new Error("Import driving files with driving.update first.");
  const plan = state.pilePlans.find(item => item.id === state.activePilePlanId)!;
  return checkDrivingFiles({
    files: records.files, settings: records.check_settings, sharedTable: records.shared_table,
    sharedMatchBy: records.shared_match_by, sharedIgnoreCsvLeadingZeros: records.shared_ignore_csv_leading_zeros,
    pileHeadLevelM: state.pileHeadLevelM,
    targets: state.loadPoints.map(({ id }) => ({
      load_point_id: id, revit_mark: plan.revitMarksByLoadPoint?.get(id),
      configuration: state.selectedPileConfigurationsByLoadPoint.get(id),
      selected_cpt_ids: state.selectedCptsByLoadPointId.get(id)?.map(selection => selection.cpt.id),
    })),
  });
}

export function drivingRecords(state: ProjectState, records: ProjectPileDriving | null): ProjectState {
  const manual = state.pileDriving?.manual_statuses;
  const next = { ...(records ?? { files: [] }) };
  if (manual?.length) next.manual_statuses = manual;
  else delete next.manual_statuses;
  const hasContent = next.files.length || next.shared_match_by || next.shared_table || next.check_settings
    || next.shared_ignore_csv_leading_zeros !== undefined || manual?.length;
  return { ...state, pileDriving: hasContent ? next : undefined };
}
