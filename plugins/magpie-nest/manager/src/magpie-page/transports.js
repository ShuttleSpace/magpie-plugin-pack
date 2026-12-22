import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { assertDistinctServicePort, assertServiceToken } from "./web-security.js";

const FORBIDDEN_REQUEST_HEADERS = new Set([
  "cookie", "set-cookie", "origin", "x-magpie-account", "proxy-authorization",
  "x-magpie-request-nonce", "x-magpie-page-capability", "x-magpie-host-secret",
]);
const REQUEST_NONCE_QUERY = "_magpie_nonce";
const REQUEST_NONCE_PATTERN = /^[0-9a-f]{64}$/;

function acceptsEventStream(headers) {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === "accept" && String(value).toLowerCase().includes("text/event-stream")) return true;
  }
  return false;
}

function needsRequestNonce(method, headers) {
  const upper = String(method ?? "GET").toUpperCase();
  if (upper !== "GET" && upper !== "HEAD" && upper !== "OPTIONS") return true;
  return acceptsEventStream(headers);
}

function isLoopbackHost(hostname) {
  return hostname === "127.0.0.1" || hostname === "localhost" || hostname === "[::1]" || hostname === "::1";
}

function toHeaderObject(headers) {
  if (!headers) return {};
  if (headers instanceof Headers) return Object.fromEntries(headers.entries());
  if (Array.isArray(headers)) return Object.fromEntries(headers.map(([k, v]) => [String(k), String(v)]));
  return { ...headers };
}

function cleanRequestHeaders(headers) {
  const out = {};
  for (const [key, value] of Object.entries(toHeaderObject(headers))) {
    if (FORBIDDEN_REQUEST_HEADERS.has(key.toLowerCase())) {
      throw new ContractError(ERROR_CODES.TRANSPORT_FORBIDDEN_HEADER, `header "${key}" must not be supplied by the page transport`);
    }
    out[key] = value;
  }
  return out;
}

function validateRelativePath(path) {
  if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_PATH, "request path must be root-relative");
  }
  if (path.includes("\\") || path.includes("#") || /[\u0000-\u001f]/.test(path)) {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_PATH, "request path contains forbidden characters");
  }
  const decoded = decodeURIComponentSafe(path);
  if (decoded === null || decoded.includes("\\") || decoded.split(/[?#]/)[0].split("/").some((seg) => seg === "." || seg === "..")) {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_PATH, "request path must not traverse directories");
  }
  return path;
}

function decodeURIComponentSafe(value) {
  try { return decodeURIComponent(value); } catch { return null; }
}

/**
 * Host Native Bridge transport: the page talks to the Magpie window, which
 * holds the page capability and performs the same-origin Host service fetch.
 * Secret capabilities and nonces never enter the page URL or its JS context.
 */
export function createHostBridgeTransport({ bridge } = {}) {
  if (!bridge || typeof bridge.request !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_TRANSPORT, "Host bridge request is required");
  }
  return Object.freeze({
    kind: "host-bridge",
    async request(path, init = {}) {
      const validPath = validateRelativePath(path);
      const headers = cleanRequestHeaders(init.headers);
      return bridge.request(validPath, {
        method: init.method ?? "GET",
        headers,
        body: init.body,
        signal: init.signal,
      });
    },
  });
}

/**
 * Desktop transport: direct call to Magpie loopback APIs. It refuses non-local
 * origins, preserves a relative path boundary, omits credentials and never
 * accepts caller-supplied cookies or account pin headers.
 */
export function createDesktopLoopbackTransport({ baseUrl, fetchImpl = globalThis.fetch } = {}) {
  let base;
  try { base = new URL(baseUrl); } catch {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TARGET, "invalid loopback base URL");
  }
  if (!["http:", "https:"].includes(base.protocol) || !isLoopbackHost(base.hostname)) {
    throw new ContractError(ERROR_CODES.TRANSPORT_INSECURE_ORIGIN, "desktop transport requires a loopback origin");
  }
  if (base.username || base.password || (base.pathname !== "/" && base.pathname !== "") || base.search || base.hash) {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TARGET, "desktop transport base URL must be a bare origin");
  }
  if (base.protocol === "http:" && base.port === "443") {
    throw new ContractError(ERROR_CODES.TRANSPORT_INSECURE_ORIGIN, "inconsistent loopback origin");
  }
  if (typeof fetchImpl !== "function") throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fetch implementation is required");
  const origin = base.origin;
  return Object.freeze({
    kind: "desktop-loopback",
    async request(path, init = {}) {
      const validPath = validateRelativePath(path);
      const headers = cleanRequestHeaders(init.headers);
      return fetchImpl(`${origin}${validPath}`, {
        ...init,
        headers,
        credentials: "omit",
        redirect: "error",
      });
    },
  });
}

/**
 * Web transport: talks through Magpie's tokenized page-service proxy route.
 * The token is path-bound and never appears in error text. The caller never
 * supplies Origin/Cookie; WebView sends Origin: null automatically from the
 * sandboxed frame (verified server-side by the proxy gatekeeper).
 */
