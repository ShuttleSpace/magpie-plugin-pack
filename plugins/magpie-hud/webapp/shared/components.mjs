// 共享高工艺 UI 零件库：HUD 与完整指挥台复用，零 innerHTML，全部安全 DOM。
import { brandSvg, clientMeta } from "./icons.mjs";
import { ago, clamp, quotaMetric } from "./format.mjs";
import { api } from "./api.mjs";

const SVGNS = "http://www.w3.org/2000/svg";

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

export function svgEl(tag, attrs = {}) {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

export function agentAvatar(clientId, size = 24) {
  const meta = clientMeta(clientId);
  const box = el("span", "mh-avatar");
  box.style.width = size + "px";
  box.style.height = size + "px";
  box.style.background = meta.color;
  box.append(brandSvg(clientId, Math.round(size * 0.62)));
  return box;
}

export function equalizer(color) {
  const box = el("span", "eq");
  box.setAttribute("aria-hidden", "true");
  if (color) box.style.color = color;
  box.append(el("i"), el("i"), el("i"));
  return box;
}

export function linearMeter(barPct, level = "ok") {
  const wrap = el("div", "mh-meter");
  const fill = el("i", level);
  fill.style.width = clamp(barPct ?? 0, 0, 100) + "%";
  wrap.append(fill);
  return wrap;
}

const LEVEL_COLOR = { ok: "var(--ok)", warn: "var(--warn)", bad: "var(--bad)", off: "var(--muted)" };

/**
 * 精致抗锯齿额度圆环（仅用于 ≥46px 卡片主环，永不挤字）。
 */
export function quotaRing(usedPercents, size = 56, polarity = "remaining") {
  const svg = svgEl("svg", { class: "mh-ring", width: size, height: size, viewBox: `0 0 ${size} ${size}`, "aria-hidden": "true" });
  const list = (usedPercents ?? []).filter((v) => typeof v === "number" && Number.isFinite(v)).slice(0, 3);
  const center = size / 2;
  const stroke = list.length <= 1 ? 4.5 : 3.6;

  list.forEach((used, idx) => {
    const r = center - stroke / 2 - 2 - idx * (stroke + 2.5);
    if (r <= 4) return;
    const circ = 2 * Math.PI * r;
    const m = quotaMetric(used, polarity);
    svg.append(svgEl("circle", { cx: center, cy: center, r, fill: "none", stroke: "var(--track)", "stroke-width": stroke }));
    if (m.barPct > 0.5) {
      svg.append(svgEl("circle", {
        cx: center, cy: center, r, fill: "none",
        stroke: LEVEL_COLOR[m.level], "stroke-width": stroke, "stroke-linecap": "round",
        "stroke-dasharray": `${(circ * m.barPct) / 100} ${circ}`,
        transform: `rotate(-90 ${center} ${center})`,
      }));
    }
  });

  const worst = list.length ? Math.max(...list) : null;
  const metric = quotaMetric(worst, polarity);
  const val = svgEl("text", {
    x: center, y: center + 1, "text-anchor": "middle", "dominant-baseline": "middle",
    fill: metric.level === "bad" ? "var(--bad)" : "var(--fg)",
    "font-size": size >= 54 ? "12.5" : "10.5", "font-weight": "650", "font-family": "var(--mono)",
  });
  val.textContent = worst == null ? "—" : metric.isOver ? "满" : String(Math.round(metric.value));
  if (worst != null && !metric.isOver) {
    const u = svgEl("tspan", { "font-size": "8.5", fill: "var(--muted)", "font-weight": "500" });
    u.textContent = "%";
    val.append(u);
  }
  svg.append(val);
  return svg;
}

export function sparkline(points, { height = 24, color = "var(--primary)" } = {}) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const W = 240;
  const H = height;
  const PAD = 2.5;
  const vals = points.map((p) => (typeof p === "number" ? p : p.v));
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const svg = svgEl("svg", { class: "mh-spark", viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: "none", "aria-hidden": "true" });
  const xs = vals.map((_, i) => PAD + (i / (vals.length - 1)) * (W - 2 * PAD));
  const ys = vals.map((v) => H - PAD - ((v - min) / span) * (H - 2 * PAD));
  const d = xs.map((x, i) => (i ? "L" : "M") + x.toFixed(1) + " " + ys[i].toFixed(1)).join(" ");
  svg.append(svgEl("path", { d: `${d} L${xs[xs.length - 1].toFixed(1)} ${H} L${xs[0].toFixed(1)} ${H} Z`, fill: color, opacity: "0.14" }));
  svg.append(svgEl("path", { d, fill: "none", stroke: color, "stroke-width": "1.6", "vector-effect": "non-scaling-stroke" }));
  return svg;
}

