import { ContractError, ERROR_CODES } from "./runtime-errors.js";

/** Minimum capability keys from the SPEC §7.3 capability profile. */
export const CAPABILITY_KEYS = Object.freeze([
  "javascript-execution",
  "dom-query-mutation",
  "css-text-locators",
  "navigation-lifecycle-events",
  "cookies",
  "localstorage",
  "sessionstorage",
  "indexeddb",
  "context-isolation",
  "persistent-profile",
  "network-observation",
  "request-interception-routing",
  "response-body",
  "downloads",
  "uploads-file-chooser",
  "screenshots",
  "pdf",
  "websocket-observation",
  "service-workers",
  "iframe-interaction",
  "popup-target",
  "dialogs",
  "cancellation",
  "process-termination-cleanup",
]);

export const CAPABILITY_STATUSES = Object.freeze([
  "supported",
  "unsupported",
  "unknown",
  "not-tested",
]);

export const CAPABILITY_EVIDENCE_KINDS = Object.freeze([
  "probe",
  "vendor-doc",
  "source-audit",
  "manual",
]);

function isoOrNull(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

/**
 * One capability entry. `supported`/`unsupported` need evidence and a probe
 * time; they are claims, not Playwright type declarations.
 * @param {{status: string, evidence?: string|null, evidenceKind?: string|null, probedAt?: string|null, notes?: string|null}} entry
 */
export function normalizeCapabilityEntry(entry) {
  const status = entry?.status;
  if (!CAPABILITY_STATUSES.includes(status)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "invalid capability status");
  }
  const evidence = typeof entry.evidence === "string" && entry.evidence.trim() ? entry.evidence.trim().slice(0, 500) : null;
  const evidenceKind = CAPABILITY_EVIDENCE_KINDS.includes(entry.evidenceKind) ? entry.evidenceKind : null;
  const probedAt = isoOrNull(entry.probedAt);
  if ((status === "supported" || status === "unsupported") && (!evidence || !probedAt)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "supported/unsupported capabilities require evidence and probedAt");
  }
  return Object.freeze({ status, evidence, evidenceKind, probedAt });
}

/** Build a fully explicit unknown profile; no capability is assumed. */
export function createUnknownCapabilityProfile() {
  /** @type {Record<string, ReturnType<typeof normalizeCapabilityEntry>>} */
  const profile = {};
  for (const key of CAPABILITY_KEYS) {
    profile[key] = normalizeCapabilityEntry({ status: "not-tested", evidence: null, evidenceKind: null, probedAt: null });
  }
  return Object.freeze(profile);
}

/**
 * Validate a complete profile. Partial profiles are rejected so a missing
 * capability can never silently read as supported.
 * @param {Record<string, unknown>} input
 */
export function normalizeCapabilityProfile(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "capability profile must be an object");
  }
  const keys = Object.keys(input);
  if (keys.length !== CAPABILITY_KEYS.length || CAPABILITY_KEYS.some((key) => !(key in input))) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "capability profile must contain every required capability key");
  }
  const profile = {};
  for (const key of CAPABILITY_KEYS) profile[key] = normalizeCapabilityEntry(input[key]);
  return Object.freeze(profile);
}
