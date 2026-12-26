import type { ProjectDocumentOutcome } from "../core/projectDocumentContract.ts";

export function readTestDocument(contents: string): Extract<ProjectDocumentOutcome, { status: "valid" }>;
