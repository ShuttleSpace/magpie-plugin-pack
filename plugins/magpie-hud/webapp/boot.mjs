// 鹊楼开机加载动画控制器（主控制台 + Magpie 嵌入式 focus 面板共用）。
//
// 体验目标：
//   1. 首屏不再是一块空壳 —— 品牌动画给「正在工作」的确定感，最短展示 5 秒；
//   2. 5 秒后即使服务还没回来，也切到骨架屏继续等，不把人锁在动画里；
//   3. 任何时候都能跳过；系统开启「减少动态效果」或 URL 带 anim=0 时自动走快速通道；
//   4. 退出用淡出 + 主壳淡入，避免闪断。
//
// 数据就绪由 app/main.mjs 在首次 refreshAll 结束（成功或失败）后调用 bootReady() 通知。

const MIN_VISIBLE_MS = 5200; // 用户要求不少于 5 秒，多留 200ms 吸收计时抖动
const QUICK_VISIBLE_MS = 900;
const HARD_CAP_MS = 9000; // 数据迟迟不回来时，最多把动画拖到 9 秒，之后交给骨架屏
const LEAVE_MS = 460;

const splash = document.getElementById("boot-splash");
const shell = document.getElementById("shell");
const bar = document.getElementById("boot-bar");
const pct = document.getElementById("boot-pct");
const phaseEl = document.getElementById("boot-phase");
const skipBtn = document.getElementById("boot-skip");
const root = document.documentElement;

const reduceMotion = (() => {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
})();
const quick = reduceMotion || root.classList.contains("static") || new URLSearchParams(location.search).get("anim") === "0";
const minVisible = quick ? QUICK_VISIBLE_MS : MIN_VISIBLE_MS;

const startedAt = Date.now();
let dataReady = false;
let finished = false;
let raf = 0;
let phaseIndex = -1;

const PHASES = quick
  ? [["正在载入鹊楼…", 1]]
  : [
      ["正在唤醒本机 Agent…", 0.2],
      ["扫描 27 类本地会话…", 0.46],
      ["对齐 105+ Agent 与额度…", 0.7],
      ["装载 RiskGuard 与工具桥…", 0.9],
      ["整理工作台…", 1],
    ];

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

function setPhase(ratio) {
  let next = 0;
  for (let i = 0; i < PHASES.length; i += 1) {
    if (ratio >= PHASES[i][1] - 0.0001) next = i;
  }
  if (next === phaseIndex) return;
  phaseIndex = next;
  if (phaseEl) phaseEl.textContent = PHASES[next][0];
}

function paint(ratio) {
  const clamped = Math.max(0, Math.min(1, ratio));
  if (bar) bar.style.transform = `scaleX(${clamped.toFixed(4)})`;
  if (pct) pct.textContent = `${Math.round(clamped * 100)}%`;
  setPhase(clamped);
}

function leave(reason) {
  if (finished) return;
  finished = true;
  cancelAnimationFrame(raf);
  paint(1);
  root.dataset.boot = "done";
  if (reason === "skip") root.dataset.bootSkipped = "1";
  if (splash) {
    splash.classList.add("is-leaving");
    splash.setAttribute("aria-hidden", "true");
    window.setTimeout(() => splash.remove(), LEAVE_MS);
  }
  if (shell) {
    shell.classList.remove("is-booting");
    shell.classList.add("is-ready");
  }
}

function maybeFinish() {
  if (finished) return;
  const elapsed = Date.now() - startedAt;
  if (elapsed < minVisible) return;
  // 数据已就绪，或已经等满 5 秒（此时切骨架屏继续等），或触到硬上限
  if (dataReady || elapsed >= minVisible || elapsed >= HARD_CAP_MS) leave("auto");
}

function frame() {
  if (finished) return;
  const elapsed = Date.now() - startedAt;
  const ratio = Math.min(1, elapsed / minVisible);
  // 数据未就绪时把进度停在 96%，让人知道还在等，而不是假装已完成
  paint(dataReady ? 1 : Math.min(0.96, easeOutCubic(ratio) * 0.96));
  if (elapsed >= HARD_CAP_MS) {
    leave("timeout");
    return;
  }
  maybeFinish();
  raf = requestAnimationFrame(frame);
}

export function bootReady() {
  dataReady = true;
  if (bar) bar.style.transform = "scaleX(1)";
  if (pct) pct.textContent = "100%";
  maybeFinish();
}

// 供嵌入式面板或调试显式跳过
export function skipBoot() {
  leave("skip");
}

if (skipBtn) {
  skipBtn.addEventListener("click", () => leave("skip"));
}

// 用户按 Esc 也可跳过，不拦截焦点在输入框里的 Esc
window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || finished) return;
  const tag = (event.target?.tagName || "").toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select") return;
  leave("skip");
});

if (splash) {
  if (shell) shell.classList.add("is-booting");
  paint(0);
  raf = requestAnimationFrame(frame);
  // 兜底：标签页在后台时 rAF 会被节流，用定时器确保 5 秒后仍能收尾
  window.setTimeout(maybeFinish, minVisible + 60);
} else {
  // 没有 splash（旧构建或片段加载）时不能把主壳永久藏起来
  if (shell) shell.classList.add("is-ready");
  root.dataset.boot = "done";
}
