import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { initSync, read_project_document } from "../core/wasm/pile-plan-wasm/pile_plan_wasm.js";
import { projectDocumentOutcomeFromCore, ProjectDocumentReadError } from "../core/projectDocumentContract.ts";

initSync({ module: readFileSync(resolve(import.meta.dirname, "../core/wasm/pile-plan-wasm/pile_plan_wasm_bg.wasm")) });

export function readTestDocument(contents) {
  const result = projectDocumentOutcomeFromCore({ status: "valid", ...read_project_document({ contents }) });
  if (result.status === "invalid") throw new ProjectDocumentReadError(result.error);
  return result;
}
