import { readProjectDocumentCore, readProjectWithAdviceCore } from "../../core/projectCoreClient.ts";
import type { SharedAdvice } from "../../core/projectDocumentContract.ts";
import type { IfcppProject } from "../../core/projectFile.ts";
import { validateOpenedProject } from "../../domain/project/openedProject.ts";
import { projectText } from "../project/projectBytes.ts";

/** A project file of another application as a source of CPTs and foundation advice. */
export type SharedProjectSource = {
  fileName: string;
  contents: string;
  cpts: IfcppProject["inputs"]["cpts"];
  advice: SharedAdvice[];
};

export function isProjectSource(fileName: string): boolean {
  return /\.(ifcx|ifcgeo)$/i.test(fileName);
}

export async function readSharedProjectSource(file: File): Promise<SharedProjectSource> {
  const { contents } = await projectText(await file.arrayBuffer());
  const { project, openReport } = await validateOpenedProject(contents, { readProjectDocument: readProjectDocumentCore });
  return { fileName: file.name, contents, cpts: project.inputs.cpts, advice: openReport?.advice ?? [] };
}

// From here on both are the tables that the import already knows, with the source ID of the CPT in its own column.
// So matching, coordinate transform, replacing and keeping manual choices work the same as for a CSV file.

export function sharedCptFile({ fileName, cpts }: SharedProjectSource): File {
  return csvFile(`${fileName}.csv`, ["ID", "X", "Y", "CPT Source ID"],
    cpts.map(cpt => [cpt.id, cpt.x_mm, cpt.y_mm, cpt.source_id ?? cpt.id]));
}

/** `paths` are the chosen advices. A calculated zero stays a value; what is missing stays an empty cell. */
export async function sharedAdviceFile({ fileName, contents, advice }: SharedProjectSource, paths: string[]): Promise<File> {
  const { project: { inputs } } = await validateOpenedProject(contents, {
    readProjectDocument: text => readProjectWithAdviceCore(text, paths),
  });
  const sourceIds = new Map(inputs.cpts.map(cpt => [cpt.id, cpt.source_id ?? cpt.id]));
  const rows = new Map<string, { key: Cell[]; compression?: number; tension?: number }>();
  for (const value of inputs.bearing_capacities) {
    const key = [value.cpt_id, value.pile_tip_level_m, value.pile_size_mm];
    const row = rows.get(key.join()) ?? { key };
    rows.set(key.join(), row);
    if (!value.missing) row[value.direction ?? "compression"] = value.frd_kn;
  }
  const values = [...rows.values()];
  const columns = ([["compression", "FRD"], ["tension", "Rt;d"]] as const)
    .filter(([direction]) => values.some(row => row[direction] !== undefined));
  const names = advice.filter(({ path }) => paths.includes(path)).map(item => item.calculation ?? item.name);
  return csvFile(`${fileName} (${names.join(", ")}).csv`,
    ["CPT ID", "Tip", "Size", ...columns.map(([, header]) => header), "CPT Source ID"],
    values.map(({ key, ...row }) => [...key, ...columns.map(([direction]) => row[direction] ?? ""), sourceIds.get(key[0] as number)!]));
}

type Cell = string | number;

function csvFile(name: string, header: string[], rows: Cell[][]): File {
  const cell = (value: Cell) => /[",;\r\n]/.test(String(value)) ? `"${String(value).replaceAll('"', '""')}"` : String(value);
  return new File([[header, ...rows].map(row => row.map(cell).join(",")).join("\n") + "\n"], name, { type: "text/csv" });
}
