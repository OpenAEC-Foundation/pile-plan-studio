import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  getProjectFileCommands,
  pilePlanExportFileName,
  projectFileName,
  saveBinaryExport,
  saveGeneratedFile,
  savePreparedFile,
} from "./projectPersistence.ts";

describe("project persistence", () => {
  it("offers one save command and IFCX export in the browser", () => {
    assert.deepEqual(getProjectFileCommands(false), { save: true, saveAs: false, download: true, exit: false });
  });

  it("offers Save as on desktop and Docs, and Exit on desktop", () => {
    assert.deepEqual(getProjectFileCommands(true), { save: true, saveAs: true, download: false, exit: true });
    assert.deepEqual(getProjectFileCommands(false, true), { save: true, saveAs: true, download: false, exit: false });
  });

  it("creates a safe IFCX file name", () => {
    assert.equal(projectFileName("LIS Gebouw"), "LIS-Gebouw.ifcx");
    assert.equal(projectFileName(""), "pile-plan-project.ifcx");
  });

  it("creates safe pile plan export file names", () => {
    assert.equal(pilePlanExportFileName("Variant 2", "ifcx"), "Variant-2-CAD.ifcx");
    assert.equal(pilePlanExportFileName("Variant 2", "xlsx"), "Variant-2.xlsx");
    assert.equal(pilePlanExportFileName("  ", "csv"), "pile-plan.csv");
  });

  it("uses the desktop binary writer when running in Tauri", async () => {
    const writes: Array<{ fileName: string; bytes: number[] }> = [];

    const saved = await saveBinaryExport(
      {
        fileName: "project-pile-plan.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        extensions: [".xlsx"],
      },
      new Uint8Array([1, 2, 3]),
      {
        isDesktop: true,
        saveDesktop: async (options, bytes) => {
          writes.push({ fileName: options.fileName, bytes: [...bytes] });
          return true;
        },
      },
    );

    assert.equal(saved, true);
    assert.deepEqual(writes, [{ fileName: "project-pile-plan.xlsx", bytes: [1, 2, 3] }]);
  });

  it("opens the file picker before generating asynchronous file contents", async () => {
    const events: string[] = [];
    const blob = new Blob(["project"]);

    const saved = await saveGeneratedFile(
      { fileName: "project.ifcx", mimeType: "application/json", extensions: [".ifcx"] },
      async () => {
        events.push("generate");
        return blob;
      },
      {
        pickFile: async () => {
          events.push("pick");
          return {
            write: async (value) => {
              assert.equal(value, blob);
              events.push("write");
            },
          };
        },
        downloadFile: () => events.push("download"),
      },
    );

    assert.equal(saved, true);
    assert.deepEqual(events, ["pick", "generate", "write"]);
  });

  it("falls back to a browser download when no file picker is available", async () => {
    const downloads: Array<{ blob: Blob; fileName: string }> = [];
    const events: string[] = [];
    const blob = new Blob(["image"]);

    const saved = await saveGeneratedFile(
      { fileName: "view.png", mimeType: "image/png", extensions: [".png"] },
      async () => {
        events.push("generate");
        return blob;
      },
      {
        waitForPaint: async () => { events.push("paint"); },
        downloadFile: (value, fileName) => {
          events.push("download");
          downloads.push({ blob: value, fileName });
        },
        waitForDownloadHandoff: async () => { events.push("handoff"); },
      },
    );

    assert.equal(saved, true);
    assert.deepEqual(events, ["paint", "generate", "download", "handoff"]);
    assert.deepEqual(downloads, [{ blob, fileName: "view.png" }]);
  });

  it("paints the busy state before starting a prepared fallback download", async () => {
    const events: string[] = [];
    const saved = await savePreparedFile(
      { fileName: "project.ifcx", mimeType: "application/json", extensions: [".ifcx"] },
      new Blob(["project"]),
      {
        waitForPaint: async () => { events.push("paint"); },
        downloadFile: () => events.push("download"),
        waitForDownloadHandoff: async () => { events.push("handoff"); },
      },
    );

    assert.equal(saved, true);
    assert.deepEqual(events, ["paint", "download", "handoff"]);
  });

  it("keeps the temporary download link alive until the WebView accepts it", () => {
    const source = readFileSync(new URL("./projectPersistence.ts", import.meta.url), "utf8");
    assert.match(source, /window\.setTimeout\(\(\) => \{\s*link\.remove\(\);\s*URL\.revokeObjectURL\(url\);/);
    assert.doesNotMatch(source, /link\.click\(\);\s*link\.remove\(\);/);
  });
});

it("checks the selected IFCX file before writing and refuses late changes", async () => {
  const blob = new Blob(["ours"]);
  let name = "Plan.ifcpp.IFCX";
  let changed = false;
  const writes: string[] = [];
  const save = () => saveGeneratedFile({
    fileName: "Plan.ifcx", extensions: [".ifcx"], mimeType: "application/json",
    reconcile: async (target, generated) => new Blob([await target.text(), await generated.text()]),
  }, async () => blob, {
    downloadFile: () => assert.fail(),
    pickFile: async () => {
      let reads = 0;
      return { name, read: async () => new File(["peer"], name, { lastModified: changed ? ++reads : 1 }),
        write: async value => { writes.push(await value.text()); } };
    },
  });
  await assert.rejects(save(), /ifcx/);
  name = "Plan.IFCX";
  changed = true;
  await assert.rejects(save(), /changed/);
  assert.deepEqual(writes, []);
  changed = false;
  await save();
  assert.deepEqual(writes, ["peerours"]);
});
