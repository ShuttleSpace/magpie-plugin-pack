// 视图 6：产品闭环设置中心 v3.0
// 六大闭环分组：
//   1. 桌面 HUD 形态与双屏适配（刘海双翼 / 标准灵动药丸 / 圆形多 Engine 星环 / 侧边竖条 + 实时动态预览）
//   2. 多 Engine 发现与 HUD 上屏编排器（100% 宿主 Magpie 对齐、上屏勾选、左右排序、一键打开应用）
//   3. 互动桌宠「小鹊」工坊（独立开关、4 套动态 SVG 皮肤实景预览、尺寸、交互开关）
//   4. 系统通知与声音提醒中心（5 套音效、音量、勿扰时段、一键试听与原生 Toast 实测）
//   5. 回话与审批通道中心（DSH + Claude Code Hooks 一键安装 + 模拟审批/提问端到端演练）
//   6. 外观、货币与隐私
import { agentAvatar, el, openConfirmDialog } from "../shared/components.mjs";
import { ago } from "../shared/format.mjs";
import { brandSvg, clientMeta, uiIcon } from "../shared/icons.mjs";
import { api, pageUrl } from "../shared/api.mjs";
import { playSound } from "../shared/sound.mjs";
import { dispatchAlert } from "../shared/notify-center.mjs";
import { resolveHudEngines, statusLabel } from "../hud/engine-bar.mjs";
import { buildPetSvg, PET_SKIN_META } from "../pet/skins.mjs";
import { renderRemoteHubSection } from "./view-remote-card.mjs";

const SETTINGS_TABS = [
  { id: "hud", label: "HUD 浮窗", desc: "形态、遥测密度与双屏停靠", secs: ["sec-hud"] },
  { id: "agents", label: "Agent 与监控", desc: "引擎编排、通道、审批钩子与手机远控", secs: ["sec-engines", "sec-channels", "sec-remote"] },
  { id: "pet", label: "小鹊桌宠与语音", desc: "皮肤、自由飞、TTS 与聊天模型", secs: ["sec-pet"] },
  { id: "prefs", label: "通知与外观", desc: "提醒音效、主题货币与隐私", secs: ["sec-notify", "sec-appearance"] },
  { id: "system", label: "情报、网络与自愈", desc: "情报雷达、诊断自愈与卸载", secs: ["sec-intel", "sec-lifecycle"] },
  { id: "all", label: "全部展示", desc: "单页浏览全部设置分区", secs: null },
];

let activeSettingsTab = "hud";
let lifecycleRequested = false;
let doctorRequested = false;

