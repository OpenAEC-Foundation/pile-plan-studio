import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { invokeCompressedAnalysis, supportsCompressedAnalysis } from "./compressedAnalysisTransport.ts";
import { setDesktopTransport } from "./coreTransport.ts";

setDesktopTransport({
  invoke: (command, args) => supportsCompressedAnalysis(command)
    ? invokeCompressedAnalysis(command, args) : invoke(command, args),
  listen: (event, handler) => listen(event, handler),
});
