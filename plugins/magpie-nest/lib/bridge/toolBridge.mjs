// Coding-Agent Prompt Tool Bridge & Multi-Turn Transcript Formatter.
//
// Why this exists:
//   Web-session AI endpoints (DeepSeek web, GLM, Kimi, Qwen, Qwen AI, Doubao,
//   ChatGPT web) accept plain chat text and have no native OpenAI `tools` /
//   `tool_calls` wire field, yet AI coding agents (OpenCode / DSH / Claude Code
//   / Cursor via magpie) send `tools`, `assistant.tool_calls`, and `role:"tool"`
//   results on every turn.
//
// This zero-dependency module bridges both directions:
//   1. Outbound: formats full multi-turn history (including assistant tool_calls
//      and tool results) and injects a concise [function_calls] protocol when
//      `body.tools` is present.
//   2. Inbound: parses [function_calls][call:name]{json}[/call][/function_calls]
//      (plus <tool_use> and bare JSON-array fallbacks) into standard OpenAI
//      `tool_calls` for both non-streaming JSON and live SSE streams.

import { randomBytes } from "node:crypto";

const START_MARKER = "[function_calls]";
const XML_MARKER = "<tool_use>";

function nextCallId(index) {
  return `call_${randomBytes(6).toString("hex")}_${index}`;
}

export function extractText(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const parts = [];
  for (const part of content) {
    if (typeof part === "string") {
      parts.push(part);
    } else if (typeof part?.text === "string") {
      parts.push(part.text);
    } else if (part?.type === "image_url" || part?.type === "image") {
      parts.push("[image attached]");
    }
  }
  return parts.join("");
}

export function hasToolsActive(tools, toolChoice) {
  if (!Array.isArray(tools) || tools.length === 0) return false;
  if (toolChoice === "none") return false;
  return true;
}

export function toolsToSystemPrompt(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return "";
  const defs = tools
    .filter((t) => t?.function?.name)
    .map((t) => {
      const fn = t.function;
      const schema = fn.parameters ? JSON.stringify(fn.parameters) : "{}";
      const desc = typeof fn.description === "string" && fn.description.trim()
        ? fn.description.trim().replace(/\s+/g, " ").slice(0, 320)
        : "No description";
      return `- \`${fn.name}\`: ${desc}. Parameters JSON Schema: ${schema}`;
    })
    .join("\n");
  if (!defs) return "";

  return [
    "## Available Tools",
    "You can call the following tools when needed. Use EXACT tool names (case-sensitive) and valid JSON arguments matching the schema:",
    defs,
    "",
    "## Tool Call Protocol",
    "When calling one or more tools, output a single [function_calls] block using this exact format:",
    "[function_calls]",
    '[call:exact_tool_name]{"arg":"value"}[/call]',
    "[/function_calls]",
    "Rules:",
    "1. Wrap each call in [call:exact_tool_name]{...}[/call] with compact single-line JSON (no markdown code fences).",
    "2. Put multiple calls inside the same [function_calls]...[/function_calls] block.",
    "3. Tool results will be returned as [TOOL_RESULT for <call_id> (<tool_name>)] <content>.",
  ].join("\n");
}

function formatAssistantToolCalls(toolCalls) {
  if (!Array.isArray(toolCalls) || toolCalls.length === 0) return "";
  const lines = [];
  for (const tc of toolCalls) {
    const name = tc?.function?.name;
    if (!name) continue;
    const rawArgs = tc?.function?.arguments;
    const args = typeof rawArgs === "string" ? rawArgs.trim() || "{}" : JSON.stringify(rawArgs ?? {});
    lines.push(`[call:${name}]${args}[/call]`);
  }
  if (!lines.length) return "";
  return `${START_MARKER}\n${lines.join("\n")}\n[/function_calls]`;
}

/**
 * Flatten OpenAI chat messages (including multi-turn history, assistant tool_calls,
 * and tool results) into a single structured prompt for web-only chat endpoints.
 */
