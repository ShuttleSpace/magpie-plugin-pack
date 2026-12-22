// 原生 HUD 桥的发现、按需下载缓存与拉起。
//
// 双轨解耦策略：
//   - npm 包只发轻量 JS / WebApp / MCP 代码（不再塞几 MB 原生二进制），本地秒级发布；
//   - 跨平台 Rust 二进制由 GitHub Actions 云端编发至 GitHub Releases（附 SHA256SUMS.txt）；
//   - 运行时优先用本地开发构建（desktop-rust/），其次版本化用户缓存（~/.magpie-agents/bin/v<ver>/），
//     都没有则在后台静默按当前 OS/Arch 下载单文件并校验 SHA-256，从根源消除 Windows 文件锁。
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolvePluginAssetRoot } from "./asset-root.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)); // lib/
const DEFAULT_PLUGIN_ROOT = resolvePluginAssetRoot(resolve(HERE, ".."));
export const GITHUB_REPO = "hongmaple0820/magpie-plugin-pack";

export function desktopAssetSpec(platform = process.platform, arch = process.arch) {
  if (platform === "win32" && (arch === "x64" || arch === "arm64")) {
    return { binName: "magpie-hud-native.exe", extras: ["WebView2Loader.dll"] };
  }
  if (platform === "darwin" && arch === "arm64") {
    return { binName: "magpie-hud-native-darwin-arm64", extras: [] };
  }
  if (platform === "darwin" && arch === "x64") {
    return { binName: "magpie-hud-native-darwin-x64", extras: [] };
  }
  if (platform === "linux" && arch === "x64") {
    return { binName: "magpie-hud-native-linux-x64", extras: [] };
  }
  if (platform === "linux" && arch === "arm64") {
    return { binName: "magpie-hud-native-linux-arm64", extras: [] };
  }
  return null;
}

export function pluginVersion(pluginDir = DEFAULT_PLUGIN_ROOT) {
  try {
    const pkg = JSON.parse(readFileSync(join(pluginDir, "package.json"), "utf8"));
    if (typeof pkg?.version === "string" && pkg.version.trim()) return pkg.version.trim();
  } catch { /* ignore */ }
  return "0.4.1";
}

export function desktopCacheDir(version = pluginVersion(), env = process.env) {
  const clean = String(version || "0.3.1").replace(/^v/i, "");
  const home = env?.MAGPIE_AGENTS_HOME || homedir();
  return join(home, ".magpie-agents", "bin", `v${clean}`);
}

export function resolveDesktopBinary(
  platform = process.platform,
  arch = process.arch,
  env = process.env,
  { pluginDir = DEFAULT_PLUGIN_ROOT, version } = {},
) {
  // 1) 本地开发目录优先（支持本地 cargo build 即编即测）
  const localCandidates =
    platform === "win32"
      ? [
          ["desktop-rust", [`magpie-hud-native-win32-${arch}.exe`, "magpie-hud-native.exe"]],
        ]
      : platform === "darwin"
        ? [
            ["desktop-rust", [`magpie-hud-native-darwin-${arch}`, "magpie-hud-native-darwin", "magpie-hud-native"]],
          ]
        : [
            ["desktop-rust", [`magpie-hud-native-${platform}-${arch}`, `magpie-hud-native-${platform}`, "magpie-hud-native"]],
          ];

  for (const [dir, names] of localCandidates) {
    for (const name of names) {
      const p = join(pluginDir, dir, name);
      if (existsSync(p)) return { path: p, source: "local" };
    }
  }

  // 2) 版本化用户缓存目录（npm 轻量安装后自动按平台拉取至此，不锁 node_modules）
  const spec = desktopAssetSpec(platform, arch);
  if (spec) {
    const ver = version ?? pluginVersion(pluginDir);
    const cacheDir = desktopCacheDir(ver, env);
    const binPath = join(cacheDir, spec.binName);
    const extrasOk = spec.extras.every((e) => existsSync(join(cacheDir, e)));
    if (existsSync(binPath) && extrasOk) {
      return { path: binPath, source: "cache" };
    }
  }

  // 3) 历史兜底（Go Win32 GDI）
  if (platform === "win32") {
    for (const name of [`magpie-hud-native-win32-${arch}.exe`, "magpie-hud-native.exe"]) {
      const p = join(pluginDir, "desktop-native", name);
      if (existsSync(p)) return { path: p, source: "local" };
    }
  }

  // 4) 独立安装包同级目录兜底（如独立便携包/安装目录中 magpie-hud-native[.exe] 与侧车并排）
  const siblingNames =
    platform === "win32"
      ? ["magpie-hud-native.exe", `magpie-hud-native-win32-${arch}.exe`]
      : [`magpie-hud-native`, `magpie-hud-native-${platform}-${arch}`];
  for (const name of siblingNames) {
    const p = join(pluginDir, name);
    if (existsSync(p)) return { path: p, source: "standalone" };
  }
  return null;
}

