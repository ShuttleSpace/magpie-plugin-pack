// 互动桌宠「小鹊」v8 物理手感 + 8 态工具级导演 + 平衡气泡 + 安全 Markdown 引擎（零外部依赖）
// 综合借鉴：
//   1. dsh-pet/src/shared/physics/{spring,squash,throw}.ts：过阻尼跟手弹簧、软钳速、重力抛掷、边界反弹与速度映射 Q 弹挤压；
//   2. Coopanion/web/ui.js：balancedWidth 二分换行宽度平衡，彻底消灭气泡孤字；
//   3. agent-hud-open/src/crates/hud/src/bots/wants.rs：8 态工具级导演，把底层工具调用映射成拟人动作与口语播报。

// ── 1. 物理手感引擎（移植自 dsh-pet） ─────────────────────────
export const DEFAULT_PHYSICS = {
  gravity: 1680,       // px/s²
  restitution: 0.48,   // 法向反弹系数
  friction: 0.84,      // 切向滑动保留系数
  airDrag: 0.992,      // 轻微空气阻力
  springK: 260,
  springC: 24,
  throwPower: 1.0,
  maxThrowSpeed: 1850, // px/s
  softSpeed: 160,
  hardSpeed: 1200,
  maxSquash: 0.66,
  restSpeed: 28,
  maxStepDt: 0.05,
};

/** 过阻尼跟手弹簧单轴速度步进（dsh-pet springStep）。 */
export function springStep(v, x, target, dt, power = DEFAULT_PHYSICS.throwPower) {
  const safeDt = Math.min(Math.max(dt, 0), DEFAULT_PHYSICS.maxStepDt);
  return v + ((target - x) * DEFAULT_PHYSICS.springK - v * DEFAULT_PHYSICS.springC) * power * safeDt;
}

/** 软钳速：cap * (1 - exp(-s / cap))，任意甩抛速度下单调可区分且绝不飞穿屏幕。 */
export function softClampSpeed(speed, maxSpeed = DEFAULT_PHYSICS.maxThrowSpeed) {
  if (!Number.isFinite(speed) || speed <= 0) return 0;
  return maxSpeed * (1 - Math.exp(-speed / maxSpeed));
}

/** 根据近期拖拽轨迹采样点估算甩抛初速度 (vx, vy) px/s。 */
export function estimateThrowVelocity(samples, now = performance.now(), maxSpeed = DEFAULT_PHYSICS.maxThrowSpeed) {
  if (!Array.isArray(samples) || samples.length < 2) return { vx: 0, vy: 0 };
  const recent = samples.filter((s) => now - s.t <= 140);
  if (recent.length < 2) return { vx: 0, vy: 0 };
  const first = recent[0];
  const last = recent[recent.length - 1];
  const dtSec = Math.max(0.016, (last.t - first.t) / 1000);
  const rawVx = (last.x - first.x) / dtSec;
  const rawVy = (last.y - first.y) / dtSec;
  const mag = Math.hypot(rawVx, rawVy);
  if (mag < 40) return { vx: 0, vy: 0 };
  const clamped = softClampSpeed(mag, maxSpeed);
  const ratio = clamped / mag;
  return { vx: rawVx * ratio, vy: rawVy * ratio };
}

/** 落地冲击速度 → 瞬时压扁比例（落在 [maxSquash, 0.84]）。 */
export function landingSquash(impactSpeed, physics = DEFAULT_PHYSICS) {
  const t = Math.min(
    Math.max((Math.abs(impactSpeed) - physics.softSpeed) / Math.max(1, physics.hardSpeed - physics.softSpeed), 0),
    1,
  );
  return Math.min(0.84, 1 - t * (1 - physics.maxSquash));
}

/** Q 弹挤压曲线：u ∈ [0,1] → scaleY（下压 ease-in 0..0.45，回弹 easeOutBack 带约 4% 过冲）。 */
export function squashScale(u, squash = 0.82) {
  const clamped = Math.min(1, Math.max(0, u));
  if (clamped < 0.45) {
    const p = clamped / 0.45;
    return 1 - (1 - squash) * p * p;
  }
  const p = (clamped - 0.45) / 0.55;
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const f = 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2);
  return Math.min(1.12, squash + (1 - squash) * Math.max(f, 0));
}

