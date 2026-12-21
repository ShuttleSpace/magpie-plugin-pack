// 视图：工作区与多 Bot 群聊协作中心（零 innerHTML，共享于独立 PC 端与 Magpie 插件）
// 包含：群组/私聊房间列表、单平台 Bot 矩阵、@bot 调度、模型切换、附件上传、工作区文件树与多机控制（Orca 模式）。
import { agentAvatar, el } from "../shared/components.mjs";
import { ago } from "../shared/format.mjs";
import { uiIcon } from "../shared/icons.mjs";
import { collabApi } from "./collab-api.mjs";

const ui = {
  activeGroupId: null,
  activeHostId: "local",
  showBotForm: false,
  showGroupForm: false,
  showHostForm: false,
  showDrawer: false,
  draftText: "",
  modelOverride: "",
  pendingAttachments: [],
  workspaceItems: [],
  workspaceError: "",
  workspaceLoadedFor: "",
};

function getCollab(ctx) {
  return ctx.store?.collab ?? { catalog: [], bots: [], groups: [], remoteHosts: [], messagesByGroup: {} };
}

function activeGroup(collab) {
  if (ui.activeGroupId && collab.groups.some((g) => g.id === ui.activeGroupId)) {
    return collab.groups.find((g) => g.id === ui.activeGroupId);
  }
  const first = collab.groups[0] ?? null;
  if (first) ui.activeGroupId = first.id;
  return first;
}

function buildSelect(options, value, onChange) {
  const sel = el("select", "collab-input");
  for (const opt of options) {
    const o = el("option", "", opt.label);
    o.value = opt.value;
    if (opt.value === value) o.selected = true;
    sel.append(o);
  }
  if (onChange) sel.addEventListener("change", () => onChange(sel.value));
  return sel;
}

function buildBotForm(collab, ctx) {
  const form = el("div", "collab-form");
  const catalog = collab.catalog ?? [];
  const nameIn = el("input", "collab-input");
  nameIn.placeholder = "Bot 名称（如 Claude 架构师）";
  const wsIn = el("input", "collab-input");
  wsIn.placeholder = "默认工作区目录（可选）";
  const sysIn = el("textarea", "collab-input");
  sysIn.rows = 2;
  sysIn.placeholder = "角色职责 / System Prompt（可选）";
  let engine = catalog[0]?.id ?? "claude";
  let modelId = catalog[0]?.models?.[0] ?? "cli-default";

  const modelSel = buildSelect((catalog[0]?.models ?? ["cli-default"]).map((m) => ({ value: m, label: m })), modelId, (v) => { modelId = v; });
  const engineSel = buildSelect(catalog.map((c) => ({ value: c.id, label: c.label })), engine, (v) => {
    engine = v;
    const found = catalog.find((c) => c.id === v);
    const models = found?.models ?? ["cli-default"];
    modelId = models[0];
    modelSel.replaceChildren(...models.map((m) => { const o = el("option", "", m); o.value = m; return o; }));
  });

  const privLabel = el("label", "collab-check");
  const privCb = el("input");
  privCb.type = "checkbox";
  privLabel.append(privCb, el("span", "", "隐私隔离（仅限私聊，禁入群组）"));

  const saveBtn = el("button", "mh-btn primary xs", "创建 Bot");
  saveBtn.type = "button";
  saveBtn.addEventListener("click", async () => {
    if (saveBtn.disabled) return;
    const name = nameIn.value.trim();
    if (!name) { ctx.actions.toast?.({ title: "请输入 Bot 名称", kind: "warn" }); return; }
    saveBtn.disabled = true;
    const out = await collabApi.collabBot({
      action: "create",
      name,
      engine,
      modelId,
      defaultWorkspace: wsIn.value.trim(),
      systemPrompt: sysIn.value.trim(),
      privateIsolated: privCb.checked,
    });
    saveBtn.disabled = false;
    if (!out?.ok) { ctx.actions.toast?.({ title: "创建失败", detail: out?.error || "", kind: "bad" }); return; }
    ui.showBotForm = false;
    await ctx.actions.refreshCollab?.();
    ctx.actions.toast?.({ title: `已创建「${out.bot.name}」`, kind: "ok" });
  });

  form.append(nameIn, engineSel, modelSel, wsIn, sysIn, privLabel, saveBtn);
  return form;
}

