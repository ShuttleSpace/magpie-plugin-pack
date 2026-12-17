// 鹊楼的 10 个 MCP 工具（magpie tool 钩子：{name: {description, args, execute}}）。
//
// args 用完整 JSON Schema（host.js 的 argsSchema 原样放行，工具自查）；
// execute 返回字符串（原样）或对象（JSON 序列化）。
// 语义照 Agent HUD 的 messaging/tools.rs；list_quotas 是 v2.1 追加的额度工具
// （M-U2 已实现 Claude + Codex，协议照 agents crate 的 account 读取器）。
import { listSessions } from "./sessions.mjs";
import { listQuotas } from "./usage/index.mjs";
import { tokenUsage } from "./usage/tokens.mjs";
import { providerQuotas } from "./usage/provider-quotas.mjs";
import { recommendQuotas } from "./usage/recommendations.mjs";
import {
  readSettings,
  writeSettings,
  diagnoseSettingsPatch,
  proposeSettingsDraft,
  getSettingsDraft,
  HUD_MODES,
  POSITIONS,
  POLARITIES,
  CURRENCIES,
  THEMES,
} from "./settings.mjs";
import { createMessaging } from "./messaging.mjs";
import { getIntelSnapshot } from "./intel/index.mjs";
import { isBridgeTransportError } from "./deck-bridge.mjs";

const NO_ARGS = { type: "object", properties: {}, additionalProperties: false };

const UPDATE_HUD_SETTINGS_KEYS = [
  "enabled",
  "hudMode",
  "position",
  "theme",
  "opacity",
  "notch",
  "alwaysOnTop",
  "quotaPolarity",
  "currency",
  "privacyMode",
  "onlyActive",
  "showAllProviders",
];

