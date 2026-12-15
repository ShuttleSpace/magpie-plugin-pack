// 视图 3：额度与多账号管理（明确极性切换 + 仅看在用/全部切换 + 防爆备用推荐）
import { agentAvatar, el, linearMeter, quotaRing, sparkline } from "../shared/components.mjs";
import { ago, freshnessInfo, percentOf, quotaMetric, until } from "../shared/format.mjs";
import { clientMeta, uiIcon } from "../shared/icons.mjs";

function renderFallbackClients(host, quotas, history, polarity) {
  const clients = quotas?.clients ?? [];
  const series = history?.series ?? [];
  const grid = el("div", "quota-grid");
  let okCount = 0;

  for (const c of clients) {
    const meta = clientMeta(c.client);
    if (c?.status === "ok" && Array.isArray(c.quotas) && c.quotas.length) {
      okCount++;
      const card = el("div", "qcard");
      const top = el("div", "qcard-top");
      top.append(quotaRing(c.quotas.map((q) => percentOf(q)), 56, polarity));
      const id = el("div", "qcard-id");
      const title = el("div", "qcard-title");
      title.append(agentAvatar(c.client, 20), el("h3", "", meta.name));
      id.append(title);
      id.append(el("div", "qcard-sub privacy-blur", [c.account?.label, c.account?.plan].filter(Boolean).join(" · ") || "CLI 直连"));
      top.append(id);
      card.append(top);

      const list = el("div", "qwin-list");
      for (const q of c.quotas) {
        const m = quotaMetric(percentOf(q), polarity);
        const w = el("div", "qwin");
        const wTop = el("div", "qwin-top");
        wTop.append(el("span", "qwin-nm", q.name || q.id), el("span", "qwin-val " + m.level, m.display));
        w.append(wTop, linearMeter(m.barPct, m.level));
        const sub = el("div", "qwin-sub");
        sub.append(el("span", "", q.shortLabel || ""), el("span", "", q.resetAt ? until(q.resetAt) : ""));
        w.append(sub);
        list.append(w);
      }
      card.append(list);

      const row = series.find((s) => s.client === c.client);
      if (row) {
        const sp = sparkline(row.points);
        if (sp) card.append(sp);
        if (row.burn) {
          const hrs = row.burn.fullInMs ? row.burn.fullInMs / 3_600_000 : 0;
          const txt = hrs
            ? `消耗 ${row.burn.percentPerHour.toFixed(1)}%/h · 预计 ${hrs < 1 ? Math.max(1, Math.round(row.burn.fullInMs / 60_000)) + " 分钟" : hrs.toFixed(1) + "h"} 后满`
            : `消耗 ${row.burn.percentPerHour.toFixed(1)}%/h`;
          card.append(el("div", "qwin-sub", txt));
        }
      }
      grid.append(card);
    }
  }

  if (!okCount) {
    const notes = clients.map((c) => {
      const n = clientMeta(c.client).name;
      if (c?.status === "no_plan_limits") return `${n}：API Key 无套餐限制`;
      if (c?.status === "signed_out") return `${n}：未登录`;
      return `${n}：${c?.notice || "读取失败"}`;
    });
    const empty = el("div", "empty-box");
    empty.append(el("b", "", "暂未读取到套餐额度"));
    empty.append(document.createTextNode(notes.join(" · ") || "登录 Magpie 的任意 Provider 或 Claude/Codex CLI 后，这里会自动汇总全部窗口。"));
    host.append(empty);
    return;
  }
  host.append(grid);
}