export function createWebTokenProxyTransport({ origin, token, capability, fetchImpl = globalThis.fetch } = {}) {
  assertServiceToken(token);
  if (typeof capability !== "string" || !REQUEST_NONCE_PATTERN.test(capability)) {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TOKEN, "page capability is required");
  }
  let base;
  try { base = new URL(origin); } catch {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TARGET, "invalid Magpie page origin");
  }
  if (!["http:", "https:"].includes(base.protocol) || !isLoopbackHost(base.hostname)) {
    throw new ContractError(ERROR_CODES.TRANSPORT_INSECURE_ORIGIN, "page service origin must be loopback");
  }
  if (base.username || base.password || (base.pathname !== "/" && base.pathname !== "") || base.search || base.hash) {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TARGET, "page origin must be a bare origin");
  }
  if (typeof fetchImpl !== "function") throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fetch implementation is required");
  const servicePath = `/_magpie/plugin/${token}/_magpie/service`;
  const originValue = base.origin;
  return Object.freeze({
    kind: "web-token-proxy",
    async request(path, init = {}) {
      const validPath = validateRelativePath(path);
      let target;
      try { target = new URL(`${servicePath}${validPath}`, originValue); } catch {
        throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TARGET, "invalid service request target");
      }
      if (!target.pathname.startsWith(`${servicePath}/`) && target.pathname !== servicePath) {
        throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_PATH, "request escapes the page service prefix");
      }
      if (target.origin !== originValue) {
        throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TARGET, "request must stay on the page origin");
      }
      const method = String(init.method ?? "GET").toUpperCase();
      const headers = cleanRequestHeaders(init.headers);
      const outbound = new URL(target.toString());
      if (outbound.searchParams.has(REQUEST_NONCE_QUERY)) {
        throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_PATH, "request path must not carry a request nonce");
      }
      if (needsRequestNonce(method, headers)) {
        const relativePath = decodeURIComponentSafe(target.pathname.slice(servicePath.length));
        if (relativePath === null) {
          throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_PATH, "request path could not be decoded");
        }
        const nonceUrl = new URL(`${servicePath}/_magpie/nonce`, originValue);
        nonceUrl.searchParams.set("method", method);
        nonceUrl.searchParams.set("path", relativePath);
        const nonceResponse = await fetchImpl(nonceUrl.toString(), {
          method: "GET",
          headers: { Accept: "application/json", "X-Magpie-Page-Capability": capability },
          credentials: "omit",
          redirect: "error",
          signal: init.signal,
        });
        if (!nonceResponse.ok) {
          throw new ContractError(ERROR_CODES.TRANSPORT_HTTP_ERROR, `request nonce failed with status ${nonceResponse.status}`, { status: nonceResponse.status });
        }
        let payload;
        try { payload = await nonceResponse.json(); } catch {
          throw new ContractError(ERROR_CODES.TRANSPORT_HTTP_ERROR, "request nonce response was not JSON");
        }
        const nonce = payload && typeof payload.nonce === "string" ? payload.nonce : "";
        if (!REQUEST_NONCE_PATTERN.test(nonce)) {
          throw new ContractError(ERROR_CODES.TRANSPORT_HTTP_ERROR, "request nonce response was invalid");
        }
        headers["X-Magpie-Request-Nonce"] = nonce;
      }
      if (outbound.searchParams.has(REQUEST_NONCE_QUERY)) {
        throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_PATH, "request path must not carry a request nonce");
      }
      headers["X-Magpie-Page-Capability"] = capability;
      return fetchImpl(outbound.toString(), {
        ...init,
        method,
        headers,
        credentials: "omit",
        redirect: "error",
      });
    },
  });
}

/**
 * Stock Magpie transport: the page itself is served from the service root
 * (direct loopback on Desktop, or behind Magpie's page-service proxy on Web),
 * so relative URLs stay inside the service and need no capability token. The
 * service enforces loopback Host/Origin checks in compatibility mode.
 */
export function createPageServiceTransport({ locationLike = globalThis.location, fetchImpl = globalThis.fetch } = {}) {
  let base;
  try {
    const href = typeof locationLike?.href === "string" && locationLike.href
      ? locationLike.href
      : `${locationLike?.origin ?? ""}${locationLike?.pathname ?? ""}`;
    base = new URL(href);
  } catch {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TARGET, "invalid page location");
  }
  if (!["http:", "https:"].includes(base.protocol) || !isLoopbackHost(base.hostname)) {
    throw new ContractError(ERROR_CODES.TRANSPORT_INSECURE_ORIGIN, "page transport requires a loopback origin");
  }
  if (base.username || base.password) {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TARGET, "page location must not carry credentials");
  }
  if (typeof fetchImpl !== "function") throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "fetch implementation is required");
  const root = new URL(".", base.origin + base.pathname).href;
  const rootPath = new URL(root).pathname;
  const origin = base.origin;
  return Object.freeze({
    kind: "page-service",
    async request(path, init = {}) {
      const validPath = validateRelativePath(path);
      const headers = cleanRequestHeaders(init.headers);
      let target;
      try { target = new URL(validPath.replace(/^\/+/, ""), root); } catch {
        throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TARGET, "invalid service request target");
      }
      if (target.origin !== origin || !target.pathname.startsWith(rootPath)) {
        throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_PATH, "request escapes the page service root");
      }
      return fetchImpl(target.href, {
        ...init,
        headers,
        credentials: "omit",
        redirect: "error",
      });
    },
  });
}

export { assertDistinctServicePort };