function buildGroupForm(collab, ctx) {
  const form = el("div", "collab-form");
  const nameIn = el("input", "collab-input");
  nameIn.placeholder = "工作区群组名称（如 核心重构组）";
  const wsIn = el("input", "collab-input");
  wsIn.placeholder = "工作区目录绝对路径（支持附件上传与文件树）";
  const policySel = buildSelect([
    { value: "mentions", label: "按 @提及 调度（默认）" },
    { value: "broadcast", label: "广播给群内所有 Bot" },
    { value: "admin", label: "未 @ 时交由管理员 Bot" },
  ], "mentions");

  const picked = new Set();
  const memberBox = el("div", "collab-checks");
  for (const bot of collab.bots.filter((b) => !b.privateIsolated)) {
    const lb = el("label", "collab-check");
    const cb = el("input");
    cb.type = "checkbox";
    cb.addEventListener("change", () => { if (cb.checked) picked.add(bot.id); else picked.delete(bot.id); });
    lb.append(cb, el("span", "", `${bot.name} (${bot.engine})`));
    memberBox.append(lb);
  }
  if (!memberBox.childNodes.length) memberBox.append(el("span", "muted", "暂无可入群的 Bot，可先创建群组后再拉人。"));

  const saveBtn = el("button", "mh-btn primary xs", "创建群组");
  saveBtn.type = "button";
  saveBtn.addEventListener("click", async () => {
    if (saveBtn.disabled) return;
    const name = nameIn.value.trim();
    if (!name) { ctx.actions.toast?.({ title: "请输入群组名称", kind: "warn" }); return; }
    saveBtn.disabled = true;
    const out = await collabApi.collabGroup({
      action: "create",
      name,
      workspacePath: wsIn.value.trim(),
      dispatchPolicy: policySel.value,
      memberBotIds: [...picked],
    });
    saveBtn.disabled = false;
    if (!out?.ok) { ctx.actions.toast?.({ title: "创建失败", detail: out?.error || "", kind: "bad" }); return; }
    ui.showGroupForm = false;
    ui.activeGroupId = out.group.id;
    await ctx.actions.refreshCollab?.();
    ctx.actions.toast?.({ title: `已创建「${out.group.name}」`, kind: "ok" });
  });

  form.append(nameIn, wsIn, policySel, memberBox, saveBtn);
  return form;
}

function buildHostForm(ctx) {
  const form = el("div", "collab-form");
  const uriIn = el("input", "collab-input");
  uriIn.placeholder = "粘贴 magpie://pair?... 链接（可选）";
  const nameIn = el("input", "collab-input");
  nameIn.placeholder = "主机别名（如 办公室台式机）";
  const urlIn = el("input", "collab-input");
  urlIn.placeholder = "主机地址（如 http://100.64.0.2:3477）";
  const tokIn = el("input", "collab-input");
  tokIn.placeholder = "访问令牌 Token（可选）";

  const saveBtn = el("button", "mh-btn primary xs", "绑定远程主机");
  saveBtn.type = "button";
  saveBtn.addEventListener("click", async () => {
    const out = await collabApi.collabHost({
      action: "add",
      uri: uriIn.value.trim() || undefined,
      name: nameIn.value.trim() || undefined,
      url: urlIn.value.trim() || undefined,
      token: tokIn.value.trim() || undefined,
    });
    if (!out?.ok) { ctx.actions.toast?.({ title: "绑定主机失败", detail: out?.error || "", kind: "bad" }); return; }
    ui.showHostForm = false;
    await ctx.actions.refreshCollab?.();
    ctx.actions.toast?.({ title: `已绑定主机「${out.host.name}」`, kind: "ok" });
  });

  form.append(uriIn, nameIn, urlIn, tokIn, saveBtn);
  return form;
}

