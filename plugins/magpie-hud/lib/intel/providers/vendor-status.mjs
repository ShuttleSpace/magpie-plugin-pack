// 官方 Statuspage 状态监控适配器：覆盖 OpenAI / Anthropic / Moonshot Kimi / GitHub Copilot / Cursor 服务健康度。

const STATUS_ENDPOINTS = [
  ["codex", "https://status.openai.com/api/v2/summary.json"],
  ["claude", "https://status.anthropic.com/api/v2/summary.json"],
  ["kimi", "https://status.moonshot.cn/api/v2/summary.json"],
  ["copilot", "https://www.githubstatus.com/api/v2/summary.json"],
  ["cursor", "https://status.cursor.com/api/v2/summary.json"],
];
const DEFAULT_TIMEOUT_MS = 5000;

export function parseStatuspageSummary(provider, json) {
  const indicator = String(json?.status?.indicator || "unknown");
  const description = String(json?.status?.description || "Unknown");
  const activeIncidents = (Array.isArray(json?.incidents) ? json.incidents : []).map((inc) => ({
    id: inc.id || "",
    name: inc.name || "",
    status: inc.status || "",
    impact: inc.impact || "none",
    updatedAt: inc.updated_at || null,
    url: inc.shortlink || json?.page?.url || "",
  }));
  return {
    provider,
    indicator, // none | minor | major | critical
    description,
    pageUrl: json?.page?.url || "",
    updatedAt: json?.page?.updated_at || null,
    incidents: activeIncidents,
    healthy: indicator === "none",
    sourceId: "vendor-status",
  };
}

export async function fetchVendorStatus({ fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const byProvider = {};
  const settled = await Promise.allSettled(
    STATUS_ENDPOINTS.map(async ([provider, url]) => {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);
      try {
        const res = await fetchImpl(url, { signal: ac.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        return [provider, parseStatuspageSummary(provider, json)];
      } finally {
        clearTimeout(timer);
      }
    }),
  );

  for (const r of settled) {
    if (r.status === "fulfilled") {
      const [prov, data] = r.value;
      byProvider[prov] = data;
    }
  }
  if (!Object.keys(byProvider).length) {
    throw new Error("vendor status endpoints unavailable");
  }
  return byProvider;
}
