// Windows 原生流式语音识别控制器（零外部依赖，100% 离线可用）
// 托管单个常驻 powershell.exe (sapi-worker.ps1)，支持流式边说边出字（partial）与整句识别（transcribe）。
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { resolvePluginAssetRoot } from "../asset-root.mjs";
import { encodeBase64Pcm16 } from "./segmenter.mjs";

const VOICE_HERE = dirname(fileURLToPath(import.meta.url));
function resolveSapiScriptFile() {
  const direct = join(VOICE_HERE, "sapi-worker.ps1");
  if (existsSync(direct)) return direct;
  const assetRoot = resolvePluginAssetRoot(join(VOICE_HERE, "..", ".."));
  return join(assetRoot, "lib", "voice", "sapi-worker.ps1");
}
const READY_TIMEOUT_MS = 25_000;
const CHUNK_SAMPLES = 1600; // 100ms @ 16kHz

function powershellExe() {
  const root = process.env.SystemRoot || process.env.windir || "C:\\Windows";
  return join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

function fatalMessage(code, language) {
  if (code === "system-speech") return "当前系统无法加载 System.Speech 组件，可在设置中改用 OpenAI 兼容转写 API";
  if (code === "no-recognizer") return `Windows 未安装「${language}」语音识别语言包，可在系统设置添加语音或配置转写 API`;
  return String(code || "系统语音识别启动失败");
}

export class SapiRecognizer {
  constructor(opts = {}) {
    this.opts = {
      language: opts.language ?? (() => "zh"),
      culture: opts.culture ?? (() => ""),
      timeoutMs: opts.timeoutMs ?? (() => 20_000),
      platform: opts.platform ?? process.platform,
      spawnImpl: opts.spawnImpl ?? spawn,
      readyTimeoutMs: opts.readyTimeoutMs ?? READY_TIMEOUT_MS,
    };
    this.child = null;
    this.phase = "stopped"; // stopped | starting | running | error
    this.detail = null;
    this.culture = "";
    this.name = "";
    this.languageKey = "";
    this.starting = null;
    this.generation = 0;
    this.cancelStart = null;
    this.open = new Map();
    this.nextId = 1;
  }

  get supported() {
    return this.opts.platform === "win32";
  }

  _wantedKey() {
    return `${this.opts.language() || "auto"}|${this.opts.culture?.() || ""}`;
  }

  state() {
    return {
      engine: "sapi",
      supported: this.supported,
      phase: this.phase,
      culture: this.culture,
      name: this.name,
      pid: this.child?.pid ?? null,
      detail: this.detail,
    };
  }

  get ready() {
    return this.phase === "running" && this.languageKey === this._wantedKey() && Boolean(this.child?.stdin?.writable);
  }

  start() {
    if (this.ready) return Promise.resolve();
    this.starting ??= this._doStart().finally(() => {
      this.starting = null;
    });
    return this.starting;
  }

  async _doStart() {
    const gen = this.generation;
    if (this.ready) return;
    if (this.child) await this.stop();
    if (gen !== this.generation) return;

    if (!this.supported) {
      this.phase = "error";
      this.detail = "Windows 原生离线语音识别仅支持 Windows，请配置 OpenAI 兼容转写 API";
      return;
    }

    const language = this.opts.language() || "auto";
    const culture = this.opts.culture?.() || "";
    this.languageKey = this._wantedKey();
    this.phase = "starting";
    this.detail = null;

    let encoded;
    try {
      encoded = Buffer.from(readFileSync(resolveSapiScriptFile(), "utf8"), "utf16le").toString("base64");
    } catch (err) {
      this.phase = "error";
      this.detail = `读取 SAPI 脚本失败：${err?.message || err}`;
      return;
    }

    let child;
    try {
      child = this.opts.spawnImpl(
        powershellExe(),
        ["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
        {
          windowsHide: true,
          stdio: ["pipe", "pipe", "pipe"],
          env: {
            ...process.env,
            MAGPIE_ASR_LANGUAGE: language,
            MAGPIE_ASR_CULTURE: culture,
            MAGPIE_ASR_TIMEOUT_MS: String(this.opts.timeoutMs()),
          },
        },
      );
    } catch (err) {
      this.phase = "error";
      this.detail = `启动 Windows 语音进程失败：${err?.message || err}`;
      return;
    }

    this.child = child;
    child.stdin?.on("error", () => {});
    child.stderr?.on("data", () => {});

    let resolveReady = () => {};
    const readyPromise = new Promise((r) => {
      resolveReady = r;
    });
    this.cancelStart = () => resolveReady(false);

    if (child.stdout) {
      const rl = createInterface({ input: child.stdout });
      rl.on("line", (line) => {
        if (this.child !== child) return;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          return;
        }
        if (msg.ready) {
          this.culture = typeof msg.culture === "string" ? msg.culture : "";
          this.name = typeof msg.name === "string" ? msg.name : "";
          this.phase = "running";
          this.detail = null;
          resolveReady(true);
        } else if (typeof msg.fatal === "string") {
          this.phase = "error";
          this.detail = fatalMessage(msg.fatal, language);
          resolveReady(false);
        } else {
          this._handleMessage(msg);
        }
      });
    }

    child.on("error", (err) => {
      resolveReady(false);
      if (this.child !== child) return;
      this.phase = "error";
      this.detail = String(err?.message || err);
    });

    child.on("exit", (code) => {
      resolveReady(false);
      if (this.child !== child) return;
      this.child = null;
      this._failAll("Windows 语音识别进程已退出");
      if (this.phase !== "stopped" && this.phase !== "error") {
        this.phase = "error";
        this.detail = `语音识别进程异常退出（code ${code ?? "null"}）`;
      }
    });

    const timer = setTimeout(() => resolveReady(false), this.opts.readyTimeoutMs);
    timer.unref?.();
    const ok = await readyPromise;
    clearTimeout(timer);
    if (this.child === child) this.cancelStart = null;
    if (!ok && this.child === child) {
      const detail = this.phase === "error" ? this.detail : "Windows 语音识别引擎启动超时";
      await this._killChild();
      if (gen !== this.generation) return;
      this.phase = "error";
      this.detail = detail;
    }
  }

  _handleMessage(msg) {
    const id = Number(msg?.id);
    const entry = this.open.get(id);
    if (!entry) return;
    if (typeof msg.partial === "string") {
      entry.onPartial?.(msg.partial);
      return;
    }
    this.open.delete(id);
    if (entry.timer) clearTimeout(entry.timer);
    const ms = entry.endedAt ? Math.max(0, Date.now() - entry.endedAt) : 0;
    if (typeof msg.error === "string") {
      entry.resolve({ ok: false, text: "", ms, engine: "sapi", error: msg.error });
    } else {
      entry.resolve({ ok: true, text: String(msg.text || "").trim(), ms, engine: "sapi", error: null });
    }
  }

  _failAll(error) {
    for (const entry of this.open.values()) {
      if (entry.timer) clearTimeout(entry.timer);
      entry.resolve({ ok: false, text: "", ms: 0, engine: "sapi", error });
    }
    this.open.clear();
  }

  async _killChild() {
    const child = this.child;
    this.child = null;
    this._failAll("语音识别已停止");
    if (!child) return;
    try { child.stdin?.end(); } catch { /* ignore */ }
    try { child.kill(); } catch { /* ignore */ }
  }

  async stop() {
    this.generation++;
    this.cancelStart?.();
    this.cancelStart = null;
    this.phase = "stopped";
    this.detail = null;
    await this._killChild();
  }

  /** 开启流式单句识别，返回 { write(pcm16), end() }；引擎未就绪时返回 null。 */
  sentence(onPartial = () => {}) {
    if (!this.ready) return null;
    const stdin = this.child.stdin;
    const id = this.nextId++;
    let entry;
    const done = new Promise((resolve) => {
      entry = { onPartial, resolve, endedAt: 0, timer: null };
      this.open.set(id, entry);
    });
    let ended = false;
    try {
      stdin.write(`B ${id}\n`);
    } catch (err) {
      this.open.delete(id);
      return null;
    }
    return {
      write: (pcm) => {
        if (ended || !pcm || pcm.length === 0 || !stdin.writable) return;
        for (let at = 0; at < pcm.length; at += CHUNK_SAMPLES) {
          const slice = pcm.subarray(at, Math.min(pcm.length, at + CHUNK_SAMPLES));
          try {
            stdin.write(`A ${encodeBase64Pcm16(slice)}\n`);
          } catch { /* ignore */ }
        }
      },
      end: () => {
        if (ended) return done;
        ended = true;
        entry.endedAt = Date.now();
        const timeoutMs = Math.max(2000, Number(this.opts.timeoutMs()) || 20_000);
        entry.timer = setTimeout(() => {
          if (!this.open.has(id)) return;
          this.open.delete(id);
          entry.resolve({ ok: false, text: "", ms: Date.now() - entry.endedAt, engine: "sapi", error: "识别超时" });
        }, timeoutMs + 1500);
        entry.timer.unref?.();
        try {
          if (stdin.writable) stdin.write("E\n");
        } catch { /* ignore */ }
        return done;
      },
    };
  }

  /** 一次性转写整段 16kHz PCM16。 */
  async transcribe(pcm, { onPartial } = {}) {
    if (!this.ready) {
      await this.start();
    }
    if (!this.ready) {
      return { ok: false, text: "", ms: 0, engine: "sapi", error: this.detail || "Windows 语音引擎未就绪" };
    }
    const sent = this.sentence(onPartial);
    if (!sent) {
      return { ok: false, text: "", ms: 0, engine: "sapi", error: "无法创建流式识别会话" };
    }
    sent.write(pcm);
    return sent.end();
  }
}