export function flattenTranscript(messages, { tools, toolChoice, trailingAssistant = false, roleLabels = true } = {}) {
  const list = Array.isArray(messages) ? messages : [];
  const activeTools = hasToolsActive(tools, toolChoice);
  const systems = [];
  const turns = [];
  let alreadyHasProtocol = false;

  for (const msg of list) {
    if (!msg || typeof msg !== "object") continue;
    const role = msg.role;
    const text = extractText(msg.content).trim();

    if (role === "system" || role === "developer") {
      if (text) {
        if (text.includes(START_MARKER)) alreadyHasProtocol = true;
        systems.push(text);
      }
      continue;
    }

    if (role === "tool") {
      const id = String(msg.tool_call_id ?? msg.name ?? "tool").trim();
      const nameTag = msg.name ? ` (${msg.name})` : "";
      turns.push(`[TOOL_RESULT for ${id}${nameTag}]\n${text || "(empty)"}`);
      continue;
    }

    if (role === "assistant") {
      const callBlock = formatAssistantToolCalls(msg.tool_calls);
      const combined = [text, callBlock].filter(Boolean).join("\n");
      if (combined) turns.push(roleLabels ? "Assistant: " + combined : combined);
      continue;
    }

    if (text) {
      turns.push(roleLabels ? "User: " + text : text);
    }
  }

  if (activeTools && !alreadyHasProtocol) {
    const prompt = toolsToSystemPrompt(tools);
    if (prompt) systems.push(prompt);
  }

  const parts = [];
  if (systems.length) parts.push(systems.join("\n\n"));
  if (turns.length) parts.push(turns.join("\n\n"));
  const joined = parts.join("\n\n");
  return trailingAssistant ? joined + "\n\nAssistant: " : joined;
}

/** Extract the first balanced JSON object `{...}` starting at or after index 0. */
function extractBalancedJson(text) {
  const start = text.indexOf("{");
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          return { raw: text.slice(start, i + 1), start, end: i + 1 };
        }
      }
    }
  }
  return null;
}

function safeJsonObject(raw) {
  if (typeof raw !== "string") return null;
  let s = raw.trim();
  if (!s) return {};
  if (s.startsWith("```")) {
    s = s.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
  }
  try {
    const parsed = JSON.parse(s);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return parsed;
  } catch {}
  return null;
}

/**
 * Parse tool calls from assistant text.
 * Supports:
 *   1. [function_calls][call:name]{...}[/call][/function_calls]
 *   2. <tool_use><name>...</name><arguments>{...}</arguments></tool_use>
 *   3. Bare JSON array [{"name":"...","arguments":{...}}]
 */
export function parseToolCallsFromText(text) {
  if (typeof text !== "string" || !text) return { content: "", toolCalls: [] };
  const toolCalls = [];
  let clean = text;

  const hasBracket =
    text.includes(START_MARKER) ||
    text.includes("function_calls]") ||
    /\[call\s*[:=]/.test(text);

  if (hasBracket) {
    let working = text;
    if (!working.includes(START_MARKER) && /(^|[^/[])function_calls\]/.test(working)) {
      working = working.replace(/(^|[^/[])(function_calls\])/g, "$1[$2");
    }
    const callStartRe = /\[call\s*[:=]\s*([a-zA-Z0-9_.:/-]+)\]/g;
    let match;
    const spans = [];
    while ((match = callStartRe.exec(working)) !== null) {
      const name = match[1].trim();
      const bodyStart = match.index + match[0].length;
      const tail = working.slice(bodyStart);
      const closeIdx = tail.indexOf("[/call]");
      const balanced = extractBalancedJson(tail);
      let argsObj = null;
      let spanEnd = bodyStart;

      if (balanced && (closeIdx === -1 || balanced.start < closeIdx)) {
        argsObj = safeJsonObject(balanced.raw);
        spanEnd = bodyStart + balanced.end;
        const after = working.slice(spanEnd);
        const closeMatch = /^\s*\[\/call\]/.exec(after);
        if (closeMatch) spanEnd += closeMatch[0].length;
      } else if (closeIdx !== -1) {
        argsObj = safeJsonObject(tail.slice(0, closeIdx));
        spanEnd = bodyStart + closeIdx + "[/call]".length;
      }

      if (argsObj !== null) {
        const idx = toolCalls.length;
        toolCalls.push({
          index: idx,
          id: nextCallId(idx),
          type: "function",
          function: { name, arguments: JSON.stringify(argsObj) },
        });
        spans.push([match.index, spanEnd]);
        callStartRe.lastIndex = spanEnd;
      }
    }

    if (spans.length > 0) {
      let out = "";
      let cursor = 0;
      for (const [s, e] of spans) {
        if (s > cursor) out += working.slice(cursor, s);
        cursor = Math.max(cursor, e);
      }
      if (cursor < working.length) out += working.slice(cursor);
      clean = out.replace(/\[\/?function_calls\]/g, "").trim();
      return { content: clean, toolCalls };
    }
  }

  // Fallback 1: XML <tool_use> blocks
  if (text.includes("<tool_use>") || text.includes("tool_use>")) {
    const xmlRe = /<?tool_use>\s*([\s\S]*?)\s*<\/tool_use>/gi;
    let m;
    while ((m = xmlRe.exec(text)) !== null) {
      const inner = m[1];
      const nameMatch = /<name>\s*([^<]+?)\s*<\/name>/i.exec(inner);
      const argsMatch = /<arguments>\s*([\s\S]*?)\s*<\/arguments>/i.exec(inner);
      const name = nameMatch ? nameMatch[1].trim() : "";
      const argsObj = safeJsonObject(argsMatch ? argsMatch[1] : "{}");
      if (name && argsObj !== null) {
        const idx = toolCalls.length;
        toolCalls.push({
          index: idx,
          id: nextCallId(idx),
          type: "function",
          function: { name, arguments: JSON.stringify(argsObj) },
        });
        clean = clean.replace(m[0], "");
      }
    }
    if (toolCalls.length > 0) {
      return { content: clean.trim(), toolCalls };
    }
  }

  // Fallback 2: bare JSON array of tool calls
  const trimmed = text.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      const arr = JSON.parse(trimmed);
      if (
        Array.isArray(arr) &&
        arr.length > 0 &&
        arr.every((x) => x && typeof x === "object" && typeof x.name === "string")
      ) {
        for (const item of arr) {
          const idx = toolCalls.length;
          const args =
            typeof item.arguments === "string"
              ? item.arguments
              : JSON.stringify(item.arguments ?? item.parameters ?? {});
          toolCalls.push({
            index: idx,
            id: nextCallId(idx),
            type: "function",
            function: { name: item.name, arguments: args },
          });
        }
        return { content: "", toolCalls };
      }
    } catch {}
  }

  return { content: text, toolCalls: [] };
}

