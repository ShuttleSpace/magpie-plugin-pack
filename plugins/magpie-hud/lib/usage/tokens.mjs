// 令牌用量：从本机转录里统计各客户端 / 各时间桶的 token 消耗。
//
// 数据来源（各家字段不同，按实测形状解析，不猜）：
//   - DeepSeek Harness（~/.dsh/sessions/<项目>/<会话>/session.v4.jsonl.zstd）：
//     {type:"assistant/message", time, data:{usage:{inputTokens,outputTokens,
//     cacheReadTokens}}}——驼峰。
//   - Claude Code（~/.claude/projects/<项目>/<会话>.jsonl）：
//     {type:"assistant", timestamp, message:{model, usage:{input_tokens,
//     output_tokens, cache_read_input_tokens, cache_creation_input_tokens}}}——蛇形。
//   - Codex（~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl）：
//     {type:"event_msg", payload:{type:"token_count", info:{last_token_usage}}}。
//
// 为什么不是「每次请求全量扫」：本机 155 个 DSH 转录、124MB，zstd 解压单文件
// 1–34 秒（实测）。所以：
//   1. 只考虑 mtime 落在窗口内的文件（窗口外的文件不可能有窗口内的消息）；
//   2. 超过 MAX_BYTES 的单个文件跳过并计数（partial 里报出来，不假装完整）；
//   3. 每个文件的解析结果按 (mtimeMs, size) 落盘缓存，改过才重解；
//   4. 文件之间用 setImmediate 让出事件循环，别把页面服务卡死。
//
// 成本：本机没有可靠的每模型价格源（magpie 的目录不对外暴露单价），所以只报
// token，不编造金额。
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { readdir as readdirAsync, readFile as readFileAsync, stat as statAsync } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { homedir } from "node:os";
import { agentsRoot, atomicWriteJson } from "../delivery/claude.mjs";
import { ledgerFileSignature, ledgerRows, resetLedgerCache } from "./ledger.mjs";
import { costOf as snapshotCost, cacheSavedOf } from "./pricing.mjs";
import { hasZstd, zstdDecompress } from "../zstd.mjs";

const HOUR = 3_600_000;
const RESULT_TTL_MS = 15_000;
const CANDIDATES_TTL_MS = 25_000;
const TOKEN_CACHE_VERSION = 2; // v2: Codex total_token_usage 单调差分 + 模型 cacheRead 维度
// 单个转录超过这个（压缩后）就跳过：34 秒的解压换一次性统计不值，宁可报 partial。
const MAX_BYTES = Number(process.env.MAGPIE_HUD_TOKEN_MAX_BYTES || 2 * 1024 * 1024);

function isTestIsolated() {
  return Boolean(process.env.MAGPIE_AGENTS_HOME || process.env.MAGPIE_USAGE_JSONL || process.env.MAGPIE_AGENTS_TOKEN_CACHE);
}

export const PERIODS = { "24h": 24 * HOUR, "7d": 7 * 24 * HOUR, "30d": 30 * 24 * HOUR, "90d": 90 * 24 * HOUR };

function homeDir() {
  return process.env.MAGPIE_AGENTS_HOME || homedir();
}

function cachePath() {
  return process.env.MAGPIE_AGENTS_TOKEN_CACHE || join(agentsRoot(), "tokens-cache.json");
}

// ── 磁盘缓存：{version, files: {<path>: {mtimeMs, size, hours: {"<at>": [i,o,c]}}}}
let cache = null;
const pendingSaves = new Set();

function loadCache() {
  if (cache) return cache;
  try {
    const raw = JSON.parse(readFileSync(cachePath(), "utf8"));
    cache = raw && raw.version === TOKEN_CACHE_VERSION && raw.files ? raw : { version: TOKEN_CACHE_VERSION, files: {} };
  } catch {
    cache = { version: TOKEN_CACHE_VERSION, files: {} };
  }
  return cache;
}

function saveCache() {
  if (!cache) return;
  try { atomicWriteJson(cachePath(), cache); } catch { /* 写不动不影响读数 */ }
}

function readText(file) {
  const raw = readFileSync(file);
  if (!/\.zst|\.zstd$/.test(file)) return raw.toString("utf8");
  if (!hasZstd) return "";
  try { return new TextDecoder().decode(zstdDecompress(new Uint8Array(raw))); } catch { return ""; }
}

async function readTextAsync(file) {
  const raw = await readFileAsync(file);
  if (!/\.zst|\.zstd$/.test(file)) return raw.toString("utf8");
  if (!hasZstd) return "";
  try { return new TextDecoder().decode(zstdDecompress(new Uint8Array(raw))); } catch { return ""; }
}

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const bucketOf = (ms) => Math.floor(ms / HOUR) * HOUR;

// 统一客户端别名归一，防止网关账簿（如 deepseek / claude-code / agy）与本地转录（dsh / claude / antigravity）因名字不同被重复累加
function canonicalClientId(raw) {
  const s = String(raw || "unknown").toLowerCase().trim();
  if (s === "deepseek" || s === "deepseek-harness") return "dsh";
  if (s === "claude-code" || s === "claude_code") return "claude";
  if (s === "agy" || s === "antigravity-cli" || s === "antigravity-ide") return "antigravity";
  if (s === "gemini-cli") return "gemini";
  if (s === "qwen-code") return "qwen";
  if (s === "kimi-code") return "kimi";
  return s || "unknown";
}

