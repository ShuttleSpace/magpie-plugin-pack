import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { FALLBACK_ENGINE_IDS } from "./contracts.js";

/**
 * Stage 6.4 — Fallback engine health manager.
 *
 * Tracks only explicit probe results. Every engine starts `unknown` and stays
 * ineligible until a probe succeeds; there is no fabricated healthy default.
 * The default probe calls `adapter.listModels()`; tests may inject `probe`.
 */
export const FALLBACK_HEALTH_STATES = Object.freeze(["healthy", "unhealthy", "unknown"]);

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function assertEngineId(engineId) {
  if (!FALLBACK_ENGINE_IDS.includes(engineId)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown fallback engine "${String(engineId)}"`);
  }
}

export function createFallbackHealthManager({
  now = () => new Date(),
  timeoutMs = 5_000,
  engines = {},
} = {}) {
  if (typeof now !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "health manager clock must be a function");
  }
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "health timeoutMs must be a positive integer");
  }
  if (!isRecord(engines)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "health checkpoint engines must be an object");
  }

  function timestamp() {
    const value = now();
    const date = value instanceof Date ? value : new Date(typeof value === "number" ? value : String(value));
    if (!Number.isFinite(date.getTime())) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "health manager clock returned an invalid time");
    }
    return date.toISOString();
  }

  const records = new Map();

  function probeFor(engineId, entry) {
    if (entry === undefined) return null;
    if (typeof entry === "function") return entry;
    if (!isRecord(entry)) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `health entry for "${engineId}" must be an object or function`);
    }
    if (typeof entry.probe === "function") return entry.probe;
    if (entry.adapter && typeof entry.adapter.listModels === "function") {
      return () => entry.adapter.listModels();
    }
    return null;
  }

  function ensureRecord(engineId, entry) {
    assertEngineId(engineId);
    let record = records.get(engineId);
    if (entry === undefined) {
      if (!record || typeof record.probe !== "function") {
        throw new ContractError(
          ERROR_CODES.INVALID_REQUEST,
          `fallback health probe for engine "${engineId}" is not configured`,
        );
      }
      return record;
    }
    const probe = probeFor(engineId, entry);
    if (!probe) {
      throw new ContractError(
        ERROR_CODES.INVALID_REQUEST,
        `fallback health probe for engine "${engineId}" is not configured`,
      );
    }
    if (!record) {
      record = {
        engineId,
        status: "unknown",
        consecutiveFailures: 0,
        lastCheckedAt: null,
        lastSuccessAt: null,
        lastErrorCode: null,
        probe,
      };
      records.set(engineId, record);
    } else {
      record.probe = probe;
    }
    return record;
  }

  for (const [engineId, entry] of Object.entries(engines)) {
    ensureRecord(engineId, entry);
  }

  function register(engineId, entry) {
    ensureRecord(engineId, entry);
    return snapshotOf(records.get(engineId));
  }

  function snapshotOf(record) {
    return Object.freeze({
      engineId: record.engineId,
      status: record.status,
      consecutiveFailures: record.consecutiveFailures,
      lastCheckedAt: record.lastCheckedAt,
      lastSuccessAt: record.lastSuccessAt,
      lastErrorCode: record.lastErrorCode,
    });
  }

  function get(engineId) {
    assertEngineId(engineId);
    const record = records.get(engineId);
    if (!record) {
      return Object.freeze({
        engineId,
        status: "unknown",
        consecutiveFailures: 0,
        lastCheckedAt: null,
        lastSuccessAt: null,
        lastErrorCode: null,
      });
    }
    return snapshotOf(record);
  }

  function list() {
    return Object.freeze([...records.values()].map(snapshotOf));
  }

  async function check(engineId) {
    const record = ensureRecord(engineId, undefined);
    const limit = timeoutMs;
    let timer = null;
    try {
      const probePromise = Promise.resolve().then(() => record.probe());
      const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new ContractError(ERROR_CODES.FALLBACK_ADAPTER_TIMEOUT, "fallback health probe timed out"));
        }, limit);
        timer.unref?.();
      });
      await Promise.race([probePromise, timeoutPromise]);
      if (timer) clearTimeout(timer);
      record.status = "healthy";
      record.consecutiveFailures = 0;
      record.lastCheckedAt = timestamp();
      record.lastSuccessAt = record.lastCheckedAt;
      record.lastErrorCode = null;
    } catch (error) {
      if (timer) clearTimeout(timer);
      record.status = "unhealthy";
      record.consecutiveFailures += 1;
      record.lastCheckedAt = timestamp();
      record.lastErrorCode = typeof error?.code === "string" && error.code ? error.code : ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE;
    }
    return snapshotOf(record);
  }

  async function checkAll() {
    const results = [];
    for (const engineId of records.keys()) {
      results.push(await check(engineId));
    }
    return Object.freeze(results);
  }

  return Object.freeze({ register, get, list, check, checkAll });
}
