import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createControlCenterService } from "./service.js";
import { ServiceClient } from "../magpie-page/service-client.js";
import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { isConversationId } from "../browser-runtime/contracts/ids.js";
import { normalizeChatRequest, normalizeChatStreamEvent } from "../magpie/chat-contract.js";

const WEB_ROOT = fileURLToPath(new URL("../../web/", import.meta.url));
const SRC_ROOT = fileURLToPath(new URL("../", import.meta.url));
const MAX_URL_LENGTH = 2048;
const FORBIDDEN_INBOUND_HEADERS = ["cookie", "authorization", "proxy-authorization", "x-magpie-account"];
const BASE_HEADERS = Object.freeze({
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
});
// Desktop renders this page in a sandboxed, opaque-origin iframe, so 'self'
// does not match its own loopback service; allow only that exact origin.
// 'unsafe-inline' styles are required: Magpie's bridge injects its base
// stylesheet as an inline <style> into every plugin page.
function htmlCsp(boundPort) {
  const service = `http://127.0.0.1:${boundPort}`;
  return [
    "default-src 'none'",
    `script-src 'self' ${service}`,
    `style-src 'self' 'unsafe-inline' ${service}`,
    `img-src 'self' data: ${service}`,
    `font-src 'self' ${service}`,
    `connect-src 'self' ${service}`,
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

const MIME = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
});

const FIXED_STATIC = Object.freeze({
  "/": "index.html",
  "/index.html": "index.html",
  "/app.js": "app.js",
  "/app-react.js": "app-react.js",
  "/styles.css": "styles.css",
  "/icon.svg": "icon.svg",
});

const LIB_PATH_RE = /^\/lib\/(ui\/[A-Za-z0-9_-]+\.js|magpie-page\/(?:transports|web-security|service-client|chat-service|chat-stream-adapters)\.js|magpie\/(?:chat-contract|data-sources|parse-utils)\.js|browser-runtime\/contracts\/[A-Za-z0-9_-]+\.js|config\/defaults\.js)$/;
const MAX_SSE_STREAMS = 8;
const SSE_HEARTBEAT_MS = 15000;
const MAX_CHAT_BODY_BYTES = 64 * 1024;
const MAX_SESSION_BODY_BYTES = 8 * 1024;
const CHAT_SESSION_RE = /^\/api\/chat\/sessions(?:\/([^/]+))?$/;

const CHAT_PUBLIC_ERROR_STATUS = Object.freeze({
  [ERROR_CODES.INVALID_REQUEST]: 400,
  [ERROR_CODES.AUTHORIZATION_FAILED]: 403,
  [ERROR_CODES.ACCOUNT_UNAVAILABLE]: 409,
  [ERROR_CODES.MODEL_UNAVAILABLE]: 409,
  [ERROR_CODES.PROVIDER_ERROR]: 502,
  [ERROR_CODES.CHAT_STREAM_INTERRUPTED]: 502,
  [ERROR_CODES.CHAT_PROVIDER_SWITCH]: 502,
  [ERROR_CODES.REQUEST_CANCELLED]: 499,
  [ERROR_CODES.STREAM_BACKPRESSURE]: 503,
  [ERROR_CODES.INTERNAL_ERROR]: 500,
});

