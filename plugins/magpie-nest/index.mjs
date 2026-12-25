// One package: twenty-seven independent web-session provider plugins.
//
// magpie runs every exported function as its own plugin (the qoder pattern),
// so each provider below keeps its own failure isolation, its own auth hook
// and its own concurrency limit -- they merely ship together, install
// together, and are uninstalled together.
//
// The entry may export plugin functions and nothing else: a helper exported
// from here would be executed as a plugin on load. Internals stay in
// lib/<provider>/. Each export is wrapped so the Host's plugin options are
// captured on every call and shared by browser discovery/launch code.
//
// A vendor that serves both a 中国版 and an 国际版 ships both, as two ids:
// qwen/qwen-ai, glm/zai-web, qoder/qoder-cn, trae-cn/trae-global,
// workbuddy/workbuddy-ai and autoclaw/autoclaw-cn. The two editions are
// separate accounts at the vendor, so neither stands in for the other.

import { wrapNestPlugin } from "./lib/options/runtime.mjs";

import { AgnesPlugin as AgnesPluginImpl } from "./lib/agnes/index.mjs";
import { AutoClawCnPlugin as AutoClawCnPluginImpl } from "./lib/autoclaw/index.mjs";
import { AutoClawPlugin as AutoClawPluginImpl } from "./lib/autoclaw/index.mjs";
import { CodeBuddyPlugin as CodeBuddyPluginImpl } from "./lib/buddy/index.mjs";
import { WorkBuddyAiPlugin as WorkBuddyAiPluginImpl } from "./lib/buddy/index.mjs";
import { WorkBuddyPlugin as WorkBuddyPluginImpl } from "./lib/buddy/index.mjs";
import { ChatGptWebPlugin as ChatGptWebPluginImpl } from "./lib/chatgpt-web/index.mjs";
import { ClinePlugin as ClinePluginImpl } from "./lib/cline/index.mjs";
import { DeepSeekWebPlugin as DeepSeekWebPluginImpl } from "./lib/deepseek-web/index.mjs";
import { DoubaoPlugin as DoubaoPluginImpl } from "./lib/doubao/index.mjs";
import { GeminiPlugin as GeminiPluginImpl } from "./lib/gemini/index.mjs";
import { GlmPlugin as GlmPluginImpl } from "./lib/glm/index.mjs";
import { InkstoneAuthPlugin as InkstoneAuthPluginImpl } from "./lib/inkstone/index.mjs";
import { KimiPlugin as KimiPluginImpl } from "./lib/kimi/index.mjs";
import { LobsteraiPlugin as LobsteraiPluginImpl } from "./lib/lobsterai/index.mjs";
import { LoomyPlugin as LoomyPluginImpl } from "./lib/loomy/index.mjs";
import { OpencodeFreePlugin as OpencodeFreePluginImpl } from "./lib/opencode-free/index.mjs";
import { PerplexityPlugin as PerplexityPluginImpl } from "./lib/perplexity/index.mjs";
import { QoderCnPlugin as QoderCnPluginImpl } from "./lib/qoder/index.mjs";
import { QoderPlugin as QoderPluginImpl } from "./lib/qoder/index.mjs";
import { QwenAiPlugin as QwenAiPluginImpl } from "./lib/qwen-ai/index.mjs";
import { QwenPlugin as QwenPluginImpl } from "./lib/qwen/index.mjs";
import { RaccoonPlugin as RaccoonPluginImpl } from "./lib/raccoon/index.mjs";
import { TraeCnPlugin as TraeCnPluginImpl } from "./lib/trae/index.mjs";
import { TraeGlobalPlugin as TraeGlobalPluginImpl } from "./lib/trae/index.mjs";
import { ZaiPlugin as ZaiPluginImpl } from "./lib/zai/index.mjs";
import { MiniMaxPlugin as MiniMaxPluginImpl } from "./lib/minimax/index.mjs";

export const AgnesPlugin = wrapNestPlugin(AgnesPluginImpl);
export const AutoClawCnPlugin = wrapNestPlugin(AutoClawCnPluginImpl);
export const AutoClawPlugin = wrapNestPlugin(AutoClawPluginImpl);
export const CodeBuddyPlugin = wrapNestPlugin(CodeBuddyPluginImpl);
export const WorkBuddyAiPlugin = wrapNestPlugin(WorkBuddyAiPluginImpl);
export const WorkBuddyPlugin = wrapNestPlugin(WorkBuddyPluginImpl);
export const ChatGptWebPlugin = wrapNestPlugin(ChatGptWebPluginImpl);
export const ClinePlugin = wrapNestPlugin(ClinePluginImpl);
export const DeepSeekWebPlugin = wrapNestPlugin(DeepSeekWebPluginImpl);
export const DoubaoPlugin = wrapNestPlugin(DoubaoPluginImpl);
export const GeminiPlugin = wrapNestPlugin(GeminiPluginImpl);
export const GlmPlugin = wrapNestPlugin(GlmPluginImpl);
export const InkstoneAuthPlugin = wrapNestPlugin(InkstoneAuthPluginImpl);
export const KimiPlugin = wrapNestPlugin(KimiPluginImpl);
export const LobsteraiPlugin = wrapNestPlugin(LobsteraiPluginImpl);
export const LoomyPlugin = wrapNestPlugin(LoomyPluginImpl);
export const OpencodeFreePlugin = wrapNestPlugin(OpencodeFreePluginImpl);
export const PerplexityPlugin = wrapNestPlugin(PerplexityPluginImpl);
export const QoderCnPlugin = wrapNestPlugin(QoderCnPluginImpl);
export const QoderPlugin = wrapNestPlugin(QoderPluginImpl);
export const QwenAiPlugin = wrapNestPlugin(QwenAiPluginImpl);
export const QwenPlugin = wrapNestPlugin(QwenPluginImpl);
export const RaccoonPlugin = wrapNestPlugin(RaccoonPluginImpl);
export const TraeCnPlugin = wrapNestPlugin(TraeCnPluginImpl);
export const TraeGlobalPlugin = wrapNestPlugin(TraeGlobalPluginImpl);
export const ZaiPlugin = wrapNestPlugin(ZaiPluginImpl);
export const MiniMaxPlugin = wrapNestPlugin(MiniMaxPluginImpl);
