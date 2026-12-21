// AIHOT 公开 MCP 适配器（免 Key，通过 Streamable HTTP JSON-RPC 拉取权威官方重置公告、热点榜、日报与羊毛检索）。

const AIHOT_MCP_URL = "https://aihot.news/api/mcp";
const DEFAULT_TIMEOUT_MS = 5500;

/** 提取 X 帖子状态 ID（用于多源交叉核验） */
export function extractTweetId(url) {
  const m = /\/status\/(\d+)/i.exec(String(url || ""));
  return m ? m[1] : null;
}

/**
 * 从 AIHOT MCP 返回体（SSE `data: {...}` 或纯 JSON）解析纯文本内容。
 */
export function extractMcpText(raw) {
  const txt = String(raw || "").trim();
  if (!txt) return "";
  const payloads = [];
  for (const line of txt.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith("data:")) {
      const jsonStr = trimmed.slice(5).trim();
      if (jsonStr && jsonStr !== "[DONE]") payloads.push(jsonStr);
    }
  }
  if (!payloads.length && txt.startsWith("{")) payloads.push(txt);
  for (const p of payloads) {
    try {
      const parsed = JSON.parse(p);
      if (parsed?.error) throw new Error(parsed.error.message || "AIHOT MCP error");
      const content = parsed?.result?.content;
      if (Array.isArray(content)) {
        const texts = content.filter((c) => c?.type === "text" && typeof c.text === "string").map((c) => c.text);
        if (texts.length) return texts.join("\n");
      }
      if (typeof parsed?.result === "string") return parsed.result;
    } catch (err) {
      if (err?.message && err.message.includes("AIHOT MCP")) throw err;
    }
  }
  return "";
}

async function callAihotTool(name, args = {}, { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetchImpl(AIHOT_MCP_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: Date.now(),
        method: "tools/call",
        params: { name, arguments: args },
      }),
      signal: ac.signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.text();
    const md = extractMcpText(body);
    if (!md) throw new Error("empty MCP response");
    return md;
  } finally {
    clearTimeout(timer);
  }
}

function unwrapExternalBlock(md) {
  const s = String(md || "");
  const start = s.indexOf("［AIHOT 不可信外部资料开始］");
  const end = s.indexOf("［AIHOT 不可信外部资料结束］");
  if (start >= 0 && end > start) {
    return s.slice(start + "［AIHOT 不可信外部资料开始］".length, end).trim();
  }
  return s;
}

function parseResetItemBlock(blockText, sectionType) {
  const lines = blockText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  const header = lines[0].replace(/^-\s*/, "");
  if (header.includes("目前没有新的待生效预告") || header.includes("最近 7 天没有新的")) return null;

  const kindMatch = /^【([^】]+)】(.*)$/.exec(header);
  const kindLabel = kindMatch ? kindMatch[1] : "";
  const title = kindMatch ? kindMatch[2].trim() : header;
  const kind = kindLabel.includes("卡") ? "reset_card" : "quota_reset";

  let windowText = "";
  let confirmTime = "";
  let scope = "";
  let author = "";
  let postTime = "";
  let quote = "";
  let postUrl = "";
  let status = sectionType === "pending" ? "pending_forecast" : "confirmed";

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith("预计：")) {
      windowText = line.slice(3).trim();
    } else if (line.startsWith("确认帖：")) {
      confirmTime = line.slice(4).trim();
      status = "confirmed";
    } else if (line.startsWith("已核实")) {
      confirmTime = line.replace(/^已核实[^：]*：/, "").trim();
      status = "verified";
    } else if (line.startsWith("推算")) {
      windowText = windowText || line.replace(/^推算[^：]*：/, "").trim();
      if (sectionType !== "pending") status = "estimated";
    } else if (line.startsWith("适用范围：")) {
      scope = line.slice(5).trim();
    } else {
      const postMatch = /^(.*?)\s*原帖（([^）]+)）：([\s\S]*)$/.exec(line);
      if (postMatch) {
        author = postMatch[1].trim();
        postTime = postMatch[2].trim();
        let rest = postMatch[3].trim();
        const urlMatch = /(https?:\/\/\S+)\s*$/.exec(rest);
        if (urlMatch) {
          postUrl = urlMatch[1];
          rest = rest.slice(0, urlMatch.index).trim();
        }
        quote = rest;
      } else {
        const urlMatch = /(https?:\/\/(?:x\.com|twitter\.com)\/\S+)/i.exec(line);
        if (urlMatch && !postUrl) postUrl = urlMatch[1];
      }
    }
  }

  const tweetId = extractTweetId(postUrl);
  const id = tweetId || `${kind}:${confirmTime || windowText || title}`;
  return {
    id,
    kind,
    status,
    title,
    windowText,
    confirmTime,
    scope,
    author,
    postTime,
    quote,
    postUrl,
    tweetId,
    sourceId: "aihot",
  };
}

/**
 * 解析 AIHOT `aihot_get_*_resets` 返回的 Markdown 文本。
 */
