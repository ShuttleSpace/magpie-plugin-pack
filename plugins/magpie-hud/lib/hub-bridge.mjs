// 鹊楼 (magpie-hud) <-> 鹊枢 X (magpie-hubd) 本机安全发现桥：
// 探测 ~/.magpie-hubd/hubd.lock 并仅通过 127.0.0.1 + Bearer Token 读取状态、生成一次性配对码及二维码。
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolvePluginAssetRoot } from "./asset-root.mjs";
import { encodeQrSvg } from "./qr-svg.mjs";

const HUB_BRIDGE_HERE = dirname(fileURLToPath(import.meta.url));

export function resolveHubdDir(dirOverride, env = process.env) {
  if (typeof dirOverride === "string" && dirOverride.trim()) {
    return resolve(dirOverride.trim());
  }
  if (typeof env.MAGPIE_HUBD_DIR === "string" && env.MAGPIE_HUBD_DIR.trim()) {
    return resolve(env.MAGPIE_HUBD_DIR.trim());
  }
  return join(homedir(), ".magpie-hubd");
}

export function isHubdPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

export function readHubdLock(dirOverride, env = process.env) {
  const dir = resolveHubdDir(dirOverride, env);
  const lockPath = join(dir, "hubd.lock");
  if (!existsSync(lockPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(lockPath, "utf8"));
    if (!parsed || parsed.version !== 1) return null;
    if (!Number.isInteger(parsed.port) || parsed.port < 1 || parsed.port > 65535) return null;
    if (!Number.isInteger(parsed.pid) || parsed.pid <= 0) return null;
    if (typeof parsed.token !== "string" || !parsed.token.trim()) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function fetchLocalJson(lock, path, { method = "GET", body = null, timeoutMs = 1500, fetchFn = fetch } = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  timer.unref?.();
  try {
    const res = await fetchFn(`http://127.0.0.1:${lock.port}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${lock.token}`,
        ...(body ? { "content-type": "application/json" } : {}),
        accept: "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: ac.signal,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, status: res.status, error: json?.error || `HTTP ${res.status}` };
    }
    return json;
  } catch (err) {
    return { ok: false, error: String(err?.message || err) };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeHubdStatus({ dir, timeoutMs = 3000, fetchFn = fetch, env = process.env } = {}) {
  const lock = readHubdLock(dir, env);
  if (!lock || !isHubdPidAlive(lock.pid)) {
    return {
      ok: true,
      running: false,
      hubdDir: resolveHubdDir(dir, env),
      hint: "未检测到运行中的 magpie-hubd，点击「生成配对码」将自动启动鹊枢守护进程并签发二维码。",
    };
  }
  const st = await fetchLocalJson(lock, "/local/status", { timeoutMs, fetchFn });
  if (!st || st.ok === false) {
    return {
      ok: true,
      running: false,
      hubdDir: resolveHubdDir(dir, env),
      error: st?.error || "magpie-hubd 未响应",
    };
  }
  return {
    ...st,
    ok: true,
    running: true,
    pid: lock.pid,
  };
}

export async function requestHubdPairOffer({
  dir,
  timeoutMs = 3500,
  autoStart = true,
  waitStartMs = 4500,
  fetchFn = fetch,
  env = process.env,
  spawnImpl = spawn,
} = {}) {
  let lock = readHubdLock(dir, env);
  let autoStarted = false;
  if ((!lock || !isHubdPidAlive(lock.pid)) && autoStart) {
    const boot = startHubdDaemon({ dir, env, spawnImpl });
    if (boot.ok) {
      autoStarted = Boolean(boot.started);
      const deadline = Date.now() + Math.max(500, waitStartMs);
      while (Date.now() < deadline) {
        lock = readHubdLock(dir, env);
        if (lock && isHubdPidAlive(lock.pid)) {
          const probe = await fetchLocalJson(lock, "/local/status", { timeoutMs: 800, fetchFn });
          if (probe && probe.ok !== false) break;
        }
        await new Promise((r) => setTimeout(r, 180));
      }
    }
  }
  if (!lock || !isHubdPidAlive(lock.pid)) {
    return { ok: false, error: "magpie-hubd 未运行，无法签发一次性配对码" };
  }
  const res = await fetchLocalJson(lock, "/local/pair-offer", { method: "POST", timeoutMs, fetchFn });
  if (!res || !res.ok || !res.uri) {
    return { ok: false, error: res?.error || "签发配对码失败" };
  }
  return {
    ...res,
    ok: true,
    autoStarted,
    qrSvg: encodeQrSvg(res.uri, { size: 220, margin: 2 }),
  };
}

export async function revokeHubdDevice(deviceId, { dir, timeoutMs = 3500, fetchFn = fetch, env = process.env } = {}) {
  const id = String(deviceId || "").trim();
  if (!id) return { ok: false, error: "缺少 deviceId" };
  const lock = readHubdLock(dir, env);
  if (!lock || !isHubdPidAlive(lock.pid)) {
    return { ok: false, error: "magpie-hubd 未运行" };
  }
  return fetchLocalJson(lock, "/local/devices/revoke", {
    method: "POST",
    body: { deviceId: id },
    timeoutMs,
    fetchFn,
  });
}

export function resolveHubdEntry(env = process.env) {
  const binName = process.platform === "win32" ? "magpie-hubd.exe" : "magpie-hubd";
  const assetRoot = resolvePluginAssetRoot(resolve(HUB_BRIDGE_HERE, ".."), { env });
  const binCandidates = [
    env.MAGPIE_HUBD_BIN,
    join(dirname(resolve(process.execPath)), binName),
    join(assetRoot, binName),
  ].filter((p) => typeof p === "string" && p.trim());
  for (const p of binCandidates) {
    if (existsSync(p)) return { kind: "binary", path: resolve(p) };
  }
  const scriptCandidates = [
    resolve(assetRoot, "..", "..", "..", "magpie-hub-x", "services", "magpie-hubd", "src", "cli.mjs"),
    resolve(HUB_BRIDGE_HERE, "..", "..", "..", "..", "magpie-hub-x", "services", "magpie-hubd", "src", "cli.mjs"),
  ];
  for (const p of scriptCandidates) {
    if (existsSync(p)) return { kind: "node-script", path: p };
  }
  return null;
}

export function startHubdDaemon({ dir, env = process.env, spawnImpl = spawn } = {}) {
  const lock = readHubdLock(dir, env);
  if (lock && isHubdPidAlive(lock.pid)) {
    return { ok: true, alreadyRunning: true, pid: lock.pid, port: lock.port };
  }
  const entry = resolveHubdEntry(env);
  if (!entry) {
    return {
      ok: false,
      error: "未找到 magpie-hubd 可执行文件或源码入口（可将 magpie-hubd 放入安装目录或设置 MAGPIE_HUBD_BIN）。",
    };
  }
  const cmd = entry.kind === "binary" ? entry.path : process.execPath;
  const args = entry.kind === "binary" ? [] : [entry.path];
  try {
    const child = spawnImpl(cmd, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      shell: false,
      env: { ...env, ...(dir ? { MAGPIE_HUBD_DIR: resolve(dir) } : {}) },
    });
    child?.unref?.();
    return { ok: true, started: true, pid: child?.pid ?? null, entry };
  } catch (err) {
    return { ok: false, error: `启动 magpie-hubd 失败：${String(err?.message ?? err)}` };
  }
}

export function stopHubdDaemon({ dir, env = process.env } = {}) {
  const lock = readHubdLock(dir, env);
  if (!lock || !isHubdPidAlive(lock.pid)) {
    return { ok: true, stopped: false, pid: null };
  }
  try {
    process.kill(lock.pid, "SIGTERM");
    return { ok: true, stopped: true, pid: lock.pid };
  } catch (err) {
    return { ok: false, stopped: false, pid: lock.pid, error: String(err?.message ?? err) };
  }
}
