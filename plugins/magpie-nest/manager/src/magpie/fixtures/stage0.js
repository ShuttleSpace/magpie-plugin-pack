/**
 * Contract fixtures shaped after Magpie 0.1.6758 Stage 0 captures. Values are
 * synthetic; they document response shapes and edge cases without real pins.
 */
const FULL_MODELS = Object.freeze([
  {
    id: "fixture/alpha-1",
    object: "model",
    created: 1_700_000_000,
    owned_by: "fixture",
    display_name: "Fixture Alpha 1",
    context_window: 128_000,
    max_output_tokens: 8_192,
    supported_parameters: ["temperature", "tools"],
  },
  {
    id: "fixture/beta-1",
    object: "model",
    created: 1_700_000_000,
    owned_by: "fixture",
    display_name: "Fixture Beta 1",
    context_window: 32_000,
    max_output_tokens: 4_096,
    supported_parameters: ["temperature"],
  },
]);

const SUMMARY_MODELS = Object.freeze(["fixture/alpha-1", "fixture/beta-1"]);

function account(id, overrides = {}) {
  return {
    id,
    kind: "oauth",
    label: `Masked ${id}`,
    models: SUMMARY_MODELS,
    on: true,
    pin: `fixture-provider/${id}`,
    plan: "fixture-plan",
    provider: "fixture-provider",
    providerName: "Fixture Provider",
    user: "masked-user",
    ...overrides,
  };
}

export const FIXTURES = Object.freeze({
  hello: { name: "magpie", version: "0.1.6758" },
  models: {
    summary: { object: "list", data: SUMMARY_MODELS },
    full: { object: "list", data: FULL_MODELS },
  },
  accounts: {
    summary: {
      object: "list",
      data: [
        account("acct-one"),
        account("acct-off", { on: false }),
        account("acct-unknown-on", { on: undefined }),
      ],
    },
    full: {
      object: "list",
      data: [account("acct-one", { models: FULL_MODELS })],
    },
  },
  quotas: {
    object: "list",
    data: [
      {
        provider: "fixture-provider",
        name: "Primary",
        alias: "primary",
        kind: "oauth",
        plan: "fixture-plan",
        user: "masked-user",
        readAt: "2026-12-19T10:00:00Z",
        lastServedAt: "2026-12-19T11:30:00Z",
        error: "",
        windows: [
          { name: "5h", unit: "requests", display: "42/100", free: false, limit: 100, used: 58, remaining: 42, resetsAt: "2026-12-19T15:00:00Z", runsOut: false, outlasts: 3600 },
          { name: "week", unit: "tokens", display: "1.2M/2M", free: false, limit: 2_000_000, used: 1_200_000, remaining: 800_000, resetsAt: "2026-12-25T00:00:00Z", runsOut: false, outlasts: null },
        ],
        balance: 0,
        until: "2026-12-25T00:00:00Z",
        last: "free",
      },
      {
        provider: "fixture-provider",
        name: "Errored",
        alias: "errored",
        kind: "api-key",
        plan: null,
        user: "masked-user",
        readAt: "2026-12-19T10:05:00Z",
        lastServedAt: null,
        error: "upstream quota timeout",
        windows: [{ name: "5h", free: false, limit: 50, used: 10, remaining: 40, resetsAt: "2026-12-19T15:00:00Z" }],
      },
      {
        provider: "fixture-provider",
        name: "Invalid ReadAt",
        alias: "invalid-read-at",
        kind: "api-key",
        user: "masked-user",
        lastServedAt: "2026-12-19T12:00:00Z",
        windows: [],
      },
    ],
  },
  route: {
    sessions: {
      unrouted: { route: null, seq: 0, session: "stage-fixture-none" },
      routed: { route: { mode: "account-pin", provider: "fixture-provider", model: "fixture/alpha-1" }, seq: 2, session: "conv_fixture0000000000000000000000" },
    },
  },
});
