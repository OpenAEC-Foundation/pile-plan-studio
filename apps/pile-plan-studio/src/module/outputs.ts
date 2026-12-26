import { isProjectDestination } from "../domain/project/projectDestination.ts";
import { host } from "../openaec-kit/host.ts";
import type { Params } from "../openaec-kit/session.ts";
import type { ProjectState } from "../domain/project/projectState.ts";
import { exportPilePlanCsvCore, exportPilePlanXlsxCore } from "../core/pilePlanCoreClient.ts";
import { exportCadDrawingCore, type CadExportOptions, type CadFormat } from "../core/cadExportCoreClient.ts";
import { exportConfiguredPilePlanCore, exportRevitRevisionCore, previewPilePlanExportCore, previewRevitRevisionCore } from "../core/exportRevisionCoreClient.ts";
import type { PileSizeExportFormat } from "../core/projectTypes.ts";
import { DEFAULT_EXPORT_OPTIONS, type ExportOptions, type RevitRevisionInput } from "../core/exportRevisionContract.ts";
import { prepareCadDrawing } from "../app/exports/prepareCadDrawing.ts";
import { buildPilePlanExportInputForPlan, resolvePilePlanForExport } from "../domain/pile-plans/pilePlanExport.ts";

export async function exportPlan(state: ProjectState, format: string, params: Params) {
  const path = String(params.path);
  const download = format === "ifcx" && params.return_bytes === true && !params.path;
  if (!download && format !== "preview" && !path.toLowerCase().endsWith("." + format)) throw new Error("Choose a filename matching the export format.");
  // A drawing is an independent IFCX file. Never replace a shared project.
  if (!download && format === "ifcx" && (!isProjectDestination(path) || params.overwrite === true)) {
    throw new Error("Choose a new .ifcx file for the drawing.");
  }
  const id = String(params.plan_id ?? state.activePilePlanId);
  const plan = resolvePilePlanForExport(state, id);
  if (!plan) throw new Error("Unknown pile plan. Use plan.list to find its id.");
  let bytes: Uint8Array;
  if (format === "csv" || format === "xlsx" || format === "preview") {
    const options = params.options as ExportOptions | undefined;
    const input = buildPilePlanExportInputForPlan(state, id, params.size_format as PileSizeExportFormat | undefined,
      !!options || !!params.revision || format === "preview");
    if (params.revision) {
      const revision = { ...(params.revision as RevitRevisionInput), newPlan: input };
      if (format === "preview") return previewRevitRevisionCore(revision);
      bytes = await exportRevitRevisionCore(format, revision);
    } else {
      if (format === "preview") return previewPilePlanExportCore(input, options ?? DEFAULT_EXPORT_OPTIONS);
      bytes = options ? await exportConfiguredPilePlanCore(format, input, options)
        : await (format === "csv" ? exportPilePlanCsvCore : exportPilePlanXlsxCore)(input);
    }
  } else {
    const drawing = await prepareCadDrawing(state, plan, params.labels as Parameters<typeof prepareCadDrawing>[2] ?? {
      piles_label: "Piles", regions_label: "Tip levels", unassigned_label: "Unassigned",
      legend: { title: "Legend", mark: "Mark", size: "Size", count: "Count", cpts: "CPTs" },
    }, String(params.language ?? "en"), params.mark as ExportOptions["mark"] ?? DEFAULT_EXPORT_OPTIONS.mark, params.options as CadExportOptions ?? {
      numbering: "location_number", include_cpts: params.include_cpts !== false,
      symbols: "viewer", number_size: "automatic",
      region_display: (params.region_display ?? "filled") as CadExportOptions["region_display"],
    });
    bytes = await exportCadDrawingCore(drawing, format as CadFormat);
  }
  if (download) return { data: Array.from(bytes) };
  return { path: await host.writeBytes(path, format, bytes, params.overwrite === true), bytes: bytes.length };
}

export function preview(state: ProjectState) {
  const sites = [...state.loadPoints, ...state.cpts];
  const xs = sites.map(p => p.x_mm), ys = sites.map(p => p.y_mm);
  const min = (values: number[]) => values.reduce((a, b) => Math.min(a, b), values[0] ?? 0);
  const max = (values: number[]) => values.reduce((a, b) => Math.max(a, b), values[0] ?? 0);
  const scale = Math.min(900 / Math.max(1, max(xs) - min(xs)), 560 / Math.max(1, max(ys) - min(ys)));
  const midX = (min(xs) + max(xs)) / 2, midY = (min(ys) + max(ys)) / 2;
  const x = (n: number) => 480 + (n - midX) * scale;
  const y = (n: number) => 330 - (n - midY) * scale;
  const escape = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const plan = state.pilePlans.find(p => p.id === state.activePilePlanId)!;
  const points = state.loadPoints.map(p => {
    const pile = state.selectedPileConfigurationsByLoadPoint.get(p.id);
    const label = pile ? `${pile.pile_size_mm} mm / ${pile.pile_tip_level_mm / 1000} m` : "unassigned";
    return `<circle cx="${x(p.x_mm)}" cy="${y(p.y_mm)}" r="5" stroke="#15496a" fill="${pile ? "#15496a" : "white"}"><title>${escape(p.name)} · ${label}</title></circle>`;
  });
  const cpts = state.cpts.map(p => `<path transform="translate(${x(p.x_mm)} ${y(p.y_mm)})" d="M0 -7L6 5H-6Z" fill="#b35014"><title>${escape(p.name)}</title></path>`);
  return { mediaType: "image/svg+xml", text: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 660"><rect width="960" height="660" fill="white"/><text x="20" y="27">${escape(state.name)} · ${escape(plan.name)}</text>${points.join("")}${cpts.join("")}<text x="20" y="645">● Assigned   ○ Unassigned   ▲ CPT</text></svg>` };
}