// 一个文件里所有 token 事件按小时桶聚合：{"<bucketAt>": [in, out, cacheRead, {model: [in, out, cacheRead]}]}
function parseHoursText(text, client) {
  const hours = Object.create(null);
  const add = (at, i, o, c, model) => {
    if (!at) return;
    const k = String(bucketOf(at));
    const row = hours[k] ?? (hours[k] = [0, 0, 0, Object.create(null)]);
    row[0] += i; row[1] += o; row[2] += c;
    if (model) {
      const m = row[3][model] ?? (row[3][model] = [0, 0, 0]);
      m[0] += i; m[1] += o; m[2] = (m[2] || 0) + c;
    }
  };
  if (!text) return hours;
  // Codex total_token_usage 为会话累计值，缺失 last_token_usage 时必须按单调差值（delta）扣减，防成倍虚增
  let prevCodexTotal = null;
  for (const line of text.split("\n")) {
    if (!line) continue;
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    if (client === "dsh") {
      if (j?.type !== "assistant/message" || !j?.data?.usage) continue;
      const u = j.data.usage;
      add(num(j.time), num(u.inputTokens), num(u.outputTokens), num(u.cacheReadTokens), j.data?.model ?? null);
    } else if (client === "claude") {
      if (j?.type !== "assistant" || !j?.message?.usage) continue;
      const at = Date.parse(j.timestamp ?? "");
      if (!Number.isFinite(at)) continue;
      const u = j.message.usage;
      add(at, num(u.input_tokens) + num(u.cache_creation_input_tokens), num(u.output_tokens), num(u.cache_read_input_tokens), j.message?.model ?? null);
    } else if (client === "codex") {
      const at = Date.parse(j.timestamp ?? "");
      if (!Number.isFinite(at)) continue;
      if (j?.type === "token_usage_record") {
        const u = j.payload?.usage;
        if (!u) continue;
        add(at, num(u.input_tokens), num(u.output_tokens), num(u.cached_input_tokens) + num(u.cache_write_input_tokens), j.payload?.model ?? null);
      } else if (j?.type === "event_msg" && j.payload?.type === "token_count") {
        const info = j.payload?.info;
        if (!info || typeof info !== "object") continue;
        const lastU = info.last_token_usage;
        const totU = info.total_token_usage;
        if (lastU && typeof lastU === "object") {
          add(at, num(lastU.input_tokens), num(lastU.output_tokens), num(lastU.cached_input_tokens), info.model ?? null);
          if (totU && typeof totU === "object") {
            prevCodexTotal = {
              in: num(totU.input_tokens),
              out: num(totU.output_tokens),
              cache: num(totU.cached_input_tokens),
            };
          }
        } else if (totU && typeof totU === "object") {
          const curIn = num(totU.input_tokens);
          const curOut = num(totU.output_tokens);
          const curCache = num(totU.cached_input_tokens);
          const reset = prevCodexTotal && (curIn < prevCodexTotal.in || curOut < prevCodexTotal.out);
          const dIn = prevCodexTotal && !reset ? Math.max(0, curIn - prevCodexTotal.in) : curIn;
          const dOut = prevCodexTotal && !reset ? Math.max(0, curOut - prevCodexTotal.out) : curOut;
          const dCache = prevCodexTotal && !reset ? Math.max(0, curCache - prevCodexTotal.cache) : curCache;
          prevCodexTotal = { in: curIn, out: curOut, cache: curCache };
          if (dIn + dOut + dCache > 0) {
            add(at, dIn, dOut, dCache, info.model ?? null);
          }
        }
      }
    } else if (client === "antigravity") {
      if (j?.type !== "PLANNER_RESPONSE") continue;
      const at = Date.parse(j.created_at ?? j.timestamp ?? "") || num(j.time);
      if (!Number.isFinite(at) || at <= 0) continue;
      const inp = num(j.input_tokens);
      const out = num(j.output_tokens);
      const cache = num(j.cache_read_tokens);
      if (inp + out + cache <= 0) continue;
      add(at, inp, out, cache, j.model ?? null);
    } else if (client === "qwen" || client === "workbuddy" || client === "workbuddy-ai" || client === "codebuddy" || client === "kimi" || client === "openclaw" || client === "pi" || client === "droid") {
      // 通用 JSONL 转录 token 提取（兼容 Anthropic/OpenAI/Gemini 驼峰与蛇形 usage 字段）
      const u = j?.message?.usage ?? j?.usageMetadata ?? j?.usage ?? j?.data?.usage;
      if (!u || typeof u !== "object") continue;
      const at = num(j.time) || num(j.ts) || Date.parse(j.timestamp ?? j.createdAt ?? "") || 0;
      if (!Number.isFinite(at) || at <= 0) continue;
      const inp = num(u.input_tokens) || num(u.prompt_tokens) || num(u.inputTokens) || num(u.promptTokenCount);
      const out = num(u.output_tokens) || num(u.completion_tokens) || num(u.outputTokens) || num(u.candidatesTokenCount);
      const cache = num(u.cache_read_input_tokens) || num(u.cached_input_tokens) || num(u.cacheReadTokens) || num(u.cachedContentTokenCount);
      if (inp + out + cache <= 0) continue;
      const model = j?.message?.model ?? j?.model ?? j?.data?.model ?? null;
      add(at, inp, out, cache, model);
    }
  }
  return hours;
}

function hoursOf(file, client) {
  return parseHoursText(readText(file), client);
}

async function hoursOfAsync(file, client) {
  return parseHoursText(await readTextAsync(file), client);
}

// Gemini CLI 结构化 JSON 会话 token 提取（~/.gemini/tmp/<proj>/chats/session-*.json）
function parseGeminiJsonText(rawText) {
  const hours = Object.create(null);
  let j;
  try { j = JSON.parse(rawText); } catch { return hours; }
  const msgs = Array.isArray(j?.messages) ? j.messages : [];
  for (const m of msgs) {
    const t = m?.tokens ?? m?.usageMetadata ?? m?.usage;
    if (!t || typeof t !== "object") continue;
    const at = Date.parse(m.timestamp ?? j.lastUpdated ?? j.startTime ?? "");
    if (!Number.isFinite(at) || at <= 0) continue;
    const inp = num(t.input) || num(t.promptTokenCount) || num(t.input_tokens);
    const out = num(t.output) || num(t.candidatesTokenCount) || num(t.output_tokens);
    const cache = num(t.cached) || num(t.cachedContentTokenCount) || num(t.cache_read_input_tokens);
    if (inp + out + cache <= 0) continue;
    const k = String(bucketOf(at));
    const row = hours[k] ?? (hours[k] = [0, 0, 0, Object.create(null)]);
    row[0] += inp; row[1] += out; row[2] += cache;
    const model = m.model ?? j.model ?? null;
    if (model) {
      const mr = row[3][model] ?? (row[3][model] = [0, 0, 0]);
      mr[0] += inp; mr[1] += out; mr[2] = (mr[2] || 0) + cache;
    }
  }
  return hours;
}

function hoursOfGeminiJson(file) {
  try { return parseGeminiJsonText(readFileSync(file, "utf8")); } catch { return Object.create(null); }
}

async function hoursOfGeminiJsonAsync(file) {
  try { return parseGeminiJsonText(await readFileAsync(file, "utf8")); } catch { return Object.create(null); }
}

