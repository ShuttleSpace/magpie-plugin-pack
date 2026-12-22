import test from "node:test";
import assert from "node:assert/strict";
import {
  ContractError,
  ERROR_CODES,
  FALLBACK_ADAPTER_METHODS,
  FALLBACK_CAPABILITIES,
  FALLBACK_ENGINE_IDS,
  FALLBACK_ISOLATION,
  FALLBACK_PROVIDER_IDS,
  assertFallbackAdapter,
  createModelRegistry,
  getProviderCapabilities,
  isKnownFallbackProvider,
  listFallbackProviders,
  normalizeFallbackCapabilities,
  normalizeFallbackCapabilityEntry,
  normalizeFallbackRequest,
  normalizeFallbackStreamEvent,
  normalizeModelRegistryEntry,
  providerCapabilityStatus,
  providerSupports,
  resolveModelCapabilityStatus,
  unknownFallbackCapabilities,
} from "../src/index.js";

test("fallback engine ids and capability vocabulary are frozen and bounded", () => {
  assert.deepEqual([...FALLBACK_ENGINE_IDS], ["web-ai-browser", "web-ai-universal"]);
  assert.equal(FALLBACK_ISOLATION, "process");
  assert.equal(Object.isFrozen(FALLBACK_ENGINE_IDS), true);
  assert.equal(Object.isFrozen(FALLBACK_CAPABILITIES), true);
  assert.equal(FALLBACK_CAPABILITIES.includes("tool-calling"), true);
  assert.equal(Object.isFrozen(FALLBACK_ADAPTER_METHODS), true);
  assert.deepEqual([...FALLBACK_ADAPTER_METHODS], ["describeCapabilities", "listModels", "chat"]);
});

test("provider capability mapping covers the 27 Nest providers and fails closed", () => {
  assert.equal(FALLBACK_PROVIDER_IDS.length, 27);
  assert.equal(new Set(FALLBACK_PROVIDER_IDS).size, 27);
  assert.equal(Object.isFrozen(FALLBACK_PROVIDER_IDS), true);
  const all = listFallbackProviders();
  assert.equal(all.length, 27);
  for (const row of all) {
    assert.equal(Object.isFrozen(row), true);
    assert.equal(Object.isFrozen(row.capabilities), true);
    for (const cap of FALLBACK_CAPABILITIES) {
      const entry = row.capabilities[cap];
      assert.ok(["supported", "translated", "unknown", "unsupported"].includes(entry.status));
      if (entry.status !== "unknown") {
        assert.equal(typeof entry.evidence, "string");
        assert.equal(entry.evidenceKind, "source-audit");
      }
    }
    assert.equal(row.capabilities.chat.status, "supported");
    assert.equal(row.capabilities.vision.status, "unknown");
  }
  // Translated tool calls are prompt-protocol only, and limited to toolBridge providers.
  const translated = FALLBACK_PROVIDER_IDS.filter((id) => providerCapabilityStatus(id, "tool-calling") === "translated");
  assert.deepEqual(translated, [
    "nest-chatgpt-web", "nest-deepseek-web", "nest-doubao", "nest-glm",
    "nest-kimi-web", "nest-qwen-ai", "nest-qwen-web",
  ]);
  assert.equal(providerSupports("nest-glm", "tool-calling"), true);
  assert.equal(providerSupports("nest-agnes", "tool-calling"), false);
  assert.equal(providerCapabilityStatus("nest-agnes", "reasoning"), "unknown");
  assert.equal(providerCapabilityStatus("nest-minimax", "reasoning"), "supported");

  const unknown = getProviderCapabilities("not-a-provider");
  assert.equal(unknown.known, false);
  assert.equal(unknown.providerId, "not-a-provider");
  assert.deepEqual(unknown.capabilities, unknownFallbackCapabilities());
  assert.equal(isKnownFallbackProvider("nest-agnes"), true);
  assert.equal(isKnownFallbackProvider("not-a-provider"), false);
  assert.equal(providerSupports("not-a-provider", "chat"), false);
  assert.throws(() => providerCapabilityStatus("nest-agnes", "teleport"), (error) => error instanceof ContractError && error.code === ERROR_CODES.INVALID_CONTRACT);
});

