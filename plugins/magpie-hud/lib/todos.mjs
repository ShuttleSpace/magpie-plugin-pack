// 桌面桌宠与指挥台共享待办清单存储（原子整写，零外部依赖）。
// 落盘于 <agentsRoot()>/todos.json，供小鹊桌宠快捷键 D / 待办标签页与面板共享。
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { agentsRoot, atomicWriteJson } from "./delivery/claude.mjs";

const MAX_TODOS = 200;
let cache = null; // { path, size, mtimeMs, items }

export function todosPath(env = process.env) {
  if (env.MAGPIE_HUD_TODOS) return env.MAGPIE_HUD_TODOS;
  return join(agentsRoot(env), "todos.json");
}

function normalizeItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const text = typeof raw.text === "string" ? raw.text.trim().slice(0, 280) : "";
  if (!text) return null;
  const id = typeof raw.id === "string" && raw.id.trim() ? raw.id.trim().slice(0, 64) : `td_${randomUUID().slice(0, 8)}`;
  const priority = raw.priority === "high" ? "high" : "normal";
  const dueAt = typeof raw.dueAt === "number" && Number.isFinite(raw.dueAt) && raw.dueAt > 0 ? Math.round(raw.dueAt) : null;
  const createdAt = typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? Math.round(raw.createdAt) : Date.now();
  const done = Boolean(raw.done);
  const doneAt = done && typeof raw.doneAt === "number" && Number.isFinite(raw.doneAt) ? Math.round(raw.doneAt) : (done ? createdAt : null);
  return { id, text, done, priority, dueAt, createdAt, doneAt };
}

function sortTodos(items) {
  return [...items].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (!a.done) {
      if (a.priority !== b.priority) return a.priority === "high" ? -1 : 1;
      if (a.dueAt != null && b.dueAt != null && a.dueAt !== b.dueAt) return a.dueAt - b.dueAt;
      if (a.dueAt != null) return -1;
      if (b.dueAt != null) return 1;
    }
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

function loadRaw(env = process.env) {
  const path = todosPath(env);
  if (!existsSync(path)) {
    cache = { path, size: 0, mtimeMs: 0, items: [] };
    return [];
  }
  try {
    const st = statSync(path);
    if (cache && cache.path === path && cache.size === st.size && cache.mtimeMs === st.mtimeMs) {
      return cache.items;
    }
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    const list = Array.isArray(parsed?.items) ? parsed.items : [];
    const normalized = sortTodos(list.map(normalizeItem).filter(Boolean)).slice(0, MAX_TODOS);
    cache = { path, size: st.size, mtimeMs: st.mtimeMs, items: normalized };
    return normalized;
  } catch {
    return [];
  }
}

function saveItems(items, env = process.env) {
  const path = todosPath(env);
  const sorted = sortTodos(items.map(normalizeItem).filter(Boolean)).slice(0, MAX_TODOS);
  atomicWriteJson(path, { version: 1, updatedAt: Date.now(), items: sorted });
  try {
    const st = statSync(path);
    cache = { path, size: st.size, mtimeMs: st.mtimeMs, items: sorted };
  } catch {
    cache = null;
  }
  return sorted;
}

export function listTodos(env = process.env) {
  const items = loadRaw(env);
  const openCount = items.filter((i) => !i.done).length;
  const highCount = items.filter((i) => !i.done && i.priority === "high").length;
  return {
    items,
    openCount,
    highCount,
    total: items.length,
  };
}

export function addTodo({ text, priority = "normal", dueAt = null } = {}, env = process.env) {
  const clean = typeof text === "string" ? text.trim().slice(0, 280) : "";
  if (!clean) return { ok: false, error: "待办内容不能为空。" };
  const items = loadRaw(env);
  const item = normalizeItem({
    id: `td_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    text: clean,
    done: false,
    priority: priority === "high" ? "high" : "normal",
    dueAt: typeof dueAt === "number" && Number.isFinite(dueAt) && dueAt > 0 ? dueAt : null,
    createdAt: Date.now(),
    doneAt: null,
  });
  const next = saveItems([item, ...items], env);
  return { ok: true, item, ...summarize(next) };
}

export function toggleTodo(id, env = process.env) {
  const targetId = String(id || "").trim();
  if (!targetId) return { ok: false, error: "缺少待办 id。" };
  const items = loadRaw(env);
  let found = null;
  const updated = items.map((it) => {
    if (it.id !== targetId) return it;
    const done = !it.done;
    found = { ...it, done, doneAt: done ? Date.now() : null };
    return found;
  });
  if (!found) return { ok: false, error: "未找到该待办项。" };
  const next = saveItems(updated, env);
  return { ok: true, item: found, ...summarize(next) };
}

export function deleteTodo(id, env = process.env) {
  const targetId = String(id || "").trim();
  if (!targetId) return { ok: false, error: "缺少待办 id。" };
  const items = loadRaw(env);
  const filtered = items.filter((it) => it.id !== targetId);
  if (filtered.length === items.length) return { ok: false, error: "未找到该待办项。" };
  const next = saveItems(filtered, env);
  return { ok: true, ...summarize(next) };
}

export function clearDoneTodos(env = process.env) {
  const items = loadRaw(env);
  const remaining = items.filter((it) => !it.done);
  const cleared = items.length - remaining.length;
  const next = saveItems(remaining, env);
  return { ok: true, cleared, ...summarize(next) };
}

function summarize(items) {
  return {
    items,
    openCount: items.filter((i) => !i.done).length,
    highCount: items.filter((i) => !i.done && i.priority === "high").length,
    total: items.length,
  };
}

export function resetTodosCache() {
  cache = null;
}
