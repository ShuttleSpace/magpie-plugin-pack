import { assertFallbackAdapter } from "./contracts.js";
import { createProcessAdapter } from "./process-client.js";

/**
 * Stage 6.3 — Universal Web API fallback adapter.
 *
 * A separate process implementing the Stage 6.2 JSON-line protocol. No
 * DrissionPage/Playwright/Python/Bun code is imported into the Nest core.
 */
export function createUniversalWebApiAdapter(options = {}) {
  const { capabilities = {}, ...clientOptions } = options ?? {};
  const adapter = createProcessAdapter({ ...clientOptions, engineId: "universal-web-api", capabilities });
  return assertFallbackAdapter(adapter);
}
