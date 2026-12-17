// v8 Phase 2 专项验收测试：
//   1. 双门限 VAD 切句器（preRoll 不吞首字、dispatchSilenceMs 提前转写 + silenceMs 长语音不断句续接、maxUtteranceMs 自动分段、静音拦截）；
//   2. 44 字节纯手写 WAV 编码与 OpenAI 兼容转写 API 客户端；
//   3. Windows 原生流式 SAPI 控制器（mock 子进程验证 ready / partial / final / stop 资源释放）；
//   4. 统一 VoiceService 协调器（voiceMode="off" 彻底关闭拒绝采音、auto 降级、300ms 误触过滤、长语音流式会话）；
//   5. pageservice HTTP 路由（/pet/mic-worklet.js、/api/voice/status、/api/voice/transcribe、/api/voice/stream、/api/voice/stop）与设置清洗。
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const {
  DualThresholdSegmenter,
  UtterancePacker,
  SAMPLE_RATE,
  encodeBase64Pcm16,
  decodeBase64Pcm16,
  encodeWav,
  joinSpeech,
  rmsDb,
} = await import("../lib/voice/segmenter.mjs");
const { TranscriptionApi } = await import("../lib/voice/transcription-api.mjs");
const { SapiRecognizer } = await import("../lib/voice/sapi-recognizer.mjs");
const { createVoiceService } = await import("../lib/voice/index.mjs");
const { createPageService } = await import("../lib/pageservice.mjs");
const { DEFAULTS, PET_VOICE_MODES, PET_STT_ENGINES, resetSettingsCache, sanitize } = await import("../lib/settings.mjs");

function makeTonePcm(ms, amplitude = 8000, freqHz = 440) {
  const count = Math.round((SAMPLE_RATE * ms) / 1000);
  const out = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = Math.round(Math.sin((2 * Math.PI * freqHz * i) / SAMPLE_RATE) * amplitude);
  }
  return out;
}

function makeSilencePcm(ms) {
  return new Int16Array(Math.round((SAMPLE_RATE * ms) / 1000));
}

function withTempEnv(fn) {
  return async () => {
    const home = mkdtempSync(join(tmpdir(), "mh-v8-p2-"));
    const keys = [
      "MAGPIE_AGENTS_HOME",
      "MAGPIE_HUD_SETTINGS",
      "MAGPIE_HUD_DESKTOP",
      "MAGPIE_HUD_OFFLINE",
      "MAGPIE_HUD_INTEL_OFFLINE",
    ];
    const saved = {};
    for (const k of keys) saved[k] = process.env[k];
    process.env.MAGPIE_AGENTS_HOME = home;
    process.env.MAGPIE_HUD_DESKTOP = "0";
    process.env.MAGPIE_HUD_OFFLINE = "1";
    process.env.MAGPIE_HUD_INTEL_OFFLINE = "1";
    delete process.env.MAGPIE_HUD_SETTINGS;
    resetSettingsCache();
    try {
      await fn(home);
    } finally {
      resetSettingsCache();
      for (const k of keys) {
        if (saved[k] == null) delete process.env[k];
        else process.env[k] = saved[k];
      }
      rmSync(home, { recursive: true, force: true });
    }
  };
}

