import { readProjectDocumentCore, readProjectPackageCore } from "../../core/projectCoreClient.ts";
import { prepareOpenedProject } from "../../domain/project/openedProject.ts";
import { decodeProject, isProjectPackage } from "../../domain/project/projectDestination.ts";
import type { ProjectState } from "../../domain/project/projectState.ts";

export type ProjectText = {
  contents: string;
  /** The layers of an IFCX section package. Its text is a new document: the package stays as it is. */
  layers?: string[];
};

/** The text of a project file, whether it is IFCX JSON or a section package. */
export async function projectText(bytes: ArrayBuffer | Uint8Array): Promise<ProjectText> {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (!isProjectPackage(data)) return { contents: decodeProject(data) };
  const { text, layers } = await readProjectPackageCore(data);
  return { contents: text, layers };
}

/** `path` is the file of the package, when this computer has it. */
export async function prepareProjectText(contents: string, layers?: string[], path: string | null = null): Promise<ProjectState> {
  const state = await prepareOpenedProject(contents, { initializeDefaultPiles: false }, {
    readProjectDocument: readProjectDocumentCore,
  });
  return layers ? { ...state, fileSchema: { ...state.fileSchema!, package: { path, layers } } } : state;
}