// DSH_HOME 指向的是 DSH 的家目录（里面才有 sessions/），不是 sessions 本身
function dshSessionsRoot() {
  const given = process.env.DSH_HOME;
  if (given && isAbsolute(given)) {
    const nested = join(given, "sessions");
    return existsSync(nested) || !existsSync(given) ? nested : given;
  }
  return join(homeDir(), ".dsh", "sessions");
}

function roots() {
  const home = homeDir();
  const geminiHome = process.env.GEMINI_CLI_HOME || join(home, ".gemini");
  return [
    ["dsh", dshSessionsRoot()],
    ["claude", process.env.CLAUDE_CONFIG_DIR || join(home, ".claude", "projects")],
    ["codex", process.env.CODEX_HOME || join(home, ".codex", "sessions")],
    ["antigravity", join(geminiHome, "antigravity", "brain")],
    ["antigravity", join(geminiHome, "antigravity-cli", "brain")],
    ["antigravity", join(geminiHome, "antigravity-ide", "brain")],
    ["qwen", join(home, ".qwen", "projects")],
    ["gemini", join(home, ".gemini", "tmp")],
    ["workbuddy", join(home, ".workbuddy", "projects")],
    ["workbuddy-ai", join(home, ".workbuddy-ai", "projects")],
    ["codebuddy", join(home, ".codebuddy", "projects")],
    ["kimi", join(home, ".kimi", "sessions")],
    ["openclaw", join(home, ".openclaw", "agents")],
    ["pi", join(home, ".pi", "agent", "sessions")],
    ["droid", join(home, ".factory", "sessions")],
  ];
}

// 窗口内可能有关的文件（mtime >= from），连同体积。
function candidates(fromMs) {
  const out = [];
  const walk = (dir, client, level) => {
    if (level > 6) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { walk(p, client, level + 1); continue; }
      // Antigravity 目录同时有 transcript.jsonl 与 transcript_full.jsonl，只读 transcript.jsonl 防重复翻倍
      if (client === "antigravity") {
        if (e.name !== "transcript.jsonl") continue;
      } else {
        const isGeminiJson = client === "gemini" && /^session-.*\.json$/i.test(e.name);
        const isJsonl = /\.jsonl(\.zst|\.zstd)?$/.test(e.name);
        if (!isJsonl && !isGeminiJson) continue;
      }
      let st;
      try { st = statSync(p); } catch { continue; }
      const isGeminiJson = client === "gemini" && /^session-.*\.json$/i.test(e.name);
      if (st.mtimeMs >= fromMs) out.push({ path: p, client, mtimeMs: st.mtimeMs, size: st.size, isGeminiJson });
    }
  };
  for (const [client, root] of roots()) if (existsSync(root)) walk(root, client, 0);
  // 按最新修改时间倒序排列，优先解析用户刚刚跑完的活跃会话
  out.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return out;
}

const inflight = new Set(); // 正在后台暖的 period
const results = new Map();   // `${period}:${scope}` -> { at, value }
const gatewayCache = new Map(); // period -> { sig, at, value }（基于账簿文件与价格快照签名，生产与隔离测试均安全命中）
let candCache = { at: 0, fromMs: 0, files: [] };
let candInflight = null;

async function refreshCandidatesAsync(fromMs) {
  if (candInflight) return candInflight;
  candInflight = (async () => {
    const out = [];
    let dirVisited = 0;
    const walk = async (dir, client, level) => {
      if (level > 6) return;
      let entries;
      try { entries = await readdirAsync(dir, { withFileTypes: true }); } catch { return; }
      if (++dirVisited % 40 === 0) await new Promise((r) => setImmediate(r));
      for (const e of entries) {
        const p = join(dir, e.name);
        if (e.isDirectory()) { await walk(p, client, level + 1); continue; }
        if (client === "antigravity") {
          if (e.name !== "transcript.jsonl") continue;
        } else {
          const isGeminiJson = client === "gemini" && /^session-.*\.json$/i.test(e.name);
          const isJsonl = /\.jsonl(\.zst|\.zstd)?$/.test(e.name);
          if (!isJsonl && !isGeminiJson) continue;
        }
        let st;
        try { st = await statAsync(p); } catch { continue; }
        const isGeminiJson = client === "gemini" && /^session-.*\.json$/i.test(e.name);
        if (st.mtimeMs >= fromMs) out.push({ path: p, client, mtimeMs: st.mtimeMs, size: st.size, isGeminiJson });
      }
    };
    for (const [client, root] of roots()) {
      if (existsSync(root)) await walk(root, client, 0);
    }
    out.sort((a, b) => b.mtimeMs - a.mtimeMs);
    candCache = { at: Date.now(), fromMs, files: out };
    results.clear();
    return out;
  })().finally(() => {
    candInflight = null;
  });
  return candInflight;
}

function inferClientFromPath(filePath) {
  if (/antigravity/i.test(filePath)) return "antigravity";
  if (/\.claude[\\/]/i.test(filePath)) return "claude";
  if (/\.codex[\\/]/i.test(filePath)) return "codex";
  if (/\.dsh[\\/]/i.test(filePath)) return "dsh";
  if (/\.qwen[\\/]/i.test(filePath)) return "qwen";
  if (/\.gemini[\\/]tmp/i.test(filePath)) return "gemini";
  if (/\.workbuddy-ai/i.test(filePath)) return "workbuddy-ai";
  if (/\.workbuddy/i.test(filePath)) return "workbuddy";
  if (/\.codebuddy/i.test(filePath)) return "codebuddy";
  if (/\.kimi/i.test(filePath)) return "kimi";
  if (/\.openclaw/i.test(filePath)) return "openclaw";
  if (/\.pi[\\/]/i.test(filePath)) return "pi";
  if (/\.factory/i.test(filePath)) return "droid";
  return null;
}