const CHAT_ERROR_CODE_MAP = Object.freeze({
  [ERROR_CODES.INVALID_CONTRACT]: ERROR_CODES.INVALID_REQUEST,
  [ERROR_CODES.INVALID_SESSION_ID]: ERROR_CODES.INVALID_REQUEST,
  [ERROR_CODES.SESSION_DOMAIN_MIXED]: ERROR_CODES.INVALID_REQUEST,
  [ERROR_CODES.CONFIG_INVALID]: ERROR_CODES.INVALID_REQUEST,
  [ERROR_CODES.ROSTER_STALE]: ERROR_CODES.ACCOUNT_UNAVAILABLE,
  [ERROR_CODES.ROSTER_UNAVAILABLE]: ERROR_CODES.ACCOUNT_UNAVAILABLE,
  [ERROR_CODES.ROSTER_MALFORMED]: ERROR_CODES.ACCOUNT_UNAVAILABLE,
  [ERROR_CODES.ACCOUNT_UNKNOWN]: ERROR_CODES.ACCOUNT_UNAVAILABLE,
  [ERROR_CODES.ACCOUNT_DISABLED]: ERROR_CODES.ACCOUNT_UNAVAILABLE,
  [ERROR_CODES.ACCOUNT_NOT_ENABLED]: ERROR_CODES.ACCOUNT_UNAVAILABLE,
  [ERROR_CODES.MODEL_COMPATIBILITY_UNKNOWN]: ERROR_CODES.MODEL_UNAVAILABLE,
  [ERROR_CODES.MODEL_MISMATCH]: ERROR_CODES.MODEL_UNAVAILABLE,
  [ERROR_CODES.PINNED_REQUEST_FAILED]: ERROR_CODES.PROVIDER_ERROR,
  [ERROR_CODES.CHAT_REQUEST_FAILED]: ERROR_CODES.PROVIDER_ERROR,
  [ERROR_CODES.CHAT_CANCELLED]: ERROR_CODES.REQUEST_CANCELLED,
  [ERROR_CODES.CHAT_STREAM_INVALID]: ERROR_CODES.PROVIDER_ERROR,
  [ERROR_CODES.CHAT_PROVIDER_SWITCH]: ERROR_CODES.CHAT_PROVIDER_SWITCH,
  [ERROR_CODES.CHAT_STREAM_INTERRUPTED]: ERROR_CODES.CHAT_STREAM_INTERRUPTED,
  [ERROR_CODES.SSE_PROTOCOL_ERROR]: ERROR_CODES.CHAT_STREAM_INTERRUPTED,
  [ERROR_CODES.TOOLS_DISABLED]: ERROR_CODES.INVALID_REQUEST,
  [ERROR_CODES.TRANSPORT_CLOSED]: ERROR_CODES.CHAT_STREAM_INTERRUPTED,
  [ERROR_CODES.INVALID_TRANSPORT]: ERROR_CODES.AUTHORIZATION_FAILED,
  [ERROR_CODES.TRANSPORT_FORBIDDEN_HEADER]: ERROR_CODES.AUTHORIZATION_FAILED,
  [ERROR_CODES.TRANSPORT_INSECURE_ORIGIN]: ERROR_CODES.AUTHORIZATION_FAILED,
  [ERROR_CODES.TRANSPORT_INVALID_PATH]: ERROR_CODES.AUTHORIZATION_FAILED,
  [ERROR_CODES.TRANSPORT_INVALID_TARGET]: ERROR_CODES.AUTHORIZATION_FAILED,
  [ERROR_CODES.TRANSPORT_INVALID_TOKEN]: ERROR_CODES.AUTHORIZATION_FAILED,
  [ERROR_CODES.TRANSPORT_HTTP_ERROR]: ERROR_CODES.PROVIDER_ERROR,
  [ERROR_CODES.OWNERSHIP_VIOLATION]: ERROR_CODES.AUTHORIZATION_FAILED,
});

function publicChatErrorCode(code) {
  if (CHAT_PUBLIC_ERROR_STATUS[code] !== undefined) return code;
  return CHAT_ERROR_CODE_MAP[code] ?? ERROR_CODES.INTERNAL_ERROR;
}

function publicChatError(error) {
  const code = error instanceof ContractError
    ? publicChatErrorCode(error.code)
    : ERROR_CODES.INTERNAL_ERROR;
  const messages = Object.freeze({
    [ERROR_CODES.INVALID_REQUEST]: "chat request is invalid",
    [ERROR_CODES.AUTHORIZATION_FAILED]: "chat is not authorized by the host",
    [ERROR_CODES.ACCOUNT_UNAVAILABLE]: "selected account is unavailable",
    [ERROR_CODES.MODEL_UNAVAILABLE]: "model is unavailable",
    [ERROR_CODES.PROVIDER_ERROR]: "chat provider request failed",
    [ERROR_CODES.CHAT_STREAM_INTERRUPTED]: "chat stream was interrupted; not replayed",
    [ERROR_CODES.CHAT_PROVIDER_SWITCH]: "provider changed after the first token; not replayed",
    [ERROR_CODES.REQUEST_CANCELLED]: "chat request was cancelled",
    [ERROR_CODES.STREAM_BACKPRESSURE]: "chat stream queue overflowed",
    [ERROR_CODES.INTERNAL_ERROR]: "chat request failed",
  });
  return Object.freeze({ code, message: messages[code], status: CHAT_PUBLIC_ERROR_STATUS[code] ?? 500 });
}

