import { ContractError, ERROR_CODES } from "./contracts/runtime-errors.js";
import { ENGINE_IDS } from "./contracts/engine-artifact.js";
import { DEFAULT_CONFIG } from "../config/defaults.js";
import { validateConfig } from "../config/schema.js";

/**
 * Static engine descriptors. No artifact URLs or checksums are bundled here:
 * a downloaded artifact is only accepted when the caller supplies a validated
 * artifact descriptor (URL + SHA-256 + license), and a bundled artifact comes
 * from an operator-supplied local directory.
 */
export const ENGINE_CATALOG = Object.freeze({
  "playwright-chromium": Object.freeze({
    engineId: "playwright-chromium",
    displayName: "Playwright Chromium",
    family: "chromium",
    management: "managed",
    acquisition: Object.freeze(["bundle", "download"]),
    downloadArchive: "zip",
    detectOnly: false,
    notes: "Chromium build managed by the Nest runtime store; artifact URL and checksum must be supplied by the operator.",
  }),
  "chrome-for-testing": Object.freeze({
    engineId: "chrome-for-testing",
    displayName: "Chrome for Testing",
    family: "chrome",
    management: "managed",
    acquisition: Object.freeze(["bundle", "download"]),
    downloadArchive: "zip",
    detectOnly: false,
    notes: "Chrome for Testing build managed by the Nest runtime store; artifact URL and checksum must be supplied by the operator.",
  }),
  "system-chrome": Object.freeze({
    engineId: "system-chrome",
    displayName: "Chrome / Chromium (system)",
    family: "chrome",
    management: "system",
    acquisition: Object.freeze([]),
    downloadArchive: null,
    detectOnly: true,
    notes: "Detected read-only from the operating system; never installed, updated or removed by the runtime store.",
  }),
  lightpanda: Object.freeze({
    engineId: "lightpanda",
    displayName: "Lightpanda",
    family: "lightpanda",
    management: "managed",
    acquisition: Object.freeze(["bundle", "download"]),
    downloadArchive: "none",
    detectOnly: false,
    notes: "Single-file download artifact; vendor telemetry stays disabled by configuration policy.",
  }),
  obscura: Object.freeze({
    engineId: "obscura",
    displayName: "Obscura",
    family: "obscura",
    management: "managed",
    acquisition: Object.freeze(["bundle", "download"]),
    downloadArchive: "none",
    detectOnly: false,
    notes: "Downloaded artifact requires an explicit license declaration; no license metadata is bundled in this build.",
  }),
});

export function getEngineDefinition(engineId) {
  const definition = ENGINE_CATALOG[engineId];
  if (!definition || !ENGINE_IDS.includes(engineId)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "unknown engineId");
  }
  return definition;
}

/** Derive store policy from a validated runtime configuration. */
export function createEnginePolicy(config = DEFAULT_CONFIG) {
  validateConfig(config);
  const runtime = config.browserRuntime;
  const engines = {};
  for (const engineId of ENGINE_IDS) {
    const entry = runtime.engines[engineId];
    engines[engineId] = Object.freeze({
      enabled: entry.enabled === true,
      pinnedVersion: typeof entry.version === "string" && entry.version ? entry.version : null,
      detectOnly: entry.detectOnly === true,
    });
  }
  return Object.freeze({
    acquisitionMode: runtime.acquisition.mode,
    allowPrerelease: runtime.acquisition.allowPrerelease === true,
    keepPreviousVersions: runtime.acquisition.keepPreviousVersions,
    engines: Object.freeze(engines),
  });
}
