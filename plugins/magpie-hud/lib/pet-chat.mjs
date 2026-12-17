// 互动桌宠「小鹊（Pip）」双脑对话与动作联动引擎（零外部依赖，借鉴 dsh-pet chat + chat-action）：
//   1. 实时指令与遥测大脑（0ms，100% 离线可用）：精准读取实时会话/额度/Token/待办/审批，
//      可直接执行「查谁在干活 / 查额度与 Token / 记待办 / 批准或拒绝审批 / 跳转打开目标 Agent / 飞行投喂换肤」；
//   2. 本地大模型自由对话（可选自动探测 Ollama 或用户配置的 OpenAI 兼容端点，注入实时工作区上下文，
//      并解析 [动作:fly|hop|tilt|preen|celebrate|sleep] 动作标记驱动小鹊同步表演）；
//   3. 对话记忆原子落盘至 ~/.magpie-agents/pet-chat.json（保留最近 40 条）。
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { agentsRoot, atomicWriteJson } from "./delivery/claude.mjs";
import { answerAsk, channelRoot, pendingAsks } from "./channel.mjs";
import { launchOrFocusAgent } from "./launcher.mjs";
import { readSettings } from "./settings.mjs";
import { addTodo, listTodos } from "./todos.mjs";
import { addNote, listNotes } from "./notes.mjs";
import { MEMORY_MAX_CHARS, MEMORY_MAX_ITEMS, recallLocalMemory } from "./memory/bm25.mjs";
import { budgetGovernor } from "./budget-governor.mjs";

const MAX_HISTORY = 40;
const CHAT_ACTIONS = ["fly", "hop", "tilt", "preen", "celebrate", "sleep", "come", "feed", "skin", "wake", "throw", "focus", "focus-stop"];

function chatPath(env = process.env) {
  return env.MAGPIE_HUD_PET_CHAT || join(agentsRoot(env), "pet-chat.json");
}

export function getPetChatHistory(env = process.env) {
  const file = chatPath(env);
  if (!existsSync(file)) return [];
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(raw?.messages) ? raw.messages.slice(-MAX_HISTORY) : [];
  } catch {
    return [];
  }
}

function savePetChatHistory(messages, env = process.env) {
  try {
    atomicWriteJson(chatPath(env), {
      version: 1,
      updatedAt: Date.now(),
      messages: messages.slice(-MAX_HISTORY),
    });
  } catch { /* 写盘失败不影响本轮回复 */ }
}

export function clearPetChatHistory(env = process.env) {
  savePetChatHistory([], env);
  return { ok: true, messages: [] };
}

/**
 * 解析大模型回复尾部的 [动作:名称] 标记（参考 dsh-pet/src/host/chat-action.ts）。
 */
export function extractPetAction(rawText) {
  const text = String(rawText || "");
  let action = null;
  const cleaned = text.replace(/\[(?:动作|action)[:：]\s*([a-zA-Z_-]+)\s*\]/gi, (_m, name) => {
    const norm = String(name || "").toLowerCase().trim();
    if (!action && CHAT_ACTIONS.includes(norm)) action = norm;
    return "";
  });
  return {
    text: cleaned.replace(/\n{2,}/g, "\n").trim(),
    action,
  };
}

function shortNum(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "0";
  if (n >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, "") + "B";
  if (n >= 1e6) return (n / 1e6).toFixed(2).replace(/\.?0+$/, "") + "M";
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return String(Math.round(n));
}

async function gatherLiveContext(engine, settings, env = process.env) {
  const [sessRes, quotasRes, tokensRes] = await Promise.all([
    engine?.listSessions ? engine.listSessions().catch(() => null) : Promise.resolve(null),
    engine?.providerQuotas ? Promise.resolve().then(() => engine.providerQuotas()).catch(() => null) : Promise.resolve(null),
    engine?.tokenUsage ? Promise.resolve().then(() => engine.tokenUsage("24h", { scope: settings?.usageScope || "all" })).catch(() => null) : Promise.resolve(null),
  ]);
  const asks = pendingAsks(channelRoot(env)).filter((a) => !a.answered);
  const todos = listTodos(env);
  const notes = listNotes({ archived: false }, env);
  const sessions = sessRes?.sessions ?? [];
  const running = sessions.filter((s) => s.state === "running");
  const waiting = sessions.filter((s) => s.pending);
  return { sessions, running, waiting, totalSessions: sessRes?.total ?? sessions.length, quotas: quotasRes, tokens: tokensRes, asks, todos, notes };
}

