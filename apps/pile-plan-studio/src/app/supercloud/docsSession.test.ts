import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { initSync } from "../../core/wasm/pile-plan-wasm/pile_plan_wasm.js";
import { createDocsSession, type SiteHost } from "./docsSession.ts";

const merge = async (_opened: string, _current: string, edited: string) => edited;

function fixture(readOnly = false) {
  const requests: Array<Parameters<SiteHost["save"]>[1]> = [];
  const host: SiteHost = {
    open: async (id) => ({ id, name: "Plan.ifcx", version: id === "copy" ? 1 : 3, readOnly, bytes: new TextEncoder().encode("palenplan") }),
    list: async () => [],
    versions: async () => [],
    save: async (_bytes, options) => {
      requests.push(options);
      return { id: "copy", name: "Plan (copy).ifcx", version: 1 };
    },
  };
  return { host, requests, session: createDocsSession() };
}

test("a Docs save uses the opened version and adopts the host's conflict copy", async () => {
  const { host, requests, session } = fixture();
  const opened = await session.read(host, "plan");
  assert.equal(opened.contents, "palenplan");
  session.install(opened.file, opened.contents);
  const saved = await session.save(host, "updated", "unused.ifcx", false, merge);
  assert.deepEqual(requests, [{ id: "plan", expectedVersion: 3 }]);
  assert.deepEqual(saved, { id: "copy", name: "Plan (copy).ifcx", version: 1, readOnly: false });
  await session.save(host, "again", "unused.ifcx", false, merge);
  assert.deepEqual(requests[1], { id: "copy", expectedVersion: 1 });
});

test("read-only Docs projects can be saved as a new file only", async () => {
  const { host, requests, session } = fixture(true);
  session.install((await session.read(host, "plan")).file, "palenplan");
  await assert.rejects(session.save(host, "updated", "New.ifcx", false, merge), /read.only/i);
  assert.deepEqual(requests, []);
  await session.save(host, "updated", "New.ifcx", true, merge);
  assert.deepEqual(requests, [{ name: "New.ifcx" }]);
});

test("a failed Docs save leaves the opened version in place", async () => {
  const { host, requests, session } = fixture();
  session.install((await session.read(host, "plan")).file, "palenplan");
  await assert.rejects(session.save({ ...host, save: async () => { throw new Error("offline"); } },
    "updated", "New.ifcx", false, merge), /offline/);
  await session.save(host, "retry", "New.ifcx", false, merge);
  assert.deepEqual(requests, [{ id: "plan", expectedVersion: 3 }]);
});

test("a late Docs save cannot rebind a replacement project", async () => {
  const { host, session } = fixture();
  session.install((await session.read(host, "plan")).file, "palenplan");
  const replacement = (await session.read(host, "replacement")).file;
  const pending = session.save(host, "updated", "New.ifcx", false, merge);
  session.install(replacement);
  assert.equal(await pending, null);
});

test("Docs merges with the newest version and preserves our own next ancestor", async () => {
  const { host, session } = fixture();
  const writes: string[] = [];
  session.install({ id: "p", name: "project.ifcx", version: 1, readOnly: false }, "original");
  host.open = async id => ({
    id, name: "project.ifcx", version: 3 + writes.length, readOnly: false,
    bytes: new TextEncoder().encode(writes.at(-1) ?? "peer"),
  });
  host.save = async (bytes, options) => {
    assert.deepEqual(options, { id: "p", expectedVersion: 3 + writes.length });
    writes.push(new TextDecoder().decode(bytes));
    return { id: "p", name: "project.ifcx", version: 3 + writes.length };
  };
  await session.save(host, "ours", "", false, async (opened, current, edited) => {
    assert.deepEqual([opened, current, edited], ["original", "peer", "ours"]);
    return "combined";
  });
  await assert.rejects(session.save(host, "next", "", false, async (opened, current) => {
    assert.deepEqual([opened, current], ["ours", "combined"]);
    throw new Error("conflict at Name");
  }), /Name/);
  assert.deepEqual(writes, ["combined"]);
});

test("Docs imports a legacy project without ever writing it in place", async () => {
  const { host, requests, session } = fixture();
  session.install({ id: "old", name: "Plan.IfCpP", version: 9, readOnly: false }, "legacy");
  await assert.rejects(session.save(host, "new", "Plan.IFCPP.ifcx", false, merge), /ifcx/);
  await session.save(host, "new", "Plan.ifcx", false, merge);
  assert.deepEqual(requests, [{ name: "Plan.ifcx" }]);
});

test("a section package from Docs is saved as another file, never over the original", async () => {
  initSync({ module: readFileSync(new URL("../../core/wasm/pile-plan-wasm/pile_plan_wasm_bg.wasm", import.meta.url)) });
  const { host, requests, session } = fixture();
  const bytes = readFileSync(new URL("../../../../../schemas/ifcpp/fixtures/shared-building-package.ifcx", import.meta.url));
  const packed: SiteHost = { ...host, open: async id => ({ id, name: "Plan.ifcx", version: 1, readOnly: false, bytes }) };
  const { file, contents } = await session.read(packed, "plan");
  assert.equal(file.layers?.length, 4);
  assert.ok(JSON.parse(contents).data.length);
  session.install(file, contents);
  await assert.rejects(session.save(packed, "edited", "plan.ifcx", false, merge), /another name/);
  assert.deepEqual(requests, []);
  await session.save(packed, "edited", "Edited.ifcx", false, merge);
  assert.deepEqual(requests, [{ name: "Edited.ifcx" }]);
  assert.equal(session.file?.layers, undefined);
});