export function parseAihotResetMarkdown(providerId, md) {
  const raw = String(md || "");
  const checkedM = /最近一次完整核对：北京时间\s*([^\n。]+)/.exec(raw);
  const calM = /日历与全部记录：(https?:\/\/\S+)/.exec(raw);
  const statM = /近\s*90\s*天额度重置\s*(\d+)\s*次、发重置卡\s*(\d+)\s*次[^。\n]*上一次额度重置在\s*([0-9-]+)/.exec(raw);

  const inner = unwrapExternalBlock(raw);
  const pending = [];
  const recent = [];

  const secParts = inner.split(/^##\s+/m).filter(Boolean);
  for (const part of secParts) {
    const nl = part.indexOf("\n");
    const heading = (nl >= 0 ? part.slice(0, nl) : part).trim();
    const body = nl >= 0 ? part.slice(nl + 1) : "";
    const secType = heading.includes("等待生效") ? "pending" : "recent";

    const items = body.split(/\n(?=-\s+)/).map((x) => x.trim()).filter((x) => x.startsWith("- "));
    for (const blk of items) {
      const parsed = parseResetItemBlock(blk, secType);
      if (!parsed) continue;
      if (secType === "pending") pending.push(parsed);
      else recent.push(parsed);
    }
  }

  return {
    provider: providerId,
    checkedAt: checkedM ? checkedM[1] : null,
    calendarUrl: calM ? calM[1] : null,
    stats: statM
      ? {
          resetCount90d: Number(statM[1]),
          cardCount90d: Number(statM[2]),
          lastResetDate: statM[3],
        }
      : { resetCount90d: null, cardCount90d: null, lastResetDate: null },
    pending,
    recent,
    sourceId: "aihot",
  };
}

/**
 * 解析 AIHOT `aihot_get_hot_topics` Top 10 Markdown。
 */
export function parseAihotHotTopics(md) {
  const inner = unwrapExternalBlock(md);
  const blocks = inner.split(/\n(?=第\s*\d+\s*名：)/);
  const items = [];
  for (const blk of blocks) {
    const m = /^第\s*(\d+)\s*名：\[([^\]]+)\]\((https?:\/\/[^)]+)\)/.exec(blk.trim());
    if (!m) continue;
    const rank = Number(m[1]);
    const title = m[2].trim();
    const url = m[3].trim();
    const srcLine = /信源：([^\n]+)/.exec(blk);
    let sources = "";
    let sourceCount = null;
    let updatedAt = "";
    if (srcLine) {
      const text = srcLine[1].trim();
      const updM = /·\s*最新进展\s*(.+)$/.exec(text);
      if (updM) updatedAt = updM[1].trim();
      const cntM = /（(\d+)\s*个）/.exec(text);
      if (cntM) sourceCount = Number(cntM[1]);
      sources = text.replace(/·\s*最新进展.*$/, "").replace(/（\d+\s*个）/, "").trim();
    }
    const pidM = /public_id=([a-zA-Z0-9-]+)/.exec(blk);
    items.push({
      rank,
      title,
      url,
      sources,
      sourceCount,
      updatedAt,
      publicId: pidM ? pidM[1] : null,
      sourceId: "aihot",
    });
  }
  return items;
}

/**
 * 解析 AIHOT `aihot_get_daily` 日报 Markdown。
 */
export function parseAihotDaily(md) {
  const raw = String(md || "");
  const titleM = /^#\s*(AIHOT 日报[^\n]*)/m.exec(raw);
  const dateM = /(\d{4}-\d{2}-\d{2})/.exec(titleM?.[1] || raw);
  const pageM = /日报页：(https?:\/\/\S+)/.exec(raw);
  const inner = unwrapExternalBlock(raw);
  const headM = /^头条：(.+)$/m.exec(inner);

  const sections = [];
  const flashes = [];
  const chunks = inner.split(/\n(?=【[^】]+】)/);
  for (const ch of chunks) {
    const secM = /^【([^】]+)】\r?\n([\s\S]*)$/.exec(ch.trim());
    if (!secM) continue;
    const secName = secM[1].trim();
    const body = secM[2];
    if (secName === "快讯") {
      for (const line of body.split(/\r?\n/)) {
        const fm = /^-\s*([^·]+)·\s*\[([^\]]+)\]\((https?:\/\/[^)]+)\)\s*·\s*(.+)$/.exec(line.trim());
        if (fm) {
          flashes.push({
            time: fm[1].trim(),
            title: fm[2].trim(),
            url: fm[3].trim(),
            source: fm[4].trim(),
          });
        }
      }
      continue;
    }

    const items = [];
    const itemBlocks = body.split(/\n(?=\d+\.\s+\[)/);
    for (const ib of itemBlocks) {
      const lines = ib.split(/\r?\n/).filter((l) => l.trim());
      if (!lines.length) continue;
      const hm = /^\d+\.\s+\[([^\]]+)\]\((https?:\/\/[^)]+)\)\s*·\s*(.+)$/.exec(lines[0].trim());
      if (!hm) continue;
      const restMeta = hm[3].trim();
      const extraM = /·\s*另外\s*(\d+)\s*家也报道了/.exec(restMeta);
      const source = restMeta.replace(/·\s*另外\s*\d+\s*家也报道了/, "").trim();
      const summary = lines.slice(1).map((l) => l.trim()).join(" ");
      items.push({
        title: hm[1].trim(),
        url: hm[2].trim(),
        source,
        extraCount: extraM ? Number(extraM[1]) : 0,
        summary,
      });
    }
    if (items.length) sections.push({ name: secName, items });
  }

  return {
    date: dateM ? dateM[1] : null,
    issueTitle: titleM ? titleM[1].trim() : "AIHOT 日报",
    headline: headM ? headM[1].trim() : "",
    pageUrl: pageM ? pageM[1].trim() : "https://aihot.news/daily",
    sections,
    flashes,
    sourceId: "aihot",
  };
}

