// 鹊楼 (magpie-hud) 工作区、多 Bot 群聊/私聊、会话全流程与多机控制（Orca 模式）核心引擎。
//
// 设计原则：
//   - 零第三方依赖，纯 Node.js >= 22 ESM，兼容 Bun 单文件编译侧车；
//   - 原子落盘（tmp + rename）至 ~/.magpie-agents/collab/store.json，与宿主和独立版共享同一数据目录；
//   - 所有外部 CLI 调用严格走 shell: false + 参数数组；所有工作区路径严格 realpath 防穿越与软链逃逸；
//   - 单一事实源：COLLAB_ENGINE_CATALOG 同时驱动后端校验与前端模型选择器。
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { createMessaging } from "./messaging.mjs";
import { listSessions } from "./sessions.mjs";

const MAX_GROUP_MEMBERS = 12;
const MAX_MESSAGES_PER_GROUP = 300;
const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;
const IGNORED_TREE_DIRS = new Set([".git", "node_modules", "dist", ".magpie-uploads", "unpackage"]);
const HEADLESS_CLI_ENGINES = new Set(["claude", "codex", "opencode", "mimocode", "gemini", "qwen"]);
const VALID_DISPATCH_POLICIES = new Set(["mentions", "broadcast", "admin"]);
const VALID_ISOLATION_MODES = new Set(["shared", "git-worktree"]);
const VALID_THINKING_LEVELS = new Set(["default", "low", "medium", "high"]);
const VALID_PERMISSION_PRESETS = new Set(["default", "ask", "plan", "auto-edit"]);

export const COLLAB_ENGINE_CATALOG = Object.freeze([
  { id: "claude", label: "Claude Code", cli: "claude", models: ["cli-default", "claude-sonnet-4-5", "claude-opus-4-1", "claude-haiku-3-5"] },
  { id: "codex", label: "Codex", cli: "codex", models: ["cli-default", "gpt-5-codex", "gpt-5", "o3"] },
  { id: "opencode", label: "OpenCode", cli: "opencode", models: ["cli-default", "anthropic/claude-sonnet-4-5", "openai/gpt-5", "deepseek/deepseek-reasoner"] },
  { id: "gemini", label: "Gemini CLI", cli: "gemini", models: ["cli-default", "gemini-2.5-pro", "gemini-2.5-flash"] },
  { id: "qwen", label: "Qwen Code", cli: "qwen", models: ["cli-default", "qwen3-coder-plus", "qwen3-coder-flash"] },
  { id: "mimocode", label: "MiMo Code", cli: "mimocode", models: ["cli-default", "mimo-v2-flash"] },
  { id: "dsh", label: "DeepSeek Harness", cli: "dsh", models: ["cli-default", "deepseek-chat", "deepseek-reasoner"] },
]);

const ENGINE_BY_ID = new Map(COLLAB_ENGINE_CATALOG.map((item) => [item.id, item]));
const activeChildren = new Map(); // messageId -> { groupId, child }

function emptyStore() {
  return {
    version: 1,
    bots: [],
    groups: [],
    messagesByGroup: {},
    managedSessions: [],
    hiddenSessionIds: [],
    remoteHosts: [],
  };
}

export function resolveCollabStorePath(env = process.env) {
  const home = env?.MAGPIE_AGENTS_HOME || homedir();
  return join(home, ".magpie-agents", "collab", "store.json");
}

function loadStore(env = process.env) {
  const file = resolveCollabStorePath(env);
  if (!existsSync(file)) return emptyStore();
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    return {
      ...emptyStore(),
      ...(raw && typeof raw === "object" ? raw : {}),
      bots: Array.isArray(raw?.bots) ? raw.bots : [],
      groups: Array.isArray(raw?.groups) ? raw.groups : [],
      messagesByGroup: raw?.messagesByGroup && typeof raw.messagesByGroup === "object" ? raw.messagesByGroup : {},
      managedSessions: Array.isArray(raw?.managedSessions) ? raw.managedSessions : [],
      hiddenSessionIds: Array.isArray(raw?.hiddenSessionIds) ? raw.hiddenSessionIds : [],
      remoteHosts: Array.isArray(raw?.remoteHosts) ? raw.remoteHosts : [],
    };
  } catch {
    return emptyStore();
  }
}

function saveStore(store, env = process.env) {
  const file = resolveCollabStorePath(env);
  mkdirSync(join(file, ".."), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, JSON.stringify(store, null, 2) + "\n", "utf8");
  renameSync(tmp, file);
  return store;
}

function newId(prefix) {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
}

