import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initSync } from "../core/wasm/pile-plan-wasm/pile_plan_wasm.js";
import { projectLegendToDocument } from "../domain/project/projectContent.ts";
import { host } from "../openaec-kit/host.ts";
import { create, getProject, open, ProjectPackageError, run, setImportCosts, write } from "./module.ts";

initSync({ module: readFileSync(new URL("../core/wasm/pile-plan-wasm/pile_plan_wasm_bg.wasm", import.meta.url)) });
const example = (path: string) => readFileSync(new URL("../../../../" + path, import.meta.url), "utf8");

test("build, validate, save and reopen the project through commands", async () => {
  await create();
  const plan_id = getProject().activePilePlanId;
  const change = async (id: string, params: Record<string, unknown>) => {
    await run(id, params);
    const saved = write("ifcx");
    const { project_instance_id, project_revision, ...before } = await run("document.inspect", {});
    await open(saved, "ifcx");
    const { project_instance_id: next, project_revision: revision, ...after } = await run("document.inspect", {});
    assert.deepEqual(JSON.parse(JSON.stringify(after)), JSON.parse(JSON.stringify(before)), id);
    assert.ok(write("ifcx") === saved, id);
  };
  await change("project.update", { name: "Quay", pile_head_level_m: -0.5, currency_code: "EUR" });
  await change("loadPoint.edit", { actions: [1, 2].map(id => ({
    action: "add", item: { id, name: "Point " + id, x_mm: id * 2000, y_mm: 100, design_load_kn: 400 },
  })) });
  await change("cpt.edit", { actions: [{ action: "add", item: { id: 1, name: "CPT A", x_mm: 900, y_mm: 0 } }] });
  await change("advice.edit", { actions: [{ action: "add", item: { cpt_id: 1, pile_size_mm: 350, pile_tip_level_m: -12, frd_kn: 700 } }] });
  await change("cost.add", { item: { pile_size_mm: 350, shape: "square", cost_per_m3: 210 } });
  await change("cost.update", { pile_size_mm: 350, cost_per_m3: 220 });
  await change("cost.edit", { actions: [{ action: "add", item: { pile_size_mm: 500, shape: "round", cost_per_m3: 200 } }] });
  await change("cost.remove", { pile_size_mm: 500 });
  await change("cpt.settings", { settings: { max_distance_m: 30 }, overwrite_manual_selections: false });
  await change("cpt.settingsBatch", { changes: [{ load_point_id: 1, settings: { max_distance_m: 15 }, overwrite_manual_selections: false }] });
  await change("cpt.selectBatch", { changes: [{ load_point_id: 2, cpt_ids: [1] }] });
  await change("cpt.automatic", { load_point_id: 2 });
  await change("optimization.settings", { settings: { skip_unsolvable_units: true } });
  const legend = projectLegendToDocument(getProject().pileLegend);
  const beforeLegend = write("ifcx");
  await assert.rejects(run("legend.update", { legend, show_tip_level_regions: true,
    configurations: { plan_id, pile_sizes_mm: [999], pile_tip_levels_mm: [-12000] } }));
  assert.ok(write("ifcx") === beforeLegend);
  await change("legend.update", { legend, show_tip_level_regions: true,
    configurations: { plan_id, pile_sizes_mm: [350], pile_tip_levels_mm: [-12000] } });
  await change("driving.status", { load_point_ids: [1], status: "deviation", reason: "Recheck" });
  await change("driving.status", { load_point_ids: [1], status: null });
  await change("group.settings", { automatic: false });
  await change("group.join", { load_point_ids: [1, 2] });
  await change("group.separate", { load_point_id: 1 });
  await change("group.join", { load_point_ids: [1, 2] });
  await change("group.separateBatch", { load_point_ids: [1] });
  await change("group.join", { load_point_ids: [1, 2] });
  await change("group.reset", {});
  await change("plan.configurations", { plan_id, pile_sizes_mm: [350], pile_tip_levels_mm: [-12000] });
  await change("cpt.select", { load_point_id: 1, cpt_ids: [1] });
  await change("group.join", { load_point_ids: [1, 2] });
  await change("pile.assign", { plan_id, load_point_id: 1, pile_size_mm: 350, pile_tip_level_mm: -12000 });
  await change("pile.clear", { plan_id, load_point_id: 1 });
  await change("pile.assignBatch", { plan_id, changes: [{ load_point_id: 1, configuration: { pile_size_mm: 350, pile_tip_level_mm: -12000 } }] });
  await change("pile.lockBatch", { plan_id, changes: [{ load_point_id: 1, locked: true }] });
  await change("pile.lock", { plan_id, load_point_id: 2, locked: true });
  await change("drawing.update", { showGrid: false, symbolScalePercent: 120, maximum: 0.9 });
  await change("pile.number", { mode: "renumber", start: "01", prefix: "A" });
  assert.equal(getProject().pilePlans[0].revitMarksByLoadPoint?.size, 2);
  await change("cap.edit", { proposal: { load_point_ids: [1, 2], pile_count: 2, quarter_turns: 0, configuration: null } });
  await change("cap.reset", {});
  await change("plan.create", {});
  await change("plan.delete", { plan_id: getProject().activePilePlanId });
  await change("plan.duplicate", { plan_id });
  await change("plan.activate", { plan_id });
  await change("plan.rename", { plan_id, name: "First" });
  assert.equal(getProject().pilePlans.length, 2);
  assert.equal(getProject().selectedPileConfigurationsByLoadPoint.size, 2);
  const old = write("ifcx");
  await assert.rejects(run("loadPoint.edit", { actions: [
    { action: "remove", id: 1 }, { action: "remove", id: 999 },
  ] }));
  assert.ok(old === write("ifcx"));
  await assert.rejects(open("{", "ifcx"));
  assert.ok(old === write("ifcx"));
});

