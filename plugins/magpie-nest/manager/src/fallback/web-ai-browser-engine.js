import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { isRecord } from "../magpie/parse-utils.js";
import {
  assertFallbackAdapter,
  normalizeFallbackCapabilities,
  normalizeFallbackRequest,
  normalizeFallbackStreamEvent,
} from "./contracts.js";
import { resolveWebAiSite, WEB_AI_SITE_PROFILES } from "./web-ai-site-profiles.js";

/**
 * Stage 6.2/6.3 — Nest web AI browser engine.
 *
 * Drives a web AI chat site through the Stage 5 browser session (CDP
 * navigate/evaluate) — the browser runs in its own managed process. Prompt
 * injection, response polling and stop control are page scripts owned by Nest;
 * no OmniChat/Playwright project is embedded or launched as an external engine.
 */
const DEFAULT_POLL_INTERVAL_MS = 500;
const DEFAULT_RESPONSE_TIMEOUT_MS = 180_000;
const MAX_MODELS = 100;

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cancelError() {
  return new ContractError(ERROR_CODES.REQUEST_CANCELLED, "web AI browser request was cancelled");
}

function raceAbort(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(cancelError());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(cancelError());
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

function assertSession(browserSession) {
  if (!isRecord(browserSession) || typeof browserSession.navigate !== "function" || typeof browserSession.evaluate !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI browser engine requires a browser session with navigate() and evaluate()");
  }
  return browserSession;
}

function protocolError(message) {
  return new ContractError(ERROR_CODES.FALLBACK_ADAPTER_PROTOCOL_ERROR, message);
}

async function evaluate(session, expression, signal) {
  const result = await raceAbort(session.evaluate({ expression }), signal);
  if (!isRecord(result) || !("value" in result)) {
    throw protocolError("web AI page script returned no value");
  }
  return result.value;
}

function delta(previous, next) {
  if (next === previous) return "";
  if (!previous) return next;
  if (next.startsWith(previous)) return next.slice(previous.length);
  let index = 0;
  const max = Math.min(previous.length, next.length);
  while (index < max && previous[index] === next[index]) index += 1;
  return next.slice(index);
}

function normalizeModelList(value) {
  if (!Array.isArray(value) || value.length > MAX_MODELS) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI models must be a bounded array");
  }
  const models = value.map((entry) => {
    if (typeof entry !== "string" || !entry.trim() || entry.length > 200) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI model entries must be bounded model ids");
    }
    return entry;
  });
  return Object.freeze(models);
}

