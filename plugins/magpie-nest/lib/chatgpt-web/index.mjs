// ChatGPT's web app as a magpie provider.
//
// Not the OpenAI API: every conversation is behind a sentinel handshake, the
// reply is a patch stream over one message, and the transport is the biggest
// unknown -- the upstream may refuse a client whose TLS fingerprint is not a
// browser's. That risk is stated in the README rather than hidden.

import { randomUUID } from "node:crypto";
import { ID, NAME, NPM, BASE, modelRows, stripModel, FALLBACK_UA, DEFAULT_CLIENT_VERSION, DEFAULT_CLIENT_BUILD_NUMBER } from "./constants.mjs";
import { handshake, sentinelHeaders } from "./sentinel.mjs";
import { conversationPayload } from "./payload.mjs";
import { newState, foldEvent, payloadsOf, completionBody } from "./stream.mjs";
import { accountKeyOf, stableDeviceId, webRiskGuard } from "../guard/riskGuard.mjs";
import { webLoginMethod } from "../weblogin/index.mjs";
import { resolveProxy } from "../weblogin/browser.mjs";
import { systemProxy } from "../weblogin/system-proxy.mjs";
import { pageRequest, pageStream } from "../weblogin/pagefetch.mjs";
import { browserUiOptions } from "../options/runtime.mjs";
import { chatViaChatgptPage } from "./pagechat.mjs";
import {
  applyToolsToCompletion,
  hasToolsActive,
  toolsToSystemPrompt,
  wrapStreamWithToolBridge,
} from "../bridge/toolBridge.mjs";

function credOf(auth) {
  const raw = auth?.key ?? auth?.credential ?? auth?.access ?? auth?.token;
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const text = raw.trim();
  if (text.startsWith("{")) {
    try {
      const parsed = JSON.parse(text);
      return {
        accessToken: String(parsed.accessToken ?? parsed.access_token ?? ""),
        cookie: String(parsed.cookie ?? ""),
        deviceId: String(parsed.deviceId ?? ""),
        sessionId: String(parsed.sessionId ?? ""),
        accountId: String(parsed.accountId ?? parsed.chatgptAccountId ?? ""),
        userAgent: String(parsed.userAgent ?? ""),
        clientVersion: String(parsed.clientVersion ?? ""),
        clientBuildNumber: String(parsed.clientBuildNumber ?? ""),
        timezone: String(parsed.timezone ?? ""),
      };
    } catch {
      return undefined;
    }
  }
  return { accessToken: text, cookie: "", deviceId: "", sessionId: "", accountId: "", userAgent: "", clientVersion: "", clientBuildNumber: "", timezone: "" };
}

/** A device id must be stable per account: a fresh one per request is a tell. */
function deviceIdOf(cred) {
  if (cred.deviceId) return cred.deviceId;
  return stableDeviceId(ID, cred.accessToken || cred.cookie);
}

function headersOf(cred, deviceId, sessionId, traceId) {
  const ua = cred.userAgent || FALLBACK_UA;
  const headers = {
    accept: "*/*",
    "accept-language": "zh-CN,zh;q=0.9,en;q=0.8",
    "content-type": "application/json",
    origin: BASE,
    referer: BASE + "/",
    "user-agent": ua,
    "sec-ch-ua": '"Not-A.Brand";v="99", "Google Chrome";v="157", "Chromium";v="157"',
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": '"Windows"',
    "oai-did": deviceId,
    "oai-device-id": deviceId,
    "oai-session-id": sessionId,
    "oai-language": "zh-CN",
    "oai-client-version": cred.clientVersion || DEFAULT_CLIENT_VERSION,
    "oai-client-build-number": cred.clientBuildNumber || DEFAULT_CLIENT_BUILD_NUMBER,
    "x-oai-mcp-form-version": "2",
    ...(traceId ? { "x-oai-turn-trace-id": traceId } : {}),
  };
  if (cred.accountId) headers["chatgpt-account-id"] = cred.accountId;
  if (cred.accessToken) headers.authorization = "Bearer " + cred.accessToken;
  if (cred.cookie) headers.cookie = cred.cookie;
  return headers;
}

/**
 * Optional Nov-2026 `/backend-api/f/conversation/prepare` step to obtain `conduit_token`.
 * Returns `{ conduitToken, useFEndpoint }` — gracefully falls back to `/backend-api/conversation`
 * if the prepare endpoint is unavailable.
 */