function getCandidatesFast(fromMs) {
  if (isTestIsolated()) return candidates(fromMs);
  const fresh = candCache.files.length > 0 && candCache.fromMs <= fromMs && (Date.now() - candCache.at) < CANDIDATES_TTL_MS;
  if (fresh) {
    return candCache.files.filter((f) => f.mtimeMs >= fromMs);
  }
  // 异步后台扫盘，永不阻塞 HTTP 请求线程
  const minFrom = Math.min(fromMs, Date.now() - PERIODS["90d"]);
  refreshCandidatesAsync(minFrom).catch(() => {});
  if (candCache.files.length > 0) {
    return candCache.files.filter((f) => f.mtimeMs >= fromMs);
  }
  // 冷启动兜底：先从落盘 tokens-cache.json 取窗口内已知活跃文件，实现首屏 <10ms 即出数
  const cachedEntries = [];
  for (const [p, v] of Object.entries(loadCache().files || {})) {
    if (!v || !(v.mtimeMs >= fromMs)) continue;
    const client = v.client || inferClientFromPath(p);
    if (!client) continue;
    cachedEntries.push({ path: p, client, mtimeMs: v.mtimeMs, size: v.size || 0, isGeminiJson: /session-.*\.json$/i.test(p) });
  }
  cachedEntries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return cachedEntries;
}

function peakHourOf(buckets) {
  let best = { at: null, total: 0 };
  for (const b of buckets ?? []) {
    const t = (b?.in ?? 0) + (b?.out ?? 0);
    if (t > best.total) best = { at: b.at ?? null, total: t };
  }
  return best.at != null ? best : null;
}

function aggregate(period, files) {
  const span = PERIODS[period] ?? PERIODS["24h"];
  const now = Date.now();
  const from = now - span;
  const bucketMs = period === "24h" ? HOUR : period === "7d" ? 6 * HOUR : 24 * HOUR;
  const buckets = new Map();
  const byClient = Object.create(null);
  const byClientBucket = new Map(); // `${client}|${b}` -> { client, at, in, out, cacheRead, total }
  const byModel = new Map();
  const totals = { in: 0, out: 0, cacheRead: 0, total: 0, events: 0 };
  const fromBucket = Math.floor(from / bucketMs) * bucketMs;
  let latestSample = null;

  for (const f of files) {
    if (!f.hours) continue;
    const cid = canonicalClientId(f.client);
    for (const [k, [i, o, c, models]] of Object.entries(f.hours)) {
      const at = Number(k);
      if (!(at >= fromBucket - bucketMs && at <= now)) continue;
      const b = Math.floor(at / bucketMs) * bucketMs;
      if (!buckets.has(b)) buckets.set(b, { at: b, in: 0, out: 0, cacheRead: 0 });
      const row = buckets.get(b);
      row.in += i; row.out += o; row.cacheRead += c;

      const cbKey = `${cid}|${b}`;
      let cb = byClientBucket.get(cbKey);
      if (!cb) {
        cb = { client: cid, at: b, in: 0, out: 0, cacheRead: 0, total: 0 };
        byClientBucket.set(cbKey, cb);
      }
      cb.in += i; cb.out += o; cb.cacheRead += c; cb.total += i + o;

      const cl = byClient[cid] ?? (byClient[cid] = { in: 0, out: 0, cacheRead: 0, total: 0, events: 0 });
      cl.in += i; cl.out += o; cl.cacheRead += c; cl.total += i + o; cl.events++;

      const sampleAt = Math.max(at, f.mtimeMs || 0);
      if (!latestSample || sampleAt > latestSample.at) {
        const firstModel = Object.keys(models ?? {})[0] ?? null;
        latestSample = { at: sampleAt, client: cid, model: firstModel, in: i, out: o, cacheRead: c, source: "local" };
      }

      for (const [model, io] of Object.entries(models ?? {})) {
        const m = byModel.get(model) ?? (byModel.set(model, { model, client: cid, in: 0, out: 0, cacheRead: 0 }), byModel.get(model));
        m.in += io[0] || 0;
        m.out += io[1] || 0;
        m.cacheRead += io[2] || 0;
      }
      totals.in += i; totals.out += o; totals.cacheRead += c; totals.total += i + o; totals.events++;
    }
  }

  const cacheDenom = totals.in + totals.cacheRead;
  totals.cacheHitRate = cacheDenom > 0 ? totals.cacheRead / cacheDenom : null;

  const list = [];
  for (let at = fromBucket; at <= now; at += bucketMs) list.push(buckets.get(at) ?? { at, in: 0, out: 0, cacheRead: 0 });
  const peakHour = peakHourOf(list);
  totals.peakHour = peakHour;

  return {
    period,
    from,
    to: now,
    bucketMs,
    buckets: list,
    peakHour,
    byClient,
    _byClientBucket: byClientBucket,
    _latestSample: latestSample,
    byModel: [...byModel.values()].sort((a, b) => (b.in + b.out) - (a.in + a.out)).slice(0, 12),
    totals,
  };
}

// 从 magpie 的请求账簿聚合：快（纯 JSONL）、准（上游回报的 token）、能算钱。
// 只覆盖经 magpie 的流量；调用方用 rows.length 判断要不要回落到转录。
function percentile(sorted, p) {
  if (!sorted.length) return null;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return Math.round(sorted[idx]);
}