export function createWebAiBrowserEngine({
  engineId,
  browserSession,
  site = "chatgpt",
  sites = WEB_AI_SITE_PROFILES,
  capabilities = {},
  models = null,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  responseTimeoutMs = DEFAULT_RESPONSE_TIMEOUT_MS,
  sleep = defaultSleep,
  now = () => Date.now(),
} = {}) {
  const session = assertSession(browserSession);
  const profile = resolveWebAiSite(site, sites);
  if (!Number.isFinite(pollIntervalMs) || pollIntervalMs < 0) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "pollIntervalMs must be a non-negative number");
  }
  if (!Number.isFinite(responseTimeoutMs) || responseTimeoutMs <= 0) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "responseTimeoutMs must be a positive number");
  }
  const capabilityProfile = normalizeFallbackCapabilities(capabilities);
  const listedModels = normalizeModelList(models ?? profile.models ?? []);

  async function bestEffortStop() {
    try {
      await session.evaluate({ expression: profile.scripts.stop() });
    } catch {
      // Stop control is best effort; cancellation must still report cleanly.
    }
  }

  const adapter = {
    engineId,
    isolation: "process",
    describeCapabilities: () => capabilityProfile,
    listModels: async () => listedModels,
    async *chat(rawRequest, { signal } = {}) {
      if (isRecord(rawRequest) && rawRequest.engineId !== undefined && rawRequest.engineId !== engineId) {
        throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `web AI request targets "${String(rawRequest.engineId)}", not "${engineId}"`);
      }
      const normalized = normalizeFallbackRequest({ ...(rawRequest ?? {}), engineId });
      const request = normalized.request;
      if (signal?.aborted) {
        yield normalizeFallbackStreamEvent({ type: "cancelled", reason: "cancelled by user" });
        return;
      }
      const prompt = request.messages.filter((message) => message.role === "user").map((message) => message.content).join("\n\n");
      if (!prompt.trim()) {
        throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI chat requires a user prompt");
      }
      try {
        try {
          await raceAbort(session.navigate({ url: profile.url }), signal);
        } catch (error) {
          if (error?.code === ERROR_CODES.REQUEST_CANCELLED || signal?.aborted) throw error;
          throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE, "web AI browser navigation failed", {
            retryable: true,
            indeterminate: false,
            cause: error,
          });
        }
        const loggedIn = await evaluate(session, profile.scripts.loginCheck(), signal);
        if (loggedIn !== true) {
          throw new ContractError(ERROR_CODES.FALLBACK_LOGIN_REQUIRED, "web AI site requires an authenticated browser profile");
        }
        let submitted;
        try {
          submitted = await evaluate(session, profile.scripts.submit(prompt), signal);
        } catch (error) {
          if (error?.code === ERROR_CODES.REQUEST_CANCELLED || signal?.aborted) throw error;
          throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE, "web AI prompt submission outcome is unknown", {
            retryable: false,
            indeterminate: true,
            cause: error,
          });
        }
        if (submitted !== true) {
          throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE, "web AI prompt could not be submitted", {
            retryable: true,
            indeterminate: false,
          });
        }
        const deadline = now() + responseTimeoutMs;
        let lastText = "";
        let lastReasoning = "";
        for (;;) {
          if (signal?.aborted) throw cancelError();
          let snapshot;
          try {
            snapshot = await evaluate(session, profile.scripts.read(), signal);
          } catch (error) {
            if (error?.code === ERROR_CODES.REQUEST_CANCELLED || signal?.aborted) throw error;
            if (error?.code === ERROR_CODES.FALLBACK_ADAPTER_PROTOCOL_ERROR) throw error;
            throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_UNAVAILABLE, "web AI response could not be read", {
              retryable: false,
              indeterminate: true,
              cause: error,
            });
          }
          if (!isRecord(snapshot)) throw protocolError("web AI response snapshot must be an object");
          if (snapshot.text !== undefined && typeof snapshot.text !== "string") throw protocolError("web AI response text must be a string");
          if (snapshot.reasoning !== undefined && snapshot.reasoning !== null && typeof snapshot.reasoning !== "string") {
            throw protocolError("web AI response reasoning must be a string");
          }
          const text = snapshot.text ?? "";
          const reasoning = snapshot.reasoning ?? "";
          const textDelta = delta(lastText, text);
          if (textDelta) {
            lastText = text;
            yield normalizeFallbackStreamEvent({ type: "text.delta", text: textDelta });
          }
          const reasoningDelta = delta(lastReasoning, reasoning);
          if (reasoningDelta) {
            lastReasoning = reasoning;
            yield normalizeFallbackStreamEvent({ type: "reasoning.delta", text: reasoningDelta });
          }
          if (snapshot.done === true) {
            yield normalizeFallbackStreamEvent({ type: "done", finishReason: "stop", usageUnavailable: true });
            return;
          }
          if (snapshot.done !== false) throw protocolError("web AI response snapshot requires a boolean done flag");
          if (now() >= deadline) {
            throw new ContractError(ERROR_CODES.FALLBACK_ADAPTER_TIMEOUT, "web AI response timed out", {
              retryable: false,
              indeterminate: true,
            });
          }
          await raceAbort(sleep(pollIntervalMs), signal);
        }
      } catch (error) {
        if (error?.code === ERROR_CODES.REQUEST_CANCELLED || signal?.aborted) {
          await bestEffortStop();
          yield normalizeFallbackStreamEvent({ type: "cancelled", reason: "cancelled by user" });
          return;
        }
        throw error;
      }
    },
  };
  return assertFallbackAdapter(Object.freeze(adapter));
}
