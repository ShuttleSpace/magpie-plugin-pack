import { buildOverview, buildProvidersView, describeBrowserRuntime, describeEnabled, describeModels, describeQuotaRow, formatTimestamp } from "./lib/ui/view-model.js";

export { buildOverview, describeBrowserRuntime, describeQuotaRow, formatTimestamp };

export function providerViewFor(snapshot, options = {}) {
  return buildProvidersView({
    accountsResult: snapshot?.sources?.accounts,
    modelsResult: snapshot?.sources?.models,
    quotasResult: snapshot?.sources?.quotas,
    providerCatalogue: snapshot?.nestProviders ?? [],
    nowMs: Date.now(),
    ...options,
  });
}

export function initialOf(text) {
  const trimmed = typeof text === "string" ? text.trim() : "";
  return (trimmed ? trimmed.slice(0, 1) : "?").toUpperCase();
}

export function aggregateGroup(group) {
  if (group.accounts.length === 0) {
    return { text: "未登录", tone: "unknown", detail: "该 Nest 渠道尚未在 Magpie 中登录或启用。" };
  }
  const states = group.accounts.map((account) => account.enabled?.state);
  if (states.includes("enabled")) {
    return { text: "已启用", tone: "enabled", detail: "至少一个账号 on=true；不代表厂商认证。" };
  }
  if (states.length > 0 && states.every((value) => value === "disabled")) {
    return { text: "已禁用", tone: "disabled", detail: "该 Provider 的所有账号 on=false。" };
  }
  return { text: "状态未知", tone: "unknown", detail: "缺少可判定的 on 状态。" };
}

export function groupModelsLabel(group) {
  const listed = group.accounts.filter((account) => account.models?.state === "listed");
  if (listed.length > 0) {
    const ids = new Set(listed.flatMap((account) => account.models.ids ?? []));
    return ids.size > 0 ? `${ids.size} 个模型` : "暂无可见模型";
  }
  if (group.accounts.length > 0 && group.accounts.every((account) => account.models?.state === "none")) {
    return "暂无可见模型";
  }
  return "模型未知";
}

export function quotaLabel(row) {
  switch (row?.status) {
    case "cached-snapshot":
      return "缓存快照";
    case "error":
      return "快照错误";
    case "invalid-read-at":
      return "时间戳无效";
    default:
      return "未知";
  }
}

export function quotaValue(row) {
  if (Array.isArray(row?.windows) && row.windows.length > 0) {
    return row.windows.map((window) => `${window.name}：${window.display}`).join(" · ");
  }
  return quotaLabel(row);
}

export function enabledLabel(enabled) {
  if (enabled.state === "enabled") return "已启用";
  if (enabled.state === "disabled") return "已禁用";
  return "状态未知";
}

export function enabledBadgeModel(account) {
  return account?.enabled ?? describeEnabled(account);
}

export function modelsLabel(models) {
  if (models.state === "listed") return models.count > 0 ? `${models.count} 个模型` : "暂无可见模型";
  if (models.state === "none") return "暂无可见模型";
  return "模型未知";
}

export function modelsBadgeModel(modelsInfo) {
  return modelsInfo?.state ? modelsInfo : describeModels(modelsInfo);
}

export function resultLabel(view) {
  switch (view?.status) {
    case "fresh":
      return "最新";
    case "stale":
      return "已过期";
    case "unavailable":
      return "不可用";
    default:
      return "未知";
  }
}

export function resultDetail(view) {
  switch (view?.status) {
    case "fresh":
      return "本次刷新从 Magpie Gateway 读取。";
    case "stale":
      return "最近一次刷新失败，正在显示上次成功快照。";
    case "unavailable":
      return view.error ? `无法读取：${view.error}` : "无法从 Magpie Gateway 读取数据。";
    default:
      return view?.error ? `状态未知：${view.error}` : "没有经过验证的数据状态。";
  }
}
