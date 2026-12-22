import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { DEFAULT_CONFIG } from "./defaults.js";
import { CURRENT_CONFIG_VERSION, cloneDefaults, validateConfig } from "./schema.js";

/**
 * Merge user settings over defaults without mutating either side. Arrays are
 * replaced wholesale; unknown keys survive to validation and are rejected there.
 */
function merge(base, override) {
  if (Array.isArray(override) || override === null || typeof override !== "object") return structuredClone(override);
  if (!base || typeof base !== "object" || Array.isArray(base)) return structuredClone(override);
  const out = structuredClone(base);
  for (const [key, value] of Object.entries(override)) {
    out[key] = key in out ? merge(out[key], value) : structuredClone(value);
  }
  return out;
}

/**
 * Migrations are explicit and ordered. Stage 1 only knows unversioned configs
 * (treated as version 0) and version 1; future versions are never downgraded.
 */
export const CONFIG_MIGRATIONS = Object.freeze([
  { from: 0, to: 1, migrate: (input) => ({ ...input, configVersion: 1 }) },
]);

/**
 * @param {unknown} input raw parsed JSON config, or undefined
 * @returns {{config: import("./defaults.js").DEFAULT_CONFIG, appliedMigrations: Array<{from:number,to:number}>, warnings: string[]}}
 */
export function migrateConfig(input) {
  if (input === undefined || input === null) {
    return { config: cloneDefaults(), appliedMigrations: [], warnings: [] };
  }
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new ContractError(ERROR_CODES.CONFIG_INVALID, "config must be a JSON object");
  }
  let current = structuredClone(input);
  const appliedMigrations = [];
  let version = current.configVersion;
  if (version === undefined) version = 0;
  if (!Number.isSafeInteger(version) || version < 0) {
    throw new ContractError(ERROR_CODES.CONFIG_INVALID, "configVersion must be a non-negative integer");
  }
  if (version > CURRENT_CONFIG_VERSION) {
    throw new ContractError(ERROR_CODES.CONFIG_INVALID, `configVersion ${version} is newer than supported version ${CURRENT_CONFIG_VERSION}`);
  }
  for (const migration of CONFIG_MIGRATIONS) {
    if (version === migration.from) {
      current = migration.migrate(current);
      appliedMigrations.push({ from: migration.from, to: migration.to });
      version = migration.to;
    }
  }
  if (version !== CURRENT_CONFIG_VERSION) {
    throw new ContractError(ERROR_CODES.CONFIG_INVALID, `no migration path from configVersion ${version}`);
  }
  return {
    config: merge(DEFAULT_CONFIG, current),
    appliedMigrations,
    warnings: [],
  };
}

/** Validate an effective config object (already migrated). */
export function parseConfig(input) {
  const migrated = migrateConfig(input);
  validateConfig(migrated.config);
  return Object.freeze({ ...migrated, config: Object.freeze(migrated.config) });
}

/** Parse a JSON config file string; credentials are rejected by schema (no such fields). */
export function parseConfigJson(text) {
  let raw;
  try { raw = JSON.parse(text); } catch {
    throw new ContractError(ERROR_CODES.CONFIG_INVALID, "config file is not valid JSON");
  }
  return parseConfig(raw);
}