test("fallback capability entries require evidence for claims and reject unknown evidence", () => {
  assert.equal(Object.isFrozen(normalizeFallbackCapabilityEntry({ status: "unknown" })), true);
  assert.equal(Object.isFrozen(unknownFallbackCapabilities()), true);
  assert.throws(() => normalizeFallbackCapabilityEntry({ status: "supported" }), ContractError);
  assert.throws(() => normalizeFallbackCapabilityEntry({ status: "unknown", evidence: "x" }), ContractError);
  assert.throws(() => normalizeFallbackCapabilityEntry({ status: "translated", evidence: "x", evidenceKind: "rumor" }), ContractError);
  assert.throws(() => normalizeFallbackCapabilityEntry({ status: "supported", evidence: "x".repeat(241) }), ContractError);
  const ok = normalizeFallbackCapabilityEntry({ status: "supported", evidence: "source-audit", evidenceKind: "source-audit" });
  assert.deepEqual({ ...ok }, { status: "supported", evidence: "source-audit", evidenceKind: "source-audit" });
  const partial = normalizeFallbackCapabilities({ chat: { status: "supported", evidence: "audit", evidenceKind: "source-audit" } });
  assert.equal(partial.chat.status, "supported");
  assert.equal(partial.streaming.status, "unknown");
  assert.throws(() => normalizeFallbackCapabilities({ chat: { status: "supported", evidence: "audit" }, nope: { status: "unknown" } }), ContractError);
});

test("fallback request reuses the chat contract and never enables tools", () => {
  const request = normalizeFallbackRequest({
    engineId: "web-ai-browser",
    model: "fixture/alpha-1",
    messages: [{ role: "user", content: "hello" }],
    mode: "auto",
  });
  assert.equal(request.engineId, "web-ai-browser");
  assert.equal(Object.isFrozen(request), true);
  assert.equal(request.request.model, "fixture/alpha-1");
  assert.equal(request.request.stream, true);
  assert.equal(request.request.mode, "auto");
  assert.throws(() => normalizeFallbackRequest({ engineId: "nope", model: "m", messages: [{ role: "user", content: "x" }] }), ContractError);
  assert.throws(() => normalizeFallbackRequest({ engineId: "web-ai-browser", model: "m", messages: [{ role: "user", content: "x" }], tools: [] }), (error) => error instanceof ContractError && error.code === ERROR_CODES.TOOLS_DISABLED);
  assert.throws(() => normalizeFallbackRequest({ engineId: "web-ai-browser", model: "m", messages: [{ role: "user", content: "x" }], apiKey: "secret" }), ContractError);
  assert.throws(() => normalizeFallbackRequest({ engineId: "web-ai-universal", model: "m", messages: [] }), ContractError);
});

test("fallback stream events are the typed Stage 3.1 events only", () => {
  assert.equal(normalizeFallbackStreamEvent({ type: "text.delta", text: "hi" }).type, "text.delta");
  assert.equal(normalizeFallbackStreamEvent({ type: "reasoning.delta", text: "why" }).type, "reasoning.delta");
  assert.equal(normalizeFallbackStreamEvent({ type: "done", finishReason: "stop" }).type, "done");
  assert.throws(() => normalizeFallbackStreamEvent({ type: "raw-sse", data: "x" }), (error) => error instanceof ContractError && error.code === ERROR_CODES.CHAT_STREAM_INVALID);
  const normalized = normalizeFallbackStreamEvent({ type: "text.delta", text: "x", token: "leak" });
  assert.equal("token" in normalized, false);
});