export function desktopBinary(platform = process.platform, arch = process.arch, env = process.env, opts = {}) {
  return resolveDesktopBinary(platform, arch, env, opts)?.path ?? null;
}

export function desktopWanted(options = {}, settings = null) {
  if (process.env.MAGPIE_HUD_DESKTOP === "0") return false;
  if (options && options.desktop === false) return false;
  // 用户在设置页关掉 HUD（enabled:false）就真的不再拉起——这一条要持久，
  // 否则重启 magpie 又冒出来，等于没关。
  if (settings && settings.enabled === false) return false;
  return true;
}

/**
 * 拉起 HUD 桥。返回 {started, pid, bin} 或 {started:false, reason}。
 * @param {{port:number}} where 插件服务端口；原生桥自己去 http://127.0.0.1:<port>/api/* 取数
 */
// 失败抑制：桥因环境（如 WebView2 版本过旧）起不来时，记一次标记，
// 后续不再反复尝试——绝不让用户看到崩溃刷屏。删除该文件即可重试。
// 标记按二进制名区分——换了实现（如 wails → 原生 GDI）不该继承旧的失败记录。
function failMarkPath(bin = desktopBinary()) {
  const name = bin ? basename(bin) : "none";
  return join(DEFAULT_PLUGIN_ROOT, "." + name + ".failed");
}

// 上次拉起的结果与运行时按需下载状态。
let lastLaunch = null;
let downloadState = { state: "idle", asset: null, tag: null, bytes: 0, error: null, at: null };
let inflightDownload = null;
const EXTERNAL_PROBE_TTL_MS = 2000;
let externalProbeCache = null; // { key, pids, at }

/** 记下这一次拉起的结果（index.mjs 在插件装载时调；传 null 清空本进程记忆）。 */
export function noteLaunch(result) {
  externalProbeCache = null;
  if (result == null) {
    lastLaunch = null;
    return null;
  }
  lastLaunch = { ...result, at: Date.now() };
  return lastLaunch;
}

/**
 * 跨进程探测正在运行的原生桌面 HUD 进程 PID（供独立 CLI 的 status / doctor 使用）。
 * Windows 走 tasklist CSV 精确按镜像名匹配（避免 PowerShell 冷启动开销，且兼容中英系统语言）；
 * macOS / Linux 走 pgrep -f（避免 Linux /proc/comm 15 字符截断）。
 * 默认走短 TTL 内存缓存（2s），避免高频轮询 / 并发状态查询反复同步阻塞事件循环。
 */