function dayKey(ms) {
  const d = new Date(ms);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function fromLedger(period) {
  const span = PERIODS[period] ?? PERIODS["24h"];
  const now = Date.now();
  const from = now - span;
  const { rows, priced, unpriced, unpricedModels, path } = ledgerRows(from);
  const bucketMs = period === "24h" ? HOUR : period === "7d" ? 6 * HOUR : 24 * HOUR;
  const fromBucket = Math.floor(from / bucketMs) * bucketMs;

  const buckets = new Map();
  const dailyMap = new Map();
  const byClient = Object.create(null);
  const byClientBucket = new Map();
  const byModel = new Map();
  const byProvider = Object.create(null);
  const providerTtft = new Map();
  const totals = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, total: 0, events: 0 };
  let latestSample = null;
  let cost = 0;
  let cacheSavedUsd = 0;
  let internal = 0;
  const ttfts = [];
  let msSum = 0;
  let msCount = 0;
  let statusCount = 0;
  let errorCount = 0;
  // 三档质量各自一个桶：将来接上带金额的源，面板就能把「上游的账」与
  // 「本地按快照折算」分栏显示，不相加（§4.3）。
  const costQuality = { exact: 0, backfilled: 0, approximate: 0, unknown: 0 };

  for (const r of rows) {
    // magpie 内部维护调用（压缩、masking、memory 蒸馏等）不混入用户编码 Engine 消耗统计
    if (r.agent === "magpie" || r.agent === "memory") { internal++; continue; }
    const b = Math.floor(r.at / bucketMs) * bucketMs;
    if (!buckets.has(b)) buckets.set(b, { at: b, in: 0, out: 0, cacheRead: 0 });
    const row = buckets.get(b);
    row.in += r.in; row.out += r.out; row.cacheRead += r.cacheRead;

    const dk = dayKey(r.at);
    const drow = dailyMap.get(dk) ?? (dailyMap.set(dk, { day: dk, in: 0, out: 0, cacheRead: 0, total: 0, cost: 0, requests: 0 }), dailyMap.get(dk));
    drow.in += r.in; drow.out += r.out; drow.cacheRead += r.cacheRead; drow.total += r.in + r.out; drow.requests++;
    if (r.cost != null) drow.cost += r.cost;

    const agentKey = canonicalClientId(r.agent);
    const cl = byClient[agentKey] ?? (byClient[agentKey] = { in: 0, out: 0, cacheRead: 0, cacheWrite: 0, total: 0, cost: 0, requests: 0 });
    cl.in += r.in; cl.out += r.out; cl.cacheRead += r.cacheRead; cl.cacheWrite += r.cacheWrite ?? 0; cl.total += r.in + r.out; cl.requests++;
    if (r.cost != null) cl.cost += r.cost;

    const cbKey = `${agentKey}|${b}`;
    let cb = byClientBucket.get(cbKey);
    if (!cb) {
      cb = { client: agentKey, at: b, in: 0, out: 0, cacheRead: 0, total: 0 };
      byClientBucket.set(cbKey, cb);
    }
    cb.in += r.in; cb.out += r.out; cb.cacheRead += r.cacheRead; cb.total += r.in + r.out;
    if (!latestSample || r.at > latestSample.at) {
      latestSample = { at: r.at, client: agentKey, provider: r.provider, model: r.model, in: r.in, out: r.out, cacheRead: r.cacheRead, cost: r.cost, source: "ledger" };
    }

    const key = r.model;
    const m = byModel.get(key) ?? (byModel.set(key, { model: key, client: agentKey, provider: r.provider, in: 0, out: 0, cacheRead: 0, cost: 0, requests: 0 }), byModel.get(key));
    m.in += r.in; m.out += r.out; m.cacheRead += r.cacheRead; m.requests++;
    if (r.cost != null) m.cost += r.cost;

    const pk = r.provider || "unknown";
    const pv = byProvider[pk] ?? (byProvider[pk] = { provider: pk, in: 0, out: 0, cacheRead: 0, cacheWrite: 0, total: 0, requests: 0, cost: 0, errors: 0, statusSamples: 0 });
    pv.in += r.in; pv.out += r.out; pv.cacheRead += r.cacheRead; pv.cacheWrite += r.cacheWrite ?? 0; pv.total += r.in + r.out; pv.requests++;
    if (r.cost != null) pv.cost += r.cost;
    if (r.status != null) {
      statusCount++;
      pv.statusSamples++;
      if (r.status >= 400) { errorCount++; pv.errors++; }
    }
    if (r.ttftMs != null && r.ttftMs > 0) {
      ttfts.push(r.ttftMs);
      let arr = providerTtft.get(pk);
      if (!arr) providerTtft.set(pk, (arr = []));
      arr.push(r.ttftMs);
    }
    if (r.ms != null && r.ms > 0) { msSum += r.ms; msCount++; }

    totals.in += r.in; totals.out += r.out; totals.cacheRead += r.cacheRead; totals.cacheWrite += r.cacheWrite ?? 0;
    totals.total += r.in + r.out; totals.events++;
    if (r.cost != null) cost += r.cost;
    if (r.cacheSavedUsd > 0) cacheSavedUsd += r.cacheSavedUsd;
    if (r.costQuality in costQuality) costQuality[r.costQuality]++;
  }

  for (const [pk, pv] of Object.entries(byProvider)) {
    const arr = providerTtft.get(pk) ?? [];
    pv.avgTtftMs = arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : null;
    pv.errorRate = pv.statusSamples > 0 ? pv.errors / pv.statusSamples : null;
    const denom = pv.in + pv.cacheRead;
    pv.cacheHitRate = denom > 0 ? pv.cacheRead / denom : null;
    delete pv.statusSamples;
  }

  ttfts.sort((a, b) => a - b);
  const cacheDenom = totals.in + totals.cacheRead;
  totals.cacheHitRate = cacheDenom > 0 ? totals.cacheRead / cacheDenom : null;

  const list = [];
  for (let at = fromBucket; at <= now; at += bucketMs) list.push(buckets.get(at) ?? { at, in: 0, out: 0, cacheRead: 0 });
  const peakHour = peakHourOf(list);
  totals.peakHour = peakHour;

  return {
    period, from, to: now, bucketMs,
    buckets: list,
    peakHour,
    daily: [...dailyMap.values()].sort((a, b) => a.day.localeCompare(b.day)),
    byClient,
    _byClientBucket: byClientBucket,
    _latestSample: latestSample,
    byModel: [...byModel.values()].sort((a, b) => b.in + b.out - (a.in + a.out)).slice(0, 12),
    totals,
    byProvider,
    health: {
      requests: totals.events,
      errors: errorCount,
      errorRate: statusCount > 0 ? errorCount / statusCount : null,
      avgTtftMs: ttfts.length ? Math.round(ttfts.reduce((a, b) => a + b, 0) / ttfts.length) : null,
      p95TtftMs: percentile(ttfts, 0.95),
      avgMs: msCount > 0 ? Math.round(msSum / msCount) : null,
    },
    internal,
    source: "ledger",
    ledger: path,
    scanning: false,
    parsed: rows.length,
    total: rows.length,
    skipped: 0,
    cost: {
      usd: cost,
      cacheSavedUsd,
      priced,
      unpriced,
      unpricedModels,
      currency: "USD",
      quality: costQuality,
      basis: "价格快照（按事件时刻生效）；models.dev 每百万 token 单价",
    },
  };
}

/**
 * 统一全 Engine + Magpie 网关双口径 Token 计量：
 *   - scope="all"（默认）：全本机总计（Magpie 网关账簿 + 本地各 Engine 转录去重混合）；
 *   - scope="gateway"：严格 100% 对齐 ~/.config/magpie/usage.jsonl 网关账簿口径；
 *   - scope="local"：仅本地直连各 Engine 转录（Antigravity / Claude / Codex / DSH / OpenCode / Qwen / Gemini 等）。
 *   - 所有请求走 15s 内存快照 + 后台 fs/promises 扫盘，响应 <10ms 零卡顿。
 */
