import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { initSync } from "../core/wasm/pile-plan-wasm/pile_plan_wasm.js";
import { create, getProject, open, run, write } from "./module.ts";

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
  await change("plan.configurations", { plan_id, pile_sizes_mm: [350], pile_tip_levels_mm: [-12000] });
  await change("cpt.select", { load_point_id: 1, cpt_ids: [1] });
  await change("group.join", { load_point_ids: [1, 2] });
  await change("pile.assign", { plan_id, load_point_id: 1, pile_size_mm: 350, pile_tip_level_mm: -12000 });
  await change("pile.lock", { plan_id, load_point_id: 2, locked: true });
  await change("drawing.update", { showGrid: false, symbolScalePercent: 120, maximum: 0.9 });
  await change("pile.number", { mode: "renumber", start: "01", prefix: "A" });
  assert.equal(getProject().pilePlans[0].revitMarksByLoadPoint?.size, 2);
  await change("cap.edit", { proposal: { load_point_ids: [1, 2], pile_count: 2, quarter_turns: 0, configuration: null } });
  await change("cap.reset", {});
  await change("plan.create", {});
  await change("plan.delete", { plan_id: getProject().activePilePlanId });
  await change("plan.duplicate", { plan_id });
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
    assert.ok(write("ifcx") === text, path);
    await run("project.update", { name: "Renamed", pile_head_level_m: -0.5, currency_code: "EUR" });
    const saved = write("ifcx");
    if (path.includes("shared")) assert.ok(saved.includes("9007199254740993123"));
    await open(saved, "ifcx");
    assert.equal(getProject().name, "Renamed");
  }
});
