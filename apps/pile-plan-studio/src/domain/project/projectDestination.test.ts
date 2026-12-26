import assert from "node:assert/strict";
import { test } from "node:test";
import { ifcxFileName, isProjectDestination, projectOpenFilter, projectSaveFilter, decodeProject } from "./projectDestination.ts";

test("only IFCX can be written, including when a name comes from a native dialog", () => {
  assert.deepEqual(projectOpenFilter.extensions, ["ifcx", "ifcpp"]);
  assert.deepEqual(projectSaveFilter.extensions, ["ifcx"]);
  for (const name of ["Plan.ifcx", "C:\\Root.ifcpp\\Plan.IFCX", "/a/b.Plan.iFcX"]) {
    assert.ok(isProjectDestination(name), name);
  }
  for (const name of ["Plan", "Plan.IFCPP", "Plan.ifcx.IfCpP", "Plan.IfCpp.IFCX", "Plan.ifcx.ifcx",
    "Plan.ifcpp.backup.ifcx", "Plan.IFCCAD.ifcx", "Plan.IfCcAd", "Plan.ifcx.json", ".ifcx", ".ifcpp", "Plan.ifcx "]) {
    assert.equal(isProjectDestination(name), false, name);
  }
  for (const name of ["Plan", "Plan.IFCPP", "Plan.ifcx.IFCPP", "Plan.iFcX.ifcx", "Plan.IfCcAd", " Plan.IfCpP "]) {
    assert.equal(ifcxFileName(name), "Plan.ifcx");
  }
  assert.equal(ifcxFileName(".ifcpp"), "");
});

test("reading a browser file preserves its UTF-8 BOM and rejects corrupt bytes", () => {
  assert.equal(decodeProject(new TextEncoder().encode("\ufeff{}\r\n")), "\ufeff{}\r\n");
  assert.throws(() => decodeProject(new Uint8Array([0xff])));
});
