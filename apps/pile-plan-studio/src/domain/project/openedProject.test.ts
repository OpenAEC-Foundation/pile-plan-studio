import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { ProjectDocumentReadError } from "../../core/projectDocumentContract.ts";
import type { IfcppProject } from "../../core/projectFile.ts";
import {
  canonicalProjectForTest,
  projectTipLevelKeysForTest,
} from "../../core/projectTestSupport.ts";
import { prepareOpenedProject, projectFileSchema } from "./openedProject.ts";

const sampleProjectText = readFileSync(
  new URL("../../../../../sample_project/sample_project.ifcpp", import.meta.url),
  "utf8",
);

function canonicalProject(): IfcppProject {
  const project = canonicalProjectForTest(sampleProjectText);
  project.settings.load_point_grouping ??= {
    automatic: true,
    max_edge_distance_mm: 1_200,
  };
  return project;
}

function validProjectOutcome() {
  const project = canonicalProject();
  return {
    status: "valid" as const,
    project,
    keys: projectTipLevelKeysForTest(project),
  };
}

describe("opened project preparation", () => {
  it("constructs replacement state from one canonical read result", async () => {
    let readCount = 0;
    const project = await prepareOpenedProject(
      sampleProjectText,
      { initializeDefaultPiles: false },
      {
        readProjectDocument: async () => {
          readCount += 1;
          return validProjectOutcome();
        },
      },
    );

    assert.equal(project.name, "Sample Project");
    assert.equal(readCount, 1);
  });

  it("reads the schema version from the import, else from the header", () => {
    const uri = "https://github.com/OpenAEC-Foundation/ifcx-schema/releases/download/v2026.52.1/openaec.ifcx";
    const read = (openaecSchema?: string, imported = uri) =>
      projectFileSchema(JSON.stringify({ header: { openaecSchema }, imports: [{ uri: imported }] }));
    assert.deepEqual(read(), { version: "2026.52.1", conflictingVersion: null });
    assert.deepEqual(read("2026.52.1"), { version: "2026.52.1", conflictingVersion: null });
    assert.deepEqual(read("2026.52.0"), { version: "2026.52.1", conflictingVersion: "2026.52.0" });
    assert.deepEqual(read("2026.52.0", "urn:example:ifcpp:1.0.0"), { version: "2026.52.0", conflictingVersion: null });
    assert.deepEqual(read(undefined, "urn:example:ifcpp:1.0.0"), { version: null, conflictingVersion: null });
    assert.deepEqual(projectFileSchema(sampleProjectText), { version: "2026.52.1", conflictingVersion: null });
  });

  it("rejects a structured core error before replacing project state", async () => {
    await assert.rejects(
      prepareOpenedProject(
        sampleProjectText,
        { initializeDefaultPiles: false },
        {
          readProjectDocument: async () => ({
            status: "invalid",
            error: {
              code: "duplicate-load-point-positions",
              positions: [{
                xMm: 10,
                yMm: 20,
                loadPoints: [{ id: 1, name: "A" }, { id: 2, name: "B" }],
              }],
            },
          }),
        },
      ),
      (error: unknown) => (
        error instanceof ProjectDocumentReadError
        && error.details.code === "duplicate-load-point-positions"
      ),
    );
  });

  it("preserves a malformed schema-five group override as a structured open error", async () => {
    await assert.rejects(
      prepareOpenedProject(
        sampleProjectText,
        { initializeDefaultPiles: false },
        {
          readProjectDocument: async () => ({
            status: "invalid",
            error: {
              code: "invalid-load-point-group-overrides",
              errors: [{
                collection: "manual_groups",
                index: 0,
                loadPointIds: [1, 99],
                reason: "unknown_load_point",
              }],
            },
          }),
        },
      ),
      (error: unknown) => (
        error instanceof ProjectDocumentReadError
        && error.details.code === "invalid-load-point-group-overrides"
      ),
    );
  });
});
