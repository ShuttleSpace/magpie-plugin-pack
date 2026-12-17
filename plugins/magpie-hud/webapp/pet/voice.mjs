// 互动桌宠「小鹊（Pip）」v8 全链路语音引擎（零外部依赖）：
//   1. 端侧 AudioWorklet 16kHz PCM16 采集（关闭 AGC 防系统拉爆音量 + 拔插热切 + 300ms 误触丢弃 + 80ms 尾音补齐）；
//   2. 后端双引擎（Windows 原生离线流式 SAPI + OpenAI 兼容转写 API）彻底绕开 WebView2 无 Google 云端语音的死穴；
//   3. 四种模式：off（彻底关闭释放麦克风与守护进程）| ptt（按住说话）| continuous（双门限 VAD 长语音免提 + Barge-in 打断）| hybrid（短按切长语音/长按说话）；
//   4. TTS 播报：优先浏览器自然中文音色，450ms 未起播自动回落本机 SAPI / say。
import { api, pageUrl } from "../shared/api.mjs";

export const VOICE_MODE_META = [
  { id: "off", label: "关闭", desc: "彻底关闭语音输入与自动播报，释放麦克风与识别进程" },
  { id: "ptt", label: "按住说", desc: "按住快捷键或长按小鹊说话，松手补齐尾音自动发送" },
  { id: "continuous", label: "长语音", desc: "免提持续聆听，双门限 VAD 自动分段不断句" },
  { id: "hybrid", label: "智能混合", desc: "同一热键：快按切换长语音，长按即时按住说话" },
];

const TARGET_RATE = 16_000;
const MIN_RECORD_MS = 300;
const TAIL_SETTLE_MS = 80;
const STREAM_BATCH_MS = 220;

let fallbackTimer = null;
let speakingNow = false;