/**
 * 抛体单步积分 + 四边反弹 + 可选 HUD 顶边停栖平台碰撞。
 * bounds: { minX, minY, maxX, maxY }
 * ledge?: { left, right, y }（HUD 栏顶边，小鹊下落穿过时可稳稳落在 HUD 上）
 */
export function throwStep(state, dtRaw, bounds, physics = DEFAULT_PHYSICS, ledge = null) {
  const dt = Math.min(Math.max(dtRaw, 0), physics.maxStepDt);
  const prevY = state.y;
  let { x, y, vx, vy } = state;

  vy += physics.gravity * dt;
  vx *= Math.pow(physics.airDrag, dt * 60);
  x += vx * dt;
  y += vy * dt;

  let bounced = false;
  let hit = null;
  const contacts = [];
  const record = (edge, speed) => {
    contacts.push(edge);
    if (!hit || speed > hit.speed) hit = { edge, speed };
  };

  // 可选 HUD 平台着陆检测（仅向下落穿过平台顶边时生效）
  if (ledge && vy > 0 && prevY <= ledge.y + 4 && y >= ledge.y && x >= ledge.left && x <= ledge.right) {
    const speed = Math.abs(vy);
    y = ledge.y;
    if (speed > physics.restSpeed * 2.5) {
      vy = -vy * (physics.restitution * 0.72);
      vx *= physics.friction;
      bounced = true;
    } else {
      vy = 0;
      vx *= 0.72;
    }
    record("hud", speed);
  }

  if (x < bounds.minX) {
    const speed = Math.abs(vx);
    x = bounds.minX;
    vx = Math.abs(vx) * physics.restitution;
    vy *= physics.friction;
    bounced = true;
    record("left", speed);
  } else if (x > bounds.maxX) {
    const speed = Math.abs(vx);
    x = bounds.maxX;
    vx = -Math.abs(vx) * physics.restitution;
    vy *= physics.friction;
    bounced = true;
    record("right", speed);
  }

  if (y < bounds.minY) {
    const speed = Math.abs(vy);
    y = bounds.minY;
    vy = Math.abs(vy) * physics.restitution;
    vx *= physics.friction;
    bounced = true;
    record("top", speed);
  } else if (y >= bounds.maxY) {
    const speed = Math.abs(vy);
    y = bounds.maxY;
    if (speed > physics.restSpeed * 2.2) {
      vy = -Math.abs(vy) * physics.restitution;
      vx *= physics.friction;
      bounced = true;
    } else {
      vy = 0;
      vx *= 0.76;
    }
    record("bottom", speed);
  }

  const onFloor = contacts.includes("bottom") || contacts.includes("hud");
  const atRest = onFloor && Math.abs(vy) < physics.restSpeed && Math.abs(vx) < physics.restSpeed;
  if (atRest) {
    vx = 0;
    vy = 0;
  }

  return { x, y, vx, vy, bounced, atRest, hit, contacts };
}

// ── 2. 气泡二分宽度平衡（移植自 Coopanion web/ui.js balancedWidth） ──
/**
 * 用二分查找将气泡收缩到「行数不变的最窄宽度」，消除气泡右侧留白与尾行孤字。
 */
export function balancedWidth(el, { minW = 84, maxW = 246 } = {}) {
  if (!el || typeof el.offsetWidth !== "number" || typeof el.offsetHeight !== "number") return null;
  const keepW = el.style.width;
  const keepMax = el.style.maxWidth;
  el.style.width = "";
  el.style.maxWidth = `${maxW}px`;
  const widest = el.offsetWidth;
  const baseHeight = el.offsetHeight;
  if (!widest || !baseHeight || widest <= minW) {
    el.style.width = keepW;
    el.style.maxWidth = keepMax;
    return widest || null;
  }
  let lo = minW;
  let hi = widest;
  while (hi - lo > 2) {
    const mid = Math.floor((lo + hi) / 2);
    el.style.width = `${mid}px`;
    if (el.offsetHeight > baseHeight) lo = mid;
    else hi = mid;
  }
  el.style.width = keepW;
  let finalW = Math.min(maxW, Math.ceil(hi) + 2);
  el.style.maxWidth = `${finalW}px`;
  while (el.offsetHeight > baseHeight && finalW < widest) {
    finalW += 2;
    el.style.maxWidth = `${finalW}px`;
  }
  return finalW;
}