function renderRail(collab, ctx, repaint) {
  const rail = el("aside", "collab-rail");

  // 1) 群组与私聊房间
  const gHdr = el("div", "collab-sec-hdr");
  const gBtn = el("button", "mh-btn ghost xs", ui.showGroupForm ? "收起" : "+ 新建群组");
  gBtn.type = "button";
  gBtn.addEventListener("click", () => { ui.showGroupForm = !ui.showGroupForm; repaint(); });
  gHdr.append(el("b", "", "工作区群组"), gBtn);
  rail.append(gHdr);
  if (ui.showGroupForm) rail.append(buildGroupForm(collab, ctx));

  const gList = el("div", "collab-list");
  for (const g of collab.groups) {
    const row = el("button", "collab-item" + (ui.activeGroupId === g.id ? " on" : ""));
    row.type = "button";
    const badge = el("span", "mh-pill", g.kind === "dm" ? "私聊" : `${g.memberBotIds.length} Bot`);
    row.append(el("span", "collab-item-name", g.name), badge);
    row.addEventListener("click", () => {
      ui.activeGroupId = g.id;
      ui.workspaceLoadedFor = "";
      ui.pendingAttachments = [];
      repaint();
    });
    gList.append(row);
  }
  if (!collab.groups.length) gList.append(el("div", "muted collab-empty", "尚未创建群组，先在下方建 Bot 再组建工作区群聊。"));
  rail.append(gList);

  // 2) 单平台 Bot 矩阵
  const bHdr = el("div", "collab-sec-hdr");
  const bBtn = el("button", "mh-btn ghost xs", ui.showBotForm ? "收起" : "+ 新建 Bot");
  bBtn.type = "button";
  bBtn.addEventListener("click", () => { ui.showBotForm = !ui.showBotForm; repaint(); });
  bHdr.append(el("b", "", "Bot 矩阵"), bBtn);
  rail.append(bHdr);
  if (ui.showBotForm) rail.append(buildBotForm(collab, ctx));

  const bList = el("div", "collab-list");
  for (const b of collab.bots) {
    const card = el("div", "collab-bot-row");
    const info = el("div", "collab-bot-info");
    info.append(agentAvatar(b.engine, 20), el("span", "collab-item-name", b.name));
    const ops = el("div", "collab-bot-ops");
    const dmBtn = el("button", "mh-btn ghost xs", "私聊");
    dmBtn.type = "button";
    dmBtn.addEventListener("click", async () => {
      const out = await collabApi.collabGroup({ action: "dm", botId: b.id });
      if (out?.ok) { ui.activeGroupId = out.group.id; await ctx.actions.refreshCollab?.(); }
    });
    const delBtn = el("button", "mh-btn danger xs", "删");
    delBtn.type = "button";
    delBtn.addEventListener("click", async () => {
      if (typeof window !== "undefined" && typeof window.confirm === "function") {
        if (!window.confirm(`确认删除 Bot「${b.name}」？`)) return;
      }
      delBtn.disabled = true;
      await collabApi.collabBot({ action: "delete", id: b.id });
      await ctx.actions.refreshCollab?.();
    });
    ops.append(dmBtn, delBtn);
    card.append(info, ops);
    bList.append(card);
  }
  rail.append(bList);

  // 3) 多主机远程设备控制（Orca 模式）
  const hHdr = el("div", "collab-sec-hdr");
  const hBtn = el("button", "mh-btn ghost xs", ui.showHostForm ? "收起" : "+ 绑主机");
  hBtn.type = "button";
  hBtn.addEventListener("click", () => { ui.showHostForm = !ui.showHostForm; repaint(); });
  hHdr.append(el("b", "", "设备控制"), hBtn);
  rail.append(hHdr);
  if (ui.showHostForm) rail.append(buildHostForm(ctx));

  const hList = el("div", "collab-list");
  const localItem = el("button", "collab-item" + (ui.activeHostId === "local" ? " on" : ""));
  localItem.type = "button";
  localItem.append(uiIcon("server", 13), el("span", "collab-item-name", "本机"), el("span", "mh-pill ok", "在线"));
  localItem.addEventListener("click", () => { ui.activeHostId = "local"; repaint(); });
  hList.append(localItem);

  for (const h of collab.remoteHosts ?? []) {
    const row = el("div", "collab-bot-row");
    const selBtn = el("button", "collab-host-sel" + (ui.activeHostId === h.id ? " on" : ""));
    selBtn.type = "button";
    selBtn.append(el("span", "collab-item-name", h.name), el("span", "mh-pill " + (h.lastStatus === "online" ? "ok" : ""), h.lastStatus === "online" ? "在线" : "待探"));
    selBtn.addEventListener("click", () => { ui.activeHostId = h.id; repaint(); });

    const ops = el("div", "collab-bot-ops");
    const pBtn = el("button", "mh-btn ghost xs", "探");
    pBtn.type = "button";
    pBtn.addEventListener("click", async () => {
      const out = await collabApi.collabHost({ action: "probe", id: h.id });
      await ctx.actions.refreshCollab?.();
      ctx.actions.toast?.({ title: out?.online ? `${h.name} 在线` : `${h.name} 未响应`, detail: out?.error || "", kind: out?.online ? "ok" : "warn" });
    });
    const rBtn = el("button", "mh-btn danger xs", "×");
    rBtn.type = "button";
    rBtn.addEventListener("click", async () => {
      await collabApi.collabHost({ action: "remove", id: h.id });
      if (ui.activeHostId === h.id) ui.activeHostId = "local";
      await ctx.actions.refreshCollab?.();
    });
    ops.append(pBtn, rBtn);
    row.append(selBtn, ops);
    hList.append(row);
  }
  rail.append(hList);
  return rail;
}

