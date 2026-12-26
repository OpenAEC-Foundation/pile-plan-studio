import { ifcxFileName, isProjectDestination } from "./projectDestination.ts";
import { invokeDesktop, isTauriRuntime } from "../../core/coreTransport.ts";

export type ProjectFileCommands = {
  save: boolean;
  saveAs: boolean;
  download: boolean;
  exit: boolean;
};

export type GeneratedFileOptions = {
  fileName: string;
  mimeType: string;
  extensions: string[];
  reconcile?: (current: File, generated: Blob) => Promise<Blob>;
};

type PickedFile = {
  name?: string;
  read?: () => Promise<File>;
  write: (blob: Blob) => Promise<void>;
};

export type FileSaveEnvironment = {
  pickFile?: (options: GeneratedFileOptions) => Promise<PickedFile | null>;
  downloadFile: (blob: Blob, fileName: string) => void;
  waitForPaint?: () => Promise<void>;
  waitForDownloadHandoff?: () => Promise<void>;
};

export type BinarySaveEnvironment = {
  isDesktop: boolean;
  saveDesktop?: (options: GeneratedFileOptions, bytes: Uint8Array) => Promise<boolean>;
  browser?: FileSaveEnvironment;
};

export function getProjectFileCommands(isDesktop: boolean, isPlatform = false): ProjectFileCommands {
  return {
    save: true,
    saveAs: isDesktop || isPlatform,
    download: !isDesktop && !isPlatform,
    exit: isDesktop && !isPlatform,
  };
}

export function projectFileName(projectName: string): string {
  const stem = ifcxFileName(projectName).slice(0, -5);
  return ifcxFileName(safeProjectName(stem) || "pile-plan-project");
}

export function pilePlanExportFileName(pilePlanName: string, format: "xlsx" | "csv" | "ifcx" | "dwg" | "dxf" | "pdf"): string {
  const safeName = safeProjectName(pilePlanName) || "pile-plan";
  if (format === "ifcx") return safeName + "-CAD.ifcx";
  return `${safeName}.${format}`;
}

export const isDesktopRuntime = isTauriRuntime;

export async function saveGeneratedFile(
  options: GeneratedFileOptions,
  createBlob: () => Promise<Blob>,
  environment: FileSaveEnvironment = browserFileSaveEnvironment(),
): Promise<boolean> {
  let pickedFile: PickedFile | null = null;
  if (environment.pickFile) {
    try {
      pickedFile = await environment.pickFile(options);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return false;
      throw error;
    }
    if (!pickedFile) return false;
  }

  if (options.reconcile && !isProjectDestination(options.fileName)) {
    throw new Error("Expected a single .ifcx extension");
  }
  if (!pickedFile) await environment.waitForPaint?.();
  let blob = await createBlob();
  if (pickedFile) {
    if (options.reconcile) {
      if (!pickedFile.read || !pickedFile.name || !isProjectDestination(pickedFile.name)) {
        throw new Error("Expected a single .ifcx extension");
      }
      const current = await pickedFile.read();
      blob = await options.reconcile(current, blob);
      const latest = await pickedFile.read();
      if (latest.size !== current.size || latest.lastModified !== current.lastModified) {
        throw new Error("The project changed again during save");
      }
    }
    await pickedFile.write(blob);
  } else {
    environment.downloadFile(blob, options.fileName);
    await environment.waitForDownloadHandoff?.();
  }
  return true;
}

export async function savePreparedFile(
  options: GeneratedFileOptions,
  blob: Blob,
  environment: FileSaveEnvironment = browserFileSaveEnvironment(),
): Promise<boolean> {
  if (!environment.pickFile) {
    await environment.waitForPaint?.();
    environment.downloadFile(blob, options.fileName);
    await environment.waitForDownloadHandoff?.();
    return true;
  }

  return environment.pickFile(options)
    .then(async (pickedFile) => {
      if (!pickedFile) return false;
      await pickedFile.write(blob);
      return true;
    })
    .catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") return false;
      throw error;
    });
}

export async function saveBinaryExport(
  options: GeneratedFileOptions,
  bytes: Uint8Array,
  environment: BinarySaveEnvironment = {
    isDesktop: isDesktopRuntime(),
  },
): Promise<boolean> {
  if (!environment.isDesktop) {
    const blobBytes = Uint8Array.from(bytes);
    return savePreparedFile(
      options,
      new Blob([blobBytes.buffer], { type: options.mimeType }),
      environment.browser ?? browserFileSaveEnvironment(),
    );
  }

  if (environment.saveDesktop) {
    return environment.saveDesktop(options, bytes);
  }

  const { save } = await import("@tauri-apps/plugin-dialog");
  const path = await save({
    defaultPath: options.fileName,
    filters: [{
      name: options.fileName,
      extensions: options.extensions.map((extension) => extension.replace(/^\./, "")),
    }],
  });
  if (!path) return false;

  const drawing = options.extensions.includes(".ifcx");
  if (drawing && !isProjectDestination(path)) throw new Error("Expected a single .ifcx extension");
  await invokeDesktop("write_binary_file", { path, contents: [...bytes], drawing });
  return true;
}

function safeProjectName(projectName: string): string {
  return projectName.trim().replace(/[^a-z0-9-_]+/gi, "-").replace(/^-+|-+$/g, "");
}

function browserFileSaveEnvironment(): FileSaveEnvironment {
  const picker = (window as Window & {
    showSaveFilePicker?: (options: unknown) => Promise<{
      name: string;
      getFile: () => Promise<File>;
      createWritable: () => Promise<{ write: (blob: Blob) => Promise<void>; close: () => Promise<void> }>;
    }>;
  }).showSaveFilePicker;

  return {
    pickFile: picker ? async (options) => {
      const handle = await picker({
        suggestedName: options.fileName,
        types: [{
          description: options.fileName,
          accept: { [options.mimeType]: options.extensions },
        }],
      });
      return {
        name: handle.name,
        read: () => handle.getFile(),
        write: async (blob) => {
          const writable = await handle.createWritable();
          await writable.write(blob);
          await writable.close();
        },
      };
    } : undefined,
    downloadFile: downloadBlob,
    waitForPaint: waitForBrowserPaint,
    waitForDownloadHandoff: () => new Promise((resolve) => window.setTimeout(resolve, 2000)),
  };
}

function waitForBrowserPaint(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()));
  });
}

export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  window.setTimeout(() => {
    link.remove();
    URL.revokeObjectURL(url);
  }, 1000);
}