function cleanStr(val, maxLen = 200) {
  return String(val ?? "").trim().slice(0, maxLen);
}

function normalizeBotInput(input, existing = null) {
  const name = cleanStr(input?.name ?? existing?.name, 48);
  if (!name) throw new Error("Bot 名称不能为空。");
  const engine = cleanStr(input?.engine ?? existing?.engine ?? "claude", 32).toLowerCase();
  if (!ENGINE_BY_ID.has(engine)) throw new Error(`不支持的 Agent 平台：${engine}`);
  const thinking = cleanStr(input?.thinkingLevel ?? existing?.thinkingLevel ?? "default", 16).toLowerCase();
  const perm = cleanStr(input?.permissionPreset ?? existing?.permissionPreset ?? "default", 16).toLowerCase();
  return {
    name,
    engine,
    role: cleanStr(input?.role ?? existing?.role ?? "通用开发", 40),
    modelId: cleanStr(input?.modelId ?? existing?.modelId ?? "cli-default", 120) || "cli-default",
    thinkingLevel: VALID_THINKING_LEVELS.has(thinking) ? thinking : "default",
    permissionPreset: VALID_PERMISSION_PRESETS.has(perm) ? perm : "default",
    defaultWorkspace: cleanStr(input?.defaultWorkspace ?? existing?.defaultWorkspace ?? "", 500),
    systemPrompt: cleanStr(input?.systemPrompt ?? existing?.systemPrompt ?? "", 2000),
    privateIsolated: Boolean(input?.privateIsolated ?? existing?.privateIsolated ?? false),
  };
}

// ── Bots CRUD ──────────────────────────────────────────────────────────
export function listBots(env = process.env) {
  return loadStore(env).bots;
}

export function createBot(input, env = process.env) {
  const store = loadStore(env);
  const fields = normalizeBotInput(input);
  const now = Date.now();
  const bot = { id: newId("bot"), ...fields, createdAt: now, updatedAt: now };
  store.bots.push(bot);
  saveStore(store, env);
  return bot;
}

export function updateBot(id, patch, env = process.env) {
  const store = loadStore(env);
  const idx = store.bots.findIndex((b) => b.id === String(id));
  if (idx === -1) throw new Error("未找到指定 Bot。");
  const cur = store.bots[idx];
  const fields = normalizeBotInput(patch, cur);
  const next = { ...cur, ...fields, id: cur.id, updatedAt: Date.now() };
  if (next.privateIsolated) {
    for (const grp of store.groups) {
      if (grp.kind === "group") grp.memberBotIds = grp.memberBotIds.filter((bid) => bid !== cur.id);
    }
  }
  store.bots[idx] = next;
  saveStore(store, env);
  return next;
}

export function deleteBot(id, env = process.env) {
  const botId = String(id || "");
  const store = loadStore(env);
  const before = store.bots.length;
  store.bots = store.bots.filter((b) => b.id !== botId);
  if (store.bots.length === before) return { ok: false, error: "未找到指定 Bot。" };
  const removedGroupIds = [];
  store.groups = store.groups.filter((grp) => {
    if (grp.kind === "dm" && grp.memberBotIds.includes(botId)) {
      removedGroupIds.push(grp.id);
      return false;
    }
    grp.memberBotIds = grp.memberBotIds.filter((bid) => bid !== botId);
    if (grp.adminBotId === botId) grp.adminBotId = grp.memberBotIds[0] ?? null;
    return true;
  });
  for (const gid of removedGroupIds) delete store.messagesByGroup[gid];
  saveStore(store, env);
  return { ok: true, id: botId };
}

// ── Workspaces & Groups / DM Rooms ─────────────────────────────────────
function validateGroupMembers(store, memberIds, kind) {
  const unique = [...new Set((Array.isArray(memberIds) ? memberIds : []).map(String).filter(Boolean))];
  if (unique.length > MAX_GROUP_MEMBERS) throw new Error(`单个群组最多支持 ${MAX_GROUP_MEMBERS} 个 Bot。`);
  for (const bid of unique) {
    const bot = store.bots.find((b) => b.id === bid);
    if (!bot) throw new Error(`Bot 不存在：${bid}`);
    if (kind === "group" && bot.privateIsolated) throw new Error(`隐私隔离 Bot「${bot.name}」仅允许私聊，不可拉入群组。`);
  }
  return unique;
}

export function listGroups(env = process.env) {
  return loadStore(env).groups;
}

