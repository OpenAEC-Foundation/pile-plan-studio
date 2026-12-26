import assert from "node:assert/strict";
import { test } from "node:test";
import { createSiteMcpTools, siteToolDefinitions } from "./siteMcpTools.ts";

test("SuperCloud advertises shared project tools with its own prefix", async () => {
  const tools = createSiteMcpTools(async () => "");
  assert.ok((await tools.tools()).includes("pileplan_project_overview"));
  assert.ok((await tools.tools()).includes("pileplan_rename_plan"));
  assert.ok(!(await tools.tools()).includes("pileplan_save_project"));
  assert.ok(siteToolDefinitions().every(({ name }) => name.startsWith("pileplan_")));
});

test("Workplace requests confirmation for tools that can write", () => {
  const definitions = new Map(siteToolDefinitions().map(tool => [tool.name, tool]));
  assert.equal(definitions.get("pileplan_rename_plan")?.bevestigen, true);
  assert.equal(definitions.get("pileplan_apply_pile_plan_import")?.bevestigen, true);
  assert.equal(definitions.get("pileplan_list_plans")?.bevestigen, undefined);
});

test("SuperCloud forwards validated calls to the shared dispatcher and surfaces its refusal", async () => {
  const tools = createSiteMcpTools(async (body) => {
    const { params } = JSON.parse(body);
    if (params.name === "pile_rename_plan") {
      return JSON.stringify({ result: { isError: true, content: [{ text: '{"code":"project_changed"}' }] } });
    }
    return JSON.stringify({ result: { structuredContent: { tool: params.name, args: params.arguments } } });
  });
  assert.deepEqual(await tools.run("pileplan_list_plans", { limit: 3 }), {
    tool: "pile_list_plans", args: { limit: 3 },
  });
  await assert.rejects(tools.run("pileplan_rename_plan"), /project_changed/);
  await assert.rejects(tools.run("pileplan_save_project"), /^Error: niet_in_browser:/);
  await assert.rejects(tools.run("pile_list_plans"), /unknown_tool/);
});

test("site advertises the same batch limits and staged import contracts as tools/list", async () => {
  const { createMcpDispatcher } = await import("../mcp/protocol.ts");
  const dispatch = createMcpDispatcher(() => { throw new Error("metadata needs no document"); });
  const listed = JSON.parse(await dispatch(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }))).result.tools;
  for (const tool of siteToolDefinitions()) {
    const original = listed.find((entry: { name: string }) => entry.name === tool.name.replace("pileplan_", "pile_"));
    assert.deepEqual(tool.inputSchema, original.inputSchema, tool.name);
    assert.equal(tool.description, original.description);
    if (tool.name.includes("import")) assert.doesNotMatch(tool.description, /source\.create|mapped (sources|CSV)|Excel/);
  }
});

test("site advertises the 500 change bound on both CPT batch tools", () => {
  for (const name of ["pileplan_set_cpt_selections_bulk", "pileplan_set_cpt_selection_settings_bulk"]) {
    const tool = siteToolDefinitions().find(tool => tool.name === name);
    assert.equal((tool?.inputSchema.properties.changes as { maxItems: number }).maxItems, 500);
  }
});