/** Upgrade a non-streaming OpenAI chat.completion JSON object if tool calls were emitted. */
export function applyToolsToCompletion(completion, hasTools) {
  if (!hasTools || !completion?.choices?.[0]?.message) return completion;
  const choice = completion.choices[0];
  const raw = typeof choice.message.content === "string" ? choice.message.content : "";
  if (!raw) return completion;
  const { content, toolCalls } = parseToolCallsFromText(raw);
  if (!toolCalls.length) return completion;
  return {
    ...completion,
    choices: [
      {
        ...choice,
        message: {
          ...choice.message,
          content: content || null,
          tool_calls: toolCalls,
        },
        finish_reason: "tool_calls",
      },
      ...completion.choices.slice(1),
    ],
  };
}

function longestPartialMarkerSuffix(buffer) {
  let keep = 0;
  for (const marker of [START_MARKER, XML_MARKER]) {
    const maxLen = Math.min(buffer.length, marker.length - 1);
    for (let len = maxLen; len >= 1; len--) {
      if (buffer.endsWith(marker.slice(0, len))) {
        if (len > keep) keep = len;
        break;
      }
    }
  }
  return keep;
}

function makeChunkLine(base, delta, finishReason = null) {
  return (
    "data: " +
    JSON.stringify({
      id: base.id || "",
      object: "chat.completion.chunk",
      created: base.created || Math.floor(Date.now() / 1000),
      model: base.model || "",
      choices: [{ index: 0, delta, finish_reason: finishReason }],
    }) +
    "\n\n"
  );
}

/**
 * Wrap any OpenAI-format SSE ReadableStream so that when `hasTools` is true,
 * `[function_calls]` / `<tool_use>` blocks emitted as text deltas are cleanly
 * converted into standard OpenAI `delta.tool_calls` chunks with
 * `finish_reason: "tool_calls"`, while streaming regular text & reasoning live.
 */
