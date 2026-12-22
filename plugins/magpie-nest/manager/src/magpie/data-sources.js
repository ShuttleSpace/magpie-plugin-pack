import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";

export const DATA_STATUSES = Object.freeze(["fresh", "stale", "unknown", "unavailable"]);
export const CHAT_ACCOUNT_MODES = Object.freeze(["auto", "pinned"]);

/** Data-source DTO wrapper keeping provenance and staleness explicit. */
export function createDataResult({ status = "unknown", data = null, observedAt = null, source = null, error = null } = {}) {
  if (!DATA_STATUSES.includes(status)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown data status: ${String(status)}`);
  }
  const hasObservedAt = typeof observedAt === "string" && Number.isFinite(Date.parse(observedAt));
  if (status === "fresh" && data == null) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fresh data result requires data");
  }
  if (status === "stale" && (data == null || !hasObservedAt)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "stale data result requires data and observedAt");
  }
  if (status === "unavailable" && (data !== null || typeof error !== "string" || !error)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "unavailable data result requires null data and an error");
  }
  return Object.freeze({
    status,
    data,
    observedAt: hasObservedAt ? observedAt : null,
    source: typeof source === "string" ? source : null,
    error: typeof error === "string" ? error : null,
  });
}

export const DATA_SOURCE_INTERFACES = Object.freeze({
  ProviderCatalogSource: Object.freeze(["listProviders"]),
  AccountSource: Object.freeze(["listAccounts"]),
  ModelCatalogSource: Object.freeze(["listModels"]),
  QuotaSource: Object.freeze(["readQuotas"]),
  ChatGatewayClient: Object.freeze(["requestChat"]),
});

/** Verify a JS implementation satisfies one named data-source interface. */
export function assertDataSource(implementation, interfaceName) {
  const methods = DATA_SOURCE_INTERFACES[interfaceName];
  if (!methods) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "unknown data source interface");
  if (!implementation || typeof implementation !== "object") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "data source must be an object");
  }
  for (const method of methods) {
    if (typeof implementation[method] !== "function") {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${interfaceName}.${method} is required`);
    }
  }
  return implementation;
}

/**
 * Normalize chat account mode. Auto never carries an accountRef; pinned always
 * requires a valid opaque reference. An omitted mode is inferred only from the
 * presence of an accountRef for backwards compatibility with Stage 1 mocks.
 */
export function normalizeChatAccountMode({ mode = undefined, accountRef = null } = {}) {
  if (mode === undefined || mode === null) {
    return accountRef === null || accountRef === undefined
      ? Object.freeze({ mode: "auto", accountRef: null })
      : Object.freeze({ mode: "pinned", accountRef });
  }
  if (!CHAT_ACCOUNT_MODES.includes(mode)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "account mode must be auto or pinned");
  }
  if (mode === "auto") {
    if (accountRef !== null && accountRef !== undefined) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "auto mode must not carry an accountRef");
    }
    return Object.freeze({ mode: "auto", accountRef: null });
  }
  if (typeof accountRef !== "string" || !accountRef) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "pinned mode requires an accountRef");
  }
  return Object.freeze({ mode: "pinned", accountRef });
}

export function isFreshDataResult(result) {
  return Boolean(result && result.status === "fresh");
}
