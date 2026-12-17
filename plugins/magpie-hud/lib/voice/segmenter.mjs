// 16kHz PCM16 双门限 VAD 切句器、长语音续接打包器与 44 字节 WAV 编码器（零外部依赖）
// 借鉴 Coopanion (src/asr/segmenter.ts) 与 dsh-pet (src/shared/hear.ts)：
//   1. preRollMs：保留越过能量门限前的若干帧，绝不吞掉开口第一个字；
//   2. dispatchSilenceMs（短静音门限）：提前送去转写，把识别延迟藏进自然气口；
//   3. silenceMs（长静音门限）：真正判定一句说完，期间人接着说则由 UtterancePacker 自动合并为完整长句；
//   4. maxUtteranceMs：单句超长自动强切并无缝继续收音，支持无限时长连续口述。

export const SAMPLE_RATE = 16_000;
export const FRAME_MS = 20;
export const FRAME_SAMPLES = (SAMPLE_RATE * FRAME_MS) / 1000; // 320 samples
export const SILENT_BELOW_DB = -50;
export const MIN_RECORD_MS = 300;

export const DEFAULT_VAD_CONFIG = {
  thresholdDb: -40,
  minSpeechMs: 160,
  dispatchSilenceMs: 500,
  silenceMs: 1400,
  maxUtteranceMs: 25_000,
  preRollMs: 240,
  minUtteranceMs: 300,
};

/** 计算一帧 Int16 PCM 的均方根电平（dBFS）；全零帧返回 -100。 */
export function rmsDb(frame) {
  if (!frame || frame.length === 0) return -100;
  let sum = 0;
  for (let i = 0; i < frame.length; i++) {
    const v = frame[i] / 32768;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / frame.length);
  return rms <= 1e-5 ? -100 : Math.max(-100, 20 * Math.log10(rms));
}

/** 计算整段 16kHz PCM 中最响 20ms 帧的电平（dBFS）。 */
export function peakDb(pcm) {
  if (!pcm || pcm.length === 0) return -100;
  let peak = -100;
  for (let at = 0; at < pcm.length; at += FRAME_SAMPLES) {
    const slice = pcm.subarray(at, Math.min(pcm.length, at + FRAME_SAMPLES));
    const db = rmsDb(slice);
    if (db > peak) peak = db;
  }
  return peak;
}

/** 归一化峰值（0..1），用于快速静音拦截。 */
export function peakNormalized(pcm) {
  if (!pcm || pcm.length === 0) return 0;
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i] < 0 ? -pcm[i] : pcm[i];
    if (v > peak) peak = v;
  }
  return peak / 0x8000;
}

/** 将多帧 Int16Array 合并为连续 PCM16。 */
export function concatPcm16(frames) {
  let total = 0;
  for (const f of frames) total += f.length;
  const out = new Int16Array(total);
  let at = 0;
  for (const f of frames) {
    out.set(f, at);
    at += f.length;
  }
  return out;
}

/** 将 base64 编码的 little-endian PCM16 解码为 Int16Array。 */
export function decodeBase64Pcm16(b64) {
  if (typeof b64 !== "string" || !b64.trim()) return new Int16Array(0);
  const buf = Buffer.from(b64, "base64");
  const usable = buf.byteLength - (buf.byteLength % 2);
  if (usable <= 0) return new Int16Array(0);
  const out = new Int16Array(usable / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = buf.readInt16LE(i * 2);
  }
  return out;
}

/** 将 Int16Array 编码为 little-endian PCM16 base64。 */
export function encodeBase64Pcm16(pcm) {
  if (!pcm || pcm.length === 0) return "";
  const buf = Buffer.allocUnsafe(pcm.length * 2);
  for (let i = 0; i < pcm.length; i++) {
    buf.writeInt16LE(pcm[i], i * 2);
  }
  return buf.toString("base64");
}