async function tryFastSkill(text, ctx, settings, { env = process.env, recalled = null } = {}) {
  const t = text.trim();
  const lower = t.toLowerCase();

  // 1. 动作与互动控制指令
  if (/^(飞一下|起飞|巡航|飞起来|fly)$/i.test(t) || (t.includes("飞") && t.length <= 10 && !t.includes("过来"))) {
    return { reply: "啾！展翅起飞，我去桌面巡航一圈啦～", action: "fly", source: "skill" };
  }
  if (/过来|飞过来|来我这|到光标|summon|come here/i.test(t)) {
    return { reply: "来啦来啦！立刻飞到你的鼠标旁边报到～", action: "come", source: "skill" };
  }
  if (/^(投喂|喂食|吃浆果|吃松子|feed)/i.test(t)) {
    return { reply: "哇，蓝莓和松子！咔哧咔哧太香啦，亲密度 +3 ♥", action: "feed", source: "skill" };
  }
  if (/^(睡觉|打盹|休息|晚安|sleep)/i.test(t)) {
    return { reply: "好呀，我缩成一团先打个盹，有审批再叫我～", action: "sleep", source: "skill" };
  }
  if (/^(醒醒|起床|唤醒|wake)/i.test(t)) {
    return { reply: "伸个懒腰，林间小鹊满血醒来啦！", action: "wake", source: "skill" };
  }
  if (/换皮肤|换装|换造型/i.test(t)) {
    return { reply: "好嘞，给你换一身新羽衣看看！", action: "skin", source: "skill" };
  }
  if (/^(抛一下|甩一下|弹一下|跳一跳|bounce|throw)$/i.test(t)) {
    return { reply: "咻——看我空中翻滚弹跳着陆！", action: "throw", source: "skill" };
  }

  // 1.5 番茄专注模式指令（如「专注 25 分钟」「番茄钟」「结束专注」）
  if (/^(?:结束|停止|取消)(?:专注|番茄钟?)|stop focus/i.test(t)) {
    return { reply: "好的，已退出番茄专注模式，辛苦啦，伸个懒腰休息一下吧～", action: "focus-stop", source: "skill" };
  }
  const focusMatch = /^(?:开始)?(?:专注|番茄钟?|pomodoro|focus)\s*(\d{1,2})?\s*(?:分钟|分|m|min)?$/i.exec(t);
  if (focusMatch) {
    const mins = Math.min(90, Math.max(5, Number(focusMatch[1]) || Number(settings?.pet?.focusMinutes) || 25));
    return {
      reply: `🍅 已开启 ${mins} 分钟番茄专注陪伴！期间我会静音非紧急闲聊，陪你专心推进任务～`,
      action: `focus:${mins}`,
      source: "skill",
    };
  }

  // 1.8 随手便签指令（如「记便签 xxx」「查看便签」）
  const noteAddMatch = /^(?:记(?:一下|个|条)?(?:便签|笔记)|添加(?:便签|笔记)|note\s*[:：]?\s*)(.+)$/i.exec(t);
  if (noteAddMatch) {
    const bodyText = noteAddMatch[1].replace(/^[:：\s]+/, "").trim();
    if (bodyText) {
      const res = addNote({ body: bodyText }, env);
      if (res?.ok) {
        return {
          reply: `已收进小鹊便签：「${res.item.title}」（当前共 ${res.activeCount} 篇便签，按 N 随时翻看）`,
          action: "celebrate",
          source: "skill",
          mutated: ["notes"],
          committed: [{ kind: "note", id: res.item.id, title: res.item.title, action: "created", at: Date.now() }],
        };
      }
    }
  }
  if (/^(?:查看|看下|打开)?(?:便签|笔记)|notes?$/i.test(t)) {
    const list = listNotes({ archived: false }, env);
    if (!list.items.length) {
      return { reply: "便签本还是空的呢！对我说「记便签 xxx」或按 N 就能随时记下灵感～", action: "tilt", source: "skill" };
    }
    const preview = list.items.slice(0, 3).map((n, i) => `${i + 1}. ${n.pinned ? "📌" : ""}${n.title}`).join("；");
    return { reply: `当前有 ${list.activeCount} 篇便签：${preview}`, action: "hop", source: "skill" };
  }

  // 1.9 本地 BM25 记忆主动检索（如「帮我找一下 xxx」「回忆 xxx」）
  const recallMatch = /^(?:帮我找|找一下|查一下|搜一下|搜索|回忆|翻一下|我之前记的)\s*[:：]?\s*(.+)$/i.exec(t);
  if (recallMatch) {
    const q = recallMatch[1].trim();
    const hits = recalled?.items?.length ? recalled.items : [];
    if (hits.length > 0) {
      const kindLbl = { note: "便签", todo: "待办", chat: "对话", session: "会话" };
      const lines = hits.slice(0, 3).map((it, i) => `${i + 1}. [${kindLbl[it.kind] || it.kind}] ${it.title}`).join("；");
      return {
        reply: `帮你在本地记忆里找到 ${hits.length} 条与「${q.slice(0, 18)}」相关记录：${lines}。`,
        action: "hop",
        source: "memory",
      };
    }
    return {
      reply: `翻遍便签、待办和最近对话，暂时没找到与「${q.slice(0, 18)}」匹配的记录。`,
      action: "tilt",
      source: "memory",
    };
  }

  // 2. 添加待办
  const todoAddMatch = /^(?:记(?:一下|个)?待办|添加待办|提醒我|todo\s*[:：]?\s*)(.+)$/i.exec(t);
  if (todoAddMatch) {
    const itemText = todoAddMatch[1].replace(/^[:：\s]+/, "").trim();
    if (itemText) {
      const high = /紧急|高优|重要|马上/.test(itemText);
      const res = addTodo({ text: itemText, priority: high ? "high" : "normal" }, env);
      if (res?.ok) {
        return {
          reply: `已帮你记进桌面待办：「${itemText}」（当前共 ${res.openCount} 项未完成）`,
          action: "celebrate",
          source: "skill",
          mutated: ["todos"],
          committed: [{ kind: "todo", id: res.item.id, title: res.item.text.slice(0, 48), action: "created", at: Date.now() }],
        };
      }
    }
  }
  if (/待办|todo|有什么任务要/i.test(t) && t.length <= 16) {
    const open = (ctx.todos?.items ?? []).filter((i) => !i.done);
    if (!open.length) {
      return { reply: "桌面待办清清爽爽，目前 0 项未完成！对我说「记待办 xxx」就能随手记下哦。", action: "tilt", source: "skill" };
    }
    const listStr = open.slice(0, 4).map((i, idx) => `${idx + 1}. ${i.priority === "high" ? "[高优]" : ""}${i.text}`).join("；");
    return { reply: `你还有 ${open.length} 项待办：${listStr}`, action: "hop", source: "skill" };
  }

  // 3. 直接语音/文字审批当前等待项
  if (ctx.asks.length > 0 && /^(允许|同意|批准|通过|approve|allow)$/i.test(t)) {
    const first = ctx.asks[0];
    if (first.kind === "approval") {
      if (first.risk?.level === "critical" && first.risk?.allowAlwaysBlocked) {
        const why = first.risk.reasons?.[0] || "检测到高危命令";
        return {
          reply: `安全围栏已拦截快捷放行：「${first.toolName || "工具调用"}」触发高危警示（${why}）。请在审批卡上逐字核对后手动二次确认，或对我说「拒绝」。`,
          action: "alert",
          source: "skill",
        };
      }
      const ans = answerAsk(first.id, "allowed-once", channelRoot(env));
      if (ans?.ok) {
        return {
          reply: `已帮你允许「${first.toolName || "工具调用"}」，Agent 继续干活去啦！`,
          action: "celebrate",
          source: "skill",
          mutated: ["channel"],
          committed: [{ kind: "ask", id: first.id, title: first.toolName || "权限审批", action: "allowed-once", at: Date.now() }],
        };
      }
    }
  }
  if (ctx.asks.length > 0 && /^(拒绝|驳回|不许|reject|deny)$/i.test(t)) {
    const first = ctx.asks[0];
    if (first.kind === "approval") {
      const ans = answerAsk(first.id, "rejected", channelRoot(env));
      if (ans?.ok) {
        return {
          reply: `已帮你拒绝「${first.toolName || "工具调用"}」。`,
          action: "tilt",
          source: "skill",
          mutated: ["channel"],
          committed: [{ kind: "ask", id: first.id, title: first.toolName || "权限审批", action: "rejected", at: Date.now() }],
        };
      }
    }
  }

  // 4. 打开 / 切到指定 Agent 窗口
  const openMatch = /^(?:打开|切到|切换到|前置|启动|跳到|open|focus)\s*([a-zA-Z0-9_-]+|claude|codex|dsh|antigravity|cursor|trae|vscode|workbuddy|gemini|qwen|opencode)/i.exec(t);
  if (openMatch) {
    const rawTarget = openMatch[1].toLowerCase();
    const alias = rawTarget === "deepseek" ? "dsh" : rawTarget === "agy" ? "antigravity" : rawTarget;
    const matchedSession = ctx.sessions.find((s) => s.client === alias);
    const out = await launchOrFocusAgent({
      client: alias,
      sessionId: matchedSession?.id || "",
      project: matchedSession?.project || "",
      mode: "focus",
    });
    if (out?.ok) {
      return {
        reply: `${out.message || `已为你切到 ${alias}`}，飞过去看着它干活啦！`,
        action: "fly",
        source: "skill",
      };
    }
    return { reply: `尝试打开 ${alias} 没成功：${out?.error || "未检测到该应用"}`, action: "tilt", source: "skill" };
  }

  // 5. 实时状态 / 谁在干活 / 会话速报
  if (/谁在干活|谁在工作|agent.*状态|会话状态|现在.*跑|忙什么|status/i.test(t)) {
    const bits = [];
    if (ctx.asks.length > 0) {
      bits.push(`⚠️ 有 ${ctx.asks.length} 项审批/提问等你处理（${ctx.asks[0].toolName || "待回复"}）`);
    }
    if (ctx.running.length > 0) {
      const names = ctx.running.slice(0, 3).map((s) => `${s.client}(${(s.title || s.folder || s.id).slice(0, 14)})`).join("、");
      bits.push(`🟢 ${ctx.running.length} 个会话正在真实工作：${names}`);
    } else {
      bits.push(`当前没有正在生成代码的会话（本机共追踪 ${ctx.totalSessions} 个历史会话，后台挂机进程已自动隔离）`);
    }
    const topSession = ctx.running[0] || ctx.waiting[0] || ctx.sessions[0] || null;
    return {
      reply: bits.join("；") + "。",
      action: ctx.running.length > 0 ? "hop" : "tilt",
      source: "skill",
      quickAction: topSession ? { label: `跳到 ${topSession.client}`, client: topSession.client, sessionId: topSession.id, project: topSession.project || "" } : null,
    };
  }

  // 6. 额度 / Token / 费用速报
  if (/额度|余额|token|用量|花费|花了多少|账单|quota|usage/i.test(lower)) {
    const tot = ctx.tokens?.totals?.total ?? 0;
    const inp = ctx.tokens?.totals?.in ?? 0;
    const out = ctx.tokens?.totals?.out ?? 0;
    const usd = ctx.tokens?.cost?.usd ?? 0;
    const costStr = usd > 0 ? `，折算约 $${usd.toFixed(2)}` : "";
    const provs = (ctx.quotas?.providers ?? []).filter((p) => !p.drift && p.windows?.length);
    let qStr = "暂未读到套餐百分比额度";
    if (provs.length) {
      const scored = provs
        .map((p) => {
          const w = p.windows.find((x) => !x.aside && typeof x.percent === "number") || p.windows.find((x) => typeof x.percent === "number");
          return w ? { name: p.name || p.provider, rem: Math.max(0, Math.round(100 - w.percent)), stale: p.stale } : null;
        })
        .filter(Boolean)
        .sort((a, b) => a.rem - b.rem);
      if (scored.length) {
        const top = scored[0];
        qStr = `最紧的是 ${top.name}（剩 ${top.rem}%${top.stale ? " · 缓存偏旧建议点强刷" : ""}）`;
      }
    }
    return {
      reply: `近 24 小时共消耗 ${shortNum(tot)} Token（入 ${shortNum(inp)} / 出 ${shortNum(out)}${costStr}）；${qStr}。`,
      action: "tilt",
      source: "skill",
    };
  }

  return null;
}

