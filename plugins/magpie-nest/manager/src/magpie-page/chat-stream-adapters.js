import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { createHostBridgeTransport, createWebTokenProxyTransport } from "./transports.js";

const DEFAULT_MAX_QUEUE_BYTES = 256 * 1024;

function assertSignal(signal) {
  if (signal !== undefined && signal !== null && typeof signal?.aborted !== "boolean") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "signal must be an AbortSignal");
  }
}

function bytesToBase64(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
}

function base64ToBytes(text) {
  if (typeof text !== "string" || text.length === 0) {
    throw new ContractError(ERROR_CODES.SSE_PROTOCOL_ERROR, "stream chunk must be a non-empty base64 string");
  }
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || (text.length % 4) !== 0) {
    throw new ContractError(ERROR_CODES.SSE_PROTOCOL_ERROR, "stream chunk base64 is invalid");
  }
  let bin;
  try { bin = atob(text); } catch {
    throw new ContractError(ERROR_CODES.SSE_PROTOCOL_ERROR, "stream chunk base64 could not be decoded");
  }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  // Verify the chunk was a complete base64 block (no truncated padding ambiguity).
  if (bytesToBase64(bytes) !== text) {
    throw new ContractError(ERROR_CODES.SSE_PROTOCOL_ERROR, "stream chunk base64 is not a canonical complete block");
  }
  return bytes;
}

function makeAbortError(reason) {
  if (reason?.name === "AbortError") return reason;
  return Object.assign(new Error(reason?.message || "Aborted"), { name: "AbortError", cause: reason });
}

/**
 * Low-level Desktop stream adapter for the audited Host bridge contract:
 *   call("service.stream.open", {sid, method, path, headers, body}) -> meta
 *   Host emits {event:"service.stream", sid, chunk|done|error}
 *   call("service.abort", {sid}) on cancel
 *
 * This keeps the base64->Uint8Array->ReadableStream mapping in Manager code so it
 * is testable without a real Host. It does not invent nonce/capability logic.
 */
