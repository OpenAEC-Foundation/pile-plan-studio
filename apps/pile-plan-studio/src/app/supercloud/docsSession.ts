import { projectText } from "../project/projectBytes.ts";
import { isProjectDestination, type MergeProject } from "../../domain/project/projectDestination.ts";

export type HostVersion = string | number;
export type HostFileRef = { id: string; name: string; version: HostVersion };
export type DocsFile = HostFileRef & {
  readOnly: boolean;
  /** The layers of a section package. The project is saved as another file. */
  layers?: string[];
};

export interface SiteHost {
  taal?: string;
  thema?: string;
  initialFileId?: string;
  open(id: string, version?: HostVersion): Promise<DocsFile & { bytes: Uint8Array | ArrayBuffer }>;
  save(bytes: Uint8Array, options: { id?: string; name?: string; expectedVersion?: HostVersion }): Promise<HostFileRef>;
  list(): Promise<{ id: string; name: string; modified: string }[]>;
  versions(id: string): Promise<{ version: HostVersion; modified: string; author?: string }[]>;
  settings?: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<unknown>;
    delete(key: string): Promise<unknown>;
  };
}

declare global {
  interface Window { openaecHost?: SiteHost }
}

export function createDocsSession() {
  let current: DocsFile | null = null;
  let opened: string | undefined;
  let generation = 0;
  let saving = false;

  async function read(host: SiteHost, id: string) {
    const { bytes, ...file } = await host.open(id);
    const { contents, layers } = await projectText(bytes);
    return { file: { ...file, ...(layers && { layers }) }, contents };
  }

  return {
    get file() { return current; },
    read,
    install(file: DocsFile | null, text?: string) {
      current = file;
      opened = text;
      generation++;
    },
    async save(host: SiteHost, contents: string, name: string, saveAs: boolean, merge: MergeProject) {
      if (current?.readOnly && !saveAs) throw new Error("Docs file is read-only");
      if (saving) throw new Error("Save already in progress");
      saving = true;
      const started = generation;
      try {
        let output = contents;
        let options: Parameters<SiteHost["save"]>[1];
        if (current && !saveAs && !current.layers && isProjectDestination(current.name)) {
          const latest = await read(host, current.id);
          if (started !== generation) return null;
          if (latest.file.id !== current.id || !isProjectDestination(latest.file.name) || latest.file.readOnly || latest.file.layers || opened === undefined) {
            throw new Error("The original project is unavailable");
          }
          output = await merge(opened, latest.contents, contents);
          options = { id: current.id, expectedVersion: latest.file.version };
        } else {
          if (!isProjectDestination(name)) throw new Error("Expected an .ifcx destination");
          if (current?.layers && name.toLowerCase() === current.name.toLowerCase()) {
            throw new Error("Choose another name: the original is a section package and stays as it is");
          }
          options = { name };
        }
        if (started !== generation) return null;
        const saved = await host.save(new TextEncoder().encode(output), options);
        if (generation !== started) return null;
        current = { ...saved, readOnly: false };
        opened = contents;
        generation++;
        return current;
      } finally {
        saving = false;
      }
    },
  };
}