test("shared IFCX, complete plan and legacy IFCPP keep their bytes", async () => {
  for (const path of ["openaec/check/shared.ifcx", "schemas/ifcpp/fixtures/schema-9-complete.ifcpp", "schemas/ifcpp/fixtures/minimal.ifcpp"]) {
    const text = example(path);
    await open(text, path.split(".").pop()!);
    if (path.endsWith(".ifcpp")) {
      assert.equal(write("ifcpp"), text); // The shared session reads the baseline during open.
      assert.throws(() => write("ifcpp"), /read-only/);
    }
    assert.ok(write("ifcx") === text, path);
    await run("project.update", { name: "Renamed", pile_head_level_m: -0.5, currency_code: "EUR" });
    assert.throws(() => write("ifcpp"), /read-only/);
    const saved = write("ifcx");
    if (path.includes("shared")) assert.ok(saved.includes("9007199254740993123"));
    await open(saved, "ifcx");
    assert.equal(getProject().name, "Renamed");
  }
});

test("validate source files and a plan in the command session without background tasks", async (t) => {
  await open(example("sample_project/sample_project.ifcx"), "ifcx");
  const builtIn = getProject().pileCostSettings;
  const own = { pile_size_mm: 320, shape: "square" as const, cost_per_m3: 123 };
  setImportCosts({ builtIn, personal: () => ({ schema_version: 2, items: [own] }) });
  t.after(() => setImportCosts(undefined));
  await create();
  const begin = await run("source.begin", { mode: "new_project", project_name: "Jetty", pile_head_level_m: -0.5, currency_code: "EUR" });
  const source = { transaction_id: begin.transaction_id };
  for (const { role, example } of (await run("source.requirements", {})).roles) {
    await run("source.append", { ...source, role, file_name: role + ".csv", chunk_index: 0, text: example, final: true });
  }
  const validated = await run("source.validate", source);
  assert.equal(validated.status, "ready", JSON.stringify(validated.error));
  const params = { ...source, validation_id: validated.validation_id };
  const blank = write("ifcx");
  await assert.rejects(run("source.apply", params), /source.create/);
  assert.equal(write("ifcx"), blank);
  // A failed command restores the session snapshot. A newDocument command
  // then starts a new document before invoking the module.
  await open(blank, "ifcx");
  await assert.rejects(run("source.create", params), /unsaved_project_changes/);
  await create();
  await run("source.create", params);
  const imported = write("ifcx");
  await open(imported, "ifcx");
  assert.equal(getProject().name, "Jetty");
  assert.ok(getProject().pileCostSettings.items.length >= builtIn.items.length);
  assert.deepEqual(getProject().pileCostSettings.items.find(item => item.pile_size_mm === 320), own);
  assert.equal(getProject().selectedPileConfigurationsByLoadPoint.get(1)?.pile_size_mm, 320);
  assert.equal(getProject().loadPoints.length, 1);
  const refresh = await run("source.begin", { mode: "refresh" });
  const point = (await run("source.requirements", {})).roles.find((role: { role: string }) => role.role === "load-points");
  await run("source.append", { transaction_id: refresh.transaction_id, role: point.role,
    file_name: "points.csv", chunk_index: 0, text: point.example, final: true });
  const checked = await run("source.validate", { transaction_id: refresh.transaction_id });
  assert.equal(checked.status, "ready", JSON.stringify(checked.error));
  const applied = await run("source.apply", { transaction_id: refresh.transaction_id, validation_id: checked.validation_id });
  assert.equal(applied.mode, "refresh");
  assert.equal(applied.project_instance_id, refresh.project_instance_id);
  const { transaction_id } = await run("planImport.begin", { file_name: "pier.csv", coordinate_tolerance_mm: 0,
    import_pile_assignments: true, import_cpt_selections: false });
  await run("planImport.append", { transaction_id, chunk_index: 0, final: true,
    text: (await run("planImport.requirements", {})).example.replace("1,1000,1500,80", "1,0,0,1200") });
  await run("planImport.validate", { transaction_id });
  const preview = await run("planImport.status", { transaction_id });
  assert.equal(preview.status, "ready", JSON.stringify(preview));
  await run("planImport.apply", { transaction_id, validation_id: preview.validation_id, allow_partial_import: false });
  const saved = write("ifcx");
  await open(saved, "ifcx");
  assert.equal(getProject().pilePlans.length, 2);
  assert.equal(getProject().selectedPileConfigurationsByLoadPoint.get(1)?.pile_size_mm, 320);
  assert.ok(saved === write("ifcx"));
});

