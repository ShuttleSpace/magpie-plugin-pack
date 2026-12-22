#!/usr/bin/env node
// 鹊巢 (magpie-nest) 27 渠道巡检与协议漂移探测工具（零依赖）。
//
// 用法：
//   node tools/smoke-channels.mjs                             # 默认 probe 模式：校验全部 27 渠道契约、登录态与风控态
//   node tools/smoke-channels.mjs --mode=live                 # 实号冒烟：对所有已登录渠道发最小推理请求，测延迟与协议漂移
//   node tools/smoke-channels.mjs --mode=live --channels=nest-chatgpt-web,nest-doubao,nest-perplexity
//   node tools/smoke-channels.mjs --mode=live --stream --report=smoke-report.md
//   node tools/smoke-channels.mjs --json
//
// 安全约束：只读 ~/.config/magpie/plugin-auth.json 与 ~/.magpie-agents/nest-health.json，
// 任何日志/报告/JSON 输出中绝不打印 token / cookie / access / refresh 等凭据内容。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as nest from "../index.mjs";

function readJsonSafe(path) {
  try {
    if (!path || !existsSync(path)) return null;
    const j = JSON.parse(readFileSync(path, "utf8"));
    return j && typeof j === "object" ? j : null;
  } catch {
    return null;
  }
}

function defaultAuthFile() {
  const home = process.env.MAGPIE_AGENTS_HOME || homedir();
  return process.env.MAGPIE_PLUGIN_AUTH_FILE || join(home, ".config", "magpie", "plugin-auth.json");
}

function defaultHealthFile() {
  const home = process.env.MAGPIE_AGENTS_HOME || homedir();
  return process.env.MAGPIE_NEST_HEALTH_FILE || join(home, ".magpie-agents", "nest-health.json");
}

/**
 * 为某个 providerId 找已保存的凭据条目（兼容多账号 `id#hash` 键），仅返回脱敏摘要与内部 cred 对象。
 */
function findCredentialsFor(authMap, providerId) {
  if (!authMap || typeof authMap !== "object") return [];
  const matches = [];
  for (const [key, val] of Object.entries(authMap)) {
    if (key === providerId || key.startsWith(`${providerId}#`)) {
      if (val && typeof val === "object") {
        const expires = Number(val.expires ?? val.expiresAt ?? 0) || 0;
        const expired = expires > 0 && expires < Date.now();
        matches.push({ key, cred: val, expires, expired });
      }
    }
  }
  return matches;
}

/**
 * 识别上游返回是否发生协议漂移（WAF/Cloudflare HTML、空正文、结构变更、鉴权失效等）。
 */
export function classifyLiveResponse({ status, headers, bodyText, isStream }) {
  const signInHeader = headers?.get?.("x-magpie-sign-in") || "";
  const ct = String(headers?.get?.("content-type") || "").toLowerCase();
  const trimmed = String(bodyText || "").trim();

  if (status === 401 || status === 403 || signInHeader === "expired") {
    return { status: "AUTH_EXPIRED", detail: `HTTP ${status}${signInHeader ? ` (${signInHeader})` : ""}` };
  }
  if (status === 429) {
    const retryAfter = headers?.get?.("retry-after") || "";
    return { status: "COOLDOWN", detail: `HTTP 429${retryAfter ? ` Retry-After=${retryAfter}s` : ""}` };
  }
  if (status >= 500 || status < 200 || status >= 400) {
    const snippet = trimmed.replace(/\s+/g, " ").slice(0, 120);
    return { status: "PROTOCOL_DRIFT", detail: `HTTP ${status}: ${snippet || "empty error"}` };
  }
  if (ct.includes("text/html") || /^<!doctype html|^<html/i.test(trimmed)) {
    return { status: "PROTOCOL_DRIFT", detail: "收到 HTML 挑战页（可能触发 WAF / Cloudflare）" };
  }
  if (!trimmed) {
    return { status: "PROTOCOL_DRIFT", detail: "HTTP 200 但响应体为空" };
  }

  if (isStream) {
    let text = "";
    let chunks = 0;
    for (const line of trimmed.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const j = JSON.parse(payload);
        chunks++;
        const delta = j?.choices?.[0]?.delta?.content ?? j?.choices?.[0]?.delta?.reasoning_content ?? "";
        if (typeof delta === "string") text += delta;
      } catch { /* ignore */ }
    }
    if (!chunks && !text) {
      return { status: "PROTOCOL_DRIFT", detail: "SSE 流无有效 data chunk" };
    }
    return { status: "PASS", detail: `${chunks} chunks: ${text.replace(/\s+/g, " ").slice(0, 48)}` };
  }

  try {
    const j = JSON.parse(trimmed);
    const content =
      j?.choices?.[0]?.message?.content ??
      j?.choices?.[0]?.message?.reasoning_content ??
      j?.candidates?.[0]?.content?.parts?.[0]?.text ??
      j?.content?.[0]?.text ??
      "";
    if (typeof content === "string" && content.trim()) {
      return { status: "PASS", detail: content.replace(/\s+/g, " ").trim().slice(0, 48) };
    }
    if (j?.error) {
      const msg = String(j.error.message || j.error).slice(0, 100);
      return { status: "PROTOCOL_DRIFT", detail: `HTTP 200 嵌业务错误: ${msg}` };
    }
    return { status: "PROTOCOL_DRIFT", detail: "JSON 响应缺少 assistant 文本字段" };
  } catch {
    return { status: "PROTOCOL_DRIFT", detail: `非 JSON 响应: ${trimmed.slice(0, 80)}` };
  }
}