/**
 * 统一审批与提问卡片：主面板和桌面 HUD 共用同一套协议（approval 必发 allowed-once / rejected）。
 */
export function askCard(ask, { sessions = [], compact = false, onAnswered, onOpenSession } = {}) {
  const isQ = ask.kind === "question";
  const risk = !isQ && ask.risk && typeof ask.risk === "object" ? ask.risk : null;
  const isCritical = risk?.level === "critical";
  const isConfirmRisk = risk?.level === "confirm";
  const riskCls = isCritical ? " risk-critical" : isConfirmRisk ? " risk-confirm" : "";
  const box = el("div", "mh-ask " + (isQ ? "question" : "approval") + riskCls);
  box.dataset.id = ask.id;
  if (risk?.level) box.dataset.risk = risk.level;

  const head = el("div", "mh-ask-head");
  head.append(el("span", "mh-pill " + (isQ ? "live" : isCritical ? "bad" : "warn"), isQ ? "提问" : isCritical ? "高危拦截" : "审批"));
  if (isConfirmRisk) head.append(el("span", "mh-pill warn", "需复核"));
  const matched = sessions.find((s) => s.id === ask.sessionId);
  const title = isQ ? (matched?.title || ask.sessionId || "提问") : (ask.toolName || "工具调用");
  head.append(el("span", "mh-ask-tool", title));
  if (ask.stale) head.append(el("span", "mh-pill bad", "可能过期"));
  head.append(el("span", "mh-ask-when", ago(ask.at)));
  if (ask.sessionId && onOpenSession) {
    const go = el("button", "mh-btn ghost", "会话");
    go.type = "button";
    go.style.height = "20px";
    go.style.padding = "0 6px";
    go.style.fontSize = "10.5px";
    go.addEventListener("click", (ev) => { ev.stopPropagation(); onOpenSession(ask.sessionId); });
    head.append(go);
  }
  const askClient = String(ask.sessionId || "").includes(":") ? ask.sessionId.split(":")[0] : (ask.host && ask.host !== "magpie-demo" ? ask.host : "");
  if (askClient) {
    const appBtn = el("button", "mh-btn ghost", "打开 Agent");
    appBtn.type = "button";
    appBtn.style.height = "20px";
    appBtn.style.padding = "0 6px";
    appBtn.style.fontSize = "10.5px";
    appBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      api.launchAgent({ client: askClient, sessionId: ask.sessionId || "", project: matched?.project || "", mode: "focus" });
    });
    head.append(appBtn);
  }
  box.append(head);

  const zh = ask.displayReason?.zh || "";
  const en = ask.displayReason?.en || ask.reason || "";
  if (zh || en) box.append(el("p", "mh-ask-reason", zh || en));
  if (!compact && zh && en && en !== zh) box.append(el("p", "mh-ask-sub", en));

  const submit = async (value, label) => {
    for (const b of box.querySelectorAll("button")) b.disabled = true;
    const acts = box.querySelector(".mh-ask-acts");
    acts?.querySelector(".mh-err")?.remove();
    const pendingTag = el("span", "mh-pill live", "投递中…");
    acts?.append(pendingTag);
    const out = await api.answerAsk(ask.id, value);
    pendingTag.remove();
    if (out.ok) {
      box.classList.add("sent");
      const statusText = out.state === "answered"
        ? `✓ 已${label}（已送达）`
        : `✓ 已${label}（${out.state || "queued"} · 等待接手）`;
      acts?.replaceChildren(el("span", "mh-pill ok", statusText));
      onAnswered?.(ask.id);
      return;
    }
    for (const b of box.querySelectorAll("button")) b.disabled = false;
    const err = el("span", "mh-err", `投递失败：${out.error || "通道未响应"}`);
    err.style.color = "var(--bad)";
    err.style.fontSize = "11px";
    acts?.append(err);
  };

  if (!isQ) {
    if ((isCritical || isConfirmRisk) && Array.isArray(risk.reasons) && risk.reasons.length > 0) {
      const banner = el("div", `mh-risk-banner ${isCritical ? "critical" : "confirm"}`);
      banner.append(
        el(
          "div",
          "mh-risk-title",
          isCritical ? "安全围栏 · 检测到高危命令" : "安全提示 · 建议核对参数",
        ),
      );
      const list = el("ul", "mh-risk-reasons");
      for (const r of risk.reasons.slice(0, 4)) {
        list.append(el("li", "", r));
      }
      banner.append(list);
      if (risk.obfuscated && risk.normalizedSnippet) {
        banner.append(el("div", "mh-risk-deobf", `反混淆还原：${risk.normalizedSnippet}`));
      }
      box.append(banner);
    }
    if (ask.arguments) {
      const det = el("details", "mh-ask-args");
      if (isCritical) det.open = true;
      det.append(el("summary", "", "查看调用参数"), el("pre", "", ask.arguments));
      box.append(det);
    }
    const acts = el("div", "mh-ask-acts");
    const blockAlways = Boolean(isCritical && risk?.allowAlwaysBlocked !== false);
    const yes = el("button", blockAlways ? "mh-btn danger-confirm" : "mh-btn primary", blockAlways ? "允许一次（需确认）" : "允许一次");
    yes.type = "button";
    let armed = false;
    let armTimer = null;
    yes.addEventListener("click", () => {
      if (blockAlways && !armed) {
        armed = true;
        yes.classList.add("is-armed");
        yes.textContent = "再次点击确认放行";
        clearTimeout(armTimer);
        armTimer = setTimeout(() => {
          armed = false;
          yes.classList.remove("is-armed");
          yes.textContent = "允许一次（需确认）";
        }, 5000);
        return;
      }
      clearTimeout(armTimer);
      submit("allowed-once", "允许");
    });
    const always = el("button", "mh-btn", "始终允许");
    always.type = "button";
    if (blockAlways) {
      always.disabled = true;
      always.dataset.blocked = "critical";
      always.title = "安全围栏：高危命令禁止一键始终允许";
    } else {
      always.addEventListener("click", () => submit("allowed-always", "始终允许"));
    }
    const no = el("button", "mh-btn danger", "拒绝");
    no.type = "button";
    no.addEventListener("click", () => submit("rejected", "拒绝"));
    acts.append(yes, always, no);
    box.append(acts);
    return box;
  }

  // 提问卡（单选/多选/自填，支持回车秒回）
  const qs = Array.isArray(ask.questions) ? ask.questions : [];
  const parts = [];
  qs.forEach((q, idx) => {
    const wrap = el("div", "mh-ask-q");
    wrap.append(el("div", "mh-ask-qlabel", q.label || q.question || "问题 " + (idx + 1)));
    const opts = el("div", "mh-ask-opts");
    const sync = () => {
      const missing = parts.filter(({ opts: o, other: inp }) => !o.querySelector(".on") && !inp.value.trim()).length;
      if (goBtn) goBtn.disabled = missing > 0;
    };
    for (const o of Array.isArray(q.options) ? q.options : []) {
      const btn = el("button", "mh-ask-opt", o.label || o.value || "");
      btn.type = "button";
      btn.dataset.v = String(o.value ?? o.label ?? "");
      btn.addEventListener("click", () => {
        if (q.multiSelect) btn.classList.toggle("on");
        else for (const sib of opts.children) sib.classList.toggle("on", sib === btn);
        sync();
      });
      opts.append(btn);
    }
    wrap.append(opts);
    const other = el("input", "mh-ask-input");
    other.placeholder = "或者直接输入回答，按 Enter 快速提交…";
    other.addEventListener("input", sync);
    other.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" && !ev.shiftKey && goBtn && !goBtn.disabled) {
        ev.preventDefault();
        goBtn.click();
      }
    });
    wrap.append(other);
    parts.push({ q, opts, other });
    box.append(wrap);
  });

  const acts = el("div", "mh-ask-acts");
  const goBtn = el("button", "mh-btn primary", qs.length > 1 ? "提交答案" : "提交");
  goBtn.type = "button";
  goBtn.disabled = qs.length > 0;
  goBtn.addEventListener("click", () => {
    const answers = parts.map(({ q, opts, other }) => {
      const row = { id: String(q.id ?? ""), selected: [...opts.querySelectorAll(".on")].map((b) => b.dataset.v) };
      if (other.value.trim()) row.custom = other.value.trim();
      return row;
    });
    submit({ answers }, "提交");
  });
  acts.append(goBtn);
  box.append(acts);
  return box;
}

