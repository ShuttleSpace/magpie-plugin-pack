import test from "node:test";
import assert from "node:assert/strict";
import {
  ERROR_CODES, ContractError, redactSecrets, createConversationId, createBrowserProfileId,
  createBrowserSessionId, assertDistinctSessionIds, buildSessionDomainsHeaders, assertSessionHeaderDomains,
  CAPABILITY_KEYS, CAPABILITY_STATUSES, createUnknownCapabilityProfile, normalizeCapabilityEntry,
  normalizeCapabilityProfile, normalizeEngineArtifact, normalizeEngineManifest, ENGINE_MANIFEST_SCHEMA_VERSION,
  assertBrowserProvider, assertBrowserSession, normalizeSessionStatus, normalizeProviderStatus,
  createRuntimeEvent, transitionInstallationStatus, transitionSessionLifecycle,
  DEFAULT_CONFIG, cloneDefaults, validateConfig, parseConfig, parseConfigJson, migrateConfig,
  CURRENT_CONFIG_VERSION, ENGINE_IDS, RUNTIME_EVENT_NAMES, PROVIDER_HEALTH, SESSION_STATUSES,
} from "../src/index.js";

const ACCT = "acct_" + "a".repeat(32);

test("session domain identifiers are distinct and cannot mix domains", () => {
  const conversationId = createConversationId();
  const browserProfileId = createBrowserProfileId();
  const browserSessionId = createBrowserSessionId();
  assert.match(conversationId, /^conv_[0-9a-f]{32}$/);
  assert.match(browserProfileId, /^prof_[0-9a-f]{32}$/);
  assert.match(browserSessionId, /^bsess_[0-9a-f]{32}$/);
  assert.deepEqual(assertDistinctSessionIds({ accountRef: ACCT, conversationId, browserProfileId }), { accountRef: ACCT, conversationId, browserProfileId });
  assert.throws(() => assertDistinctSessionIds({ accountRef: browserProfileId, browserProfileId }),
    (e) => e.code === ERROR_CODES.INVALID_SESSION_ID);
  assert.throws(() => assertDistinctSessionIds({ accountRef: ACCT, conversationId: ACCT }),
    (e) => e.code === ERROR_CODES.INVALID_SESSION_ID);
  assert.deepEqual(buildSessionDomainsHeaders({ conversationId }), { "X-Magpie-Session": conversationId });
  assert.throws(() => buildSessionDomainsHeaders({ conversationId: browserProfileId }),
    (e) => e.code === ERROR_CODES.INVALID_SESSION_ID);
  assert.throws(() => assertSessionHeaderDomains({ "X-Magpie-Session": browserProfileId }),
    (e) => e.code === ERROR_CODES.SESSION_DOMAIN_MIXED);
});

test("runtime errors and redaction stay safe", () => {
  const error = new ContractError(ERROR_CODES.ACCOUNT_UNKNOWN, "account not found");
  assert.equal(error.code, "ACCOUNT_UNKNOWN");
  assert.equal(redactSecrets("leaked provider/pin here", ["provider/pin"]), "leaked [redacted] here");
});

