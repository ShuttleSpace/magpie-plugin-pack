import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";

const CLOSED = Symbol("closed");

/**
 * Shared page-service client contract used by both desktop loopback and the
 * Web token proxy. A transport is `{ request(path, init): Promise<Response> }`.
 * The client owns shutdown and SSE framing/reconnect; transports only resolve
 * URLs and apply boundary policies.
 */
export class ServiceClient {
  #transport;
  #closed = false;
  #active = new Set();

  /** @param {{request: (path: string, init: RequestInit) => Promise<Response>}} transport */
  constructor(transport) {
    if (!transport || typeof transport.request !== "function") {
      throw new ContractError(ERROR_CODES.INVALID_TRANSPORT, "transport.request is required");
    }
    this.#transport = transport;
  }

  get closed() { return this.#closed; }

  #assertOpen() {
    if (this.#closed) throw new ContractError(ERROR_CODES.TRANSPORT_CLOSED, "service client is shut down");
  }

  async #trackedRequest(path, init = {}) {
    this.#assertOpen();
    const controller = new AbortController();
    const forward = () => controller.abort(init.signal?.reason);
    if (init.signal) {
      if (init.signal.aborted) controller.abort(init.signal.reason);
      else init.signal.addEventListener("abort", forward, { once: true });
    }
    this.#active.add(controller);
    try {
      return await this.#transport.request(path, { ...init, signal: controller.signal });
    } finally {
      this.#active.delete(controller);
      if (init.signal) init.signal.removeEventListener("abort", forward);
    }
  }

  /** @param {string} path @param {RequestInit} [init] */
  async request(path, init = {}) {
    return this.#trackedRequest(path, init);
  }

  /** SSE stream with framing, reconnect and shutdown. Yields `{event, data, id}`. */
  async *stream(path, {
    method = "GET",
    headers = {},
    body,
    signal,
    reconnect = true,
    maxReconnects = 3,
    retryDelayMs = 200,
    onReconnect = null,
  } = {}) {
    this.#assertOpen();
    let attempts = 0;
    let lastEventId = null;
    let serverRetryMs = null;
    const outboundHeaders = { ...(headers ?? {}), Accept: "text/event-stream" };
    while (true) {
      if (this.#closed || signal?.aborted) return;
      if (lastEventId) outboundHeaders["Last-Event-ID"] = lastEventId;
      const controller = new AbortController();
      const forward = () => controller.abort(signal?.reason);
      if (signal) {
        if (signal.aborted) controller.abort(signal.reason);
        else signal.addEventListener("abort", forward, { once: true });
      }
      this.#active.add(controller);
      let retry = false;
      try {
        const response = await this.#transport.request(path, {
          method, headers: outboundHeaders, body, signal: controller.signal,
        });
        if (!response.ok) {
          if (reconnect && response.status >= 500 && attempts < maxReconnects) {
            retry = true;
          } else {
            throw new ContractError(ERROR_CODES.TRANSPORT_HTTP_ERROR, `stream request failed with status ${response.status}`, { status: response.status });
          }
        } else {
          for await (const event of parseSseStream(response.body)) {
            if (event.id !== undefined) lastEventId = event.id;
            if (event.retry !== undefined) serverRetryMs = event.retry;
            if (event.data !== undefined) yield { event: event.event ?? "message", data: event.data, id: lastEventId };
          }
          // Stream ended normally: reconnect only if reconnect is enabled and not closed.
          if (!reconnect || this.#closed || signal?.aborted) return;
          retry = true;
        }
      } catch (error) {
        if (this.#closed || signal?.aborted) return;
        if (error instanceof ContractError) throw error;
        if (!reconnect || attempts >= maxReconnects) {
          throw new ContractError(ERROR_CODES.TRANSPORT_HTTP_ERROR, "SSE connection failed", { cause: error });
        }
        retry = true;
      } finally {
        this.#active.delete(controller);
        if (signal) signal.removeEventListener("abort", forward);
        controller.abort();
      }
      if (!retry) return;
      if (attempts >= maxReconnects) return;
      attempts += 1;
      onReconnect?.({ attempt: attempts });
      const delay = serverRetryMs ?? Math.min(retryDelayMs * 2 ** (attempts - 1), 30_000);
      await this.#sleep(delay, signal);
    }
  }

  #sleep(ms, signal) {
    return new Promise((resolve) => {
      if (this.#closed || signal?.aborted) { resolve(); return; }
      const timer = setTimeout(done, ms);
      function done() { cleanup(); resolve(); }
      const abort = () => { clearTimeout(timer); cleanup(); resolve(); };
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
      };
      signal?.addEventListener("abort", abort, { once: true });
    });
  }

  /** Abort all in-flight requests and reject future calls. */
  shutdown() {
    if (this.#closed) return;
    this.#closed = true;
    for (const controller of this.#active) controller.abort(new Error("service client shut down"));
    this.#active.clear();
    if (typeof this.#transport.close === "function") this.#transport.close();
  }
}

async function* bodyChunks(body) {
  if (typeof body.getReader === "function") {
    const reader = body.getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        if (value !== undefined) yield value;
      }
    } finally {
      try { reader.releaseLock(); } catch { /* stream already closed */ }
    }
    return;
  }
  for await (const chunk of body) yield chunk;
}

/**
 * Incremental SSE parser over a Response body or async iterable of Uint8Array/
 * strings. Handles CRLF, split chunks, multiline data and comment lines.
 */
export async function* parseSseStream(body) {
  if (!body) return;
  const decoder = new TextDecoder();
  let buffer = "";
  let idle = { event: "message", data: [], id: undefined, retry: undefined };
  let sawData = false;

  function* processLine(line) {
    if (line === "") {
      if (sawData) {
        yield { event: idle.event, data: idle.data.join("\n"), id: idle.id, retry: idle.retry };
      }
      idle = { event: "message", data: [], id: undefined, retry: undefined };
      sawData = false;
      return;
    }
    if (line.startsWith(":")) return;
    const idx = line.indexOf(":");
    const field = idx === -1 ? line : line.slice(0, idx);
    let value = idx === -1 ? "" : line.slice(idx + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "data") { idle.data.push(value); sawData = true; }
    else if (field === "event") idle.event = value || "message";
    else if (field === "id") idle.id = value;
    else if (field === "retry" && /^\d+$/.test(value)) idle.retry = Number(value);
  }

  function* consumeLines(final = false) {
    let start = 0;
    while (start < buffer.length) {
      let idx = start;
      while (idx < buffer.length && buffer[idx] !== "\r" && buffer[idx] !== "\n") idx += 1;
      if (idx >= buffer.length) break;
      if (buffer[idx] === "\r" && idx + 1 >= buffer.length && !final) break; // hold a trailing CR until the next chunk decides CRLF
      const line = buffer.slice(start, idx);
      start = idx + 1;
      if (buffer[idx] === "\r" && buffer[start] === "\n") start += 1;
      yield* processLine(line);
    }
    buffer = buffer.slice(start);
  }

  for await (const chunk of bodyChunks(body)) {
    buffer += typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
    yield* consumeLines(false);
  }
  buffer += decoder.decode();
  yield* consumeLines(true);
  if (buffer.length > 0) {
    yield* processLine(buffer);
    buffer = "";
  }
  yield* processLine("");
}
