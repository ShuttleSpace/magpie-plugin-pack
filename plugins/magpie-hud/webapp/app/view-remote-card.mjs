// 手机/小程序远程控制（鹊枢 X / magpie-hubd）本机扫码配对设置卡片
import { el } from "../shared/components.mjs";
import { api } from "../shared/api.mjs";
import { collabApi } from "./collab-api.mjs";

function parseSafeSvg(svgMarkup) {
  if (typeof DOMParser === "undefined" || !svgMarkup) return null;
  const doc = new DOMParser().parseFromString(String(svgMarkup), "image/svg+xml");
  const svg = doc?.documentElement;
  if (!svg || svg.nodeName.toLowerCase() !== "svg") return null;
  return document.importNode(svg, true);
}

export function renderRemoteHubSection({ actions }) {
  const sec = el("section", "s-group");
  sec.id = "sec-remote";

  const hdr = el("div", "s-group-hdr");
  hdr.append(
    el("h3", "", "手机与小程序远控（鹊枢 X）"),
    el("p", "", "发现本机运行的 magpie-hubd E2EE 守护网关，生成一次性扫码配对二维码与管理已配对移动设备"),
  );
  sec.append(hdr);

  const card = el("div", "lc-update-card");
  const statusLine = el("div", "muted", "正在探测本机 magpie-hubd 状态…");
  const qrBox = el("div", "s-ctrl");
  const devList = el("div", "lc-src-list");

  const refreshStatus = async () => {
    const res = await api.remoteHub();
    if (!res?.running) {
      statusLine.textContent = res?.hint || "未检测到运行中的 magpie-hubd（可在 magpie-hub-x 目录运行 start-hubd.ps1 启动）";
      devList.replaceChildren();
      return;
    }
    const cands = res.transportStatus?.candidates?.map((c) => `${c.track}:${c.url}`) || [];
    statusLine.textContent = `在线 · 主机 ${res.hostName || res.hostId} (端口 ${res.directPort} · 指纹 ${res.fingerprint}) · 候选路径 ${cands.length} 条`;

    const devs = Array.isArray(res.devices) ? res.devices : [];
    const rows = devs.map((d) => {
      const row = el("div", "lc-src-row");
      const label = el("span", "", `${d.name || d.deviceId} (${d.platform}) · ${d.fingerprint}${d.revokedAt ? " [已吊销]" : ""}`);
      if (!d.revokedAt) {
        const revBtn = el("button", "mh-btn danger xs", "吊销");
        revBtn.type = "button";
        revBtn.addEventListener("click", async () => {
          const out = await api.remoteHubRevoke(d.deviceId);
          actions?.toast?.({ title: out?.ok ? "已吊销移动设备权限" : "吊销失败", kind: out?.ok ? "ok" : "bad" });
          await refreshStatus();
        });
        row.append(label, revBtn);
      } else {
        row.append(label);
      }
      return row;
    });
    devList.replaceChildren(...rows);
  };

  const genBtn = el("button", "mh-btn primary xs", "生成扫码配对二维码");
  genBtn.type = "button";
  genBtn.addEventListener("click", async () => {
    genBtn.disabled = true;
    genBtn.textContent = "签发中…";
    const out = await api.remoteHubPair();
    genBtn.disabled = false;
    genBtn.textContent = "刷新配对二维码";
    if (!out?.ok) {
      actions?.toast?.({ title: "生成配对码失败", detail: out?.error || "", kind: "bad" });
      return;
    }
    const svgNode = parseSafeSvg(out.qrSvg);
    const meta = el("div", "s-label");
    meta.append(
      el("b", "", `一次性配对码 OTP：${out.offer?.otp || ""}`),
      el("span", "muted", `主机指纹 ${out.offer?.fingerprint || ""}（3 分钟有效，使用即作废）`),
    );
    const copyBtn = el("button", "mh-btn ghost xs", "复制配对 URI");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", () => {
      navigator.clipboard?.writeText(out.uri || "").catch(() => {});
      actions?.toast?.({ title: "已复制 magpie://pair 配对链接", kind: "ok" });
    });
    meta.append(copyBtn);
    qrBox.replaceChildren(...(svgNode ? [svgNode, meta] : [meta]));
  });

  const startBtn = el("button", "mh-btn ghost xs", "启动穿透网关");
  startBtn.type = "button";
  startBtn.addEventListener("click", async () => {
    startBtn.disabled = true;
    const out = await collabApi.remoteHubStart();
    startBtn.disabled = false;
    actions?.toast?.({
      title: out?.ok ? (out.alreadyRunning ? "穿透网关已在运行" : "已启动 magpie-hubd") : "启动失败",
      detail: out?.error || (out?.pid ? `PID ${out.pid}` : ""),
      kind: out?.ok ? "ok" : "bad",
    });
    setTimeout(() => { void refreshStatus(); }, 700);
  });

  const stopBtn = el("button", "mh-btn danger xs", "停止网关");
  stopBtn.type = "button";
  stopBtn.addEventListener("click", async () => {
    stopBtn.disabled = true;
    const out = await collabApi.remoteHubStop();
    stopBtn.disabled = false;
    actions?.toast?.({
      title: out?.stopped ? "已停止 magpie-hubd" : "网关当前未运行",
      detail: out?.error || "",
      kind: out?.ok ? "info" : "bad",
    });
    setTimeout(() => { void refreshStatus(); }, 400);
  });

  const refreshBtn = el("button", "mh-btn ghost xs", "刷新状态");
  refreshBtn.type = "button";
  refreshBtn.addEventListener("click", () => { void refreshStatus(); });

  const actBar = el("div", "s-ctrl");
  actBar.append(genBtn, startBtn, stopBtn, refreshBtn);
  card.append(actBar, statusLine, qrBox, devList);
  sec.append(card);

  void refreshStatus();
  return sec;
}
