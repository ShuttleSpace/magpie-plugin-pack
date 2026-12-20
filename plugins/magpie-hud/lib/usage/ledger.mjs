// magpie 自己的请求账簿：~/.config/magpie/usage.jsonl。
//
// 每行一次上游请求（实测字段）：{t, agent, provider, model, req, served,
// in, out, cache_read, cache_write, ms, ttft_ms, status, stop, …}。
// 为什么用它而不是解析转录：它是纯 JSONL（不用 zstd 解压，实测 9642 行
// 5.5MB 秒读）、token 数是上游回报的真值（不是转录里的估算）、而且带了
// 真实 provider/model，能和 models.dev 的价格目录（~/.cache/magpie/
// models.json）对上算钱。
//
// 性能优化（增量尾读 + 价格快照签名缓存）：
//   - 文件未变（size + mtimeMs + pricingSig 一致）：0 磁盘读取，直接从内存末尾倒序切片（<0.2ms）；
//   - 文件追加增长（size > cached.size）：仅 openSync/readSync 读取新增尾部字节并解析追加（<0.5ms）；
//   - 文件截断/重写或新增价格档位：自动全量重建索引。
//
// 边界（必须如实说）：只覆盖经 magpie 转发的流量。直连厂商的会话不在其中，
// 所以 tokenUsage 会在账簿为空时回落到转录扫描，并在 source 里标明来源。
import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { bootstrapFromModels, cacheSavedOf, costOf as snapshotCost, snapshots } from "./pricing.mjs";

const HOUR = 3_600_000;

export const PERIODS = { "24h": 24 * HOUR, "7d": 7 * 24 * HOUR, "30d": 30 * 24 * HOUR, "90d": 90 * 24 * HOUR };

function homeDir() {
  return process.env.MAGPIE_AGENTS_HOME || homedir();
}

function configCandidates() {
  const home = homeDir();
  const out = [];
  if (process.env.MAGPIE_AGENTS_HOME) {
    out.push(join(home, ".config", "magpie"));
    return out;
  }
  if (process.env.XDG_CONFIG_HOME) out.push(join(process.env.XDG_CONFIG_HOME, "magpie"));
  out.push(join(home, ".config", "magpie"));
  if (process.env.APPDATA) out.push(join(process.env.APPDATA, "magpie"));
  return out;
}

export function ledgerPath() {
  if (process.env.MAGPIE_USAGE_LEDGER) return process.env.MAGPIE_USAGE_LEDGER;
  for (const dir of configCandidates()) {
    const p = join(dir, "usage.jsonl");
    if (existsSync(p)) return p;
  }
  return null;
}

function ensurePricing() {
  if (snapshots().length) return;
  bootstrapFromModels();
}

function pricingSignature() {
  const list = snapshots();
  if (!list.length) return "none";
  const last = list[list.length - 1];
  return `${list.length}:${last.effectiveFrom}`;
}

// 增量账簿索引缓存
let ledgerCache = null; // { path, size, mtimeMs, offset, trailing, pricingSig, entries: Array }

export function resetLedgerCache() {
  ledgerCache = null;
}

function parseLedgerLine(line) {
  if (!line) return null;
  let j;
  try { j = JSON.parse(line); } catch { return null; }
  const at = Date.parse(j.t ?? "");
  if (!Number.isFinite(at)) return null;
  // 跳过网关探针 / model_list 拉取，不污染用量与错误率统计
  if (j.source === "probe" || j.kind === "model_list") return null;
  const pricedRow = snapshotCost(
    { model: j.model, served: j.served, in: j.in, out: j.out, cacheRead: j.cache_read, cacheWrite: j.cache_write, amount: j.amount },
    at,
  );
  const cacheSavedUsd = cacheSavedOf({ model: j.model, served: j.served, cacheRead: j.cache_read }, at);
  const cost = pricedRow.usd;
  const ms = typeof j.ms === "number" && Number.isFinite(j.ms) && j.ms >= 0 ? j.ms : null;
  const ttftMs = typeof j.ttft_ms === "number" && Number.isFinite(j.ttft_ms) && j.ttft_ms >= 0 ? j.ttft_ms : null;
  const status = typeof j.status === "number" && Number.isFinite(j.status) ? j.status : null;
  return {
    at,
    agent: j.agent ?? "unknown",
    provider: j.provider ?? "",
    model: j.served ?? j.model ?? "unknown",
    unpricedName: cost == null ? (j.served ?? j.model ?? "unknown") : null,
    in: j.in ?? 0,
    out: j.out ?? 0,
    cacheRead: j.cache_read ?? 0,
    cacheWrite: j.cache_write ?? 0,
    ms,
    ttftMs,
    status,
    cost,
    cacheSavedUsd,
    costQuality: pricedRow.quality,
    costSnapshot: pricedRow.snapshotEffectiveFrom,
  };
}