export const AGENTS_TOOLS = {
  list_sessions: {
    description:
      "List the AI coding agent sessions on this computer that this plugin sees across magpie-supported agents (Claude Code, Codex, DeepSeek Harness, Antigravity, Gemini CLI, OpenCode, MiMo Code, Kilo Code, Qwen Code, CodeBuddy, WorkBuddy, WorkBuddy AI, Cline, Roo Code, Qoder, Qoder CN, ZCode, Kimi Code, OpenClaw, Pi, omp, Goose, Hermes, Droid, Copilot CLI, Devin): id, client, title, project folder, state/phase, source honesty metadata, reachable (Claude: plugin check-in within 20 s; Codex: queue delivery; others: read-only) and self. startFolders says where start_session can open a session for each client. Read-only.",
    args: NO_ARGS,
    execute: async () => JSON.stringify(await listSessions(), null, 2),
  },
  send_message: {
    description:
      "Send text to another agent session on this computer (an id from list_sessions). Supports Claude Code (plugin queue), Codex (app-server queue), and headless CLI delivery for OpenCode, MiMo Code, Gemini CLI, and Qwen Code. Returns at once with a message id and state queued/started, or refused with the reason; read the answer later with get_message. Pass reply_to with the id of a message you received to answer it.",
    args: {
      type: "object",
      properties: {
        to: { type: "string", description: "The recipient session's id from list_sessions; with reply_to it may be left out to answer the sender." },
        text: { type: "string", description: "What to send, whole." },
        reply_to: { type: "string", description: "The id of a message you received that this answers." },
      },
      required: ["text"],
      additionalProperties: false,
    },
    execute: async (args) => {
      const messaging = createMessaging();
      const rows = (await listSessions()).sessions;
      // MCP 参数是蛇形（reply_to），send 收驼峰（replyTo）。
      const out = await messaging.send(
        { to: args.to, text: args.text, replyTo: args.reply_to },
        { allSessions: rows },
      );
      return JSON.stringify(out, null, 2);
    },
  },
  start_session: {
    description:
      "Start a new session for Claude Code, Codex, OpenCode, MiMo Code, Gemini CLI, or Qwen Code with text as its first user prompt, and return the new session's id. The folder argument opens it in a project folder that exists on this computer; without one it starts in its own task folder. Returns a message id with state started; get_message gives the new session's id and its first answer.",
    args: {
      type: "object",
      properties: {
        client: { type: "string", description: "Which client to start: claude, codex, opencode, mimocode, gemini, or qwen." },
        folder: { type: "string", description: "Project folder to open the session in (optional)." },
        text: { type: "string", description: "The first prompt for the new session." },
        withoutFolder: { type: "boolean", description: "Start without a folder even when folder is given." },
      },
      required: ["client"],
      additionalProperties: false,
    },
    execute: async (args) => {
      const messaging = createMessaging();
      const listing = await listSessions();
      const out = await messaging.start(args, { allSessions: listing.sessions, startFolders: listing.startFolders });
      return JSON.stringify(out, null, 2);
    },
  },
  get_message: {
    description:
      "Read where a message you sent stands and, once its recipient's turn ended, that turn's last answer. state: queued (waiting for the recipient to take it), taken, started (the recipient is working on it), done (answer below), replied (the recipient answered with send_message), refused, expired, unknown. Read-only.",
    args: {
      type: "object",
      properties: {
        id: { type: "string", description: "The message id send_message returned." },
      },
      required: ["id"],
      additionalProperties: false,
    },
    execute: async (args) => {
      const messaging = createMessaging();
      return JSON.stringify(messaging.get(args.id), null, 2);
    },
  },
  list_quotas: {
    description:
      "Read usage quotas for both local coding agents (Claude Code, Codex) and all configured magpie providers (from ~/.config/magpie/quotas.json, including inkstone, gemini-code-assist, raccoon, loomy, qoder, etc.): plan limits, usage percentages, remaining balances, and reset times. Read-only.",
    args: NO_ARGS,
    execute: async () => JSON.stringify(await listQuotas(), null, 2),
  },
  get_usage_summary: {
    description:
      "Summarize local AI usage, estimated spend, cache hit rate & savings, gateway TTFT/error health, top providers/models, and smart quota recommendations for a time window (24h, 7d, 30d, or 90d). Read-only.",
    args: {
      type: "object",
      properties: {
        period: { type: "string", enum: ["24h", "7d", "30d", "90d"], description: "Time period to aggregate (default 24h)." },
      },
      additionalProperties: false,
    },
    execute: async (args = {}) => {
      const period = ["24h", "7d", "30d", "90d"].includes(args?.period) ? args.period : "24h";
      const usage = tokenUsage(period);
      const wide = providerQuotas();
      const recommendations = recommendQuotas({ providers: wide.providers });
      return JSON.stringify({
        period,
        source: usage.source,
        totals: usage.totals,
        cost: usage.cost,
        health: usage.health ?? null,
        byProvider: usage.byProvider ?? {},
        topModels: (usage.byModel ?? []).slice(0, 6),
        recommendations,
      }, null, 2);
    },
  },
  update_hud_settings: {
    description:
      "Read or update Magpie HUD (鹊楼) desktop HUD & cockpit settings: switch HUD mode (bar for standard screen, notch for notch screen), screen position, theme (auto, dark, light), opacity (0.25 to 1), quota polarity (remaining or used), currency (USD or CNY), privacy mode, or active-only filter. Pass draft=true to preview proposed changes in memory for 60s without overwriting settings.json until the user accepts in the HUD. Call with empty object to read current settings.",
    args: {
      type: "object",
      properties: {
        enabled: { type: "boolean", description: "Enable or disable the desktop HUD window." },
        hudMode: { type: "string", enum: HUD_MODES, description: "HUD layout mode: bar (standard screen) or notch (notch screen)." },
        position: { type: "string", enum: POSITIONS, description: "Screen anchor position." },
        theme: { type: "string", enum: THEMES, description: "Color theme." },
        opacity: { type: "number", minimum: 0.25, maximum: 1, description: "HUD glass background opacity (0.25 to 1)." },
        notch: { type: "boolean", description: "Flush top notch style in bar mode." },
        alwaysOnTop: { type: "boolean", description: "Keep desktop HUD above other windows." },
        quotaPolarity: { type: "string", enum: POLARITIES, description: "Show remaining (default) or used percentage." },
        currency: { type: "string", enum: CURRENCIES, description: "Display currency: USD or CNY." },
        privacyMode: { type: "boolean", description: "Blur sensitive costs, accounts, and paths." },
        onlyActive: { type: "boolean", description: "Show only active/waiting sessions." },
        showAllProviders: { type: "boolean", description: "Show all providers in quota view." },
        draft: { type: "boolean", description: "When true, stage changes as an in-memory preview draft (60s TTL) instead of overwriting saved settings." },
      },
      additionalProperties: false,
    },
    execute: async (args = {}) => {
      const raw = args && typeof args === "object" && !Array.isArray(args) ? args : {};
      const isDraft = raw.draft === true;
      const misreadings = [];
      if (raw.draft !== undefined && typeof raw.draft !== "boolean") {
        misreadings.push("draft must be true or false.");
      }
      const patchInput = {};
      for (const [k, v] of Object.entries(raw)) {
        if (k === "draft") continue;
        patchInput[k] = v;
      }
      const hasInput = Object.keys(patchInput).length > 0;
      if (!hasInput) {
        return JSON.stringify(
          {
            updated: false,
            draft: false,
            settings: readSettings(),
            activeDraft: getSettingsDraft(),
            misreadings,
          },
          null,
          2,
        );
      }

      const diag = diagnoseSettingsPatch(patchInput, { allowedKeys: UPDATE_HUD_SETTINGS_KEYS });
      const allMisreadings = [...misreadings, ...diag.misreadings];
      if (diag.changedKeys.length === 0) {
        return JSON.stringify(
          {
            updated: false,
            draft: false,
            settings: readSettings(),
            activeDraft: getSettingsDraft(),
            misreadings: allMisreadings,
          },
          null,
          2,
        );
      }

      if (isDraft) {
        const staged = proposeSettingsDraft(diag.validPatch, { source: "mcp", misreadings: allMisreadings });
        return JSON.stringify(
          {
            updated: false,
            draft: true,
            draftId: staged.id,
            expiresAt: staged.expiresAt,
            ttlMs: staged.ttlMs,
            changedKeys: staged.changedKeys,
            preview: staged.preview,
            settings: readSettings(),
            misreadings: allMisreadings,
          },
          null,
          2,
        );
      }

      const next = writeSettings(diag.validPatch);
      return JSON.stringify(
        {
          updated: true,
          draft: false,
          changedKeys: diag.changedKeys,
          settings: next,
          misreadings: allMisreadings,
        },
        null,
        2,
      );
    },
  },
  get_reset_radar: {
    description:
      "Read multi-source cross-verified AI quota reset announcements and vendor status across Antigravity (AGY), Codex, Claude, and Grok Bot (AIHOT + Si Reset consensus comparison + official Statuspage health), strictly separated from personal account limits. Read-only.",
    args: {
      type: "object",
      properties: {
        provider: {
          type: "string",
          enum: ["all", "antigravity", "codex", "claude", "grok"],
          description: "Filter by AI product provider (default all).",
        },
        refresh: { type: "boolean", description: "Bypass cache and probe all reset sources fresh." },
      },
      additionalProperties: false,
    },
    execute: async (args = {}) => {
      const settings = readSettings();
      const snap = await getIntelSnapshot({ settings, section: "resets", force: Boolean(args?.refresh) });
      const prov = args?.provider && args.provider !== "all" ? args.provider : null;
      const providers = (snap.resets?.providers ?? []).filter((p) => !prov || p.provider === prov);
      return JSON.stringify({
        at: snap.at,
        enabled: snap.enabled,
        offline: snap.offline,
        pendingCount: snap.resets?.pendingCount ?? 0,
        agreedCount: snap.resets?.agreedCount ?? 0,
        providers,
        providersHealth: (snap.providersHealth ?? []).filter((h) => ["aihot", "si-reset", "vendor-status"].includes(h.id)),
      }, null, 2);
    },
  },
  get_ai_briefing: {
    description:
      "Get curated AI news briefing from multiple resilient sources: AIHOT Top 10 hot topics & daily editorial report with automatic fallback to Hacker News AI stories and Hugging Face Daily Papers. Supports optional keyword filtering. Read-only.",
    args: {
      type: "object",
      properties: {
        section: {
          type: "string",
          enum: ["all", "hot", "daily", "hn", "hf"],
          description: "Which briefing feed to focus on (default all).",
        },
        query: { type: "string", description: "Optional case-insensitive keyword filter across titles and summaries." },
        refresh: { type: "boolean", description: "Bypass cache and fetch fresh intelligence feeds." },
      },
      additionalProperties: false,
    },
    execute: async (args = {}) => {
      const settings = readSettings();
      const snap = await getIntelSnapshot({ settings, section: "briefing", force: Boolean(args?.refresh) });
      const b = snap.briefing ?? {};
      const q = String(args?.query || "").trim().toLowerCase();
      const match = (item) => !q || `${item.title || ""} ${item.summary || ""} ${item.sources || ""}`.toLowerCase().includes(q);
      const sec = args?.section || "all";
      return JSON.stringify({
        at: snap.at,
        enabled: snap.enabled,
        fallbackActive: Boolean(b.fallbackActive),
        hotTopics: sec === "all" || sec === "hot" ? (b.hotTopics ?? []).filter(match) : undefined,
        daily: sec === "all" || sec === "daily" ? b.daily : undefined,
        hn: sec === "all" || sec === "hn" ? (b.hn ?? []).filter(match) : undefined,
        hf: sec === "all" || sec === "hf" ? (b.hf ?? []).filter(match) : undefined,
        providersHealth: (snap.providersHealth ?? []).filter((h) => ["aihot", "hn", "hf"].includes(h.id)),
      }, null, 2);
    },
  },
  get_free_token_deals: {
    description:
      "Discover currently available free LLM compute and quota deals: live OpenRouter :free models with context lengths, AIHOT recent free quota / reset-card promotions, and local configured Magpie provider balances. Read-only.",
    args: {
      type: "object",
      properties: {
        refresh: { type: "boolean", description: "Bypass cache and re-scan OpenRouter and deal feeds." },
      },
      additionalProperties: false,
    },
    execute: async (args = {}) => {
      const settings = readSettings();
      const snap = await getIntelSnapshot({ settings, section: "deals", force: Boolean(args?.refresh) });
      return JSON.stringify({
        at: snap.at,
        enabled: snap.enabled,
        ...(snap.deals ?? { freeCount: 0, freeModels: [], communityDeals: [], localChannels: [] }),
        providersHealth: (snap.providersHealth ?? []).filter((h) => ["openrouter", "aihot"].includes(h.id)),
      }, null, 2);
    },
  },
};

export function createAgentsTools({ deckBridge } = {}) {
  const bridged = {};
  for (const [name, spec] of Object.entries(AGENTS_TOOLS)) {
    bridged[name] = {
      description: spec.description,
      args: spec.args,
      execute: async (args = {}, ctx) => {
        if (!deckBridge || typeof deckBridge.invokeMcp !== "function") {
          return spec.execute(args, ctx);
        }
        try {
          const result = await deckBridge.invokeMcp(name, args ?? {});
          return JSON.stringify(result, null, 2);
        } catch (err) {
          if (!isBridgeTransportError(err)) {
            const payload = err?.payload && typeof err.payload === "object" ? err.payload : {};
            return JSON.stringify(
              {
                ok: false,
                statusCode: err.statusCode,
                code: err.code ?? "HTTP_CLIENT_ERROR",
                error: err.message,
                ...payload,
              },
              null,
              2,
            );
          }
          return spec.execute(args, ctx);
        }
      },
    };
  }
  return bridged;
}