async function twoPoints() {
  await create();
  await run("project.update", { name: "Quay", pile_head_level_m: -0.5, currency_code: "EUR" });
  await run("loadPoint.edit", { actions: [1, 2].map(id => ({
    action: "add", item: { id, name: "P" + id, x_mm: id * 2000, y_mm: 100, design_load_kn: 200 },
  })) });
  await run("cpt.edit", { actions: [1, 2].map(id => ({
    action: "add", item: { id, name: "C" + id, x_mm: id * 2000, y_mm: 0 },
  })) });
  await run("advice.edit", { actions: [1, 2].map(id => ({
    action: "add", item: { cpt_id: id, pile_size_mm: 350, pile_tip_level_m: -12, frd_kn: id === 1 ? 300 : 700 },
  })) });
  await run("group.settings", { automatic: false });
  return getProject().activePilePlanId;
}

test("a second CPT edit also requests points still awaiting the first calculation", async () => {
  const { analysisLoadPoints } = await import("../app/derived-state/pileOptionAnalysisController.ts");
  const { snapshot } = await import("./analysis.ts");
  const { attachRuntime, getMarker } = await import("./module.ts");
  await twoPoints();
  attachRuntime((await snapshot(getProject(), getMarker(), "pile.options")).state);
  const requested = () => analysisLoadPoints(getProject()).map(point => point.id);
  await run("cpt.select", { load_point_id: 1, cpt_ids: [2] });
  assert.deepEqual(requested(), [1]);
  await run("cpt.select", { load_point_id: 2, cpt_ids: [1] });
  assert.deepEqual(requested(), [1, 2]);
});

test("group commands invalidate cached capacities before the screen and solver use them", async () => {
  const { snapshot } = await import("./analysis.ts");
  const { attachRuntime, getMarker } = await import("./module.ts");
  await twoPoints();
  await run("advice.edit", { actions: [{ action: "add", item: { cpt_id: 2, pile_size_mm: 350, pile_tip_level_m: -12, pile_count: 2, frd_kn: 300 } }] });
  const analyzed = (await snapshot(getProject(), getMarker(), "pile.options")).state;
  assert.equal(analyzed.pileOptionsByLoadPointId.get(2)?.[0].governing_frd_kn, 700);
  attachRuntime(analyzed);
  await run("group.join", { load_point_ids: [1, 2] });
  const grouped = getProject();
  const fresh = (await snapshot(grouped, getMarker(), "pile.options")).state;
  assert.equal(fresh.pileOptionsByLoadPointId.get(2)?.[0].governing_frd_kn, 300);
  assert.equal(grouped.pileOptionsByLoadPointId.has(2), false);
  assert.notEqual(grouped.analysisRequest, analyzed.analysisRequest);
  assert.equal(grouped.analysisRequest.loadPointIds, null);
  attachRuntime(fresh);
  await run("drawing.update", { showGrid: false });
  assert.equal(getProject().pileOptionsByLoadPointId.get(2)?.[0].governing_frd_kn, 300);
  await run("cpt.select", { load_point_id: 1, cpt_ids: [2] });
  assert.equal(getProject().pileOptionsByLoadPointId.has(1), false);
  await run("group.separate", { load_point_id: 2 });
  assert.equal(getProject().analysisRequest.loadPointIds, null);
  assert.equal(getProject().pileOptionsByLoadPointId.size, 0);
  attachRuntime((await snapshot(getProject(), getMarker(), "pile.options")).state);
  await run("advice.edit", { actions: [{ action: "add", item: { cpt_id: 2, pile_size_mm: 320, pile_tip_level_m: -12, frd_kn: 400 } }] });
  assert.equal(getProject().pileOptionsByLoadPointId.size, 0);
});

