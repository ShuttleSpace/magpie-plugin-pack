import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";

export const SERVICE_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export function assertServiceToken(token) {
  if (typeof token !== "string" || !SERVICE_TOKEN_PATTERN.test(token)) {
    // Never include the supplied token in the message.
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TOKEN, "invalid Magpie page service token");
  }
  return token;
}

function toHeaderEntries(headers) {
  if (!headers) return [];
  if (headers instanceof Headers) return [...headers.entries()];
  if (Array.isArray(headers)) return headers.map(([k, v]) => [String(k), String(v)]);
  return Object.entries(headers).map(([k, v]) => [String(k), String(v)]);
}

/**
 * Gatekeeper rules for a Host service request: Origin is absent (Host/native
 * fetch) or the exact expected service origin; "null" is never a trusted
 * identity. Cookie and raw account-pin headers are stripped before forwarding.
 */
export function guardServiceProxyRequest(headers, { origin: expectedOrigin } = {}) {
  const entries = toHeaderEntries(headers);
  let origin = null;
  const forwarded = {};
  for (const [key, value] of entries) {
    const lower = key.toLowerCase();
    if (lower === "origin") { origin = value; continue; }
    if (lower === "cookie" || lower === "x-magpie-account" || lower === "proxy-authorization") continue;
    forwarded[key] = value;
  }
  const acceptedOrigin = expectedOrigin ? new URL(expectedOrigin).origin : null;
  if (origin !== null && (!acceptedOrigin || origin !== acceptedOrigin)) {
    return { allowed: false, status: 403, reason: "Origin must be absent or match the Host origin", headers: {} };
  }
  return { allowed: true, status: 200, reason: null, headers: forwarded };
}

/** Strip cookies from response headers before returning to the page. */
export function sanitizeServiceProxyResponseHeaders(headers) {
  const result = {};
  for (const [key, value] of toHeaderEntries(headers)) {
    if (key.toLowerCase() === "set-cookie") continue;
    result[key] = value;
  }
  return result;
}

/**
 * Rewrite a page CSP for the Magpie service origin, mirroring the audited
 * page-service behavior: directives that include 'self' gain explicit service
 * sources (plus ws/wss for connect/default), and sandbox/frame-ancestors are
 * forced. `connect-src 'none'` is preserved as 'none' because it lacks 'self'.
 */
export function rewriteServiceCsp(cspHeaderValue, serviceRoot) {
  let root;
  try { root = new URL(serviceRoot); } catch {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TARGET, "invalid service root URL");
  }
  if (root.protocol !== "http:" && root.protocol !== "https:") {
    throw new ContractError(ERROR_CODES.TRANSPORT_INSECURE_ORIGIN, "service root must use http or https");
  }
  const serviceUrl = root.origin;
  const wsUrl = serviceUrl.replace(/^http/, "ws");
  const wssUrl = serviceUrl.replace(/^http/, "wss");
  const directives = (cspHeaderValue ?? "")
    .split(";")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [name, ...tokens] = part.split(/\s+/);
      return { name, lower: name.toLowerCase(), tokens };
    })
    .filter(({ lower }) => lower !== "sandbox" && lower !== "frame-ancestors");
  const output = [];
  for (const directive of directives) {
    const self = directive.tokens.find((t) => t.toLowerCase() === "'self'");
    if (!self) {
      output.push(`${directive.name} ${directive.tokens.join(" ")}`.trim());
      continue;
    }
    const extra = [serviceUrl];
    if (directive.lower === "connect-src" || directive.lower === "default-src") extra.push(wsUrl, wssUrl);
    const seen = new Set(directive.tokens.map((t) => t.toLowerCase()));
    const additions = extra.filter((value) => !seen.has(value.toLowerCase()));
    output.push(`${directive.name} ${[...directive.tokens, ...additions].join(" ")}`.trim());
  }
  output.push("sandbox allow-scripts");
  output.push("frame-ancestors 'self'");
  return output.join("; ");
}

/** Reject service ports that would recursively target the gateway itself. */
export function assertDistinctServicePort(servicePort, gatewayPort) {
  if (!Number.isInteger(servicePort) || servicePort < 1 || servicePort > 65_535) {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TARGET, "service port must be a valid TCP port");
  }
  if (servicePort === gatewayPort) {
    throw new ContractError(ERROR_CODES.TRANSPORT_INVALID_TARGET, "service port must differ from the gateway port");
  }
  return servicePort;
}