let cachedProxy;
function fetchViaProxy(url, init = {}) {
  if (cachedProxy === undefined) cachedProxy = resolveProxy() || systemProxy();
  return cachedProxy ? fetch(url, { ...init, proxy: cachedProxy }) : fetch(url, init);
}

async function prepareConduit({ base, headers, model, timezone, signal, fetcher = fetchViaProxy }) {
  try {
    const res = await fetcher(base + "/backend-api/f/conversation/prepare", {
      method: "POST",
      headers,
      body: JSON.stringify({
        client_prepare_state: "sent",
        action: "next",
        model,
        parent_message_id: "client-created-root",
        timezone: timezone || "Asia/Shanghai",
        timezone_offset_min: -480,
        is_do_not_remember: false,
        local_function_names: ["local.continue_in_work"],
        client_prepare_dispatch: "debounced",
        client_prepare_source: "composer_editor_state",
      }),
      ...(signal ? { signal } : {}),
    });
    if (!res.ok) return { conduitToken: "", useFEndpoint: false };
    const data = await res.json().catch(() => null);
    const conduitToken = typeof data?.conduit_token === "string" ? data.conduit_token : "";
    return { conduitToken, useFEndpoint: true };
  } catch {
    return { conduitToken: "", useFEndpoint: false };
  }
}

function expired() {
  return Object.assign(new Error("ChatGPT: the sign-in has expired, paste a new token"), { status: 401, signIn: "expired" });
}

function errorResponse(error) {
  const status = Number(error?.status) || 500;
  const headers = { "content-type": "application/json" };
  if (error?.signIn) headers["x-magpie-sign-in"] = String(error.signIn);
  return new Response(
    JSON.stringify({
      error: {
        message: String(error?.message ?? error),
        type: error?.signIn === "expired" ? "authentication_error" : "chatgpt_web_error",
      },
    }),
    { status, headers },
  );
}

function chunkText(model, delta, finish) {
  return "data: " + JSON.stringify({
    id: "",
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finish ?? null }],
  }) + "\n\n";
}

function project(upstream, model) {
  const encoder = new TextEncoder();
  return new ReadableStream({
    async start(controller) {
      const state = newState();
      let wroteRole = false;
      try {
        for await (const payload of payloadsOf(upstream)) {
          const delta = foldEvent(state, payload);
          if (state.error) break;
          if (delta) {
            if (!wroteRole) {
              controller.enqueue(encoder.encode(chunkText(model, { role: "assistant" })));
              wroteRole = true;
            }
            controller.enqueue(encoder.encode(chunkText(model, { content: delta })));
          }
        }
        controller.enqueue(encoder.encode(chunkText(model, {}, "stop")));
        controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      } catch (error) {
        controller.enqueue(
          encoder.encode("data: " + JSON.stringify({ error: { message: String(error?.message ?? error) } }) + "\n\n"),
        );
      } finally {
        controller.close();
      }
    },
  });
}