export function createGroup(input, env = process.env) {
  const store = loadStore(env);
  const name = cleanStr(input?.name, 60);
  if (!name) throw new Error("群组名称不能为空。");
  const kind = input?.kind === "dm" ? "dm" : "group";
  const memberBotIds = validateGroupMembers(store, input?.memberBotIds, kind);
  const policy = cleanStr(input?.dispatchPolicy ?? "mentions", 20).toLowerCase();
  const isolation = cleanStr(input?.isolationMode ?? "shared", 20).toLowerCase();
  const now = Date.now();
  const group = {
    id: newId(kind === "dm" ? "dm" : "grp"),
    name,
    kind,
    workspacePath: cleanStr(input?.workspacePath ?? "", 500),
    isolationMode: VALID_ISOLATION_MODES.has(isolation) ? isolation : "shared",
    adminBotId: memberBotIds.includes(input?.adminBotId) ? input.adminBotId : (memberBotIds[0] ?? null),
    dispatchPolicy: VALID_DISPATCH_POLICIES.has(policy) ? policy : "mentions",
    memberBotIds,
    announcement: cleanStr(input?.announcement ?? "", 500),
    paused: Boolean(input?.paused ?? false),
    createdAt: now,
    updatedAt: now,
  };
  store.groups.push(group);
  store.messagesByGroup[group.id] = [];
  saveStore(store, env);
  return group;
}

export function updateGroup(id, patch, env = process.env) {
  const store = loadStore(env);
  const grp = store.groups.find((g) => g.id === String(id));
  if (!grp) throw new Error("未找到指定群组。");
  if (patch?.name !== undefined) {
    const nextName = cleanStr(patch.name, 60);
    if (!nextName) throw new Error("群组名称不能为空。");
    grp.name = nextName;
  }
  if (patch?.workspacePath !== undefined) grp.workspacePath = cleanStr(patch.workspacePath, 500);
  if (patch?.announcement !== undefined) grp.announcement = cleanStr(patch.announcement, 500);
  if (patch?.paused !== undefined) grp.paused = Boolean(patch.paused);
  if (patch?.dispatchPolicy && VALID_DISPATCH_POLICIES.has(patch.dispatchPolicy)) grp.dispatchPolicy = patch.dispatchPolicy;
  if (patch?.isolationMode && VALID_ISOLATION_MODES.has(patch.isolationMode)) grp.isolationMode = patch.isolationMode;
  if (Array.isArray(patch?.memberBotIds)) {
    grp.memberBotIds = validateGroupMembers(store, patch.memberBotIds, grp.kind);
  }
  if (patch?.adminBotId !== undefined) {
    grp.adminBotId = grp.memberBotIds.includes(patch.adminBotId) ? patch.adminBotId : (grp.memberBotIds[0] ?? null);
  }
  grp.updatedAt = Date.now();
  saveStore(store, env);
  return grp;
}

export function deleteGroup(id, env = process.env) {
  const gid = String(id || "");
  const store = loadStore(env);
  const before = store.groups.length;
  store.groups = store.groups.filter((g) => g.id !== gid);
  if (store.groups.length === before) return { ok: false, error: "未找到指定群组。" };
  delete store.messagesByGroup[gid];
  saveStore(store, env);
  return { ok: true, id: gid };
}

export function addGroupMember(groupId, botId, env = process.env) {
  const store = loadStore(env);
  const grp = store.groups.find((g) => g.id === String(groupId));
  if (!grp) throw new Error("未找到指定群组。");
  if (grp.kind !== "group") throw new Error("私聊房间不能再添加其他 Bot。");
  grp.memberBotIds = validateGroupMembers(store, [...grp.memberBotIds, botId], grp.kind);
  if (!grp.adminBotId) grp.adminBotId = grp.memberBotIds[0] ?? null;
  grp.updatedAt = Date.now();
  saveStore(store, env);
  return grp;
}

export function removeGroupMember(groupId, botId, env = process.env) {
  const store = loadStore(env);
  const grp = store.groups.find((g) => g.id === String(groupId));
  if (!grp) throw new Error("未找到指定群组。");
  grp.memberBotIds = grp.memberBotIds.filter((bid) => bid !== String(botId));
  if (grp.adminBotId === String(botId)) grp.adminBotId = grp.memberBotIds[0] ?? null;
  grp.updatedAt = Date.now();
  saveStore(store, env);
  return grp;
}