test("capability profiles default to not-tested and require evidence for supported", () => {
  assert.equal(CAPABILITY_STATUSES.length, 4);
  const unknown = createUnknownCapabilityProfile();
  assert.equal(Object.keys(unknown).length, CAPABILITY_KEYS.length);
  assert.equal(unknown.cookies.status, "not-tested");
  assert.throws(() => normalizeCapabilityEntry({ status: "supported" }),
    (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
  assert.equal(normalizeCapabilityEntry({ status: "supported", evidence: "probe passed", probedAt: "2026-12-20T00:00:00Z" }).status, "supported");
  assert.throws(() => normalizeCapabilityProfile({ cookies: unknown.cookies }),
    (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
  assert.equal(normalizeCapabilityProfile(unknown).downloads.status, "not-tested");
});

test("engine artifact and manifest reject insecure URLs and bad hashes", () => {
  const artifact = normalizeEngineArtifact({
    engineId: "lightpanda", version: "1.2.3", platform: "darwin", arch: "arm64",
    url: "https://example.test/lightpanda.tar.gz", checksumSource: "publisher",
    checksum: "a".repeat(64), sizeBytes: 100, license: { id: "Apache-2.0", url: "https://example.test/license" },
  });
  assert.equal(artifact.checksum.value, "a".repeat(64));
  assert.throws(() => normalizeEngineArtifact({ ...artifact, url: "http://example.test/file" }),
    (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => normalizeEngineArtifact({ ...artifact, url: "https://user:" + "not-a-real-password" + "@example.test/file" }),
    (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => normalizeEngineArtifact({ ...artifact, checksum: "xyz" }),
    (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
  const manifest = normalizeEngineManifest({
    schemaVersion: ENGINE_MANIFEST_SCHEMA_VERSION, engineId: "playwright-chromium", ownership: "managed-runtime-store",
    version: "1.50.0", platform: "darwin", arch: "arm64", sourceUrl: artifact.url,
    checksum: artifact.checksum.value, checksumSource: "publisher", installedAt: "2026-12-20T00:00:00Z",
    executablePath: "engines/playwright/chromium-1234/chrome", files: [],
  });
  assert.equal(manifest.ownership, "managed-runtime-store");
  assert.throws(() => normalizeEngineManifest({ ...manifest, executablePath: "../escape" }),
    (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => normalizeEngineManifest({ ...manifest, schemaVersion: 99 }),
    (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
});

test("provider and session contracts validate shapes and methods", () => {
  const capabilities = createUnknownCapabilityProfile();
  const status = normalizeProviderStatus({ engineId: ENGINE_IDS[0], health: PROVIDER_HEALTH[0], version: null, capabilities });
  assert.equal(status.engineId, "playwright-chromium");
  const provider = { engineId: "playwright-chromium", diagnose() {}, install() {}, launch() {}, acquireContext() {}, dispose() {} };
  assert.equal(assertBrowserProvider(provider), provider);
  assert.throws(() => assertBrowserProvider({ engineId: "playwright-chromium" }),
    (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
  const session = normalizeSessionStatus({ browserSessionId: "bsess_" + "b".repeat(32), browserProfileId: null, engineId: ENGINE_IDS[0], status: SESSION_STATUSES[2] });
  assert.equal(session.ready, true);
  assert.throws(() => normalizeSessionStatus({ browserSessionId: "prof_" + "b".repeat(32), status: "ready" }),
    (e) => e.code === ERROR_CODES.INVALID_SESSION_ID);
  const methods = { start() {}, navigate() {}, evaluate() {}, screenshot() {}, close() {}, terminate() {} };
  assert.doesNotThrow(() => assertBrowserSession({ browserSessionId: "bsess_" + "b".repeat(32), ...methods }));
  assert.throws(() => assertBrowserSession({ browserSessionId: "bsess_" + "b".repeat(32), start() {} }),
    (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
});

test("runtime events reject secret-bearing keys and unknown names", () => {
  assert.equal(RUNTIME_EVENT_NAMES.length > 0, true);
  const event = createRuntimeEvent("session.ready", { browserSessionId: "bsess_" + "b".repeat(32), ready: true });
  assert.equal(event.detail.ready, true);
  assert.throws(() => createRuntimeEvent("session.ready", { pin: "provider/account" }),
    (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => createRuntimeEvent("session.ready", { token: "x" }),
    (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => createRuntimeEvent("not.an.event"), (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
});

test("installation and session state machines allow only declared transitions", () => {
  assert.equal(transitionInstallationStatus("missing", "downloading"), "downloading");
  assert.equal(transitionInstallationStatus("downloading", "verifying"), "verifying");
  assert.throws(() => transitionInstallationStatus("missing", "installed"), (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => transitionInstallationStatus("installed", "downloading"), (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
  assert.equal(transitionSessionLifecycle("queued", "starting"), "starting");
  assert.equal(transitionSessionLifecycle("starting", "ready"), "ready");
  assert.equal(transitionSessionLifecycle("ready", "held"), "held");
  assert.equal(transitionSessionLifecycle("closing", "closed"), "closed");
  assert.throws(() => transitionSessionLifecycle("queued", "ready"), (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => transitionSessionLifecycle("closed", "ready"), (e) => e.code === ERROR_CODES.INVALID_CONTRACT);
});

test("config defaults are conservative, validated and isolate mutations", () => {
  const defaults = cloneDefaults();
  assert.equal(validateConfig(defaults), true);
  assert.equal(defaults.magpieControlCenter.chat.enabled, false);
  assert.equal(defaults.magpieControlCenter.chat.allowToolExecution, false);
  assert.equal(defaults.browserRuntime.enabled, false);
  assert.equal(defaults.browserRuntime.acquisition.promptBeforeFirstDownload, true);
  assert.equal(defaults.browserRuntime.acquisition.autoDownloadWhenSelected, false);
  assert.equal(defaults.browserRuntime.privacy.lightpandaTelemetry, false);
  const copy = cloneDefaults();
  copy.browserRuntime.enabled = true;
  assert.equal(DEFAULT_CONFIG.browserRuntime.enabled, false);
});

test("config migration fills defaults, validates enums and rejects unknown/future settings", () => {
  const migrated = migrateConfig({ browserRuntime: { enabled: true } });
  assert.deepEqual(migrated.appliedMigrations, [{ from: 0, to: 1 }]);
  assert.equal(migrated.config.configVersion, CURRENT_CONFIG_VERSION);
  assert.equal(migrated.config.browserRuntime.enabled, true);
  assert.equal(validateConfig(migrated.config), true);
  assert.equal(parseConfigJson(JSON.stringify({ magpieControlCenter: { chat: { history: { retentionDays: 7 } } } })).config.magpieControlCenter.chat.history.retentionDays, 7);
  assert.throws(() => parseConfig({ configVersion: 2 }), (e) => e.code === ERROR_CODES.CONFIG_INVALID);
  assert.throws(() => parseConfig({ configVersion: 1, magpieControlCenter: { chat: { allowToolExecution: true } } }), (e) => e.code === ERROR_CODES.CONFIG_INVALID);
  assert.throws(() => parseConfig({ configVersion: 1, browserRuntime: { privacy: { lightpandaTelemetry: true } } }), (e) => e.code === ERROR_CODES.CONFIG_INVALID);
  assert.throws(() => parseConfig({ configVersion: 1, browserRuntime: { wat: true } }), (e) => e.code === ERROR_CODES.CONFIG_INVALID);
  assert.throws(() => parseConfig({ configVersion: 1, browserRuntime: { defaultEngine: "chrome-for-testing" } }), (e) => e.code === ERROR_CODES.CONFIG_INVALID);
  assert.throws(() => parseConfig({ configVersion: 1, browserRuntime: { engines: { "chrome-for-testing": { enabled: true, version: null } } } }), (e) => e.code === ERROR_CODES.CONFIG_INVALID);
  assert.throws(() => parseConfigJson("{bad json"), (e) => e.code === ERROR_CODES.CONFIG_INVALID);
  const parsed = parseConfig({ configVersion: 1, browserRuntime: { engines: { "chrome-for-testing": { enabled: true, version: "131.0.0" } } } });
  assert.equal(parsed.config.browserRuntime.engines["chrome-for-testing"].enabled, true);
});