export function detectExternalDesktopPids({
  binName,
  platform = process.platform,
  spawnSyncImpl = spawnSync,
  ttlMs = EXTERNAL_PROBE_TTL_MS,
} = {}) {
  if (!binName || typeof binName !== "string") return [];
  const useCache = spawnSyncImpl === spawnSync && ttlMs > 0;
  const cacheKey = `${platform}:${binName}`;
  if (useCache && externalProbeCache && externalProbeCache.key === cacheKey && (Date.now() - externalProbeCache.at) < ttlMs) {
    return [...externalProbeCache.pids];
  }
  const pids = [];
  try {
    if (platform === "win32") {
      const res = spawnSyncImpl(
        "tasklist",
        ["/FI", `IMAGENAME eq ${binName}`, "/FO", "CSV", "/NH"],
        { encoding: "utf8", windowsHide: true, timeout: 3000 },
      );
      if (res?.status === 0 && res.stdout) {
        const want = binName.toLowerCase();
        for (const rawLine of String(res.stdout).split(/\r?\n/)) {
          const m = /^"([^"]+)","(\d+)"/.exec(rawLine.trim());
          if (!m || m[1].toLowerCase() !== want) continue;
          const pid = Number(m[2]);
          if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && !pids.includes(pid)) {
            pids.push(pid);
          }
        }
      }
    } else {
      const res = spawnSyncImpl("pgrep", ["-f", binName], {
        encoding: "utf8",
        timeout: 2000,
      });
      if (res?.status === 0 && res.stdout) {
        for (const rawLine of String(res.stdout).split(/\r?\n/)) {
          const pid = Number(rawLine.trim());
          if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && !pids.includes(pid)) {
            pids.push(pid);
          }
        }
      }
    }
  } catch { /* best-effort probe */ }
  if (useCache) {
    externalProbeCache = { key: cacheKey, pids: [...pids], at: Date.now() };
  }
  return pids;
}

/**
 * 桌面 HUD 现在到底是什么状态——面板据此渲染，不猜。
 * 若当前进程未曾通过 noteLaunch 接管过桌面端（如独立 CLI 执行 doctor / status），
 * 则回退到系统级跨进程探测，避免把宿主已拉起的 HUD 误报为未运行。
 */
export function desktopStatus({ probeExternal = true, spawnSyncImpl = spawnSync } = {}) {
  const resolved = resolveDesktopBinary();
  const bin = resolved?.path ?? null;
  let failMark = null;
  try {
    if (bin && existsSync(failMarkPath(bin))) {
      const raw = JSON.parse(readFileSync(failMarkPath(bin), "utf8"));
      failMark = { at: Number.isFinite(raw?.at) ? raw.at : null, code: Number.isFinite(raw?.code) ? raw.code : null };
    }
  } catch { failMark = { at: null, code: null }; }

  let started = !!lastLaunch?.started;
  let pid = lastLaunch?.pid ?? null;
  let alive = pid != null && desktopAlive(pid);
  let external = false;

  if (lastLaunch == null && probeExternal && bin && process.env.MAGPIE_HUD_DESKTOP !== "0") {
    const extPids = detectExternalDesktopPids({ binName: basename(bin), spawnSyncImpl });
    if (extPids.length > 0) {
      pid = extPids[0];
      started = true;
      alive = true;
      external = true;
    }
  }

  return {
    wanted: lastLaunch?.wanted ?? true,
    platform: process.platform,
    arch: process.arch,
    binary: bin ? basename(bin) : null,
    source: resolved?.source ?? null,
    download: { ...downloadState },
    started,
    pid,
    alive,
    external,
    exitCode: lastLaunch?.exitCode ?? null,
    reason: lastLaunch?.reason ?? null,
    failMark,
    at: lastLaunch?.at ?? null,
  };
}

/**
 * 停止当前运行的桌面 HUD 进程（设置页关闭开关时即时生效，无需重启 magpie）。
 * @param {{keepWanted?: boolean}} [opts] keepWanted=true 时保留用户 enabled 意图（用于插件卸载/更新前临时停桥）。
 */
export function stopDesktop({ keepWanted = false } = {}) {
  const pid = lastLaunch?.pid ?? null;
  let stopped = false;
  if (pid && desktopAlive(pid)) {
    try {
      process.kill(pid);
      stopped = true;
    } catch { /* 已退出或无权 */ }
  }
  if (keepWanted) {
    noteLaunch({ wanted: lastLaunch?.wanted ?? true, started: false, pid: null, reason: "已停止桌面浮窗" });
  } else {
    noteLaunch({ wanted: false, started: false, pid: null, reason: "已按设置关闭" });
  }
  return { stopped, status: desktopStatus() };
}