async function loadWorkspace(rootPath, repaint) {
  if (!rootPath || ui.workspaceLoadedFor === rootPath) return;
  ui.workspaceLoadedFor = rootPath;
  const res = await collabApi.collabWorkspace(rootPath);
  ui.workspaceItems = res?.items ?? [];
  ui.workspaceError = res?.ok ? "" : (res?.error || "无法读取目录");
  repaint();
}

function renderMessageCard(group, msg, ctx) {
  const card = el("div", "collab-msg" + (msg.senderKind === "human" ? " mine" : ""));
  const top = el("div", "collab-msg-top");
  top.append(agentAvatar(msg.engine === "human" ? "human" : msg.engine, 20), el("b", "", msg.senderName || msg.senderId));
  if (msg.modelId) top.append(el("span", "mh-pill", msg.modelId));
  if (msg.status === "running") {
    top.append(el("span", "mh-pill ok", "工作中…"));
    const stopBtn = el("button", "mh-btn danger xs", "停止");
    stopBtn.type = "button";
    stopBtn.addEventListener("click", async () => {
      await collabApi.collabMessage({ action: "abort", groupId: group.id, messageId: msg.id });
      await ctx.actions.refreshCollab?.();
    });
    top.append(stopBtn);
  } else if (msg.status === "error") {
    top.append(el("span", "mh-pill bad", "异常"));
  } else if (msg.status === "aborted") {
    top.append(el("span", "mh-pill warn", "已中断"));
  }
  top.append(el("span", "muted tabular", ago(msg.createdAt)));
  card.append(top);

  if (Array.isArray(msg.attachments) && msg.attachments.length) {
    const chips = el("div", "collab-chips");
    for (const a of msg.attachments) chips.append(el("span", "mh-pill", a.name || a.path));
    card.append(chips);
  }
  const content = msg.text || (msg.status === "running" ? "正在执行 Agent 任务，请稍候…" : "");
  card.append(el("pre", "collab-msg-body", content));
  return card;
}

