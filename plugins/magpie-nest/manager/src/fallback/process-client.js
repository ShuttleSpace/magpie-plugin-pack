import { spawn } from "node:child_process";
import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { isRecord } from "../magpie/parse-utils.js";
import {
  FALLBACK_ENGINE_IDS,
  normalizeFallbackCapabilities,
  normalizeFallbackRequest,
  normalizeFallbackStreamEvent,
} from "./contracts.js";

/**
 * Stage 6.2 — process-isolated fallback engine client.
 *
 * Protocol (one JSON object per line):
 *   -> {id, method, params}
 *   -> {type: "cancel", id}
 *   <- {type: "result", id, result}
 *   <- {type: "error", id, error: {code, message, retryable, indeterminate}}
 *   <- {type: "event", id, event}
 *   <- {type: "end", id}
 *
 * The child never gets the caller's process.env by default and secret-looking
 * env keys are refused, so credentials cannot leak into a fallback process.
 */
const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_LINE_BYTES = 1024 * 1024;
const MAX_ID_CHARS = 128;
const SECRET_ENV_RE = /(token|secret|password|passwd|api[-_]?key|access[-_]?key|cookie|authorization)/i;
const MAX_ARGS = 64;
const MAX_ARG_CHARS = 4096;

function assertProcessSpec({ engineId, command, args = [], env = {}, cwd = null }) {
  if (!FALLBACK_ENGINE_IDS.includes(engineId)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown fallback engine "${String(engineId)}"`);
  }
  if (typeof command !== "string" || !command.trim() || /[\r\n]/.test(command)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback process command must be a non-empty single-line string");
  }
  if (!Array.isArray(args) || args.length > MAX_ARGS) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback process args must be a bounded array");
  }
  for (const arg of args) {
    if (typeof arg !== "string" || arg.length > MAX_ARG_CHARS || arg.includes("\0")) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback process args must be bounded strings without NUL");
    }
  }
  if (!isRecord(env)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback process env must be an object");
  const cleanEnv = {};
  for (const [key, value] of Object.entries(env)) {
    if (typeof value !== "string") throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback process env values must be strings");
    if (SECRET_ENV_RE.test(key)) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `fallback process env must not carry secret-looking key "${key}"`);
    }
    cleanEnv[key] = value;
  }
  if (cwd !== null && (typeof cwd !== "string" || !cwd.trim())) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback process cwd must be a non-empty string or null");
  }
  return Object.freeze({ engineId, command, args: Object.freeze([...args]), env: Object.freeze(cleanEnv), cwd });
}

function errorFramePayload(error) {
  if (!isRecord(error)) throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_PROTOCOL_ERROR, "fallback error frame must be an object");
  const code = typeof error.code === "string" && error.code.trim() ? error.code.trim() : ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE;
  const message = typeof error.message === "string" && error.message.trim() ? error.message.slice(0, 500) : "fallback engine request failed";
  return Object.freeze({ code, message, retryable: error.retryable === true, indeterminate: error.indeterminate === true });
}

function makeQueue() {
  const values = [];
  const waiters = [];
  let ended = false;
  let failure = null;
  return {
    push(value) {
      if (ended) return;
      if (waiters.length) waiters.shift().resolve({ value, done: false });
      else values.push(value);
    },
    end() {
      ended = true;
      while (waiters.length) waiters.shift().resolve({ value: undefined, done: true });
    },
    fail(error) {
      if (ended) return;
      failure = error;
      ended = true;
      while (waiters.length) waiters.shift().reject(error);
    },
    [Symbol.asyncIterator]() {
      return {
        next() {
          if (values.length) return Promise.resolve({ value: values.shift(), done: false });
          if (failure) {
            const err = failure;
            failure = null;
            return Promise.reject(err);
          }
          if (ended) return Promise.resolve({ value: undefined, done: true });
          return new Promise((resolve, reject) => waiters.push({ resolve, reject }));
        },
        return() {
          ended = true;
          return Promise.resolve({ value: undefined, done: true });
        },
      };
    },
  };
}

/**
 * @param {{
 *   engineId: string, command: string, args?: string[], env?: object, cwd?: string|null,
 *   spawnImpl?: Function, timeoutMs?: number, maxLineBytes?: number,
 * }} options
 */
export function createFallbackProcessClient(options = {}) {
  const spec = assertProcessSpec(options);
  if (options.spawnImpl !== undefined && typeof options.spawnImpl !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "spawnImpl must be a function");
  }
  const spawnImpl = options.spawnImpl ?? spawn;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxLineBytes = options.maxLineBytes ?? MAX_LINE_BYTES;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "timeoutMs must be a positive integer");
  if (!Number.isSafeInteger(maxLineBytes) || maxLineBytes < 128) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "maxLineBytes must be an integer >= 128");

  let child = null;
  let buffer = "";
  let closed = false;
  let nextId = 1;
  const pending = new Map();

  function failAll(error) {
    for (const [id, entry] of pending) {
      pending.delete(id);
      clearTimeout(entry.timer);
      if (entry.kind === "stream") entry.queue.fail(error);
      else entry.reject(error);
    }
  }

  function killChild() {
    if (!child) return;
    try {
      child.stdin?.end?.();
    } catch {}
    try {
      child.kill?.("SIGTERM");
    } catch {}
  }

  function protocolFailure(message) {
    const error = new ContractError(ERROR_CODES.FALLBACK_ADAPTER_PROTOCOL_ERROR, message);
    failAll(error);
    closed = true;
    killChild();
    return error;
  }

  function armTimer(entry) {
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => {
      if (!pending.has(entry.id)) return;
      pending.delete(entry.id);
      const error = new ContractError(ERROR_CODES.FALLBACK_ADAPTER_TIMEOUT, "fallback engine request timed out");
      if (entry.kind === "stream") entry.queue.fail(error);
      else entry.reject(error);
      sendFrame({ type: "cancel", id: entry.id }, false);
    }, timeoutMs);
    entry.timer.unref?.();
  }

  function sendFrame(frame, track = true) {
    if (!child || !child.stdin || child.stdin.destroyed || !child.stdin.writable) {
      const error = new ContractError(ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE, "fallback engine process is not available");
      if (!track) return false;
      throw error;
    }
    const line = `${JSON.stringify(frame)}\n`;
    if (Buffer.byteLength(line, "utf8") > maxLineBytes) {
      const error = new ContractError(ERROR_CODES.FALLBACK_ADAPTER_PROTOCOL_ERROR, "outbound fallback frame exceeds limit");
      if (!track) return false;
      throw error;
    }
    child.stdin.write(line);
    return true;
  }

  function frameId(value) {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }

  function handleFrame(frame) {
    if (!isRecord(frame) || typeof frame.type !== "string") {
      throw protocolFailure("fallback frame must be an object with a type");
    }
    if (frame.type === "result" || frame.type === "error" || frame.type === "event" || frame.type === "end") {
      const id = frameId(frame.id);
      if (id === null) throw protocolFailure("fallback frame requires a positive integer id");
      const entry = pending.get(id);
      if (!entry) return; // late frame after cancel/timeout: ignored
      armTimer(entry);
      if (frame.type === "result") {
        if (entry.kind === "stream") throw protocolFailure("streaming request received a result frame");
        pending.delete(id);
        clearTimeout(entry.timer);
        entry.resolve(frame.result);
        return;
      }
      if (frame.type === "error") {
        pending.delete(id);
        clearTimeout(entry.timer);
        const payload = errorFramePayload(frame.error);
        const error = new ContractError(payload.code, payload.message, { retryable: payload.retryable, indeterminate: payload.indeterminate });
        if (entry.kind === "stream") entry.queue.fail(error);
        else entry.reject(error);
        return;
      }
      if (frame.type === "end") {
        if (entry.kind !== "stream") throw protocolFailure("non-streaming request received an end frame");
        pending.delete(id);
        clearTimeout(entry.timer);
        entry.queue.end();
        return;
      }
      if (entry.kind !== "stream") throw protocolFailure("non-streaming request received an event frame");
      let event;
      try {
        event = normalizeFallbackStreamEvent(frame.event);
      } catch (error) {
        throw protocolFailure(error?.message ?? "invalid fallback stream event");
      }
      entry.queue.push(event);
      return;
    }
    throw protocolFailure(`unknown fallback frame type "${String(frame.type).slice(0, 40)}"`);
  }

  function handleLine(rawLine) {
    const line = rawLine.trim();
    if (!line) return;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      throw protocolFailure("fallback engine sent invalid JSON");
    }
    handleFrame(parsed);
  }

  function onStdout(data) {
    buffer += typeof data === "string" ? data : data.toString("utf8");
    if (Buffer.byteLength(buffer, "utf8") > maxLineBytes) {
      protocolFailure("fallback engine output exceeds line limit");
      return;
    }
    let index;
    while ((index = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      try {
        handleLine(line);
      } catch {
        return;
      }
      if (closed) return;
    }
  }

  function ensureStarted() {
    if (closed) throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE, "fallback process client is closed");
    if (child) return child;
    child = spawnImpl(spec.command, [...spec.args], {
      shell: false,
      env: { ...spec.env },
      cwd: spec.cwd ?? undefined,
      stdio: ["pipe", "pipe", "pipe"],
    });
    if (!child || !child.stdout || !child.stdin) {
      closed = true;
      throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE, "fallback engine process could not be started");
    }
    child.stdout.on?.("data", onStdout);
    // Drain stderr so the child never blocks; content is not surfaced in errors.
    child.stderr?.on?.("data", () => {});
    child.on?.("error", () => {
      const error = new ContractError(ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE, "fallback engine process failed to start");
      closed = true;
      failAll(error);
    });
    child.on?.("exit", () => {
      const error = new ContractError(ERROR_CODES.FALLBACK_ADAPTER_EXITED, "fallback engine process exited");
      closed = true;
      child = null;
      failAll(error);
    });
    return child;
  }

  function beginRequest(method, kind) {
    if (typeof method !== "string" || !method.trim() || method.length > 64) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fallback method must be a bounded non-empty string");
    }
    ensureStarted();
    const id = nextId;
    nextId += 1;
    return id;
  }

  function request(method, params = {}) {
    const id = beginRequest(method, "request");
    return new Promise((resolve, reject) => {
      const entry = { id, kind: "request", resolve, reject, timer: null, queue: null };
      pending.set(id, entry);
      armTimer(entry);
      try {
        sendFrame({ id, method, params });
      } catch (error) {
        pending.delete(id);
        clearTimeout(entry.timer);
        reject(error);
      }
    });
  }

  async function* chat(rawRequest, { signal } = {}) {
    const normalized = normalizeFallbackRequest({ ...(rawRequest ?? {}), engineId: spec.engineId });
    if (signal?.aborted) {
      yield Object.freeze({ type: "cancelled", reason: "cancelled by user" });
      return;
    }
    const id = beginRequest("chat", "stream");
    const queue = makeQueue();
    const entry = { id, kind: "stream", resolve: null, reject: null, timer: null, queue };
    pending.set(id, entry);
    armTimer(entry);
    try {
      sendFrame({ id, method: "chat", params: normalized.request });
    } catch (error) {
      pending.delete(id);
      clearTimeout(entry.timer);
      throw error;
    }
    const onAbort = () => {
      if (!pending.has(id)) return;
      pending.delete(id);
      clearTimeout(entry.timer);
      sendFrame({ type: "cancel", id }, false);
      queue.push(Object.freeze({ type: "cancelled", reason: "cancelled by user" }));
      queue.end();
    };
    signal?.addEventListener?.("abort", onAbort, { once: true });
    try {
      for await (const event of queue) {
        yield event;
      }
    } finally {
      signal?.removeEventListener?.("abort", onAbort);
      if (pending.has(id)) {
        pending.delete(id);
        clearTimeout(entry.timer);
        sendFrame({ type: "cancel", id }, false);
      }
    }
  }

  function start() {
    ensureStarted();
    return client;
  }

  function close() {
    if (closed) return;
    const error = new ContractError(ERROR_CODES.FALLBACK_ADAPTER_EXITED, "fallback process client closed");
    closed = true;
    failAll(error);
    killChild();
    child = null;
  }

  const client = Object.freeze({
    engineId: spec.engineId,
    start,
    request,
    chat,
    close,
    get running() { return Boolean(child) && !closed; },
  });
  return client;
}

/** Adapter factory over a process client: reusable for OmniChat and Universal Web API. */
export function createProcessAdapter({ engineId, capabilities = {}, ...clientOptions } = {}) {
  const normalizedCapabilities = normalizeFallbackCapabilities(capabilities);
  const client = createFallbackProcessClient({ ...clientOptions, engineId });
  return Object.freeze({
    engineId,
    isolation: "process",
    describeCapabilities: () => normalizedCapabilities,
    async listModels() {
      const result = await client.request("listModels", {});
      if (!Array.isArray(result)) {
        throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_PROTOCOL_ERROR, "fallback listModels must return an array");
      }
      const models = result.map((entry) => {
        if (typeof entry !== "string" || !entry.trim() || entry.length > 200) {
          throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_PROTOCOL_ERROR, "fallback model entries must be bounded model ids");
        }
        return entry;
      });
      return Object.freeze(models);
    },
    async *chat(input, options = {}) {
      if (isRecord(input) && input.engineId !== undefined && input.engineId !== engineId) {
        throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `fallback request targets "${String(input.engineId)}", not "${engineId}"`);
      }
      yield* client.chat({ ...(input ?? {}), engineId }, options);
    },
    start: () => client.start(),
    close: () => client.close(),
    get running() { return client.running; },
  });
}