export function createDesktopBridgeStreamTransport({ call, onEvent, offEvent, maxQueueBytes = DEFAULT_MAX_QUEUE_BYTES } = {}) {
  if (typeof call !== "function") throw new ContractError(ERROR_CODES.INVALID_TRANSPORT, "Host bridge call is required");
  if (typeof onEvent !== "function" || typeof offEvent !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_TRANSPORT, "Host bridge stream events are required");
  }
  if (!Number.isSafeInteger(maxQueueBytes) || maxQueueBytes <= 0) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "maxQueueBytes must be a positive integer");
  }
  const active = new Set();
  let nextSid = 0;

  async function request(path, init = {}) {
    assertSignal(init.signal);
    const method = String(init.method || "GET").toUpperCase();
    const headers = { ...(init.headers || {}) };
    const body = init.body == null ? "" : String(init.body);
    const sid = `mcc_s${++nextSid}_${Date.now().toString(36)}`;
    const queue = [];
    let queueBytes = 0;
    let controller = null;
    let openedMeta = null;
    let openSettled = false;
    let terminal = false;
    let abortSent = false;
    let removed = false;
    let pendingBeforeOpen = [];
    let resolveMeta;
    let rejectMeta;
    const metaPromise = new Promise((resolve, reject) => { resolveMeta = resolve; rejectMeta = reject; });

    const entry = { sid, controller: new AbortController() };
    active.add(entry);

    const cleanup = () => {
      if (removed) return;
      removed = true;
      offEvent(handler);
      active.delete(entry);
      init.signal?.removeEventListener("abort", onAbort);
    };

    const sendAbortOnce = () => {
      if (abortSent) return;
      abortSent = true;
      Promise.resolve(call("service.abort", { sid })).catch(() => {});
    };

    const fail = (error) => {
      if (terminal) return;
      terminal = true;
      cleanup();
      if (!openSettled) {
        openSettled = true;
        rejectMeta(error);
      }
      try { controller?.error(error); } catch { /* already closed */ }
    };

    const close = () => {
      if (terminal) return;
      terminal = true;
      cleanup();
      if (!openSettled) {
        openSettled = true;
        rejectMeta(new ContractError(ERROR_CODES.CHAT_STREAM_INTERRUPTED, "chat stream closed before it opened"));
      }
      try { controller?.close(); } catch { /* already closed */ }
    };

    const onAbort = () => {
      const reason = makeAbortError(init.signal?.reason);
      sendAbortOnce();
      fail(reason);
    };

    const handleMessage = (message) => {
      if (terminal) return;
      if (typeof message.seq === "number") {
        // Host currently does not send seq; if it does, enforce strict order.
        if (!Number.isSafeInteger(message.seq) || message.seq < 0) {
          sendAbortOnce();
          fail(new ContractError(ERROR_CODES.SSE_PROTOCOL_ERROR, "stream sequence is invalid"));
          return;
        }
        const expected = (entry.lastSeq ?? -1) + 1;
        if (message.seq !== expected) {
          sendAbortOnce();
          fail(new ContractError(ERROR_CODES.SSE_PROTOCOL_ERROR, `stream sequence mismatch: expected ${expected}, got ${message.seq}`));
          return;
        }
        entry.lastSeq = message.seq;
      }
      if (message.done === true) { close(); return; }
      if (message.error) {
        sendAbortOnce();
        fail(new ContractError(ERROR_CODES.CHAT_STREAM_INTERRUPTED, String(message.error || "chat stream failed")));
        return;
      }
      if (typeof message.chunk !== "string") {
        sendAbortOnce();
        fail(new ContractError(ERROR_CODES.SSE_PROTOCOL_ERROR, "stream chunk is missing"));
        return;
      }
      let bytes;
      try { bytes = base64ToBytes(message.chunk); } catch (error) { sendAbortOnce(); fail(error); return; }
      if (queueBytes + bytes.byteLength > maxQueueBytes) {
        sendAbortOnce();
        fail(new ContractError(ERROR_CODES.STREAM_BACKPRESSURE, "chat stream queue overflowed"));
        return;
      }
      queueBytes += bytes.byteLength;
      queue.push(bytes);
      if (controller) {
        while (queue.length) {
          const next = queue.shift();
          queueBytes -= next.byteLength;
          controller.enqueue(next);
        }
      }
    };

    const handler = (message) => {
      if (!message || message.event !== "service.stream" || message.sid !== sid) return;
      if (!openSettled && !terminal) {
        pendingBeforeOpen.push(message);
        return;
      }
      handleMessage(message);
    };

    onEvent(handler);
    if (init.signal?.aborted) onAbort();
    else init.signal?.addEventListener("abort", onAbort, { once: true });

    const openPromise = Promise.resolve(call("service.stream.open", { sid, method, path, headers, body }));
    openPromise.then((meta) => {
      if (terminal) {
        // Cancel raced before open resolved: best effort abort after sid registration.
        if (abortSent || init.signal?.aborted) Promise.resolve(call("service.abort", { sid })).catch(() => {});
        return;
      }
      openedMeta = meta && typeof meta === "object" ? meta : {};
      openSettled = true;
      resolveMeta(openedMeta);
      if (init.signal?.aborted) {
        Promise.resolve(call("service.abort", { sid })).catch(() => {});
        fail(makeAbortError(init.signal.reason));
        return;
      }
      const pending = pendingBeforeOpen;
      pendingBeforeOpen = [];
      for (const msg of pending) handleMessage(msg);
    }, (error) => {
      pendingBeforeOpen = [];
      fail(error instanceof ContractError ? error : new ContractError(ERROR_CODES.CHAT_REQUEST_FAILED, String(error?.message || "stream open failed"), { cause: error }));
    });

    const stream = new ReadableStream({
      start(c) {
        controller = c;
        if (init.signal?.aborted) {
          onAbort();
          return;
        }
        while (queue.length) {
          const next = queue.shift();
          queueBytes -= next.byteLength;
          c.enqueue(next);
        }
      },
      cancel(reason) {
        sendAbortOnce();
        const err = makeAbortError(reason);
        if (!terminal) fail(err);
        cleanup();
      },
    });

    const meta = await metaPromise;
    if (init.signal?.aborted) {
      sendAbortOnce();
      throw makeAbortError(init.signal.reason);
    }
    return new Response(stream, { status: meta?.status || 502, headers: meta?.headers || {} });
  }

  function close(reason = new Error("chat transport closed")) {
    for (const entry of [...active]) {
      if (!entry.controller.signal.aborted) entry.controller.abort(reason);
      Promise.resolve(call("service.abort", { sid: entry.sid })).catch(() => {});
      active.delete(entry);
    }
  }

  return Object.freeze({
    kind: "desktop-host-stream",
    request,
    close,
    get activeCount() { return active.size; },
  });
}

