import { ContractError, ERROR_CODES } from "./runtime-errors.js";

/**
 * The three "session" domains are deliberately different types with different
 * prefixes. A value from one domain can never validate as another.
 */
export const SESSION_DOMAINS = Object.freeze({
  PROVIDER_ACCOUNT: "magpie-provider-account",
  CHAT_CONVERSATION: "chat-conversation",
  BROWSER_PROFILE: "browser-profile",
});

export const ID_PREFIXES = Object.freeze({
  ACCOUNT_REF: "acct_",
  CONVERSATION: "conv_",
  BROWSER_PROFILE: "prof_",
  BROWSER_SESSION: "bsess_",
});

const TOKEN_RE = /^[A-Za-z0-9_-]{16,96}$/;

function invalid(message) {
  return new ContractError(ERROR_CODES.INVALID_SESSION_ID, message);
}

/** @param {unknown} value @param {'ACCOUNT_REF'|'CONVERSATION'|'BROWSER_PROFILE'|'BROWSER_SESSION'} kind */
function assertPrefixedId(value, kind) {
  if (typeof value !== "string") throw invalid(`${kind} must be a string`);
  const prefix = ID_PREFIXES[kind];
  if (!value.startsWith(prefix)) throw invalid(`${kind} has the wrong domain prefix`);
  const token = value.slice(prefix.length);
  if (!TOKEN_RE.test(token)) throw invalid(`${kind} has an invalid token body`);
  for (const [otherKind, otherPrefix] of Object.entries(ID_PREFIXES)) {
    if (otherKind !== kind && value.startsWith(otherPrefix)) {
      throw invalid(`${kind} cannot use ${otherKind} prefix`);
    }
  }
  return value;
}

export function isAccountRef(value) {
  try { assertAccountRef(value); return true; } catch { return false; }
}
export function isConversationId(value) {
  try { assertConversationId(value); return true; } catch { return false; }
}
export function isBrowserProfileId(value) {
  try { assertBrowserProfileId(value); return true; } catch { return false; }
}
export function isBrowserSessionId(value) {
  try { assertBrowserSessionId(value); return true; } catch { return false; }
}

export function assertAccountRef(value) { return assertPrefixedId(value, "ACCOUNT_REF"); }
export function assertConversationId(value) { return assertPrefixedId(value, "CONVERSATION"); }
export function assertBrowserProfileId(value) { return assertPrefixedId(value, "BROWSER_PROFILE"); }
export function assertBrowserSessionId(value) { return assertPrefixedId(value, "BROWSER_SESSION"); }

/** Generate a new opaque conversation id; opaque conversation IDs are not auth credentials. */
export function createConversationId(cryptoImpl = globalThis.crypto) {
  if (!cryptoImpl?.randomUUID) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "crypto.randomUUID is unavailable");
  return `${ID_PREFIXES.CONVERSATION}${cryptoImpl.randomUUID().replaceAll("-", "")}`;
}

/** Generate a browser profile identifier, distinct from both conversation and account ids. */
export function createBrowserProfileId(cryptoImpl = globalThis.crypto) {
  if (!cryptoImpl?.randomUUID) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "crypto.randomUUID is unavailable");
  return `${ID_PREFIXES.BROWSER_PROFILE}${cryptoImpl.randomUUID().replaceAll("-", "")}`;
}

/** Generate a browser session identifier, distinct from the profile it uses. */
export function createBrowserSessionId(cryptoImpl = globalThis.crypto) {
  if (!cryptoImpl?.randomUUID) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "crypto.randomUUID is unavailable");
  return `${ID_PREFIXES.BROWSER_SESSION}${cryptoImpl.randomUUID().replaceAll("-", "")}`;
}

/**
 * Assert that the three domains are present and never reused as one another.
 * A null browser profile is allowed for an ephemeral session, but non-null IDs
 * must remain distinct.
 * @param {{accountRef?: string|null, conversationId?: string|null, browserProfileId?: string|null}} ids
 */
export function assertDistinctSessionIds(ids) {
  const { accountRef = null, conversationId = null, browserProfileId = null } = ids ?? {};
  if (accountRef !== null) assertAccountRef(accountRef);
  if (conversationId !== null) assertConversationId(conversationId);
  if (browserProfileId !== null) assertBrowserProfileId(browserProfileId);
  const values = [accountRef, conversationId, browserProfileId].filter((v) => v !== null);
  if (new Set(values).size !== values.length) {
    throw new ContractError(ERROR_CODES.SESSION_DOMAIN_MIXED, "session domains must not share an identifier");
  }
  return { accountRef, conversationId, browserProfileId };
}

/**
 * Build only allowed cross-domain headers. The conversation id may become
 * X-Magpie-Session; account references and browser profile ids never do.
 * Raw account pins are resolved separately on the server and are not accepted here.
 * @param {{conversationId: string}} input
 */
export function buildSessionDomainsHeaders({ conversationId } = {}) {
  assertConversationId(conversationId);
  return { "X-Magpie-Session": conversationId };
}

/** Assert a header bag never carries a non-conversation domain value in X-Magpie-Session. */
export function assertSessionHeaderDomains(headers = {}) {
  const sessionHeader = headers["X-Magpie-Session"] ?? headers["x-magpie-session"];
  if (sessionHeader !== undefined) {
    if (typeof sessionHeader !== "string" || !isConversationId(sessionHeader)) {
      throw new ContractError(ERROR_CODES.SESSION_DOMAIN_MIXED, "X-Magpie-Session must contain a chat conversation id only");
    }
  }
  return headers;
}