export function getOrCreateDmGroup(botId, env = process.env) {
  const store = loadStore(env);
  const bot = store.bots.find((b) => b.id === String(botId));
  if (!bot) throw new Error("未找到指定 Bot。");
  const existing = store.groups.find((g) => g.kind === "dm" && g.memberBotIds[0] === bot.id);
  if (existing) return existing;
  const now = Date.now();
  const dm = {
    id: newId("dm"),
    name: `${bot.name} · 私聊`,
    kind: "dm",
    workspacePath: bot.defaultWorkspace || "",
    isolationMode: "shared",
    adminBotId: bot.id,
    dispatchPolicy: "mentions",
    memberBotIds: [bot.id],
    announcement: "",
    paused: false,
    createdAt: now,
    updatedAt: now,
  };
  store.groups.push(dm);
  store.messagesByGroup[dm.id] = [];
  saveStore(store, env);
  return dm;
}

// ── @bot 识别与 CLI 命令构造 ────────────────────────────────────────────
export function parseMentions(text, members = []) {
  let stripped = String(text ?? "").replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, " ");
  if (/(?:^|[\s(,，。！!？?])@(all|everyone|所有人|全体)(?=$|[\s),，。！!？?])/i.test(stripped)) {
    return { all: true, botIds: members.map((m) => m.id) };
  }
  const sorted = [...members].sort((a, b) => b.name.length - a.name.length);
  const matchedIds = [];
  for (const bot of sorted) {
    const escaped = bot.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`(?:^|(?<![a-zA-Z0-9_.]))@${escaped}(?=$|[^a-zA-Z0-9_-])`, "gi");
    if (re.test(stripped)) {
      if (!matchedIds.includes(bot.id)) matchedIds.push(bot.id);
      stripped = stripped.replace(re, " ");
    }
  }
  return { all: false, botIds: matchedIds };
}

export function buildCollabCommand({ engine = "claude", prompt = "", modelId = "cli-default", resumeSessionId = null, forkFromSessionId = null } = {}) {
  const cleanEngine = String(engine || "claude").toLowerCase();
  const meta = ENGINE_BY_ID.get(cleanEngine) ?? ENGINE_BY_ID.get("claude");
  const textPrompt = String(prompt ?? "");
  const hasModel = Boolean(modelId && modelId !== "cli-default");

  if (cleanEngine === "claude") {
    const args = ["-p", textPrompt, "--output-format", "text"];
    const target = forkFromSessionId || resumeSessionId;
    if (target) args.push("--resume", String(target));
    if (forkFromSessionId) args.push("--fork-session");
    if (hasModel) args.push("--model", String(modelId));
    return { cmd: meta.cli, args };
  }
  if (cleanEngine === "codex") {
    const args = ["exec"];
    if (hasModel) args.push("--model", String(modelId));
    args.push(textPrompt);
    return { cmd: meta.cli, args };
  }
  if (cleanEngine === "gemini") {
    const args = ["-p", textPrompt];
    if (hasModel) args.push("-m", String(modelId));
    return { cmd: meta.cli, args };
  }
  if (cleanEngine === "opencode" || cleanEngine === "mimocode") {
    const args = ["run", textPrompt];
    if (hasModel) args.push("-m", String(modelId));
    return { cmd: meta.cli, args };
  }
  const args = ["-p", textPrompt];
  if (hasModel && cleanEngine === "qwen") args.push("-m", String(modelId));
  return { cmd: meta.cli, args };
}

function appendRoomMessage(store, groupId, msg) {
  if (!Array.isArray(store.messagesByGroup[groupId])) store.messagesByGroup[groupId] = [];
  const list = store.messagesByGroup[groupId];
  list.push(msg);
  if (list.length > MAX_MESSAGES_PER_GROUP) list.splice(0, list.length - MAX_MESSAGES_PER_GROUP);
}

function resolveDispatchTargets(group, members, mentions) {
  if (!members.length) return [];
  if (group.kind === "dm") return [members[0]];
  if (mentions.botIds.length > 0) return members.filter((m) => mentions.botIds.includes(m.id));
  if (group.dispatchPolicy === "broadcast") return members;
  const admin = members.find((m) => m.id === group.adminBotId);
  return [admin ?? members[0]];
}

function composeBotPrompt(bot, text, attachments) {
  const parts = [];
  if (bot.systemPrompt) parts.push(`[System Instructions]\n${bot.systemPrompt}`);
  if (attachments.length > 0) {
    const list = attachments.map((a) => `- ${a.path || a.name}`).join("\n");
    parts.push(`[Attached Workspace Files]\n${list}`);
  }
  parts.push(String(text || ""));
  return parts.join("\n\n");
}