// 轻量零延迟自定义 Tooltip（替代迟钝的原生 title）
let tipNode = null;
function ensureTip() {
  if (tipNode) return tipNode;
  tipNode = el("div");
  tipNode.id = "mh-tooltip";
  document.body.append(tipNode);
  return tipNode;
}

export function attachTooltip(node, textFn) {
  const show = () => {
    const text = typeof textFn === "function" ? textFn() : textFn;
    if (!text) return;
    // 在矮透明桌面 HUD 或窄桌宠窗口中 DOM tooltip 会被透明窗口边界截断，改用系统原生 title 气泡（可自由浮出窗口外）
    if (window.innerHeight < 96 || window.innerWidth < 280) {
      node.title = text;
      return;
    }
    const tip = ensureTip();
    tip.textContent = text;
    tip.classList.add("show");
    const rect = node.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let left = rect.left + rect.width / 2 - tw / 2;
    left = clamp(left, 8, Math.max(8, window.innerWidth - tw - 8));
    let top = rect.top - th - 8;
    if (top < 8) top = rect.bottom + 8;
    tip.style.left = Math.round(left) + "px";
    tip.style.top = Math.round(top) + "px";
  };
  const hide = () => tipNode?.classList.remove("show");
  node.addEventListener("mouseenter", show);
  node.addEventListener("mouseleave", hide);
  node.addEventListener("focus", show);
  node.addEventListener("blur", hide);
}