/**
 * 精确停止从当前插件目录拉起的全部残留 HUD 进程，确保更新/卸载时不因文件被占用而失败。
 * 绝不触碰宿主 magpie.exe / magpie-bun.exe 或其他无关进程。
 */
export function stopAllHudProcesses({ keepWanted = true, platform = process.platform, spawnSyncImpl = spawnSync } = {}) {
  const trackedPid = lastLaunch?.pid ?? null;
  const base = stopDesktop({ keepWanted });
  const killedPids = base.stopped && trackedPid ? [trackedPid] : [];
  const pluginRoot = resolve(HERE, "..");
  const bin = desktopBinary(platform);
  const cacheBin = desktopCacheDir(pluginVersion(pluginRoot));
  const spec = desktopAssetSpec(platform, process.arch);
  const candidates = new Set(
    [
      bin ? resolve(bin) : null,
      spec?.binName ? resolve(cacheBin, spec.binName) : null,
      spec?.binName ? resolve(pluginRoot, "desktop-rust", spec.binName) : null,
      ...(platform === "win32"
        ? [
            resolve(cacheBin, "magpie-hud-native.exe"),
            resolve(pluginRoot, "desktop-rust", "magpie-hud-native.exe"),
            resolve(pluginRoot, "desktop-native", "magpie-hud-native.exe"),
          ]
        : []),
    ].filter(Boolean),
  );

  let extraStopped = 0;
  try {
    if (platform === "win32") {
      const targetList = [...candidates].map((p) => p.toLowerCase().replace(/'/g, "''"));
      const psScript = [
        "$targets = @('" + targetList.join("','") + "')",
        "$procs = Get-CimInstance Win32_Process -Filter \"Name LIKE 'magpie-hud-native%.exe'\" -ErrorAction SilentlyContinue",
        "foreach ($p in $procs) {",
        "  $ep = [string]$p.ExecutablePath",
        "  if ($ep -and ($targets -contains $ep.ToLowerInvariant())) {",
        "    Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue",
        "    Write-Output $p.ProcessId",
        "  }",
        "}",
      ].join("; ");
      const res = spawnSyncImpl("powershell", ["-NoProfile", "-NonInteractive", "-Command", psScript], {
        encoding: "utf8",
        windowsHide: true,
        timeout: 6000,
      });
      if (res?.status === 0 && res.stdout) {
        for (const line of String(res.stdout).split(/\r?\n/)) {
          const pid = Number(line.trim());
          if (Number.isInteger(pid) && pid > 0) {
            extraStopped++;
            if (!killedPids.includes(pid)) killedPids.push(pid);
          }
        }
      }
    } else {
      for (const target of candidates) {
        const res = spawnSyncImpl("pkill", ["-f", target], { encoding: "utf8", timeout: 4000 });
        if (res?.status === 0) extraStopped++;
      }
    }
  } catch { /* best-effort cleanup */ }

  return {
    ok: true,
    stopped: base.stopped || extraStopped > 0,
    extraStopped,
    killedPids,
    status: desktopStatus(),
  };
}

export function clearFailMark() {
  const bin = desktopBinary();
  if (!bin) return false;
  try {
    rmSync(failMarkPath(bin), { force: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * 用户点「重试」或设置页启停控制：清掉失败标记再拉一次，或按 action 启停。
 */
export function retryDesktop({ port }) {
  const bin = desktopBinary();
  if (!bin) return { started: false, reason: "no binary (desktop-rust/ or desktop-native/; see desktop-rust/BUILD.md)", status: desktopStatus() };
  try { rmSync(failMarkPath(bin), { force: true }); } catch { /* 删不掉就靠 launchDesktop 的标记检查拦住，不重复起 */ }
  process.env.MAGPIE_HUD_DESKTOP_RETRY = "1";
  const result = noteLaunch({ wanted: true, ...launchDesktop({ port }) });
  return { ...result, status: desktopStatus() };
}

export function controlDesktop({ port, action = "restart" } = {}) {
  if (action === "stop") return stopDesktop();
  if (action === "start") {
    const st = desktopStatus();
    if (st.alive) return { started: true, pid: st.pid, status: st };
    return retryDesktop({ port });
  }
  if (lastLaunch?.pid && desktopAlive(lastLaunch.pid)) {
    try { process.kill(lastLaunch.pid); } catch { /* ignore */ }
  }
  return retryDesktop({ port });
}

export function parseSha256Sums(text) {
  const map = new Map();
  if (typeof text !== "string") return map;
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const m = /^([a-fA-F0-9]{64})\s+\*?(.+)$/.exec(line);
    if (!m) continue;
    map.set(basename(m[2].trim()), m[1].toLowerCase());
  }
  return map;
}

export function verifyFileSha256(filePath, expectedHex) {
  if (!expectedHex || typeof expectedHex !== "string") return false;
  const actual = createHash("sha256").update(readFileSync(filePath)).digest("hex").toLowerCase();
  return actual === expectedHex.trim().toLowerCase();
}

function releaseAssetUrl(tagOrLatest, fname) {
  if (tagOrLatest === "latest") {
    return `https://github.com/${GITHUB_REPO}/releases/latest/download/${fname}`;
  }
  return `https://github.com/${GITHUB_REPO}/releases/download/${encodeURIComponent(tagOrLatest)}/${fname}`;
}

function mirrorCandidates(url, env = process.env) {
  const rawMirror = String(env.MAGPIE_HUD_GITHUB_MIRROR || "").trim();
  if (!rawMirror) return [url];
  const prefix = rawMirror.endsWith("/") ? rawMirror : `${rawMirror}/`;
  return [`${prefix}${url}`, url];
}

async function fetchWithCandidates(urls, fetchFn, timeoutMs = 15_000, { method = "GET" } = {}) {
  let lastErr = null;
  for (const url of urls) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    timer.unref?.();
    try {
      const res = await fetchFn(url, {
        method,
        signal: ac.signal,
        headers: { "user-agent": "magpie-hud-downloader/1.0" },
        redirect: "follow",
      });
      if (res.ok) return { ok: true, res, url };
      lastErr = `HTTP ${res.status} (${url})`;
      if (res.status === 404) continue;
    } catch (error) {
      lastErr = String(error?.message ?? error);
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: lastErr || "fetch failed" };
}

/**
 * 按需从 GitHub Releases 下载当前平台对应的 Rust 原生二进制并校验 SHA-256。
 * 写至版本化缓存目录（~/.magpie-agents/bin/v<ver>/），彻底不锁插件目录。
 */
export async function ensureDesktopBinary({
  version,
  platform = process.platform,
  arch = process.arch,
  env = process.env,
  fetchFn = fetch,
  force = false,
  pluginDir = DEFAULT_PLUGIN_ROOT,
} = {}) {
  const isDefaultCall = fetchFn === fetch && !force && version == null && env === process.env;
  if (isDefaultCall && inflightDownload) return inflightDownload;

  const run = async () => {
    const spec = desktopAssetSpec(platform, arch);
    if (!spec) {
      downloadState = { state: "unsupported", asset: null, tag: null, bytes: 0, error: `暂不支持 ${platform}/${arch}`, at: Date.now() };
      return { ok: false, unsupported: true, reason: downloadState.error };
    }

    const ver = version ?? pluginVersion(pluginDir);
    if (!force) {
      const existing = resolveDesktopBinary(platform, arch, env, { pluginDir, version: ver });
      if (existing) {
        downloadState = { state: "ready", asset: spec.binName, tag: `hud-v${ver}`, bytes: 0, error: null, at: Date.now() };
        return { ok: true, bin: existing.path, cached: true, source: existing.source };
      }
    }

    if (env.MAGPIE_HUD_OFFLINE === "1" || env.MAGPIE_HUD_INTEL_OFFLINE === "1") {
      downloadState = { state: "offline", asset: spec.binName, tag: null, bytes: 0, error: "离线模式已跳过下载", at: Date.now() };
      return { ok: false, offline: true, reason: "offline" };
    }

    const exactTag = `hud-v${ver}`;
    let tag = exactTag;
    downloadState = { state: "downloading", asset: spec.binName, tag, bytes: 0, error: null, at: Date.now() };

    try {
      // 1) 解析目标 Release tag 与 SHA256SUMS.txt（若精确版本尚未出 Release，回落最近 hud-v* 或 /releases/latest/download/）
      let sums = new Map();
      const exactSumUrl = releaseAssetUrl(tag, "SHA256SUMS.txt");
      let sumResp = await fetchWithCandidates(mirrorCandidates(exactSumUrl, env), fetchFn, 10_000);

      if (!sumResp.ok) {
        const probeExact = await fetchWithCandidates(
          mirrorCandidates(releaseAssetUrl(tag, spec.binName), env),
          fetchFn,
          8_000,
          { method: "HEAD" },
        );
        if (!probeExact.ok) {
          const apiRes = await fetchWithCandidates(
            [`https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=10`],
            fetchFn,
            8_000,
          );
          if (apiRes.ok) {
            const list = await apiRes.res.json();
            const rel = Array.isArray(list)
              ? list.find(
                  (r) =>
                    !r.draft &&
                    typeof r.tag_name === "string" &&
                    r.tag_name.startsWith("hud-v") &&
                    (!Array.isArray(r.assets) || r.assets.some((a) => a?.name === spec.binName)),
                )
              : null;
            if (rel?.tag_name) {
              tag = rel.tag_name;
              downloadState.tag = tag;
              const fbSumUrl = releaseAssetUrl(tag, "SHA256SUMS.txt");
              sumResp = await fetchWithCandidates(mirrorCandidates(fbSumUrl, env), fetchFn, 10_000);
            }
          }
          if (tag === exactTag) {
            tag = "latest";
            downloadState.tag = tag;
            const latestSumUrl = releaseAssetUrl("latest", "SHA256SUMS.txt");
            sumResp = await fetchWithCandidates(mirrorCandidates(latestSumUrl, env), fetchFn, 10_000);
          }
        }
      }

      if (sumResp.ok) {
        sums = parseSha256Sums(await sumResp.res.text());
      }

      // 2) 下载主二进制与平台附带文件（如 Windows WebView2Loader.dll）
      const cacheDir = desktopCacheDir(ver, env);
      mkdirSync(cacheDir, { recursive: true });
      const files = [spec.binName, ...spec.extras];
      let mainBytes = 0;

      for (const fname of files) {
        const assetUrl = releaseAssetUrl(tag, fname);
        const dl = await fetchWithCandidates(mirrorCandidates(assetUrl, env), fetchFn, 45_000);
        if (!dl.ok) {
          throw new Error(`下载 ${fname} 失败 (${dl.error})`);
        }
        const buf = Buffer.from(await dl.res.arrayBuffer());
        if (buf.length < 16) {
          throw new Error(`${fname} 内容为空或异常 (${buf.length} 字节)`);
        }
        const dest = join(cacheDir, fname);
        const tmp = `${dest}.${process.pid}.tmp`;
        writeFileSync(tmp, buf);
        if (sums.has(fname)) {
          const okHash = verifyFileSha256(tmp, sums.get(fname));
          if (!okHash) {
            rmSync(tmp, { force: true });
            throw new Error(`SHA-256 校验失败: ${fname}`);
          }
        }
        renameSync(tmp, dest);
        if (platform !== "win32" && fname === spec.binName) {
          try { chmodSync(dest, 0o755); } catch { /* ignore */ }
        }
        if (fname === spec.binName) mainBytes = buf.length;
      }

      const binPath = join(cacheDir, spec.binName);
      downloadState = { state: "ready", asset: spec.binName, tag, bytes: mainBytes, error: null, at: Date.now() };
      return { ok: true, bin: binPath, downloaded: true, tag, bytes: mainBytes, verified: sums.has(spec.binName), source: "cache" };
    } catch (error) {
      const msg = String(error?.message ?? error);
      downloadState = { state: "error", asset: spec.binName, tag, bytes: 0, error: msg, at: Date.now() };
      return { ok: false, error: msg };
    }
  };

  if (isDefaultCall) {
    inflightDownload = run().finally(() => { inflightDownload = null; });
    return inflightDownload;
  }
  return run();
}

export async function ensureAndLaunchDesktop({ port, env = process.env, fetchFn = fetch, force = false, pluginDir = DEFAULT_PLUGIN_ROOT } = {}) {
  const existing = resolveDesktopBinary(process.platform, process.arch, env, { pluginDir });
  if (existing && !force) {
    return retryDesktop({ port });
  }
  const dl = await ensureDesktopBinary({ env, fetchFn, force, pluginDir });
  if (!dl.ok) {
    if (!dl.offline) {
      noteLaunch({ wanted: true, started: false, reason: dl.error || dl.reason || "桌面引擎下载失败" });
    }
    return { started: false, ...dl, status: desktopStatus() };
  }
  return retryDesktop({ port });
}

/** 进程还活着吗（Windows 上 Node 的 signal 0 走 OpenProcess）。
 *  EPERM 说明进程存在但不归我们管，按活着算。 */
export function desktopAlive(pid) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

/**
 * 拉起 HUD 桥。同步返回，`started:true` 的含义是「子进程已创建、拿到了 pid」——
 * 窗口是否真的出现要看进程能否活过启动期（调用方用 desktopAlive 回看）。
 * bin / spawnImpl 只给测试注入用：真实调用一律走 desktopBinary() + node 的 spawn。
 */
export function launchDesktop({ port, extraArgs = [], bin: binOverride = null, spawnImpl = spawn } = {}) {
  if (process.env.MAGPIE_HUD_DESKTOP_RETRY !== "1" && existsSync(failMarkPath(binOverride))) {
    return { started: false, reason: "skipped (desktop HUD failed before; delete the .failed mark beside the plugin to retry)" };
  }
  const bin = binOverride ?? desktopBinary();
  if (!bin) return { started: false, reason: "no binary (desktop-rust/ or desktop-native/; see desktop-rust/BUILD.md)" };
  if (!port) return { started: false, reason: "no service port" };
  // 只传端口，不传资源目录：原生桥自己取 /api/settings 与 /api/*，不加载页面。
  // 2026-11-16 之前这里连着传过一个 --assets，而那个变量从未声明——返回值里
  // 残留的 assets 就是这么来的（见 test/desktop.test.mjs 的回归用例）。
  try {
    const env = { ...process.env };
    if (process.platform === "win32" && !env.WEBVIEW2_USER_DATA_FOLDER) {
      const webviewDir = join(env.LOCALAPPDATA || tmpdir(), "magpie-hud", "webview");
      try { mkdirSync(webviewDir, { recursive: true }); } catch { /* ignore */ }
      env.WEBVIEW2_USER_DATA_FOLDER = webviewDir;
    }
    const child = spawnImpl(bin, ["--port", String(port), ...extraArgs], {
      detached: true,
      stdio: "ignore",
      windowsHide: false, // 它是个窗口，别藏起来
      env,
    });
    const childPid = child.pid;
    // 非 0 退出＝环境不支持，落标记不再重试。窗口被用户正常关掉或单实例复用退出是 0，不落标记。
    child.once("exit", (code) => {
      if (lastLaunch && lastLaunch.pid === childPid) {
        lastLaunch = { ...lastLaunch, exitCode: code };
      }
      if (code !== 0) {
        try { writeFileSync(failMarkPath(bin), JSON.stringify({ at: Date.now(), code }) + "\n"); } catch { /* 写不了就算了 */ }
      } else {
        // 正常退出说明这个二进制在本机是能跑的，清掉历史标记。
        try { rmSync(failMarkPath(bin), { force: true }); } catch { /* 忽略 */ }
      }
    });
    child.unref();
    return { started: true, pid: child.pid, bin };
  } catch (error) {
    return { started: false, reason: String(error?.message ?? error) };
  }
}