/**
 * 对所有（或指定）渠道执行 probe / live 巡检。
 */
export async function inspectChannels({
  mode = "probe",
  channels = null,
  authFile = defaultAuthFile(),
  healthFile = defaultHealthFile(),
  timeoutMs = 25_000,
  stream = false,
  plugins = nest,
} = {}) {
  const filterSet = Array.isArray(channels) && channels.length
    ? new Set(channels.map((s) => String(s).trim().toLowerCase()).filter(Boolean))
    : null;
  const authMap = readJsonSafe(authFile) || {};
  const healthMap = readJsonSafe(healthFile) || {};
  const healthAccounts = healthMap.accounts || healthMap;

  const results = [];
  for (const [exportName, factory] of Object.entries(plugins)) {
    if (typeof factory !== "function" || exportName === "MagpieNestManagerPlugin") continue;
    const cfg = { provider: {} };
    let plugin;
    try {
      plugin = await factory({});
      if (typeof plugin?.config === "function") await plugin.config(cfg);
    } catch (err) {
      results.push({
        id: exportName,
        exportName,
        status: "CONTRACT_ERROR",
        models: 0,
        authStatus: "unknown",
        riskStatus: "unknown",
        latencyMs: null,
        detail: `插件初始化异常: ${err.message}`,
      });
      continue;
    }

    const providerId = plugin?.auth?.provider || plugin?.provider?.id || Object.keys(cfg.provider)[0] || exportName;
    if (filterSet && !filterSet.has(providerId.toLowerCase()) && !filterSet.has(providerId.replace(/^nest-/, "").toLowerCase())) continue;

    const providerCfg = cfg.provider[providerId] || {};
    const modelIds = Object.keys(providerCfg.models || {});
    const methods = Array.isArray(plugin?.auth?.methods) ? plugin.auth.methods.map((m) => m.type || m.label || "custom") : [];
    const creds = findCredentialsFor(authMap, providerId);
    const activeCred = creds.find((c) => !c.expired) || creds[0] || null;
    const authStatus = !creds.length ? "unsigned" : activeCred?.expired ? "expired" : "signed-in";

    // 查找 RiskGuard 冷却态
    const coolingEntry = Object.entries(healthAccounts || {}).find(
      ([k, v]) => (k === providerId || k.startsWith(`${providerId}:`)) && Number(v?.cooldownUntilMs || 0) > Date.now(),
    );
    const riskStatus = coolingEntry
      ? `cooldown(${Math.ceil((coolingEntry[1].cooldownUntilMs - Date.now()) / 1000)}s)`
      : "ok";

    const row = {
      id: providerId,
      name: providerCfg.name || providerId,
      exportName,
      models: modelIds.length,
      sampleModel: modelIds[0] || null,
      methods,
      accounts: creds.length,
      authStatus,
      riskStatus,
      status: "READY",
      latencyMs: null,
      detail: `${modelIds.length} 模型 · 登录方式: ${methods.join("/") || "none"}`,
    };

    if (!plugin?.auth?.loader || modelIds.length === 0) {
      row.status = "CONTRACT_WARN";
      row.detail = !plugin?.auth?.loader ? "缺少 auth.loader" : "静态模型目录为空";
    }

    if (mode === "live") {
      if (!activeCred) {
        row.status = "SKIPPED";
        row.detail = "未登录（跳过实号冒烟）";
      } else if (!plugin?.auth?.loader) {
        row.status = "CONTRACT_ERROR";
        row.detail = "缺少 auth.loader，无法执行实号请求";
      } else {
        const started = Date.now();
        try {
          const loaded = await plugin.auth.loader(async () => activeCred.cred, providerCfg);
          const customFetch = loaded?.fetch;
          if (typeof customFetch !== "function") {
            row.status = "SKIPPED";
            row.detail = "直连标准上游（无自定义 fetch 包装）";
          } else {
            const base = (loaded.baseURL || providerCfg.api || "https://example.invalid/v1").replace(/\/+$/, "");
            const url = base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
            const model = modelIds[0] || "default";
            const res = await customFetch(url, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                model,
                messages: [{ role: "user", content: "Reply with exactly OK." }],
                max_tokens: 16,
                stream,
              }),
              signal: AbortSignal.timeout(timeoutMs),
            });
            const bodyText = await res.text();
            row.latencyMs = Date.now() - started;
            const verdict = classifyLiveResponse({ status: res.status, headers: res.headers, bodyText, isStream: stream });
            row.status = verdict.status;
            row.detail = `${model} · ${verdict.detail}`;
          }
        } catch (err) {
          row.latencyMs = Date.now() - started;
          const msg = String(err?.message || err);
          row.status = /401|403|expired|sign-in/i.test(msg)
            ? "AUTH_EXPIRED"
            : /429|cooldown|rate/i.test(msg)
              ? "COOLDOWN"
              : "PROTOCOL_DRIFT";
          row.detail = msg.slice(0, 140);
        }
      }
    }

    results.push(row);
  }

  const summary = {
    mode,
    checkedAt: new Date().toISOString(),
    total: results.length,
    signedIn: results.filter((r) => r.authStatus === "signed-in").length,
    passed: results.filter((r) => r.status === "PASS" || r.status === "READY").length,
    drift: results.filter((r) => r.status === "PROTOCOL_DRIFT" || r.status === "CONTRACT_ERROR").length,
    authExpired: results.filter((r) => r.status === "AUTH_EXPIRED").length,
    cooldown: results.filter((r) => r.status === "COOLDOWN").length,
    skipped: results.filter((r) => r.status === "SKIPPED").length,
  };
  return { summary, results };
}

