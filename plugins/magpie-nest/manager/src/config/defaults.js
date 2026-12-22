/**
 * Conservative, serializable defaults. Browser launch and chat auto-routing are
 * disabled until their Stage 1 contracts have live coverage; installs always
 * require an explicit user action (auto-install and auto-download are off).
 */
export const DEFAULT_CONFIG = Object.freeze({
  configVersion: 1,
  magpieControlCenter: Object.freeze({
    enabled: true,
    providerRefreshMs: 60_000,
    quotaReadMode: "cached",
    showMaskedAccountLabels: true,
    chat: Object.freeze({
      enabled: false,
      defaultAccountMode: "auto",
      history: Object.freeze({
        enabled: true,
        retentionDays: 30,
        maxConversations: 100,
      }),
      allowImages: false,
      allowToolExecution: false,
    }),
  }),
  browserRuntime: Object.freeze({
    enabled: false,
    defaultEngine: "playwright-chromium",
    selectionStrategy: "capability-first",
    acquisition: Object.freeze({
      mode: "download-on-demand",
      promptBeforeFirstDownload: true,
      autoDownloadWhenSelected: false,
      allowPrerelease: false,
      keepPreviousVersions: 1,
    }),
    healthCheckIntervalMs: 30_000,
    staleInstallAfterMs: 86_400_000,
    limits: Object.freeze({
      maxBrowsers: 3,
      maxSessionsPerEngine: 4,
      startupTimeoutMs: 20_000,
    }),
    privacy: Object.freeze({
      lightpandaTelemetry: false,
      showSessionDomains: true,
    }),
    engines: Object.freeze({
      "playwright-chromium": Object.freeze({ enabled: true, versionPolicy: "playwright-pinned" }),
      "chrome-for-testing": Object.freeze({ enabled: false, versionPolicy: "pinned", version: null }),
      "system-chrome": Object.freeze({ enabled: true, versionPolicy: "external", detectOnly: true }),
      lightpanda: Object.freeze({ enabled: false, versionPolicy: "pinned", version: null, telemetry: false }),
      obscura: Object.freeze({ enabled: false, versionPolicy: "pinned", version: null }),
    }),
  }),
});
