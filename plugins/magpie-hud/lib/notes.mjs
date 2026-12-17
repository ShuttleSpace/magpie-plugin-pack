// 互动桌宠「小鹊」随手 Markdown 便签存储（原子整写，零外部依赖，借鉴 dsh-pet notes）。
// 落盘于 <agentsRoot()>/pet-notes.json，支持置顶、分类、归档、关联待办与 600ms 前端自动保存。
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { agentsRoot, atomicWriteJson } from "./delivery/claude.mjs";
import { searchNotesBm25 } from "./memory/bm25.mjs";

const MAX_NOTES = 200;
let cache = null; // { path, size, mtimeMs, items }

export function notesPath(env = process.env) {
  if (env.MAGPIE_HUD_NOTES) return env.MAGPIE_HUD_NOTES;
  return join(agentsRoot(env), "pet-notes.json");
}

function normalizeNote(raw) {
  if (!raw || typeof raw !== "object") return null;
  const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 120) : "";
  const body = typeof raw.body === "string" ? raw.body.slice(0, 8000) : "";
  if (!title && !body.trim()) return null;
  const id = typeof raw.id === "string" && raw.id.trim()
    ? raw.id.trim().slice(0, 64)
    : `nt_${randomUUID().slice(0, 8)}`;
  const category = typeof raw.category === "string" ? raw.category.trim().slice(0, 32) : "";
  const todoId = typeof raw.todoId === "string" && raw.todoId.trim() ? raw.todoId.trim().slice(0, 64) : null;
  const pinned = Boolean(raw.pinned);
  const archived = Boolean(raw.archived);
  const now = Date.now();
  const createdAt = typeof raw.createdAt === "number" && Number.isFinite(raw.createdAt) ? Math.round(raw.createdAt) : now;
  const updatedAt = typeof raw.updatedAt === "number" && Number.isFinite(raw.updatedAt) ? Math.round(raw.updatedAt) : createdAt;
  const finalTitle = title || body.trim().split(/\r?\n/)[0].replace(/^#+\s*/, "").slice(0, 48) || "未命名便签";
  return { id, title: finalTitle, body, category, todoId, pinned, archived, createdAt, updatedAt };
}

function sortNotes(items) {
  return [...items].sort((a, b) => {
    if (a.archived !== b.archived) return a.archived ? 1 : -1;
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return (b.updatedAt || 0) - (a.updatedAt || 0);
  });
}

function loadRaw(env = process.env) {
  const path = notesPath(env);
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
    const normalized = sortNotes(list.map(normalizeNote).filter(Boolean)).slice(0, MAX_NOTES);
    cache = { path, size: st.size, mtimeMs: st.mtimeMs, items: normalized };
    return normalized;
  } catch {
    return [];
  }
}

function saveItems(items, env = process.env) {
  const path = notesPath(env);
  const sorted = sortNotes(items.map(normalizeNote).filter(Boolean)).slice(0, MAX_NOTES);
  atomicWriteJson(path, { version: 1, updatedAt: Date.now(), items: sorted });
  try {
    const st = statSync(path);
    cache = { path, size: st.size, mtimeMs: st.mtimeMs, items: sorted };
  } catch {
    cache = null;
  }
  return sorted;
}

function summarize(items) {
  const activeCount = items.filter((n) => !n.archived).length;
  const archivedCount = items.length - activeCount;
  const pinnedCount = items.filter((n) => !n.archived && n.pinned).length;
  return { items, activeCount, archivedCount, pinnedCount, total: items.length };
}

export function listNotes({ query = "", category = "", archived = false, todoId = "" } = {}, env = process.env) {
  const all = loadRaw(env);
  const q = String(query || "").trim();
  const cat = String(category || "").trim();
  const tid = String(todoId || "").trim();
  if (q) {
    const ranked = searchNotesBm25(all, q, { limit: all.length || 1 });
    const filtered = ranked
      .map((r) => r.item)
      .filter((n) => {
        if (Boolean(n.archived) !== Boolean(archived)) return false;
        if (cat && n.category !== cat) return false;
        if (tid && n.todoId !== tid) return false;
        return true;
      });
    return { ...summarize(all), items: filtered };
  }
  const filtered = all.filter((n) => {
    if (Boolean(n.archived) !== Boolean(archived)) return false;
    if (cat && n.category !== cat) return false;
    if (tid && n.todoId !== tid) return false;
    return true;
  });
  return { ...summarize(all), items: filtered };
}

export function addNote({ title = "", body = "", category = "", todoId = null, pinned = false } = {}, env = process.env) {
  const now = Date.now();
  const item = normalizeNote({
    id: `nt_${now.toString(36)}${Math.random().toString(36).slice(2, 5)}`,
    title,
    body,
    category,
    todoId,
    pinned,
    archived: false,
    createdAt: now,
    updatedAt: now,
  });
  if (!item) return { ok: false, error: "便签标题和正文不能同时为空。" };
  const items = loadRaw(env);
  const next = saveItems([item, ...items], env);
  return { ok: true, item, ...summarize(next) };
}

export function updateNote(id, patch = {}, env = process.env) {
  const targetId = String(id || "").trim();
  if (!targetId) return { ok: false, error: "缺少便签 id。" };
  const items = loadRaw(env);
  let found = null;
  const updated = items.map((it) => {
    if (it.id !== targetId) return it;
    const merged = normalizeNote({
      ...it,
      ...(typeof patch.title === "string" ? { title: patch.title } : {}),
      ...(typeof patch.body === "string" ? { body: patch.body } : {}),
      ...(typeof patch.category === "string" ? { category: patch.category } : {}),
      ...(patch.todoId !== undefined ? { todoId: patch.todoId } : {}),
      ...(typeof patch.pinned === "boolean" ? { pinned: patch.pinned } : {}),
      ...(typeof patch.archived === "boolean" ? { archived: patch.archived } : {}),
      updatedAt: Date.now(),
    });
    found = merged || it;
    return found;
  });
  if (!found) return { ok: false, error: "未找到该便签。" };
  const next = saveItems(updated, env);
  return { ok: true, item: found, ...summarize(next) };
}

export function togglePinNote(id, env = process.env) {
  const items = loadRaw(env);
  const cur = items.find((i) => i.id === String(id || "").trim());
  if (!cur) return { ok: false, error: "未找到该便签。" };
  return updateNote(cur.id, { pinned: !cur.pinned }, env);
}

export function toggleArchiveNote(id, env = process.env) {
  const items = loadRaw(env);
  const cur = items.find((i) => i.id === String(id || "").trim());
  if (!cur) return { ok: false, error: "未找到该便签。" };
  return updateNote(cur.id, { archived: !cur.archived }, env);
}

export function deleteNote(id, env = process.env) {
  const targetId = String(id || "").trim();
  if (!targetId) return { ok: false, error: "缺少便签 id。" };
  const items = loadRaw(env);
  const filtered = items.filter((it) => it.id !== targetId);
  if (filtered.length === items.length) return { ok: false, error: "未找到该便签。" };
  const next = saveItems(filtered, env);
  return { ok: true, ...summarize(next) };
}

export function unlinkNotesByTodo(todoId, env = process.env) {
  const tid = String(todoId || "").trim();
  if (!tid) return { ok: true, unlinked: 0 };
  const items = loadRaw(env);
  let unlinked = 0;
  const next = items.map((it) => {
    if (it.todoId !== tid) return it;
    unlinked++;
    return { ...it, todoId: null, updatedAt: Date.now() };
  });
  if (unlinked > 0) saveItems(next, env);
  return { ok: true, unlinked };
}

export function resetNotesCache() {
  cache = null;
}