export function tokenUsage(period = "24h", options = {}) {
  const scope = options?.scope === "gateway" || options?.scope === "local" ? options.scope : "all";
  const cacheKey = `${period}:${scope}`;
  if (!isTestIsolated()) {
    const memo = results.get(cacheKey);
    const ttl = memo?.value?.scanning ? 3_000 : RESULT_TTL_MS;
    if (memo && Date.now() - memo.at < ttl) {
      return memo.value;
    }
  }

  let gwSig = null;
  if (scope === "gateway") {
    gwSig = ledgerFileSignature();
    const gwHit = gatewayCache.get(period);
    if (gwHit && gwHit.sig === gwSig && Date.now() - gwHit.at < RESULT_TTL_MS) {
      return gwHit.value;
    }
  }

  const viaLedger = fromLedger(period);
  const { _byClientBucket: _dropLB, _latestSample: ledSampleTop, ...publicLedger } = viaLedger;
  if (scope === "gateway") {
    const nowAt = Date.now();
    const gwOut = {
      ...publicLedger,
      scope: "gateway",
      source: "ledger",
      dualScope: {
        gateway: {
          total: publicLedger.totals.total,
          events: publicLedger.totals.events,
          usd: publicLedger.cost?.usd ?? 0,
          avgTtftMs: publicLedger.health?.avgTtftMs ?? null,
          errorRate: publicLedger.health?.errorRate ?? null,
        },
        local: null,
      },
      reconciliation: {
        syncedAt: nowAt,
        gatewayTokens: publicLedger.totals.total,
        localTokens: 0,
        addedLocalTokens: 0,
        overlapDedupedTokens: 0,
        perClient: Object.entries(publicLedger.byClient).map(([client, v]) => ({
          client,
          gateway: v.total,
          local: 0,
          added: 0,
          overlap: 0,
          source: "ledger",
        })),
        latestLedgerSample: ledSampleTop ?? null,
        latestLocalSample: null,
      },
      sources: {
        mode: "gateway",
        ledgerTokens: publicLedger.totals.total,
        localTokens: 0,
        enginesCovered: Object.keys(publicLedger.byClient),
      },
    };
    gatewayCache.set(period, { sig: gwSig ?? ledgerFileSignature(), at: nowAt, value: gwOut });
    if (!isTestIsolated()) results.set(cacheKey, { at: nowAt, value: gwOut });
    return gwOut;
  }

  const viaTranscripts = fromTranscripts(period);
  const { _byClientBucket: _dropTB, _latestSample: locSampleTop, ...publicTranscripts } = viaTranscripts;
  if (scope === "local") {
    const localOut = {
      ...publicTranscripts,
      scope: "local",
      source: "transcripts",
      dualScope: {
        gateway: publicLedger.ledger
          ? {
              total: publicLedger.totals.total,
              events: publicLedger.totals.events,
              usd: publicLedger.cost?.usd ?? 0,
              avgTtftMs: publicLedger.health?.avgTtftMs ?? null,
              errorRate: publicLedger.health?.errorRate ?? null,
            }
          : null,
        local: { total: publicTranscripts.totals.total, events: publicTranscripts.totals.events },
      },
      reconciliation: {
        syncedAt: Date.now(),
        gatewayTokens: publicLedger.totals.total,
        localTokens: publicTranscripts.totals.total,
        addedLocalTokens: publicTranscripts.totals.total,
        overlapDedupedTokens: 0,
        perClient: Object.entries(publicTranscripts.byClient).map(([client, v]) => ({
          client,
          gateway: 0,
          local: v.total,
          added: v.total,
          overlap: 0,
          source: "local",
        })),
        latestLedgerSample: ledSampleTop ?? null,
        latestLocalSample: locSampleTop ?? null,
      },
      sources: {
        mode: "local",
        ledgerTokens: 0,
        localTokens: publicTranscripts.totals.total,
        enginesCovered: Object.keys(publicTranscripts.byClient),
      },
    };
    if (!isTestIsolated()) results.set(cacheKey, { at: Date.now(), value: localOut });
    return localOut;
  }

  const hasLedger = Boolean(publicLedger.ledger && publicLedger.totals.events > 0);
  const hasLocal = publicTranscripts.totals.total > 0;
  const dualScope = {
    gateway: {
      total: publicLedger.totals.total,
      events: publicLedger.totals.events,
      usd: publicLedger.cost?.usd ?? 0,
      avgTtftMs: publicLedger.health?.avgTtftMs ?? null,
      errorRate: publicLedger.health?.errorRate ?? null,
    },
    local: {
      total: publicTranscripts.totals.total,
      events: publicTranscripts.totals.events,
    },
  };

  if (!hasLedger) {
    const out = {
      ...publicTranscripts,
      scope: "all",
      source: "transcripts",
      dualScope,
      reconciliation: {
        syncedAt: Date.now(),
        gatewayTokens: 0,
        localTokens: publicTranscripts.totals.total,
        addedLocalTokens: publicTranscripts.totals.total,
        overlapDedupedTokens: 0,
        perClient: Object.entries(publicTranscripts.byClient).map(([client, v]) => ({
          client,
          gateway: 0,
          local: v.total,
          added: v.total,
          overlap: 0,
          source: "local",
        })),
        latestLedgerSample: null,
        latestLocalSample: locSampleTop ?? null,
      },
      sources: {
        mode: "transcripts",
        ledgerTokens: 0,
        localTokens: publicTranscripts.totals.total,
        enginesCovered: Object.keys(publicTranscripts.byClient),
      },
    };
    if (!isTestIsolated()) results.set(cacheKey, { at: Date.now(), value: out });
    return out;
  }
  if (!hasLocal) {
    const out = {
      ...publicLedger,
      scope: "all",
      dualScope,
      reconciliation: {
        syncedAt: Date.now(),
        gatewayTokens: publicLedger.totals.total,
        localTokens: 0,
        addedLocalTokens: 0,
        overlapDedupedTokens: 0,
        perClient: Object.entries(publicLedger.byClient).map(([client, v]) => ({
          client,
          gateway: v.total,
          local: 0,
          added: 0,
          overlap: 0,
          source: "ledger",
        })),
        latestLedgerSample: ledSampleTop ?? null,
        latestLocalSample: null,
      },
      sources: {
        mode: "ledger",
        ledgerTokens: publicLedger.totals.total,
        localTokens: 0,
        enginesCovered: Object.keys(publicLedger.byClient),
      },
    };
    if (!isTestIsolated()) results.set(cacheKey, { at: Date.now(), value: out });
    return out;
  }

  // 混合合并：按 (client, bucket) 精细时间桶去重对齐，杜绝整客户端粗阈值误差与缓存省钱口径撕裂
  const { _byClientBucket: ledCB, _latestSample: ledSample, ...cleanLedger } = viaLedger;
  const { _byClientBucket: locCB, _latestSample: locSample } = viaTranscripts;
  const byClient = {};
  for (const [k, v] of Object.entries(cleanLedger.byClient)) {
    byClient[k] = { ...v, source: "ledger" };
  }
  const byModelMap = new Map(cleanLedger.byModel.map((m) => [m.model, { ...m }]));
  const totals = { ...cleanLedger.totals };
  const bucketMap = new Map(cleanLedger.buckets.map((b) => [b.at, { ...b }]));
  let addedLocalTokens = 0;
  let overlapDedupedTokens = 0;
  let extraUsd = 0;
  let extraSavedUsd = 0;
  const perClientRecon = [];

  const allClients = new Set([...Object.keys(byClient), ...Object.keys(viaTranscripts.byClient)]);
  for (const cid of allClients) {
    const ledCl = byClient[cid] ?? null;
    const localCl = viaTranscripts.byClient[cid] ?? null;
    if (!localCl) {
      perClientRecon.push({
        client: cid,
        gateway: ledCl.total,
        local: 0,
        added: 0,
        overlap: 0,
        source: "ledger",
      });
      continue;
    }

    let cAddIn = 0;
    let cAddOut = 0;
    let cAddCache = 0;
    let cOverlap = 0;

    if (!ledCl) {
      // 该客户端完全未走网关：全量按各自真实时间桶补齐
      for (const cb of locCB?.values() ?? []) {
        if (cb.client !== cid) continue;
        cAddIn += cb.in;
        cAddOut += cb.out;
        cAddCache += cb.cacheRead;
        const bRow = bucketMap.get(cb.at);
        if (bRow) {
          bRow.in += cb.in;
          bRow.out += cb.out;
          bRow.cacheRead += cb.cacheRead;
        }
      }
      if (cAddIn + cAddOut === 0 && localCl.total > 0) {
        cAddIn = localCl.in;
        cAddOut = localCl.out;
        cAddCache = localCl.cacheRead;
      }
      const dTot = cAddIn + cAddOut;
      byClient[cid] = {
        in: cAddIn,
        out: cAddOut,
        cacheRead: cAddCache,
        total: dTot,
        cost: 0,
        requests: localCl.events || 0,
        events: localCl.events || 0,
        source: "local",
      };
      totals.in += cAddIn;
      totals.out += cAddOut;
      totals.cacheRead += cAddCache;
      totals.total += dTot;
      totals.events += localCl.events || 0;
      addedLocalTokens += dTot;
      perClientRecon.push({
        client: cid,
        gateway: 0,
        local: localCl.total,
        added: dTot,
        overlap: 0,
        source: "local",
      });
    } else {
      // 该客户端既有走网关也有直连：按小时/时间桶逐桶去重补差（超出 5% 且 >= 50 token 才计入直连增量）
      for (const cb of locCB?.values() ?? []) {
        if (cb.client !== cid) continue;
        const lb = ledCB?.get(`${cid}|${cb.at}`);
        const ledIn = lb?.in ?? 0;
        const ledOut = lb?.out ?? 0;
        const ledCache = lb?.cacheRead ?? 0;
        const ledTot = ledIn + ledOut;
        const rawDiffIn = Math.max(0, cb.in - ledIn);
        const rawDiffOut = Math.max(0, cb.out - ledOut);
        const rawDiffCache = Math.max(0, cb.cacheRead - ledCache);
        const rawDiffTot = rawDiffIn + rawDiffOut;
        const significant = !lb || (cb.total > ledTot * 1.05 && rawDiffTot >= 50);
        if (significant && rawDiffTot > 0) {
          cAddIn += rawDiffIn;
          cAddOut += rawDiffOut;
          cAddCache += rawDiffCache;
          cOverlap += Math.min(cb.total, ledTot);
          const bRow = bucketMap.get(cb.at);
          if (bRow) {
            bRow.in += rawDiffIn;
            bRow.out += rawDiffOut;
            bRow.cacheRead += rawDiffCache;
          }
        } else {
          cOverlap += Math.min(cb.total, ledTot || cb.total);
        }
      }
      const dTot = cAddIn + cAddOut;
      overlapDedupedTokens += cOverlap;
      if (dTot > 0) {
        byClient[cid] = {
          ...ledCl,
          in: ledCl.in + cAddIn,
          out: ledCl.out + cAddOut,
          cacheRead: ledCl.cacheRead + cAddCache,
          total: ledCl.total + dTot,
          source: "hybrid",
        };
        totals.in += cAddIn;
        totals.out += cAddOut;
        totals.cacheRead += cAddCache;
        totals.total += dTot;
        addedLocalTokens += dTot;
      }
      perClientRecon.push({
        client: cid,
        gateway: ledCl.total,
        local: localCl.total,
        added: dTot,
        overlap: cOverlap,
        source: dTot > 0 ? "hybrid" : "ledger",
      });
    }
  }

  // 补充本地转录模型明细、标价估算与缓存省钱估算（保持费用与缓存省钱口径一致）
  const now = Date.now();
  for (const m of viaTranscripts.byModel ?? []) {
    if (!byModelMap.has(m.model)) {
      const cacheRead = m.cacheRead ?? 0;
      const est = snapshotCost({ model: m.model, in: m.in, out: m.out, cacheRead }, now);
      const usd = est?.usd ?? 0;
      const saved = cacheRead > 0 ? cacheSavedOf({ model: m.model, cacheRead }, now) : 0;
      if (usd > 0) extraUsd += usd;
      if (saved > 0) extraSavedUsd += saved;
      if (byClient[m.client] && byClient[m.client].source === "local" && usd > 0) {
        byClient[m.client].cost = (byClient[m.client].cost || 0) + usd;
      }
      byModelMap.set(m.model, {
        model: m.model,
        client: m.client,
        provider: "direct",
        in: m.in,
        out: m.out,
        cacheRead,
        cost: usd,
        requests: 0,
      });
    }
  }

  const cacheDenom = totals.in + totals.cacheRead;
  totals.cacheHitRate = cacheDenom > 0 ? totals.cacheRead / cacheDenom : null;

  const buckets = cleanLedger.buckets.map((b) => bucketMap.get(b.at) ?? b);
  const peakHour = peakHourOf(buckets);
  totals.peakHour = peakHour;

  const reconciliation = {
    syncedAt: now,
    gatewayTokens: cleanLedger.totals.total,
    localTokens: viaTranscripts.totals.total,
    addedLocalTokens,
    overlapDedupedTokens,
    perClient: perClientRecon.sort((a, b) => (b.gateway + b.added) - (a.gateway + a.added)),
    latestLedgerSample: ledSample ?? null,
    latestLocalSample: locSample ?? null,
  };

  const merged = {
    ...cleanLedger,
    scope: "all",
    source: addedLocalTokens > 0 ? "hybrid" : "ledger",
    buckets,
    peakHour,
    dualScope,
    reconciliation,
    byClient,
    byModel: [...byModelMap.values()].sort((a, b) => (b.in + b.out) - (a.in + a.out)).slice(0, 14),
    totals,
    scanning: viaTranscripts.scanning,
    cost: cleanLedger.cost
      ? {
          ...cleanLedger.cost,
          usd: cleanLedger.cost.usd + extraUsd,
          cacheSavedUsd: (cleanLedger.cost.cacheSavedUsd ?? 0) + extraSavedUsd,
          basis: addedLocalTokens > 0
            ? "Magpie 网关账簿 + 本地各 Engine 转录（按客户端×时间桶精确去重）"
            : cleanLedger.cost.basis,
        }
      : null,
    sources: {
      mode: addedLocalTokens > 0 ? "hybrid" : "ledger",
      ledgerTokens: cleanLedger.totals.total,
      localTokens: viaTranscripts.totals.total,
      addedLocalTokens,
      overlapDedupedTokens,
      enginesCovered: Object.keys(byClient),
    },
  };
  if (!isTestIsolated()) results.set(cacheKey, { at: Date.now(), value: merged });
  return merged;
}