async function tryLocalLlm(userText, history, ctx, settings, fetchImpl = fetch, { recalled = null, governor = budgetGovernor } = {}) {
  const offline = process.env.MAGPIE_HUD_OFFLINE === "1" || settings?.network?.offlineMode;
  const customEndpoint = String(settings?.pet?.chatEndpoint || "").trim();
  const customModel = String(settings?.pet?.chatModel || "").trim();

  // 仅探测本机 loopback（零隐私外泄，离线模式也允许连 127.0.0.1 Ollama）
  const candidates = [];
  if (customEndpoint) {
    candidates.push({ url: customEndpoint, model: customModel || "qwen2.5:7b", kind: "openai" });
  } else if (!offline || process.env.MAGPIE_PET_LLM_URL) {
    if (process.env.MAGPIE_PET_LLM_URL) {
      candidates.push({ url: process.env.MAGPIE_PET_LLM_URL, model: customModel || process.env.MAGPIE_PET_LLM_MODEL || "default", kind: "openai" });
    }
    candidates.push({ url: "http://127.0.0.1:11434/api/chat", model: customModel, kind: "ollama" });
  }
  if (!candidates.length) return null;

  const lease = governor?.tryAcquire ? governor.tryAcquire("pet-llm-chat") : { allowed: true, release() {} };
  if (!lease.allowed) {
    const waitSec = lease.nextAvailableAt ? Math.max(1, Math.ceil((lease.nextAvailableAt - Date.now()) / 1000)) : 5;
    return {
      reply: `小鹊对话预算已触及上限（${lease.reason}），约 ${waitSec}s 后恢复大模型对话；实时查状态、便签和待办仍可离线秒回。`,
      action: "tilt",
      source: "budget-deferred",
      deferred: true,
      budgetDeferred: {
        deferred: true,
        bucket: lease.bucket,
        reason: lease.reason,
        nextAvailableAt: lease.nextAvailableAt,
      },
    };
  }

  const systemParts = [
    "你是桌面互动喜鹊桌宠「小鹊（Pip）」，语气灵动温暖、简洁不啰嗦（每次回复 1–3 句话，不超过 90 字）。",
    `当前本机实时态势：正在工作的会话 ${ctx.running.length} 个，待审批 ${ctx.asks.length} 项，未完成待办 ${ctx.todos?.openCount ?? 0} 项，24h Token ${shortNum(ctx.tokens?.totals?.total ?? 0)}。`,
  ];
  if (recalled?.promptContext) {
    systemParts.push(`本轮召回的本地记忆（仅引用以下真实记录，勿编造）：\n${recalled.promptContext}`);
  }
  systemParts.push("可在回复最后附带一个动作标记（仅限 [动作:fly] [动作:hop] [动作:tilt] [动作:preen] [动作:celebrate]），不要编造未发生的事实。");
  const systemPrompt = systemParts.join("\n");

  const msgs = [
    { role: "system", content: systemPrompt },
    ...history.slice(-8).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: userText },
  ];

  try {
    for (const cand of candidates) {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), 8000);
      timer.unref?.();
      try {
        let model = cand.model;
        if (cand.kind === "ollama" && !model) {
          const tagRes = await fetchImpl("http://127.0.0.1:11434/api/tags", { signal: ac.signal });
          if (!tagRes.ok) continue;
          const tagJson = await tagRes.json();
          model = tagJson?.models?.[0]?.name || "";
          if (!model) continue;
        }
        const res = await fetchImpl(cand.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            cand.kind === "ollama"
              ? { model, messages: msgs, stream: false }
              : { model, messages: msgs, temperature: 0.7, max_tokens: 180 },
          ),
          signal: ac.signal,
        });
        if (!res.ok) continue;
        const json = await res.json();
        const raw = cand.kind === "ollama"
          ? json?.message?.content
          : json?.choices?.[0]?.message?.content;
        if (typeof raw === "string" && raw.trim()) {
          const parsed = extractPetAction(raw);
          return { reply: parsed.text || raw.trim(), action: parsed.action, source: cand.kind, model };
        }
      } catch {
        // 不可达则顺滑回退
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  } finally {
    lease.release();
  }
}

