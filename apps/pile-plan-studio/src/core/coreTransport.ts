import type { InvokeArgs } from "@tauri-apps/api/core";
import { host } from "../openaec-kit/host.ts";

// The command bundle has the native kernel but no Tauri webview or event loop.
// An embedded site also supplies openaecHost, but only the native command
// host can dispatch Rust calls. Document hosts run the browser WASM kernel.
const headless = typeof (globalThis as { openaecHost?: { call?: unknown } }).openaecHost?.call === "function";
type Desktop = { invoke: typeof invokeDesktop; listen: typeof listenDesktop };
let desktop: Desktop;
export function setDesktopTransport(transport: Desktop) {
  desktop = transport;
}

const wasmInitializations = new WeakMap<() => Promise<unknown>, Promise<void>>();

export function isTauriRuntime(): boolean {
  // WebView2 can inject the host application's Tauri globals into its iframes.
  return headless || typeof window !== "undefined" && window.top === window && "__TAURI_INTERNALS__" in window;
}

export function initializeWasm(initialize: () => Promise<unknown>): Promise<void> {
  let pending = wasmInitializations.get(initialize);
  if (!pending) {
    pending = Promise.resolve().then(initialize).then(() => undefined).catch(error => {
      wasmInitializations.delete(initialize);
      throw error;
    });
    wasmInitializations.set(initialize, pending);
  }
  return pending;
}

// The headless host uses JSON. Unlike Tauri IPC it serializes typed arrays
// as objects with numeric keys, including those nested inside a source list.
function nativeArguments(value: unknown): unknown {
  if (value instanceof Uint8Array) return Array.from(value);
  if (Array.isArray(value)) return value.map(nativeArguments);
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, nativeArguments(item)]));
  }
  return value;
}

export async function invokeDesktop<T>(command: string, args: InvokeArgs): Promise<T> {
  if (headless) {
    const reply = await host.call<{ result: T; error?: unknown }>(command, nativeArguments(args));
    if ("error" in reply) throw reply.error;
    return reply.result;
  }
  return desktop.invoke<T>(command, args);
}

export function listenDesktop(event: string, handler: () => void): Promise<() => void> {
  return desktop.listen(event, handler);
}
