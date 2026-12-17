// 全局滑动窗口预算治理器（借鉴 dsh-mnemon/src/host/idle-review-budget.ts）：
//   为后台非用户显式高频任务建立统一预算桶（并发上限 + 1h 滑动窗 + 24h 滑动窗），
//   超额时诚实返回 { deferred: true, reason, nextAvailableAt }，绝不静默丢弃或死循环重试。

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export const DEFAULT_BUDGET_BUCKETS = Object.freeze({
  "intel-refresh": Object.freeze({ maxConcurrent: 1, maxPerHour: 12, maxPerDay: 120 }),
  "pet-proactive": Object.freeze({ maxConcurrent: 1, maxPerHour: 18, maxPerDay: 180 }),
  "pet-llm-chat": Object.freeze({ maxConcurrent: 2, maxPerHour: 60, maxPerDay: 500 }),
});

function normalizeSpec(raw) {
  const maxConcurrent = Math.max(1, Math.round(Number(raw?.maxConcurrent) || 1));
  const maxPerHour = Math.max(1, Math.round(Number(raw?.maxPerHour) || 12));
  const maxPerDay = Math.max(maxPerHour, Math.round(Number(raw?.maxPerDay) || maxPerHour * 10));
  return { maxConcurrent, maxPerHour, maxPerDay };
}

export function createBudgetGovernor({ buckets = DEFAULT_BUDGET_BUCKETS, now = () => Date.now() } = {}) {
  const specs = new Map();
  const state = new Map(); // bucket -> { inFlight, timestamps: number[], deferredCount }

  for (const [name, rawSpec] of Object.entries(buckets || {})) {
    const spec = normalizeSpec(rawSpec);
    specs.set(name, spec);
    state.set(name, { inFlight: 0, timestamps: [], deferredCount: 0 });
  }

  function prune(st, ts) {
    const dayCutoff = ts - DAY_MS;
    // timestamps 保持时间递增，前端裁剪超过 24h 的记录
    let drop = 0;
    while (drop < st.timestamps.length && st.timestamps[drop] <= dayCutoff) {
      drop++;
    }
    if (drop > 0) st.timestamps.splice(0, drop);
  }

  function countInWindow(st, ts, windowMs) {
    const cutoff = ts - windowMs;
    let firstIdx = -1;
    for (let i = 0; i < st.timestamps.length; i++) {
      if (st.timestamps[i] > cutoff) {
        firstIdx = i;
        break;
      }
    }
    if (firstIdx === -1) return { count: 0, oldest: null };
    return { count: st.timestamps.length - firstIdx, oldest: st.timestamps[firstIdx] };
  }

  function computeStatus(name, ts) {
    const spec = specs.get(name);
    const st = state.get(name);
    if (!spec || !st) return null;
    prune(st, ts);
    const hour = countInWindow(st, ts, HOUR_MS);
    const day = countInWindow(st, ts, DAY_MS);

    let reason = null;
    let nextAvailableAt = null;
    if (st.inFlight >= spec.maxConcurrent) {
      reason = "concurrency-limit";
      nextAvailableAt = ts + 1000;
    } else if (hour.count >= spec.maxPerHour) {
      reason = "hour-limit";
      nextAvailableAt = (hour.oldest ?? ts) + HOUR_MS;
    } else if (day.count >= spec.maxPerDay) {
      reason = "day-limit";
      nextAvailableAt = (day.oldest ?? ts) + DAY_MS;
    }

    return {
      bucket: name,
      limits: { ...spec },
      inFlight: st.inFlight,
      usedInHour: hour.count,
      usedInDay: day.count,
      deferredCount: st.deferredCount,
      reason,
      nextAvailableAt,
    };
  }

  function tryAcquire(name, { now: overrideNow } = {}) {
    const ts = typeof overrideNow === "number" ? overrideNow : now();
    const spec = specs.get(name);
    const st = state.get(name);
    if (!spec || !st) {
      return {
        allowed: false,
        deferred: true,
        bucket: String(name || ""),
        reason: "unknown-bucket",
        nextAvailableAt: null,
      };
    }

    const cur = computeStatus(name, ts);
    if (cur.reason) {
      st.deferredCount += 1;
      return {
        allowed: false,
        deferred: true,
        bucket: name,
        reason: cur.reason,
        nextAvailableAt: cur.nextAvailableAt,
        inFlight: cur.inFlight,
        usedInHour: cur.usedInHour,
        usedInDay: cur.usedInDay,
        limits: cur.limits,
      };
    }

    st.inFlight += 1;
    st.timestamps.push(ts);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      st.inFlight = Math.max(0, st.inFlight - 1);
    };

    return {
      allowed: true,
      deferred: false,
      bucket: name,
      reason: null,
      nextAvailableAt: null,
      inFlight: st.inFlight,
      usedInHour: cur.usedInHour + 1,
      usedInDay: cur.usedInDay + 1,
      limits: cur.limits,
      release,
    };
  }

  async function run(name, taskFn, opts = {}) {
    const lease = tryAcquire(name, opts);
    if (!lease.allowed) {
      return {
        ok: false,
        deferred: true,
        bucket: lease.bucket,
        reason: lease.reason,
        nextAvailableAt: lease.nextAvailableAt,
      };
    }
    try {
      const value = await taskFn();
      return { ok: true, deferred: false, bucket: name, value };
    } finally {
      lease.release();
    }
  }

  function peek(name, { now: overrideNow } = {}) {
    const ts = typeof overrideNow === "number" ? overrideNow : now();
    return computeStatus(name, ts);
  }

  function snapshot({ now: overrideNow } = {}) {
    const ts = typeof overrideNow === "number" ? overrideNow : now();
    const out = {};
    for (const name of specs.keys()) {
      out[name] = computeStatus(name, ts);
    }
    return { at: ts, buckets: out };
  }

  function reset(name = null) {
    if (name) {
      const st = state.get(name);
      if (st) {
        st.inFlight = 0;
        st.timestamps.length = 0;
        st.deferredCount = 0;
      }
      return;
    }
    for (const st of state.values()) {
      st.inFlight = 0;
      st.timestamps.length = 0;
      st.deferredCount = 0;
    }
  }

  return { tryAcquire, run, peek, snapshot, reset };
}

const SINGLETON_KEY = Symbol.for("magpie-hud.budget-governor.v1");
export const budgetGovernor = globalThis[SINGLETON_KEY] ??= createBudgetGovernor();
