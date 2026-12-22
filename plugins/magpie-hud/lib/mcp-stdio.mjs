// 鹊楼 (magpie-hud) 独立标准 MCP stdio 服务器（零第三方依赖）。
//
// 让 Claude Code / Codex / Cursor / Windsurf / Antigravity / OpenCode 等任意支持
// MCP 的客户端无需 Magpie 宿主，即可通过 `npx magpie-hud mcp` 或独立安装包的
// `magpie-hud-server mcp` 直接挂载全部 10 个鹊楼 MCP 工具。
//
// 兼容两种主流 stdio 传输帧格式，并自动按来帧格式回写：
//   1) 换行分隔 JSON-RPC 2.0（NDJSON，Claude Code / Codex / MCP SDK 常用）
//   2) Content-Length 头帧（LSP / 部分 MCP 客户端使用，按 UTF-8 字节长度切分）
import { AGENTS_TOOLS } from "./tools.mjs";
import { pluginVersion } from "./desktop.mjs";

export const MCP_PROTOCOL_VERSION = "2024-11-05";
const SUPPORTED_PROTOCOL_VERSIONS = new Set(["2024-11-05", "2025-03-26", "2025-06-18"]);

function formatToolList(tools) {
  return Object.entries(tools).map(([name, spec]) => ({
    name,
    description: typeof spec?.description === "string" ? spec.description : "",
    inputSchema:
      spec?.args && typeof spec.args === "object"
        ? spec.args
        : { type: "object", properties: {}, additionalProperties: false },
  }));
}

function jsonRpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function jsonRpcError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  return { jsonrpc: "2.0", id: id ?? null, error: err };
}

/**
 * 创建纯逻辑 MCP JSON-RPC 2.0 处理器（便于单测与任意传输层复用）。
 */
export function createStdioMcpHandler(tools = AGENTS_TOOLS, { version = pluginVersion() } = {}) {
  const toolMap = tools && typeof tools === "object" ? tools : {};

  return async function handleMessage(msg) {
    if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
      return jsonRpcError(null, -32600, "Invalid Request");
    }
    const { id, method, params } = msg;
    const isNotification = id === undefined;

    if (typeof method !== "string" || !method) {
      return isNotification ? null : jsonRpcError(id, -32600, "Invalid Request: missing method");
    }

    // 客户端通知不返回响应
    if (method === "notifications/initialized" || method === "notifications/cancelled" || method.startsWith("notifications/")) {
      return null;
    }

    if (method === "initialize") {
      const requested = typeof params?.protocolVersion === "string" ? params.protocolVersion : "";
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.has(requested) ? requested : MCP_PROTOCOL_VERSION;
      return jsonRpcResult(id, {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: "magpie-hud",
          version,
        },
      });
    }

    if (method === "ping") {
      return jsonRpcResult(id, {});
    }

    if (method === "tools/list") {
      return jsonRpcResult(id, { tools: formatToolList(toolMap) });
    }

    if (method === "tools/call") {
      const name = typeof params?.name === "string" ? params.name : "";
      const args = params?.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
        ? params.arguments
        : {};
      const spec = Object.prototype.hasOwnProperty.call(toolMap, name) ? toolMap[name] : null;
      if (!spec || typeof spec.execute !== "function") {
        return jsonRpcError(id, -32602, `Unknown tool: ${name || "(empty)"}`);
      }
      try {
        const out = await spec.execute(args);
        const text = typeof out === "string" ? out : JSON.stringify(out ?? null, null, 2);
        return jsonRpcResult(id, {
          content: [{ type: "text", text }],
          isError: false,
        });
      } catch (error) {
        return jsonRpcResult(id, {
          content: [{ type: "text", text: String(error?.message ?? error) }],
          isError: true,
        });
      }
    }

    if (isNotification) return null;
    return jsonRpcError(id, -32601, `Method not found: ${method}`);
  };
}

function encodeFrame(payload, framing) {
  const json = JSON.stringify(payload);
  if (framing === "content-length") {
    const len = Buffer.byteLength(json, "utf8");
    return `Content-Length: ${len}\r\n\r\n${json}`;
  }
  return `${json}\n`;
}

