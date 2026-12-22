import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { isRecord } from "../magpie/parse-utils.js";
import { createWebAiBrowserEngine } from "./web-ai-browser-engine.js";

/**
 * Stage 6.3 — Nest universal web AI fallback adapter.
 *
 * Same browser engine contract, for a caller-supplied web AI site profile
 * (the universal page interaction capability). Requires an explicit `site`
 * profile so a generic page is never guessed.
 */
export function createWebAiUniversalAdapter(options = {}) {
  const { capabilities = {}, site, ...engineOptions } = options ?? {};
  if (!isRecord(site)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web-ai-universal adapter requires a site profile");
  }
  return createWebAiBrowserEngine({
    ...engineOptions,
    engineId: "web-ai-universal",
    site,
    capabilities,
  });
}