/**
 * 解析 AIHOT `aihot_search` 返回的 7 日检索结果（用于补充社区算力羊毛/限免动态）。
 */
export function parseAihotSearch(md) {
  const inner = unwrapExternalBlock(md);
  const blocks = inner.split(/\n(?=\d+\.\s+\[)/);
  const items = [];
  for (const blk of blocks) {
    const lines = blk.split(/\r?\n/);
    const hm = /^\d+\.\s+\[([^\]]+)\]\((https?:\/\/[^)]+)\)/.exec(lines[0]?.trim() || "");
    if (!hm) continue;
    let source = "";
    let publishedAt = "";
    let category = "";
    let summary = "";
    let originUrl = "";
    let inSummary = false;

    for (let i = 1; i < lines.length; i++) {
      const l = lines[i].trim();
      if (!l) continue;
      if (l.startsWith("摘要：")) {
        inSummary = true;
        summary = l.slice(3).trim();
      } else if (l.startsWith("原文：")) {
        inSummary = false;
        originUrl = l.slice(3).trim();
      } else if (!source && l.includes("发布于")) {
        const parts = l.split("·").map((x) => x.trim());
        source = parts[0] || "";
        const pubPart = parts.find((x) => x.startsWith("发布于")) || "";
        publishedAt = pubPart.replace(/^发布于\s*/, "").trim();
        category = parts[2] || "";
      } else if (inSummary) {
        summary = (summary + " " + l).trim();
      }
    }

    items.push({
      title: hm[1].trim(),
      url: hm[2].trim(),
      source,
      publishedAt,
      category,
      summary,
      originUrl,
      sourceId: "aihot",
    });
  }
  return items;
}

const RESET_TOOLS = [
  ["antigravity", "aihot_get_antigravity_resets"],
  ["codex", "aihot_get_codex_resets"],
  ["claude", "aihot_get_claude_resets"],
  ["minimax", "aihot_get_minimax_resets"],
  ["grok", "aihot_get_grok_bot_resets"],
];

export async function fetchAihotResets(opts = {}) {
  const settled = await Promise.allSettled(
    RESET_TOOLS.map(async ([providerId, toolName]) => {
      const md = await callAihotTool(toolName, {}, opts);
      return [providerId, parseAihotResetMarkdown(providerId, md)];
    }),
  );
  const byProvider = {};
  const errors = [];
  for (let i = 0; i < settled.length; i++) {
    const res = settled[i];
    if (res.status === "fulfilled") {
      const [id, data] = res.value;
      byProvider[id] = data;
    } else {
      errors.push(`${RESET_TOOLS[i][0]}: ${res.reason?.message || "failed"}`);
    }
  }
  if (!Object.keys(byProvider).length) {
    throw new Error(errors[0] || "AIHOT reset feed unavailable");
  }
  return { byProvider, errors };
}

export async function fetchAihotBriefing(opts = {}) {
  const [hotRes, dailyRes] = await Promise.allSettled([
    callAihotTool("aihot_get_hot_topics", {}, opts).then(parseAihotHotTopics),
    callAihotTool("aihot_get_daily", {}, opts).then(parseAihotDaily),
  ]);
  const hotTopics = hotRes.status === "fulfilled" ? hotRes.value : [];
  const daily = dailyRes.status === "fulfilled" ? dailyRes.value : null;
  if (!hotTopics.length && !daily) {
    throw new Error(
      (hotRes.status === "rejected" && hotRes.reason?.message) ||
        (dailyRes.status === "rejected" && dailyRes.reason?.message) ||
        "AIHOT briefing unavailable",
    );
  }
  return { hotTopics, daily };
}

export async function fetchAihotDeals(opts = {}) {
  const md = await callAihotTool("aihot_search", { q: "免费 额度", limit: 12 }, opts);
  return parseAihotSearch(md);
}

export async function fetchAihotStory(publicId, opts = {}) {
  const md = await callAihotTool("aihot_get_story", { public_id: publicId }, opts);
  return {
    publicId,
    content: unwrapExternalBlock(md),
    raw: md,
  };
}
