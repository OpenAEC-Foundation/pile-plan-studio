import { expect, test } from "vitest";
// @ts-expect-error The app itself has no Node types.
import { readFileSync } from "node:fs";
import { initSync } from "../../core/wasm/pile-plan-wasm/pile_plan_wasm.js";
import * as module from "../../module/module.ts";
import commands from "../../module/commands.json" with { type: "json" };
import { execute, getState, NotNow, startSession, type Command } from "../../openaec-kit/session.ts";
import { keepSample } from "./sampleProject.ts";

initSync({ module: readFileSync("src/core/wasm/pile-plan-wasm/pile_plan_wasm_bg.wasm") });

async function openSample() {
  await execute("project.sample");
  await keepSample();
}

test("the example opens without unsaved changes, and an edit of it is not dropped without asking", async () => {
  let asked = 0;
  let answer = false;
  await startSession({
    commands: commands as Command[], module, kinds: ["ifcx"], say: () => {},
    mayDrop: async () => { asked++; return answer; },
  });

  await openSample();
  expect(asked).toBe(0);
  expect(module.getProject().loadPoints).toHaveLength(328);
  expect(getState()).toMatchObject({ unsaved: false, canUndo: false, path: null });

  const name = module.getProject().name;
  await execute("project.update", { name: "Edited example", pile_head_level_m: -0.5, currency_code: "EUR" });
  expect(getState().unsaved).toBe(true);
  await expect(openSample()).rejects.toBeInstanceOf(NotNow);
  expect(module.getProject().name).toBe("Edited example");
  expect(getState().unsaved).toBe(true);
  expect(asked).toBe(1);

  answer = true;
  await openSample();
  expect(asked).toBe(2);
  expect(module.getProject().name).toBe(name);
  expect(getState().unsaved).toBe(false);
}, 60_000);
