/**
 * Stage 3.4.3 — pure view helpers for the Chat workspace.
 *
 * No DOM, no network: the page only renders what these helpers return. Markdown
 * is parsed into a small node list so the UI builds text nodes itself and never
 * injects model output as HTML. Reasoning and tool calls stay separate fields.
 */

const MAX_BLOCK_CHARS = 200_000;

function clip(text) {
  const value = typeof text === "string" ? text : "";
  return value.length > MAX_BLOCK_CHARS ? value.slice(0, MAX_BLOCK_CHARS) : value;
}

/** Parse a fenced-code-aware subset of Markdown into safe render blocks. */
export function parseMarkdown(raw) {
  const text = clip(raw).replace(/\r\n?/g, "\n");
  if (!text.trim()) return [];
  const lines = text.split("\n");
  const blocks = [];
  let paragraph = [];
  let list = null;
  let fence = null;
  const flushParagraph = () => {
    if (!paragraph.length) return;
    blocks.push({ type: "paragraph", text: paragraph.join("\n") });
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    blocks.push(list);
    list = null;
  };
  for (const line of lines) {
    if (fence) {
      if (/^\s*```/.test(line)) {
        blocks.push({ type: "code", lang: fence.lang, text: fence.lines.join("\n") });
        fence = null;
      } else {
        fence.lines.push(line);
      }
      continue;
    }
    const open = /^\s*```(\S*)\s*$/.exec(line);
    if (open) {
      flushParagraph();
      flushList();
      fence = { lang: open[1] || "", lines: [] };
      continue;
    }
    const heading = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) {
      flushParagraph();
      flushList();
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2] });
      continue;
    }
    if (/^\s*>\s?/.test(line)) {
      flushParagraph();
      flushList();
      blocks.push({ type: "quote", text: line.replace(/^\s*>\s?/, "") });
      continue;
    }
    const bullet = /^\s*[-*+]\s+(.+)$/.exec(line);
    const ordered = /^\s*\d+[.)]\s+(.+)$/.exec(line);
    if (bullet || ordered) {
      flushParagraph();
      const isOrdered = Boolean(ordered);
      if (!list || list.ordered !== isOrdered) {
        flushList();
        list = { type: "list", ordered: isOrdered, items: [] };
      }
      list.items.push((bullet ?? ordered)[1]);
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  if (fence) blocks.push({ type: "code", lang: fence.lang, text: fence.lines.join("\n") });
  flushParagraph();
  flushList();
  return blocks;
}

/** Tokenize inline Markdown (code, strong, emphasis); everything else is text. */
export function parseInline(raw) {
  const text = clip(raw);
  const tokens = [];
  let index = 0;
  const push = (type, value) => {
    if (!value) return;
    const last = tokens[tokens.length - 1];
    if (type === "text" && last?.type === "text") last.text += value;
    else tokens.push({ type, text: value });
  };
  while (index < text.length) {
    const rest = text.slice(index);
    const code = /^`([^`\n]+)`/.exec(rest);
    if (code) {
      push("code", code[1]);
      index += code[0].length;
      continue;
    }
    const strong = /^\*\*([^*\n]+)\*\*/.exec(rest);
    if (strong) {
      push("strong", strong[1]);
      index += strong[0].length;
      continue;
    }
    const em = /^\*([^*\n]+)\*/.exec(rest) ?? /^_([^_\n]+)_/.exec(rest);
    if (em) {
      push("em", em[1]);
      index += em[0].length;
      continue;
    }
    push("text", rest[0]);
    index += 1;
  }
  return tokens;
}

/** Only plain {role, content} entries can be replayed as chat history. */
export function chatMessageToHistory(message) {
  if (!message || typeof message !== "object") return null;
  if (message.role !== "user" && message.role !== "assistant") return null;
  if (typeof message.content !== "string" || !message.content.trim()) return null;
  return { role: message.role, content: message.content };
}

export function buildHistoryMessages(messages, pendingUserText = null) {
  const history = [];
  for (const message of Array.isArray(messages) ? messages : []) {
    const entry = chatMessageToHistory(message);
    if (entry) history.push(entry);
  }
  if (typeof pendingUserText === "string" && pendingUserText.trim()) {
    history.push({ role: "user", content: pendingUserText });
  }
  return history;
}

/** A retry is offered only while no byte of a response has been accepted. */
export function isRetryableChatFailure({ yieldedAny = false, cancelled = false } = {}) {
  return !yieldedAny && !cancelled;
}

export function sessionTitle(session, fallback = "新对话") {
  const title = typeof session?.title === "string" ? session.title.trim() : "";
  return title || fallback;
}

export function formatUsage(usage, usageUnavailable = false) {
  if (!usage) return usageUnavailable ? "用量不可用" : "";
  const parts = [];
  if (Number.isSafeInteger(usage.promptTokens)) parts.push(`输入 ${usage.promptTokens}`);
  if (Number.isSafeInteger(usage.completionTokens)) parts.push(`输出 ${usage.completionTokens}`);
  if (Number.isSafeInteger(usage.totalTokens)) parts.push(`合计 ${usage.totalTokens}`);
  return parts.join(" · ");
}

export function finishReasonLabel(reason) {
  switch (reason) {
    case "stop": return "已停止生成";
    case "length": return "已达到长度上限";
    case "tool_calls": return "工具调用";
    case "content_filter": return "内容被过滤";
    case null:
    case undefined:
    case "": return "";
    default: return String(reason);
  }
}
