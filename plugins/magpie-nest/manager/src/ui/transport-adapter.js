import { createHostBridgeTransport, createPageServiceTransport } from "../magpie-page/transports.js";

/**
 * Patched Magpie Hosts carry the page capability in a Host bridge; official
 * Magpie builds serve the page from the local service itself, so the same
 * bridge-less pages use a same-origin service transport.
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
  try {
    if (bridge && typeof bridge.request === "function") return createHostBridgeTransport({ bridge });
    return createPageServiceTransport({ locationLike, fetchImpl });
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
