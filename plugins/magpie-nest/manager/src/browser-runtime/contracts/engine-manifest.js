import { ContractError, ERROR_CODES } from "./runtime-errors.js";
import {
  ARCHITECTURES, ENGINE_IDS, PLATFORMS, assertEnum, assertHttpsUrl,
  assertNonEmptyString, assertSafeRelativePath, assertSha256Hex, isPlainObject,
} from "./engine-artifact.js";

export const ENGINE_MANIFEST_SCHEMA_VERSION = 1;
export const ARTIFACT_OWNERSHIP = Object.freeze({
  MANAGED: "managed-runtime-store",
  SYSTEM_DETECTED: "system-detected-read-only",
});

/**
 * A versioned, installed engine manifest. System Chrome manifests are
 * detect-only and must never carry an installation path that the runtime owns.
 * @param {Record<string, unknown>} input
 */
export function normalizeEngineManifest(input) {
  if (!isPlainObject(input)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "manifest must be an object");
  if (input.schemaVersion !== ENGINE_MANIFEST_SCHEMA_VERSION) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "unsupported engine manifest schemaVersion");
  }
  const engineId = assertEnum(input.engineId, ENGINE_IDS, "engineId");
  const ownership = assertEnum(input.ownership, Object.values(ARTIFACT_OWNERSHIP), "ownership");
  const version = assertNonEmptyString(input.version, "version", 128);
  const platform = assertEnum(input.platform, PLATFORMS, "platform");
  const arch = assertEnum(input.arch, ARCHITECTURES, "arch");
  const checksum = assertSha256Hex(input.checksum, "checksum");
  const checksumSource = assertEnum(input.checksumSource, ["publisher", "local-hash-only"], "checksumSource");
  let sourceUrl = null;
  if (input.sourceUrl !== null && input.sourceUrl !== undefined) {
    sourceUrl = assertHttpsUrl(input.sourceUrl, "sourceUrl").toString();
  }
  if (checksumSource === "publisher" && sourceUrl === null) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "publisher checksums require a sourceUrl");
  }
  const installedAt = assertNonEmptyString(input.installedAt, "installedAt", 64);
  if (!Number.isFinite(Date.parse(installedAt))) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "installedAt must be an ISO timestamp");
  }
  const executablePath = assertSafeRelativePath(input.executablePath, "executablePath");
  const active = input.active !== false;
  if (ownership === ARTIFACT_OWNERSHIP.SYSTEM_DETECTED && active !== true) {
    // Detection-only entries still describe an external installation; the field is informational.
  }
  const license = isPlainObject(input.license)
    ? { id: assertNonEmptyString(input.license.id, "license.id", 128), url: input.license.url ? assertHttpsUrl(input.license.url, "license.url").toString() : null }
    : { id: "unknown", url: null };
  const files = Array.isArray(input.files)
    ? input.files.map((file, index) => ({
        path: assertSafeRelativePath(file?.path, `files[${index}].path`),
        sha256: assertSha256Hex(file?.sha256, `files[${index}].sha256`),
        sizeBytes: Number.isSafeInteger(file?.sizeBytes) && file.sizeBytes >= 0 ? file.sizeBytes : 0,
      }))
    : [];
  return Object.freeze({
    schemaVersion: ENGINE_MANIFEST_SCHEMA_VERSION,
    engineId,
    ownership,
    version,
    platform,
    arch,
    sourceUrl,
    checksum,
    checksumSource,
    installedAt: new Date(Date.parse(installedAt)).toISOString(),
    executablePath,
    active,
    license: Object.freeze(license),
    files: Object.freeze(files.map((file) => Object.freeze(file))),
  });
}
