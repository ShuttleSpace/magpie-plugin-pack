import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";

/**
 * Stage 6.4 — Circuit breaker for fallback engines.
 *
 * States: closed -> open after `failureThreshold` failures; open becomes
 * half-open after `cooldownMs`; half-open admits at most `halfOpenMaxCalls`
 * probes and closes after `successThreshold` successes. State transitions are
 * lazy (evaluated on read/use) so the breaker needs no timer.
 */
export const CIRCUIT_STATES = Object.freeze(["closed", "open", "half-open"]);

function readNow(now) {
  let value;
  try {
    value = now();
  } catch {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "circuit breaker clock threw");
  }
  const ms = value instanceof Date ? value.getTime() : typeof value === "number" ? value : Date.parse(String(value));
  if (!Number.isFinite(ms)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "circuit breaker clock returned an invalid time");
  }
  return ms;
}

export function createCircuitBreaker({
  engineId = null,
  failureThreshold = 3,
  successThreshold = 1,
  cooldownMs = 30_000,
  halfOpenMaxCalls = 1,
  now = () => new Date(),
} = {}) {
  for (const [name, value, min] of [
    ["failureThreshold", failureThreshold, 1],
    ["successThreshold", successThreshold, 1],
    ["cooldownMs", cooldownMs, 0],
    ["halfOpenMaxCalls", halfOpenMaxCalls, 1],
  ]) {
    if (!Number.isSafeInteger(value) || value < min) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${name} must be an integer >= ${min}`);
    }
  }
  if (typeof now !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "circuit breaker clock must be a function");
  }

  let state = "closed";
  let failures = 0;
  let successes = 0;
  let openedAt = null;
  let halfOpenInFlight = 0;

  function refresh() {
    if (state === "open" && openedAt !== null && readNow(now) - openedAt >= cooldownMs) {
      state = "half-open";
      successes = 0;
      halfOpenInFlight = 0;
    }
  }

  function allow() {
    refresh();
    if (state === "closed") return true;
    if (state === "open") return false;
    if (halfOpenInFlight >= halfOpenMaxCalls) return false;
    halfOpenInFlight += 1;
    return true;
  }

  function release() {
    refresh();
    if (state === "half-open" && halfOpenInFlight > 0) halfOpenInFlight -= 1;
  }

  function recordSuccess() {
    refresh();
    if (state === "half-open") {
      halfOpenInFlight = Math.max(0, halfOpenInFlight - 1);
      successes += 1;
      if (successes >= successThreshold) {
        state = "closed";
        failures = 0;
        successes = 0;
        openedAt = null;
        halfOpenInFlight = 0;
      }
      return;
    }
    if (state === "closed") {
      failures = 0;
      successes += 1;
    }
  }

  function recordFailure() {
    refresh();
    if (state === "half-open") {
      halfOpenInFlight = Math.max(0, halfOpenInFlight - 1);
      state = "open";
      openedAt = readNow(now);
      failures += 1;
      successes = 0;
      return;
    }
    if (state === "closed") {
      failures += 1;
      if (failures >= failureThreshold) {
        state = "open";
        openedAt = readNow(now);
        halfOpenInFlight = 0;
      }
    }
  }

  function reset() {
    state = "closed";
    failures = 0;
    successes = 0;
    openedAt = null;
    halfOpenInFlight = 0;
  }

  function snapshot() {
    refresh();
    return Object.freeze({
      engineId,
      state,
      failures,
      successes,
      openedAt: openedAt === null ? null : new Date(openedAt).toISOString(),
      halfOpenInFlight,
    });
  }

  return Object.freeze({
    engineId,
    allow,
    release,
    recordSuccess,
    recordFailure,
    reset,
    snapshot,
    get state() {
      refresh();
      return state;
    },
  });
}
