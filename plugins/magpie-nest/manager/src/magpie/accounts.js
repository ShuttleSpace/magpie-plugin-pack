import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { expectListEnvelope, expectRecord, expectString, isRecord, optionalString } from "./parse-utils.js";
import { parseModelEntry } from "./models.js";

/** Canonical account pin lives behind this module-private symbol, never JSON. */
const CANONICAL_PIN = Symbol("magpie.canonicalAccountPin");

/** Internal: read the upstream canonical pin for server-side account resolution only. */
export function readCanonicalPin(account) {
  return account && typeof account === "object" ? account[CANONICAL_PIN] : undefined;
}

function parseAccountModels(rawModels, mode, label) {
  if (rawModels === undefined || rawModels === null) return Object.freeze({ mode, models: null });
  if (!Array.isArray(rawModels)) {
    throw new ContractError(ERROR_CODES.ROSTER_MALFORMED, `${label}.models must be an array or null`);
  }
  return Object.freeze({
    mode,
    models: Object.freeze(rawModels.map((entry, index) => parseModelEntry(entry, mode, `${label}.models[${index}]`))),
  });
}

function parsePlan(value) {
  return typeof value === "string" || isRecord(value) ? value : null;
}

/**
 * Parse an account list response payload. Returns public account records and
 * keeps each raw pin in a non-enumerable symbol slot for AccountPinResolver.
 * Missing auth/valid/expired/status stay "unknown"; only on === true yields enabled.
 * @param {unknown} payload
 * @param {{modelsMode?: 'summary'|'full'}} [options]
 */
export function parseAccounts(payload, { modelsMode = "summary" } = {}) {
  const rows = expectListEnvelope(payload, "list", "accounts");
  const accounts = rows.map((row, index) => {
    const label = `accounts.data[${index}]`;
    const rec = expectRecord(row, label);
    const id = expectString(rec.id, `${label}.id`);
    const pin = expectString(rec.pin, `${label}.pin`);
    const on = typeof rec.on === "boolean" ? rec.on : null;
    const models = parseAccountModels(rec.models, modelsMode, label);
    const account = {
      id,
      kind: optionalString(rec.kind),
      label: optionalString(rec.label),
      provider: optionalString(rec.provider),
      providerName: optionalString(rec.providerName),
      user: optionalString(rec.user),
      plan: parsePlan(rec.plan),
      on,
      // Only an explicit boolean on=true means enabled; absence never infers enabled.
      enabled: on === true ? true : on === false ? false : null,
      // Fields absent from today's live Magpie API stay explicitly unknown.
      auth: { status: "unknown" },
      valid: null,
      expired: null,
      status: "unknown",
      models,
    };
    Object.defineProperty(account, CANONICAL_PIN, { value: pin, enumerable: false, writable: false, configurable: false });
    return Object.freeze(account);
  });
  return Object.freeze({ object: "list", accounts: Object.freeze(accounts) });
}

/** Plain JSON projection: symbol-backed pins and all pin-bearing fields are omitted. */
export function toPublicAccounts(parsed) {
  return parsed.accounts.map((account) => ({
    id: account.id,
    kind: account.kind,
    label: account.label,
    provider: account.provider,
    providerName: account.providerName,
    user: account.user,
    plan: account.plan,
    on: account.on,
    enabled: account.enabled,
    auth: account.auth,
    valid: account.valid,
    expired: account.expired,
    status: account.status,
    models: account.models,
  }));
}
