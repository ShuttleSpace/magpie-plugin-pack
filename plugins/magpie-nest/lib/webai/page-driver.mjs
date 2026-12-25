import { randomUUID } from "node:crypto";
import { withPageSession, evaluateInPage, revealSession, hideSession } from "../weblogin/pagefetch.mjs";
import { extractText, flattenTranscript, hasToolsActive, applyToolsToCompletion, wrapStreamWithToolBridge } from "../bridge/toolBridge.mjs";

const ERR_LOGIN_REQUIRED = "FALLBACK_LOGIN_REQUIRED";
const ERR_UNAVAILABLE = "FALLBACK_ADAPTER_UNAVAILABLE";
const ERR_TIMEOUT = "FALLBACK_ADAPTER_TIMEOUT";
const ERR_CANCELLED = "FALLBACK_ADAPTER_CANCELLED";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sse(data) {
  return `data: ${JSON.stringify(data)}\n\n`;
}

function chunk(id, model, delta, finishReason = null) {
  return {
    id,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  };
}

function completionBody(id, model, text) {
  return {
    id,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: "assistant", content: text }, finish_reason: "stop" }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}

function fail(message, code, status = 502, extra = {}) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  Object.assign(err, extra);
  return err;
}

const SKILLS_BLOCK_RE = /<skills>[\s\S]*?<\/skills>/g;

function lastUserLength(body) {
  const list = Array.isArray(body?.messages) ? body.messages : [];
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i]?.role === "user") return extractText(list[i].content).length;
  }
  return 0;
}

export function fitPrompt(prompt, maxChars, userLength = 0) {
  if (!Number.isFinite(maxChars) || prompt.length <= maxChars) return prompt;
  // The skills catalog is harness metadata and often tens of thousands of chars.
  let text = prompt.replace(SKILLS_BLOCK_RE, "<skills>[skill catalog omitted to fit input limit]</skills>");
  if (text.length <= maxChars) return text;
  const marker = "\n\n[... middle of prompt omitted to fit input limit ...]\n\n";
  const maxTail = Math.max(0, maxChars - marker.length);
  const tailBudget = Math.min(maxTail, Math.min(Math.floor(maxChars * 0.3), Math.max(16000, userLength + 6000)));
  const headBudget = Math.max(0, maxChars - marker.length - tailBudget);
  let cut = text.length - tailBudget;
  if (cut > 0 && /[\uDC00-\uDFFF]/.test(text[cut] || "")) cut -= 1;
  return text.slice(0, headBudget) + marker + text.slice(cut);
}

function messageText(body, profile) {
  const toolsActive = hasToolsActive(body?.tools, body?.tool_choice);
  const prompt = flattenTranscript(body?.messages, {
    tools: toolsActive ? body.tools : [],
    toolChoice: body?.tool_choice,
    trailingAssistant: false,
    roleLabels: false,
  });
  return fitPrompt(prompt, profile?.maxPromptChars, lastUserLength(body));
}

async function defaultPrepare({ profile, session }) {
  const home = profile.url;
  const where = await evaluateInPage(session, "location.href", { awaitPromise: false }).catch(() => "");
  const onTarget = typeof where === "string" && profile.targetDomains.some((d) => where.includes(d));
  if (!onTarget) {
    await evaluateInPage(session, `location.assign(${JSON.stringify(home)})`, { awaitPromise: false }).catch(() => {});
    await sleep(profile.afterNavigateMs ?? 1500);
    return;
  }
  const reset = typeof profile.shouldResetToHome === "function"
    ? profile.shouldResetToHome(where)
    : (typeof where === "string" && new URL(home).origin === new URL(where).origin && new URL(where).pathname !== "/");
  if (reset) {
    await evaluateInPage(session, `location.assign(${JSON.stringify(home)})`, { awaitPromise: false }).catch(() => {});
  }
  await sleep(profile.settleMs ?? 800);
}