async function proposedPlan() {
  const plan_id = await twoPoints();
  await run("cost.add", { item: { pile_size_mm: 350, shape: "square", cost_per_m3: 220 } });
  await run("plan.configurations", { plan_id, pile_sizes_mm: [350], pile_tip_levels_mm: [-12000] });
  await run("group.join", { load_point_ids: [1, 2] });
  const configuration = { pile_size_mm: 350, pile_tip_level_mm: -12000 };
  await run("pile.assign", { plan_id, load_point_id: 1, ...configuration });
  const ordinary = await run("plan.costs", { plan_id });
  await run("plan.duplicate", { plan_id });
  const other = getProject().activePilePlanId;
  const cap = await run("cap.edit", { proposal: { load_point_ids: [1, 2], pile_count: 3, quarter_turns: 0, configuration } });
  assert.equal(cap.pile_count, 3);
  assert.ok(cap.total_cost > ordinary.known_subtotal);
  return { plan_id, other, cap, ordinary };
}

test("costs and comparison include proposed piles, also on an inactive plan", async () => {
  const { plan_id, other, cap, ordinary } = await proposedPlan();
  await run("plan.activate", { plan_id });
  const costs = await run("plan.costs", { plan_id: other });
  const comparison = await run("plan.compare", { plan_a_id: plan_id, plan_b_id: other });
  assert.equal(costs.complete, true);
  assert.deepEqual([costs.known_subtotal, comparison.plan_b.known_subtotal, comparison.cost_difference],
    [cap.total_cost, cap.total_cost, cap.total_cost - ordinary.known_subtotal]);
  await run("plan.activate", { plan_id: other });
  const unpriced = await run("cap.edit", {
    proposal: { load_point_ids: [1, 2], pile_count: 3, quarter_turns: 0, configuration: null },
  });
  assert.ok(unpriced.missing_cost_count > 0);
  assert.equal((await run("plan.costs", { plan_id: other })).complete, false);
  assert.equal((await run("plan.compare", { plan_a_id: plan_id, plan_b_id: other })).cost_difference, null);
});

test("no drawing export can silently drop a proposed pile cap", async () => {
  const { other } = await proposedPlan();
  for (const kind of ["ifcx", "dwg", "dxf", "pdf"]) {
    await assert.rejects(run("export." + kind, { plan_id: other, path: "result." + kind }), /contains pile cap proposals/);
  }
});