function buildComposer(group, members, collab, ctx, repaint) {
  const box = el("div", "collab-composer");
  const mentionBar = el("div", "collab-mentions");
  const insertToken = (tok) => { ui.draftText = `${ui.draftText}${ui.draftText && !ui.draftText.endsWith(" ") ? " " : ""}${tok} `; repaint(); };

  const allChip = el("button", "chip-btn", "@all");
  allChip.type = "button";
  allChip.addEventListener("click", () => insertToken("@all"));
  mentionBar.append(allChip);
  for (const m of members) {
    const chip = el("button", "chip-btn", `@${m.name}`);
    chip.type = "button";
    chip.addEventListener("click", () => insertToken(`@${m.name}`));
    mentionBar.append(chip);
  }

  const models = [...new Set(["", ...(collab.catalog ?? []).flatMap((c) => c.models ?? [])])];
  const modelSel = buildSelect(models.map((m) => ({ value: m, label: m || "默认模型（跟随 Bot）" })), ui.modelOverride, (v) => { ui.modelOverride = v; });

  const fileInput = el("input");
  fileInput.type = "file";
  fileInput.hidden = true;
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    if (!group.workspacePath) {
      ctx.actions.toast?.({ title: "无法上传附件", detail: "请先为群组设置有效的工作区目录。", kind: "warn" });
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const b64 = String(reader.result || "").split(",")[1] || "";
      const out = await collabApi.collabUpload({ root: group.workspacePath, filename: file.name, dataBase64: b64 });
      if (!out?.ok) { ctx.actions.toast?.({ title: "上传失败", detail: out?.error || "", kind: "bad" }); return; }
      ui.pendingAttachments.push({ name: out.name, path: out.path, size: out.size });
      ui.workspaceLoadedFor = "";
      repaint();
    };
    reader.readAsDataURL(file);
  });

  const attachBtn = el("button", "mh-btn ghost xs");
  attachBtn.type = "button";
  attachBtn.append(uiIcon("paperclip", 13), el("span", "", "附件"));
  attachBtn.addEventListener("click", () => fileInput.click());

  const attChips = el("div", "collab-chips");
  for (const a of ui.pendingAttachments) {
    const pill = el("button", "chip-btn on", `${a.name} ×`);
    pill.type = "button";
    pill.addEventListener("click", () => { ui.pendingAttachments = ui.pendingAttachments.filter((x) => x.path !== a.path); repaint(); });
    attChips.append(pill);
  }

  const ta = el("textarea", "collab-textarea");
  ta.rows = 3;
  ta.placeholder = "输入消息，用 @Bot 精确调度（Ctrl+Enter 发送）…";
  ta.value = ui.draftText;
  ta.addEventListener("input", () => { ui.draftText = ta.value; });

  const sendBtn = el("button", "mh-btn primary", "发送");
  sendBtn.type = "button";
  const sendMsg = async () => {
    if (sendBtn.disabled) return;
    const text = ta.value.trim();
    if (!text) return;
    sendBtn.disabled = true;
    sendBtn.textContent = "发送中";
    const out = await collabApi.collabMessage({
      action: "send",
      groupId: group.id,
      text,
      modelOverride: ui.modelOverride || "",
      attachments: ui.pendingAttachments,
    });
    sendBtn.disabled = false;
    sendBtn.textContent = "发送";
    if (!out?.ok) { ctx.actions.toast?.({ title: "发送失败", detail: out?.error || "", kind: "bad" }); return; }
    ui.draftText = "";
    ui.pendingAttachments = [];
    await ctx.actions.refreshCollab?.();
  };
  ta.addEventListener("keydown", (ev) => { if (ev.ctrlKey && ev.key === "Enter") { ev.preventDefault(); void sendMsg(); } });
  sendBtn.addEventListener("click", () => { void sendMsg(); });

  const tools = el("div", "collab-composer-tools");
  tools.append(modelSel, attachBtn, fileInput, sendBtn);
  box.append(mentionBar, ...(ui.pendingAttachments.length ? [attChips] : []), ta, tools);
  return box;
}

function renderDrawer(group, repaint) {
  const drawer = el("aside", "collab-drawer");
  const hdr = el("div", "collab-sec-hdr");
  const refBtn = el("button", "mh-btn ghost xs", "刷新");
  refBtn.type = "button";
  refBtn.addEventListener("click", () => { ui.workspaceLoadedFor = ""; void loadWorkspace(group.workspacePath, repaint); });
  hdr.append(el("b", "", "工作区文件"), refBtn);
  drawer.append(hdr);

  if (ui.workspaceError) {
    drawer.append(el("div", "muted collab-empty", ui.workspaceError));
    return drawer;
  }
  const list = el("div", "collab-list");
  for (const item of ui.workspaceItems) {
    const btn = el("button", "collab-file");
    btn.type = "button";
    btn.append(uiIcon(item.type === "dir" ? "folder" : "copy", 12), el("span", "collab-item-name", item.path));
    btn.addEventListener("click", () => { ui.draftText = `${ui.draftText}${ui.draftText ? " " : ""}@file ${item.path} `; repaint(); });
    list.append(btn);
  }
  if (!ui.workspaceItems.length) list.append(el("div", "muted collab-empty", "目录为空或尚未加载。"));
  drawer.append(list);
  return drawer;
}