export function formatMarkdownReport({ summary, results }) {
  const lines = [
    `# magpie-nest 渠道巡检报告 (${summary.mode})`,
    "",
    `- 巡检时间：${summary.checkedAt}`,
    `- 渠道总数：${summary.total} · 已登录：${summary.signedIn} · 正常/通过：${summary.passed} · 协议漂移/异常：${summary.drift} · 鉴权过期：${summary.authExpired} · 冷却中：${summary.cooldown} · 跳过：${summary.skipped}`,
    "",
    "| 渠道 | 状态 | 登录态 | 风控 | 模型数 | 延迟 | 详情 |",
    "| :--- | :--- | :--- | :--- | ---: | ---: | :--- |",
  ];
  for (const r of results) {
    const lat = r.latencyMs != null ? `${r.latencyMs}ms` : "—";
    lines.push(`| \`${r.id}\` | ${r.status} | ${r.authStatus} | ${r.riskStatus} | ${r.models} | ${lat} | ${String(r.detail || "").replace(/\|/g, "\\|")} |`);
  }
  return lines.join("\n") + "\n";
}

function parseCliArgs(argv) {
  const opts = { mode: "probe", channels: null, json: false, stream: false, report: null, timeoutMs: 25_000 };
  for (const a of argv) {
    if (a.startsWith("--mode=")) opts.mode = a.slice(7);
    else if (a === "--live") opts.mode = "live";
    else if (a === "--probe") opts.mode = "probe";
    else if (a.startsWith("--channels=")) opts.channels = a.slice(11).split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--json") opts.json = true;
    else if (a === "--stream") opts.stream = true;
    else if (a.startsWith("--report=")) opts.report = a.slice(9);
    else if (a.startsWith("--timeout=")) opts.timeoutMs = Math.max(3000, Number(a.slice(10)) || 25_000);
  }
  return opts;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const opts = parseCliArgs(process.argv.slice(2));
  const out = await inspectChannels(opts);
  if (opts.report) {
    writeFileSync(opts.report, formatMarkdownReport(out), "utf8");
  }
  if (opts.json) {
    console.log(JSON.stringify(out, null, 2));
  } else {
    console.log(formatMarkdownReport(out));
  }
  if (out.summary.drift > 0) process.exit(1);
}