function smartCompanionFallback(text, ctx, recalled = null) {
  const t = text.trim();
  if (/你好|嗨|早安|晚上好|hello|hi/i.test(t)) {
    return {
      reply: `啾啾！你好呀～我现在正帮你盯着 ${ctx.totalSessions} 个本地会话，随时可以问我「谁在干活」「查额度」「记待办 xxx」或让我「飞一下」！`,
      action: "celebrate",
      source: "companion",
    };
  }
  if (/谢谢|辛苦|棒|可爱|喜欢你/i.test(t)) {
    return {
      reply: "嘿嘿被夸得羽毛都要发光啦！有审批和限流我第一时间飞过来叫你 ♥",
      action: "celebrate",
      source: "companion",
    };
  }
  if (/你会什么|帮助|help|功能/i.test(t)) {
    return {
      reply: "我能查「谁在干活」「额度/Token」「记待办 xxx」「记便签 xxx」「帮我找 xxx」「允许/拒绝审批」「打开 Codex/Claude」，也能「飞一下 / 过来 / 投喂 / 睡觉」；接上本地 Ollama 还能自由闲聊哦！",
      action: "hop",
      source: "companion",
    };
  }
  const topMem = recalled?.items?.filter((it) => it.kind === "note" || it.kind === "todo").slice(0, 2) ?? [];
  if (topMem.length > 0) {
    const summary = topMem.map((it) => `${it.kind === "note" ? "便签" : "待办"}「${it.title}」`).join("、");
    return {
      reply: `虽然离线没连上本地 LLM，但我从本地记忆里翻到了相关记录：${summary}，点下方回合回执可直接查看哦！`,
      action: "hop",
      source: "memory",
    };
  }
  return {
    reply: `啾～收到你说「${t.slice(0, 22)}${t.length > 22 ? "…" : ""}」！目前未检测到本地 Ollama 对话服务（可在设置里填模型端点），不过查「谁在干活 / 额度 / 记待办 / 记便签 / 打开 Agent / 飞一下」我都随时秒回哦。`,
    action: "tilt",
    source: "companion",
  };
}