async function runPageChat({ profile, prompt, signal, onSnapshot }) {
  return await withPageSession({
    channelId: profile.channelId,
    providerId: profile.providerId,
    profileDir: profile.profileDir,
    targetDomains: profile.targetDomains,
    loginUrl: profile.url,
    tokenKeys: profile.tokenKeys ?? [],
    loginWaitMs: profile.loginWaitMs ?? 10000,
  }, async (session) => {
    if (signal?.aborted) throw fail(`${profile.label}: request cancelled`, ERR_CANCELLED, 499);

    const prepare = profile.prepare ?? defaultPrepare;
    await prepare({ profile, session, evaluateInPage, sleep });

    let loggedIn = await evaluateInPage(session, profile.scripts.loginCheck(), { awaitPromise: false });
    if (loggedIn !== true) {
      session = await revealSession(session);
      await prepare({ profile, session, evaluateInPage, sleep }).catch(() => {});
      const graceMs = Math.min(Math.max(1500, profile.loginWaitMs ?? 5000), 5000);
      const startedAt = Date.now();
      while (Date.now() - startedAt < graceMs) {
        if (signal?.aborted) throw fail(`${profile.label}: request cancelled`, ERR_CANCELLED, 499);
        await sleep(500);
        loggedIn = await evaluateInPage(session, profile.scripts.loginCheck(), { awaitPromise: false }).catch(() => false);
        if (loggedIn === true) break;
      }
      if (loggedIn !== true) {
        const base = profile.loginRequiredMessage || `${profile.url} 未登录`;
        const error = fail(`${base}：已打开浏览器窗口，请在窗口完成登录后重试。`, ERR_LOGIN_REQUIRED, 401);
        error.loginRequired = true;
        throw error;
      }
      await hideSession(session).catch(() => {});
      await prepare({ profile, session, evaluateInPage, sleep }).catch(() => {});
    }

    // Capture baseline so we don't mistake the previous assistant message for
    // the new reply (omnichat pitfall: read initial message count before send).
    const baseline = await evaluateInPage(session, profile.scripts.read(), { awaitPromise: false }).catch(() => null);
    const baselineText = typeof baseline?.text === "string" ? baseline.text : "";
    const baselineCount = typeof baseline?.count === "number" ? baseline.count : null;

    const submitted = await evaluateInPage(session, profile.scripts.submit(prompt), {
      awaitPromise: true,
      timeoutMs: profile.submitTimeoutMs ?? 30000,
    });
    if (!submitted || submitted.ok !== true) {
      const reason = submitted?.reason || "SUBMIT_FAILED";
      throw fail(`${profile.label}: 页面提交失败 (${reason})`, ERR_UNAVAILABLE, 502);
    }

    const started = Date.now();
    const pollIntervalMs = profile.pollIntervalMs ?? 500;
    const responseTimeoutMs = profile.responseTimeoutMs ?? 180000;
    let last = { text: "", reasoning: "", done: false };
    let sawChange = false;
    let stableKey = "";
    let stablePolls = 0;
    while (true) {
      if (signal?.aborted) {
        await evaluateInPage(session, profile.scripts.stop(), { awaitPromise: false }).catch(() => {});
        const err = fail(`${profile.label}: request cancelled`, ERR_CANCELLED, 499);
        err.cancelled = true;
        throw err;
      }
      const snap = await evaluateInPage(session, profile.scripts.read(), { awaitPromise: false });
      const text = typeof snap?.text === "string" ? snap.text : "";
      const reasoning = typeof snap?.reasoning === "string" ? snap.reasoning : "";
      const generating = snap?.generating === true;
      const error = typeof snap?.error === "string" && snap.error ? snap.error : "";
      if (error) throw fail(`${profile.label}: 页面返回错误 (${error})`, ERR_UNAVAILABLE, 502);

      // Ignore the pre-existing completed answer until the page shows a new or
      // changed answer. Waiting for `generating` alone would emit the old answer.
      const count = typeof snap?.count === "number" ? snap.count : null;
      const changed = text !== baselineText || reasoning.length > 0
        || (count !== null && baselineCount !== null && count > baselineCount);
      if (changed) sawChange = true;
      if (!sawChange) {
        if (Date.now() - started > responseTimeoutMs) {
          throw fail(`${profile.label}: 页面响应超时`, ERR_TIMEOUT, 504);
        }
        await sleep(pollIntervalMs);
        continue;
      }

      // Require the answer to stay unchanged for two polls before finishing;
      // the stop button can flicker between tokens and end the stream early.
      const key = `${text}\u0000${reasoning}`;
      if (snap?.done === true && text.length > 0 && key === stableKey) stablePolls += 1;
      else stablePolls = 0;
      stableKey = key;
      const done = stablePolls >= 1;
      last = { text, reasoning, done };
      await onSnapshot(last);
      if (done) return last;
      if (Date.now() - started > responseTimeoutMs) {
        throw fail(`${profile.label}: 页面响应超时`, ERR_TIMEOUT, 504);
      }
      await sleep(pollIntervalMs);
    }
  });
}