export function renderCollabView(body, actEl, ctx) {
  const repaint = () => renderCollabView(body, actEl, ctx);
  const collab = getCollab(ctx);
  const group = activeGroup(collab);
  actEl.replaceChildren(el("span", "muted tabular", `${collab.groups.length} 个房间 · ${collab.bots.length} 个 Bot · ${(collab.remoteHosts ?? []).length} 台远程主机`));

  const root = el("div", "collab-grid" + (ui.showDrawer && group ? " with-drawer" : ""));
  root.append(renderRail(collab, ctx, repaint));

  const stage = el("section", "collab-stage");
  if (!group) {
    stage.append(el("div", "empty-box", "在左侧创建一个 Bot（绑定 Claude Code / Codex / OpenCode / Gemini 等），再创建工作区群组即可开始多 Bot 协同群聊与私聊。"));
    root.append(stage);
    body.replaceChildren(root);
    return;
  }

  const members = group.memberBotIds.map((id) => collab.bots.find((b) => b.id === id)).filter(Boolean);
  const hdr = el("div", "collab-stage-hdr");
  const titleBox = el("div", "collab-stage-title");
  titleBox.append(el("h3", "", group.name), el("span", "muted privacy-blur", group.workspacePath || "未绑定工作区目录"));
  const hdrOps = el("div", "collab-bot-ops");

  if (group.kind === "group") {
    const candidates = collab.bots.filter((b) => !b.privateIsolated && !group.memberBotIds.includes(b.id));
    if (candidates.length) {
      const addSel = buildSelect([{ value: "", label: "+ 拉入 Bot" }, ...candidates.map((b) => ({ value: b.id, label: b.name }))], "", async (bid) => {
        if (!bid) return;
        await collabApi.collabGroup({ action: "add-member", groupId: group.id, botId: bid });
        await ctx.actions.refreshCollab?.();
      });
      hdrOps.append(addSel);
    }
  }
  const drawerBtn = el("button", "mh-btn ghost xs", ui.showDrawer ? "收起文件" : "工作区文件");
  drawerBtn.type = "button";
  drawerBtn.addEventListener("click", () => {
    ui.showDrawer = !ui.showDrawer;
    if (ui.showDrawer) void loadWorkspace(group.workspacePath, repaint);
    else repaint();
  });
  const clearBtn = el("button", "mh-btn ghost xs", "清空");
  clearBtn.type = "button";
  clearBtn.addEventListener("click", async () => {
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
      if (!window.confirm(`确认清空「${group.name}」的消息记录？`)) return;
    }
    clearBtn.disabled = true;
    await collabApi.collabMessage({ action: "clear", groupId: group.id });
    clearBtn.disabled = false;
    await ctx.actions.refreshCollab?.();
  });
  hdrOps.append(drawerBtn, clearBtn);
  hdr.append(titleBox, hdrOps);

  const timeline = el("div", "collab-timeline");
  const msgs = collab.messagesByGroup?.[group.id] ?? [];
  if (!msgs.length) timeline.append(el("div", "empty-box", "暂无消息，输入需求或使用 @Bot 调度成员"));
  for (const m of msgs) timeline.append(renderMessageCard(group, m, ctx));

  stage.append(hdr, timeline, buildComposer(group, members, collab, ctx, repaint));
  root.append(stage);
  if (ui.showDrawer) {
    if (group.workspacePath && ui.workspaceLoadedFor !== group.workspacePath) void loadWorkspace(group.workspacePath, repaint);
    root.append(renderDrawer(group, repaint));
  }
  body.replaceChildren(root);
  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => { timeline.scrollTop = timeline.scrollHeight; });
  }
}
