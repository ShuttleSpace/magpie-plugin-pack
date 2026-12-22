import { assertFallbackAdapter } from "./contracts.js";
import { createProcessAdapter } from "./process-client.js";

/**
 * Stage 6.2 — OmniChat fallback adapter.
 *
 * OmniChat runs in its own process; the adapter is the JSON-line client
 * contract from Stage 6.1. No OmniChat/Bun/Python/Playwright code is imported
 * into the Nest core runtime.
 */
export function createOmniChatAdapter(options = {}) {
  const { capabilities = {}, ...clientOptions } = options ?? {};
  const adapter = createProcessAdapter({ ...clientOptions, engineId: "omnichat", capabilities });
  return assertFallbackAdapter(adapter);
}