export function renderQuotasView(body, actEl, ctx) {
  const { store, usedProviders, actions } = ctx;
  const settings = store.settings ?? {};
  const polarity = settings.quotaPolarity ?? "remaining";
  const showAll = !!settings.showAllProviders;
  const allAccounts = store.quotas?.providers ?? [];
  const usedCount = allAccounts.filter((a) => usedProviders.has(a.provider)).length;

  // 顶栏控制：全部 / 仅看在用 + 显示剩余 / 已用
  actEl.replaceChildren();
  const filterSeg = el("div", "seg");
  const btnAll = el("button", showAll ? "on" : "", `全部供应商 (${allAccounts.length})`);
  btnAll.type = "button";
  btnAll.addEventListener("click", () => actions.updateSettings({ showAllProviders: true }, true));
  const btnUsed = el("button", !showAll ? "on" : "", `仅看在用${usedCount ? ` (${usedCount})` : ""}`);
  btnUsed.type = "button";
  btnUsed.addEventListener("click", () => actions.updateSettings({ showAllProviders: false }, true));
  filterSeg.append(btnAll, btnUsed);

  const polSeg = el("div", "seg");
  const btnRem = el("button", polarity === "remaining" ? "on" : "", "显示剩余");
  btnRem.type = "button";
  btnRem.addEventListener("click", () => actions.updateSettings({ quotaPolarity: "remaining" }, true));
  const btnUse = el("button", polarity === "used" ? "on" : "", "显示已用");
  btnUse.type = "button";
  btnUse.addEventListener("click", () => actions.updateSettings({ quotaPolarity: "used" }, true));
  polSeg.append(btnRem, btnUse);
  const forceBtn = el("button", "mh-btn ghost");
  forceBtn.type = "button";
  forceBtn.append(uiIcon("refresh", 13), el("span", "", "强制刷新额度"));
  forceBtn.addEventListener("click", async () => {
    forceBtn.disabled = true;
    forceBtn.lastChild.textContent = "刷新中…";
    await actions.forceRefreshQuotas?.();
    forceBtn.disabled = false;
    forceBtn.lastChild.textContent = "强制刷新额度";
  });
  actEl.append(filterSeg, polSeg, forceBtn);

  const frag = document.createDocumentFragment();

  // 智能防爆建议
  const rec = store.recommendations;
  if (rec?.atRisk?.length) {
    const ban = el("div", "rec-banner");
    const left = el("div", "rec-left");
    left.append(uiIcon("alert", 16));
    const names = rec.atRisk.slice(0, 2).map((w) => `${clientMeta(w.provider).short}·${w.window} (剩 ${Math.round(w.remainingPct)}%)`).join("、");
    left.append(el("span", "", `高危预警：${names}`));
    ban.append(left);
    if (rec.alternatives?.length) {
      const alts = el("div", "rec-alts");
      alts.append(el("span", "muted", "建议切换至："));
      for (const a of rec.alternatives) {
        alts.append(el("span", "mh-pill ok", `${clientMeta(a.provider).short} 剩 ${a.remainingPct}%`));
      }
      ban.append(alts);
    }
    frag.append(ban);
  }

  // 0. Magpie 实时 429 / 爆额告警卡（来自 ~/.config/magpie/limit-notices.json）
  const limitNotices = (store.quotas?.limitNotices ?? []).filter((n) => n.ageMs == null || n.ageMs < 48 * 3_600_000);
  if (limitNotices.length) {
    const nCard = el("section", "card");
    const nHead = el("div", "card-head");
    nHead.append(el("h2", "", "Magpie 实时 429 限流 / 爆额记录"), el("span", "hint", `${limitNotices.length} 条告警`));
    nCard.append(nHead);
    const nList = el("div", "qwin-list");
    for (const n of limitNotices.slice(0, 6)) {
      const row = el("div", "qwin");
      const top = el("div", "qwin-top");
      const nm = el("span", "qwin-nm");
      nm.append(agentAvatar(n.provider, 16), el("span", "", ` ${clientMeta(n.provider).name}${n.account ? " · " + n.account : ""}`));
      top.append(nm, el("span", "mh-pill bad", n.status ? `HTTP ${n.status}` : "已限流"));
      row.append(top);
      const sub = el("div", "qwin-sub");
      sub.append(el("span", "", (n.error || n.why || "").slice(0, 88)), el("span", "", n.at ? ago(Date.parse(n.at)) : ""));
      row.append(sub);
      nList.append(row);
    }
    nCard.append(nList);
    frag.append(nCard);
  }

  // 1. 各 Agent 原生订阅额度区（始终可见：展示 Claude Code / Codex 直连套餐窗口，不藏在兜底分支里）
  const nativeClients = (store.quotas?.clients ?? []).filter((c) => c && c.client);
  if (nativeClients.length) {
    const natSec = el("section", "card");
    const natHead = el("div", "card-head");
    const okNative = nativeClients.filter((c) => c.status === "ok").length;
    natHead.append(el("h2", "", "Agent 原生订阅额度（本地直连）"), el("span", "hint", `${okNative}/${nativeClients.length} 路直连可用`));
    natSec.append(natHead);
    const natRow = el("div", "quota-grid");
    for (const c of nativeClients) {
      const meta = clientMeta(c.client);
      const card = el("div", "qcard");
      const top = el("div", "qcard-top");
      if (c.status === "ok" && c.quotas?.length) {
        top.append(quotaRing(c.quotas.map((q) => percentOf(q)), 52, polarity));
      } else {
        top.append(agentAvatar(c.client, 36));
      }
      const id = el("div", "qcard-id");
      const title = el("div", "qcard-title");
      title.append(el("h3", "", meta.name));
      const badgeText = c.status === "ok" ? (c.account?.plan || "订阅在线") : c.status === "no_plan_limits" ? "API Key / 无套餐窗" : c.status === "signed_out" ? "未登录" : "未就绪";
      title.append(el("span", "mh-pill " + (c.status === "ok" ? "ok" : ""), badgeText));
      id.append(title);
      id.append(el("div", "qcard-sub privacy-blur", c.account?.label || c.notice || "读取本机客户端直连订阅窗口"));
      top.append(id);
      card.append(top);

      if (c.status === "ok" && c.quotas?.length) {
        const wList = el("div", "qwin-list");
        for (const q of c.quotas) {
          const m = quotaMetric(percentOf(q), polarity);
          const item = el("div", "qwin");
          const wTop = el("div", "qwin-top");
          wTop.append(el("span", "qwin-nm", q.name || q.id), el("span", "qwin-val " + m.level, m.display));
          item.append(wTop, linearMeter(m.barPct, m.level));
          if (q.resetAt) item.append(el("div", "qwin-sub", until(q.resetAt)));
          wList.append(item);
        }
        card.append(wList);
      }
      natRow.append(card);
    }
    natSec.append(natRow);
    frag.append(natSec);
  }

  const accounts = showAll || usedProviders.size === 0
    ? allAccounts
    : allAccounts.filter((a) => usedProviders.has(a.provider));

  if (!showAll && allAccounts.length > accounts.length) {
    const tip = el("div", "rec-banner info");
    const left = el("div", "rec-left");
    left.append(el("span", "", `当前为「仅看在用」视图（显示 ${accounts.length}/${allAccounts.length} 个 Magpie 供应商账号）`));
    const showAllBtn = el("button", "mh-btn primary xs", `展开全部 ${allAccounts.length} 个账号`);
    showAllBtn.type = "button";
    showAllBtn.addEventListener("click", () => actions.updateSettings({ showAllProviders: true }, true));
    tip.append(left, showAllBtn);
    frag.append(tip);
  }

  if (!accounts.length) {
    renderFallbackClients(frag, store.quotas, store.history, polarity);
    body.replaceChildren(frag);
    return;
  }

  // 7d 走势索引
  const histIndex = new Map();
  for (const s of store.quotaHistory?.series ?? []) histIndex.set(s.account + "\u0000" + s.window, s);

  // 按 provider 分组
  const groups = new Map();
  for (const a of accounts) {
    const list = groups.get(a.provider) ?? (groups.set(a.provider, []), groups.get(a.provider));
    list.push(a);
  }

  const grid = el("div", "quota-grid");
  for (const [providerId, list] of groups) {
    const meta = clientMeta(providerId);
    const measured = list.flatMap((a) => (a.windows ?? []).map((w) => percentOf(w)).filter((v) => v != null));
    const card = el("div", "qcard");

    const top = el("div", "qcard-top");
    if (measured.length) {
      top.append(quotaRing(measured.slice().sort((a, b) => b - a).slice(0, 3), 56, polarity));
    } else {
      top.append(agentAvatar(providerId, 44));
    }
    const id = el("div", "qcard-id");
    const lastRead = list.map((a) => a.readAt).filter(Boolean).sort().pop();
    const arbAt = Math.max(0, ...list.flatMap((a) => (a.windows ?? []).map((w) => w.arb?.observedAt ?? 0)));
    const readAt = Math.max(lastRead ? Date.parse(lastRead) : 0, arbAt);
    const fresh = freshnessInfo(list[0].freshness, readAt || null);
    if (fresh.stale) card.classList.add("is-stale");

    const title = el("div", "qcard-title");
    title.append(agentAvatar(providerId, 18), el("h3", "", list[0].name || meta.name));
    if (list[0].plan) title.append(el("span", "mh-pill live", list[0].plan));
    if (readAt) {
      title.append(el("span", `mh-pill ${fresh.stale ? "warn" : fresh.cls}`, fresh.stale ? "陈旧 >30m" : fresh.label));
    }
    id.append(title);

    const bits = ["个人实时额度"];
    if (list.length > 1) bits.push(`${list.length} 个账号`);
    if (readAt) bits.push("读于 " + ago(readAt));
    if (bits.length) id.append(el("div", "qcard-sub", bits.join(" · ")));
    top.append(id);
    card.append(top);

    for (const a of list) {
      if (list.length > 1 && a.user) card.append(el("div", "qcard-acc privacy-blur", a.user));
      if (a.drift) {
        card.append(el("div", "qcard-sub", `字段结构变化（${a.drift}），暂无法计算进度。`));
        continue;
      }
      const dailyMap = store.quotas?.creditsDaily ?? {};
      const wList = el("div", "qwin-list");
      for (const w of a.windows ?? []) {
        const p = percentOf(w);
        const item = el("div", "qwin");
        const wTop = el("div", "qwin-top");
        wTop.append(el("span", "qwin-nm", w.name));

        if (p != null) {
          const m = quotaMetric(p, polarity);
          wTop.append(el("span", "qwin-val " + m.level, m.display));
          item.append(wTop, linearMeter(m.barPct, m.level));
        } else {
          const valStr = w.left != null ? `剩 ${w.left}${w.unit ?? ""}` : (w.display || "—");
          wTop.append(el("span", "qwin-val", valStr));
          item.append(wTop);
        }

        const sub = el("div", "qwin-sub");
        const leftText = [];
        if (w.runsOut) leftText.push(w.runsOut);
        else if (w.resetsAt) leftText.push(until(w.resetsAt));
        const dailyHit = dailyMap[`${a.provider}|${a.user ?? ""}|${w.name}`]?.last;
        if (dailyHit && typeof dailyHit.used === "number") {
          const dUsed = Number.isInteger(dailyHit.used) ? String(dailyHit.used) : dailyHit.used.toFixed(2).replace(/\.?0+$/, "");
          leftText.push(`今日已用 ${dUsed}`);
        }
        if (w.arb && w.arb.cross > 0) leftText.push(`${w.arb.cross + 1} 源仲裁${w.arb.mismatch ? "·有分歧" : ""}`);
        sub.append(el("span", "", leftText.join(" · ")));

        const hist = histIndex.get((a.provider + "|" + (a.user ?? "")) + "\u0000" + w.name);
        if (hist?.dropPerHour > 0) {
          const burn = el("span", "", `▼ ${hist.dropPerHour.toFixed(2)}/h`);
          burn.style.color = "var(--warn)";
          sub.append(burn);
        }
        if (sub.childElementCount) item.append(sub);
        if (hist?.points?.length >= 2) {
          const sp = sparkline(hist.points.map((pt) => pt.left), { height: 22, color: meta.color });
          if (sp) item.append(sp);
        }
        wList.append(item);
      }
      if (wList.childElementCount) card.append(wList);
      if (Array.isArray(a.info) && a.info.length && !wList.childElementCount) {
        const infoList = el("div", "qwin-list");
        for (const row of a.info.slice(0, 3)) {
          const item = el("div", "qwin-top");
          item.append(el("span", "qwin-nm", row.name), el("span", "qcard-sub privacy-blur", row.display));
          infoList.append(item);
        }
        card.append(infoList);
      }
    }
    grid.append(card);
  }

  frag.append(grid);
  body.replaceChildren(frag);
}
