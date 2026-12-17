// 鹊楼 HUD v8 统一语音协调器（零外部依赖）：
//   - 双引擎：Windows 原生离线流式 SAPI + OpenAI 兼容转写 API（支持自动降级）
//   - 双门限 VAD 长语音流式会话（支持边说边出字、自然停顿续接不断句、超长自动分段）
//   - 彻底关闭开关（voiceMode === "off" 时立即拒绝采集、销毁全部会话并停止 SAPI 守护进程）
import { randomUUID } from "node:crypto";
import { readSettings } from "../settings.mjs";
import {
  DEFAULT_VAD_CONFIG,
  DualThresholdSegmenter,
  MIN_RECORD_MS,
  SAMPLE_RATE,
  SILENT_BELOW_DB,
  UtterancePacker,
  concatPcm16,
  decodeBase64Pcm16,
  peakDb,
} from "./segmenter.mjs";
import { SapiRecognizer } from "./sapi-recognizer.mjs";
import { TranscriptionApi } from "./transcription-api.mjs";

const SESSION_IDLE_TTL_MS = 120_000;

export function createVoiceService(opts = {}) {
  const getSettings = opts.readSettings ?? readSettings;
  const petCfg = () => getSettings()?.pet ?? {};

  const sapi = opts.sapi ?? new SapiRecognizer({
    language: () => petCfg().sttLanguage || "zh",
    timeoutMs: () => 20_000,
    ...(opts.sapiOptions || {}),
  });

  const apiClient = opts.apiClient ?? new TranscriptionApi({
    config: () => {
      const p = petCfg();
      return {
        baseUrl: p.sttApiBaseUrl || "",
        model: p.sttApiModel || "whisper-1",
        apiKey: p.sttApiKey || "",
      };
    },
    language: () => petCfg().sttLanguage || "zh",
    ...(opts.apiOptions || {}),
  });

  const sessions = new Map(); // id -> session

  function resolveEffectiveMode() {
    const p = petCfg();
    if (p.voiceMode === "off") return "off";
    return p.voiceMode || "ptt";
  }

  function isVoiceDisabled() {
    return resolveEffectiveMode() === "off";
  }

  function resolveEngineChoice(override) {
    const want = override || petCfg().sttEngine || "auto";
    if (want === "api") return "api";
    if (want === "sapi") return "sapi";
    // auto：配置了转写 API 地址则优先 API，否则在 Windows 上默认离线 SAPI
    if (apiClient.state().configured) return "api";
    if (sapi.supported) return "sapi";
    return "api";
  }

  async function transcribePcm(pcm, { engineOverride = null, onPartial = null } = {}) {
    if (isVoiceDisabled()) {
      return { ok: false, text: "", engine: "off", reason: "voice-disabled", error: "语音模式已关闭" };
    }
    const durMs = Math.round((pcm.length / SAMPLE_RATE) * 1000);
    if (durMs < MIN_RECORD_MS) {
      return { ok: false, text: "", engine: "none", reason: "too-short", error: "按键时间太短，已忽略误触" };
    }
    if (peakDb(pcm) < SILENT_BELOW_DB) {
      return { ok: false, text: "", engine: "none", reason: "silent", error: "未检测到清晰人声，请靠近麦克风重试" };
    }

    const choice = resolveEngineChoice(engineOverride);
    if (choice === "api") {
      const res = await apiClient.transcribe(pcm);
      if (res.ok) return res;
      // auto 模式下 API 失败自动降级到 Windows 离线 SAPI
      if (!engineOverride && (petCfg().sttEngine || "auto") === "auto" && sapi.supported) {
        const fb = await sapi.transcribe(pcm, { onPartial });
        if (fb.ok) return { ...fb, fallbackFrom: "api" };
      }
      return { ...res, reason: "api-error" };
    }

    const res = await sapi.transcribe(pcm, { onPartial });
    if (res.ok) return res;
    if (!engineOverride && (petCfg().sttEngine || "auto") === "auto" && apiClient.state().configured) {
      const fb = await apiClient.transcribe(pcm);
      if (fb.ok) return { ...fb, fallbackFrom: "sapi" };
    }
    return { ...res, reason: "sapi-error" };
  }

  function cleanupExpiredSessions() {
    const now = Date.now();
    for (const [id, sess] of sessions.entries()) {
      if (now - sess.lastTouchAt > SESSION_IDLE_TTL_MS) {
        try { sess.activeSentence?.end?.(); } catch { /* ignore */ }
        sessions.delete(id);
      }
    }
  }

  function makeSapiSink(sess) {
    return {
      begin: (frames) => {
        if (resolveEngineChoice(sess.engineOverride) !== "sapi") return;
        const sent = sapi.sentence((partial) => {
          sess.livePartial = partial;
        });
        if (!sent) return;
        sess.activeSentence = sent;
        if (frames?.length) sent.write(concatPcm16(frames));
      },
      frame: (frame) => {
        sess.activeSentence?.write?.(frame);
      },
      end: (kept) => {
        const sent = sess.activeSentence;
        sess.activeSentence = null;
        if (!sent) return undefined;
        const p = sent.end();
        return kept ? p : undefined;
      },
    };
  }

  function ensureStreamSession(sessionId, { mode = "continuous", engineOverride = null } = {}) {
    cleanupExpiredSessions();
    if (sessionId && sessions.has(sessionId)) {
      const existing = sessions.get(sessionId);
      existing.lastTouchAt = Date.now();
      return existing;
    }
    const p = petCfg();
    const id = sessionId || `vs_${randomUUID().slice(0, 10)}`;
    const seg = new DualThresholdSegmenter({
      thresholdDb: Number.isFinite(Number(p.vadThresholdDb)) ? Number(p.vadThresholdDb) : DEFAULT_VAD_CONFIG.thresholdDb,
      silenceMs: Number.isFinite(Number(p.vadSilenceMs)) ? Number(p.vadSilenceMs) : DEFAULT_VAD_CONFIG.silenceMs,
    });
    const sess = {
      id,
      mode,
      engineOverride,
      seg,
      packer: new UtterancePacker({ minChars: 1 }),
      pttChunks: [],
      livePartial: "",
      activeSentence: null,
      inFlight: [],
      readyUtterances: [],
      lastError: null,
      lastTouchAt: Date.now(),
    };
    seg.setSink(makeSapiSink(sess));
    sessions.set(id, sess);
    return sess;
  }

  async function dispatchSegment(sess, utt) {
    try {
      const res = utt.result ? await utt.result : await transcribePcm(utt.pcm, { engineOverride: sess.engineOverride });
      if (res?.ok && res.text) {
        sess.packer.addText(res.text);
        sess.livePartial = "";
        sess.lastError = null;
      } else if (res?.error && res.reason !== "too-short" && res.reason !== "silent") {
        sess.lastError = res.error;
      }
    } catch (err) {
      sess.lastError = String(err?.message || err);
    }
  }

  async function handleStream(payload = {}) {
    const action = String(payload.action || "chunk");
    if (action === "stop") {
      if (payload.sessionId && sessions.has(payload.sessionId)) {
        const s = sessions.get(payload.sessionId);
        try { s.activeSentence?.end?.(); } catch { /* ignore */ }
        sessions.delete(payload.sessionId);
      }
      return { ok: true, stopped: true, mode: resolveEffectiveMode() };
    }

    if (isVoiceDisabled()) {
      await stopAll();
      return { ok: false, reason: "voice-disabled", error: "语音模式已关闭", mode: "off" };
    }

    const mode = payload.mode === "ptt" ? "ptt" : "continuous";
    const engineOverride = payload.engine || null;
    const sess = ensureStreamSession(payload.sessionId, { mode, engineOverride });

    if (action === "begin") {
      if (resolveEngineChoice(engineOverride) === "sapi" && !sapi.ready) {
        // 异步预热 SAPI 守护进程，不阻塞首帧返回
        void sapi.start();
      }
      return {
        ok: true,
        sessionId: sess.id,
        mode: sess.mode,
        engine: resolveEngineChoice(engineOverride),
        active: false,
        levelDb: -100,
        partial: "",
        utterances: [],
      };
    }

    if (action === "chunk") {
      const pcm = decodeBase64Pcm16(payload.pcmBase64);
      if (sess.mode === "ptt") {
        if (pcm.length > 0) sess.pttChunks.push(pcm);
        const levelDb = pcm.length > 0 ? peakDb(pcm) : -100;
        return {
          ok: true,
          sessionId: sess.id,
          mode: "ptt",
          active: levelDb >= sess.seg.cfg.thresholdDb,
          levelDb,
          partial: sess.livePartial,
          utterances: [],
          error: sess.lastError,
        };
      }

      const utts = sess.seg.push(pcm);
      for (const utt of utts) {
        const job = dispatchSegment(sess, utt);
        sess.inFlight.push(job);
        job.finally(() => {
          const idx = sess.inFlight.indexOf(job);
          if (idx >= 0) sess.inFlight.splice(idx, 1);
        });
      }
      // 当所有在途转写都落袋且静音超过长门限时，打包输出完整长句
      if (sess.inFlight.length === 0) {
        const emitted = sess.packer.tryEmit(sess.seg);
        if (emitted) sess.readyUtterances.push(emitted);
      }
      const utterances = sess.readyUtterances.splice(0);
      return {
        ok: true,
        sessionId: sess.id,
        mode: "continuous",
        engine: resolveEngineChoice(engineOverride),
        active: sess.seg.active,
        levelDb: sess.seg.level,
        settleRemainingMs: sess.seg.settleRemainingMs,
        partial: sess.livePartial || (sess.packer.hasPending() ? sess.packer.parts.join(" ") : ""),
        utterances,
        error: sess.lastError,
      };
    }

    if (action === "flush") {
      if (sess.mode === "ptt") {
        const all = concatPcm16(sess.pttChunks);
        sess.pttChunks = [];
        sessions.delete(sess.id);
        const res = await transcribePcm(all, { engineOverride: sess.engineOverride });
        return {
          ok: res.ok,
          sessionId: sess.id,
          mode: "ptt",
          engine: res.engine,
          text: res.text || "",
          utterances: res.ok && res.text ? [res.text] : [],
          reason: res.reason || null,
          error: res.error || null,
        };
      }

      const tail = sess.seg.flush();
      if (tail) {
        sess.inFlight.push(dispatchSegment(sess, tail));
      }
      if (sess.inFlight.length > 0) {
        await Promise.allSettled(sess.inFlight.splice(0));
      }
      const finalTxt = sess.packer.flush();
      if (finalTxt) sess.readyUtterances.push(finalTxt);
      const utterances = sess.readyUtterances.splice(0);
      sessions.delete(sess.id);
      return {
        ok: true,
        sessionId: sess.id,
        mode: "continuous",
        engine: resolveEngineChoice(engineOverride),
        utterances,
        text: utterances.join(" "),
        error: sess.lastError,
      };
    }

    return { ok: false, error: `未知语音流指令：${action}` };
  }

  async function handleTranscribe(payload = {}) {
    if (isVoiceDisabled()) {
      return { ok: false, text: "", engine: "off", reason: "voice-disabled", error: "语音模式已关闭" };
    }
    const pcm = decodeBase64Pcm16(payload.pcmBase64);
    return transcribePcm(pcm, { engineOverride: payload.engine || null });
  }

  async function stopAll({ killDaemon = true } = {}) {
    for (const sess of sessions.values()) {
      try { sess.activeSentence?.end?.(); } catch { /* ignore */ }
    }
    sessions.clear();
    if (killDaemon) {
      await sapi.stop();
    }
    return { ok: true, stopped: true, activeSessions: 0 };
  }

  function status() {
    const s = getSettings();
    const p = s?.pet ?? {};
    const mode = resolveEffectiveMode();
    const engine = resolveEngineChoice();
    const sapiSt = sapi.state();
    const apiSt = apiClient.state();
    return {
      ok: true,
      enabled: mode !== "off",
      mode,
      sttEngine: p.sttEngine || "auto",
      effectiveEngine: engine,
      available: mode !== "off" && (sapiSt.supported || apiSt.configured),
      activeSessions: sessions.size,
      sapi: sapiSt,
      api: apiSt,
      hotkeys: s?.hotkeys ?? null,
    };
  }

  return {
    status,
    handleTranscribe,
    handleStream,
    stopAll,
    transcribePcm,
  };
}

export const voiceService = createVoiceService();
