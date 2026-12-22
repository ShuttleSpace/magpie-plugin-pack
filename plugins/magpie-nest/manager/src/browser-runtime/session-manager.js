import { ContractError, ERROR_CODES, boundedText } from "./contracts/runtime-errors.js";
import { assertBrowserSession, normalizeSessionStatus } from "./contracts/browser-session.js";
import { transitionSessionLifecycle } from "./contracts/state-machines.js";
import { createRuntimeEvent } from "./contracts/runtime-events.js";
import {
  assertBrowserProfileId,
  createBrowserProfileId,
  createBrowserSessionId,
} from "./contracts/ids.js";
import { ENGINE_IDS } from "./contracts/engine-artifact.js";

/**
 * Stage 5.4 — Browser Session Manager.
 *
 * Composes the injected process manager (Stage 5.1), CDP connection manager
 * (Stage 5.2) and capability detector (Stage 5.3) into isolated browser
 * sessions. Every session owns a fresh profile id by default, its own browser
 * process and its own CDP connection; operations on one session never touch
 * another session's process, connection or state.
 */

export const SESSION_OPERATION_TIMEOUT_MS = 10_000;
export const SCREENSHOT_FORMATS = Object.freeze(["png", "jpeg"]);
const PROCESS_LOSS_EVENTS = new Set(["exited", "crashed", "failed"]);

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function snapshotOf(record) {
  const normalized = normalizeSessionStatus({
    browserSessionId: record.browserSessionId,
    browserProfileId: record.browserProfileId,
    engineId: record.engineId,
    status: record.status,
    ready: record.status === "ready",
  });
  return Object.freeze({ ...normalized, code: record.lastErrorCode ?? null });
}

function transition(record, to) {
  transitionSessionLifecycle(record.status, to);
  record.status = to;
}

function safeCode(error, fallback) {
  return error instanceof ContractError && typeof error.code === "string" && error.code ? error.code : fallback;
}

function wrapOperationError(error) {
  if (error instanceof ContractError) return error;
  return new ContractError(ERROR_CODES.SESSION_OPERATION_FAILED, "browser session operation failed");
}

function validateUrl(url) {
  if (typeof url !== "string" || !url.trim()) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "navigate requires a url");
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "navigate requires an absolute http(s) url");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "navigate only allows http(s) urls");
  }
  return parsed.toString();
}