function updateStoredMessage(groupId, messageId, patch, env, onUpdate) {
  const store = loadStore(env);
  const list = store.messagesByGroup[groupId];
  if (!Array.isArray(list)) return null;
  const msg = list.find((m) => m.id === messageId);
  if (!msg) return null;
  Object.assign(msg, patch);
  saveStore(store, env);
  onUpdate?.({ groupId, messageId, status: msg.status });
  return msg;
}

function launchBotReply({ group, bot, replyMsg, promptText, modelId, env, spawnImpl, onUpdate }) {
  const startedAt = Date.now();
  const { cmd, args } = buildCollabCommand({ engine: bot.engine, prompt: promptText, modelId });
  const cwd = group.workspacePath || bot.defaultWorkspace || process.cwd();
  let child;
  try {
    child = spawnImpl(cmd, args, { cwd, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  } catch (err) {
    updateStoredMessage(group.id, replyMsg.id, { status: "error", text: `无法启动 ${cmd}：${String(err?.message ?? err)}`, durationMs: Date.now() - startedAt }, env, onUpdate);
    return;
  }
  activeChildren.set(replyMsg.id, { groupId: group.id, child });
  let stdout = "";
  let stderr = "";
  let settled = false;
  const finish = (status, body) => {
    if (settled) return;
    settled = true;
    activeChildren.delete(replyMsg.id);
    updateStoredMessage(group.id, replyMsg.id, { status, text: body, durationMs: Date.now() - startedAt }, env, onUpdate);
  };
  child.stdout?.on("data", (chunk) => { stdout += chunk.toString("utf8"); });
  child.stderr?.on("data", (chunk) => { stderr += chunk.toString("utf8"); });
  child.once?.("error", (err) => finish("error", `执行失败：${String(err?.message ?? err)}`));
  child.once?.("close", (code) => {
    const out = stdout.trim() || stderr.trim();
    if (code === 0) finish("done", out || "(已执行完成，无标准输出)");
    else finish("error", out || `进程退出码：${code ?? "unknown"}`);
  });
}

export function sendRoomMessage({ groupId, text, modelOverride = "", attachments = [], env = process.env, spawnImpl = spawn, onUpdate = null } = {}) {
  const cleanText = String(text ?? "").trim();
  if (!cleanText) throw new Error("消息内容不能为空。");
  const store = loadStore(env);
  const group = store.groups.find((g) => g.id === String(groupId));
  if (!group) throw new Error("未找到指定群组。");
  if (group.paused) throw new Error("当前群组已暂停派发，请先恢复后再发送。");

  const members = group.memberBotIds.map((id) => store.bots.find((b) => b.id === id)).filter(Boolean);
  const mentions = parseMentions(cleanText, members);
  const safeAttachments = (Array.isArray(attachments) ? attachments : []).slice(0, 12).map((a) => ({
    name: cleanStr(a?.name || a?.path, 120),
    path: cleanStr(a?.path || a?.name, 260),
    size: Number.isFinite(a?.size) ? a.size : 0,
  }));
  const cleanModelOverride = cleanStr(modelOverride, 120);
  const now = Date.now();
  const userMessage = {
    id: newId("msg"),
    groupId: group.id,
    senderKind: "human",
    senderId: "human",
    senderName: "你",
    engine: "human",
    modelId: cleanModelOverride || null,
    text: cleanText,
    mentions: mentions.botIds,
    mentionAll: mentions.all,
    attachments: safeAttachments,
    status: "done",
    createdAt: now,
    durationMs: 0,
  };
  appendRoomMessage(store, group.id, userMessage);

  const targets = resolveDispatchTargets(group, members, mentions);
  const replies = targets.map((bot) => {
    const chosenModel = cleanModelOverride || bot.modelId || "cli-default";
    const reply = {
      id: newId("msg"),
      groupId: group.id,
      senderKind: "bot",
      senderId: bot.id,
      senderName: bot.name,
      engine: bot.engine,
      modelId: chosenModel,
      text: "",
      mentions: [],
      attachments: [],
      status: "running",
      createdAt: Date.now(),
      durationMs: 0,
    };
    appendRoomMessage(store, group.id, reply);
    return { bot, reply, chosenModel };
  });
  saveStore(store, env);
  onUpdate?.({ groupId: group.id, messageId: userMessage.id });

  for (const { bot, reply, chosenModel } of replies) {
    const promptText = composeBotPrompt(bot, cleanText, safeAttachments);
    launchBotReply({ group, bot, replyMsg: reply, promptText, modelId: chosenModel, env, spawnImpl, onUpdate });
  }
  return { ok: true, userMessage, replies: replies.map((r) => r.reply), targets: targets.map((b) => b.id) };
}

export function abortRoomMessage(groupId, messageId, env = process.env, onUpdate = null) {
  const entry = activeChildren.get(String(messageId));
  if (entry) {
    try { entry.child.kill("SIGTERM"); } catch { /* ignore */ }
    activeChildren.delete(String(messageId));
  }
  const updated = updateStoredMessage(String(groupId), String(messageId), { status: "aborted", text: "已由用户中断。" }, env, onUpdate);
  return { ok: Boolean(updated || entry), message: updated };
}

export function clearRoomMessages(groupId, env = process.env) {
  const store = loadStore(env);
  if (!store.groups.some((g) => g.id === String(groupId))) throw new Error("未找到指定群组。");
  store.messagesByGroup[String(groupId)] = [];
  saveStore(store, env);
  return { ok: true };
}

// ── 工作区文件树与安全附件上传 ──────────────────────────────────────────
export function assertInsideWorkspace(root, relPath = ".") {
  if (typeof relPath !== "string" || relPath.includes("\0")) throw new Error("非法路径。");
  const absRoot = realpathSync(resolve(root));
  if (isAbsolute(relPath)) throw new Error("不允许使用绝对子路径。");
  const candidate = resolve(absRoot, relPath);
  const rel = relative(absRoot, candidate);
  if (rel.startsWith("..") || isAbsolute(rel)) throw new Error("路径越界，已拒绝访问。");
  if (existsSync(candidate)) {
    const realRel = relative(absRoot, realpathSync(candidate));
    if (realRel.startsWith("..") || isAbsolute(realRel)) throw new Error("软链目标越出工作区，已拒绝访问。");
  }
  return { absRoot, target: candidate, relPath: rel.split(sep).join("/") || "." };
}

export function listWorkspaceTree(root, relDir = ".", { depth = 2, limit = 150 } = {}) {
  const rawRoot = String(root || "").trim();
  if (!rawRoot || !existsSync(rawRoot)) return { ok: false, error: "工作区目录不存在。", items: [] };
  const { absRoot, target } = assertInsideWorkspace(rawRoot, relDir || ".");
  const items = [];
  const walk = (dir, curDepth) => {
    if (items.length >= limit) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (items.length >= limit) break;
      if (IGNORED_TREE_DIRS.has(ent.name)) continue;
      const full = join(dir, ent.name);
      const rel = relative(absRoot, full).split(sep).join("/");
      if (ent.isDirectory()) {
        items.push({ path: rel, name: ent.name, type: "dir" });
        if (curDepth < depth) walk(full, curDepth + 1);
      } else if (ent.isFile()) {
        let size = 0;
        try { size = statSync(full).size; } catch { /* ignore */ }
        items.push({ path: rel, name: ent.name, type: "file", size });
      }
    }
  };
  walk(target, 1);
  return { ok: true, root: absRoot, items };
}

export function saveWorkspaceAttachment({ root, filename, dataBase64, maxBytes = MAX_ATTACHMENT_BYTES } = {}) {
  const rawRoot = String(root || "").trim();
  if (!rawRoot || !existsSync(rawRoot)) throw new Error("请先为当前群组配置有效的工作区目录。");
  const absRoot = realpathSync(resolve(rawRoot));
  const safeName = String(filename || "upload.bin").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 100);
  if (!safeName || safeName === "." || safeName === "..") throw new Error("文件名无效。");
  const buf = Buffer.from(String(dataBase64 || ""), "base64");
  if (buf.length === 0) throw new Error("附件内容为空。");
  if (buf.length > maxBytes) throw new Error(`附件超出上限（最大 ${Math.round(maxBytes / 1024 / 1024)} MB）。`);
  const uploadDir = join(absRoot, ".magpie-uploads");
  mkdirSync(uploadDir, { recursive: true });
  const target = join(uploadDir, safeName);
  assertInsideWorkspace(absRoot, join(".magpie-uploads", safeName));
  writeFileSync(target, buf);
  return { ok: true, name: safeName, path: `.magpie-uploads/${safeName}`, size: buf.length };
}