test("model registry maps models to provider capabilities with model overrides and no guessing", () => {
  const registry = createModelRegistry({
    entries: [
      {
        id: "nest-glm/glm-4.6",
        providerId: "nest-glm",
        capabilities: {
          "tool-calling": { status: "supported", evidence: "vendor-doc: native function calling" },
          vision: { status: "unknown" },
        },
        contextWindow: 200000,
        maxOutputTokens: 8192,
        evidence: "vendor-doc: model card",
      },
    ],
  });
  assert.equal(registry.list().length, 1);
  assert.equal(registry.get("nest-glm/glm-4.6").providerId, "nest-glm");

  const listed = registry.describe({ modelId: "nest-glm/glm-4.6" });
  assert.equal(listed.known, true);
  assert.equal(listed.providerId, "nest-glm");
  assert.equal(listed.contextWindow, 200000);
  assert.equal(listed.maxOutputTokens, 8192);
  assert.equal(listed.capabilities["tool-calling"].status, "supported");
  assert.equal(listed.capabilities["tool-calling"].source, "model-registry");
  // An explicit unknown model entry wins over the provider mapping (fail closed).
  assert.equal(listed.capabilities.vision.status, "unknown");
  // Unlisted capabilities inherit the provider mapping.
  assert.equal(listed.capabilities.reasoning.status, "supported");
  assert.equal(listed.capabilities.reasoning.source, "provider-mapping");
  assert.equal(listed.capabilities["tool-calling"].evidence, "vendor-doc: native function calling");
  assert.equal(Object.isFrozen(listed), true);
  assert.equal(Object.isFrozen(listed.capabilities), true);

  const inherited = registry.describe({ modelId: "any-model", providerId: "nest-kimi-web" });
  assert.equal(inherited.known, true);
  assert.equal(inherited.capabilities["tool-calling"].status, "translated");
  assert.equal(inherited.capabilities["tool-calling"].source, "provider-mapping");
  assert.equal(inherited.contextWindow, null);

  const unknown = registry.describe({ modelId: "mystery-model" });
  assert.equal(unknown.known, false);
  assert.equal(unknown.providerId, null);
  assert.equal(unknown.capabilities.chat.status, "unknown");
  assert.equal(registry.supports({ modelId: "mystery-model", providerId: "nest-glm" }, "tool-calling"), true);
  assert.equal(registry.supports({ modelId: "mystery-model" }, "tool-calling"), false);
  assert.equal(resolveModelCapabilityStatus("nest-glm/glm-4.6", null, "tool-calling", registry), "supported");
  assert.equal(resolveModelCapabilityStatus("x", "nest-agnes", "tool-calling", registry), "unknown");

  assert.throws(() => createModelRegistry({ entries: [{ id: "a", providerId: "p" }, { id: "a", providerId: "p" }] }), ContractError);
  assert.throws(() => normalizeModelRegistryEntry({ id: "a", providerId: "p", contextWindow: -1 }), ContractError);
  assert.throws(() => normalizeModelRegistryEntry({ id: "a", providerId: "p", capabilities: { nope: { status: "unknown" } } }), ContractError);
  assert.throws(() => normalizeModelRegistryEntry({ id: "", providerId: "p" }), ContractError);
  assert.throws(() => registry.describe({ modelId: "" }), ContractError);
});

test("fallback adapter contract requires process isolation and typed capabilities", () => {
  const capabilities = normalizeFallbackCapabilities({ chat: { status: "supported", evidence: "adapter audit", evidenceKind: "manual" } });
  const adapter = {
    engineId: "web-ai-universal",
    isolation: "process",
    describeCapabilities: () => capabilities,
    listModels: () => [],
    chat: async function* () {},
  };
  assert.equal(assertFallbackAdapter(adapter), adapter);
  assert.throws(() => assertFallbackAdapter({ ...adapter, isolation: "in-process" }), (error) => error instanceof ContractError && error.code === ERROR_CODES.INVALID_CONTRACT);
  assert.throws(() => assertFallbackAdapter({ ...adapter, engineId: "nope" }), ContractError);
  assert.throws(() => assertFallbackAdapter({ ...adapter, chat: undefined }), ContractError);
  assert.throws(() => assertFallbackAdapter({ ...adapter, describeCapabilities: () => ({ bogus: { status: "unknown" } }) }), ContractError);
  assert.throws(() => assertFallbackAdapter({ ...adapter, describeCapabilities: () => ({ chat: { status: "supported" } }) }), ContractError);
});