export function createBrowserSessionManager({
  processManager,
  cdpManager,
  resolveCdpEndpoint,
  now = () => new Date(),
  cryptoImpl = globalThis.crypto,
  operationTimeoutMs = SESSION_OPERATION_TIMEOUT_MS,
  closeTimeoutMs = 2_000,
} = {}) {
  if (!processManager || typeof processManager.launch !== "function" || typeof processManager.stop !== "function" || typeof processManager.subscribe !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "session manager requires processManager (launch/stop/subscribe)");
  }
  if (!cdpManager || typeof cdpManager.connect !== "function" || typeof cdpManager.send !== "function" || typeof cdpManager.release !== "function" || typeof cdpManager.subscribe !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "session manager requires cdpManager (connect/send/release/subscribe)");
  }
  if (typeof resolveCdpEndpoint !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "session manager requires resolveCdpEndpoint");
  }
  if (!Number.isFinite(operationTimeoutMs) || operationTimeoutMs <= 0) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "operationTimeoutMs must be a positive number");
  }

  /** @type {Map<string, any>} */
  const records = new Map();
  const listeners = new Set();

  function emit(record, name, extra = {}) {
    const event = createRuntimeEvent(name, {
      browserSessionId: record.browserSessionId,
      browserProfileId: record.browserProfileId,
      engineId: record.engineId,
      ...extra,
    });
    for (const listener of listeners) {
      try { listener(event); } catch { /* listener failures never break session lifecycle */ }
    }
    return event;
  }

  function subscribe(listener) {
    if (typeof listener !== "function") {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, "subscribe requires a listener function");
    }
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function unwatch(record) {
    for (const unsubscribe of record.unsubscribers.splice(0)) {
      try { unsubscribe(); } catch { /* best effort */ }
    }
  }

  function watchProcess(record) {
    const unsubscribe = processManager.subscribe((event) => {
      if (!event || event.type !== "process" || !event.process) return;
      if (event.process.processId !== record.processId) return;
      if (!PROCESS_LOSS_EVENTS.has(event.event)) return;
      void handleResourceLoss(record, event.event === "exited" ? "PROCESS_EXITED" : event.event === "crashed" ? "PROCESS_CRASHED" : "PROCESS_FAILED");
    });
    record.unsubscribers.push(unsubscribe);
  }

  function watchConnection(record) {
    const unsubscribe = cdpManager.subscribe((event) => {
      if (!event || event.connectionId !== record.connectionId) return;
      if (event.event !== "failed") return;
      const code = typeof event.code === "string" && event.code ? boundedText(event.code, 80) : ERROR_CODES.CDP_DISCONNECTED;
      void handleResourceLoss(record, code);
    });
    record.unsubscribers.push(unsubscribe);
  }

  async function cleanupResources(record, { stopProcess = true } = {}) {
    unwatch(record);
    const connectionId = record.connectionId;
    record.connectionId = null;
    if (connectionId) {
      try { cdpManager.release(connectionId); } catch { /* best effort */ }
    }
    const processId = record.processId;
    record.processId = null;
    if (stopProcess && processId) {
      try {
        await processManager.stop(processId);
      } catch (error) {
        if (!(error instanceof ContractError) || error.code !== ERROR_CODES.PROCESS_NOT_FOUND) throw error;
      }
    }
  }

  async function handleResourceLoss(record, code) {
    if (record.closingInProgress) return;
    if (record.status === "closing" || record.status === "closed" || record.status === "failed") return;
    if (record.status !== "starting" && record.status !== "ready" && record.status !== "busy" && record.status !== "held") return;
    record.lastErrorCode = code;
    try { transition(record, "failed"); } catch { return; }
    emit(record, "session.failed", { code });
    try {
      await cleanupResources(record, { stopProcess: record.status === "starting" ? false : true });
    } catch { /* best effort during failure */ }
  }

  function sendCdp(record, method, params = {}, options = {}) {
    if (!record.connectionId) {
      throw new ContractError(ERROR_CODES.SESSION_INVALID_STATE, "browser session has no CDP connection");
    }
    return cdpManager.send(record.connectionId, method, params, { timeoutMs: operationTimeoutMs, ...options });
  }

  async function withOperation(record, operation) {
    if (record.status === "busy") {
      throw new ContractError(ERROR_CODES.SESSION_INVALID_STATE, "browser session is busy");
    }
    if (record.status !== "ready") {
      throw new ContractError(ERROR_CODES.SESSION_INVALID_STATE, `browser session is not ready (${record.status})`);
    }
    transition(record, "busy");
    try {
      return await operation();
    } catch (error) {
      throw wrapOperationError(error);
    } finally {
      if (record.status === "busy") {
        transition(record, "ready");
      }
    }
  }

  function buildSessionHandle(record) {
    const handle = {
      browserSessionId: record.browserSessionId,
      start: () => startSession(record),
      navigate: (options = {}) => withOperation(record, async () => {
        if (!isPlainObject(options)) throw new ContractError(ERROR_CODES.INVALID_REQUEST, "navigate requires an options object");
        const url = validateUrl(options.url);
        await sendCdp(record, "Page.enable");
        const result = await sendCdp(record, "Page.navigate", { url });
        if (typeof result?.errorText === "string" && result.errorText) {
          throw new ContractError(ERROR_CODES.SESSION_OPERATION_FAILED, `navigation failed: ${boundedText(result.errorText, 200)}`);
        }
        return Object.freeze({
          url,
          frameId: typeof result?.frameId === "string" ? result.frameId : null,
          loaderId: typeof result?.loaderId === "string" ? result.loaderId : null,
        });
      }),
      evaluate: (options = {}) => {
        if (!isPlainObject(options) || typeof options.expression !== "string" || !options.expression.trim() || options.expression.length > 100_000) {
          return Promise.reject(new ContractError(ERROR_CODES.INVALID_REQUEST, "evaluate requires a non-empty expression string (max 100000 chars)"));
        }
        return withOperation(record, async () => {
          const result = await sendCdp(record, "Runtime.evaluate", {
            expression: options.expression,
            returnByValue: options.returnByValue !== false,
            awaitPromise: options.awaitPromise !== false,
          });
          if (result?.exceptionDetails) {
            throw new ContractError(ERROR_CODES.SESSION_OPERATION_FAILED, "browser script evaluation raised an exception");
          }
          return Object.freeze({
            type: typeof result?.result?.type === "string" ? result.result.type : "undefined",
            value: result?.result?.value ?? null,
          });
        });
      },
      screenshot: (options = {}) => {
        if (!isPlainObject(options)) {
          return Promise.reject(new ContractError(ERROR_CODES.INVALID_REQUEST, "screenshot requires an options object"));
        }
        const format = options.format ?? "png";
        if (!SCREENSHOT_FORMATS.includes(format)) {
          return Promise.reject(new ContractError(ERROR_CODES.INVALID_REQUEST, "screenshot format must be png or jpeg"));
        }
        return withOperation(record, async () => {
          const result = await sendCdp(record, "Page.captureScreenshot", { format });
          if (typeof result?.data !== "string" || !result.data) {
            throw new ContractError(ERROR_CODES.SESSION_OPERATION_FAILED, "screenshot probe returned no image data");
          }
          return Object.freeze({ format, data: result.data });
        });
      },
      close: () => closeSession(record, { graceful: true }),
      terminate: () => closeSession(record, { graceful: false }),
    };
    assertBrowserSession(handle);
    return handle;
  }

  async function performClose(record, { graceful }) {
    if (record.status === "closed") return snapshotOf(record);
    if (record.status === "closing") return record.closingPromise ?? snapshotOf(record);
    if (record.status === "queued") {
      transition(record, "cancelled");
      record.status = "closed";
      emit(record, "session.closed", { code: "SESSION_CLOSED_BEFORE_START" });
      return snapshotOf(record);
    }
    if (record.status === "failed") {
      unwatch(record);
      try { await cleanupResources(record, { stopProcess: true }); } catch { /* best effort */ }
      transition(record, "closed");
      emit(record, "session.closed", { code: record.lastErrorCode ?? "SESSION_FAILED" });
      return snapshotOf(record);
    }
    record.closingInProgress = true;
    const closingPromise = (async () => {
      try {
        transition(record, "closing");
        let stopError = null;
        if (graceful && record.connectionId) {
          try {
            await sendCdp(record, "Browser.close", {}, { timeoutMs: closeTimeoutMs });
          } catch { /* graceful close is best effort; process stop below still cleans up */ }
        }
        try {
          await cleanupResources(record, { stopProcess: true });
        } catch (error) {
          stopError = error;
        }
        if (stopError) {
          record.lastErrorCode = safeCode(stopError, ERROR_CODES.SESSION_OPERATION_FAILED);
          transition(record, "failed");
          emit(record, "session.failed", { code: record.lastErrorCode });
          if (stopError instanceof ContractError) throw stopError;
          throw new ContractError(ERROR_CODES.SESSION_OPERATION_FAILED, "browser session cleanup failed");
        }
        transition(record, "closed");
        emit(record, "session.closed", { code: record.lastErrorCode ?? (graceful ? "SESSION_CLOSED" : "SESSION_TERMINATED") });
        return snapshotOf(record);
      } finally {
        record.closingInProgress = false;
        record.closingPromise = null;
      }
    })();
    record.closingPromise = closingPromise;
    return closingPromise;
  }

  async function closeSession(record, { graceful }) {
    if (record.status === "starting") {
      record.closeRequested = true;
      record.closeGraceful = graceful;
      try {
        await record.startPromise;
      } catch {
        /* start failure already recorded; close still releases the failed session */
      }
      return performClose(record, { graceful });
    }
    return performClose(record, { graceful });
  }

  async function startSession(record) {
    if (record.status === "ready" || record.status === "busy") return snapshotOf(record);
    if (record.status === "starting") return record.startPromise;
    if (record.status !== "queued") {
      throw new ContractError(ERROR_CODES.SESSION_INVALID_STATE, `browser session cannot start from ${record.status}`);
    }
    transition(record, "starting");
    emit(record, "session.started");

    const startPromise = (async () => {
      try {
        const launched = await processManager.launch({
          engineId: record.engineId,
          profileId: record.browserProfileId,
        });
        record.processId = launched?.processId ?? null;
        if (typeof record.processId !== "string" || !record.processId) {
          throw new ContractError(ERROR_CODES.SESSION_START_FAILED, "process manager did not return a processId");
        }
        watchProcess(record);
        if (record.status !== "starting") {
          throw new ContractError(ERROR_CODES.SESSION_START_FAILED, "browser session ended while starting");
        }

        const endpoint = await resolveCdpEndpoint({
          engineId: record.engineId,
          engineVersion: launched.engineVersion ?? null,
          processId: record.processId,
          profileId: record.browserProfileId,
          profileDirectory: launched.profileDirectory ?? null,
        });
        if (record.status !== "starting") {
          throw new ContractError(ERROR_CODES.SESSION_START_FAILED, "browser session ended while starting");
        }
        const connection = await cdpManager.connect(endpoint, { processId: record.processId });
        record.connectionId = connection?.connectionId ?? null;
        if (typeof record.connectionId !== "string" || !record.connectionId) {
          throw new ContractError(ERROR_CODES.SESSION_START_FAILED, "CDP manager did not return a connectionId");
        }
        watchConnection(record);
        if (record.status !== "starting") {
          throw new ContractError(ERROR_CODES.SESSION_START_FAILED, "browser session ended while starting");
        }
        transition(record, "ready");
        emit(record, "session.ready");
        if (record.closeRequested) {
          await performClose(record, { graceful: record.closeGraceful !== false });
        }
        return snapshotOf(record);
      } catch (error) {
        const code = safeCode(error, ERROR_CODES.SESSION_START_FAILED);
        record.lastErrorCode = code;
        if (record.status === "starting") {
          try { transition(record, "failed"); } catch { /* state already moved */ }
          emit(record, "session.failed", { code });
        }
        try { await cleanupResources(record, { stopProcess: true }); } catch { /* best effort */ }
        if (error instanceof ContractError) throw error;
        throw new ContractError(ERROR_CODES.SESSION_START_FAILED, "browser session failed to start");
      }
    })();
    record.startPromise = startPromise;
    return startPromise;
  }

  function createSession({ engineId, profileId } = {}) {
    if (typeof engineId !== "string" || !ENGINE_IDS.includes(engineId)) {
      throw new ContractError(ERROR_CODES.INVALID_REQUEST, `engineId must be one of: ${ENGINE_IDS.join(", ")}`);
    }
    let browserProfileId;
    if (profileId !== undefined && profileId !== null) {
      assertBrowserProfileId(profileId);
      browserProfileId = profileId;
    } else {
      browserProfileId = createBrowserProfileId(cryptoImpl);
    }
    const browserSessionId = createBrowserSessionId(cryptoImpl);
    const record = {
      browserSessionId,
      browserProfileId,
      engineId,
      status: "queued",
      processId: null,
      connectionId: null,
      lastErrorCode: null,
      unsubscribers: [],
      startPromise: null,
      closingPromise: null,
      closingInProgress: false,
      closeRequested: false,
      closeGraceful: true,
    };
    records.set(browserSessionId, record);
    const handle = buildSessionHandle(record);
    record.handle = handle;
    emit(record, "session.queued");
    return handle;
  }

  function get(browserSessionId) {
    const record = records.get(browserSessionId);
    return record ? snapshotOf(record) : undefined;
  }

  function list() {
    return [...records.values()].map(snapshotOf);
  }

  async function shutdown() {
    const results = [];
    for (const record of records.values()) {
      if (record.status === "closed") {
        results.push(snapshotOf(record));
        continue;
      }
      results.push(await closeSession(record, { graceful: false }));
    }
    return results;
  }

  return Object.freeze({
    createSession,
    get,
    list,
    subscribe,
    shutdown,
  });
}