function publicChatEvent(rawEvent) {
  const event = { ...rawEvent };
  if (event.type === "error") event.code = publicChatErrorCode(event.code);
  if (event.type === "cancelled") event.type = "cancelled";
  return normalizeChatStreamEvent(event);
}

function normalizeChatHttpRequest(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "chat request must be a JSON object");
  }
  if (typeof payload.conversationId !== "string" || !isConversationId(payload.conversationId)) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "conversationId is required");
  }
  if (payload.mode !== undefined || payload.accountRef !== undefined) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "the session owns the account selection");
  }
  const normalized = normalizeChatRequest({
    model: payload.model,
    messages: payload.messages,
    maxOutputTokens: payload.maxOutputTokens,
    stream: true,
  });
  const executionPath = payload.executionPath ?? "auto";
  if (!["auto", "primary", "fallback"].includes(executionPath)) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "executionPath must be auto, primary or fallback");
  }
  return Object.freeze({ conversationId: payload.conversationId, ...normalized, executionPath });
}

function readChatBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        req.destroy();
        reject(new ContractError(ERROR_CODES.INVALID_REQUEST, "chat request body exceeds the size limit"));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", () => reject(new ContractError(ERROR_CODES.INVALID_REQUEST, "chat request body could not be read")));
  });
}

function readJsonObjectBody(req, res, maxBytes) {
  return new Promise((resolve, reject) => {
    const contentType = String(req.headers["content-type"] ?? "").toLowerCase();
    if (!contentType.includes("application/json")) {
      reject(new ContractError(ERROR_CODES.INVALID_REQUEST, "Content-Type must be application/json"));
      return;
    }
    const declaredLength = Number(req.headers["content-length"]);
    if (!Number.isInteger(declaredLength) || declaredLength <= 0 || declaredLength > maxBytes) {
      reject(new ContractError(ERROR_CODES.INVALID_REQUEST, "Content-Length must be a positive integer within the limit"));
      return;
    }
    readChatBody(req, maxBytes).then((body) => {
      let parsed;
      try { parsed = JSON.parse(body.toString("utf8")); } catch {
        reject(new ContractError(ERROR_CODES.INVALID_REQUEST, "request body is not valid JSON"));
        return;
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        reject(new ContractError(ERROR_CODES.INVALID_REQUEST, "request body must be a JSON object"));
        return;
      }
      resolve(parsed);
    }, reject);
  });
}

function sessionSummary(session) {
  const { messages, ...rest } = session;
  return { ...rest, messageCount: messages.length };
}

function send(res, status, headers, body, head = false) {
  const outHeaders = { ...BASE_HEADERS, ...headers };
  if (body !== undefined && outHeaders["Content-Length"] === undefined) {
    outHeaders["Content-Length"] = Buffer.byteLength(body);
  }
  res.writeHead(status, outHeaders);
  res.end(head ? undefined : body);
}

function sendJson(res, status, payload, extra = {}, head = false) {
  send(res, status, {
    "Content-Type": "application/json; charset=utf-8",
    ...extra,
  }, JSON.stringify(payload), head);
}

function sendError(res, status, message, head = false) {
  sendJson(res, status, { error: message }, {}, head);
}

/**
 * Origin gate mirroring Magpie's own page service: navigation requests have no
 * Origin, sandboxed frames send "null", same-origin module/fetch requests send
 * the service's loopback origin, and Wails' desktop webview sends wails.localhost.
 */
function originAllowed(origin, boundPort, { allowNull = false, allowWails = false } = {}) {
  if (origin === undefined) return true;
  if (typeof origin !== "string" || !origin) return false;
  if (origin === "null") return allowNull;
  const value = origin.toLowerCase();
  if (allowWails && /^https?:\/\/wails\.localhost(?::\d+)?$/.test(value)) return true;
  return value === `http://127.0.0.1:${boundPort}` || value === `http://localhost:${boundPort}` || value === `http://[::1]:${boundPort}`;
}

