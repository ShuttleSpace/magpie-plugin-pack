import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";

export function isRecord(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function expectRecord(value, label) {
  if (!isRecord(value)) throw new ContractError(ERROR_CODES.ROSTER_MALFORMED, `${label} must be an object`);
  return value;
}

export function expectString(value, label) {
  if (typeof value !== "string" || !value.trim()) throw new ContractError(ERROR_CODES.ROSTER_MALFORMED, `${label} must be a non-empty string`);
  return value;
}

export function optionalString(value) {
  return typeof value === "string" && value.trim() ? value : null;
}

/** Validate an upstream timestamp without inventing a value. */
export function toIsoTimestamp(value) {
  if (typeof value !== "string" || !value.trim()) return null;
  const ms = Date.parse(value);
  if (!Number.isFinite(ms)) return null;
  return new Date(ms).toISOString();
}

export function expectListEnvelope(payload, objectName, label) {
  const root = expectRecord(payload, label);
  if (root.object !== objectName) {
    throw new ContractError(ERROR_CODES.ROSTER_MALFORMED, `${label}.object must be ${objectName}`);
  }
  if (!Array.isArray(root.data)) {
    throw new ContractError(ERROR_CODES.ROSTER_MALFORMED, `${label}.data must be an array`);
  }
  return root.data;
}
