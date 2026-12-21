// 手机与小程序远控（鹊枢 X / magpie-hubd）本机配对卡片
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
    el("h3", "", "移动远控（鹊枢 X）"),
    el("p", "", "管理本机加密穿透网关与已配对设备"),
  );
  sec.append(hdr);

  const card = el("div", "lc-update-card");
  const statusLine = el("div", "muted tabular", "正在探测本机网关…");
  const qrBox = el("div", "s-ctrl");
  const devList = el("div", "lc-src-list");

  let busy = false;
  let countdownTimer = null;
  let pairWatchTimer = null;
  let knownDeviceIds = new Set();

  const stopCountdown = () => {
    if (countdownTimer) {
      clearInterval(countdownTimer);
      countdownTimer = null;
    }
    if (pairWatchTimer) {
      clearInterval(pairWatchTimer);
      pairWatchTimer = null;
    }
  };

  const openQrLightbox = (svgMarkup, otp, uri) => {
    const backdrop = el("div", "qr-lightbox");
    backdrop.setAttribute("role", "dialog");
    backdrop.setAttribute("aria-modal", "true");
    const modal = el("div", "qr-lightbox-card");
    const head = el("div", "qr-lightbox-head");
    head.append(el("strong", "", "手机端扫码配对"), el("span", "mh-pill live tabular", `OTP ${otp || ""}`));
    const bigSvg = parseSafeSvg(svgMarkup);
    if (bigSvg) {
      bigSvg.setAttribute("width", "300");
      bigSvg.setAttribute("height", "300");
    }
    const acts = el("div", "qr-lightbox-acts");
    const copyBtn = el("button", "mh-btn primary", "复制配对链接");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", () => {
      navigator.clipboard?.writeText(uri || "").catch(() => {});
      copyBtn.textContent = "已复制";
      setTimeout(() => { copyBtn.textContent = "复制配对链接"; }, 1600);
    });
    const closeBtn = el("button", "mh-btn ghost", "关闭 (Esc)");
    closeBtn.type = "button";
    const close = () => {
      document.removeEventListener("keydown", onKey);
      backdrop.remove();
    };
    const onKey = (ev) => {
      if (ev.key === "Escape") close();
    };
    closeBtn.addEventListener("click", close);
    backdrop.addEventListener("click", (ev) => {
      if (ev.target === backdrop) close();
    });
    document.addEventListener("keydown", onKey);
    acts.append(copyBtn, closeBtn);
    modal.append(head, ...(bigSvg ? [bigSvg] : []), acts);
    backdrop.append(modal);
    document.body.append(backdrop);
  };

  const refreshStatus = async ({ announceNew = false } = {}) => {
    const res = await api.remoteHub();
    if (!res?.running) {
      statusLine.textContent = "网关未运行 · 点击「生成配对码」将自动启动";
      devList.replaceChildren();
      return;
    }
    const cands = res.transportStatus?.candidates ?? [];
    statusLine.textContent = `在线 · ${res.hostName || res.hostId} · 端口 ${res.directPort} · 指纹 ${res.fingerprint} · ${cands.length} 条通道`;

    const devs = Array.isArray(res.devices) ? res.devices : [];
    const activeIds = new Set(devs.filter((d) => !d.revokedAt).map((d) => d.deviceId));
    if (announceNew) {
      for (const d of devs) {
        if (!d.revokedAt && !knownDeviceIds.has(d.deviceId)) {
          actions?.toast?.({
            title: `新设备已加密接入`,
            detail: `${d.name || d.deviceId} (${d.platform})`,
            kind: "ok",
          });
          stopCountdown();
          break;
        }
      }
    }
    knownDeviceIds = activeIds;

    const rows = devs.map((d) => {
      const row = el("div", "lc-src-row");
      const label = el("span", "tabular", `${d.name || d.deviceId} (${d.platform}) · ${d.fingerprint}${d.revokedAt ? " [已吊销]" : ""}`);
      if (!d.revokedAt) {
        const revBtn = el("button", "mh-btn danger xs", "吊销");
        revBtn.type = "button";
        revBtn.addEventListener("click", async () => {
          if (busy) return;
          if (typeof window !== "undefined" && typeof window.confirm === "function") {
            if (!window.confirm(`确认吊销设备「${d.name || d.deviceId}」的访问权限？`)) return;
          }
          busy = true;
          revBtn.disabled = true;
          const out = await api.remoteHubRevoke(d.deviceId);
          busy = false;
          actions?.toast?.({ title: out?.ok ? "已吊销设备" : "吊销失败", kind: out?.ok ? "ok" : "bad" });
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

  const genBtn = el("button", "mh-btn primary xs", "生成配对码");
  genBtn.type = "button";
  genBtn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    genBtn.disabled = true;
    genBtn.textContent = "签发中…";
    const out = await api.remoteHubPair();
    busy = false;
    genBtn.disabled = false;
    genBtn.textContent = "刷新配对码";
    if (!out?.ok) {
      actions?.toast?.({ title: "签发失败", detail: out?.error || "", kind: "bad" });
      return;
    }
    if (out.autoStarted) {
      void refreshStatus();
    }
    stopCountdown();
    const svgNode = parseSafeSvg(out.qrSvg);
    const qrWrap = el("div", "qr-thumb");
    qrWrap.title = "点击放大二维码";
    if (svgNode) {
      qrWrap.append(svgNode);
      qrWrap.addEventListener("click", () => openQrLightbox(out.qrSvg, out.offer?.otp, out.uri));
    }
    const meta = el("div", "s-label");
    const otpLine = el("b", "tabular", `OTP ${out.offer?.otp || ""}`);
    const ttlSpan = el("span", "muted tabular", "");
    const expiresAt = Number(out.offer?.expiresAt) || (Date.now() + 180_000);
    const updateTtl = () => {
      if (!sec.isConnected) {
        stopCountdown();
        return;
      }
      const leftSec = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
      ttlSpan.textContent = leftSec > 0
        ? `指纹 ${out.offer?.fingerprint || ""} · 剩余 ${leftSec}s`
        : "配对码已过期，请重新生成";
      if (leftSec <= 0) stopCountdown();
    };
    updateTtl();
    countdownTimer = setInterval(updateTtl, 1000);
    pairWatchTimer = setInterval(() => {
      if (!sec.isConnected) {
        stopCountdown();
        return;
      }
      void refreshStatus({ announceNew: true });
    }, 3000);

    const copyBtn = el("button", "mh-btn ghost xs", "复制配对链接");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", () => {
      navigator.clipboard?.writeText(out.uri || "").catch(() => {});
      copyBtn.textContent = "已复制";
      setTimeout(() => { copyBtn.textContent = "复制配对链接"; }, 1600);
      actions?.toast?.({ title: "已复制配对链接", kind: "ok" });
    });
    const zoomBtn = el("button", "mh-btn ghost xs", "放大二维码");
    zoomBtn.type = "button";
    zoomBtn.addEventListener("click", () => openQrLightbox(out.qrSvg, out.offer?.otp, out.uri));
    const btnRow = el("div", "s-ctrl");
    btnRow.append(copyBtn, zoomBtn);
    meta.append(otpLine, ttlSpan, btnRow);
    qrBox.replaceChildren(...(svgNode ? [qrWrap, meta] : [meta]));
  });

  const startBtn = el("button", "mh-btn ghost xs", "启动网关");
  startBtn.type = "button";
  startBtn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    startBtn.disabled = true;
    const out = await collabApi.remoteHubStart();
    busy = false;
    startBtn.disabled = false;
    actions?.toast?.({
      title: out?.ok ? (out.alreadyRunning ? "网关已在运行" : "已启动网关") : "启动失败",
      detail: out?.error || (out?.pid ? `PID ${out.pid}` : ""),
      kind: out?.ok ? "ok" : "bad",
    });
    setTimeout(() => { void refreshStatus(); }, 700);
  });

  const stopBtn = el("button", "mh-btn danger xs", "停止网关");
  stopBtn.type = "button";
  stopBtn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    stopBtn.disabled = true;
    const out = await collabApi.remoteHubStop();
    busy = false;
    stopBtn.disabled = false;
    stopCountdown();
    qrBox.replaceChildren();
    actions?.toast?.({
      title: out?.stopped ? "已停止网关" : "网关未运行",
      detail: out?.error || "",
      kind: out?.ok ? "info" : "bad",
    });
    setTimeout(() => { void refreshStatus(); }, 400);
  });

  const refreshBtn = el("button", "mh-btn ghost xs", "刷新");
  refreshBtn.type = "button";
  refreshBtn.addEventListener("click", () => { void refreshStatus(); });

  const actBar = el("div", "s-ctrl");
  actBar.append(genBtn, startBtn, stopBtn, refreshBtn);
  card.append(actBar, statusLine, qrBox, devList);
  sec.append(card);

  void refreshStatus();
  return sec;
}