test("DualThresholdSegmenter preserves preRoll, supports two-stage silence for continuous speech, and force-splits long utterances", () => {
  const seg = new DualThresholdSegmenter({
    thresholdDb: -38,
    minSpeechMs: 120,
    dispatchSilenceMs: 400,
    silenceMs: 1200,
    maxUtteranceMs: 2000,
    preRollMs: 200,
    minUtteranceMs: 240,
  });
  const packer = new UtterancePacker({ minChars: 1 });

  // 1. 开口前 200ms 静音（进 preRoll）+ 500ms 说话 + 420ms 短停顿 → 提前切出第一段，但 settleRemainingMs > 0 不断句
  assert.equal(seg.push(makeSilencePcm(200)).length, 0);
  assert.equal(seg.push(makeTonePcm(500)).length, 0);
  assert.equal(seg.active, true);
  const firstCut = seg.push(makeSilencePcm(420));
  assert.equal(firstCut.length, 1, "跨过短静音门限应提前切出一段送转写");
  assert.ok(firstCut[0].durationMs >= 500 + 200, "应包含 preRoll 不吞首字");
  assert.ok(seg.settleRemainingMs > 0, "未达长静音门限时 settleRemainingMs 应大于 0");

  packer.addText("帮我看看");
  assert.equal(packer.tryEmit(seg), null, "自然气口停顿期间不应提前发车断句");

  // 2. 人接着说第二半句 + 1300ms 长静音 → 合并为一句完整长语音吐出
  assert.equal(seg.push(makeTonePcm(500)).length, 0);
  const secondCut = seg.push(makeSilencePcm(1300));
  assert.equal(secondCut.length, 1);
  packer.addText("Claude 的额度还剩多少");
  const merged = packer.tryEmit(seg);
  assert.equal(merged, "帮我看看Claude 的额度还剩多少");

  // 3. 超长连续口述（2200ms > maxUtteranceMs=2000ms）应自动强切并继续保持 active 聆听
  const forced = seg.push(makeTonePcm(2200));
  assert.ok(forced.some((u) => u.forced === true), "超长口述应触发 forced 自动分段");
  assert.equal(seg.active, true, "强切后应保持聆听状态继续收音");
  seg.flush();

  // 4. 拼接中英文规则
  assert.equal(joinSpeech(["hello", "world"]), "hello world");
  assert.equal(joinSpeech(["打开", "Codex"]), "打开Codex");
  assert.ok(rmsDb(makeTonePcm(20)) > -20);
  assert.equal(rmsDb(makeSilencePcm(20)), -100);
});