// ── 会话全流程（新建 / 分叉 / 删除 / 恢复隐藏） ─────────────────────────
export async function createManagedSession({
  client = "claude",
  folder = "",
  title = "",
  prompt = "",
  modelId = "cli-default",
  botId = null,
  groupId = null,
  env = process.env,
  messagingFactory = createMessaging,
} = {}) {
  const cleanClient = cleanStr(client, 32).toLowerCase() || "claude";
  if (!ENGINE_BY_ID.has(cleanClient)) throw new Error(`不支持的会话平台：${cleanClient}`);
  const cleanPrompt = String(prompt ?? "").trim();
  const cleanFolder = cleanStr(folder, 500);
  const now = Date.now();
  let launchResult = null;
  if (cleanPrompt && HEADLESS_CLI_ENGINES.has(cleanClient)) {
    const messaging = messagingFactory();
    const listing = await listSessions();
    launchResult = await messaging.start(
      { client: cleanClient, folder: cleanFolder || undefined, text: cleanPrompt, withoutFolder: !cleanFolder },
      { allSessions: listing.sessions, startFolders: listing.startFolders },
    );
  }
  const entry = {
    id: launchResult?.id || newId("sess"),
    client: cleanClient,
    folder: cleanFolder,
    title: cleanStr(title || cleanPrompt.slice(0, 40) || `${cleanClient} 新会话`, 80),
    modelId: cleanStr(modelId, 120) || "cli-default",
    botId: botId || null,
    groupId: groupId || null,
    parentSessionId: null,
    forkFromId: null,
    state: launchResult?.state || "created",
    deletedAt: null,
    createdAt: now,
  };
  const store = loadStore(env);
  store.managedSessions.unshift(entry);
  store.hiddenSessionIds = store.hiddenSessionIds.filter((id) => id !== entry.id);
  saveStore(store, env);
  return { ok: true, session: entry, launchResult };
}

