import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { ENGINE_IDS } from "../browser-runtime/contracts/engine-artifact.js";
import { DEFAULT_CONFIG } from "./defaults.js";

export const CURRENT_CONFIG_VERSION = 1;
const PERCENT_MODES = new Set(["auto", "account-pin", "manual", "disabled"]);

function fail(path, message) {
  throw new ContractError(ERROR_CODES.CONFIG_INVALID, `${path}: ${message}`);
}

function object(value, path) {
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(path, "must be an object");
  return value;
}

function integer(value, path, min, max) {
  if (!Number.isSafeInteger(value) || value < min || value > max) fail(path, `${`must be an integer between ${min} and ${max}`}`);
  return value;
}

function boolean(value, path) {
  if (typeof value !== "boolean") fail(path, "must be a boolean");
  return value;
}

function enumValue(value, path, allowed) {
  if (!allowed.includes(value)) fail(path, `must be one of ${allowed.join(", ")}`);
  return value;
}

function onlyKeys(value, path, allowed) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) fail(`${path}.${key}`, "is not a supported setting");
  }
}

/** @param {Record<string, unknown>} raw */
function validateEngine(raw, engineId) {
  const path = `browserRuntime.engines.${engineId}`;
  object(raw, path);
  if (engineId === "system-chrome") {
    onlyKeys(raw, path, ["enabled", "versionPolicy", "detectOnly"]);
    enumValue(raw.versionPolicy, `${path}.versionPolicy`, ["external"]);
    boolean(raw.enabled, `${path}.enabled`);
    boolean(raw.detectOnly, `${path}.detectOnly`);
    return;
  }
  if (engineId === "playwright-chromium") {
    onlyKeys(raw, path, ["enabled", "versionPolicy"]);
    enumValue(raw.versionPolicy, `${path}.versionPolicy`, ["playwright-pinned"]);
    boolean(raw.enabled, `${path}.enabled`);
    return;
  }
  const allowTelemetry = engineId === "lightpanda";
  onlyKeys(raw, path, allowTelemetry ? ["enabled", "versionPolicy", "version", "telemetry"] : ["enabled", "versionPolicy", "version"]);
  enumValue(raw.versionPolicy, `${path}.versionPolicy`, ["pinned"]);
  boolean(raw.enabled, `${path}.enabled`);
  if (raw.version !== null && (typeof raw.version !== "string" || !raw.version.trim() || raw.version.length > 128)) {
    fail(`${path}.version`, "must be null or a non-empty version string when pinned");
  }
  if (raw.enabled && !raw.version) fail(`${path}.version`, "must be pinned before this engine can be enabled");
  if (allowTelemetry) {
    boolean(raw.telemetry, `${path}.telemetry`);
    if (raw.enabled && raw.telemetry) fail(`${path}.telemetry`, "vendor telemetry must stay disabled by default policy");
  }
}

