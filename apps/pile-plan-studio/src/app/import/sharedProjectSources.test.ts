import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import type { ImportSourceInput } from "../../core/coreImportContract.ts";
import type { ImportFileRole } from "../../core/importFiles.ts";
import { importProjectFromFilesCore, previewProjectImportCore, refreshProjectFromFilesCore } from "../../core/projectCoreClient.ts";
import type { IfcppProject } from "../../core/projectFile.ts";
import { initSync } from "../../core/wasm/pile-plan-wasm/pile_plan_wasm.js";
import { isProjectSource, readSharedProjectSource, sharedAdviceFile, sharedCptFile } from "./sharedProjectSources.ts";

initSync({ module: readFileSync(new URL("../../core/wasm/pile-plan-wasm/pile_plan_wasm_bg.wasm", import.meta.url)) });
// Written by Open Geotechniek Studio: CPTs S01 and 007, and the advices "Hal" and "Uitbreiding" for the same pile size.
const text = readFileSync(new URL("../../../../../schemas/ifcpp/fixtures/shared-advice.ifcx", import.meta.url), "utf8");
const project = (contents = text, name = "advies.ifcgeo") => readSharedProjectSource(new File([contents], name));

async function source(role: ImportFileRole, file: File, more: Partial<ImportSourceInput> = {}): Promise<ImportSourceInput> {
  return { role, profile: "auto", profileOptions: { coordinateSheet: null, reactionSheet: null }, fileName: file.name,
    format: "csv", bytes: new Uint8Array(await file.arrayBuffer()), ...more };
}
const advicePath = (from: Awaited<ReturnType<typeof project>>, name: string) =>
  from.advice.find(item => (item.calculation ?? item.name) === name)!.path;
/** The resistances by the source ID of the CPT, so that a new order of the CPTs makes no difference. */
const resistances = ({ inputs }: IfcppProject) => inputs.bearing_capacities.filter(row => !row.missing).map(row =>
  [inputs.cpts.find(cpt => cpt.id === row.cpt_id)!.source_id, row.pile_tip_level_m, row.direction ?? "compression", row.frd_kn].join(" ")).sort();

const HAL = ["007 -17.5 compression 590", "007 -17.5 tension 171.3", "S01 -17.5 compression 655.2",
  "S01 -17.5 tension 182.4", "S01 -18 compression 801.7", "S01 -18 tension 0"];

async function planned() {
  const from = await project();
  const { project: imported } = await importProjectFromFilesCore({ projectName: "Plan", pileHeadLevelM: 0, currencyCode: "EUR", sources: [
    await source("load-points", new File(["ID,X,Y,FED\n1,155000000,463000000,100\n"], "loads.csv")),
    await source("cpts", sharedCptFile(from)),
    await source("bearing-capacities", await sharedAdviceFile(from, [advicePath(from, "Hal")])),
  ] });
  return imported;
}

test("the chosen advice arrives by source ID, with a zero as a value and a missing value as missing", async () => {
  assert.ok(isProjectSource("Werk.IFCGEO") && isProjectSource("werk.ifcx") && !isProjectSource("werk.csv"));
  const from = await project();
  assert.deepEqual(from.cpts.map(cpt => cpt.source_id).sort(), ["007", "S01"]);
  assert.deepEqual(from.advice.map(item => item.calculation ?? item.name), ["Hal", "Uitbreiding"]);
  assert.deepEqual(resistances(await planned()), HAL);

  const compression = await (await sharedAdviceFile(from, [advicePath(from, "Uitbreiding")])).text();
  assert.equal(compression.split("\n")[0], "CPT ID,Tip,Size,FRD,CPT Source ID");
  assert.doesNotMatch(compression, /801\.7/);
});

test("another import in another order keeps the advice, the chosen pile and the manual CPTs", async () => {
  const current = await planned();
  const s01 = current.inputs.cpts.find(cpt => cpt.source_id === "S01")!.id;
  const pile = { pile_size_mm: 320, pile_tip_level_m_key: -17_500 };
  current.user_state.pile_plans![0].selected_piles = { 1: { pile, external_references: [] } };
  current.user_state.manual_cpt_selections = { 1: [s01] };

  const file = JSON.parse(text);
  file.data.reverse();
  const from = await project(JSON.stringify(file));
  assert.notEqual(from.cpts[0].source_id, current.inputs.cpts[0].source_id);
  const [stored] = (await previewProjectImportCore({ sources: [], currentProject: current })).existingSources!;
  const { project: next } = await refreshProjectFromFilesCore({ currentProject: current, sources: [
    await source("cpts", sharedCptFile(from)),
    await source("bearing-capacities", await sharedAdviceFile(from, [advicePath(from, "Hal")]),
      { sourceId: "again", adviceOperation: { kind: "replace", adviceId: stored!.id } }),
  ] });
  assert.deepEqual(resistances(next), HAL);
  const manual = next.user_state.manual_cpt_selections;
  const kept = (manual instanceof Map ? manual.get(1) : manual[1]) as number[];
  assert.deepEqual(kept.map(id => next.inputs.cpts.find(cpt => cpt.id === id)!.source_id), ["S01"]);
  // The pile stays at -17.5 m, where 655.2 kN was calculated; the 801.7 kN is for -18 m only.
  const plans = next.user_state.pile_plans![0].selected_piles as unknown;
  const selected = plans instanceof Map ? plans.get(1) : (plans as Record<number, unknown>)[1];
  assert.deepEqual((selected as { pile: typeof pile }).pile, pile);
});

test("a double source ID and a reference to nothing are refused", async () => {
  const double = text.replace(/("sourceId":\s*)"007"/, '$1"S01"');
  assert.notEqual(double, text);
  await assert.rejects(project(double), /S01|source/i);
  const file = JSON.parse(text);
  file.data = file.data.filter((node: { attributes?: Record<string, { sourceId?: string }> }) => node.attributes?.["openaec::cpt"]?.sourceId !== "007");
  await assert.rejects(project(JSON.stringify(file)), /missing|refers/i);
});

test("a source ID with a comma or a quote stays one cell", async () => {
  const from = await project();
  const contents = await sharedCptFile({ ...from, cpts: [{ ...from.cpts[0], source_id: 'A,"1"' }] }).text();
  assert.match(contents, /,"A,""1"""\n$/);
});
