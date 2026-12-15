// 零依赖 Web Audio 质感音效引擎：为审批、提问、任务完成、额度告警与桌宠互动提供 5 套专属提示音。
// 遵循浏览器自动播放策略，任何交互后自动唤醒 AudioContext，绝不抛未捕获异常。

let audioCtx = null;

function getCtx() {
  try {
    const Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    if (!audioCtx) audioCtx = new Ctor();
    if (audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
    return audioCtx;
  } catch {
    return null;
  }
}

function tone(ctx, { freq, freqEnd, start, dur, type = "sine", vol = 0.25 }) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (freqEnd && freqEnd !== freq) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), start + dur);
  }
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(Math.max(0.001, vol), start + Math.min(0.02, dur * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + dur + 0.02);
}

/**
 * 播放预设事件音效。
 * @param {"approval"|"question"|"complete"|"quota"|"pet"} event
 * @param {{ enabled?: boolean, preset?: string, volume?: number }} soundSettings
 */
export function playSound(event = "approval", soundSettings = {}) {
  if (soundSettings?.enabled === false) return false;
  const preset = soundSettings?.preset || "magpie";
  if (preset === "mute") return false;

  const ctx = getCtx();
  if (!ctx) return false;

  const vol = Math.min(1, Math.max(0.05, Number(soundSettings?.volume ?? 0.72))) * 0.28;
  const t = ctx.currentTime + 0.01;

  try {
    if (preset === "magpie") {
      // 品牌专属「喜鹊轻鸣」：清脆灵动的双音/三音上扬鸟鸣
      if (event === "approval" || event === "question") {
        tone(ctx, { freq: 1180, freqEnd: 1620, start: t, dur: 0.11, type: "sine", vol });
        tone(ctx, { freq: 1380, freqEnd: 1960, start: t + 0.12, dur: 0.14, type: "sine", vol: vol * 0.95 });
      } else if (event === "complete") {
        tone(ctx, { freq: 880, freqEnd: 1174, start: t, dur: 0.10, type: "triangle", vol: vol * 0.85 });
        tone(ctx, { freq: 1174, freqEnd: 1568, start: t + 0.10, dur: 0.16, type: "sine", vol });
      } else if (event === "quota") {
        tone(ctx, { freq: 620, freqEnd: 480, start: t, dur: 0.15, type: "triangle", vol });
        tone(ctx, { freq: 520, freqEnd: 390, start: t + 0.18, dur: 0.18, type: "triangle", vol: vol * 0.9 });
      } else {
        // pet 摸头啾啾
        tone(ctx, { freq: 1320, freqEnd: 1860, start: t, dur: 0.09, type: "sine", vol: vol * 0.75 });
      }
      return true;
    }

    if (preset === "chime") {
      // 清脆风铃和弦
      const notes = event === "quota" ? [523.25, 440] : event === "complete" ? [587.33, 880, 1174.66] : [659.25, 987.77];
      notes.forEach((f, i) => tone(ctx, { freq: f, start: t + i * 0.09, dur: 0.34, type: "sine", vol: vol * (1 - i * 0.12) }));
      return true;
    }

    if (preset === "wood") {
      // 温润木鱼 / 马林巴
      const notes = event === "quota" ? [330, 262] : [440, 587];
      notes.forEach((f, i) => tone(ctx, { freq: f, freqEnd: f * 0.96, start: t + i * 0.11, dur: 0.12, type: "triangle", vol: vol * 1.1 }));
      return true;
    }

    if (preset === "cyber") {
      // 赛博电子脉冲
      const notes = event === "quota" ? [320, 240] : [540, 810, 1080];
      notes.forEach((f, i) => tone(ctx, { freq: f, freqEnd: f * 1.05, start: t + i * 0.065, dur: 0.09, type: "sawtooth", vol: vol * 0.45 }));
      return true;
    }
  } catch {
    return false;
  }
  return false;
}
