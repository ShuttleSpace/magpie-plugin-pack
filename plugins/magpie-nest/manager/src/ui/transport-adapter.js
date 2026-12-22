import { createHostBridgeTransport } from "../magpie-page/transports.js";

/**
 * Every plugin page reaches its service through the Magpie Host bridge: the
 * Host holds the page capability and performs the authenticated service
 * request. There is no direct loopback or URL-only fallback.
 */
export function createPageTransport({
  locationLike = globalThis.location,
  fetchImpl = globalThis.fetch,
  bridge = globalThis.magpie?.bridge,
} = {}) {
  if (!locationLike || typeof locationLike.pathname !== "string" || typeof locationLike.origin !== "string") {
    const error = new Error("Page location is unavailable");
    error.safeMessage = "Page location is unavailable";
    throw error;
  }
  void fetchImpl;
  if (!bridge || typeof bridge.request !== "function") {
    const error = new Error("Host bridge is required for this page");
    error.safeMessage = "Host bridge is required for this page";
    throw error;
  }
  try {
    return createHostBridgeTransport({ bridge });
  } catch (error) {
    if (error?.name === "ContractError") {
      const safe = new Error(error.message);
      safe.code = error.code;
      safe.safeMessage = error.message;
      throw safe;
    }
    const safe = new Error("Page transport is unavailable for this origin");
    safe.safeMessage = "Page transport is unavailable for this origin";
    throw safe;
  }
}
