const DEFAULT_GATEWAY_PORT = 3425;
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export class UpstreamError extends Error {
  constructor(message) {
    super(message);
    this.name = "UpstreamError";
    this.safe = true;
  }
}

/**
 * Normalize the host-injected MAGPIE_ADDR (host:port) into a loopback origin.
 * Wildcard bind addresses are rewritten to 127.0.0.1 as Magpie's host does;
 * non-loopback addresses are refused so no account traffic leaves the machine.
 */
export function normalizeGatewayAddress(raw = process.env.MAGPIE_ADDR) {
  const value = typeof raw === "string" && raw.trim() ? raw.trim() : `127.0.0.1:${DEFAULT_GATEWAY_PORT}`;
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `http://${value}`);
  } catch {
    throw new UpstreamError("Magpie gateway address is invalid");
  }
  if (url.protocol !== "http:") throw new UpstreamError("Magpie gateway address must use http");
  if (url.username || url.password || (url.pathname !== "/" && url.pathname !== "") || url.search || url.hash) {
    throw new UpstreamError("Magpie gateway address must be a bare host:port");
  }
  const hostname = url.hostname.toLowerCase();
  if (hostname === "0.0.0.0" || hostname === "::" || hostname === "[::]") {
    url.hostname = "127.0.0.1";
  } else if (!LOOPBACK_HOSTS.has(hostname)) {
    throw new UpstreamError("Magpie gateway address must be loopback");
  }
  const port = url.port || String(DEFAULT_GATEWAY_PORT);
  return `http://${url.hostname}:${port}`;
}

function safePath(path) {
  if (typeof path !== "string" || !/^\/(v1|api)\/[A-Za-z0-9_.?=&%+:/:-]*$/.test(path) || path.includes("..") || path.includes("//")) {
    throw new UpstreamError("Magpie API path is invalid");
  }
  return path;
}

async function readTextBounded(response, maxBytes) {
  const declared = Number(response.headers?.get?.("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new UpstreamError("Magpie API response is too large");
  }
  if (!response.body || typeof response.body.getReader !== "function") {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) throw new UpstreamError("Magpie API response is too large");
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new UpstreamError("Magpie API response is too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock?.();
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

/**
 * Read-only Magpie Gateway client. It sends no incoming browser headers and
 * never reads credential files; the plugin host attaches its loopback auth.
 */
export function createMagpieClient({
  address = process.env.MAGPIE_ADDR,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxResponseBytes = MAX_RESPONSE_BYTES,
} = {}) {
  if (typeof fetchImpl !== "function") throw new UpstreamError("fetch implementation is required");
  const origin = normalizeGatewayAddress(address);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new UpstreamError("timeout must be positive");

  return Object.freeze({
    origin,
    async getJson(path) {
      const target = `${origin}${safePath(path)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      timer.unref?.();
      let response;
      try {
        response = await fetchImpl(target, {
          method: "GET",
          headers: { accept: "application/json" },
          credentials: "omit",
          redirect: "error",
          signal: controller.signal,
        });
      } catch (error) {
        if (controller.signal.aborted) throw new UpstreamError("Magpie API request timed out");
        throw new UpstreamError("Magpie API is unreachable");
      } finally {
        clearTimeout(timer);
      }
      if (!response || typeof response.ok !== "boolean") throw new UpstreamError("Magpie API returned an invalid response");
      if (!response.ok) throw new UpstreamError(`Magpie API returned HTTP ${response.status}`);
      let text;
      try {
        text = await readTextBounded(response, maxResponseBytes);
      } catch (error) {
        if (error instanceof UpstreamError) throw error;
        throw new UpstreamError("Magpie API response could not be read");
      }
      try {
        return JSON.parse(text);
      } catch {
        throw new UpstreamError("Magpie API returned invalid JSON");
      }
    },
  });
}

/** Return only safe, bounded text; unknown errors never leak raw detail. */
export function safeErrorMessage(error, maxLength = 240) {
  let message = "Unexpected service error";
  if (error instanceof UpstreamError || error?.name === "ContractError") {
    message = String(error.message || message);
  }
  message = message.replace(/[0-9a-f]{32,}/gi, "[redacted]");
  return message.length > maxLength ? `${message.slice(0, maxLength)}…` : message;
}
