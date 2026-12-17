// 统一桌面通知与音效调度中心：HUD、桌宠与完整指挥台共享。
// 特性：
//   1. 支持勿扰时段（HH:MM - HH:MM，支持跨午夜如 23:00-08:00）；
//   2. 跨页面/跨窗口去重（通过 localStorage 共享短时事件去重键，避免 HUD + 桌宠 + 指挥台重复响 3 遍）；
//   3. 优先走桌面原生壳 IPC (`cmd: "notify"`) → 其次走后端 `/api/notify/test` 原生 Toast → 最后兜底 Web Notification API。
import { playSound } from "./sound.mjs";
import { api } from "./api.mjs";

const DEDUP_KEY = "magpie_hud_notif_dedup_v1";

function parseMinutes(hhmm) {
  if (typeof hhmm !== "string") return null;
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function isInDnd(notifSettings = {}, now = new Date()) {
  const s = parseMinutes(notifSettings?.dndStart);
  const e = parseMinutes(notifSettings?.dndEnd);
  if (s == null || e == null || s === e) return false;
  const cur = now.getHours() * 60 + now.getMinutes();
  return s < e ? cur >= s && cur < e : cur >= s || cur < e;
}

/**
 * 判断指定 Agent 在某一事件档位上是否被单独静默（借鉴 orca bot-notifications.ts 三档静默）：
 *   - approval / question -> needsPermission
 *   - complete            -> taskComplete
 *   - failed / error / could_not_finish -> couldNotFinish
 */
export function isAgentEventMuted(notifSettings = {}, agentId = "", event = "") {
  const aid = String(agentId || "").trim().toLowerCase();
  if (!aid) return false;
  const rule = notifSettings?.byAgent?.[aid];
  if (!rule || typeof rule !== "object") return false;
  if (event === "approval" || event === "question") return rule.needsPermission === false;
  if (event === "complete") return rule.taskComplete === false;
  if (event === "failed" || event === "error" || event === "could_not_finish") return rule.couldNotFinish === false;
  return false;
}

function claimOnce(dedupId, ttlMs = 30_000) {
  if (!dedupId) return true;
  try {
    const now = Date.now();
    const map = JSON.parse(localStorage.getItem(DEDUP_KEY) || "{}");
    const prev = map[dedupId];
    const prevExp = typeof prev === "number" ? prev + ttlMs : Number(prev?.exp || 0);
    if (prev && now < prevExp) return false;
    map[dedupId] = { at: now, exp: now + ttlMs };
    // 清理过期键
    for (const [k, v] of Object.entries(map)) {
      const exp = typeof v === "number" ? v + 120_000 : Number(v?.exp || 0);
      if (now > exp) delete map[k];
    }
    localStorage.setItem(DEDUP_KEY, JSON.stringify(map));
    return true;
  } catch {
    return true;
  }
}

/**
 * 触发一次带声音和系统通知的提醒。
 */
export async function dispatchAlert({
  event = "approval",
  title = "鹊楼 Magpie HUD",
  body = "",
  agentId = "",
  dedupId = "",
  dedupTtlMs = 30_000,
  settings = {},
  bridge = null,
  force = false,
} = {}) {
  const notif = settings?.notifications ?? {};
  const sound = settings?.sound ?? {};

  if (!force) {
    if (isInDnd(notif)) return { skipped: "dnd" };
    if (agentId && isAgentEventMuted(notif, agentId, event)) return { skipped: "agent-muted", agentId, event };
    if (dedupId && !claimOnce(dedupId, dedupTtlMs)) return { skipped: "dedup" };
    if (event === "approval" && notif.onApproval === false) return { skipped: "disabled" };
    if (event === "question" && notif.onQuestion === false) return { skipped: "disabled" };
    if (event === "complete" && notif.onComplete === false) return { skipped: "disabled" };
    if (event === "quota" && notif.onQuota === false) return { skipped: "disabled" };
    if (event === "reset_forecast" && (notif.onResetForecast === false || settings?.intel?.notifyResets === false)) {
      return { skipped: "disabled" };
    }
  }

  // 1. 声音提醒
  const soundPlayed = playSound(event, force ? { ...sound, enabled: true } : sound);

  // 2. 系统通知
  let notified = false;
  if (force || notif.enabled !== false) {
    if (bridge?.ok) {
      try {
        bridge.post({ cmd: "notify", title, body, event });
        notified = true;
      } catch { /* fallback */ }
    }
    if (!notified && typeof Notification !== "undefined" && Notification.permission === "granted") {
      try {
        new Notification(title, { body, silent: true });
        notified = true;
      } catch { /* fallback */ }
    }
    if (!notified) {
      // 走本地服务原生 Toast 兜底（Windows Toast / macOS osascript）
      const r = await api.notifyNative({ title, body }).catch(() => ({ ok: false }));
      notified = Boolean(r?.ok);
    }
  }
  return { soundPlayed, notified };
}