function fromTranscripts(period = "24h") {
  const span = PERIODS[period] ?? PERIODS["24h"];
  const from = Date.now() - span;
  const files = getCandidatesFast(from);
  const store = loadCache();

  const usable = [];
  let skipped = 0;
  let missing = [];
  let syncParsed = 0;
  let dirty = false;
  const SYNC_BATCH_LIMIT = isTestIsolated() ? 16 : 4;
  const SYNC_FILE_MAX = isTestIsolated() ? 1.5 * 1024 * 1024 : 256 * 1024;
  const syncDeadline = Date.now() + (isTestIsolated() ? 250 : 25);
  for (const f of files) {
    if (f.size > MAX_BYTES) { skipped++; continue; }
    const hit = store.files[f.path];
    if (hit && hit.mtimeMs === f.mtimeMs && hit.size === f.size) {
      usable.push({ ...f, hours: hit.hours });
    } else if (syncParsed < SYNC_BATCH_LIMIT && Date.now() < syncDeadline && f.size <= SYNC_FILE_MAX && !/\.zst|\.zstd$/.test(f.path)) {
      // 首屏仅在严格 25ms 预算内同步解析最新极小明文转录，彻底消灭长阻塞
      try {
        const hours = f.isGeminiJson ? hoursOfGeminiJson(f.path) : hoursOf(f.path, f.client);
        store.files[f.path] = { mtimeMs: f.mtimeMs, size: f.size, client: f.client, hours };
        usable.push({ ...f, hours });
        syncParsed++;
        dirty = true;
      } catch {
        missing.push(f);
      }
    } else {
      missing.push(f);
    }
  }
  if (dirty) saveCache();

  // 若是纯本地转录模式，也用 pricing.mjs 给带 model 的明细折算估算费用与缓存省钱（诚实标注 basis）
  const agg = aggregate(period, usable);
  let estUsd = 0;
  let estSavedUsd = 0;
  let estPriced = 0;
  const now = Date.now();
  for (const m of agg.byModel) {
    const cacheRead = m.cacheRead ?? 0;
    const p = snapshotCost({ model: m.model, in: m.in, out: m.out, cacheRead }, now);
    if (p?.usd != null) {
      m.cost = p.usd;
      estUsd += p.usd;
      estPriced++;
    }
    if (cacheRead > 0) {
      const sv = cacheSavedOf({ model: m.model, cacheRead }, now);
      if (sv > 0) estSavedUsd += sv;
    }
  }

  const snapshot = {
    ...agg,
    cost: estPriced > 0 ? { usd: estUsd, cacheSavedUsd: estSavedUsd, priced: estPriced, unpriced: 0, currency: "USD", basis: "本地转录按 models.dev 快照单价估算" } : null,
    scanning: missing.length > 0 || inflight.has(period) || (!isTestIsolated() && Boolean(candInflight)),
    parsed: usable.length,
    total: usable.length + missing.length,
    skipped,
  };

  if (missing.length && !inflight.has(period)) {
    inflight.add(period);
    // 后台纯异步逐个解析：每个文件之间让出事件循环，页面服务毫秒级零阻塞。
    const step = async () => {
      const next = missing.shift();
      if (!next) { inflight.delete(period); saveCache(); results.clear(); return; }
      try {
        const hours = next.isGeminiJson ? await hoursOfGeminiJsonAsync(next.path) : await hoursOfAsync(next.path, next.client);
        store.files[next.path] = { mtimeMs: next.mtimeMs, size: next.size, client: next.client, hours };
      } catch { /* 坏文件跳过 */ }
      const t = setTimeout(step, 4);
      t.unref?.();
    };
    const t0 = setTimeout(step, 4);
    t0.unref?.();
  }
  return snapshot;
}

// 测试用：清掉内存里的缓存引用
export function resetTokenCache() {
  cache = null;
  candCache = { at: 0, fromMs: 0, files: [] };
  results.clear();
  gatewayCache.clear();
  inflight.clear();
  resetLedgerCache();
}
