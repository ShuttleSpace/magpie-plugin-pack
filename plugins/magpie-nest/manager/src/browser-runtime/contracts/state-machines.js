import { ContractError, ERROR_CODES } from "./runtime-errors.js";

/**
 * Conservative state machines for runtime artifacts and browser sessions.
 * Transitions not listed are forbidden rather than silently tolerated.
 */
export const INSTALLATION_TRANSITIONS = Object.freeze({
  missing: Object.freeze(["downloading", "failed"]),
  downloading: Object.freeze(["verifying", "failed", "cancelled"]),
  verifying: Object.freeze(["installed", "failed", "cancelled"]),
  installed: Object.freeze(["updating", "missing"]),
  updating: Object.freeze(["verifying", "failed"]),
  failed: Object.freeze(["downloading", "cancelled"]),
  cancelled: Object.freeze(["downloading"]),
});

export const RUNTIME_STATUSES = Object.freeze(Object.keys(INSTALLATION_TRANSITIONS));

export const SESSION_LIFECYCLE_TRANSITIONS = Object.freeze({
  queued: Object.freeze(["starting", "cancelled"]),
  starting: Object.freeze(["ready", "failed", "cancelled"]),
  ready: Object.freeze(["busy", "held", "closing", "failed"]),
  busy: Object.freeze(["ready", "held", "closing", "failed"]),
  held: Object.freeze(["ready", "closing", "failed"]),
  closing: Object.freeze(["closed", "failed"]),
  closed: Object.freeze([]),
  failed: Object.freeze(["closed"]),
  cancelled: Object.freeze([]),
});

export const BROWSER_SESSION_LIFECYCLE = Object.freeze(Object.keys(SESSION_LIFECYCLE_TRANSITIONS));

/**
 * @param {string} tableName
 * @param {Record<string, readonly string[]>} table
 * @param {string} from
 * @param {string} to
 */
export function assertRuntimeTransition(tableName, table, from, to) {
  if (!(from in table)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${tableName}: unknown current state "${from}"`);
  }
  if (!table[from].includes(to)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${tableName}: transition "${from}" -> "${to}" is not allowed`);
  }
  return to;
}

export function transitionInstallationStatus(from, to) {
  return assertRuntimeTransition("installation", INSTALLATION_TRANSITIONS, from, to);
}

export function transitionSessionLifecycle(from, to) {
  return assertRuntimeTransition("session", SESSION_LIFECYCLE_TRANSITIONS, from, to);
}
