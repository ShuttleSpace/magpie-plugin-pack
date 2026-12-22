import { ContractError, ERROR_CODES } from "./runtime-errors.js";

export const ENGINE_IDS = Object.freeze([
  "playwright-chromium",
  "chrome-for-testing",
  "system-chrome",
  "lightpanda",
  "obscura",
]);

export const PLATFORMS = Object.freeze(["darwin", "linux", "win32"]);
export const ARCHITECTURES = Object.freeze(["arm64", "x64"]);
export const CHECKSUM_SOURCES = Object.freeze(["publisher", "local-hash-only"]);

export function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function assertEnum(value, allowed, label) {
  if (!allowed.includes(value)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} must be one of: ${allowed.join(", ")}`);
  }
  return value;
}

export function assertNonEmptyString(value, label, max = 2048) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} must be a non-empty string`);
  }
  return value;
}

/** Only official HTTPS artifact URLs are accepted by the contract. */
export function assertHttpsUrl(value, label = "url") {
  assertNonEmptyString(value, label);
  let url;
  try { url = new URL(value); } catch {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} must be a valid URL`);
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} must be an https URL without credentials`);
  }
  return url;
}

export function assertSafeRelativePath(value, label = "path") {
  assertNonEmptyString(value, label, 500);
  if (value.startsWith("/") || value.startsWith("\\") || /^[A-Za-z]:/.test(value)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} must be relative`);
  }
  const parts = value.split(/[\\/]+/);
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} contains an unsafe path segment`);
  }
  return value.replaceAll("\\", "/");
}

export function assertSha256Hex(value, label = "checksum") {
  if (typeof value !== "string" || !/^[a-f0-9]{64}$/i.test(value)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `${label} must be a 64-character SHA-256 hex digest`);
  }
  return value.toLowerCase();
}

/** @typedef {ReturnType<typeof normalizeEngineArtifact>} EngineArtifact */

/**
 * Normalize an installable artifact description. A local hash is never
 * presented as publisher authentication.
 * @param {Record<string, unknown>} input
 */
export function normalizeEngineArtifact(input) {
  if (!isPlainObject(input)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "artifact must be an object");
  const engineId = assertEnum(input.engineId, ENGINE_IDS, "engineId");
  const version = assertNonEmptyString(input.version, "version", 128);
  const platform = assertEnum(input.platform, PLATFORMS, "platform");
  const arch = assertEnum(input.arch, ARCHITECTURES, "arch");
  const url = assertHttpsUrl(input.url, "artifact.url").toString();
  const checksumSource = assertEnum(input.checksumSource, CHECKSUM_SOURCES, "checksumSource");
  const checksum = assertSha256Hex(input.checksum, "checksum");
  const sizeBytes = input.sizeBytes === null || input.sizeBytes === undefined ? null : input.sizeBytes;
  if (sizeBytes !== null && (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "sizeBytes must be a positive integer or null");
  }
  const license = isPlainObject(input.license)
    ? { id: assertNonEmptyString(input.license.id, "license.id", 128), url: input.license.url ? assertHttpsUrl(input.license.url, "license.url").toString() : null }
    : { id: "unknown", url: null };
  return Object.freeze({
    engineId, version, platform, arch, url,
    checksum: Object.freeze({ algorithm: "sha256", value: checksum, source: checksumSource }),
    sizeBytes,
    license: Object.freeze(license),
  });
}