// ── 3. 8 态工具级导演（借鉴 agent-hud-open bots/wants.rs + dsh-pet） ──
function shortFileName(raw = "") {
  const clean = String(raw || "").trim();
  if (!clean) return "";
  const parts = clean.split(/[\\/]/).filter(Boolean);
  const name = parts[parts.length - 1] || clean;
  return name.length > 26 ? name.slice(0, 24) + "…" : name;
}

function classifyToolActivity(engine, now = Date.now()) {
  const s = engine?.latestSession;
  const act = s?.truth?.activity || {};
  const tool = String(act.tool || act.name || "").toLowerCase();
  const kind = String(act.kind || act.work || "").toLowerCase();
  const cmd = String(act.command || "").trim();
  const file = shortFileName(act.file || act.path || "");
  const summary = String(act.summary || engine?.proof?.summary || s?.title || "").trim();
  const startedAt = Number(act.startedAt || act.at || 0);
  const elapsedSec = startedAt > 0 ? Math.max(0, Math.round((now - startedAt) / 1000)) : 0;

  if (kind === "compacting" || /compact|summariz/i.test(tool) || /压缩上下文|compact/i.test(summary)) {
    return {
      state: "compacting",
      mood: "working",
      pose: "preen",
      line: `整理记忆中：${engine.short} 正在压缩上下文…`,
    };
  }
  if (kind === "shell" || kind === "command" || /bash|shell|exec|terminal|powershell|cmd|run_command/i.test(tool) || cmd) {
    const cmdShort = (cmd || summary || "终端命令").slice(0, 22);
    if (elapsedSec >= 20) {
      return {
        state: "tool-long-command",
        mood: "working",
        pose: "hop",
        line: `⏱ ${engine.short} 跑「${cmdShort}」已 ${elapsedSec}s，我帮你盯着！`,
      };
    }
    return {
      state: "tool-command",
      mood: "working",
      pose: "hop",
      line: `⚡ ${engine.short} 正在跑「${cmdShort}」`,
    };
  }
  if (kind === "edit" || /edit|write|patch|replace|create_file|apply_diff/i.test(tool)) {
    const target = file || summary.slice(0, 22) || "代码文件";
    return {
      state: "tool-edit",
      mood: "working",
      pose: "perch",
      line: `✏️ ${engine.short} 正在打磨 ${target}`,
    };
  }
  if (kind === "read" || /read|grep|search|glob|find|list|inspect|view/i.test(tool)) {
    const target = file || summary.slice(0, 22) || "项目代码";
    return {
      state: "tool-read",
      mood: "working",
      pose: "tilt",
      line: `🔍 ${engine.short} 正在翻看 ${target}`,
    };
  }
  return {
    state: "thinking",
    mood: "working",
    pose: "tilt",
    line: `💭 ${engine.short} 正在思考：${(summary || "分析方案").slice(0, 24)}`,
  };
}

/**
 * 8 态工具级导演主判定函数（优先级：waiting > focus_done > compacting > tool-long-command > tool-command/edit/read > thinking > alert > focus > sleep > idle）。
 */