/**
 * Desktop stream transport over Magpie's authenticated Host bridge.
 *
 * Prefers the patched high-level `bridge.request()` (which already maps
 * service.stream.open/sid/base64/abort inside the Host page bridge). Falls back
 * to the low-level call/event contract when only raw bridge methods are exposed.
 */
export function createDesktopChatStreamTransport({ bridge, maxQueueBytes = DEFAULT_MAX_QUEUE_BYTES } = {}) {
  if (bridge && typeof bridge.request === "function") {
    return createTrackedChatTransport(createHostBridgeTransport({ bridge }), "desktop-host-bridge");
  }

  if (bridge && typeof bridge.call === "function") {
    return createDesktopBridgeStreamTransport({
      call: bridge.call.bind(bridge),
      onEvent: bridge.onEvent?.bind(bridge),
      offEvent: bridge.offEvent?.bind(bridge),
      maxQueueBytes,
    });
  }

  throw new ContractError(ERROR_CODES.INVALID_TRANSPORT, "Host bridge request is required");
}

/**
 * Web stream transport over Magpie's tokenized page-service proxy.
 */
export function createWebChatStreamTransport({ origin, token, capability, fetchImpl = globalThis.fetch } = {}) {
  return createTrackedChatTransport(createWebTokenProxyTransport({ origin, token, capability, fetchImpl }), "web-token-proxy");
}

/**
 * Wraps a transport so every request keeps its abort listener alive until the
 * response body finishes. Removing it when headers arrive (as the SSE server
 * sends them after the first event) leaves the HTTP request running when the
 * caller aborts, so the server keeps generating and stores the reply.
 */
function createTrackedChatTransport(base, kind) {
  const active = new Set();

  async function request(path, init = {}) {
    assertSignal(init.signal);
    const controller = new AbortController();
    const onAbort = () => {
      if (!controller.signal.aborted) controller.abort(init.signal?.reason);
    };
    if (init.signal?.aborted) onAbort();
    else init.signal?.addEventListener("abort", onAbort, { once: true });
    active.add(controller);
    const cleanup = () => {
      init.signal?.removeEventListener("abort", onAbort);
      active.delete(controller);
    };

    let response;
    try {
      response = await base.request(path, { ...init, signal: controller.signal });
    } catch (error) {
      cleanup();
      throw error;
    }
    if (!response?.body) {
      cleanup();
      return response;
    }
    const reader = response.body.getReader();
    const body = new ReadableStream({
      async pull(stream) {
        try {
          const chunk = await reader.read();
          if (chunk.done) { cleanup(); stream.close(); return; }
          stream.enqueue(chunk.value);
        } catch (error) { cleanup(); stream.error(error); }
      },
      cancel(reason) { cleanup(); return reader.cancel(reason); },
    });
    return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
  }

  function close(reason = new Error("chat transport closed")) {
    for (const controller of [...active]) {
      if (!controller.signal.aborted) controller.abort(reason);
      active.delete(controller);
    }
  }

  return Object.freeze({
    kind,
    request,
    close,
    get activeCount() { return active.size; },
  });
}

export function createChatStreamTransport(runtime = {}) {
  if (runtime?.bridge && typeof runtime.bridge.request === "function") {
    return createDesktopChatStreamTransport({ bridge: runtime.bridge });
  }
  if (runtime?.bridge && typeof runtime.bridge.call === "function") {
    return createDesktopChatStreamTransport({ bridge: runtime.bridge, maxQueueBytes: runtime.maxQueueBytes });
  }
  if (typeof runtime?.service === "string" && runtime.service && typeof runtime?.token === "string" && runtime.token && typeof runtime?.capability === "string" && runtime.capability) {
    return createWebChatStreamTransport({
      origin: runtime.origin ?? (typeof location !== "undefined" ? location.origin : undefined),
      token: runtime.token,
      capability: runtime.capability,
      fetchImpl: runtime.fetchImpl,
    });
  }
  throw new ContractError(ERROR_CODES.INVALID_TRANSPORT, "no authenticated chat transport is available");
}