test("encodeWav writes valid 44-byte PCM16 header and TranscriptionApi posts multipart WAV cleanly", async () => {
  const pcm = makeTonePcm(500);
  const b64 = encodeBase64Pcm16(pcm);
  const decoded = decodeBase64Pcm16(b64);
  assert.equal(decoded.length, pcm.length);
  assert.equal(decoded[10], pcm[10]);

  const wav = encodeWav(pcm);
  assert.equal(wav.byteLength, 44 + pcm.length * 2);
  assert.equal(Buffer.from(wav.subarray(0, 4)).toString("ascii"), "RIFF");
  assert.equal(Buffer.from(wav.subarray(8, 12)).toString("ascii"), "WAVE");
  assert.equal(Buffer.from(wav.subarray(36, 40)).toString("ascii"), "data");

  let captured = null;
  const apiClient = new TranscriptionApi({
    config: () => ({ baseUrl: "https://api.example.com/v1", model: "whisper-1", apiKey: "sk-test" }),
    language: () => "zh",
    fetchImpl: async (url, init) => {
      captured = { url, headers: init.headers, body: init.body };
      return new Response(JSON.stringify({ text: "检查今天的额度" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const res = await apiClient.transcribe(pcm);
  assert.equal(res.ok, true);
  assert.equal(res.engine, "api");
  assert.equal(res.text, "检查今天的额度");
  assert.equal(captured.url, "https://api.example.com/v1/audio/transcriptions");
  assert.equal(captured.headers.Authorization, "Bearer sk-test");
  assert.equal(captured.body.get("model"), "whisper-1");
  assert.equal(captured.body.get("language"), "zh");
});

test("SapiRecognizer streams partial & final transcripts and tears down child process on stop()", async () => {
  let killed = false;
  const fakeSpawn = () => {
    const child = new EventEmitter();
    child.pid = 42424;
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {
      killed = true;
      child.emit("exit", 0);
    };
    let buf = "";
    let curId = "1";
    child.stdin.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      const lines = buf.split("\n");
      buf = lines.pop() || "";
      for (const line of lines) {
        if (line.startsWith("B ")) {
          curId = line.slice(2).trim();
        } else if (line.startsWith("A ")) {
          child.stdout.write(`${JSON.stringify({ id: Number(curId), partial: "打开" })}\n`);
        } else if (line.trim() === "E") {
          child.stdout.write(`${JSON.stringify({ id: Number(curId), text: "打开终端" })}\n`);
        }
      }
    });
    queueMicrotask(() => {
      child.stdout.write('{"ready":true,"culture":"zh-CN","name":"Microsoft Speech Recognizer 8.0"}\n');
    });
    return child;
  };

  const sapi = new SapiRecognizer({
    platform: "win32",
    language: () => "zh",
    spawnImpl: fakeSpawn,
  });

  const partials = [];
  const res = await sapi.transcribe(makeTonePcm(400), { onPartial: (t) => partials.push(t) });
  assert.equal(res.ok, true);
  assert.equal(res.engine, "sapi");
  assert.equal(res.text, "打开终端");
  assert.ok(partials.includes("打开"), "应实时收到流式 partial 文本");
  assert.equal(sapi.state().phase, "running");

  await sapi.stop();
  assert.equal(killed, true, "stop() 必须终止 SAPI 守护子进程");
  assert.equal(sapi.state().phase, "stopped");
});

test("createVoiceService enforces voiceMode=off kill switch, filters <300ms accidental taps, and falls back from API to SAPI", async () => {
  let currentSettings = sanitize({
    pet: { voiceMode: "off", sttEngine: "auto", sttApiBaseUrl: "https://api.example.com/v1" },
  });
  let sapiStopped = 0;

  const mockSapi = {
    supported: true,
    ready: true,
    state: () => ({ engine: "sapi", supported: true, phase: "running", detail: null }),
    start: async () => {},
    stop: async () => { sapiStopped++; },
    sentence: () => null,
    transcribe: async () => ({ ok: true, text: "离线识别兜底成功", ms: 40, engine: "sapi", error: null }),
  };
  const mockApi = {
    state: () => ({ engine: "api", configured: true, url: "https://api.example.com/v1/audio/transcriptions", model: "whisper-1", detail: null }),
    transcribe: async () => ({ ok: false, text: "", ms: 10, engine: "api", error: "network down" }),
  };

  const svc = createVoiceService({
    readSettings: () => currentSettings,
    sapi: mockSapi,
    apiClient: mockApi,
  });

  // 1. voiceMode = "off" 彻底拒绝采音与流式会话
  assert.equal(svc.status().enabled, false);
  const offRes = await svc.handleTranscribe({ pcmBase64: encodeBase64Pcm16(makeTonePcm(600)) });
  assert.equal(offRes.ok, false);
  assert.equal(offRes.reason, "voice-disabled");
  const offStream = await svc.handleStream({ action: "begin", mode: "continuous" });
  assert.equal(offStream.ok, false);
  assert.equal(offStream.reason, "voice-disabled");
  assert.ok(sapiStopped >= 1);

  // 2. 切回 ptt 模式：短于 300ms 按误触丢弃
  currentSettings = sanitize({ pet: { voiceMode: "ptt", sttEngine: "auto", sttApiBaseUrl: "https://api.example.com/v1" } });
  const shortRes = await svc.handleTranscribe({ pcmBase64: encodeBase64Pcm16(makeTonePcm(120)) });
  assert.equal(shortRes.ok, false);
  assert.equal(shortRes.reason, "too-short");

  // 3. 正常音频在 auto 模式下 API 失败自动降级到 Windows 离线 SAPI
  const fbRes = await svc.handleTranscribe({ pcmBase64: encodeBase64Pcm16(makeTonePcm(600)) });
  assert.equal(fbRes.ok, true);
  assert.equal(fbRes.engine, "sapi");
  assert.equal(fbRes.fallbackFrom, "api");
  assert.equal(fbRes.text, "离线识别兜底成功");

  // 4. 长语音流式 begin -> chunk -> flush 端到端产出句子
  currentSettings = sanitize({ pet: { voiceMode: "continuous", sttEngine: "sapi", vadSilenceMs: 800 } });
  const begin = await svc.handleStream({ action: "begin", mode: "continuous" });
  assert.equal(begin.ok, true);
  assert.ok(begin.sessionId);
  await svc.handleStream({
    action: "chunk",
    sessionId: begin.sessionId,
    mode: "continuous",
    pcmBase64: encodeBase64Pcm16(makeTonePcm(500)),
  });
  const flushed = await svc.handleStream({ action: "flush", sessionId: begin.sessionId, mode: "continuous" });
  assert.equal(flushed.ok, true);
  assert.deepEqual(flushed.utterances, ["离线识别兜底成功"]);
});

test("settings sanitize & pageservice voice HTTP routes work end-to-end", withTempEnv(async () => {
  assert.deepEqual(PET_VOICE_MODES, ["off", "ptt", "continuous", "hybrid"]);
  assert.deepEqual(PET_STT_ENGINES, ["auto", "sapi", "api"]);

  const clean = sanitize({
    pet: {
      voiceMode: "hybrid",
      voiceBargeIn: false,
      sttEngine: "api",
      sttLanguage: "en",
      sttApiBaseUrl: "http://127.0.0.1:8000/v1",
      sttApiModel: "whisper-large-v3",
      vadThresholdDb: -99,
      vadSilenceMs: 99999,
    },
    hotkeys: {
      enabled: true,
      voice: "LeftAlt*2",
      toggleHud: "Ctrl+Shift+H",
      summonPet: "F9",
    },
  });
  assert.equal(clean.pet.voiceMode, "hybrid");
  assert.equal(clean.pet.voiceBargeIn, false);
  assert.equal(clean.pet.sttEngine, "api");
  assert.equal(clean.pet.sttLanguage, "en");
  assert.equal(clean.pet.vadThresholdDb, -60, "dB 下限应夹紧到 -60");
  assert.equal(clean.pet.vadSilenceMs, 4000, "静音窗上限应夹紧到 4000ms");
  assert.equal(clean.hotkeys.voice, "LeftAlt*2");
  assert.equal(clean.hotkeys.toggleHud, "Ctrl+Shift+H");
  assert.equal(clean.hotkeys.summonPet, "F9");
  assert.equal(DEFAULTS.pet.voiceMode, "ptt");
  assert.equal(DEFAULTS.hotkeys.voice, "RightAlt");

  const svc = createPageService({ port: 0, engine: null });
  const port = await svc.start();
  try {
    const base = `http://127.0.0.1:${port}`;
    // 1. AudioWorklet 静态文件白名单放行
    const workletRes = await fetch(`${base}/pet/mic-worklet.js`);
    assert.equal(workletRes.status, 200);
    const workletSrc = await workletRes.text();
    assert.ok(workletSrc.includes("registerProcessor"));

    // 2. GET /api/voice/status
    const stRes = await fetch(`${base}/api/voice/status`);
    assert.equal(stRes.status, 200);
    const st = await stRes.json();
    assert.equal(st.ok, true);
    assert.equal(st.mode, "ptt");
    assert.ok(st.hotkeys && st.hotkeys.voice === "RightAlt");

    // 3. POST /api/settings 切为 voiceMode="off" 后，/api/voice/transcribe 返回 409
    const saveOff = await fetch(`${base}/api/settings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pet: { voiceMode: "off" } }),
    });
    assert.equal(saveOff.status, 200);
    const offTx = await fetch(`${base}/api/voice/transcribe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ pcmBase64: encodeBase64Pcm16(makeTonePcm(500)) }),
    });
    assert.equal(offTx.status, 409);
    const offBody = await offTx.json();
    assert.equal(offBody.reason, "voice-disabled");

    // 4. POST /api/voice/stop 正常返回
    const stopRes = await fetch(`${base}/api/voice/stop`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hard: true }),
    });
    assert.equal(stopRes.status, 200);
    const stopBody = await stopRes.json();
    assert.equal(stopBody.ok, true);
    assert.equal(stopBody.stopped, true);
  } finally {
    await svc.stop();
  }
}));
