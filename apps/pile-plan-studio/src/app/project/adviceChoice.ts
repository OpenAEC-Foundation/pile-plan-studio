import { readProjectWithAdviceCore, writeProjectDocumentCore } from "../../core/projectCoreClient.ts";
import { prepareOpenedProject } from "../../domain/project/openedProject.ts";
import type { ProjectState } from "../../domain/project/projectState.ts";
import { projectDraftFromState } from "./projectLifecycleController.ts";

/** The same project with these foundation advices from its file. The next save records the choice. */
export async function chooseProjectAdvice(state: ProjectState, advice: string[]): Promise<ProjectState> {
  const text = await writeProjectDocumentCore(projectDraftFromState(state));
  const next = await prepareOpenedProject(text, { initializeDefaultPiles: false }, {
    readProjectDocument: contents => readProjectWithAdviceCore(contents, advice),
  });
  const { package: from } = state.fileSchema ?? {};
  return from ? { ...next, fileSchema: { ...next.fileSchema!, package: from } } : next;
}