test("mapped import, matching, custom export and driving records use one document", async t => {
  await open(example("sample_project/sample_project.ifcx"), "ifcx");
  setImportCosts({ builtIn: getProject().pileCostSettings, personal: () => null });
  t.after(() => setImportCosts(undefined));
  await create();
  const sources = (await run("source.requirements", {})).roles.map(({ role, example }: { role: string; example: string }) => ({
    role, fileName: role + ".csv", format: "csv", profile: "standard-table",
    profileOptions: { coordinateSheet: null, reactionSheet: null }, bytes: [...new TextEncoder().encode(example)],
  }));
  const before = write("ifcx");
  await run("source.preview", { sources });
  assert.equal(write("ifcx"), before);
  await create();
  await run("source.create", { project_name: "Mapped", currency_code: "EUR", pile_head_level_m: -0.5, sources });
  const point = getProject().loadPoints[0];
  const snapshot = write("ifcx");
  const loads = sources.filter(({ role }: { role: string }) => role === "load-points");
  const match = await run("source.match", { sources: loads, tolerance_mm: 1 });
  assert.equal(match.matching.complete, true);
  assert.equal(write("ifcx"), snapshot);
  const links = [{ old_id: point.id, new_id: match.new_locations[0].id }];
  const decisions = { links, added: [], removed: [] };
  await assert.rejects(run("source.apply", { sources: loads, decisions, expected_project_revision: 999 }), /changed/);
  assert.equal(write("ifcx"), snapshot);
  await run("source.apply", { sources: loads, decisions });
  const options = (await import("../core/exportRevisionContract.ts")).DEFAULT_EXPORT_OPTIONS;
  const preview = await run("export.preview", { options: { ...options, columns: [
    { field: "load_point_id", key: "id", header: "Point", enabled: true },
  ] } });
  assert.deepEqual(preview.table.headers, ["Point"]);
  assert.equal(preview.table.rows.length, 1);
  const csv = (await run("planImport.requirements", {})).example.replace("1,1000,1500,80", "1,0,0,1200");
  const file = { fileName: "Pier.csv", format: "csv", profile: "standard-table",
    bytes: [...new TextEncoder().encode(csv)],
    options: { importPileAssignments: true, importCptSelections: false, coordinateToleranceMm: 0 } };
  const reviewed = await run("planImport.validate", { file });
  assert.equal(reviewed.canApply, true);
  await run("planImport.apply", { file, allow_partial_import: false });
  assert.equal(getProject().pilePlans.length, 2);
  const records = { files: [{ file_name: "driver.csv", id: "driving-1", format: "csv",
    data_base64: btoa("Pile,Blows\n1,20\n") }], shared_match_by: "location-id" };
  await run("driving.update", { records });
  await open(write("ifcx"), "ifcx");
  assert.equal(getProject().pileDriving?.files[0].file_name, "driver.csv");
  const checked = await run("driving.preview", {});
  assert.equal(checked.files.length, 1);
  await run("driving.status", { load_point_ids: [point.id], status: "deviation", reason: "Recheck" });
  await run("driving.update", { records: null });
  await open(write("ifcx"), "ifcx");
  assert.deepEqual(getProject().pileDriving?.files, []);
  assert.equal(getProject().pileDriving?.manual_statuses?.[0].reason, "Recheck");
  await run("driving.status", { load_point_ids: [point.id], status: null });
  assert.equal(getProject().pileDriving, undefined);
});

for (const locked of [true, false]) {
  const refusal = locked ? "locked_load_points" : "group_assignment_expansion_required";
  test("mapped plan refuses " + refusal + " without changing the saved project", async () => {
    await create();
    const plan_id = getProject().activePilePlanId;
    await run("loadPoint.edit", { actions: [1, 2].map(id => ({
      action: "add", item: { id, name: "Point " + id, x_mm: id * 1000, y_mm: 1500, design_load_kn: 80 },
    })) });
    await run("cpt.edit", { actions: [{ action: "add", item: { id: 1, name: "A", x_mm: 1100, y_mm: 1500 } }] });
    await run("advice.edit", { actions: [320, 350].map(pile_size_mm => ({
      action: "add", item: { cpt_id: 1, pile_size_mm, pile_tip_level_m: -18.5, frd_kn: 700 },
    })) });
    await run("group.settings", { automatic: !locked, max_edge_distance_m: 2 });
    await run("pile.assign", { plan_id, load_point_id: 1, pile_size_mm: 320, pile_tip_level_mm: -18500 });
    if (locked) await run("pile.lock", { plan_id, load_point_id: 1, locked: true });
    else assert.equal(getProject().selectedPileConfigurationsByLoadPoint.get(2)?.pile_size_mm, 320);
    const csv = (await run("planImport.requirements", {})).example.replace(",320,", ",350,");
    const file = { fileName: "Pier.csv", format: "csv", profile: "standard-table",
      bytes: [...new TextEncoder().encode(csv)],
      options: { importPileAssignments: true, importCptSelections: false, coordinateToleranceMm: 0 } };
    const before = write("ifcx");
    await assert.rejects(run("planImport.apply", { file, allow_partial_import: true }), new RegExp(refusal));
    assert.equal(write("ifcx"), before);
  });
}

