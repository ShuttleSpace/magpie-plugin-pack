import { readFileSync } from "node:fs";
import { createControlCenterServer } from "./http.js";
import { createControlCenterService } from "./service.js";
import { createBrowserRuntimeStatus } from "../browser-runtime/runtime-status.js";
import { createEngineStore } from "../browser-runtime/engine-store.js";
import { DEFAULT_CONFIG } from "../config/defaults.js";

export const PLUGIN_INFO = Object.freeze((() => {
  const pkg = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8"));
  return {
    name: "magpie-nest-manager",
    version: typeof pkg.version === "string" ? pkg.version : "0.0.0",
    defaultPort: Number.isInteger(pkg.magpie?.page?.service?.port) ? pkg.magpie.page.service.port : 3487,
  };
})());

let runningHandle = null;
let exitHookInstalled = false;

function installExitHook() {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  process.once("exit", () => {
    try { runningHandle?.stop(); } catch { /* process is exiting */ }
  });
}

function resolvePort(options) {
  const raw = options?.port ?? PLUGIN_INFO.defaultPort;
  const port = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("magpie-nest-manager port must be an integer between 1 and 65535");
  }
  return port;
}

/**
 * Host lifecycle for the magpie-nest-manager page service. A port already held by
 * another listener is refused: an unauthenticated ping never claims or reuses
 * an existing service.
 */
export async function startNestManagerPlugin({
  options = {},
  fetchImpl = globalThis.fetch,
  hostSecret = process.env.MAGPIE_SERVICE_SECRET,
  browserRuntime,
  bindRetryAttempts = 20,
  bindRetryDelayMs = 250,
} = {}) {
  const port = resolvePort(options);
  if (runningHandle?.running) {
    if (runningHandle.port === port) return runningHandle;
    await runningHandle.stop();
  }
  const server = createControlCenterServer({
    port,
    service: createControlCenterService({
      fetchImpl,
      browserRuntime: browserRuntime ?? { engineStore: createEngineStore({ config: DEFAULT_CONFIG }) },
      fallback: browserRuntime?.fallback ?? browserRuntime?.failover ?? null,
    }),
    serviceInfo: { name: PLUGIN_INFO.name, version: PLUGIN_INFO.version },
    hostSecret,
  });
  // A plugin reload can briefly overlap the previous instance's listener.
  for (let attempt = 0; ; attempt += 1) {
    try {
      await server.start();
      break;
    } catch (error) {
      if (error?.code === "EADDRINUSE" && attempt < bindRetryAttempts) {
        await new Promise((resolve) => setTimeout(resolve, bindRetryDelayMs));
        continue;
      }
      if (error?.code === "EADDRINUSE") throw new Error(`magpie-nest-manager port ${port} is already in use`);
      throw new Error("magpie-nest-manager service could not start");
    }
  }
  installExitHook();
  const handle = Object.freeze({
    port: server.port,
    url: server.url,
    adopted: false,
    get running() { return server.running; },
    stop: () => server.stop(),
  });
  runningHandle = handle;
  return handle;
}

/**
 * The single Magpie plugin entry. The host invokes each exported function on
 * load, so this module must export no helper functions.
 *
 * Missing Host credentials must not crash plugin loading: the page boot then
 * stays on the "authenticated Host Bridge required" state instead of taking the
 * whole plugin down.
 */
export async function MagpieNestManagerPlugin(_input, options = {}) {
  try {
    const handle = await startNestManagerPlugin({ options });
    return {
      name: PLUGIN_INFO.name,
      version: PLUGIN_INFO.version,
      service: { port: handle.port, url: handle.url, adopted: handle.adopted },
      stop: () => handle.stop(),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      name: PLUGIN_INFO.name,
      version: PLUGIN_INFO.version,
      unavailable: true,
      reason: message,
      stop() {},
    };
  }
}