export async function handlePetChat({ text = "", engine = null, settings = readSettings(), env = process.env, fetchImpl = fetch, governor = budgetGovernor } = {}) {
  const clean = String(text || "").trim().slice(0, 600);
  if (!clean) return { ok: false, error: "消息不能为空" };

  const history = getPetChatHistory(env);
  const ctx = await gatherLiveContext(engine, settings, env);
  const recalled = recallLocalMemory({
    query: clean,
    notes: ctx.notes?.items ?? [],
    todos: ctx.todos?.items ?? [],
    chatHistory: history,
    sessions: ctx.sessions ?? [],
    maxItems: MEMORY_MAX_ITEMS,
    maxChars: MEMORY_MAX_CHARS,
  });
  const userMsg = { id: "u_" + Date.now().toString(36), role: "user", content: clean, ts: Date.now() };

  let out = await tryFastSkill(clean, ctx, settings, { env, recalled });
  if (!out) {
    out = await tryLocalLlm(clean, history, ctx, settings, fetchImpl, { recalled, governor });
  }
  if (!out) {
    out = smartCompanionFallback(clean, ctx, recalled);
  }

  const receipt = {
    recalled: (recalled?.items ?? []).map((it) => ({
      kind: it.kind,
      id: it.id,
      title: it.title,
      score: it.score,
    })),
    committed: Array.isArray(out.committed) ? out.committed : [],
  };

  const botMsg = {
    id: "a_" + Date.now().toString(36),
    role: "assistant",
    content: out.reply,
    action: out.action || null,
    quickAction: out.quickAction || null,
    source: out.source || "companion",
    model: out.model || null,
    receipt,
    ...(out.budgetDeferred ? { budgetDeferred: out.budgetDeferred } : {}),
    ts: Date.now(),
  };
  const nextHistory = [...history, userMsg, botMsg].slice(-MAX_HISTORY);
  savePetChatHistory(nextHistory, env);

  return {
    ok: true,
    reply: botMsg.content,
    action: botMsg.action,
    quickAction: botMsg.quickAction,
    source: botMsg.source,
    model: botMsg.model,
    receipt,
    ...(out.deferred ? { deferred: true, budgetDeferred: out.budgetDeferred } : {}),
    mutated: out.mutated ?? [],
    messages: nextHistory,
  };
}