export function resolveDirectorCue({
  engines = { all: [] },
  asks = [],
  focus = null,
  sleep = false,
  recommendations = null,
  now = Date.now(),
} = {}) {
  // 1. 待审批 / 提问（最高优先，即使在专注/打盹也会穿透提醒）
  if (asks.length > 0) {
    const top = asks[0];
    const isQ = top.kind === "question";
    const tool = top.toolName ? `「${top.toolName}」` : "";
    return {
      state: isQ ? "question" : "permission",
      mood: "waiting",
      pose: "hop",
      line: isQ ? `❓ 有 Agent 正在等你回答问题` : `🔔 权限审批：${tool || "工具调用"} 等你拍板`,
      client: top.host || null,
      sessionId: top.sessionId || null,
    };
  }

  // 2. 睡眠勿扰
  if (sleep) {
    return { state: "sleep", mood: "sleep", pose: "sleep", line: "", client: null, sessionId: null };
  }

  // 3. 活跃工作中的 Agent（按优先级挑选：长命令 > 压缩 > 改代码/跑命令/读文件 > 思考）
  const workingEngines = (engines?.all ?? []).filter((e) => e.status === "working");
  if (workingEngines.length > 0) {
    const rank = {
      "tool-long-command": 0,
      compacting: 1,
      "tool-command": 2,
      "tool-edit": 3,
      "tool-read": 4,
      thinking: 5,
    };
    const candidates = workingEngines.map((e) => ({
      engine: e,
      cue: classifyToolActivity(e, now),
    }));
    candidates.sort((a, b) => (rank[a.cue.state] ?? 9) - (rank[b.cue.state] ?? 9));
    const best = candidates[0];
    return {
      ...best.cue,
      client: best.engine.id,
      sessionId: best.engine.latestSession?.id || null,
    };
  }

  // 4. 额度预警
  const limited = recommendations?.rateLimited ?? [];
  const atRisk = recommendations?.atRisk ?? [];
  if (limited.length > 0 || atRisk.length > 0) {
    const p = limited[0]?.provider || atRisk[0]?.provider || "额度";
    return {
      state: "alert",
      mood: "alert",
      pose: "tilt",
      line: limited.length > 0 ? `⚠️ ${p} 触发限流，记得切换备用渠道` : `⚠️ ${p} 额度告急，注意控制消耗`,
      client: p,
      sessionId: null,
    };
  }

  // 5. 番茄专注陪伴中
  if (focus?.active) {
    return {
      state: "focus",
      mood: "working",
      pose: "perch",
      line: "",
      client: null,
      sessionId: null,
    };
  }

  return { state: "idle", mood: "idle", pose: "perch", line: "", client: null, sessionId: null };
}

// ── 4. 安全轻量 Markdown 渲染器（移植自 dsh-pet 便签规范：禁止原始 HTML，仅放行 http/https 链接） ──
function escapeHtml(raw) {
  return String(raw || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderInlineMarkdown(line) {
  let s = escapeHtml(line);
  // 行内代码
  s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
  // 粗体 / 斜体
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  // 仅放行 http(s) 链接；其他协议（如 javascript: / data:）退化为纯文本标签
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, url) => (
    /^https?:\/\//i.test(url)
      ? `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`
      : label
  ));
  return s;
}

export function renderNoteMarkdown(raw = "") {
  const lines = String(raw || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let inCode = false;
  let codeBuf = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      out.push("</ul>");
      inList = false;
    }
  };

  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeBuf = [];
      } else {
        out.push(`<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
        inCode = false;
        codeBuf = [];
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(line);
      continue;
    }
    if (!line.trim()) {
      closeList();
      continue;
    }
    const hMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (hMatch) {
      closeList();
      const lvl = Math.min(3, hMatch[1].length);
      out.push(`<h${lvl + 2}>${renderInlineMarkdown(hMatch[2])}</h${lvl + 2}>`);
      continue;
    }
    const liMatch = /^[-*]\s+(.+)$/.exec(line.trim());
    if (liMatch) {
      if (!inList) {
        out.push("<ul>");
        inList = true;
      }
      out.push(`<li>${renderInlineMarkdown(liMatch[1])}</li>`);
      continue;
    }
    closeList();
    if (/^>\s?/.test(line.trim())) {
      out.push(`<blockquote>${renderInlineMarkdown(line.trim().replace(/^>\s?/, ""))}</blockquote>`);
    } else {
      out.push(`<p>${renderInlineMarkdown(line)}</p>`);
    }
  }
  if (inCode) {
    out.push(`<pre><code>${escapeHtml(codeBuf.join("\n"))}</code></pre>`);
  }
  closeList();
  return out.join("") || '<p class="muted">（空白便签）</p>';
}
