import { createHmac, randomBytes } from "node:crypto";
import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { assertAccountRef, isAccountRef } from "../browser-runtime/contracts/ids.js";
import { parseAccounts, readCanonicalPin, toPublicAccounts } from "./accounts.js";

/** @typedef {{ok: true, accountRef: string, canonicalPin: string} | {ok: false, code: string, message: string, zeroOutbound: true}} PinResolution */

function refusal(code, message) {
  return Object.freeze({ ok: false, code, message, zeroOutbound: true });
}

function modelIdOf(entry) {
  return entry && typeof entry === "object" ? entry.id : null;
}

// Accounts list raw model ids (e.g. gpt-5); chat requests use the qualified
// provider/model id from /v1/models (e.g. nest-chatgpt-web/gpt-5). Accept the
// qualified form only when its provider prefix matches the pinned account.
function modelMatchesAccount(account, listed, model) {
  if (listed.some((entry) => modelIdOf(entry) === model)) return true;
  const provider = typeof account?.provider === "string" ? account.provider : "";
  if (!provider || !model.startsWith(`${provider}/`)) return false;
  const raw = model.slice(provider.length + 1);
  return raw.length > 0 && listed.some((entry) => modelIdOf(entry) === raw);
}

/**
 * Server-only mapping from opaque account references to canonical account pins.
 * The roster is fetched and revalidated for every resolution; no mapping,
 * account object, or pin survives a refresh. The frontend never receives pins.
 *
 * Residual TOCTOU: eligibility is checked before the outbound request and
 * Magpie enforces the final pin assignment. This resolver does not claim an
 * atomic transaction with the upstream account state.
 */
export class AccountPinResolver {
  #loadRoster;
  #key;
  #modelsMode;
  #timeoutMs;

  /**
   * @param {{
   *   loadRoster: (options: {signal?: AbortSignal}) => Promise<unknown>,
   *   modelsMode?: 'summary'|'full',
   *   secretKey?: Buffer,
   *   timeoutMs?: number,
   * }} options
   */
  constructor({ loadRoster, modelsMode = "full", secretKey, timeoutMs = 10_000 } = {}) {
    if (typeof loadRoster !== "function") {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "loadRoster must be a function");
    }
    if (modelsMode !== "summary" && modelsMode !== "full") {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "modelsMode must be summary or full");
    }
    this.#loadRoster = loadRoster;
    this.#modelsMode = modelsMode;
    this.#key = secretKey ?? randomBytes(32);
    this.#timeoutMs = timeoutMs;
  }

  /** Derive a stable, opaque account reference without exposing the pin. */
  #refFor(pin) {
    const digest = createHmac("sha256", this.#key).update(pin, "utf8").digest("base64url");
    return `acct_${digest.slice(0, 32)}`;
  }

  async #freshRoster(signal) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("roster timeout")), this.#timeoutMs);
    const forwardAbort = () => controller.abort(signal?.reason);
    if (signal) {
      if (signal.aborted) controller.abort(signal.reason);
      else signal.addEventListener("abort", forwardAbort, { once: true });
    }
    try {
      const payload = await this.#loadRoster({ signal: controller.signal });
      return parseAccounts(payload, { modelsMode: this.#modelsMode });
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", forwardAbort);
    }
  }

  /**
   * Fresh public roster for UI selection. Refs are server-derived; pins are
   * omitted by toPublicAccounts. No caching is performed.
   */
  async listAccounts() {
    let parsed;
    try {
      parsed = await this.#freshRoster();
    } catch (error) {
      if (error instanceof ContractError && (error.code === ERROR_CODES.ROSTER_MALFORMED)) throw error;
      throw new ContractError(ERROR_CODES.ROSTER_UNAVAILABLE, "magpie account roster is unavailable");
    }
    return toPublicAccounts(parsed).map((account, index) => {
      const pin = readCanonicalPin(parsed.accounts[index]);
      return Object.freeze({ accountRef: this.#refFor(pin), ...account });
    });
  }

  /**
   * Resolve one opaque account reference against a fresh roster and enforce
   * enabled + exact model membership before any outbound request.
   * @param {{accountRef: string, model: string}} input
   * @returns {Promise<PinResolution>}
   */
  async resolve({ accountRef, model } = {}) {
    if (!isAccountRef(accountRef)) {
      return refusal(ERROR_CODES.ACCOUNT_UNKNOWN, "account reference is not recognized");
    }
    assertAccountRef(accountRef);
    if (typeof model !== "string" || !model.trim()) {
      return refusal(ERROR_CODES.MODEL_COMPATIBILITY_UNKNOWN, "a model is required for pinned routing");
    }
    // 1. Always fetch a fresh roster; never fall back to prior data.
    let parsed;
    try {
      parsed = await this.#freshRoster();
    } catch (error) {
      if (error instanceof ContractError && error.code === ERROR_CODES.ROSTER_MALFORMED) {
        return refusal(ERROR_CODES.ROSTER_MALFORMED, "magpie account roster response is malformed");
      }
      return refusal(ERROR_CODES.ROSTER_UNAVAILABLE, "magpie account roster is unavailable");
    }
    // 2. Match the opaque ref only against this fresh roster.
    let matched = null;
    for (const account of parsed.accounts) {
      const pin = readCanonicalPin(account);
      if (typeof pin === "string" && this.#refFor(pin) === accountRef) { matched = account; break; }
    }
    if (!matched) return refusal(ERROR_CODES.ACCOUNT_UNKNOWN, "account reference is unknown in the current roster");
    // 3. Only an explicit on=true account may be pinned; missing on is never enabled.
    if (matched.on === false) {
      return refusal(ERROR_CODES.ACCOUNT_DISABLED, "account is disabled for routing");
    }
    if (matched.on !== true || matched.enabled !== true) {
      return refusal(ERROR_CODES.ACCOUNT_NOT_ENABLED, "account is not enabled for routing");
    }
    // 4. Exact model membership only; no alias/case folding/wildcards.
    const listed = matched.models?.models ?? [];
    if (!Array.isArray(listed) || !modelMatchesAccount(matched, listed, model)) {
      return refusal(ERROR_CODES.MODEL_MISMATCH, "selected account does not list this model");
    }
    const canonicalPin = readCanonicalPin(matched);
    if (typeof canonicalPin !== "string" || !canonicalPin) {
      return refusal(ERROR_CODES.ROSTER_MALFORMED, "matched account has no canonical pin");
    }
    return Object.freeze({ ok: true, accountRef, canonicalPin });
  }
}