/**
 * 在 stdio 流上运行标准 MCP 服务器，直到 stdin 关闭。
 */
export function runStdioMcpServer({
  tools = AGENTS_TOOLS,
  stdin = process.stdin,
  stdout = process.stdout,
  version = pluginVersion(),
} = {}) {
  const handle = createStdioMcpHandler(tools, { version });
  let buffer = Buffer.alloc(0);
  let closed = false;
  let queue = Promise.resolve();

  const writeResponse = (resp, framing) => {
    if (!resp || stdout.writableEnded || stdout.destroyed) return;
    stdout.write(encodeFrame(resp, framing));
  };

  const dispatchText = (rawText, framing) => {
    queue = queue.then(async () => {
      const trimmed = rawText.trim();
      if (!trimmed) return;
      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        writeResponse(jsonRpcError(null, -32700, "Parse error"), framing);
        return;
      }
      if (Array.isArray(parsed)) {
        const replies = [];
        for (const item of parsed) {
          const r = await handle(item);
          if (r) replies.push(r);
        }
        if (replies.length > 0) writeResponse(replies, framing);
        return;
      }
      const resp = await handle(parsed);
      if (resp) writeResponse(resp, framing);
    });
  };

  const drainBuffer = () => {
    while (buffer.length > 0) {
      // 跳过前导空白/空行
      let start = 0;
      while (start < buffer.length && (buffer[start] === 0x20 || buffer[start] === 0x09 || buffer[start] === 0x0d || buffer[start] === 0x0a)) {
        start++;
      }
      if (start > 0) buffer = buffer.subarray(start);
      if (buffer.length === 0) break;

      const prefix = buffer.subarray(0, Math.min(buffer.length, 32)).toString("ascii");
      if (/^content-length\s*:/i.test(prefix)) {
        const crlfEnd = buffer.indexOf("\r\n\r\n");
        const lfEnd = buffer.indexOf("\n\n");
        let headerEnd = -1;
        let sepLen = 0;
        if (crlfEnd !== -1 && (lfEnd === -1 || crlfEnd < lfEnd)) {
          headerEnd = crlfEnd;
          sepLen = 4;
        } else if (lfEnd !== -1) {
          headerEnd = lfEnd;
          sepLen = 2;
        }
        if (headerEnd === -1) break; // 头未收全，等下个 chunk

        const headerText = buffer.subarray(0, headerEnd).toString("ascii");
        const m = /content-length\s*:\s*(\d+)/i.exec(headerText);
        if (!m) {
          buffer = buffer.subarray(headerEnd + sepLen);
          writeResponse(jsonRpcError(null, -32700, "Invalid Content-Length header"), "content-length");
          continue;
        }
        const bodyLen = Number(m[1]);
        const totalNeed = headerEnd + sepLen + bodyLen;
        if (buffer.length < totalNeed) break; // 正文未收全，等下个 chunk

        const bodyText = buffer.subarray(headerEnd + sepLen, totalNeed).toString("utf8");
        buffer = buffer.subarray(totalNeed);
        dispatchText(bodyText, "content-length");
        continue;
      }

      // 换行分隔 JSON-RPC（NDJSON）
      const nl = buffer.indexOf(0x0a);
      if (nl === -1) break;
      const line = buffer.subarray(0, nl).toString("utf8");
      buffer = buffer.subarray(nl + 1);
      dispatchText(line, "newline");
    }
  };

  return new Promise((resolve) => {
    const finish = () => {
      if (closed) return;
      closed = true;
      // 处理流结束时未以换行结尾的最后一行 NDJSON
      if (buffer.length > 0) {
        const rest = buffer.toString("utf8").trim();
        buffer = Buffer.alloc(0);
        if (rest && !/^content-length\s*:/i.test(rest)) {
          dispatchText(rest, "newline");
        }
      }
      queue.finally(() => resolve());
    };

    const onData = (chunk) => {
      const piece = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8");
      buffer = buffer.length ? Buffer.concat([buffer, piece]) : piece;
      drainBuffer();
    };

    stdin.on("data", onData);
    stdin.once("end", finish);
    stdin.once("close", finish);
    stdin.once("error", finish);
    stdin.resume?.();
  });
}