export const ChatGptWebPlugin = async () => ({
  async config(cfg) {
    cfg.provider ??= {};
    cfg.provider[ID] ??= {};
    const provider = cfg.provider[ID];
    provider.name ??= NAME;
    provider.npm ??= NPM;
    provider.api ??= BASE;
    provider.models = { ...(provider.models ?? {}), ...modelRows() };
  },

  provider: {
    id: ID,
    async models(provider) {
      return provider?.models ?? modelRows();
    },
  },

  auth: {
    provider: ID,
    maxConcurrency: 1,
    options: browserUiOptions(),
    methods: [
      webLoginMethod({
        channel: "chatgpt-web",
        label: "一键登录（弹出浏览器自动抓取，推荐）",
      }),
      {
        type: "api",
        label: "粘贴 ChatGPT access token（或整份凭据 JSON）",
        placeholder: "(await (await fetch('/api/auth/session')).json()).accessToken",
      },
    ],

    async loader(getAuth) {
      return {
        baseURL: BASE,
        apiKey: "",
        async fetch(input, init) {
          const request = new Request(input, init);
          try {
            const path = new URL(request.url).pathname;
            if (request.method !== "POST" || !path.endsWith("/chat/completions")) {
              throw Object.assign(
                new Error("chatgpt-web: " + request.method + " " + path + " is not served by this provider"),
                { status: 404 },
              );
            }
            const cred = credOf(await getAuth());
            if (!cred) throw expired();

            const body = await request.json();
            const model = stripModel(body?.model);
            if (!modelRows()[model]) {
              throw Object.assign(new Error("chatgpt-web: no such model: " + (model || "(none)")), { status: 404 });
            }
            if (!Array.isArray(body?.messages) || body.messages.length === 0) {
              throw Object.assign(new Error("chatgpt-web: the request named no messages"), { status: 400 });
            }

            const toolsActive = hasToolsActive(body?.tools, body?.tool_choice);
            const outboundMessages = toolsActive
              ? [{ role: "system", content: toolsToSystemPrompt(body.tools) }, ...body.messages]
              : body.messages;

            // 方案2 (m20019): drive the already-logged-in ChatGPT web page via CDP DOM,
            // avoiding the reverse-engineered sentinel/turnstile protocol that breaks when
            // upstream changes. Opt out with MAGPIE_NEST_CHATGPT_PROTOCOL=1.
            if (process.env.MAGPIE_NEST_CHATGPT_PROTOCOL !== "1") {
              return await chatViaChatgptPage({ body: { ...body, messages: outboundMessages }, model, signal: request.signal });
            }

            return await webRiskGuard.run(
              { key: accountKeyOf(ID, cred.accessToken || cred.cookie), signal: request.signal, label: NAME },
              async () => {
                const deviceId = deviceIdOf(cred);
                const sessionId = cred.sessionId || randomUUID();
                const traceId = randomUUID();
                const headers = headersOf(cred, deviceId, sessionId, traceId);

                const ready = await handshake({
                  base: BASE,
                  token: cred.accessToken,
                  headers,
                  userAgent: cred.userAgent || FALLBACK_UA,
                  fetcher: fetchViaProxy,
                  ...(request.signal ? { signal: request.signal } : {}),
                });

                let convPath = cred.accessToken ? "/backend-api/conversation" : "/backend-anon/conversation";
                const extraConduitHeaders = {};
                if (cred.accessToken && process.env.MAGPIE_NEST_CHATGPT_PREPARE === "1") {
                  const prep = await prepareConduit({
                    base: BASE,
                    headers,
                    model,
                    timezone: cred.timezone,
                    signal: request.signal,
                  });
                  if (prep.useFEndpoint) {
                    convPath = "/backend-api/f/conversation";
                    if (prep.conduitToken) extraConduitHeaders["X-Conduit-Token"] = prep.conduitToken;
                  }
                }

                const convPayload = JSON.stringify(conversationPayload(outboundMessages, model, cred));
                const convHeaders = { ...headers, ...sentinelHeaders(ready), ...extraConduitHeaders, accept: "text/event-stream" };

                let upstream;
                if (process.env.MAGPIE_NEST_CHATGPT_PAGEFETCH === "1") {
                  upstream = body.stream === true
                    ? await pageStream({
                        channelId: ID,
                        providerId: ID,
                        targetDomains: ["chatgpt.com", "openai.com"],
                        loginUrl: BASE + "/",
                        tokenKeys: [],
                        url: BASE + convPath,
                        body: convPayload,
                        headers: convHeaders,
                        timeoutMs: 180000,
                        signal: request.signal,
                      })
                    : await pageRequest({
                        channelId: ID,
                        providerId: ID,
                        targetDomains: ["chatgpt.com", "openai.com"],
                        loginUrl: BASE + "/",
                        tokenKeys: [],
                        url: BASE + convPath,
                        body: convPayload,
                        headers: convHeaders,
                        timeoutMs: 180000,
                      }).then(
                        (page) =>
                          new Response(page.text, {
                            status: page.status || 200,
                            headers: { "content-type": page.contentType || "text/event-stream" },
                          }),
                      );
                } else {
                  upstream = await fetchViaProxy(BASE + convPath, {
                    method: "POST",
                    headers: convHeaders,
                    body: convPayload,
                    ...(request.signal ? { signal: request.signal } : {}),
                  });
                }

                if (!upstream.ok) {
                  const text = await upstream.text().catch(() => "");
                  const out = new Headers(upstream.headers);
                  out.delete("content-length");
                  out.delete("content-encoding");
                  if (upstream.status === 401) out.set("x-magpie-sign-in", "expired");
                  return new Response(text, { status: upstream.status, headers: out });
                }

                if (body.stream === true) {
                  const stream = wrapStreamWithToolBridge(project(upstream, model), { model, hasTools: toolsActive });
                  return new Response(stream, {
                    status: 200,
                    headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" },
                  });
                }

                const state = newState();
                for await (const payload of payloadsOf(upstream)) {
                  foldEvent(state, payload);
                  if (state.error) break;
                }
                return Response.json(applyToolsToCompletion(completionBody(state, model), toolsActive));
              },
            );
          } catch (error) {
            return errorResponse(error);
          }
        },
      };
    },
  },
});