function readByteRange(path, start, end) {
  const len = end - start;
  if (len <= 0) return "";
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.allocUnsafe(len);
    let totalRead = 0;
    while (totalRead < len) {
      const n = readSync(fd, buf, totalRead, len - totalRead, start + totalRead);
      if (n <= 0) break;
      totalRead += n;
    }
    return buf.subarray(0, totalRead).toString("utf8");
  } finally {
    closeSync(fd);
  }
}

function syncLedgerEntries(path) {
  let st;
  try { st = statSync(path); } catch { return null; }
  ensurePricing();
  const pSig = pricingSignature();

  // 1) 完全未变：零 I/O 直接命中内存
  if (
    ledgerCache &&
    ledgerCache.path === path &&
    ledgerCache.size === st.size &&
    ledgerCache.mtimeMs === st.mtimeMs &&
    ledgerCache.pricingSig === pSig
  ) {
    return ledgerCache.entries;
  }

  // 2) 追加写入：仅读取尾部新增字节
  if (
    ledgerCache &&
    ledgerCache.path === path &&
    st.size > ledgerCache.size &&
    ledgerCache.pricingSig === pSig
  ) {
    try {
      const chunk = readByteRange(path, ledgerCache.offset, st.size);
      const combined = ledgerCache.trailing + chunk;
      const endsWithNewline = combined.endsWith("\n");
      const parts = combined.split("\n");
      const nextTrailing = endsWithNewline ? "" : (parts.pop() ?? "");
      for (const line of parts) {
        const entry = parseLedgerLine(line);
        if (entry) ledgerCache.entries.push(entry);
      }
      ledgerCache.size = st.size;
      ledgerCache.mtimeMs = st.mtimeMs;
      ledgerCache.offset = st.size;
      ledgerCache.trailing = nextTrailing;
      return ledgerCache.entries;
    } catch {
      // 回落全量重读
    }
  }

  // 3) 首次加载 / 文件截断重写 / 价格档位更新：全量读取并建立增量基线
  let text;
  try {
    text = readByteRange(path, 0, st.size);
  } catch {
    return null;
  }
  const endsWithNewline = text.endsWith("\n");
  const parts = text.split("\n");
  const trailing = endsWithNewline ? "" : (parts.pop() ?? "");
  const entries = [];
  for (const line of parts) {
    const entry = parseLedgerLine(line);
    if (entry) entries.push(entry);
  }
  ledgerCache = {
    path,
    size: st.size,
    mtimeMs: st.mtimeMs,
    offset: st.size,
    trailing,
    pricingSig: pSig,
    entries,
  };
  return entries;
}

export function ledgerFileSignature() {
  const path = ledgerPath();
  if (!path) return "none";
  let st;
  try { st = statSync(path); } catch { return "none"; }
  ensurePricing();
  return `${path}|${st.size}|${st.mtimeMs}|${pricingSignature()}`;
}

/**
 * 账簿在窗口内的请求，带单价解析。
 * @returns {{rows: Array, priced: number, unpriced: number, unpricedModels: Array<[string, number]>, path: string}}
 */
export function ledgerRows(fromMs) {
  const path = ledgerPath();
  if (!path) return { rows: [], priced: 0, unpriced: 0, unpricedModels: [], path: null };
  const entries = syncLedgerEntries(path);
  if (!entries) return { rows: [], priced: 0, unpriced: 0, unpricedModels: [], path };

  // JSONL 绝大多数按时间顺序追加；从尾部向前扫描，连续遇到 64 条早于 fromMs 即可提前终止
  let startIdx = 0;
  let olderStreak = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    if (entries[i].at < fromMs) {
      olderStreak++;
      if (olderStreak >= 64) {
        startIdx = i + 1;
        break;
      }
    } else {
      olderStreak = 0;
    }
  }

  const rows = [];
  let priced = 0;
  let unpriced = 0;
  const miss = new Map();
  for (let i = startIdx; i < entries.length; i++) {
    const e = entries[i];
    if (e.at < fromMs) continue;
    if (e.cost == null) {
      unpriced++;
      const name = e.unpricedName || "unknown";
      miss.set(name, (miss.get(name) ?? 0) + 1);
    } else {
      priced++;
    }
    rows.push(e);
  }
  return {
    rows,
    priced,
    unpriced,
    unpricedModels: [...miss.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6),
    path,
  };
}
