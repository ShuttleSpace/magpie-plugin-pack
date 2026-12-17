// OpenAI 兼容语音转写接口客户端（零外部依赖，使用 Node 22 内置 fetch + FormData + 44B WAV）
// 支持本地 Whisper / FunASR / Groq / OpenAI / 硅基流动等任意 /audio/transcriptions 端点。
import { encodeWav } from "./segmenter.mjs";

const BODY_MAX = 280;

function endpointOf(baseUrl) {
  const clean = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!clean) return "";
  if (/\/audio\/transcriptions$/i.test(clean)) return clean;
  return `${clean}/audio/transcriptions`;
}

function validateUrl(baseUrl) {
  const clean = String(baseUrl || "").trim();
  if (!clean) return "未配置语音转写 API 地址";
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    return `转写 API 地址无效：${clean}`;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return `不支持的协议：${parsed.protocol}`;
  }
  return null;
}

export class TranscriptionApi {
  constructor(opts = {}) {
    this.opts = {
      config: opts.config ?? (() => ({ baseUrl: "", model: "whisper-1", apiKey: "" })),
      language: opts.language ?? (() => "zh"),
      timeoutMs: opts.timeoutMs ?? (() => 25_000),
      fetchImpl: opts.fetchImpl ?? fetch,
    };
    this.lastError = null;
  }

  state() {
    const cfg = this.opts.config() || {};
    const url = endpointOf(cfg.baseUrl);
    const problem = validateUrl(cfg.baseUrl);
    return {
      engine: "api",
      configured: !problem,
      url,
      model: String(cfg.model || "whisper-1").trim() || "whisper-1",
      detail: problem || this.lastError,
    };
  }

  async transcribe(pcm) {
    const started = Date.now();
    const cfg = this.opts.config() || {};
    const problem = validateUrl(cfg.baseUrl);
    if (problem) {
      this.lastError = problem;
      return { ok: false, text: "", ms: 0, engine: "api", error: problem };
    }
    const url = endpointOf(cfg.baseUrl);
    const model = String(cfg.model || "whisper-1").trim() || "whisper-1";
    const apiKey = String(cfg.apiKey || "").trim();
    const lang = String(this.opts.language() || "").trim().toLowerCase();
    const timeoutMs = Math.max(3000, Number(this.opts.timeoutMs()) || 25_000);

    const wav = encodeWav(pcm);
    const form = new FormData();
    form.append("file", new Blob([wav], { type: "audio/wav" }), "speech.wav");
    form.append("model", model);
    if (/^[a-z]{2}$/.test(lang)) form.append("language", lang);
    form.append("response_format", "json");

    try {
      const res = await this.opts.fetchImpl(url, {
        method: "POST",
        headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : {},
        body: form,
        signal: AbortSignal.timeout(timeoutMs),
      });
      const body = await res.text();
      let json = null;
      try { json = JSON.parse(body); } catch { /* plain text */ }
      if (res.ok) {
        const text = typeof json?.text === "string" ? json.text.trim() : (typeof body === "string" && !json ? body.trim() : "");
        this.lastError = null;
        return { ok: true, text, ms: Date.now() - started, engine: "api", error: null };
      }
      const errMsg = json?.error?.message || body.trim().slice(0, BODY_MAX) || `HTTP ${res.status}`;
      this.lastError = `转写接口返回 ${res.status}：${errMsg}`;
      return { ok: false, text: "", ms: Date.now() - started, engine: "api", error: this.lastError };
    } catch (err) {
      const msg = err?.name === "TimeoutError"
        ? `转写接口超时（${timeoutMs}ms）`
        : `转写接口请求失败：${err?.cause?.message || err?.message || err}`;
      this.lastError = msg;
      return { ok: false, text: "", ms: Date.now() - started, engine: "api", error: msg };
    }
  }
}
