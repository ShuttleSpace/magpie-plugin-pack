function timestampValid(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function validateSnapshot(body) {
  if (!body || typeof body !== "object" || !timestampValid(body.generatedAt) || !body.sources || typeof body.sources !== "object") {
    return false;
  }
  for (const key of ["hello", "models", "accounts", "quotas"]) {
    const result = body.sources[key];
    if (!result || typeof result !== "object" || typeof result.status !== "string") return false;
  }
  return true;
}

function safeControllerError(error, aborted) {
  if (aborted) return "Request timed out";
  if (error && typeof error.safeMessage === "string" && error.safeMessage) return error.safeMessage.slice(0, 160);
  return "Service unavailable";
}

/**
 * Refresh controller with sequence gating: a superseded request (including
 * one whose transport ignores AbortSignal) can never overwrite newer state.
 * On a failed refresh the previous snapshot stays visible and is marked stale.
 */
export function createSnapshotController({ transport, timeoutMs = 15_000 } = {}) {
  if (!transport || typeof transport.request !== "function") throw new Error("transport.request is required");
  let sequence = 0;
  let active = null;
  let stopped = false;
  let state = Object.freeze({
    status: "idle", snapshot: null, error: null, sequence: 0,
    lastAttemptAt: null, lastSuccessAt: null,
  });
  const listeners = new Set();

  function emit(next) {
    state = Object.freeze(next);
    for (const listener of [...listeners]) {
      try { listener(state); } catch { /* UI listener failure must not break refresh */ }
    }
  }

  async function refresh() {
    if (stopped) return state;
    const mine = ++sequence;
    active?.abort();
    const controller = new AbortController();
    active = controller;
    const lastAttemptAt = new Date().toISOString();
    emit({
      ...state,
      status: state.snapshot ? "refreshing" : "loading",
      error: null,
      sequence: mine,
      lastAttemptAt,
    });
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response;
      try {
        response = await transport.request("/api/snapshot", {
          method: "GET", headers: { accept: "application/json" }, signal: controller.signal,
        });
      } catch (error) {
        if (mine !== sequence || stopped) return state;
        throw error;
      }
      if (mine !== sequence || stopped) return state;
      if (!response || !response.ok) {
        const error = new Error("snapshot request failed");
        error.safeMessage = `Service returned HTTP ${response?.status ?? "error"}`;
        throw error;
      }
      let body;
      try { body = await response.json(); } catch {
        if (mine !== sequence || stopped) return state;
        const error = new Error("invalid json");
        error.safeMessage = "Service returned an invalid snapshot";
        throw error;
      }
      if (mine !== sequence || stopped) return state;
      if (!validateSnapshot(body)) {
        const error = new Error("invalid snapshot");
        error.safeMessage = "Service returned an invalid snapshot";
        throw error;
      }
      emit({
        status: "ready",
        snapshot: body,
        error: null,
        sequence: mine,
        lastAttemptAt,
        lastSuccessAt: new Date().toISOString(),
      });
    } catch (error) {
      if (mine !== sequence || stopped) return state;
      emit({
        ...state,
        status: state.snapshot ? "stale" : "unavailable",
        error: safeControllerError(error, controller.signal.aborted),
        sequence: mine,
      });
    } finally {
      clearTimeout(timer);
      if (active === controller) active = null;
    }
    return state;
  }

  return {
    get state() { return state; },
    refresh,
    subscribe(listener) {
      if (typeof listener !== "function") return () => {};
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    shutdown() {
      if (stopped) return;
      stopped = true;
      sequence += 1;
      active?.abort();
      active = null;
      emit({ ...state, status: state.snapshot ? "stale" : "unavailable", error: "Service client shut down" });
      listeners.clear();
    },
  };
}
