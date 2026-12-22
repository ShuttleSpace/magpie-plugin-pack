import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { expectRecord, expectString } from "./parse-utils.js";

/**
 * Parse a model list entry according to provenance. A bare model id from
 * `models=1` is never coerced into an object; a full entry is never accepted
 * where a bare id was promised.
 */
export function parseModelEntry(entry, mode, label = "model") {
  if (mode === "summary") {
    if (typeof entry !== "string" || !entry.trim()) {
      throw new ContractError(ERROR_CODES.ROSTER_MALFORMED, `${label} must be a bare model id in summary mode`);
    }
    return Object.freeze({ kind: "summary", id: entry });
  }
  if (mode === "full") {
    if (typeof entry === "string") {
      throw new ContractError(ERROR_CODES.ROSTER_MALFORMED, `${label} is a bare id; full model objects are required`);
    }
    const row = expectRecord(entry, label);
    return Object.freeze({
      kind: "full",
      id: expectString(row.id, `${label}.id`),
      displayName: typeof row.display_name === "string" ? row.display_name : null,
      ownedBy: typeof row.owned_by === "string" ? row.owned_by : null,
      contextWindow: Number.isSafeInteger(row.context_window) ? row.context_window : null,
      maxOutputTokens: Number.isSafeInteger(row.max_output_tokens) ? row.max_output_tokens : null,
    });
  }
  throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "model parsing requires mode summary or full");
}

/**
 * GET /v1/models returns { data: [...] }. The endpoint shape is stable; each
 * row is validated according to the caller's explicit mode.
 * @param {unknown} payload
 * @param {{mode?: 'summary'|'full'}} [options]
 */
export function parseModels(payload, { mode = "summary" } = {}) {
  const root = expectRecord(payload, "models");
  if (!Array.isArray(root.data)) {
    throw new ContractError(ERROR_CODES.ROSTER_MALFORMED, "models.data must be an array");
  }
  const models = root.data.map((entry, index) => parseModelEntry(entry, mode, `models.data[${index}]`));
  return Object.freeze({ models: Object.freeze(models) });
}