export function forkManagedSession({
  sourceSessionId,
  client = "claude",
  folder = "",
  title = "",
  prompt = "",
  modelId = "cli-default",
  env = process.env,
  spawnImpl = spawn,
} = {}) {
  const srcId = cleanStr(sourceSessionId, 128);
  if (!srcId) throw new Error("缺少源会话 ID。");
  const cleanClient = cleanStr(client, 32).toLowerCase() || "claude";
  const cleanFolder = cleanStr(folder, 500);
  const cleanPrompt = String(prompt ?? "").trim();
  const entry = {
    id: newId("fork"),
    client: cleanClient,
    folder: cleanFolder,
    title: cleanStr(title || `分叉 · ${srcId.slice(0, 12)}`, 80),
    modelId: cleanStr(modelId, 120) || "cli-default",
    parentSessionId: srcId,
    forkFromId: srcId,
    state: cleanPrompt ? "forked-running" : "forked",
    deletedAt: null,
    createdAt: Date.now(),
  };
  const store = loadStore(env);
  store.managedSessions.unshift(entry);
  saveStore(store, env);
  let dispatched = false;
  if (cleanPrompt && ENGINE_BY_ID.has(cleanClient)) {
    const forkPrompt = cleanClient === "claude" ? cleanPrompt : `[Forked from session ${srcId}]\n\n${cleanPrompt}`;
    const { cmd, args } = buildCollabCommand({
      engine: cleanClient,
      prompt: forkPrompt,
      modelId: entry.modelId,
      forkFromSessionId: cleanClient === "claude" ? srcId : null,
    });
    try {
      const child = spawnImpl(cmd, args, {
        cwd: cleanFolder || process.cwd(),
        detached: true,
        stdio: "ignore",
        windowsHide: true,
        shell: false,
      });
      child?.unref?.();
      dispatched = true;
    } catch { /* metadata fork record still preserved */ }
  }
  return { ok: true, session: entry, dispatched };
}

export function deleteManagedSession(sessionId, env = process.env) {
  const id = cleanStr(sessionId, 128);
  if (!id) throw new Error("缺少 sessionId。");
  const store = loadStore(env);
  const hit = store.managedSessions.find((s) => s.id === id);
  if (hit) hit.deletedAt = Date.now();
  if (!store.hiddenSessionIds.includes(id)) store.hiddenSessionIds.push(id);
  saveStore(store, env);
  return { ok: true, id, hiddenCount: store.hiddenSessionIds.length };
}

export function restoreHiddenSessions(sessionId = null, env = process.env) {
  const store = loadStore(env);
  if (sessionId) {
    const id = String(sessionId);
    store.hiddenSessionIds = store.hiddenSessionIds.filter((x) => x !== id);
    const hit = store.managedSessions.find((s) => s.id === id);
    if (hit) hit.deletedAt = null;
  } else {
    store.hiddenSessionIds = [];
    for (const s of store.managedSessions) s.deletedAt = null;
  }
  saveStore(store, env);
  return { ok: true, hiddenSessionIds: store.hiddenSessionIds };
}