export function wrapStreamWithToolBridge(upstreamStream, { model = "", hasTools = false } = {}) {
  if (!hasTools || !upstreamStream) return upstreamStream;

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = upstreamStream.getReader();

  return new ReadableStream({
    async start(controller) {
      let sseBuf = "";
      let textBuf = "";
      let bufferingToolBlock = false;
      let emittedToolCalls = false;
      let baseMeta = { id: "", created: Math.floor(Date.now() / 1000), model };

      const enqueue = (line) => controller.enqueue(encoder.encode(line));

      const flushPendingTextAsToolsOrText = () => {
        if (!textBuf) return;
        const { content, toolCalls } = parseToolCallsFromText(textBuf);
        textBuf = "";
        bufferingToolBlock = false;
        if (toolCalls.length > 0) {
          if (content) enqueue(makeChunkLine(baseMeta, { content }, null));
          for (const tc of toolCalls) {
            enqueue(makeChunkLine(baseMeta, { tool_calls: [tc] }, null));
          }
          emittedToolCalls = true;
        } else if (content) {
          enqueue(makeChunkLine(baseMeta, { content }, null));
        }
      };

      const processTextDelta = (piece) => {
        textBuf += piece;
        if (!bufferingToolBlock) {
          const idxBracket = textBuf.indexOf(START_MARKER);
          const idxXml = textBuf.indexOf(XML_MARKER);
          const hit =
            idxBracket !== -1 && idxXml !== -1
              ? Math.min(idxBracket, idxXml)
              : idxBracket !== -1
                ? idxBracket
                : idxXml;

          if (hit !== -1) {
            const before = textBuf.slice(0, hit);
            if (before) enqueue(makeChunkLine(baseMeta, { content: before }, null));
            textBuf = textBuf.slice(hit);
            bufferingToolBlock = true;
          } else {
            const keep = longestPartialMarkerSuffix(textBuf);
            const safeLen = textBuf.length - keep;
            if (safeLen > 0) {
              enqueue(makeChunkLine(baseMeta, { content: textBuf.slice(0, safeLen) }, null));
              textBuf = textBuf.slice(safeLen);
            }
          }
        }

        if (bufferingToolBlock) {
          if (textBuf.includes("[/function_calls]") || textBuf.includes("</tool_use>")) {
            flushPendingTextAsToolsOrText();
          }
        }
      };

      const handleDataLine = (payload) => {
        if (payload === "[DONE]") {
          flushPendingTextAsToolsOrText();
          enqueue("data: [DONE]\n\n");
          return;
        }
        let parsed;
        try {
          parsed = JSON.parse(payload);
        } catch {
          enqueue(`data: ${payload}\n\n`);
          return;
        }
        if (parsed?.error) {
          flushPendingTextAsToolsOrText();
          enqueue(`data: ${payload}\n\n`);
          return;
        }
        if (parsed?.id) baseMeta.id = parsed.id;
        if (parsed?.created) baseMeta.created = parsed.created;
        if (parsed?.model) baseMeta.model = parsed.model;

        const choice = parsed?.choices?.[0];
        if (!choice) {
          enqueue(`data: ${payload}\n\n`);
          return;
        }

        const delta = choice.delta ?? {};
        const finish = choice.finish_reason ?? null;

        // Forward role / reasoning_content immediately without altering them.
        const passthroughDelta = {};
        if (delta.role) passthroughDelta.role = delta.role;
        if (delta.reasoning_content) passthroughDelta.reasoning_content = delta.reasoning_content;
        if (Object.keys(passthroughDelta).length > 0) {
          enqueue(makeChunkLine(baseMeta, passthroughDelta, null));
        }

        if (typeof delta.content === "string" && delta.content.length > 0) {
          processTextDelta(delta.content);
        }

        if (finish) {
          flushPendingTextAsToolsOrText();
          const finalReason = emittedToolCalls && finish === "stop" ? "tool_calls" : finish;
          enqueue(makeChunkLine(baseMeta, {}, finalReason));
        }
      };

      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          sseBuf += decoder.decode(value, { stream: true });
          const lines = sseBuf.split("\n");
          sseBuf = lines.pop() ?? "";
          for (const raw of lines) {
            const line = raw.replace(/\r$/, "");
            if (!line.startsWith("data:")) continue;
            const payload = line.slice(5).trim();
            if (payload) handleDataLine(payload);
          }
        }
        const rest = (sseBuf + decoder.decode()).trim();
        if (rest.startsWith("data:")) {
          const payload = rest.slice(5).trim();
          if (payload) handleDataLine(payload);
        } else {
          flushPendingTextAsToolsOrText();
        }
      } catch (error) {
        controller.error(error);
        return;
      } finally {
        try {
          reader.releaseLock();
        } catch {}
      }
      try {
        controller.close();
      } catch {}
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } catch {}
    },
  });
}
