// 16kHz 单声道 PCM16 AudioWorklet 采集器（20ms / 320 采样一帧，零依赖）
// 借鉴 Coopanion web/mic-worklet.js：在音频线程完成降采样与 Int16 量化，通过 Transferable 零拷贝送出。
class MagpiePetMicProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.step = sampleRate / 16000;
    this.acc = 0;
    this.sum = 0;
    this.n = 0;
    this.frame = new Int16Array(320);
    this.at = 0;
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.sum += ch[i];
      this.n++;
      this.acc += 1;
      if (this.acc >= this.step) {
        this.acc -= this.step;
        const v = Math.max(-1, Math.min(1, this.sum / this.n));
        this.sum = 0;
        this.n = 0;
        this.frame[this.at++] = v < 0 ? v * 32768 : v * 32767;
        if (this.at === this.frame.length) {
          this.port.postMessage(this.frame.buffer, [this.frame.buffer]);
          this.frame = new Int16Array(320);
          this.at = 0;
        }
      }
    }
    return true;
  }
}

registerProcessor("magpie-pet-mic", MagpiePetMicProcessor);