/**
 * 通用高工艺模态确认/向导弹窗（纯安全 DOM，支持异步分步进度与可复制命令回执）。
 */
export function openConfirmDialog({
  title = "确认操作",
  subtitle = "",
  tone = "default",
  items = [],
  checkboxes = [],
  confirmLabel = "确认执行",
  cancelLabel = "取消",
  danger = false,
  onConfirm,
} = {}) {
  const backdrop = el("div", "mh-modal-backdrop");
  const modal = el("div", `mh-modal tone-${danger ? "danger" : tone}`);
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");

  const head = el("div", "mh-modal-head");
  const headTxt = el("div", "mh-modal-title");
  headTxt.append(el("h3", "", title));
  if (subtitle) headTxt.append(el("p", "", subtitle));
  const closeX = el("button", "mh-modal-x", "×");
  closeX.type = "button";
  closeX.title = "关闭";
  head.append(headTxt, closeX);
  modal.append(head);

  const body = el("div", "mh-modal-body");
  if (Array.isArray(items) && items.length) {
    const ul = el("div", "mh-modal-list");
    for (const it of items) {
      const row = el("div", "mh-modal-item");
      const txt = el("div", "mh-modal-item-txt");
      txt.append(el("b", "", it.label || ""));
      if (it.detail) txt.append(el("span", "", it.detail));
      row.append(txt);
      if (it.badge) row.append(el("span", `mh-pill ${it.tone || ""}`.trim(), it.badge));
      ul.append(row);
    }
    body.append(ul);
  }

  const checkedMap = {};
  if (Array.isArray(checkboxes) && checkboxes.length) {
    const cList = el("div", "mh-modal-checks");
    for (const cb of checkboxes) {
      checkedMap[cb.id] = Boolean(cb.checked);
      const label = el("label", "mh-modal-check" + (cb.disabled ? " is-locked" : ""));
      const inp = document.createElement("input");
      inp.type = "checkbox";
      inp.checked = Boolean(cb.checked);
      inp.disabled = Boolean(cb.disabled);
      inp.addEventListener("change", () => {
        checkedMap[cb.id] = inp.checked;
      });
      const txt = el("div", "mh-modal-check-txt");
      txt.append(el("b", "", cb.label || ""));
      if (cb.desc) txt.append(el("span", "", cb.desc));
      label.append(inp, txt);
      cList.append(label);
    }
    body.append(cList);
  }

  const progressBox = el("div", "mh-modal-progress");
  progressBox.hidden = true;
  body.append(progressBox);
  modal.append(body);

  const foot = el("div", "mh-modal-foot");
  const cancelBtn = el("button", "mh-btn ghost", cancelLabel);
  cancelBtn.type = "button";
  const okBtn = el("button", `mh-btn ${danger ? "danger" : "primary"}`, confirmLabel);
  okBtn.type = "button";
  foot.append(cancelBtn, okBtn);
  modal.append(foot);
  backdrop.append(modal);
  document.body.append(backdrop);

  let busy = false;
  const onKey = (ev) => {
    if (ev.key === "Escape" && !busy) ui.close();
  };
  document.addEventListener("keydown", onKey);

  const ui = {
    close() {
      document.removeEventListener("keydown", onKey);
      backdrop.remove();
    },
    setBusy(msg) {
      busy = true;
      cancelBtn.disabled = true;
      okBtn.disabled = true;
      closeX.disabled = true;
      okBtn.textContent = msg || "处理中…";
      progressBox.hidden = false;
      progressBox.replaceChildren(el("div", "mh-modal-status", msg || "正在执行，请稍候…"));
    },
    setSteps(steps) {
      progressBox.hidden = false;
      const list = el("div", "mh-modal-steps");
      for (const s of Array.isArray(steps) ? steps : []) {
        const row = el("div", `mh-step-row is-${s.status || "done"}`);
        const tag = s.status === "failed" ? "失败" : s.status === "skipped" ? "跳过" : "完成";
        const pillCls = s.status === "failed" ? "bad" : s.status === "skipped" ? "" : "ok";
        const txt = el("div", "mh-step-txt");
        txt.append(el("b", "", s.label || ""), s.detail ? el("span", "", s.detail) : el("span", ""));
        row.append(el("span", `mh-pill ${pillCls}`.trim(), tag), txt);
        list.append(row);
      }
      progressBox.replaceChildren(list);
    },
    setDone(summary, extraCmd) {
      busy = false;
      closeX.disabled = false;
      if (summary) {
        progressBox.hidden = false;
        progressBox.prepend(el("div", "mh-modal-summary ok", summary));
      }
      if (extraCmd) {
        const cmdBox = el("div", "mh-modal-cmd");
        const code = el("code", "", extraCmd);
        const cpBtn = el("button", "mh-btn xs ghost", "复制命令");
        cpBtn.type = "button";
        cpBtn.addEventListener("click", async () => {
          try {
            await navigator.clipboard?.writeText(extraCmd);
            cpBtn.textContent = "已复制";
          } catch {
            cpBtn.textContent = "请手动复制";
          }
        });
        cmdBox.append(code, cpBtn);
        progressBox.append(cmdBox);
      }
      const doneBtn = el("button", "mh-btn primary", "完成");
      doneBtn.type = "button";
      doneBtn.addEventListener("click", () => ui.close());
      foot.replaceChildren(doneBtn);
    },
    setError(msg, extraCmd) {
      busy = false;
      cancelBtn.disabled = false;
      okBtn.disabled = false;
      closeX.disabled = false;
      okBtn.textContent = "重试";
      progressBox.hidden = false;
      progressBox.append(el("div", "mh-modal-summary bad", msg || "操作未能完全成功"));
      if (extraCmd) {
        const cmdBox = el("div", "mh-modal-cmd");
        cmdBox.append(el("code", "", extraCmd));
        progressBox.append(cmdBox);
      }
    },
  };

  cancelBtn.addEventListener("click", () => { if (!busy) ui.close(); });
  closeX.addEventListener("click", () => { if (!busy) ui.close(); });
  backdrop.addEventListener("click", (ev) => {
    if (ev.target === backdrop && !busy) ui.close();
  });
  okBtn.addEventListener("click", async () => {
    if (busy) return;
    if (typeof onConfirm === "function") {
      try {
        await onConfirm({ ...checkedMap }, ui);
      } catch (error) {
        ui.setError(String(error?.message ?? error));
      }
    } else {
      ui.close();
    }
  });

  if (danger || tone === "danger") setTimeout(() => cancelBtn.focus(), 0);
  else setTimeout(() => okBtn.focus(), 0);
  return ui;
}