// ── 多主机远程设备控制（Orca 模式） ────────────────────────────────────
export function parsePairUri(uri) {
  const raw = String(uri ?? "").trim();
  if (!raw) throw new Error("配对链接不能为空。");
  let parsed;
  try { parsed = new URL(raw); } catch { throw new Error("配对链接格式无效。"); }
  if (parsed.protocol !== "magpie:" && parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("仅支持 magpie://pair 或 http(s):// 地址。");
  }
  const q = parsed.searchParams;
  const directUrl = q.get("direct") || q.get("url") || (parsed.protocol.startsWith("http") ? parsed.origin : "");
  return {
    name: cleanStr(q.get("name") || q.get("hostName") || q.get("host") || parsed.hostname || "远程主机", 60),
    url: cleanStr(directUrl, 300),
    relayUrl: cleanStr(q.get("relay") || "", 300),
    otp: cleanStr(q.get("otp") || "", 32),
    token: cleanStr(q.get("token") || "", 200),
    fingerprint: cleanStr(q.get("fp") || q.get("fingerprint") || "", 64),
  };
}

export function listRemoteHosts(env = process.env) {
  return loadStore(env).remoteHosts;
}

export function addRemoteHost(input, env = process.env) {
  const fromUri = input?.uri ? parsePairUri(input.uri) : {};
  const url = cleanStr(input?.url || fromUri.url || fromUri.relayUrl, 300);
  if (!url || !/^https?:\/\//i.test(url)) throw new Error("请提供有效的远程主机地址（http:// 或 https://）或 magpie://pair 链接。");
  const now = Date.now();
  const host = {
    id: newId("host"),
    name: cleanStr(input?.name || fromUri.name || new URL(url).host, 60),
    url: url.replace(/\/+$/, ""),
    relayUrl: cleanStr(input?.relayUrl || fromUri.relayUrl || "", 300),
    token: cleanStr(input?.token || fromUri.token || "", 200),
    otp: cleanStr(input?.otp || fromUri.otp || "", 32),
    fingerprint: cleanStr(input?.fingerprint || fromUri.fingerprint || "", 64),
    lastStatus: "unknown",
    lastCheckedAt: null,
    sessionsCount: null,
    version: null,
    createdAt: now,
  };
  const store = loadStore(env);
  store.remoteHosts.push(host);
  saveStore(store, env);
  return { ...host, token: host.token ? "configured" : "" };
}

export function removeRemoteHost(id, env = process.env) {
  const target = String(id || "");
  const store = loadStore(env);
  const before = store.remoteHosts.length;
  store.remoteHosts = store.remoteHosts.filter((h) => h.id !== target);
  if (store.remoteHosts.length === before) return { ok: false, error: "未找到指定主机。" };
  saveStore(store, env);
  return { ok: true, id: target };
}

export async function probeRemoteHost(id, { env = process.env, fetchFn = fetch, timeoutMs = 1500 } = {}) {
  const store = loadStore(env);
  const host = store.remoteHosts.find((h) => h.id === String(id));
  if (!host) throw new Error("未找到指定主机。");
  const headers = { accept: "application/json", ...(host.token ? { Authorization: `Bearer ${host.token}` } : {}) };
  let online = false;
  let version = null;
  let sessionsCount = null;
  let error = null;
  for (const probePath of ["/api/lifecycle?probe=1", "/local/status"]) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    timer.unref?.();
    try {
      const res = await fetchFn(`${host.url}${probePath}`, { headers, signal: ac.signal });
      if (!res.ok) continue;
      const body = await res.json().catch(() => ({}));
      online = true;
      version = body?.version || body?.hostVersion || null;
      if (Number.isInteger(body?.sessionsCount)) sessionsCount = body.sessionsCount;
      break;
    } catch (err) {
      error = String(err?.message ?? err);
    } finally {
      clearTimeout(timer);
    }
  }
  host.lastStatus = online ? "online" : "offline";
  host.lastCheckedAt = Date.now();
  host.version = version;
  host.sessionsCount = sessionsCount;
  saveStore(store, env);
  return { ok: true, host: { ...host, token: host.token ? "configured" : "" }, online, error: online ? null : (error || "主机未响应") };
}

function sanitizeHostForClient(h) {
  return { ...h, hasToken: Boolean(h.token), token: h.token ? "configured" : "" };
}

export function getCollabState(env = process.env) {
  const store = loadStore(env);
  return {
    ok: true,
    catalog: COLLAB_ENGINE_CATALOG,
    bots: store.bots,
    groups: store.groups,
    managedSessions: store.managedSessions,
    hiddenSessionIds: store.hiddenSessionIds,
    remoteHosts: store.remoteHosts.map(sanitizeHostForClient),
    messagesByGroup: store.messagesByGroup,
  };
}
