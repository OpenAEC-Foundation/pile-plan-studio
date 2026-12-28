import {
  ProjectDocumentReadError,
  type ProjectDocumentOutcome,
  type ProjectOpenReport,
} from "../../core/projectDocumentContract.ts";
import { createInitialProjectState, type ProjectState } from "./projectState.ts";

export type ProjectFileSchema = {
  /** Release of the shared OpenAEC schema, or null for files from before it was recorded. */
  version: string | null;
  /** The version in the header, when it contradicts the import that takes precedence. */
  conflictingVersion: string | null;
  sharedWithoutPlan?: boolean;
  /** What a file of another application gave, and what was missing. */
  report?: ProjectOpenReport;
  /** The project came from a section package, which this application cannot write. */
  package?: { path: string | null; layers: string[] };
};

export type OpenedProjectValidators = {
  readProjectDocument(text: string): Promise<ProjectDocumentOutcome>;
};

export async function prepareOpenedProject(
  text: string,
  options: Parameters<typeof createInitialProjectState>[1],
  validators: OpenedProjectValidators,
): Promise<ProjectState> {
  const validated = await validateOpenedProject(text, validators);
  return {
    ...createInitialProjectState(validated.project, options, validated.keys),
    fileSchema: {
      ...projectFileSchema(text, validated.openReport),
      ...(validated.openReport && { report: validated.openReport }),
    },
  };
}

export function projectFileSchema(text: string, report?: ProjectOpenReport): ProjectFileSchema {
  const { header, imports = [], data } = JSON.parse(text.replace(/^\uFEFF/, "")) as {
    header?: { openaecSchema?: unknown };
    imports?: { uri: string }[];
    data?: { attributes?: Record<string, unknown> }[];
  };
  const declared = typeof header?.openaecSchema === "string" ? header.openaecSchema : null;
  const imported = imports
    .map(({ uri }) => /\/ifcx-schema\/releases\/download\/v([\d.]+)\/openaec\.ifcx$/.exec(uri)?.[1])
    .find(version => version !== undefined) ?? null;
  return {
    ...(header && Array.isArray(data) && !report?.pile_plans && !data.some(node => node.attributes?.["openaec::opps::document"])
      ? { sharedWithoutPlan: true } : {}),
    version: imported ?? declared,
    conflictingVersion: imported !== null && declared !== imported ? declared : null,
  };
}

export async function validateOpenedProject(
  text: string,
  validators: OpenedProjectValidators,
): Promise<Extract<ProjectDocumentOutcome, { status: "valid" }>> {
  const outcome = await validators.readProjectDocument(text);
  if (outcome.status === "invalid") {
    throw new ProjectDocumentReadError(outcome.error);
  }
  return outcome;
}
