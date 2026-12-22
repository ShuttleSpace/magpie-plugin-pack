# Stage 6.1 — Fallback Engine Contract, Provider Capability Mapping, Model Registry Mapping

Status: **IMPLEMENTED — pending Owner Review (2026-12-22)**

> Note (2026-12-22 rework): the engine ids shown below (`omnichat`, `universal-web-api`) were superseded by `web-ai-browser` / `web-ai-universal`; see `PATCH_MANIFEST.md` Stage 6.2/6.3 rework. Contract rules and capability/model mapping remain current.
Scope: Workstream C items 1 (adapter contract), 3 (Provider Capability Mapping), 4 (Model Registry Mapping) only. No engine processes started, no adapters implemented (6.2/6.3), no circuit breaker/failover (6.4+), no UI/route/Host changes, no dependencies, no 27-channel files touched.

## Files

| File | Change | Purpose |
|---|---|---|
| `plugins/magpie-nest/manager/src/fallback/contracts.js` | New | Engine ids, capability vocabulary, adapter contract, request/event normalization reusing Stage 3.1 chat rules |
| `plugins/magpie-nest/manager/src/fallback/provider-capability-mapping.js` | New | Source-audit capability map for the 27 Nest providers, fail-closed unknown provider |
| `plugins/magpie-nest/manager/src/fallback/model-registry.js` | New | Immutable model registry with model-over-provider capability resolution and no guessing |
| `plugins/magpie-nest/manager/src/index.js` | Updated | Re-exports the three fallback modules |
| `plugins/magpie-nest/manager/test/stage6.1-fallback-contracts.test.mjs` | New | 7 tests |
| `docs/browser-runtime/STAGE6.1-IMPLEMENTATION.md`, `STAGE6.1-TEST-REPORT.md` | New | Stage 6.1 implementation and test report |
| `docs/browser-runtime/IMPLEMENTATION-STATUS.md`, `PATCH_MANIFEST.md` | Updated | Stage 6.1 delivery status |

## Contract (`contracts.js`)

- `FALLBACK_ENGINE_IDS = ["omnichat", "universal-web-api"]`; `FALLBACK_ISOLATION = "process"`.
- `FALLBACK_CAPABILITIES = ["chat","streaming","reasoning","tool-calling","vision","files","search"]`.
- `normalizeFallbackCapabilityEntry`: statuses `supported | translated | unknown | unsupported`; any non-`unknown` claim requires bounded evidence + valid `evidenceKind`; `unknown` must not carry evidence.
- `normalizeFallbackCapabilities`: partial map normalized, missing keys → `unknown`; unknown capability key → `INVALID_CONTRACT`.
- `normalizeFallbackRequest({ engineId, ...chatRequest })` → frozen `{ engineId, request }`; reuses `normalizeChatRequest` (secret-bearing keys refused, tools refused with `TOOLS_DISABLED`).
- `normalizeFallbackStreamEvent` delegates to `normalizeChatStreamEvent`; only typed Stage 3.1 events pass, extra fields are dropped by the whitelist.
- `assertFallbackAdapter(adapter)`: requires `engineId`, `isolation === "process"`, and `describeCapabilities` / `listModels` / `chat` functions; capabilities must normalize. In-process adapters are refused.

## Provider capability mapping (`provider-capability-mapping.js`)

- Covers exactly the 27 `nest-*` provider ids. Statuses are **source-audit observations**, not runtime probes:
  - `chat`: `supported` for all 27 (each is an exported chat provider).
  - `streaming`: `supported` for all 27 (provider source handles streamed responses).
  - `reasoning`: `supported` for 25 providers whose source references reasoning output (`nest-agnes` and `nest-loomy` remain `unknown`).
  - `tool-calling`: `translated` only for the 7 `lib/bridge/toolBridge.mjs` providers (`nest-chatgpt-web`, `nest-deepseek-web`, `nest-doubao`, `nest-glm`, `nest-kimi-web`, `nest-qwen-ai`, `nest-qwen-web`) — prompt-protocol translation, not native tool support; all others `unknown`.
  - `vision`, `files`, `search`: `unknown` everywhere.
- Unknown provider id → `{ known:false, capabilities: all-unknown }` (fail closed, never throws); `providerSupports` is true only for `supported`/`translated`.

## Model registry (`model-registry.js`)

- `createModelRegistry({ entries })` validates and freezes entries: `id`, `providerId`, optional partial `capabilities` (same evidence rules), optional positive integer `contextWindow`/`maxOutputTokens`, optional bounded `evidence`; duplicate `id` refused.
- `registry.describe({ modelId, providerId? })`:
  - model entry capabilities win (including an explicit `unknown` → fail closed), source `model-registry`;
  - unlisted capabilities inherit the provider mapping, source `provider-mapping`;
  - no entry and unknown provider → all `unknown`, source `unknown`, `known:false`;
  - returns frozen `{ modelId, providerId, known, capabilities, contextWindow, maxOutputTokens, evidence }`.
- `registry.supports(ref, capability)` and `resolveModelCapabilityStatus(...)` use the same supported/translated rule.
- Built-in registry is empty: no vendor model is pre-claimed; the Host roster/adapters supply entries later.

## Boundaries preserved

- No process spawn, no HTTP/Host calls, no credentials, no tool execution.
- No changes to Stage 3.1/3.3 chat modules (`chat-contract.js` reused, not modified).
- No 27-channel changes, no dependency/lockfile changes, no Host source/patch changes.

## Not done in 6.1

- OmniChat Adapter and Universal Web API Adapter processes (6.2/6.3).
- Health Manager, Circuit Breaker, Failover Manager (6.4).
- Streaming normalization and tool-call safe handling at the adapter boundary (6.5).
- Three-path consistency tests (6.6).
- No runtime probing of provider/model capabilities; all statuses are source-audit.