/** 16-bit 单声道 PCM → 标准 44 字节头 WAV（Uint8Array）。 */
export function encodeWav(pcm, sampleRate = SAMPLE_RATE) {
  const samples = pcm instanceof Int16Array ? pcm : new Int16Array(0);
  const dataBytes = samples.length * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const ascii = (offset, str) => {
    for (let i = 0; i < str.length; i++) bytes[offset + i] = str.charCodeAt(i);
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byteRate
  view.setUint16(32, 2, true); // blockAlign
  view.setUint16(34, 16, true); // bitsPerSample
  ascii(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    view.setInt16(44 + i * 2, samples[i], true);
  }
  return bytes;
}

/** 智能拼接多段语音转写文本（英文词间补空格，中文直接相连）。 */
export function joinSpeech(parts) {
  let out = "";
  for (const raw of parts) {
    const s = String(raw || "").trim();
    if (!s) continue;
    if (!out) {
      out = s;
      continue;
    }
    const prevAscii = /[A-Za-z0-9]$/.test(out);
    const nextAscii = /^[A-Za-z0-9]/.test(s);
    out += (prevAscii && nextAscii ? " " : "") + s;
  }
  return out;
}

/**
 * 双门限 VAD 切句状态机：
 *   - 喂入任意长度 16kHz Int16 PCM，内部按 20ms（320 采样）切帧处理；
 *   - 返回本次切出的完整片段数组；长语音不断句由 settleRemainingMs 配合 UtterancePacker 完成。
 */
export class DualThresholdSegmenter {
  constructor(cfg = {}, frameMs = FRAME_MS) {
    this.cfg = { ...DEFAULT_VAD_CONFIG, ...cfg };
    this.frameMs = frameMs;
    this.frameSamples = Math.max(1, Math.round((SAMPLE_RATE * frameMs) / 1000));
    this.sink = null;
    this.reset();
  }

  setSink(sink) {
    this.sink = sink || null;
  }

  configure(patch = {}) {
    this.cfg = { ...this.cfg, ...patch };
  }

  reset() {
    this.preRoll = [];
    this.collected = [];
    this.pendingSamples = new Int16Array(0);
    this.speaking = false;
    this.aboveMs = 0;
    this.belowMs = 0;
    this.elapsedMs = 0;
    this.startMs = 0;
    this.lastDb = -100;
  }

  get level() {
    return this.lastDb;
  }

  get active() {
    return this.speaking;
  }

  /**
   * 距离“这一段真正说完”还剩多少毫秒（0 = 已过长静音门限或当前空闲）。
   * 转写可在 dispatchSilenceMs 提前发出，打包层依据此值决定继续等续接还是最终投递。
   */
  get settleRemainingMs() {
    if (this.speaking) return 0;
    if (this.aboveMs > 0) return Math.max(0, this.cfg.minSpeechMs - this.aboveMs);
    if (this.belowMs === 0) return 0;
    return Math.max(0, this.cfg.silenceMs - this.belowMs);
  }

  /** 喂入一段任意长度 16kHz PCM16，按 20ms 帧步进并返回切出的句子列表。 */
  push(pcm) {
    if (!pcm || pcm.length === 0) return [];
    const combined = this.pendingSamples.length > 0 ? concatPcm16([this.pendingSamples, pcm]) : pcm;
    const out = [];
    let offset = 0;
    while (offset + this.frameSamples <= combined.length) {
      const frame = combined.subarray(offset, offset + this.frameSamples);
      offset += this.frameSamples;
      const done = this._pushFrame(frame);
      if (done) out.push(done);
    }
    this.pendingSamples = offset < combined.length ? combined.slice(offset) : new Int16Array(0);
    return out;
  }

  _pushFrame(frame) {
    const db = rmsDb(frame);
    this.lastDb = db;
    this.elapsedMs += this.frameMs;
    const loud = db >= this.cfg.thresholdDb;

    if (!this.speaking) {
      this.preRoll.push(frame);
      const keep = Math.max(1, Math.ceil(this.cfg.preRollMs / this.frameMs));
      while (this.preRoll.length > keep) this.preRoll.shift();
      this.aboveMs = loud ? this.aboveMs + this.frameMs : 0;
      this.belowMs = loud ? 0 : Math.min(this.belowMs + this.frameMs, this.cfg.silenceMs);
      if (this.aboveMs >= this.cfg.minSpeechMs) {
        this.speaking = true;
        this.belowMs = 0;
        this.collected = [...this.preRoll];
        this.startMs = Math.max(0, this.elapsedMs - this.collected.length * this.frameMs);
        this.preRoll = [];
        this.sink?.begin?.(this.collected);
      }
      return null;
    }

    this.collected.push(frame);
    this.sink?.frame?.(frame);
    this.belowMs = loud ? 0 : this.belowMs + this.frameMs;
    const heldMs = this.collected.length * this.frameMs;
    const dispatchMs = Math.min(this.cfg.dispatchSilenceMs, this.cfg.silenceMs);

    if (this.belowMs >= dispatchMs) {
      return this._finish(false);
    }
    if (heldMs >= this.cfg.maxUtteranceMs) {
      const done = this._finish(true);
      this.speaking = true;
      this.collected = [];
      this.startMs = this.elapsedMs;
      this.belowMs = 0;
      this.sink?.begin?.([]);
      return done;
    }
    return null;
  }

  flush() {
    if (this.pendingSamples.length > 0 && this.speaking) {
      this.collected.push(this.pendingSamples);
      this.sink?.frame?.(this.pendingSamples);
    }
    this.pendingSamples = new Int16Array(0);
    const tail = this.speaking ? this._finish(false) : null;
    this.aboveMs = 0;
    this.belowMs = 0;
    return tail;
  }

  _finish(forced) {
    const frames = this.collected;
    this.collected = [];
    this.speaking = false;
    const durationMs = frames.length * this.frameMs;
    const kept = durationMs >= this.cfg.minUtteranceMs;
    const sinkPromise = this.sink?.end?.(kept);
    if (!kept) return null;
    const pcm = concatPcm16(frames);
    if (peakDb(pcm) < SILENT_BELOW_DB) return null;
    return {
      pcm,
      startMs: this.startMs,
      durationMs,
      forced,
      result: sinkPromise,
    };
  }
}

/**
 * 长语音续接打包器：
 *   - 短静音提前转写出来的分片先暂存在 parts；
 *   - 只有当段内静音跨过长门限 silenceMs（或用户主动 flush）时，才把整段合并为一条完整话语吐出。
 */
export class UtterancePacker {
  constructor({ minChars = 1 } = {}) {
    this.minChars = minChars;
    this.parts = [];
  }

  addText(text) {
    const clean = String(text || "").trim();
    if (clean) this.parts.push(clean);
  }

  hasPending() {
    return this.parts.length > 0;
  }

  tryEmit(segmenter) {
    if (!this.parts.length) return null;
    if (segmenter.active || segmenter.settleRemainingMs > 0) return null;
    return this.flush();
  }

  flush() {
    if (!this.parts.length) return null;
    const text = joinSpeech(this.parts);
    this.parts = [];
    return text.length >= this.minChars ? text : null;
  }
}