/** @param {unknown} input */
export function validateConfig(input) {
  const root = object(input, "config");
  onlyKeys(root, "config", ["configVersion", "magpieControlCenter", "browserRuntime"]);
  if (root.configVersion !== CURRENT_CONFIG_VERSION) fail("configVersion", `must be ${CURRENT_CONFIG_VERSION}`);

  const mcc = object(root.magpieControlCenter, "magpieControlCenter");
  onlyKeys(mcc, "magpieControlCenter", ["enabled", "providerRefreshMs", "quotaReadMode", "showMaskedAccountLabels", "chat"]);
  boolean(mcc.enabled, "magpieControlCenter.enabled");
  integer(mcc.providerRefreshMs, "magpieControlCenter.providerRefreshMs", 5_000, 3_600_000);
  enumValue(mcc.quotaReadMode, "magpieControlCenter.quotaReadMode", ["cached", "live-offline-only"]);
  boolean(mcc.showMaskedAccountLabels, "magpieControlCenter.showMaskedAccountLabels");

  const chat = object(mcc.chat, "magpieControlCenter.chat");
  onlyKeys(chat, "magpieControlCenter.chat", ["enabled", "defaultAccountMode", "history", "allowImages", "allowToolExecution"]);
  boolean(chat.enabled, "magpieControlCenter.chat.enabled");
  enumValue(chat.defaultAccountMode, "magpieControlCenter.chat.defaultAccountMode", [...PERCENT_MODES]);
  boolean(chat.allowImages, "magpieControlCenter.chat.allowImages");
  boolean(chat.allowToolExecution, "magpieControlCenter.chat.allowToolExecution");
  if (chat.allowToolExecution) fail("magpieControlCenter.chat.allowToolExecution", "tool execution is disabled by security policy in Stage 1");
  const history = object(chat.history, "magpieControlCenter.chat.history");
  onlyKeys(history, "magpieControlCenter.chat.history", ["enabled", "retentionDays", "maxConversations"]);
  boolean(history.enabled, "magpieControlCenter.chat.history.enabled");
  integer(history.retentionDays, "magpieControlCenter.chat.history.retentionDays", 1, 3650);
  integer(history.maxConversations, "magpieControlCenter.chat.history.maxConversations", 1, 10_000);

  const rt = object(root.browserRuntime, "browserRuntime");
  onlyKeys(rt, "browserRuntime", [
    "enabled", "defaultEngine", "selectionStrategy", "acquisition", "healthCheckIntervalMs",
    "staleInstallAfterMs", "limits", "privacy", "engines",
  ]);
  boolean(rt.enabled, "browserRuntime.enabled");
  enumValue(rt.defaultEngine, "browserRuntime.defaultEngine", ENGINE_IDS);
  enumValue(rt.selectionStrategy, "browserRuntime.selectionStrategy", ["capability-first", "explicit-only"]);
  const acquisition = object(rt.acquisition, "browserRuntime.acquisition");
  onlyKeys(acquisition, "browserRuntime.acquisition", [
    "mode", "promptBeforeFirstDownload", "autoDownloadWhenSelected", "allowPrerelease", "keepPreviousVersions",
  ]);
  enumValue(acquisition.mode, "browserRuntime.acquisition.mode", ["download-on-demand", "disabled"]);
  boolean(acquisition.promptBeforeFirstDownload, "browserRuntime.acquisition.promptBeforeFirstDownload");
  boolean(acquisition.autoDownloadWhenSelected, "browserRuntime.acquisition.autoDownloadWhenSelected");
  boolean(acquisition.allowPrerelease, "browserRuntime.acquisition.allowPrerelease");
  integer(acquisition.keepPreviousVersions, "browserRuntime.acquisition.keepPreviousVersions", 0, 5);
  integer(rt.healthCheckIntervalMs, "browserRuntime.healthCheckIntervalMs", 5_000, 3_600_000);
  integer(rt.staleInstallAfterMs, "browserRuntime.staleInstallAfterMs", 60_000, 31_536_000_000);
  const limits = object(rt.limits, "browserRuntime.limits");
  onlyKeys(limits, "browserRuntime.limits", ["maxBrowsers", "maxSessionsPerEngine", "startupTimeoutMs"]);
  integer(limits.maxBrowsers, "browserRuntime.limits.maxBrowsers", 1, 32);
  integer(limits.maxSessionsPerEngine, "browserRuntime.limits.maxSessionsPerEngine", 1, 64);
  integer(limits.startupTimeoutMs, "browserRuntime.limits.startupTimeoutMs", 1_000, 300_000);
  const privacy = object(rt.privacy, "browserRuntime.privacy");
  onlyKeys(privacy, "browserRuntime.privacy", ["lightpandaTelemetry", "showSessionDomains"]);
  boolean(privacy.lightpandaTelemetry, "browserRuntime.privacy.lightpandaTelemetry");
  if (privacy.lightpandaTelemetry) fail("browserRuntime.privacy.lightpandaTelemetry", "vendor telemetry must stay disabled");
  boolean(privacy.showSessionDomains, "browserRuntime.privacy.showSessionDomains");

  const engines = object(rt.engines, "browserRuntime.engines");
  onlyKeys(engines, "browserRuntime.engines", ENGINE_IDS);
  for (const engineId of ENGINE_IDS) {
    if (!(engineId in engines)) fail(`browserRuntime.engines.${engineId}`, "must be declared explicitly");
    validateEngine(engines[engineId], engineId);
  }
  if (!engines[rt.defaultEngine].enabled) fail("browserRuntime.defaultEngine", "must name an enabled engine");
  return true;
}

export function cloneDefaults() {
  return structuredClone(DEFAULT_CONFIG);
}
