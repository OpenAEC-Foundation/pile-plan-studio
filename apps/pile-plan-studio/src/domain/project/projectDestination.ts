export const projectOpenFilter = { name: "IFCX / IFCPP", extensions: ["ifcx", "ifcpp"] };
export const projectSaveFilter = { name: "IFCX", extensions: ["ifcx"] };

export function isProjectDestination(path: string): boolean {
  const name = path.split(/[\\/]/).pop() ?? "";
  return /\.ifcx$/i.test(name) && !!name.slice(0, -5).trim()
    && !/\.(?:ifcpp|ifccad|ifcx)(?:\.|$)/i.test(name.slice(0, -5));
}

export function ifcxFileName(input: string): string {
  const name = input.trim().replace(/(?:\.(?:ifcpp|ifccad|ifcx))+$/i, "").trim();
  return name ? name + ".ifcx" : "";
}

export type MergeProject = (opened: string, current: string, edited: string) => Promise<string>;

export function decodeProject(bytes: ArrayBuffer | Uint8Array): string {
  // Retain a leading BOM: it is part of the original byte sequence.
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
}