function hostAllowed(host, boundPort) {
  if (typeof host !== "string") return false;
  const value = host.toLowerCase();
  return value === `127.0.0.1:${boundPort}` || value === `localhost:${boundPort}` || value === `[::1]:${boundPort}`;
}

function secretAllowed(actual, expected) {
  if (typeof actual !== "string" || typeof expected !== "string" || !actual || !expected) return false;
  const a = Buffer.from(actual);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function parseUrl(rawUrl) {
  if (typeof rawUrl !== "string" || rawUrl.length > MAX_URL_LENGTH || rawUrl.includes("\\") || /[\u0000-\u001f\s]/.test(rawUrl)) return null;
  try {
    const base = "http://127.0.0.1";
    const url = new URL(rawUrl, base);
    if (url.origin !== base) return null;
    if (url.pathname.includes("..")) return null;
    return url;
  } catch {
    return null;
  }
}

function resolveStatic(pathname) {
  const fixed = FIXED_STATIC[pathname];
  if (fixed) return { root: WEB_ROOT, relative: fixed };
  if (LIB_PATH_RE.test(pathname)) {
    return { root: SRC_ROOT, relative: pathname.slice("/lib/".length) };
  }
  return null;
}

/**
 * Create the magpie-nest-manager page HTTP service. It binds loopback only, serves
 * the static UI plus three read-only JSON endpoints, and never forwards
 * browser credentials upstream. `port: 0` is accepted for tests.
 */
export function createControlCenterServer({
  port = 3487,
  service = createControlCenterService(),
  serviceInfo = { name: "magpie-nest-manager", version: "0.0.0" },
  hostSecret = process.env.MAGPIE_SERVICE_SECRET,
} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error("port must be an integer between 0 and 65535");
  // Patched Magpie Hosts inject MAGPIE_SERVICE_SECRET and get the strict
  // per-request secret gate. Official Magpie builds have no such secret; the
  // service then follows Magpie's stock page-service model: loopback bind,
  // loopback Host, loopback or opaque-sandbox Origin, CORS for the sandboxed
  // page only. `hostSecret` absent/empty selects that compatibility mode.
  const secretConfigured = hostSecret !== undefined && hostSecret !== null && hostSecret !== "";
  if (secretConfigured && (typeof hostSecret !== "string" || hostSecret.length < 32)) {
    throw new Error("MAGPIE_SERVICE_SECRET must be at least 32 characters when configured");
  }
  const strictHostAuth = secretConfigured;
  if (!service || typeof service.snapshot !== "function" || typeof service.sessionRoute !== "function") {
    throw new Error("control center service is required");
  }
  let boundPort = port;
  let running = false;
  const sseCleanups = new Set();

  async function handleChat(req, res, url) {
    if (url.search) {
      sendJson(res, 400, { error: publicChatError(new ContractError(ERROR_CODES.INVALID_REQUEST, "query is not accepted")) });
      return;
    }
    const contentType = String(req.headers["content-type"] ?? "");
    if (!contentType.toLowerCase().includes("application/json")) {
      sendJson(res, 415, { error: publicChatError(new ContractError(ERROR_CODES.INVALID_REQUEST, "Content-Type must be application/json")) });
      return;
    }
    const declaredLength = Number(req.headers["content-length"]);
    if (!Number.isInteger(declaredLength) || declaredLength <= 0 || declaredLength > MAX_CHAT_BODY_BYTES) {
      sendJson(res, 413, { error: publicChatError(new ContractError(ERROR_CODES.INVALID_REQUEST, "Content-Length must be a positive integer within the limit")) });
      return;
    }
    if (typeof service.chatTurn !== "function") {
      sendJson(res, 500, { error: publicChatError(new ContractError(ERROR_CODES.INTERNAL_ERROR, "chat service is unavailable")) });
      return;
    }

    let body;
    let request;
    try {
      body = await readChatBody(req, MAX_CHAT_BODY_BYTES);
      request = normalizeChatHttpRequest(JSON.parse(body.toString("utf8")));
    } catch (error) {
      const publicError = error instanceof SyntaxError
        ? publicChatError(new ContractError(ERROR_CODES.INVALID_REQUEST, "chat request body is not valid JSON"))
        : publicChatError(error);
      sendJson(res, publicError.status, { error: publicError });
      return;
    }

    const controller = new AbortController();
    const abort = () => {
      if (!controller.signal.aborted) controller.abort(new Error("chat request closed"));
    };
    req.on("close", abort);
    res.on("close", abort);
    let headersSent = false;
    let lastEventId = 0;
    const writeEvent = (event) => {
      if (res.writableEnded) return;
      lastEventId += 1;
      res.write(`id: ${lastEventId}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    };
    try {
      const iterator = service.chatTurn(request, controller.signal)[Symbol.asyncIterator]();
      let first;
      try {
        first = await iterator.next();
      } catch (error) {
        const publicError = publicChatError(error);
        sendJson(res, publicError.status, { error: publicError });
        return;
      }
      if (first.done) {
        const publicError = publicChatError(new ContractError(ERROR_CODES.CHAT_STREAM_INTERRUPTED, "chat stream ended without events"));
        sendJson(res, publicError.status, { error: publicError });
        return;
      }

      res.writeHead(200, {
        ...BASE_HEADERS,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",
      });
      headersSent = true;
      writeEvent(publicChatEvent(first.value));

      while (true) {
        let step;
        try {
          step = await iterator.next();
        } catch (error) {
          const publicError = publicChatError(error);
          writeEvent(normalizeChatStreamEvent({ type: "error", code: publicError.code, message: publicError.message }));
          break;
        }
        if (step.done || res.writableEnded) break;
        writeEvent(publicChatEvent(step.value));
      }
    } finally {
      req.off("close", abort);
      res.off("close", abort);
      abort();
      if (!res.writableEnded) res.end();
    }
  }

  function sessionError(res, error, head) {
    if (error instanceof ContractError) {
      if (error.code === ERROR_CODES.INVALID_SESSION_ID && /conversation/i.test(error.message || "")) {
        sendError(res, 404, "session was not found", head);
        return;
      }
      sendError(res, 400, error.message || "session request is invalid", head);
      return;
    }
    sendError(res, 500, "session request failed", head);
  }

  async function handleChatSession(req, res, url, method, id, head) {
    if (url.search) {
      sendError(res, 400, "query is not accepted", head);
      return;
    }
    if (!["GET", "HEAD", "POST", "PATCH", "DELETE"].includes(method)) {
      send(res, 405, { "Content-Type": "application/json; charset=utf-8", "Allow": "GET, HEAD, POST, PATCH, DELETE" }, JSON.stringify({ error: "method not allowed" }), head);
      return;
    }
    if (id !== null && !isConversationId(id)) {
      sendError(res, 400, "conversation id is invalid", head);
      return;
    }
    try {
      if (id === null) {
        if (method === "POST") {
          const body = await readJsonObjectBody(req, res, MAX_SESSION_BODY_BYTES);
          const session = service.createChatSession({
            title: body.title ?? null,
            mode: body.mode,
            accountRef: body.accountRef ?? null,
          });
          sendJson(res, 201, { session }, {}, head);
          return;
        }
        if (method === "GET" || method === "HEAD") {
          sendJson(res, 200, { sessions: service.listChatSessions().map(sessionSummary) }, {}, head);
          return;
        }
        send(res, 405, { "Content-Type": "application/json; charset=utf-8", "Allow": "GET, HEAD, POST" }, JSON.stringify({ error: "method not allowed" }), head);
        return;
      }
      if (method === "GET" || method === "HEAD") {
        const session = service.getChatSession(id);
        if (!session) {
          sendError(res, 404, "session was not found", head);
          return;
        }
        sendJson(res, 200, { session }, {}, head);
        return;
      }
      if (method === "PATCH") {
        const body = await readJsonObjectBody(req, res, MAX_SESSION_BODY_BYTES);
        const session = service.updateChatSession(id, body);
        sendJson(res, 200, { session }, {}, head);
        return;
      }
      if (method === "DELETE") {
        service.deleteChatSession(id);
        sendJson(res, 200, { deleted: true }, {}, head);
        return;
      }
      send(res, 405, { "Content-Type": "application/json; charset=utf-8", "Allow": "GET, HEAD, PATCH, DELETE" }, JSON.stringify({ error: "method not allowed" }), head);
    } catch (error) {
      sessionError(res, error, head);
    }
  }

  // A sandboxed frame is an opaque origin, so its module and style fetches
  // are cross-origin and need an explicit allow. Only static files are
  // public code: /api/ answers stay without it.
  const STATIC_CORS = { "Access-Control-Allow-Origin": "*" };

  async function handle(req, res) {
    const method = req.method || "GET";
    const head = method === "HEAD";
    const url = parseUrl(req.url);
    const pathname = url?.pathname ?? "";
    const compatOrigin = strictHostAuth ? undefined : Object.freeze({ allowNull: true, allowWails: true });
    // Stock Magpie's sandboxed page is an opaque origin, so its JSON requests
    // trigger a CORS preflight. Strict (patched Host) mode keeps rejecting it.
    if (!strictHostAuth && method === "OPTIONS") {
      if (!hostAllowed(req.headers.host, boundPort)) {
        sendError(res, 403, "invalid host");
        return;
      }
      if (!originAllowed(req.headers.origin, boundPort, compatOrigin)) {
        sendError(res, 403, "invalid origin");
        return;
      }
      send(res, 204, {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, HEAD, POST, PATCH, DELETE",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "600",
        "Content-Length": "0",
      }, undefined);
      return;
    }
    const isChatPost = method === "POST" && pathname === "/api/chat";
    const sessionMatch = CHAT_SESSION_RE.exec(pathname);
    const isChatSession = Boolean(sessionMatch);
    const isChatSessionWrite = isChatSession && (method === "POST" || method === "PATCH" || method === "DELETE");
    if (!isChatPost && !isChatSessionWrite && method !== "GET" && method !== "HEAD") {
      send(res, 405, {
        "Content-Type": "application/json; charset=utf-8",
        "Allow": pathname === "/api/chat" ? "POST" : isChatSession ? "GET, HEAD, POST, PATCH, DELETE" : "GET, HEAD",
      }, JSON.stringify({ error: "method not allowed" }));
      return;
    }
    if (pathname === "/api/chat" && method !== "POST") {
      send(res, 405, {
        "Content-Type": "application/json; charset=utf-8",
        "Allow": "POST",
      }, JSON.stringify({ error: "method not allowed" }));
      return;
    }
    if (!hostAllowed(req.headers.host, boundPort)) {
      sendError(res, 403, "invalid host");
      return;
    }
    if (!originAllowed(req.headers.origin, boundPort, compatOrigin)) {
      sendError(res, 403, "invalid origin");
      return;
    }
    if (strictHostAuth) {
      if (!secretAllowed(req.headers["x-magpie-host-secret"], hostSecret)) {
        sendError(res, 403, "unauthorized host");
        return;
      }
    } else {
      res.setHeader("Access-Control-Allow-Origin", "*");
    }
    if (FORBIDDEN_INBOUND_HEADERS.some((name) => req.headers[name] !== undefined)) {
      sendError(res, 400, "credentials must not be sent to this service");
      return;
    }
    const allowsBody = isChatPost || (isChatSessionWrite && method !== "DELETE");
    if (!allowsBody && (req.headers["transfer-encoding"] !== undefined || (req.headers["content-length"] !== undefined && req.headers["content-length"] !== "0"))) {
      sendError(res, 400, "request bodies are not accepted");
      return;
    }
    if (allowsBody && req.headers["transfer-encoding"] !== undefined) {
      sendError(res, 400, "chunked request bodies are not accepted", false);
      return;
    }
    if (!url) {
      sendError(res, 400, "invalid request target", head);
      return;
    }

    if (isChatPost) {
      await handleChat(req, res, url);
      return;
    }
    if (isChatSession) {
      await handleChatSession(req, res, url, method, sessionMatch[1] ?? null, head);
      return;
    }

    if (pathname === "/api/ping") {
      sendJson(res, 200, { ok: true, service: serviceInfo.name, version: serviceInfo.version }, {}, head);
      return;
    }
    if (pathname === "/api/snapshot") {
      if (url.search) {
        sendError(res, 400, "query is not accepted", head);
        return;
      }
      try {
        const snapshot = await service.snapshot();
        sendJson(res, 200, snapshot, {}, head);
      } catch {
        sendError(res, 500, "snapshot request failed", head);
      }
      return;
    }
    if (pathname === "/api/events") {
      if (method !== "GET") {
        sendError(res, 405, "method not allowed", head);
        return;
      }
      if (url.search) {
        sendError(res, 400, "query is not accepted", head);
        return;
      }
      if (sseCleanups.size >= MAX_SSE_STREAMS) {
        sendError(res, 503, "too many event streams", head);
        return;
      }
      res.writeHead(200, {
        ...BASE_HEADERS,
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        "Connection": "keep-alive",
      });
      res.write(`retry: 5000\nevent: ready\ndata: ${JSON.stringify({ at: new Date().toISOString(), service: serviceInfo.name })}\n\n`);
      let closed = false;
      let heartbeat = null;
      const cleanup = () => {
        if (closed) return;
        closed = true;
        if (heartbeat) clearInterval(heartbeat);
        sseCleanups.delete(cleanup);
        if (!res.writableEnded) res.end();
      };
      heartbeat = setInterval(() => {
        if (res.writableEnded) cleanup();
        else res.write(": heartbeat\n\n");
      }, SSE_HEARTBEAT_MS);
      heartbeat.unref?.();
      sseCleanups.add(cleanup);
      req.on("close", cleanup);
      res.on("error", cleanup);
      return;
    }
    if (pathname === "/api/session-route") {
      const sessions = url.searchParams.getAll("session");
      if (sessions.length !== 1 || [...url.searchParams.keys()].some((key) => key !== "session")) {
        sendError(res, 400, "exactly one session parameter is required", head);
        return;
      }
      try {
        const result = await service.sessionRoute(sessions[0]);
        sendJson(res, 200, result, {}, head);
      } catch (error) {
        if (error?.name === "ContractError") {
          sendError(res, 400, "session id is invalid", head);
        } else {
          sendError(res, 500, "session route request failed", head);
        }
      }
      return;
    }
    if (pathname.startsWith("/api/")) {
      sendError(res, 404, "not found", head);
      return;
    }
    if (method !== "GET" && method !== "HEAD") {
      sendError(res, 405, "method not allowed", head);
      return;
    }
    const target = resolveStatic(pathname);
    if (!target) {
      sendError(res, 404, "not found", head);
      return;
    }
    const fullPath = path.resolve(target.root, target.relative);
    if (!fullPath.startsWith(path.resolve(target.root) + path.sep)) {
      sendError(res, 404, "not found", head);
      return;
    }
    try {
      const body = await readFile(fullPath);
      const ext = path.extname(fullPath);
      const headers = { ...STATIC_CORS, "Content-Type": MIME[ext] ?? "application/octet-stream" };
      if (ext === ".html") headers["Content-Security-Policy"] = htmlCsp(boundPort);
      send(res, 200, headers, body, head);
    } catch {
      sendError(res, 404, "not found", head);
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) sendError(res, 500, "request failed");
      else res.destroy();
    });
  });

  return Object.freeze({
    get port() { return boundPort; },
    get url() { return `http://127.0.0.1:${boundPort}/`; },
    get running() { return running; },
    start() {
      if (running) return Promise.resolve({ port: boundPort, url: `http://127.0.0.1:${boundPort}/` });
      return new Promise((resolve, reject) => {
        const onError = (error) => {
          server.off("listening", onListening);
          reject(error);
        };
        const onListening = () => {
          server.off("error", onError);
          running = true;
          const address = server.address();
          boundPort = typeof address === "object" && address ? address.port : port;
          resolve({ port: boundPort, url: `http://127.0.0.1:${boundPort}/` });
        };
        server.once("error", onError);
        server.once("listening", onListening);
        server.listen(port, "127.0.0.1");
      });
    },
    stop() {
      if (!running) return Promise.resolve();
      running = false;
      for (const cleanup of [...sseCleanups]) cleanup();
      return new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },
  });
}

export { ServiceClient };