test("510 configurations can be selected and retained when changing another setting", async () => {
  await create();
  await run("cpt.edit", { actions: [{ action: "add", item: { id: 1, name: "A", x_mm: 0, y_mm: 0 } }] });
  const custom_configurations = Array.from({ length: 510 }, (_, i) => ({
    pile_size_mm: 300 + 10 * (i % 10), pile_tip_level_mm: -10000 - 100 * Math.floor(i / 10),
  }));
  for (const batch of [custom_configurations.slice(0, 300), custom_configurations.slice(300)]) {
    await run("advice.edit", { actions: batch.map(({ pile_size_mm, pile_tip_level_mm }) => ({
      action: "add", item: { cpt_id: 1, pile_size_mm, pile_tip_level_m: pile_tip_level_mm / 1000, frd_kn: 700 },
    })) });
  }
  await run("optimization.settings", { settings: { candidate_source: "custom", custom_configurations } });
  await open(write("ifcx"), "ifcx");
  await run("optimization.settings", { settings: { max_utilization: 0.9 } });
  assert.equal(getProject().ilpOptimizationSettings.custom_configurations?.length, 510);
  assert.equal(getProject().ilpOptimizationSettings.max_utilization, 0.9);
  for (const extra of [custom_configurations[0], { pile_size_mm: 999, pile_tip_level_mm: -10000 }]) {
    await assert.rejects(run("optimization.settings", { settings: { custom_configurations: [...custom_configurations, extra] } }));
  }
});

type Report = { planned_piles: number; model_piles: number; advice_choice_required: boolean; advice: Array<{ path: string; used: boolean }> };
const report = async () => (await run("document.inspect", {}) as { open_report?: Report }).open_report;

test("a building model of another application opens with a report and keeps the rest", async () => {
  const text = example("schemas/ifcpp/fixtures/shared-building.ifcx");
  await open(text, "ifcx");
  assert.equal((await report())?.planned_piles, 3);
  assert.equal((await report())?.model_piles, 2);
  assert.ok(write("ifcx") === text);
  await run("pile.number", { mode: "renumber", start: "1", prefix: "P" });
  const saved = write("ifcx");
  assert.ok(saved !== text);
  const nodes = (contents: string) => new Map<string, any>(JSON.parse(contents).data.map((node: { path: string }) => [node.path, node]));
  for (const [path, node] of nodes(text)) {
    const after = nodes(saved).get(path);
    assert.ok(after, path);
    for (const [name, value] of Object.entries(node.attributes ?? {})) {
      if (name !== "openaec::foundation::pile") assert.deepEqual(after.attributes[name], value, `${path} ${name}`);
    }
  }
});

test("a section package opens as a new document and is never its own destination", async t => {
  const bytes = readFileSync(new URL("../../../../schemas/ifcpp/fixtures/shared-building-package.ifcx", import.meta.url));
  await create();
  const before = write("ifcx");
  await assert.rejects(open("data:;base64," + bytes.toString("base64"), "ifcx"), ProjectPackageError);
  await assert.rejects(open("data:;base64,/w==", "ifcx"), /not UTF-8/);
  assert.ok(write("ifcx") === before);
  t.mock.method(host, "readBytes", () => new Uint8Array(bytes));
  await create();
  const answer = await run("project.openPackage", { path: "/model/building.ifcx" }) as { layers: string[] };
  assert.equal(answer.layers.length, 4);
  assert.equal(getProject().fileSchema?.package?.path, "/model/building.ifcx");
  assert.equal((await report())?.planned_piles, 3);
  assert.ok(JSON.parse(write("ifcx")).data.length);
});

test("an .ifcgeo opens read-only and the chosen advice is recorded in the .ifcx", async () => {
  const text = example("schemas/ifcpp/fixtures/shared-advice.ifcx");
  await open(text, "ifcgeo");
  assert.ok(write("ifcgeo") === text);
  assert.throws(() => write("ifcgeo"), /read-only/);
  assert.equal(getProject().cpts.length, 2);
  assert.equal(getProject().bearingCapacities.length, 0);
  const { advice, advice_choice_required } = (await report())!;
  assert.ok(advice_choice_required);
  await assert.rejects(run("advice.choose", { advice: advice.map(item => item.path) }), /Choose one/);
  await run("advice.choose", { advice: [advice[1].path] });
  assert.ok(getProject().bearingCapacities.length > 0);
  const saved = write("ifcx");
  await open(saved, "ifcx");
  assert.equal((await report())!.advice_choice_required, false);
  assert.deepEqual((await report())!.advice.filter(item => item.used).map(item => item.path), [advice[1].path]);
  assert.ok(write("ifcx") === saved);
});
