import { ContractError, ERROR_CODES } from "./contracts/runtime-errors.js";

/**
 * Stage 5.6 — Nest Manager UI integration status DTO.
 *
 * Composes the optional Stage 4/5 managers into a safe, serializable snapshot
 * for the read-only Browser Runtime page. Only ids, states and bounded codes
 * leave this module: no executable paths, profile directories or secrets.
 * When no manager is attached the status is honestly `available: false` rather
 * than an invented healthy/empty runtime.
 */
export function createBrowserRuntimeStatus({
  engineStore,
  processManager,
  cdpManager,
  sessionManager,
  healthMonitor,
  now = () => new Date(),
} = {}) {
  for (const [name, value, method] of [
    ["engineStore", engineStore, "listEngines"],
    ["processManager", processManager, "list"],
    ["cdpManager", cdpManager, "list"],
    ["sessionManager", sessionManager, "list"],
    ["healthMonitor", healthMonitor, "sample"],
  ]) {
    if (value !== undefined && (typeof value !== "object" || value === null || typeof value[method] !== "function")) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `browser runtime ${name} must expose ${method}()`);
    }
  }
  if (typeof now !== "function") throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "now must be a function");
  const configured = Boolean(engineStore || processManager || cdpManager || sessionManager || healthMonitor);

  function safeList(source, mapper) {
    if (!source) return Object.freeze([]);
    let rows;
    try { rows = source(); } catch { rows = []; }
    return Object.freeze((Array.isArray(rows) ? rows : []).map(mapper));
  }

  function snapshot() {
    const at = new Date(now()).toISOString();
    if (!configured) {
      return Object.freeze({
        available: false,
        reason: "browser runtime is not configured",
        at,
        engines: Object.freeze([]),
        preferredEngine: null,
        processes: Object.freeze([]),
        cdpConnections: Object.freeze([]),
        sessions: Object.freeze([]),
        health: null,
      });
    }
    const engines = safeList(engineStore && (() => engineStore.listEngines()), (engine) => Object.freeze({
      id: typeof engine?.engineId === "string" ? engine.engineId : null,
      name: typeof engine?.displayName === "string" ? engine.displayName : null,
      management: typeof engine?.management === "string" ? engine.management : null,
      enabled: engine?.enabled === true,
      status: typeof engine?.status === "string" ? engine.status : "unknown",
      version: typeof engine?.version === "string" ? engine.version : null,
      previousVersion: typeof engine?.previousVersion === "string" ? engine.previousVersion : null,
      pinnedVersion: typeof engine?.pinnedVersion === "string" ? engine.pinnedVersion : null,
      reason: typeof engine?.reason === "string" ? engine.reason.slice(0, 200) : null,
    }));
    const processes = safeList(processManager && (() => processManager.list()), (entry) => Object.freeze({
      processId: typeof entry?.processId === "string" ? entry.processId : null,
      engineId: typeof entry?.engineId === "string" ? entry.engineId : null,
      state: typeof entry?.state === "string" ? entry.state : "unknown",
    }));
    const cdpConnections = safeList(cdpManager && (() => cdpManager.list()), (entry) => Object.freeze({
      connectionId: typeof entry?.connectionId === "string" ? entry.connectionId : null,
      state: typeof entry?.state === "string" ? entry.state : "unknown",
    }));
    const sessions = safeList(sessionManager && (() => sessionManager.list()), (entry) => Object.freeze({
      browserSessionId: typeof entry?.browserSessionId === "string" ? entry.browserSessionId : null,
      status: typeof entry?.status === "string" ? entry.status : "unknown",
      code: typeof entry?.code === "string" ? entry.code : null,
    }));
    let health = null;
    if (healthMonitor) {
      try {
        const report = healthMonitor.sample();
        if (report && typeof report === "object") {
          health = Object.freeze({
            at: typeof report.at === "string" ? report.at : null,
            status: typeof report.status === "string" ? report.status : "unknown",
            counts: Object.freeze({
              healthy: Number.isInteger(report.counts?.healthy) ? report.counts.healthy : 0,
              degraded: Number.isInteger(report.counts?.degraded) ? report.counts.degraded : 0,
              unhealthy: Number.isInteger(report.counts?.unhealthy) ? report.counts.unhealthy : 0,
              unknown: Number.isInteger(report.counts?.unknown) ? report.counts.unknown : 0,
            }),
          });
        }
      } catch {
        health = Object.freeze({ at: null, status: "unknown", counts: Object.freeze({ healthy: 0, degraded: 0, unhealthy: 0, unknown: 0 }) });
      }
    }
    let preferredEngine = null;
    if (engineStore && typeof engineStore.preferredEngine === "function") {
      try {
        const preferred = engineStore.preferredEngine();
        if (
          preferred
          && typeof preferred === "object"
          && typeof preferred.engineId === "string"
          && ["system", "installed", "download-required"].includes(preferred.source)
        ) {
          preferredEngine = Object.freeze({
            engineId: preferred.engineId,
            source: preferred.source,
            requiresDownload: preferred.requiresDownload === true,
          });
        }
      } catch {
        preferredEngine = null;
      }
    }
    return Object.freeze({
      available: true,
      reason: null,
      at,
      engines,
      preferredEngine,
      processes,
      cdpConnections,
      sessions,
      health,
    });
  }

  return Object.freeze({ snapshot });
}
