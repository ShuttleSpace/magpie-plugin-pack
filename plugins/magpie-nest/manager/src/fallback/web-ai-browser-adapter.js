import { createWebAiBrowserEngine } from "./web-ai-browser-engine.js";

/**
 * Stage 6.2 — Nest web AI browser fallback adapter.
 *
 * Migrates the browser/Playwright web-AI interaction capability into Nest:
 * the engine drives a web AI chat page through a Stage 5 browser session
 * (managed browser process). It does not launch or embed OmniChat/Hermes.
 */
export function createWebAiBrowserAdapter(options = {}) {
  const { capabilities = {}, ...engineOptions } = options ?? {};
  return createWebAiBrowserEngine({
    ...engineOptions,
    engineId: "web-ai-browser",
    capabilities,
  });
}