function cleanSpeechText(raw) {
  return String(raw || "")
    .replace(/\[(?:动作|action)[:：][^\]]+\]/gi, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/[`*_~#]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

function pickZhVoice(synth) {
  try {
    const voices = synth.getVoices?.() || [];
    if (!voices.length) return null;
    const zh = voices.filter((v) => /^zh/i.test(String(v.lang || "")));
    if (!zh.length) return null;
    const preferred = zh.find((v) => /xiaoxiao|xiaoyi|natural|neural|online|huihui|tingting|sinji/i.test(String(v.name || "")));
    return preferred || zh[0];
  } catch {
    return null;
  }
}

export function isVoiceSpeaking() {
  return speakingNow;
}

export function stopPetSpeech() {
  clearTimeout(fallbackTimer);
  fallbackTimer = null;
  speakingNow = false;
  try {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
  } catch { /* ignore */ }
  api.petStopSpeak?.().catch(() => {});
}

export async function speakPetText(rawText, { enabled = true, rate = 1.08, volume = 0.9, onStart, onEnd } = {}) {
  if (!enabled) return { ok: false, reason: "disabled" };
  const text = cleanSpeechText(rawText);
  if (!text) return { ok: false, reason: "empty" };

  stopPetSpeech();

  const finish = () => {
    clearTimeout(fallbackTimer);
    fallbackTimer = null;
    if (speakingNow) {
      speakingNow = false;
      onEnd?.();
    }
  };

  const runNativeFallback = async () => {
    speakingNow = true;
    onStart?.();
    const res = await api.petSpeak(text, { rate, volume }).catch(() => ({ ok: false }));
    if (res?.ok) {
      const estMs = Math.min(12_000, Math.max(1400, Math.round((text.length * 220) / Math.max(0.6, rate))));
      clearTimeout(fallbackTimer);
      fallbackTimer = setTimeout(finish, estMs);
      return { ok: true, engine: res.engine || "native" };
    }
    finish();
    return { ok: false, reason: res?.error || "tts-unavailable" };
  };

  const synth = typeof window !== "undefined" ? window.speechSynthesis : null;
  if (synth && typeof SpeechSynthesisUtterance === "function") {
    const voice = pickZhVoice(synth);
    const voices = synth.getVoices?.() || [];
    if (voice || voices.length === 0) {
      return new Promise((resolve) => {
        let started = false;
        let settled = false;
        const utt = new SpeechSynthesisUtterance(text);
        utt.lang = "zh-CN";
        utt.rate = Math.min(1.8, Math.max(0.6, Number(rate) || 1.08));
        utt.volume = Math.min(1, Math.max(0, Number(volume) ?? 0.9));
        utt.pitch = 1.08;
        if (voice) utt.voice = voice;

        const guard = setTimeout(async () => {
          if (started || settled) return;
          settled = true;
          try { synth.cancel(); } catch { /* ignore */ }
          resolve(await runNativeFallback());
        }, 450);

        utt.onstart = () => {
          if (settled) return;
          started = true;
          clearTimeout(guard);
          speakingNow = true;
          onStart?.();
        };
        utt.onend = () => {
          clearTimeout(guard);
          finish();
          if (!settled) {
            settled = true;
            resolve({ ok: true, engine: "web-speech" });
          }
        };
        utt.onerror = async () => {
          clearTimeout(guard);
          if (settled) return;
          settled = true;
          speakingNow = false;
          resolve(await runNativeFallback());
        };
        try {
          synth.speak(utt);
        } catch {
          clearTimeout(guard);
          if (!settled) {
            settled = true;
            runNativeFallback().then(resolve);
          }
        }
      });
    }
  }

  return runNativeFallback();
}

export function isMicSupported() {
  return typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";
}

export function isSttSupported() {
  if (isMicSupported()) return true;
  if (typeof window === "undefined") return false;
  return typeof (window.SpeechRecognition || window.webkitSpeechRecognition) === "function";
}

function pcm16ToBase64(chunks) {
  let totalSamples = 0;
  for (const c of chunks) totalSamples += c.length;
  if (totalSamples === 0) return "";
  const bytes = new Uint8Array(totalSamples * 2);
  const view = new DataView(bytes.buffer);
  let at = 0;
  for (const c of chunks) {
    for (let i = 0; i < c.length; i++) {
      view.setInt16(at, c[i], true);
      at += 2;
    }
  }
  const CHUNK = 8192;
  let bin = "";
  for (let off = 0; off < bytes.length; off += CHUNK) {
    const end = Math.min(off + CHUNK, bytes.length);
    for (let i = off; i < end; i++) bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

function frameRmsDb(frame) {
  if (!frame || !frame.length) return -100;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) {
    const v = frame[i] / 32768;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / frame.length);
  return rms <= 1e-5 ? -100 : Math.max(-100, 20 * Math.log10(rms));
}

function downsampleTo16k(floatBuf, inRate) {
  const step = inRate / TARGET_RATE;
  const outLen = Math.max(1, Math.floor(floatBuf.length / step));
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * step);
    const end = Math.min(floatBuf.length, Math.max(start + 1, Math.floor((i + 1) * step)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += floatBuf[j];
    const v = Math.max(-1, Math.min(1, sum / (end - start)));
    out[i] = v < 0 ? v * 32768 : v * 32767;
  }
  return out;
}

/**
 * 统一端侧语音控制器（支持 off / ptt / continuous / hybrid 四种模式、AudioWorklet 采集、实时电平与 Barge-in）。
 */
export function createVoiceController({
  getSettings,
  onState,
  onLevel,
  onPartial,
  onUtterance,
  onError,
} = {}) {
  let state = "idle"; // off | idle | ptt | continuous | transcribing
  let capture = null; // { stream, ctx, node, source, stop() }
  let streamSessionId = null;
  let pttFrames = [];
  let pttStartedAt = 0;
  let streamQueue = [];
  let streamTimer = null;
  let streamSending = false;
  let lastLevelEmit = 0;

  const petCfg = () => getSettings?.()?.pet ?? {};
  const modeOf = () => petCfg().voiceMode || "ptt";

  function emitState(next, detail = "") {
    state = next;
    onState?.({ state, mode: modeOf(), active: next === "ptt" || next === "continuous", detail });
  }

  function closeCapture() {
    clearInterval(streamTimer);
    streamTimer = null;
    const cur = capture;
    capture = null;
    if (!cur) return;
    try { cur.node?.disconnect?.(); } catch { /* ignore */ }
    try { cur.source?.disconnect?.(); } catch { /* ignore */ }
    try { cur.stream?.getTracks?.().forEach((t) => t.stop()); } catch { /* ignore */ }
    try { cur.ctx?.close?.(); } catch { /* ignore */ }
    onLevel?.(-100, 0);
  }

  async function openCapture(onFrame) {
    if (!isMicSupported()) {
      throw new Error("当前运行环境不支持麦克风采集（需 localhost 或 HTTPS）");
    }
    const devId = String(petCfg().micDeviceId || "").trim();
    const audio = {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: false,
      ...(devId ? { deviceId: { ideal: devId } } : {}),
    };
    const stream = await navigator.mediaDevices.getUserMedia({ audio });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx({ sampleRate: TARGET_RATE });
    if (ctx.state === "suspended") await ctx.resume().catch(() => {});
    const source = ctx.createMediaStreamSource(stream);
    let node = null;

    const handlePcm = (pcm) => {
      const db = frameRmsDb(pcm);
      const now = performance.now();
      if (now - lastLevelEmit >= 60) {
        lastLevelEmit = now;
        const norm = Math.max(0, Math.min(1, (db + 60) / 50));
        onLevel?.(db, norm);
      }
      // Barge-in：长语音模式下开口说话即刻打断小鹊当前播报
      const thr = Number(petCfg().vadThresholdDb ?? -40);
      if (state === "continuous" && petCfg().voiceBargeIn !== false && isVoiceSpeaking() && db >= thr + 4) {
        stopPetSpeech();
      }
      onFrame(pcm, db);
    };

    if (ctx.audioWorklet && typeof AudioWorkletNode === "function") {
      try {
        await ctx.audioWorklet.addModule(pageUrl("pet/mic-worklet.js"));
        node = new AudioWorkletNode(ctx, "magpie-pet-mic");
        node.port.onmessage = (ev) => {
          if (!ev.data) return;
          handlePcm(new Int16Array(ev.data));
        };
        source.connect(node);
      } catch {
        node = null;
      }
    }
    if (!node && typeof ctx.createScriptProcessor === "function") {
      const sp = ctx.createScriptProcessor(2048, 1, 1);
      sp.onaudioprocess = (ev) => {
        const input = ev.inputBuffer.getChannelData(0);
        handlePcm(downsampleTo16k(input, ctx.sampleRate || TARGET_RATE));
      };
      source.connect(sp);
      sp.connect(ctx.destination);
      node = sp;
    }
    capture = { stream, ctx, source, node };
    for (const track of stream.getAudioTracks()) {
      track.addEventListener("ended", () => {
        if (capture?.stream === stream) {
          void stop({ hard: false });
        }
      });
    }
    return capture;
  }

  async function flushStreamBatch() {
    if (streamSending || !streamSessionId || streamQueue.length === 0) return;
    streamSending = true;
    const batch = streamQueue.splice(0);
    try {
      const pcmBase64 = pcm16ToBase64(batch);
      if (!pcmBase64) return;
      const res = await api.voiceStream({
        action: "chunk",
        sessionId: streamSessionId,
        mode: "continuous",
        pcmBase64,
      });
      if (!res?.ok) {
        if (res?.reason === "voice-disabled") {
          await disableAll();
        }
        return;
      }
      if (res.partial) onPartial?.(res.partial);
      if (Array.isArray(res.utterances)) {
        for (const text of res.utterances) {
          if (text) onUtterance?.(text);
        }
      }
      if (res.error) onError?.(res.error);
    } finally {
      streamSending = false;
    }
  }

  async function startPtt() {
    if (modeOf() === "off") {
      onError?.("语音模式已关闭，请先切换到「按住说 / 长语音 / 智能混合」");
      return { ok: false, reason: "voice-disabled" };
    }
    if (state === "ptt") return { ok: true };
    if (state === "continuous") await stop({ hard: false });
    stopPetSpeech();
    pttFrames = [];
    pttStartedAt = Date.now();
    emitState("ptt", "正在按住说话…");
    onPartial?.("正在按住说话，松手即识别…");
    try {
      await openCapture((pcm) => {
        pttFrames.push(pcm);
      });
      return { ok: true };
    } catch (err) {
      closeCapture();
      emitState("idle");
      const msg = err?.name === "NotAllowedError"
        ? "麦克风权限被拒绝，请在系统隐私设置中允许麦克风访问"
        : `无法打开麦克风：${err?.message || err}`;
      onError?.(msg);
      return { ok: false, error: msg };
    }
  }

  async function stopPtt() {
    if (state !== "ptt") return { ok: false };
    const elapsed = Date.now() - pttStartedAt;
    // 补齐 80ms 尾音（借鉴 dsh-pet TAIL_SETTLE_MS），避免砍掉最后一个字
    await new Promise((r) => setTimeout(r, TAIL_SETTLE_MS));
    const frames = pttFrames.splice(0);
    closeCapture();

    if (elapsed < MIN_RECORD_MS) {
      onPartial?.("");
      emitState("idle");
      return { ok: false, reason: "too-short" };
    }

    emitState("transcribing", "识别中…");
    onPartial?.("正在转写语音…");
    const pcmBase64 = pcm16ToBase64(frames);
    const res = await api.voiceTranscribe({ pcmBase64 });
    emitState(modeOf() === "off" ? "off" : "idle");
    if (res?.ok && res.text) {
      onPartial?.("");
      onUtterance?.(res.text);
      return { ok: true, text: res.text, engine: res.engine };
    }
    onPartial?.("");
    if (res?.reason !== "too-short") {
      onError?.(res?.error || "没听清说话内容，请重试");
    }
    return { ok: false, reason: res?.reason || "empty", error: res?.error };
  }

  async function startContinuous() {
    if (modeOf() === "off") {
      onError?.("语音模式已关闭，请先开启语音模式");
      return { ok: false, reason: "voice-disabled" };
    }
    if (state === "continuous") return { ok: true };
    if (state === "ptt") closeCapture();
    stopPetSpeech();

    const begin = await api.voiceStream({ action: "begin", mode: "continuous" });
    if (!begin?.ok) {
      const msg = begin?.error || "无法启动长语音流式引擎";
      onError?.(msg);
      return { ok: false, error: msg };
    }
    streamSessionId = begin.sessionId;
    streamQueue = [];
    emitState("continuous", "长语音持续聆听中…");
    onPartial?.("长语音已开启，直接说话即可（可随时点击闭麦）");
    try {
      await openCapture((pcm) => {
        streamQueue.push(pcm);
      });
      streamTimer = setInterval(() => {
        void flushStreamBatch();
      }, STREAM_BATCH_MS);
      return { ok: true, sessionId: streamSessionId };
    } catch (err) {
      const sid = streamSessionId;
      streamSessionId = null;
      closeCapture();
      if (sid) void api.voiceStream({ action: "stop", sessionId: sid });
      emitState("idle");
      const msg = err?.name === "NotAllowedError"
        ? "麦克风权限被拒绝，请在系统隐私设置允许麦克风访问"
        : `无法打开麦克风：${err?.message || err}`;
      onError?.(msg);
      return { ok: false, error: msg };
    }
  }

  async function stop({ hard = false, flush = true } = {}) {
    const prev = state;
    if (prev === "ptt") {
      if (flush) return stopPtt();
      pttFrames = [];
      closeCapture();
      onPartial?.("");
      emitState(modeOf() === "off" ? "off" : "idle");
      return { ok: true };
    }
    const sid = streamSessionId;
    streamSessionId = null;
    const leftover = streamQueue.splice(0);
    closeCapture();
    if (sid) {
      if (flush && leftover.length > 0) {
        const pcmBase64 = pcm16ToBase64(leftover);
        if (pcmBase64) {
          await api.voiceStream({ action: "chunk", sessionId: sid, mode: "continuous", pcmBase64 });
        }
      }
      const res = await api.voiceStream({ action: flush ? "flush" : "stop", sessionId: sid });
      if (flush && Array.isArray(res?.utterances)) {
        for (const text of res.utterances) {
          if (text) onUtterance?.(text);
        }
      }
    }
    if (hard) {
      stopPetSpeech();
      await api.voiceStop({ hard: true });
    }
    onPartial?.("");
    emitState(modeOf() === "off" ? "off" : "idle");
    return { ok: true };
  }

  async function disableAll() {
    await stop({ hard: true, flush: false });
    emitState("off", "语音模式已关闭");
    return { ok: true };
  }

  async function toggleContinuous() {
    if (state === "continuous") return stop({ hard: false, flush: true });
    return startContinuous();
  }

  /** 处理来自 Rust 全局热键或按钮的语音事件（支持 off / ptt / continuous / hybrid）。 */
  async function handleHotkey(kind) {
    const mode = modeOf();
    if (mode === "off") return;
    if (kind === "hold_start") {
      if (mode === "ptt" || mode === "hybrid") await startPtt();
      else if (mode === "continuous" && state !== "continuous") await startContinuous();
    } else if (kind === "hold_end") {
      if (state === "ptt") await stopPtt();
    } else if (kind === "tap") {
      if (mode === "continuous" || mode === "hybrid") {
        await toggleContinuous();
      } else if (mode === "ptt") {
        // PTT 模式下快按一下热键也友好地切换一次录音起止
        if (state === "ptt") await stopPtt();
        else await startPtt();
      }
    }
  }

  // 监听系统麦克风热插拔：正在持续聆听时自动无缝重开
  if (typeof navigator !== "undefined" && navigator.mediaDevices?.addEventListener) {
    navigator.mediaDevices.addEventListener("devicechange", () => {
      if (state === "continuous") {
        void stop({ hard: false, flush: false }).then(() => startContinuous());
      }
    });
  }

  return {
    get state() { return state; },
    get active() { return state === "ptt" || state === "continuous"; },
    startPtt,
    stopPtt,
    startContinuous,
    toggleContinuous,
    handleHotkey,
    stop,
    disableAll,
  };
}

/** 兼容旧版直接调用接口：无 AudioWorklet 时的浏览器 Web Speech API 兜底。 */
export function startVoiceListening({ lang = "zh-CN", onInterim, onFinal, onError, onEnd } = {}) {
  const Ctor = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
  if (typeof Ctor !== "function") {
    const reason = "当前窗口不支持浏览器原生语音接口，请使用小鹊内置离线语音引擎";
    onError?.(reason);
    return { ok: false, reason, stop: () => {} };
  }
  try {
    const rec = new Ctor();
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = "";
    let ended = false;
    const done = () => {
      if (ended) return;
      ended = true;
      onEnd?.(finalText.trim());
    };
    rec.onresult = (ev) => {
      let interim = "";
      let committed = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const chunk = ev.results[i]?.[0]?.transcript || "";
        if (ev.results[i].isFinal) committed += chunk;
        else interim += chunk;
      }
      if (committed) {
        finalText = (finalText + " " + committed).trim();
        onFinal?.(finalText);
      }
      if (interim) onInterim?.(interim.trim());
    };
    rec.onerror = (ev) => {
      const code = String(ev?.error || "unknown");
      if (code !== "aborted") onError?.(`语音识别异常（${code}）`);
      done();
    };
    rec.onend = () => done();
    rec.start();
    return { ok: true, stop: () => { try { rec.stop(); } catch { /* ignore */ } } };
  } catch (err) {
    const reason = `无法启动麦克风：${err?.message || err}`;
    onError?.(reason);
    return { ok: false, reason, stop: () => {} };
  }
}