export async function chatViaWebPage({ profile, body, model, signal }) {
  const prompt = messageText(body, profile);
  if (!prompt.trim()) throw fail(`${profile.label}: the request named no messages`, "INVALID_CHAT_REQUEST", 400);

  const id = `chatcmpl_${randomUUID().replace(/-/g, "").slice(0, 24)}`;
  const wantStream = body?.stream === true;
  const toolsActive = hasToolsActive(body?.tools, body?.tool_choice);

  if (!wantStream) {
    let finalText = "";
    try {
      const result = await runPageChat({ profile, prompt, signal, onSnapshot: async (snap) => { finalText = snap.text || finalText; } });
      finalText = result?.text || finalText;
    } catch (err) {
      if (err?.cancelled || signal?.aborted) throw fail(`${profile.label}: request cancelled`, ERR_CANCELLED, 499);
      throw err;
    }
    const completion = completionBody(id, model, finalText);
    return Response.json(applyToolsToCompletion(completion, toolsActive));
  }

  const raw = new ReadableStream({
    async start(controller) {
      let closed = false;
      let lastText = "";
      let lastReasoning = "";
      const enc = new TextEncoder();
      const close = () => { if (!closed) { closed = true; try { controller.close(); } catch {} } };
      const emit = (obj) => { if (!closed) controller.enqueue(enc.encode(typeof obj === "string" ? obj : sse(obj))); };
      const emitDelta = (text, reasoning) => {
        const tDelta = text.startsWith(lastText) ? text.slice(lastText.length) : (text !== lastText ? text : "");
        const rDelta = reasoning.startsWith(lastReasoning) ? reasoning.slice(lastReasoning.length) : (reasoning !== lastReasoning ? reasoning : "");
        if (!tDelta && !rDelta) return;
        lastText = text;
        lastReasoning = reasoning;
        const delta = {};
        if (rDelta) delta.reasoning_content = rDelta;
        if (tDelta) delta.content = tDelta;
        if (Object.keys(delta).length) emit(chunk(id, model, delta));
      };

      try {
        await runPageChat({
          profile,
          prompt,
          signal,
          onSnapshot: async (snap) => {
            emitDelta(snap.text || "", snap.reasoning || "");
          },
        });
        if (!closed) { emit(chunk(id, model, {}, "stop")); emit("data: [DONE]\n\n"); close(); }
      } catch (err) {
        if (signal?.aborted || err?.cancelled) {
          if (!closed) { emit(chunk(id, model, {}, "stop")); emit("data: [DONE]\n\n"); close(); }
          return;
        }
        const message = err instanceof Error ? err.message : String(err);
        if (!closed) {
          emit(sse({ error: { message, type: "webai_page_error", code: err?.code, profile: profile.id } }));
          emit("data: [DONE]\n\n");
          close();
        }
      }
    },
  });

  const stream = wrapStreamWithToolBridge(raw, { model, hasTools: toolsActive });
  return new Response(stream, {
    status: 200,
    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" },
  });
}

export { ERR_LOGIN_REQUIRED, ERR_UNAVAILABLE, ERR_TIMEOUT, ERR_CANCELLED };
