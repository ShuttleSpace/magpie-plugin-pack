import { ContractError, ERROR_CODES } from "./runtime-errors.js";
import { ENGINE_IDS, isPlainObject } from "./engine-artifact.js";
import { normalizeCapabilityProfile } from "./browser-capabilities.js";

export const PROVIDER_HEALTH = Object.freeze([
  "installed",
  "missing",
  "installing",
  "update-available",
  "failed",
]);

export const PROVIDER_METHODS = Object.freeze([
  "diagnose",
  "install",
  "launch",
  "acquireContext",
  "dispose",
]);

/**
 * Required BrowserProvider shape. Capability descriptions are evidence-backed
 * data; statuses remain unknown unless a probe recorded support or refusal.
 */
export function normalizeProviderStatus(input) {
  if (!isPlainObject(input)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "provider status must be an object");
  if (!ENGINE_IDS.includes(input.engineId)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "unknown engineId");
  if (!PROVIDER_HEALTH.includes(input.health)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "invalid provider health");
  if (typeof input.version !== "string" && input.version !== null) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "provider version must be a string or null");
  }
  const capabilities = normalizeCapabilityProfile(input.capabilities);
  return Object.freeze({
    engineId: input.engineId,
    health: input.health,
    version: input.version ?? null,
    capabilities,
    lastProbeAt: typeof input.lastProbeAt === "string" ? input.lastProbeAt : null,
    lastError: typeof input.lastError === "string" ? input.lastError.slice(0, 500) : null,
  });
}

/**
 * Structural validation of a provider implementation without executing it.
 * @param {unknown} provider
 */
export function assertBrowserProvider(provider) {
  if (!provider || typeof provider !== "object" || typeof provider.engineId !== "string") {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "provider must expose engineId");
  }
  if (!ENGINE_IDS.includes(provider.engineId)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "provider engineId is not registered");
  }
  for (const method of PROVIDER_METHODS) {
    if (typeof provider[method] !== "function") {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `provider is missing ${method}()`);
    }
  }
  return provider;
}