function formatBytes(n) {
  const num = Number(n || 0);
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

function renderHookRow({ id, title, desc, online = false, installed = false, upToDate = true, needsUpdate = false, detected = false, path = "", actions }) {
  const pillText = online && upToDate
    ? "在线 · 最新"
    : needsUpdate
      ? "有新版可更新"
      : installed
        ? "已接入 · 最新"
        : detected
          ? "检测到客户端 · 未接入"
          : "未检测到安装";
  const pillCls = online && upToDate
    ? "ok"
    : needsUpdate
      ? "warn"
      : installed
        ? "ok"
        : detected
          ? "live"
          : "";

  const btns = [];
  const runAction = async (act, btn, workingText) => {
    btn.disabled = true;
    const prevText = btn.textContent;
    btn.textContent = workingText;
    const res = await api.channelInstall(act, id);
    await actions.refreshChannel();
    actions.refreshLifecycle?.(false);
    btn.disabled = false;
    btn.textContent = prevText;
    if (res?.ok) {
      const verb = act === "uninstall" ? "已安全卸载" : act === "update" ? "已更新至最新" : "已完成接入";
      actions.toast?.({ title: `${title.split(" · ")[0]} ${verb}`, detail: res.needsRestart ? "请重启对应客户端生效。" : "", kind: "ok" });
    } else {
      actions.toast?.({ title: `${title.split(" · ")[0]} 操作失败`, detail: res?.error || "请检查目录权限", kind: "bad" });
    }
  };

  if (!installed || needsUpdate) {
    const primaryLabel = needsUpdate ? "更新钩子" : detected ? "一键接入" : "仍要接入";
    const installBtn = el("button", needsUpdate || detected ? "mh-btn primary xs" : "mh-btn ghost xs", primaryLabel);
    installBtn.type = "button";
    installBtn.addEventListener("click", () => runAction(needsUpdate ? "update" : "install", installBtn, needsUpdate ? "更新中…" : "接入中…"));
    btns.push(installBtn);
  } else {
    const syncBtn = el("button", "mh-btn ghost xs", "重装同步");
    syncBtn.type = "button";
    syncBtn.addEventListener("click", () => runAction("update", syncBtn, "同步中…"));
    btns.push(syncBtn);
  }

  if (installed || needsUpdate) {
    const rmBtn = el("button", "mh-btn danger xs", "卸载");
    rmBtn.type = "button";
    rmBtn.addEventListener("click", () => {
      openConfirmDialog({
        title: `卸载 ${title.split(" · ")[0]} 托管钩子`,
        subtitle: "仅精确移除鹊楼写入的托管脚本与段落，完整保留你原有的其他配置。",
        tone: "danger",
        danger: true,
        items: path ? [{ label: "受影响位置", detail: path, badge: "安全清理", tone: "warn" }] : [],
        confirmLabel: "确认卸载钩子",
        onConfirm: async (_c, ui) => {
          ui.setBusy("正在安全移除托管钩子…");
          const res = await api.channelInstall("uninstall", id);
          await actions.refreshChannel();
          actions.refreshLifecycle?.(false);
          if (res?.ok) {
            ui.setDone("已安全清理托管钩子，原有配置文件保持完整。");
            actions.toast?.({ title: `${title.split(" · ")[0]} 钩子已卸载`, kind: "ok" });
          } else {
            ui.setError(res?.error || "卸载失败");
          }
        },
      });
    });
    btns.push(rmBtn);
  }

  return makeRow(title, desc, el("span", `mh-pill ${pillCls}`.trim(), pillText), ...btns);
}

// 轮询桌面引擎下载进度：服务端已改为 202 + 后台下载，进度只能靠这个读。
// 旧实现把下载压在同一个 POST 里，被 Magpie 反代超时掐断 → 页面只剩 "Failed to fetch"。
function pollDesktopDownload(actions, btn, { intervalMs = 1500, maxMs = 180_000 } = {}) {
  const startedAt = Date.now();
  let timer = null;
  const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
  const tick = async () => {
    if (Date.now() - startedAt > maxMs) {
      stop();
      if (btn) { btn.disabled = false; btn.textContent = "重试下载"; }
      actions.toast?.({ title: "下载超时", detail: "超过 3 分钟仍未完成，请检查网络或配置 MAGPIE_HUD_GITHUB_MIRROR 后重试。", kind: "bad" });
      return;
    }
    const desk = await actions.getDesktop?.();
    const dl = desk?.download ?? {};
    if (dl.state === "downloading") {
      if (btn) btn.textContent = dl.bytes ? `下载中… ${Math.round(dl.bytes / 1024)} KB` : "下载中…";
      return;
    }
    stop();
    if (desk?.alive) {
      if (btn) { btn.disabled = false; btn.textContent = "重启浮窗"; }
      actions.toast?.({ title: "桌面 HUD 引擎已就绪并启动", kind: "ok" });
    } else if (dl.state === "error") {
      if (btn) { btn.disabled = false; btn.textContent = "重试下载"; }
      actions.toast?.({ title: "桌面 HUD 引擎获取失败", detail: dl.error || "请检查网络或配置 MAGPIE_HUD_GITHUB_MIRROR", kind: "bad" });
    } else if (dl.state === "offline") {
      if (btn) { btn.disabled = false; btn.textContent = "重试下载"; }
      actions.toast?.({ title: "当前为离线模式", detail: "已跳过下载；去掉 MAGPIE_HUD_OFFLINE / MAGPIE_HUD_INTEL_OFFLINE 后重试。", kind: "info" });
    } else if (desk?.binary) {
      if (btn) { btn.disabled = false; btn.textContent = "重启浮窗"; }
      actions.toast?.({ title: "引擎已下载，正在拉起", detail: desk?.reason || "", kind: "info" });
    } else {
      if (btn) { btn.disabled = false; btn.textContent = "重试下载"; }
    }
  };
  timer = setInterval(tick, intervalMs);
  tick();
  return stop;
}

function openUpdateWizard(actions, lc) {
  const cur = lc?.package?.version || "?";
  const latest = lc?.update?.latestVersion || cur;
  const install = lc?.install ?? {};
  const items = [
    { label: `版本变更：v${cur} → v${latest}`, detail: `当前安装方式：${install.label || install.mode || "未知"}`, badge: "更新", tone: "live" },
    { label: "自动保护文件锁", detail: "更新前将先平滑关闭桌面 HUD 浮窗，升级完成并同步钩子后再恢复拉起", badge: "安全", tone: "ok" },
  ];
  if (install.mode === "local-git" && install.dirty) {
    items.push({
      label: "检测到本地 Git 工作区有未提交修改",
      detail: `仓库 ${install.repoRoot}（${install.branch || ""}）含本地改动，更新引擎会自动跳过拉取以免覆盖你的代码`,
      badge: "保护",
      tone: "warn",
    });
  }
  openConfirmDialog({
    title: `更新鹊楼到 v${latest}`,
    subtitle: lc?.update?.releaseNotes ? lc.update.releaseNotes.slice(0, 180) : "即将按标准流程执行插件升级与钩子同步。",
    items,
    confirmLabel: "立即执行更新",
    onConfirm: async (_c, ui) => {
      ui.setBusy("正在执行安全更新流程…");
      const res = await api.applyUpdate();
      ui.setSteps(res?.steps || []);
      await actions.refreshAll();
      await actions.refreshLifecycle?.(false);
      if (res?.ok) {
        ui.setDone(res.upgraded ? `鹊楼已更新，如有宿主进程缓存请按需重启 Magpie。` : "钩子同步完成。");
        actions.toast?.({ title: "更新流程完成", kind: "ok" });
      } else {
        ui.setError("部分步骤未能自动完成，请查看下方步骤详情或使用命令完成：", res?.command || "");
      }
    },
  });
}

async function openUninstallWizard(actions, store) {
  const plan = await api.uninstallPlugin({ dryRun: true });
  const data = plan?.data ?? {};
  const hooks = Array.isArray(plan?.hooks) ? plan.hooks : [];
  const items = [
    {
      label: "桌面 HUD 与小鹊浮窗",
      detail: plan?.desktop?.alive ? `当前运行中（PID ${plan.desktop.pid}），卸载前将立即终止` : "当前未在运行",
      badge: plan?.desktop?.alive ? "将停止" : "空闲",
      tone: plan?.desktop?.alive ? "warn" : "",
    },
    {
      label: "已接入的 Agent 通道钩子",
      detail: hooks.length ? hooks.map((h) => `${h.name} (${h.path})`).join("；") : "当前没有已接入的第三方钩子",
      badge: `${hooks.length} 路`,
      tone: hooks.length ? "live" : "",
    },
    {
      label: "个人设置与历史统计目录",
      detail: `${data.dir || "~/.magpie-agents"}（共 ${data.fileCount || 0} 个文件，${formatBytes(data.totalBytes)}）`,
      badge: formatBytes(data.totalBytes),
      tone: "",
    },
  ];

  openConfirmDialog({
    title: "安全卸载鹊楼（Magpie HUD）",
    subtitle: "可按需勾选要清理的范围。默认保留你的个人偏好与额度历史，随时重装即可无缝恢复。",
    tone: "danger",
    danger: true,
    items,
    checkboxes: [
      { id: "stopDesktop", label: "停止桌面 HUD 与小鹊浮窗进程", desc: "必需：解除 Windows 文件锁，确保没有任何后台残留进程", checked: true, disabled: true },
      { id: "removeHooks", label: `清理全部已托管 Agent 钩子（${hooks.length} 路）`, desc: "仅删除鹊楼托管标识段与脚本，绝不覆盖用户自有配置", checked: hooks.length > 0 },
      { id: "unregisterPlugin", label: "从 Magpie 插件列表注销鹊楼", desc: plan?.host?.registered ? `将执行 ${plan.host.rmCommand}` : "当前未在 plugins.json 登记", checked: Boolean(plan?.host?.registered) },
      { id: "removeData", label: "同时删除个人设置、缓存与历史用量数据", desc: "谨慎勾选：默认不删除；勾选后将清空 hud-settings.json 与通道缓存", checked: false },
    ],
    confirmLabel: "开始安全卸载",
    onConfirm: async (checked, ui) => {
      ui.setBusy("正在按步骤执行安全卸载…");
      const res = await api.uninstallPlugin({
        dryRun: false,
        stopDesktop: true,
        removeHooks: checked.removeHooks,
        removeData: checked.removeData,
        unregisterPlugin: checked.unregisterPlugin,
      });
      ui.setSteps(res?.steps || []);
      await actions.refreshChannel();
      await actions.refreshLifecycle?.(false);
      await actions.refreshAll();
      if (res?.ok) {
        ui.setDone("安全卸载已完成，桌面 HUD 与所选托管项均已清理干净。", res?.manualCommand || "");
        actions.toast?.({ title: "鹊楼已安全卸载", kind: "ok" });
      } else {
        ui.setError("部分步骤需手动完成，请参考下方命令：", res?.manualCommand || "");
      }
    },
  });
}

const POSITIONS = [
  ["top-center", "顶部居中"],
  ["bottom-center", "底部居中"],
  ["left", "左侧竖屏"],
  ["right", "右侧竖屏"],
  ["top-left", "左上"],
  ["top-right", "右上"],
  ["custom", "自由悬浮"],
];

const HUD_MODES = [
  ["bar", "常规屏"],
  ["notch", "刘海屏"],
];

const SOUND_OPTS = [
  ["magpie", "喜鹊轻鸣"],
  ["chime", "清脆风铃"],
  ["wood", "温润木鱼"],
  ["cyber", "赛博脉冲"],
  ["mute", "静音"],
];

let engineFilterTab = "installed"; // installed | running | all
let petPreviewMood = "idle";

function previewPoseForMood(mood) {
  if (mood === "working") return "fly";
  if (mood === "happy") return "celebrate";
  if (mood === "waiting") return "hop";
  if (mood === "sleep") return "sleep";
  return "perch";
}

function makeToggle(checked, onChange) {
  const btn = el("button", "toggle" + (checked ? " on" : ""));
  btn.type = "button";
  btn.setAttribute("role", "switch");
  btn.setAttribute("aria-checked", String(!!checked));
  btn.addEventListener("click", () => onChange(!checked));
  return btn;
}

function makeRow(title, desc, ...controls) {
  const row = el("div", "s-row-item");
  const label = el("div", "s-label");
  label.append(el("b", "", title));
  if (desc) label.append(el("span", "", desc));
  const ctrl = el("div", "s-ctrl");
  ctrl.append(...controls);
  row.append(label, ctrl);
  return row;
}

function makeLivePreview(s, engines) {
  const stage = el("div", "hud-preview v3");
  const mode = s.hudMode === "notch" || s.notch === true ? "notch" : "bar";
  const pos = s.position || "top-center";
  const isVert = mode === "bar" && s.edgeAutoOrient !== false && (pos === "left" || pos === "right");
  const isFloatingNotch = mode === "notch" && !pos.startsWith("top");
  const hasBridge = mode === "notch" && !isFloatingNotch && Number(s.notchWidth ?? 0) > 0;

  const shown = (engines?.shown ?? []).slice(0, 6);
  const pill = el("div", `hp-pill mode-${mode}${isVert ? " is-vertical" : ""}${isFloatingNotch ? " is-floating" : ""}`);
  pill.style.opacity = String(s.opacity ?? 0.94);

  if (mode === "notch") {
    const lw = el("div", "hp-wing");
    for (const e of shown.slice(0, 4)) {
      const dot = el("span", "hp-eng");
      dot.style.background = e.color;
      lw.append(dot);
    }
    const rw = el("div", "hp-wing right");
    rw.append(el("span", "hp-bar-mini ok"));
    if (hasBridge) pill.append(lw, el("div", "hp-notch-cut"), rw);
    else pill.append(lw, rw);
  } else {
    for (const e of shown.slice(0, isVert ? 4 : 5)) {
      const dot = el("span", "hp-eng");
      dot.style.background = e.color;
      pill.append(dot);
    }
    pill.append(el("span", "hp-bar-mini ok"));
  }

  if (pos === "top-left") { pill.style.left = "12px"; pill.style.top = mode === "notch" ? "0" : "10px"; }
  else if (pos === "top-right") { pill.style.right = "12px"; pill.style.top = mode === "notch" ? "0" : "10px"; }
  else if (pos === "bottom-left") { pill.style.left = "12px"; pill.style.bottom = "12px"; }
  else if (pos === "bottom-right") { pill.style.right = "12px"; pill.style.bottom = "12px"; }
  else if (pos === "bottom-center") { pill.style.left = "50%"; pill.style.bottom = "12px"; pill.style.transform = "translateX(-50%)"; }
  else if (pos === "left") { pill.style.left = "10px"; pill.style.top = "50%"; pill.style.transform = "translateY(-50%)"; }
  else if (pos === "right") { pill.style.right = "10px"; pill.style.top = "50%"; pill.style.transform = "translateY(-50%)"; }
  else if (pos === "custom") { pill.style.left = "50%"; pill.style.top = "50%"; pill.style.transform = "translate(-50%, -50%)"; }
  else { pill.style.left = "50%"; pill.style.top = mode === "notch" ? "0" : "10px"; pill.style.transform = "translateX(-50%)"; }

  if (s.edgeSnap !== false) {
    const edges = s.edgeSnapEdges ?? { left: true, right: true, top: true, bottom: true };
    for (const side of ["left", "right", "top", "bottom"]) {
      if (edges[side] !== false) {
        stage.append(el("span", `hp-edge-ind ${side}`));
      }
    }
  }

  stage.append(pill);

  // 右下角实时叠加小鹊桌宠微缩预览
  if (s.pet?.enabled !== false) {
    const petBadge = el("div", "hp-pet");
    petBadge.append(buildPetSvg(s.pet?.skin || "real", petPreviewMood, 34, previewPoseForMood(petPreviewMood)));
    stage.append(petBadge);
  }

  const modeCaption = mode === "notch"
    ? (isFloatingNotch ? "刘海屏（自由悬浮灵动岛）" : hasBridge ? "刘海屏（物理双翼避让）" : "刘海屏（自适应紧凑灵动岛）")
    : isVert
      ? "常规屏（侧边竖状屏）"
      : "常规屏（超薄悬浮胶囊）";
  stage.append(el("span", "hp-caption", `${modeCaption} · ${shown.length} 个 Engine 上屏${s.pet?.enabled !== false ? " + 小鹊桌宠" : ""}`));
  return stage;
}

export function renderSettingsView(body, actEl, ctx) {
  const { store, actions } = ctx;
  const s = store.settings;
  actEl.replaceChildren(el("span", "muted", "全部设置即时落盘并热同步到桌面 HUD 与小鹊桌宠"));

  if (!s) {
    body.replaceChildren(el("div", "empty-box", "正在加载设置…"));
    return;
  }

  if (!store.lifecycle && !lifecycleRequested && typeof actions.refreshLifecycle === "function") {
    lifecycleRequested = true;
    actions.refreshLifecycle(false).catch(() => {});
  }
  if (!store.doctor && !doctorRequested && typeof actions.refreshDoctor === "function") {
    doctorRequested = true;
    actions.refreshDoctor().catch(() => {});
  }

  const engines = resolveHudEngines({
    agents: store.agents,
    state: store.state,
    channel: store.channel,
    settings: s,
  });

  const lc = store.lifecycle;
  const upd = lc?.update ?? null;
  const ignoredVer = s.updates?.ignoredVersion || "";
  const hasVisibleUpdate = Boolean(upd?.available && upd?.latestVersion && upd.latestVersion !== ignoredVer);

  const shell = el("div", "settings-shell");
  const nav = el("aside", "settings-nav");
  nav.setAttribute("aria-label", "设置分栏导航");
  const stack = el("div", "settings-stack");

  // ═══════════════════════════════════════════════════════════
  // 组 1：桌面 HUD 形态与双屏适配（刘海屏 + 标准屏）
  // ═══════════════════════════════════════════════════════════
  const g1 = el("section", "s-group");
  g1.id = "sec-hud";
  const g1Head = el("div", "s-group-head");
  const desk = store.desktop;
  const dlState = desk?.download?.state;
  const deskBadge = desk?.alive
    ? el("span", "mh-pill ok", `原生浮窗运行中 · PID ${desk.pid}${desk.source === "cache" ? " · 缓存引擎" : ""}`)
    : dlState === "downloading"
      ? el("span", "mh-pill live", "正在从 GitHub Release 下载桌面引擎…")
      : !s.enabled
        ? el("span", "mh-pill", "已关闭")
        : !desk?.binary
          ? el("span", "mh-pill warn", desk?.download?.error ? `引擎下载失败：${desk.download.error}` : "未缓存桌面引擎")
          : desk?.failMark
            ? el("span", "mh-pill bad", `上次失败 (${ago(desk.failMark.at) || "此前"})`)
            : el("span", "mh-pill warn", desk?.reason || "未运行");
  g1Head.append(el("h2", "", "1. 桌面 HUD 浮窗与双屏适配"), deskBadge);
  g1.append(g1Head);

  const deskBtns = [];
  deskBtns.push(makeToggle(s.enabled !== false, async (next) => {
    actions.updateSettings({ enabled: next }, true);
    await actions.controlDesktop(next ? "start" : "stop");
  }));
  if (s.enabled !== false) {
    if (!desk?.binary) {
      const dlBtn = el("button", "mh-btn primary", dlState === "downloading" ? "下载中…" : "下载并启用桌面 HUD");
      dlBtn.type = "button";
      dlBtn.disabled = dlState === "downloading";
      dlBtn.addEventListener("click", async () => {
        dlBtn.disabled = true;
        dlBtn.textContent = "已受理，正在下载…";
        // 服务端不等下载完成就回 202 + accepted，真正进度要靠轮询 /api/desktop。
        // 旧实现同步等下载，被 Magpie 反代超时掐断后页面只看到 "Failed to fetch"。
        const res = await actions.controlDesktop("download");
        if (res?.error) {
          actions.toast?.({ title: "桌面 HUD 引擎获取失败", detail: res.error, kind: "bad" });
          dlBtn.disabled = false;
          dlBtn.textContent = "重试下载";
          return;
        }
        actions.toast?.({
          title: res?.alreadyRunning ? "下载已在进行中" : "已开始下载桌面 HUD 引擎",
          detail: "下载完成后会自动拉起；进度见本行状态。",
          kind: "info",
        });
        actions.refreshLifecycle?.(false);
        pollDesktopDownload(actions, dlBtn);
      });
      deskBtns.push(dlBtn);
    } else {
      const btn = el("button", "mh-btn", desk?.alive ? "重启浮窗" : "立即拉起");
      btn.type = "button";
      btn.addEventListener("click", async () => {
        btn.disabled = true;
        btn.textContent = "处理中…";
        await actions.controlDesktop(desk?.alive ? "restart" : "start");
      });
      deskBtns.push(btn);
    }
  }
  const hudPreviewLink = el("button", "mh-btn ghost", "浏览器预览 HUD");
  hudPreviewLink.type = "button";
  hudPreviewLink.addEventListener("click", () => window.open(pageUrl("hud.html"), "_blank", "noopener"));
  deskBtns.push(hudPreviewLink);
  g1.append(makeRow("启用桌面常驻 HUD", "关闭后会停止原生浮窗进程；单进程同时托管顶部 HUD 与小鹊桌宠", ...deskBtns));

  // 动态实时预览
  const prevRow = el("div", "s-row-item");
  prevRow.append(makeLivePreview(s, engines));
  g1.append(prevRow);

  // HUD 形态（严格双形态：常规屏 / 刘海屏）
  const modeSeg = el("div", "seg");
  const curMode = s.hudMode === "notch" || s.notch === true ? "notch" : "bar";
  for (const [val, lbl] of HUD_MODES) {
    const isOn = curMode === val;
    const b = el("button", isOn ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => {
      const patch = val === "notch"
        ? { hudMode: "notch", notch: true, position: "top-center" }
        : { hudMode: "bar", notch: false };
      actions.updateSettings(patch, true);
    });
    modeSeg.append(b);
  }
  g1.append(makeRow("HUD 展示形态", "仅保留「常规屏」悬浮胶囊与「刘海屏」双翼融合两种形态；双击 HUD 空白区或按 M 可随时秒切", modeSeg));

  // 右侧微环遥测显示密度（零臃肿占位，滚轮原地切换指标）
  const teleSeg = el("div", "seg");
  const curTele = s.hudTelemetryStyle === "minimal" ? "minimal" : "compact";
  for (const [tv, tl] of [["minimal", "极简微环"], ["compact", "紧凑微环 (推荐)"]]) {
    const b = el("button", curTele === tv ? "on" : "", tl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ hudTelemetryStyle: tv }, true));
    teleSeg.append(b);
  }
  g1.append(makeRow("HUD 右侧微环遥测", "收起态仅保留 ≤90px 微环单胶囊；滚轮切换 额度/Token/花费/重置，长按临时隐私脱敏", teleSeg));

  // 停靠位置（所有形态均支持自由移动与四边居中停靠）
  const posSeg = el("div", "seg");
  for (const [val, lbl] of POSITIONS) {
    const b = el("button", s.position === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => {
      actions.updateSettings({ position: val }, true);
    });
    posSeg.append(b);
  }
  g1.append(makeRow("HUD 停靠与悬浮位置", "所有形态均支持随意拖动；离四边中心约 5px 自动居中归位，常规屏贴左右边自动变竖状屏", posSeg));

  // 贴左右边框自动变竖状屏
  g1.append(makeRow(
    "触碰左右边框自动变竖状屏",
    "常规屏拖至屏幕左/右边框时自动变为 62px 精致竖状屏，拖离边框自动恢复超薄横屏",
    makeToggle(s.edgeAutoOrient !== false, (v) => actions.updateSettings({ edgeAutoOrient: v }, true)),
  ));

  // 四边磁吸配置
  g1.append(makeRow(
    "四边中心点磁吸归位",
    "拖动任意形态 HUD 靠近上下左右四边中心（~5px）时自动居中对齐",
    makeToggle(s.edgeSnap !== false, (v) => actions.updateSettings({ edgeSnap: v }, true)),
  ));

  const edgeState = s.edgeSnapEdges ?? { left: true, right: true, top: true, bottom: true };
  const edgeStrip = el("div", "edge-chip-row");
  for (const [ek, elbl] of [
    ["left", "左边缘"],
    ["right", "右边缘"],
    ["top", "上边缘"],
    ["bottom", "下边缘"],
  ]) {
    const on = edgeState[ek] !== false;
    const chip = el("button", `edge-chip${on ? " on" : ""}`, elbl);
    chip.type = "button";
    chip.addEventListener("click", () => {
      actions.updateSettings({ edgeSnapEdges: { [ek]: !on } }, true);
    });
    edgeStrip.append(chip);
  }
  g1.append(makeRow("允许吸附的屏幕边缘", "按需开启或屏蔽特定方向的边缘磁吸（预览框高亮边即时同步）", edgeStrip));

  const snapThRange = document.createElement("input");
  snapThRange.type = "range";
  snapThRange.min = "8";
  snapThRange.max = "80";
  snapThRange.step = "4";
  snapThRange.value = String(s.edgeSnapThreshold ?? 28);
  const stVal = el("span", "tabular", snapThRange.value + "px");
  snapThRange.addEventListener("input", () => { stVal.textContent = snapThRange.value + "px"; });
  snapThRange.addEventListener("change", () => actions.updateSettings({ edgeSnapThreshold: Number(snapThRange.value) }, true));
  const snapPreset = el("div", "seg");
  for (const [pv, pl] of [[16, "紧凑"], [28, "标准"], [48, "灵敏"]]) {
    const pb = el("button", Number(s.edgeSnapThreshold ?? 28) === pv ? "on" : "", pl);
    pb.type = "button";
    pb.addEventListener("click", () => actions.updateSettings({ edgeSnapThreshold: pv }, true));
    snapPreset.append(pb);
  }
  g1.append(makeRow("贴边吸附触发距离", "窗口边缘距离屏幕边小于该阈值（或拖出屏外）即触发磁吸", snapThRange, stVal, snapPreset));

  // 刘海安全区宽度（0 = 自适应紧凑灵动岛无空旷；>0 = 物理刘海避让宽度）
  const notchRange = document.createElement("input");
  notchRange.type = "range";
  notchRange.min = "0";
  notchRange.max = "340";
  notchRange.step = "10";
  notchRange.value = String(s.notchWidth ?? 0);
  const fmtNotchW = (v) => Number(v) <= 0 ? "自适应" : `${v}px`;
  const nwVal = el("span", "tabular", fmtNotchW(notchRange.value));
  notchRange.addEventListener("input", () => { nwVal.textContent = fmtNotchW(notchRange.value); });
  notchRange.addEventListener("change", () => actions.updateSettings({ notchWidth: Number(notchRange.value) }, true));
  g1.append(makeRow("刘海避让安全区宽度", "默认 0（自适应紧凑灵动岛，零空旷）；若屏幕带物理刘海可拉大避让宽度", notchRange, nwVal));

  // 多显示器
  const screens = store.displays?.screens ?? [];
  if (screens.length > 1) {
    const scSeg = el("div", "seg");
    const opts = [{ id: "", label: "主屏" }, ...screens.map((sc) => ({ id: sc.id, label: `${sc.name || sc.id.slice(0, 8)} ${sc.width}×${sc.height}` }))];
    for (const o of opts) {
      const b = el("button", (s.screen ?? "") === o.id ? "on" : "", o.label);
      b.type = "button";
      b.addEventListener("click", () => actions.updateSettings({ screen: o.id }, true));
      scSeg.append(b);
    }
    g1.append(makeRow("目标显示器", "选择桌面 HUD 与桌宠停靠的屏幕", scSeg));
  }

  // 透明度
  const range = document.createElement("input");
  range.type = "range";
  range.min = "25";
  range.max = "100";
  range.step = "1";
  range.value = String(Math.round((s.opacity ?? 0.94) * 100));
  const rVal = el("span", "tabular", range.value + "%");
  range.addEventListener("input", () => { rVal.textContent = range.value + "%"; });
  range.addEventListener("change", () => actions.updateSettings({ opacity: Number(range.value) / 100 }, true));
  g1.append(makeRow("玻璃背景不透明度", "支持 25%–100% 实时调节（推荐 80%–96%）；也可直接在 HUD 展开面板底栏滑动调整", range, rVal));

  g1.append(makeRow("标准屏吸边半隐藏", "平时柔和半透明不打扰，鼠标悬停瞬间恢复 100% 清晰", makeToggle(!!s.edgeAutoHide, (v) => actions.updateSettings({ edgeAutoHide: v }, true))));
  g1.append(makeRow("窗口总在最前", "开启后 HUD 与小鹊桌宠悬浮在所有普通应用窗口之上（全屏视频自动退让）", makeToggle(s.alwaysOnTop !== false, (v) => actions.updateSettings({ alwaysOnTop: v }, true))));
  stack.append(g1);

  // ═══════════════════════════════════════════════════════════
  // 组 2：多 Engine 发现与 HUD 上屏编排器（与宿主 Magpie 对齐）
  // ═══════════════════════════════════════════════════════════
  const g2 = el("section", "s-group");
  g2.id = "sec-engines";
  const allAgents = store.agents?.agents ?? [];
  const installedCount = allAgents.filter((a) => a.installed).length;
  const runningProcsCount = allAgents.filter((a) => a.running).length;
  const g2Head = el("div", "s-group-head");
  const g2HeadRight = el("div", "s-ctrl");
  g2HeadRight.append(el("span", "mh-pill ok", `已检出 ${installedCount} / ${allAgents.length} · 运行中 ${runningProcsCount}`));
  const rescanBtn = el("button", "mh-btn ghost xs");
  rescanBtn.type = "button";
  rescanBtn.append(uiIcon("refresh", 12), el("span", "", "重新扫描"));
  rescanBtn.addEventListener("click", async () => {
    rescanBtn.disabled = true;
    await actions.refreshAgents?.(true);
    rescanBtn.disabled = false;
  });
  g2HeadRight.append(rescanBtn);
  g2Head.append(el("h2", "", "2. 多 Engine 发现与 HUD 上屏编排"), g2HeadRight);
  g2.append(g2Head);

  // 当前上屏 Engine 排序条
  const pinnedList = Array.isArray(s.hudAgents) ? s.hudAgents : [];
  const activeHudOrder = pinnedList.length ? pinnedList : engines.shown.map((e) => e.id);
  const orderWrap = el("div", "hud-order-strip");
  activeHudOrder.forEach((eid, idx) => {
    const info = engines.all.find((e) => e.id === eid) ?? { id: eid, name: clientMeta(eid).name, color: clientMeta(eid).color };
    const pill = el("div", "hud-order-pill");
    pill.append(agentAvatar(eid, 18), el("span", "", clientMeta(eid).short || info.name));
    const mvL = el("button", "ord-btn", "‹");
    mvL.type = "button";
    mvL.disabled = idx === 0;
    mvL.title = "前移";
    mvL.addEventListener("click", () => {
      const next = activeHudOrder.slice();
      [next[idx - 1], next[idx]] = [next[idx], next[idx - 1]];
      actions.updateSettings({ hudAgents: next }, true);
    });
    const mvR = el("button", "ord-btn", "›");
    mvR.type = "button";
    mvR.disabled = idx === activeHudOrder.length - 1;
    mvR.title = "后移";
    mvR.addEventListener("click", () => {
      const next = activeHudOrder.slice();
      [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
      actions.updateSettings({ hudAgents: next }, true);
    });
    const del = el("button", "ord-btn del", "×");
    del.type = "button";
    del.title = "从 HUD 移除";
    del.addEventListener("click", () => {
      const next = activeHudOrder.filter((x) => x !== eid);
      actions.updateSettings({ hudAgents: next }, true);
    });
    pill.append(mvL, mvR, del);
    orderWrap.append(pill);
  });
  const resetOrder = el("button", "mh-btn ghost xs", "恢复智能推荐");
  resetOrder.type = "button";
  resetOrder.disabled = pinnedList.length === 0;
  resetOrder.addEventListener("click", () => actions.updateSettings({ hudAgents: [] }, true));
  g2.append(makeRow(
    pinnedList.length ? `已固定到 HUD 的 Engine（${pinnedList.length} 个）` : `当前 HUD 自动精选（${activeHudOrder.length} 个）`,
    "支持左右调序或增删；在下方点选任意已安装 Agent 即可自由控制谁上屏",
    orderWrap,
    resetOrder,
  ));

  // HUD 最多展示数量 + 仅展示活跃开关
  const maxSeg = el("div", "seg");
  for (const n of [4, 6, 8, 10]) {
    const b = el("button", (s.hudMaxEngines ?? 6) === n ? "on" : "", `${n} 个`);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ hudMaxEngines: n }, true));
    maxSeg.append(b);
  }
  g2.append(makeRow("HUD 最大显示 Engine 数", "灵动药丸、刘海双翼与圆形星环同时呈现的上限", maxSeg));
  g2.append(makeRow(
    "HUD 仅展示真正在工作的 Engine（推荐）",
    "严格真工作优先：仅展示正在生成、待审批或 3 分钟内刚完成的 Engine；下方「钉选」的常用 Engine 始终保留",
    makeToggle(s.hudShowOnlyActive !== false, (v) => actions.updateSettings({ hudShowOnlyActive: v }, true)),
  ));
  g2.append(makeRow(
    "将后台挂机进程也显示在 HUD 顶栏",
    "默认关闭：仅打开 IDE/CLI 进程但无活跃任务时收纳进展开抽屉「已打开·空闲」，不挤占顶栏",
    makeToggle(s.hudShowBackgroundProcs === true, (v) => actions.updateSettings({ hudShowBackgroundProcs: v }, true)),
  ));

  // 本机全部已检测 Agent 交互卡片矩阵
  const filterBar = el("div", "s-row-item");
  const fSeg = el("div", "seg");
  for (const [fid, flbl] of [["installed", `已安装 (${installedCount})`], ["running", `运行/有会话`], ["all", `宿主全量 (${allAgents.length})`]]) {
    const b = el("button", engineFilterTab === fid ? "on" : "", flbl);
    b.type = "button";
    b.addEventListener("click", () => {
      engineFilterTab = fid;
      renderSettingsView(body, actEl, ctx);
    });
    fSeg.append(b);
  }
  filterBar.append(el("span", "muted", "点击「钉选」可让某个 Agent 空闲时也常驻桌面 HUD，点击「前置/打开」直达目标窗口"), fSeg);
  g2.append(filterBar);

  const engGridWrap = el("div", "s-row-item");
  const engGrid = el("div", "eng-manager-grid");
  const pinnedAlways = new Set((Array.isArray(s.hudPinnedAgents) ? s.hudPinnedAgents : []).map((x) => String(x).toLowerCase()));
  const baseRows = engines.all.filter((e) => {
    if (engineFilterTab === "installed") return e.installed || e.totalSessions > 0 || e.runningProc;
    if (engineFilterTab === "running") return e.runningProc || e.runningSessions > 0 || e.totalSessions > 0 || e.waitingCount > 0;
    return true;
  });

  for (const eng of baseRows.slice(0, 48)) {
    const isOnHud = activeHudOrder.includes(eng.id);
    const isPinned = pinnedAlways.has(eng.id);
    const card = el("div", "eng-mgr-card" + (isOnHud || isPinned ? " on-hud" : ""));
    const top = el("div", "eng-mgr-top");
    const left = el("div", "eng-mgr-id");
    left.append(agentAvatar(eng.id, 24));
    const txt = el("div", "eng-mgr-txt");
    txt.append(el("b", "", eng.name));
    const subBits = [
      statusLabel(eng.status),
      eng.totalSessions > 0 ? `${eng.totalSessions} 会话` : null,
      eng.magpieModel ? eng.magpieModel : null,
    ].filter(Boolean);
    txt.append(el("span", "", subBits.join(" · ")));
    left.append(txt);

    const right = el("div", "eng-mgr-acts");
    const launchBtn = el("button", "mh-btn ghost xs", eng.runningProc ? "前置" : "打开");
    launchBtn.type = "button";
    launchBtn.addEventListener("click", async () => {
      launchBtn.disabled = true;
      await api.launchAgent({
        client: eng.id,
        sessionId: eng.latestSession?.id || "",
        project: eng.latestSession?.project || "",
        mode: "focus",
      });
      setTimeout(() => { launchBtn.disabled = false; }, 900);
    });

    const alwaysBtn = el("button", "chip-btn" + (isPinned ? " on" : ""), isPinned ? "已钉选" : "钉选");
    alwaysBtn.type = "button";
    alwaysBtn.title = "空闲时也固定显示在桌面 HUD";
    alwaysBtn.addEventListener("click", () => {
      const next = isPinned
        ? [...pinnedAlways].filter((x) => x !== eng.id)
        : [...pinnedAlways, eng.id];
      actions.updateSettings({ hudPinnedAgents: next }, true);
    });
    right.append(launchBtn, alwaysBtn);
    top.append(left, right);
    card.append(top);
    engGrid.append(card);
  }
  engGridWrap.append(engGrid);
  g2.append(engGridWrap);
  stack.append(g2);

  stack.append(renderRemoteHubSection({ actions }));

  // ═══════════════════════════════════════════════════════════
  // 组 3：互动桌宠「小鹊（Pip）」工坊
  // ═══════════════════════════════════════════════════════════
  const petCfg = s.pet ?? {};
  const g3 = el("section", "s-group");
  g3.id = "sec-pet";
  const g3Head = el("div", "s-group-head");
  g3Head.append(
    el("h2", "", "3. 互动桌宠「小鹊」工坊"),
    el("span", "mh-pill " + (petCfg.enabled !== false ? "ok" : ""), petCfg.enabled !== false ? "已启用" : "已关闭"),
  );
  g3.append(g3Head);

  const petPreviewWin = el("button", "mh-btn ghost", "浏览器预览小鹊");
  petPreviewWin.type = "button";
  petPreviewWin.addEventListener("click", () => window.open(pageUrl("pet.html"), "_blank", "noopener"));
  const resetPetPos = el("button", "mh-btn ghost", "归位右下角");
  resetPetPos.type = "button";
  resetPetPos.addEventListener("click", () => actions.updateSettings({ pet: { x: -1, y: -1 } }, true));
  g3.append(makeRow(
    "启用独立互动桌宠",
    "与顶部 HUD 双窗并存；支持快捷键 T（管家卡）、D（桌面待办清单）、S（打盹/唤醒）、Space（摸头）",
    makeToggle(petCfg.enabled !== false, (v) => actions.updateSettings({ pet: { enabled: v } }, true)),
    resetPetPos,
    petPreviewWin,
  ));
  g3.append(makeRow(
    "打盹勿扰模式（桌面快捷键 S）",
    "开启后小鹊安静蜷缩并暂停主动碎碎念；单击本体、按 S 或收到新审批时自动唤醒",
    makeToggle(!!petCfg.sleep, (v) => actions.updateSettings({ pet: { sleep: v } }, true)),
  ));

  // 4 套皮肤实景动态卡片 + 情绪预览切换
  const skinRow = el("div", "s-row-item");
  const moodBar = el("div", "pet-mood-bar");
  moodBar.append(el("span", "muted", "选择形象皮肤 · 试看情绪动效："));
  const moodSeg = el("div", "seg");
  for (const [mid, mlbl] of [["idle", "空闲"], ["working", "工作中"], ["waiting", "待审批"], ["happy", "摸头开心"], ["sleep", "打盹"]]) {
    const b = el("button", petPreviewMood === mid ? "on" : "", mlbl);
    b.type = "button";
    b.addEventListener("click", () => {
      petPreviewMood = mid;
      renderSettingsView(body, actEl, ctx);
    });
    moodSeg.append(b);
  }
  moodBar.append(moodSeg);

  const skinGrid = el("div", "pet-skin-grid");
  const previewPose = previewPoseForMood(petPreviewMood);
  for (const sk of PET_SKIN_META) {
    const active = (petCfg.skin || "real") === sk.id;
    const card = el("button", "pet-skin-card" + (active ? " on" : ""));
    card.type = "button";
    card.append(buildPetSvg(sk.id, petPreviewMood, 58, previewPose), el("b", "", sk.name), el("span", "", sk.desc));
    card.addEventListener("click", () => {
      playSound("pet", s.sound);
      actions.updateSettings({ pet: { skin: sk.id } }, true);
    });
    skinGrid.append(card);
  }
  const skinCol = el("div");
  skinCol.style.width = "100%";
  skinCol.style.display = "grid";
  skinCol.style.gap = "10px";
  skinCol.append(moodBar, skinGrid);
  skinRow.append(skinCol);
  g3.append(skinRow);

  const sizeSeg = el("div", "seg");
  const curScale = Number(petCfg.scale ?? (petCfg.size === "sm" ? 76 : petCfg.size === "lg" ? 112 : 94));
  for (const [sv, spx, sl] of [["sm", 76, "精致 76"], ["md", 94, "标准 94"], ["lg", 112, "大号 112"]]) {
    const b = el("button", Math.abs(curScale - spx) <= 4 ? "on" : "", sl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ pet: { size: sv, scale: spx } }, true));
    sizeSeg.append(b);
  }
  const scaleRange = document.createElement("input");
  scaleRange.type = "range";
  scaleRange.min = "64";
  scaleRange.max = "140";
  scaleRange.step = "2";
  scaleRange.value = String(curScale);
  const scaleVal = el("span", "tabular", `${curScale}px`);
  scaleRange.addEventListener("input", () => { scaleVal.textContent = `${scaleRange.value}px`; });
  scaleRange.addEventListener("change", () => actions.updateSettings({ pet: { scale: Number(scaleRange.value) } }, true));
  g3.append(makeRow("桌宠尺寸（支持滚轮无级缩放）", "64px–140px 无级缩放，鼠标悬停小鹊滚动滚轮也可随时调整", sizeSeg, scaleRange, scaleVal));

  g3.append(makeRow(
    "物理抛掷弹跳与速度挤压",
    "启用后支持重力抛掷、四边/HUD 顶边物理反弹与按撞击速度换算的 Q 弹挤压回弹",
    makeToggle(petCfg.physicsThrow !== false, (v) => actions.updateSettings({ pet: { physicsThrow: v } }, true)),
  ));

  const dblSeg = el("div", "seg");
  const curDbl = petCfg.dblClickAction || "pet";
  for (const [dv, dl] of [["pet", "摸头互动"], ["chat", "打开聊天"], ["continuous", "开关长语音"]]) {
    const b = el("button", curDbl === dv ? "on" : "", dl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ pet: { dblClickAction: dv } }, true));
    dblSeg.append(b);
  }
  g3.append(makeRow("双击小鹊本体动作", "单击开管家卡，长按直接按住说话，双击动作可按习惯自定义", dblSeg));

  const focusSeg = el("div", "seg");
  const curFocus = Number(petCfg.focusMinutes ?? 25);
  for (const [fm, fl] of [[15, "15 分钟"], [25, "25 分钟 (标准)"], [45, "45 分钟"], [60, "60 分钟"]]) {
    const b = el("button", curFocus === fm ? "on" : "", fl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ pet: { focusMinutes: fm } }, true));
    focusSeg.append(b);
  }
  g3.append(makeRow("番茄专注默认时长（快捷键 P）", "专注期间自动静音非紧急闲聊，底部胶囊倒计时，完成后衔枝报喜 +5 亲密度", focusSeg));

  g3.append(makeRow(
    "气泡等待语音播报完毕",
    "开启 TTS 朗读时，气泡会自动等待小鹊说完再淡出，绝不出现「字没了还在说话」",
    makeToggle(petCfg.bubbleWaitVoice !== false, (v) => actions.updateSettings({ pet: { bubbleWaitVoice: v } }, true)),
  ));
  g3.append(makeRow(
    "打盹说梦话与 8 态工具级播报",
    "睡觉时偶尔轻声冒一句梦话（不发声）；工作时精确播报改文件/跑长命令/翻代码等状态",
    makeToggle(petCfg.dreamChatter !== false, (v) => actions.updateSettings({ pet: { dreamChatter: v } }, true)),
    makeToggle(petCfg.workChatter !== false, (v) => actions.updateSettings({ pet: { workChatter: v } }, true)),
  ));

  const menuChipDefs = [
    ["chat", "聊天"],
    ["todos", "待办"],
    ["notes", "便签"],
    ["focus", "专注"],
    ["feed", "投喂"],
    ["fly", "自由飞"],
    ["summon", "唤到光标"],
    ["voice", "语音模式"],
    ["skin", "换肤"],
    ["sleep", "睡觉"],
    ["clickThrough", "穿透"],
  ];
  const curMenuSet = new Set(Array.isArray(petCfg.menuItems) ? petCfg.menuItems : menuChipDefs.map((x) => x[0]));
  const menuStrip = el("div", "edge-chip-row");
  for (const [mid, mlbl] of menuChipDefs) {
    const on = curMenuSet.has(mid);
    const chip = el("button", `edge-chip${on ? " on" : ""}`, mlbl);
    chip.type = "button";
    chip.addEventListener("click", () => {
      const next = new Set(curMenuSet);
      if (on) next.delete(mid);
      else next.add(mid);
      actions.updateSettings({ pet: { menuItems: [...next] } }, true);
    });
    menuStrip.append(chip);
  }
  g3.append(makeRow("自定义右键菜单项", "按需勾选小鹊右键菜单中展示的功能入口，保持清爽趁手", menuStrip));
  g3.append(makeRow(
    "自由飞翔与桌面巡航",
    "开启后小鹊会自主起飞、展翅滑翔、沿屏幕边缘蹦跳，按 C 随时唤回光标旁",
    makeToggle(petCfg.freeFlight !== false, (v) => actions.updateSettings({ pet: { freeFlight: v } }, true)),
  ));
  const flightSeg = el("div", "seg");
  for (const [fv, fl] of [["off", "静止停栖"], ["calm", "舒缓巡游"], ["lively", "活泼高频"]]) {
    const b = el("button", (petCfg.flightMode || "calm") === fv ? "on" : "", fl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ pet: { flightMode: fv, freeFlight: fv !== "off" } }, true));
    flightSeg.append(b);
  }
  g3.append(makeRow("巡航活跃频率", "控制小鹊自主起飞、停靠边缘与理羽歪头的节奏", flightSeg));
  g3.append(makeRow(
    "允许停栖在 HUD 栏边缘",
    "开启后小鹊会精准飞到顶部/底部 HUD 边缘停栖互动",
    makeToggle(petCfg.perchOnHud !== false, (v) => actions.updateSettings({ pet: { perchOnHud: v } }, true)),
  ));
  g3.append(makeRow(
    "桌宠鼠标穿透（快捷键 X）",
    "穿透底层窗口不挡操作；按住 Alt+Shift 可随时临时暂停穿透点选小鹊",
    makeToggle(!!petCfg.clickThrough, (v) => actions.updateSettings({ pet: { clickThrough: v } }, true)),
  ));
  const testSpeakBtn = el("button", "mh-btn ghost xs", "试听小鹊说话");
  testSpeakBtn.type = "button";
  testSpeakBtn.addEventListener("click", async () => {
    testSpeakBtn.disabled = true;
    await api.petSpeak("啾啾！我是桌面林间喜鹊小鹊，语音播报已就绪！", {
      rate: petCfg.voiceRate ?? 1.08,
      volume: petCfg.voiceVolume ?? 0.9,
    });
    setTimeout(() => { testSpeakBtn.disabled = false; }, 1200);
  });
  g3.append(makeRow(
    "小鹊开口说话（语音播报 TTS）",
    "支持双引擎（浏览器语音 + Windows SAPI 原生朗读），对话回复与点播均可开口发声",
    makeToggle(petCfg.voiceEnabled !== false, (v) => actions.updateSettings({ pet: { voiceEnabled: v } }, true)),
    testSpeakBtn,
  ));
  g3.append(makeRow(
    "审批 / 任务完成自动语音播报",
    "开启后收到 Agent 审批、任务完成或对话回复时小鹊会自动朗读播报",
    makeToggle(!!petCfg.voiceAutoSpeak, (v) => actions.updateSettings({ pet: { voiceAutoSpeak: v } }, true)),
  ));
  const vrRange = document.createElement("input");
  vrRange.type = "range";
  vrRange.min = "70";
  vrRange.max = "160";
  vrRange.step = "5";
  vrRange.value = String(Math.round((petCfg.voiceRate ?? 1.08) * 100));
  const vrVal = el("span", "tabular", (Number(vrRange.value) / 100).toFixed(2) + "×");
  vrRange.addEventListener("input", () => { vrVal.textContent = (Number(vrRange.value) / 100).toFixed(2) + "×"; });
  vrRange.addEventListener("change", () => actions.updateSettings({ pet: { voiceRate: Number(vrRange.value) / 100 } }, true));
  g3.append(makeRow("小鹊语速", "调节语音播报节奏（推荐 1.00×–1.15×）", vrRange, vrVal));

  // ── 语音输入模式、双引擎识别、VAD 与全局系统快捷键（v8 Phase 2） ──
  const curVoiceMode = petCfg.voiceMode || "ptt";
  const voiceModeSeg = el("div", "seg");
  for (const [vmId, vmLbl] of [
    ["off", "彻底关闭"],
    ["ptt", "按住说"],
    ["continuous", "长语音"],
    ["hybrid", "智能混合"],
  ]) {
    const b = el("button", curVoiceMode === vmId ? "on" : "", vmLbl);
    b.type = "button";
    b.addEventListener("click", async () => {
      actions.updateSettings({ pet: { voiceMode: vmId } }, true);
      if (vmId === "off") {
        await api.voiceStop({ hard: true });
        actions.toast?.({ title: "语音模式已彻底关闭", detail: "麦克风与离线识别进程均已释放", kind: "info" });
      }
    });
    voiceModeSeg.append(b);
  }
  const voiceCheckBtn = el("button", "mh-btn ghost xs", "检测语音引擎");
  voiceCheckBtn.type = "button";
  voiceCheckBtn.addEventListener("click", async () => {
    voiceCheckBtn.disabled = true;
    const st = await api.voiceStatus();
    voiceCheckBtn.disabled = false;
    if (!st) {
      actions.toast?.({ title: "语音状态读取失败", kind: "bad" });
      return;
    }
    if (!st.enabled) {
      actions.toast?.({ title: "语音模式当前为「彻底关闭」", detail: "切换到按住说/长语音/智能混合即可启用", kind: "info" });
      return;
    }
    actions.toast?.({
      title: `当前识别引擎：${st.effectiveEngine === "api" ? "OpenAI 兼容 API" : "Windows 离线 SAPI"}`,
      detail: st.effectiveEngine === "api"
        ? (st.api?.url || "未配置 API 地址")
        : (st.sapi?.supported ? `Windows 原生离线识别可用（状态：${st.sapi.phase}）` : (st.sapi?.detail || "不可用")),
      kind: st.available ? "ok" : "warn",
    });
  });
  g3.append(makeRow(
    "语音输入模式（STT）",
    "「彻底关闭」可完全停麦并终止识别进程；「智能混合」同一热键短按切长语音、长按即时说话",
    voiceModeSeg,
    voiceCheckBtn,
  ));

  g3.append(makeRow(
    "长语音开口打断播报（Barge-in）",
    "长语音持续聆听期间，你一开口说话自动打断小鹊当前朗读，交流更自然",
    makeToggle(petCfg.voiceBargeIn !== false, (v) => actions.updateSettings({ pet: { voiceBargeIn: v } }, true)),
  ));

  const sttEngSeg = el("div", "seg");
  const curSttEng = petCfg.sttEngine || "auto";
  for (const [eid, elbl] of [["auto", "自动优先"], ["sapi", "Windows 离线"], ["api", "转写 API"]]) {
    const b = el("button", curSttEng === eid ? "on" : "", elbl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ pet: { sttEngine: eid } }, true));
    sttEngSeg.append(b);
  }
  const sttLangSeg = el("div", "seg");
  const curSttLang = petCfg.sttLanguage || "zh";
  for (const [lid, llbl] of [["zh", "中文"], ["en", "英文"], ["auto", "自动"]]) {
    const b = el("button", curSttLang === lid ? "on" : "", llbl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ pet: { sttLanguage: lid } }, true));
    sttLangSeg.append(b);
  }
  g3.append(makeRow(
    "语音识别引擎与语言",
    "自动模式：配置了转写 API 则优先高精度 API，否则默认使用 Windows 原生零下载离线 SAPI",
    sttEngSeg,
    sttLangSeg,
  ));

  const sttUrlInp = document.createElement("input");
  sttUrlInp.type = "text";
  sttUrlInp.className = "s-text-input";
  sttUrlInp.placeholder = "可选：https://api.openai.com/v1 或本地 Whisper / Groq 端点";
  sttUrlInp.value = petCfg.sttApiBaseUrl || "";
  sttUrlInp.addEventListener("change", () => actions.updateSettings({ pet: { sttApiBaseUrl: sttUrlInp.value.trim() } }, true));

  const sttModelInp = document.createElement("input");
  sttModelInp.type = "text";
  sttModelInp.className = "s-text-input sm";
  sttModelInp.placeholder = "模型（whisper-1）";
  sttModelInp.value = petCfg.sttApiModel || "whisper-1";
  sttModelInp.addEventListener("change", () => actions.updateSettings({ pet: { sttApiModel: sttModelInp.value.trim() || "whisper-1" } }, true));

  const sttKeyInp = document.createElement("input");
  sttKeyInp.type = "password";
  sttKeyInp.className = "s-text-input sm";
  sttKeyInp.placeholder = "API Key（可选）";
  sttKeyInp.value = petCfg.sttApiKey || "";
  sttKeyInp.addEventListener("change", () => actions.updateSettings({ pet: { sttApiKey: sttKeyInp.value.trim() } }, true));
  g3.append(makeRow(
    "OpenAI 兼容转写 API（可选）",
    "填后即可接入本地 Whisper / FunASR / Groq / OpenAI 等高精度语音转写，失败自动回落离线 SAPI",
    sttUrlInp,
    sttModelInp,
    sttKeyInp,
  ));

  const vadDbRange = document.createElement("input");
  vadDbRange.type = "range";
  vadDbRange.min = "-58";
  vadDbRange.max = "-20";
  vadDbRange.step = "2";
  vadDbRange.value = String(petCfg.vadThresholdDb ?? -40);
  const vadDbVal = el("span", "tabular", `${vadDbRange.value} dB`);
  vadDbRange.addEventListener("input", () => { vadDbVal.textContent = `${vadDbRange.value} dB`; });
  vadDbRange.addEventListener("change", () => actions.updateSettings({ pet: { vadThresholdDb: Number(vadDbRange.value) } }, true));

  const vadSilRange = document.createElement("input");
  vadSilRange.type = "range";
  vadSilRange.min = "700";
  vadSilRange.max = "3200";
  vadSilRange.step = "100";
  vadSilRange.value = String(petCfg.vadSilenceMs ?? 1400);
  const vadSilVal = el("span", "tabular", `${(Number(vadSilRange.value) / 1000).toFixed(1)}s`);
  vadSilRange.addEventListener("input", () => { vadSilVal.textContent = `${(Number(vadSilRange.value) / 1000).toFixed(1)}s`; });
  vadSilRange.addEventListener("change", () => actions.updateSettings({ pet: { vadSilenceMs: Number(vadSilRange.value) } }, true));
  g3.append(makeRow(
    "长语音双门限 VAD 灵敏度与停顿窗",
    "环境吵可调高门限（如 -32 dB）；思考停顿较长可拉长结句静音窗（默认 1.4s 不断句）",
    vadDbRange,
    vadDbVal,
    vadSilRange,
    vadSilVal,
  ));

  const hkCfg = s.hotkeys ?? { enabled: true, voice: "RightAlt", toggleHud: "Alt+Space", summonPet: "Alt+Shift+P" };
  const hkCap = store.displays?.hotkeyCapability ?? null;
  const hkUnsupported = hkCap && hkCap.supported === false;
  const hkDesc = hkUnsupported
    ? `当前环境不支持全局热键：${hkCap.reason || "受限桌面环境，已自动降级为仅聚焦可用"}`
    : `开启后无需聚焦窗口即可触发语音、显隐 HUD 或唤宠；任意时刻 400ms 内连按两次 Esc 可急停静音闭麦并归位${hkCap?.reason ? `（${hkCap.reason}）` : ""}`;
  const hkToggle = makeToggle(!hkUnsupported && hkCfg.enabled !== false, (v) => actions.updateSettings({ hotkeys: { enabled: v } }, true));
  if (hkUnsupported) {
    hkToggle.disabled = true;
    hkToggle.style.opacity = "0.5";
  }
  g3.append(makeRow(
    hkUnsupported ? "启用全局系统快捷键（当前平台受限）" : "启用全局系统快捷键",
    hkDesc,
    hkToggle,
  ));

  const hkVoiceInp = document.createElement("input");
  hkVoiceInp.type = "text";
  hkVoiceInp.className = "s-text-input sm";
  hkVoiceInp.placeholder = "RightAlt / LeftAlt*2 / F8";
  hkVoiceInp.value = hkCfg.voice ?? "RightAlt";
  if (hkUnsupported) hkVoiceInp.disabled = true;
  hkVoiceInp.addEventListener("change", () => actions.updateSettings({ hotkeys: { voice: hkVoiceInp.value.trim() } }, true));
  const hkVoicePresets = el("div", "seg");
  for (const [hkVal, hkLbl] of [["RightAlt", "右 Alt"], ["LeftAlt*2", "双击左 Alt"], ["F8", "F8"], ["Mouse4", "侧键 M4"]]) {
    const pb = el("button", (hkCfg.voice || "") === hkVal ? "on" : "", hkLbl);
    pb.type = "button";
    if (hkUnsupported) pb.disabled = true;
    pb.addEventListener("click", () => actions.updateSettings({ hotkeys: { voice: hkVal } }, true));
    hkVoicePresets.append(pb);
  }
  g3.append(makeRow(
    "全局语音快捷键",
    "支持单键、组合键（Ctrl+Shift+Space）、连击（LeftAlt*2）与鼠标侧键（Mouse4/Mouse5）",
    hkVoiceInp,
    hkVoicePresets,
  ));

  const hkHudInp = document.createElement("input");
  hkHudInp.type = "text";
  hkHudInp.className = "s-text-input sm";
  hkHudInp.placeholder = "HUD 显隐：Alt+Space";
  hkHudInp.value = hkCfg.toggleHud ?? "Alt+Space";
  if (hkUnsupported) hkHudInp.disabled = true;
  hkHudInp.addEventListener("change", () => actions.updateSettings({ hotkeys: { toggleHud: hkHudInp.value.trim() } }, true));

  const hkPetInp = document.createElement("input");
  hkPetInp.type = "text";
  hkPetInp.className = "s-text-input sm";
  hkPetInp.placeholder = "唤宠：Alt+Shift+P";
  hkPetInp.value = hkCfg.summonPet ?? "Alt+Shift+P";
  if (hkUnsupported) hkPetInp.disabled = true;
  hkPetInp.addEventListener("change", () => actions.updateSettings({ hotkeys: { summonPet: hkPetInp.value.trim() } }, true));
  g3.append(makeRow(
    "全局 HUD / 唤宠快捷键",
    "左侧控制 HUD 展开或从隐藏唤出，右侧召唤小鹊直接飞到鼠标光标旁（留空可禁用单项）",
    hkHudInp,
    hkPetInp,
  ));

  const epInput = document.createElement("input");
  epInput.type = "text";
  epInput.className = "s-text-input";
  epInput.placeholder = "留空自动探测本机 Ollama，或填 http://127.0.0.1:11434/v1/chat/completions";
  epInput.value = petCfg.chatEndpoint || "";
  epInput.addEventListener("change", () => actions.updateSettings({ pet: { chatEndpoint: epInput.value.trim() } }, true));
  const mdlInput = document.createElement("input");
  mdlInput.type = "text";
  mdlInput.className = "s-text-input sm";
  mdlInput.placeholder = "模型名（可选）";
  mdlInput.value = petCfg.chatModel || "";
  mdlInput.addEventListener("change", () => actions.updateSettings({ pet: { chatModel: mdlInput.value.trim() } }, true));
  g3.append(makeRow(
    "小鹊自由对话模型（可选）",
    "内建指令大脑零配置即可查状态/查额度/记待办/审批/跳会话；接入本地 Ollama 或 OpenAI 兼容端点解锁自由闲聊",
    epInput,
    mdlInput,
  ));
  g3.append(makeRow("有审批/提问时自动弹气泡", "无需切换窗口，直接在小鹊头顶一键允许/拒绝或回复", makeToggle(petCfg.autoBubble !== false, (v) => actions.updateSettings({ pet: { autoBubble: v } }, true))));
  g3.append(makeRow("单击展开圆形 Engine 快捷环", "以小鹊为中心呈圆形展开已选 Engine，点击即控", makeToggle(petCfg.showRing !== false, (v) => actions.updateSettings({ pet: { showRing: v } }, true))));
  stack.append(g3);

  // ═══════════════════════════════════════════════════════════
  // 组 4：系统通知与声音提醒中心
  // ═══════════════════════════════════════════════════════════
  const notif = s.notifications ?? {};
  const snd = s.sound ?? {};
  const g4 = el("section", "s-group");
  g4.id = "sec-notify";
  const g4Head = el("div", "s-group-head");
  g4Head.append(el("h2", "", "4. 系统通知与声音提醒"), el("span", "mh-pill " + (notif.enabled !== false ? "ok" : ""), notif.enabled !== false ? "通知开启" : "已静音"));
  g4.append(g4Head);

  const testToastBtn = el("button", "mh-btn", "测试系统通知");
  testToastBtn.type = "button";
  testToastBtn.addEventListener("click", async () => {
    testToastBtn.disabled = true;
    testToastBtn.textContent = "已发送…";
    await dispatchAlert({
      event: "approval",
      title: "鹊楼 Magpie HUD · 通知测试",
      body: "系统桌面通知与提示音工作正常！有审批或任务完成时会第一时间提醒你。",
      settings: s,
      force: true,
    });
    setTimeout(() => { testToastBtn.disabled = false; testToastBtn.textContent = "测试系统通知"; }, 1400);
  });
  g4.append(makeRow("系统桌面通知（Windows Toast / macOS）", "即使切到其他应用或最小化 Magpie，也能第一时间收到桌面通知", makeToggle(notif.enabled !== false, (v) => actions.updateSettings({ notifications: { enabled: v } }, true)), testToastBtn));

  // 分事件开关
  const evWrap = el("div", "s-ctrl");
  for (const [k, lbl] of [["onApproval", "权限审批"], ["onQuestion", "Agent 提问"], ["onComplete", "长任务完成"], ["onQuota", "额度告急"]]) {
    const on = notif[k] !== false;
    const b = el("button", "chip-btn" + (on ? " on" : ""), lbl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ notifications: { [k]: !on } }, true));
    evWrap.append(b);
  }
  g4.append(makeRow("触发提醒的事件类型", "按需自由组合，避免无意义打扰", evWrap));

  // 音效选择 + 试听
  const sndSeg = el("div", "seg");
  for (const [val, lbl] of SOUND_OPTS) {
    const b = el("button", (snd.preset || "magpie") === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => {
      actions.updateSettings({ sound: { preset: val, enabled: val !== "mute" } }, true);
      if (val !== "mute") playSound("approval", { ...snd, preset: val, enabled: true });
    });
    sndSeg.append(b);
  }
  const testSndBtn = el("button", "mh-btn ghost", "试听");
  testSndBtn.type = "button";
  testSndBtn.addEventListener("click", () => playSound("approval", { ...snd, enabled: true }));
  g4.append(makeRow("声音提醒主题", "内置 Web Audio 零依赖质感合成音效", makeToggle(snd.enabled !== false, (v) => actions.updateSettings({ sound: { enabled: v } }, true)), sndSeg, testSndBtn));

  const volRange = document.createElement("input");
  volRange.type = "range";
  volRange.min = "10";
  volRange.max = "100";
  volRange.value = String(Math.round((snd.volume ?? 0.72) * 100));
  const vVal = el("span", "tabular", volRange.value + "%");
  volRange.addEventListener("input", () => { vVal.textContent = volRange.value + "%"; });
  volRange.addEventListener("change", () => {
    const vol = Number(volRange.value) / 100;
    actions.updateSettings({ sound: { volume: vol } }, true);
    playSound("complete", { ...snd, volume: vol, enabled: true });
  });
  g4.append(makeRow("提醒音量", "拖动松手时自动试播确认音量", volRange, vVal));

  // 勿扰时段
  const dndS = el("input", "num-input");
  dndS.type = "time";
  dndS.value = notif.dndStart || "";
  const dndE = el("input", "num-input");
  dndE.type = "time";
  dndE.value = notif.dndEnd || "";
  const saveDnd = () => actions.updateSettings({ notifications: { dndStart: dndS.value, dndEnd: dndE.value } }, true);
  dndS.addEventListener("change", saveDnd);
  dndE.addEventListener("change", saveDnd);
  g4.append(makeRow("勿扰时段（可选）", "留空表示全天开启；支持跨午夜如 23:00 — 08:00", dndS, el("span", "muted", "至"), dndE));
  stack.append(g4);

  // ═══════════════════════════════════════════════════════════
  // 组 5：全引擎自动接入与审批通道中心（支持更新与二次确认安全卸载）
  // ═══════════════════════════════════════════════════════════
  const g5 = el("section", "s-group");
  g5.id = "sec-channels";
  const ch = store.channel;
  const cch = ch?.channel ?? {};
  const dsh = ch?.dsh ?? {};
  const cc = ch?.claudeHooks ?? {};
  const oc = ch?.openCodeHooks ?? {};
  const overview = ch?.channels ?? null;
  const hookedList = Array.isArray(overview?.hooked) ? overview.hooked : [];
  const hookedDone = hookedList.length ? hookedList.filter((h) => h.installed).length : [!!dsh.fileThere, !!cc.installed, !!oc.installed].filter(Boolean).length;
  const outdatedCount = hookedList.filter((h) => h.needsUpdate).length;

  const g5Head = el("div", "s-group-head");
  const g5HeadRight = el("div", "s-ctrl");
  g5HeadRight.append(
    el("span", "mh-pill " + (outdatedCount > 0 ? "warn" : cch.online || hookedDone > 0 ? "ok" : "live"),
      outdatedCount > 0
        ? `有 ${outdatedCount} 路钩子可更新`
        : cch.online
          ? "实时通道在线"
          : hookedDone > 0
            ? `已接入 ${hookedDone} 路钩子`
            : "原生直连中"),
  );
  if (outdatedCount > 0) {
    const syncAllBtn = el("button", "mh-btn primary xs", `一键更新过期钩子 (${outdatedCount})`);
    syncAllBtn.type = "button";
    syncAllBtn.addEventListener("click", async () => {
      syncAllBtn.disabled = true;
      syncAllBtn.textContent = "更新中…";
      const res = await api.channelInstall("sync", "all");
      await actions.refreshChannel();
      actions.refreshLifecycle?.(false);
      syncAllBtn.disabled = false;
      actions.toast?.({
        title: res?.ok ? "过期钩子已全部同步最新" : "部分钩子更新失败",
        detail: `更新 ${res?.summary?.updated ?? 0} 路`,
        kind: res?.ok ? "ok" : "bad",
      });
    });
    g5HeadRight.append(syncAllBtn);
  }
  if (hookedDone > 0) {
    const rmAllBtn = el("button", "mh-btn danger xs", "卸载全部钩子");
    rmAllBtn.type = "button";
    rmAllBtn.addEventListener("click", () => {
      openConfirmDialog({
        title: "卸载全部已托管 Agent 钩子",
        subtitle: "将移除 DSH / Claude Code / OpenCode 中由鹊楼写入的托管钩子，不影响各客户端自身配置。",
        tone: "danger",
        danger: true,
        items: hookedList.filter((h) => h.installed).map((h) => ({
          label: h.name,
          detail: h.path || "",
          badge: "将移除",
          tone: "warn",
        })),
        confirmLabel: "确认全部卸载",
        onConfirm: async (_c, ui) => {
          ui.setBusy("正在安全卸载全部已托管钩子…");
          const res = await api.channelInstall("uninstall", "all");
          await actions.refreshChannel();
          actions.refreshLifecycle?.(false);
          if (res?.ok) {
            ui.setDone(`已安全移除 ${res?.summary?.removed ?? 0} 路托管钩子。`);
            actions.toast?.({ title: "全部托管钩子已卸载", kind: "ok" });
          } else {
            ui.setError("部分钩子清理失败");
          }
        },
      });
    });
    g5HeadRight.append(rmAllBtn);
  }
  g5Head.append(el("h2", "", "5. 全引擎自动接入与审批通道中心"), g5HeadRight);
  g5.append(g5Head);

  // 自动接入总开关 + 一键全接入按钮
  const autoAllBtn = el("button", "mh-btn primary", "一键接入并同步已装客户端");
  autoAllBtn.type = "button";
  autoAllBtn.addEventListener("click", async () => {
    autoAllBtn.disabled = true;
    autoAllBtn.textContent = "正在检测并同步…";
    const res = await api.channelInstall("install", "all");
    await actions.refreshChannel();
    actions.refreshLifecycle?.(false);
    autoAllBtn.disabled = false;
    autoAllBtn.textContent = "一键接入并同步已装客户端";
    const sum = res?.summary;
    actions.toast?.({
      title: res?.ok ? "全引擎钩子检测同步完成" : "同步出现异常",
      detail: sum ? `新接入 ${sum.installed} 路 · 更新 ${sum.updated} 路 · 跳过 ${sum.skipped} 路` : (res?.error || ""),
      kind: res?.ok ? "ok" : "bad",
    });
  });
  g5.append(makeRow(
    "启动时自动静默接入并同步可挂钩 Agent",
    "开启后，鹊楼会自动识别本机已装的 DSH / Claude Code / OpenCode 并保持钩子为最新版；Codex / Gemini / Qwen / MiMo 原生免装开箱即用",
    makeToggle(s.autoConnectChannels !== false, (v) => actions.updateSettings({ autoConnectChannels: v }, true)),
    autoAllBtn,
  ));

  const dshMeta = hookedList.find((h) => h.id === "dsh");
  g5.append(renderHookRow({
    id: "dsh",
    title: "DeepSeek Harness · 实时审批与对话钩子",
    desc: dshMeta?.note || (dsh.fileThere ? "已接入，重启 DSH 后立即上线" : "用于在进程内拦截 DSH 权限审批与提问卡片"),
    online: Boolean(cch.online),
    installed: Boolean(dsh.fileThere),
    upToDate: Boolean(dsh.upToDate ?? true),
    needsUpdate: Boolean(dsh.needsUpdate),
    detected: Boolean(dsh.detected ?? dshMeta?.detected),
    path: dsh.pluginPath || dshMeta?.path || "",
    actions,
  }));

  const ccMeta = hookedList.find((h) => h.id === "claude");
  g5.append(renderHookRow({
    id: "claude",
    title: "Claude Code · 原生 Hooks 审批与完成通知",
    desc: ccMeta?.note || (cc.installed ? `已安全托管 ${cc.managedCount} 个 Hook 至 ~/.claude/settings.json（不覆盖既有配置）` : "接入后自动接收 Claude Code 权限请求与任务完成通知"),
    installed: Boolean(cc.installed),
    upToDate: Boolean(cc.upToDate ?? true),
    needsUpdate: Boolean(cc.needsUpdate),
    detected: Boolean(cc.detected ?? cc.claudeDirExists),
    path: cc.settingsPath || ccMeta?.path || "",
    actions,
  }));

  const ocMeta = hookedList.find((h) => h.id === "opencode");
  g5.append(renderHookRow({
    id: "opencode",
    title: "OpenCode · 轻量 Observer 实时插件",
    desc: ocMeta?.note || (oc.installed ? "已写入 ~/.config/opencode/plugin/magpie-hud-observer.mjs" : "用于接收 OpenCode 实时会话活跃与权限提醒"),
    installed: Boolean(oc.installed),
    upToDate: Boolean(oc.upToDate ?? true),
    needsUpdate: Boolean(oc.needsUpdate),
    detected: Boolean(oc.detected ?? oc.dirExists),
    path: oc.file || ocMeta?.path || "",
    actions,
  }));

  // 原生免装客户端说明
  const nativeBadges = el("div", "s-ctrl");
  for (const item of (overview?.nativeDirect ?? [{ name: "Codex" }, { name: "Gemini CLI" }, { name: "Qwen Code" }, { name: "MiMo Code" }])) {
    nativeBadges.append(el("span", "mh-pill ok", `${item.name} · 免装直连`));
  }
  g5.append(makeRow(
    "原生免安装直连引擎 & IDE 监控",
    overview?.monitorOnly || "Codex / Gemini / Qwen / MiMo 免装即支持监控与续会；Antigravity / Cursor / TRAE / WorkBuddy 等自动活进程感知并支持一键前置窗口",
    nativeBadges,
  ));

  // 一键模拟审批/提问端到端闭环演练
  const simAppBtn = el("button", "mh-btn", "演练：发一条审批卡");
  simAppBtn.type = "button";
  simAppBtn.addEventListener("click", async () => {
    simAppBtn.disabled = true;
    await api.createTestAsk("approval");
    await actions.refreshChannel();
    setTimeout(() => { simAppBtn.disabled = false; }, 1200);
  });
  const simQBtn = el("button", "mh-btn", "演练：发一条提问卡");
  simQBtn.type = "button";
  simQBtn.addEventListener("click", async () => {
    simQBtn.disabled = true;
    await api.createTestAsk("question");
    await actions.refreshChannel();
    setTimeout(() => { simQBtn.disabled = false; }, 1200);
  });
  g5.append(makeRow(
    "全链路交互演练（推荐装完立即测试）",
    "发送模拟卡片后，HUD、小鹊桌宠气泡、声音与系统通知将同步触发，点允许/回复即刻完成闭环",
    simAppBtn,
    simQBtn,
  ));
  stack.append(g5);

  // ═══════════════════════════════════════════════════════════
  // 组 6：外观、货币、过滤与隐私
  // ═══════════════════════════════════════════════════════════
  const g6 = el("section", "s-group");
  g6.id = "sec-appearance";
  const g6Head = el("div", "s-group-head");
  g6Head.append(el("h2", "", "6. 外观、货币、过滤与隐私"));
  g6.append(g6Head);

  const thSeg = el("div", "seg");
  for (const [val, lbl] of [["auto", "跟随 Magpie"], ["dark", "深色 Obsidian"], ["light", "浅色 Ceramic"]]) {
    const b = el("button", (s.theme ?? "auto") === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ theme: val }, true));
    thSeg.append(b);
  }
  g6.append(makeRow("界面主题", "桌面 HUD、小鹊桌宠与完整指挥台同步生效", thSeg));

  const polSeg = el("div", "seg");
  for (const [val, lbl] of [["remaining", "显示剩余 (推荐)"], ["used", "显示已用"]]) {
    const b = el("button", (s.quotaPolarity ?? "remaining") === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ quotaPolarity: val }, true));
    polSeg.append(b);
  }
  g6.append(makeRow("额度百分比口径", "全局统一进度条与文字的剩余/已用语义", polSeg));

  const curSeg = el("div", "seg");
  for (const [val, lbl] of [["USD", "USD ($)"], ["CNY", "CNY (¥)"]]) {
    const b = el("button", (s.currency ?? "USD") === val ? "on" : "", lbl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ currency: val }, true));
    curSeg.append(b);
  }
  const rateInput = el("input", "num-input");
  rateInput.type = "number";
  rateInput.step = "0.05";
  rateInput.min = "1";
  rateInput.max = "20";
  rateInput.value = String(s.cnyRate ?? 7.25);
  rateInput.addEventListener("change", () => {
    const n = Number(rateInput.value);
    if (Number.isFinite(n) && n >= 1 && n <= 20) actions.updateSettings({ cnyRate: n }, true);
  });
  g6.append(makeRow("计费币种与汇率", "折算费用展示单位", curSeg, el("span", "muted", "汇率"), rateInput));

  g6.append(makeRow("只看活跃会话", "会话中心仅展示工作中、等你处理或近 2 小时内有活动的会话", makeToggle(!!s.onlyActive, (v) => actions.updateSettings({ onlyActive: v }, true))));
  g6.append(makeRow("额度区显示全部 Provider", "开启后展示 Magpie 采集的全部渠道而不仅是在用渠道", makeToggle(!!s.showAllProviders, (v) => actions.updateSettings({ showAllProviders: v }, true))));
  g6.append(makeRow("隐私脱敏模式", "录屏或分享时自动模糊金额、账号名与项目路径", makeToggle(!!s.privacyMode, (v) => actions.updateSettings({ privacyMode: v }, true))));
  stack.append(g6);

  // ═══════════════════════════════════════════════════════════
  // 组 7：多源情报雷达与重置公告监控
  // ═══════════════════════════════════════════════════════════
  const g7 = el("section", "s-group");
  g7.id = "sec-intel";
  const g7Head = el("div", "s-group-head");
  const intelCfg = s.intel ?? {};
  const openRadarBtn = el("button", "mh-btn xs", "打开情报雷达 →");
  openRadarBtn.type = "button";
  openRadarBtn.addEventListener("click", () => actions.navigate("intel"));
  g7Head.append(el("h2", "", "7. 多源情报雷达与重置公告监控"), openRadarBtn);
  g7.append(g7Head);

  g7.append(makeRow(
    "开启多源情报与外部巡检",
    "聚合 AIHOT / Si Reset / Statuspage / OpenRouter / HN / HF；任一源故障自动容灾，关闭则不发起任何第三方请求",
    makeToggle(intelCfg.enabled !== false, (v) => actions.updateSettings({ intel: { enabled: v } }, true)),
  ));
  g7.append(makeRow(
    "官方重置新预告弹系统通知",
    "当 AGY / Codex / Claude 捕捉到新的官方重置预告（待生效）时即时去重提醒",
    makeToggle(intelCfg.notifyResets !== false, (v) => actions.updateSettings({ intel: { notifyResets: v } }, true)),
  ));
  g7.append(makeRow(
    "将官方重置预告插入 HUD 与桌宠轮播",
    "存在待生效官方重置预告时，自动并入顶部药丸与小鹊快捷卡轮播（标有「公告」徽章，与个人额度严格区分）",
    makeToggle(intelCfg.injectHudCarousel !== false, (v) => actions.updateSettings({ intel: { injectHudCarousel: v } }, true)),
  ));
  stack.append(g7);

  // ═══════════════════════════════════════════════════════════
  // 组 8：版本、更新、自动更新策略与安全卸载中心
  // ═══════════════════════════════════════════════════════════
  const g8 = el("section", "s-group");
  g8.id = "sec-lifecycle";
  const updCfg = s.updates ?? {};
  const install = lc?.install ?? {};
  const host = lc?.host ?? {};
  const pkgMeta = lc?.package ?? {};
  const dataStats = lc?.data ?? {};

  const g8Head = el("div", "s-group-head");
  const headPill = upd?.offline
    ? el("span", "mh-pill", "离线检查")
    : hasVisibleUpdate
      ? el("span", "mh-pill warn", `发现新版 v${upd.latestVersion}`)
      : lc
        ? el("span", "mh-pill ok", `已是最新 v${pkgMeta.version || upd?.currentVersion || "—"}`)
        : el("span", "mh-pill", "检测中…");
  g8Head.append(el("h2", "", "8. 版本、自动更新与安全卸载"), headPill);
  g8.append(g8Head);

  // 版本主卡片
  const hero = el("div", "lc-hero");
  const heroLeft = el("div", "lc-hero-main");
  const logoBadge = el("span", "sb-logo");
  logoBadge.append(uiIcon("sparkles", 15));
  const titleCol = el("div", "s-label");
  titleCol.append(
    el("b", "", `鹊楼 · magpie-hud v${pkgMeta.version || "?"}`),
    el("span", "", `${install.label || "本地目录"}${install.branch ? ` (${install.branch}${install.dirty ? " · 有未提交改动" : ""})` : ""}${upd?.checkedAt ? ` · 上次检查 ${ago(upd.checkedAt)}` : ""}`),
  );
  const metaRow = el("div", "lc-meta-row");
  if (host.registered) metaRow.append(el("span", "mh-pill ok", "已接入 Magpie 宿主"));
  if (pkgMeta.nestVersion) {
    metaRow.append(el("span", "mh-pill " + (host.nestRegistered ? "ok" : ""), `伴侣插件 magpie-nest v${pkgMeta.nestVersion}${host.nestRegistered ? "" : " (未注册)"}`));
  }
  if (dataStats.exists) {
    metaRow.append(el("span", "mh-pill", `本地数据 ${formatBytes(dataStats.totalBytes)}`));
  }
  const heroInfo = el("div");
  heroInfo.style.display = "grid";
  heroInfo.style.gap = "6px";
  heroInfo.append(titleCol, metaRow);
  heroLeft.append(logoBadge, heroInfo);

  const checkBtn = el("button", "mh-btn");
  checkBtn.type = "button";
  checkBtn.append(uiIcon("refresh", 13), el("span", "", "检查更新"));
  checkBtn.addEventListener("click", async () => {
    checkBtn.disabled = true;
    checkBtn.lastChild.textContent = "检查中…";
    const fresh = await actions.refreshLifecycle?.(true);
    checkBtn.disabled = false;
    checkBtn.lastChild.textContent = "检查更新";
    const u = fresh?.update;
    if (!u) {
      actions.toast?.({ title: "检查更新失败", detail: "请检查服务状态", kind: "bad" });
    } else if (u.available) {
      actions.toast?.({ title: `发现新版本 v${u.latestVersion}`, detail: "可在设置第 8 节立即更新或查看说明。", kind: "warn" });
    } else {
      actions.toast?.({ title: `已是最新版本 v${u.currentVersion}`, kind: "ok" });
    }
  });
  hero.append(heroLeft, checkBtn);
  g8.append(hero);

  // 新版提醒条（未忽略时显示）或已忽略恢复条
  if (hasVisibleUpdate) {
    const uCard = el("div", "lc-update-card");
    const uTop = el("div", "lc-update-top");
    uTop.append(
      el("b", "", `发现新版本：v${pkgMeta.version} → v${upd.latestVersion}`),
      el("span", "mh-pill warn", upd.sourceUsed ? `来源：${upd.sourceUsed}` : "可用更新"),
    );
    uCard.append(uTop);
    if (upd.releaseNotes) {
      uCard.append(el("pre", "lc-notes", upd.releaseNotes));
    }
    const uActs = el("div", "s-ctrl");
    const nowBtn = el("button", "mh-btn primary xs");
    nowBtn.type = "button";
    nowBtn.append(uiIcon("download", 12), el("span", "", install.canAutoApply || (install.mode === "local-git" && !install.dirty) ? "立即更新" : "查看更新指引"));
    nowBtn.addEventListener("click", () => openUpdateWizard(actions, lc));
    const noteLink = el("button", "mh-btn ghost xs");
    noteLink.type = "button";
    noteLink.append(uiIcon("external", 12), el("span", "", "发布说明"));
    noteLink.addEventListener("click", () => window.open(upd.releaseUrl || "https://github.com/hongmaple0820/magpie-plugin-pack/releases", "_blank", "noopener"));
    const ignBtn = el("button", "mh-btn ghost xs", "忽略此版本");
    ignBtn.type = "button";
    ignBtn.addEventListener("click", () => {
      actions.updateSettings({ updates: { ignoredVersion: upd.latestVersion } }, true);
      actions.toast?.({ title: `已忽略 v${upd.latestVersion} 的更新提示`, kind: "info" });
    });
    uActs.append(nowBtn, noteLink, ignBtn);
    uCard.append(uActs);
    g8.append(uCard);
  } else if (upd?.available && ignoredVer === upd?.latestVersion) {
    const restoreBtn = el("button", "mh-btn ghost xs", "恢复提醒");
    restoreBtn.type = "button";
    restoreBtn.addEventListener("click", () => actions.updateSettings({ updates: { ignoredVersion: "" } }, true));
    g8.append(makeRow(`已忽略新版本 v${upd.latestVersion}`, "红点提示已静音；点击恢复即可重新展示更新说明", restoreBtn));
  }

  // 检查源详情（可折叠，透明诚实）
  if (Array.isArray(upd?.sources) && upd.sources.length) {
    const det = el("details", "lc-sources");
    det.append(el("summary", "", `查看 ${upd.sources.length} 个检查源状态与对比`));
    const list = el("div", "lc-src-list");
    for (const src of upd.sources) {
      const row = el("div", "lc-src-row");
      const statusText = src.status === "ok" ? `v${src.version}` : src.error || src.status;
      const cls = src.status === "ok" ? "ok" : src.status === "not-published" ? "" : "warn";
      row.append(el("span", "", src.label || src.id), el("span", `mh-pill ${cls}`.trim(), statusText));
      list.append(row);
    }
    det.append(list);
    g8.append(det);
  }

  // 自动更新策略区
  g8.append(makeRow(
    "自动检查新版本",
    "后台按设定周期检查发布源与更新缓存；关闭后仅在你点击「检查更新」时请求网络",
    makeToggle(updCfg.autoCheck !== false, (v) => actions.updateSettings({ updates: { autoCheck: v } }, true)),
  ));

  // 注意：函数作用域里第 468 行已有一个 modeSeg（HUD 展示形态）。同一作用域重复
  // 用 const 声明会让整个模块抛 SyntaxError（标识符已声明），页面因此一片空白。
  const updateModeSeg = el("div", "seg");
  for (const [mv, ml] of [["notify", "仅通知提醒（推荐）"], ["auto", "自动静默更新"]]) {
    const b = el("button", (updCfg.mode || "notify") === mv ? "on" : "", ml);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ updates: { mode: mv } }, true));
    updateModeSeg.append(b);
  }
  g8.append(makeRow(
    "发现新版时的处理方式",
    install.mode === "local-git" || install.mode === "local-dir"
      ? "当前为本地开发/离线目录加载：自动更新仅作安全检测提醒，绝不擅自覆盖你的本地代码"
      : "仅托管安装（npm / GitHub）允许后台自动升级，升级前会自动平滑关闭桌面 HUD 防文件锁定",
    updateModeSeg,
  ));

  const ivSeg = el("div", "seg");
  for (const [iv, il] of [[6, "每 6 小时"], [12, "每 12 小时"], [24, "每天"], [0, "仅手动"]]) {
    const b = el("button", Number(updCfg.checkIntervalHours ?? 6) === iv ? "on" : "", il);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ updates: { checkIntervalHours: iv } }, true));
    ivSeg.append(b);
  }
  g8.append(makeRow(
    "自动检查频率",
    host.updateEveryMinutes ? `宿主 Magpie 当前配置每 ${host.updateEveryMinutes} 分钟巡检托管插件` : "控制插件内更新检查缓存的有效期",
    ivSeg,
  ));

  const mirSeg = el("div", "seg");
  for (const [rv, rl] of [["auto", "跟随 Magpie"], ["cn", "国内镜像"], ["official", "npm 官方源"]]) {
    const b = el("button", (updCfg.useMirror || "auto") === rv ? "on" : "", rl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ updates: { useMirror: rv } }, true));
    mirSeg.append(b);
  }
  g8.append(makeRow(
    "更新源与镜像策略",
    `优先请求主源并在超时或限流时自动切换备用源${host.chinaMirror ? "（宿主当前已开启国内镜像）" : ""}`,
    mirSeg,
  ));

  if (install.mode === "npm" || install.mode === "github") {
    const curHostAuto = host.entry?.autoupdate || "default";
    const haSeg = el("div", "seg");
    for (const [hv, hl] of [["default", "跟随默认"], ["on", "允许自动更新"], ["off", "等待手动"]]) {
      const b = el("button", curHostAuto === hv ? "on" : "", hl);
      b.type = "button";
      b.addEventListener("click", async () => {
        const res = await api.setHostAutoUpdate("magpie-hud", hv);
        await actions.refreshLifecycle?.(false);
        actions.toast?.({
          title: res?.ok ? "已同步 Magpie 宿主自动更新策略" : "同步宿主策略失败",
          detail: res?.ok ? `当前策略：${hl}` : (res?.error || ""),
          kind: res?.ok ? "ok" : "bad",
        });
      });
      haSeg.append(b);
    }
    g8.append(makeRow(
      "Magpie 宿主自动更新策略",
      "同步写入 magpie plugin autoupdate，决定宿主周期巡检时是否自动升级鹊楼",
      haSeg,
    ));
  }

  // 配置备份与迁移 + 安全卸载专区
  const exportBtn = el("button", "mh-btn ghost xs", "导出设置 JSON");
  exportBtn.type = "button";
  exportBtn.addEventListener("click", async () => {
    try {
      const dump = await api.exportSettings();
      const blob = new Blob([JSON.stringify(dump, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `magpie-hud-settings-v${dump.version || "0.3.1"}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      actions.toast?.({ title: "设置备份已导出", kind: "ok" });
    } catch (error) {
      actions.toast?.({ title: "导出设置失败", detail: String(error?.message ?? error), kind: "bad" });
    }
  });

  const importInput = document.createElement("input");
  importInput.type = "file";
  importInput.accept = ".json,application/json";
  importInput.hidden = true;
  importInput.addEventListener("change", async () => {
    const file = importInput.files?.[0];
    importInput.value = "";
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const candidate = parsed?.settings && typeof parsed.settings === "object" ? parsed.settings : parsed;
      if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
        actions.toast?.({ title: "导入失败", detail: "所选 JSON 不含有效的设置对象。", kind: "bad" });
        return;
      }
      openConfirmDialog({
        title: "导入配置备份",
        subtitle: `将从 ${file.name} 恢复配置并同步桌面 HUD（不影响已安装的通道钩子）。`,
        items: parsed?.exportedAt ? [{ label: "备份创建时间", detail: parsed.exportedAt, badge: `v${parsed.version || "?"}` }] : [],
        confirmLabel: "确认导入",
        onConfirm: async (_c, ui) => {
          ui.setBusy("正在校验并写入配置…");
          const res = await api.importSettings(candidate);
          await actions.refreshAll();
          if (res?.ok) {
            ui.setDone("配置已导入并立即生效。");
            actions.toast?.({ title: "设置已恢复", kind: "ok" });
          } else {
            ui.setError(res?.error || "导入失败");
          }
        },
      });
    } catch (error) {
      actions.toast?.({ title: "解析 JSON 失败", detail: String(error?.message ?? error), kind: "bad" });
    }
  });
  const importBtn = el("button", "mh-btn ghost xs", "导入设置 JSON");
  importBtn.type = "button";
  importBtn.addEventListener("click", () => importInput.click());

  const resetAllBtn = el("button", "mh-btn ghost xs", "恢复默认设置");
  resetAllBtn.type = "button";
  resetAllBtn.addEventListener("click", () => {
    openConfirmDialog({
      title: "恢复全部设置为默认值",
      subtitle: "将重置 HUD 外观、位置、桌宠、通知音效与更新偏好为出厂默认（不会卸载 Agent 通道钩子）。",
      tone: "warn",
      confirmLabel: "确认重置",
      onConfirm: async (_c, ui) => {
        ui.setBusy("正在恢复默认设置…");
        const res = await api.resetSettings();
        await actions.refreshAll();
        if (res?.ok) {
          ui.setDone("已恢复全部默认设置。");
          actions.toast?.({ title: "已恢复出厂默认设置", kind: "ok" });
        } else {
          ui.setError(res?.error || "重置失败");
        }
      },
    });
  });

  g8.append(makeRow(
    "配置备份、迁移与重置",
    `配置文件路径：${dataStats.dir ? `${dataStats.dir}` : "~/.magpie-agents"}`,
    exportBtn,
    importBtn,
    importInput,
    resetAllBtn,
  ));

  // 9 维深度自检与一键自愈中心 + 网络连通矩阵
  const doc = store.doctor;
  const net = store.network ?? doc?.network ?? null;
  const netCfg = s.network ?? {};

  const netCard = el("div", "lc-update-card");
  const netTop = el("div", "lc-update-top");
  const netTitleWrap = el("div", "s-ctrl");
  netTitleWrap.append(
    el("b", "", "网络环境自适应与连通矩阵"),
    net
      ? el("span", `mh-pill ${net.profile === "offline" ? "warn" : net.openBreakers?.length ? "warn" : "ok"}`, net.label || net.profile)
      : el("span", "mh-pill", "未探测"),
  );
  const netActs = el("div", "s-ctrl");
  const probeBtn = el("button", "mh-btn ghost xs", "重测连通性");
  probeBtn.type = "button";
  probeBtn.addEventListener("click", async () => {
    probeBtn.disabled = true;
    probeBtn.textContent = "探测中…";
    const fresh = await actions.refreshNetwork?.(true, false);
    probeBtn.disabled = false;
    probeBtn.textContent = "重测连通性";
    if (fresh) actions.toast?.({ title: `网络画像：${fresh.label}`, detail: fresh.summary, kind: "ok" });
  });
  const resetNetBtn = el("button", "mh-btn ghost xs", "重置熔断");
  resetNetBtn.type = "button";
  resetNetBtn.addEventListener("click", async () => {
    await actions.refreshNetwork?.(true, true);
    await actions.refreshDoctor?.();
    actions.toast?.({ title: "已重置全部外网源熔断状态", kind: "ok" });
  });
  netActs.append(probeBtn, resetNetBtn);
  netTop.append(netTitleWrap, netActs);
  netCard.append(netTop);
  if (net?.summary) netCard.append(el("div", "muted", net.summary));

  const netModeSeg = el("div", "seg");
  for (const [nv, nl] of [["auto", "自动探测"], ["cn-direct", "国内直连"], ["proxy", "代理环境"], ["global-direct", "国际直连"], ["offline", "离线纯本地"]]) {
    const b = el("button", (netCfg.profile || "auto") === nv ? "on" : "", nl);
    b.type = "button";
    b.addEventListener("click", () => actions.updateSettings({ network: { profile: nv, offlineMode: nv === "offline" } }, true));
    netModeSeg.append(b);
  }
  netCard.append(makeRow("网络模式策略", "离线纯本地将跳过全部外网请求，本机会话/Token/额度/桌宠 100% 离线零阻塞", netModeSeg));

  if (Array.isArray(net?.endpoints) && net.endpoints.length) {
    const epGrid = el("div", "net-matrix");
    for (const ep of net.endpoints) {
      const box = el("div", `net-ep ${ep.ok ? "ok" : "bad"}`);
      box.append(
        el("b", "", ep.name),
        el("span", "tabular", ep.ok ? `${ep.latencyMs}ms · HTTP ${ep.status}` : (ep.error || "超时/不可达")),
      );
      epGrid.append(box);
    }
    netCard.append(epGrid);
  }
  g8.append(netCard);

  const docCard = el("div", "lc-update-card");
  const docTop = el("div", "lc-update-top");
  const docTitleWrap = el("div", "s-ctrl");
  docTitleWrap.append(
    el("b", "", "9 维系统健康体检与一键自愈"),
    doc
      ? el("span", `mh-pill ${doc.summary?.bad > 0 ? "bad" : doc.summary?.warn > 0 ? "warn" : "ok"}`, `健康度 ${doc.score ?? 100}% · ${doc.summary?.ok ?? 0}/${doc.summary?.total ?? 9} 项正常`)
      : el("span", "mh-pill", "待体检"),
  );
  const docActs = el("div", "s-ctrl");
  const scanDocBtn = el("button", "mh-btn ghost xs");
  scanDocBtn.type = "button";
  scanDocBtn.append(uiIcon("refresh", 12), el("span", "", "重新体检"));
  scanDocBtn.addEventListener("click", async () => {
    scanDocBtn.disabled = true;
    await actions.refreshDoctor?.();
    scanDocBtn.disabled = false;
    actions.toast?.({ title: "13 维健康体检已完成", kind: "ok" });
  });
  const healBtn = el("button", doc?.summary?.healable > 0 ? "mh-btn primary xs" : "mh-btn xs");
  healBtn.type = "button";
  healBtn.append(uiIcon("shield", 12), el("span", "", doc?.summary?.healable > 0 ? `一键自愈（${doc.summary.healable} 项可修）` : "一键自愈清理"));
  healBtn.addEventListener("click", async () => {
    healBtn.disabled = true;
    healBtn.lastChild.textContent = "自愈修复中…";
    const res = await actions.runHeal?.();
    healBtn.disabled = false;
    healBtn.lastChild.textContent = "一键自愈清理";
    if (res) {
      actions.toast?.({
        title: res.healedCount > 0 ? `已完成 ${res.healedCount} 项自愈修复` : "系统状态良好，无需额外修复",
        detail: `当前健康度 ${res.after?.score ?? 100}%`,
        kind: "ok",
      });
    }
  });
  docActs.append(scanDocBtn, healBtn);
  docTop.append(docTitleWrap, docActs);
  docCard.append(docTop);

  if (Array.isArray(doc?.checks) && doc.checks.length) {
    const docList = el("div", "lc-src-list");
    for (const chk of doc.checks) {
      const row = el("div", "lc-src-row");
      const badgeCls = chk.status === "ok" ? "ok" : chk.status === "bad" ? "bad" : "warn";
      const badgeText = chk.status === "ok" ? "正常" : chk.status === "bad" ? "异常" : "关注";
      row.append(
        el("span", "", `${chk.label}：${chk.detail}`),
        el("span", `mh-pill ${badgeCls}`, badgeText),
      );
      docList.append(row);
    }
    docCard.append(docList);
  }
  g8.append(docCard);

  const dangerZone = el("div", "lc-danger-zone");
  const dzText = el("div", "s-label");
  dzText.append(
    el("b", "", "安全卸载鹊楼（Magpie HUD）"),
    el("span", "", "分步停止桌面浮窗、安全移除 DSH / Claude / OpenCode 托管钩子、可选保留个人数据，并从 Magpie 注销"),
  );
  const uninstallBtn = el("button", "mh-btn danger");
  uninstallBtn.type = "button";
  uninstallBtn.append(uiIcon("trash", 13), el("span", "", "安全卸载插件…"));
  uninstallBtn.addEventListener("click", () => openUninstallWizard(actions, store));
  dangerZone.append(dzText, uninstallBtn);
  g8.append(dangerZone);

  stack.append(g8);

  const navBtns = new Map();
  const applySettingsTab = (tabId) => {
    activeSettingsTab = tabId;
    const tabObj = SETTINGS_TABS.find((t) => t.id === tabId) || SETTINGS_TABS[0];
    for (const [id, btn] of navBtns.entries()) {
      btn.classList.toggle("on", id === tabObj.id);
    }
    for (const sec of stack.children) {
      if (!sec.id) continue;
      sec.hidden = tabObj.secs !== null && !tabObj.secs.includes(sec.id);
    }
  };

  for (const tab of SETTINGS_TABS) {
    const btn = el("button", `s-nav-item${tab.id === activeSettingsTab ? " on" : ""}${tab.id === "system" && hasVisibleUpdate ? " has-dot" : ""}`);
    btn.type = "button";
    btn.append(el("b", "", tab.label), el("span", "", tab.desc));
    btn.addEventListener("click", () => {
      applySettingsTab(tab.id);
      stack.scrollTo?.({ top: 0, behavior: "smooth" });
    });
    navBtns.set(tab.id, btn);
    nav.append(btn);
  }
  applySettingsTab(activeSettingsTab);
  shell.append(nav, stack);

  body.replaceChildren(shell);
}
