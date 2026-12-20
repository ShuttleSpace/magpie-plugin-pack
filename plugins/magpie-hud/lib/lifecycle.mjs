// 鹊楼 (magpie-hud) 生命周期、标准更新、自动更新与安全卸载引擎。
//
// 职责：
//   1. 与宿主 Magpie 插件规范对齐：解析 plugins.json / settings.json / plugin-updates.json 与 magpie CLI；
//   2. 诚实识别当前安装形态（npm / github / local-git / local-dir / unregistered），绝不在本地开发仓库误执行破坏性覆盖；
//   3. 多源更新检测（npmmirror / npmjs / GitHub Releases / 宿主缓存），支持离线开关与频率缓存；
//   4. 安全更新编排（停桌面 HUD 释锁 → 执行更新 → 同步过期钩子 → 按需重启 HUD）；
//   5. 渐进式安全卸载（dry-run 预览清单 → 停 HUD → 清托管钩子 → 可选清理数据 → 注销插件）。
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { agentsRoot, atomicWriteJson } from "./delivery/claude.mjs";
import { channelRoot } from "./channel.mjs";
import { autoConnectAll, channelsOverview, syncInstalledHooks, uninstallAllHooks } from "./channel-auto.mjs";
import { clearFailMark, desktopBinary, desktopCacheDir, desktopStatus, retryDesktop, stopAllHudProcesses } from "./desktop.mjs";
import { readSettings, resetSettings, settingsPath, writeSettings } from "./settings.mjs";
import { listTodos, todosPath } from "./todos.mjs";
import { notesPath } from "./notes.mjs";
import { verifyManifestSignature } from "./updater-verify.mjs";
import { resolvePluginAssetRoot } from "./asset-root.mjs";
import {
  adaptiveTimeoutMs,
  getNetworkSnapshot,
  isCircuitOpen,
  recordNetworkFailure,
  recordNetworkSuccess,
  resetNetworkState,
} from "./network.mjs";

const HERE = dirname(fileURLToPath(import.meta.url)); // lib/
export const PLUGIN_ROOT = resolvePluginAssetRoot(resolve(HERE, ".."));
export const GITHUB_REPO = "hongmaple0820/magpie-plugin-pack";
export const RELEASE_TAG_PREFIX = "hud-v";

export function defaultExec(cmd, args = [], opts = {}) {
  const res = spawnSync(cmd, args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: opts.timeoutMs ?? 20_000,
    cwd: opts.cwd,
    env: opts.env,
  });
  return {
    ok: res.status === 0 && !res.error,
    status: res.status ?? (res.error ? 1 : 0),
    stdout: String(res.stdout ?? ""),
    stderr: String(res.stderr ?? res.error?.message ?? ""),
  };
}

export function parseSemver(input) {
  if (typeof input !== "string") return null;
  const clean = input.trim().replace(/^v/i, "");
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/.exec(clean);
  if (!m) return null;
  return {
    raw: `${m[1]}.${m[2]}.${m[3]}${m[4] ? "-" + m[4] : ""}`,
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ? m[4].split(".") : [],
  };
}

export function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return null;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
  if (pa.pre.length === 0) return 1; // 正式版大于预发布版
  if (pb.pre.length === 0) return -1;
  const len = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < len; i++) {
    const x = pa.pre[i];
    const y = pb.pre[i];
    if (x == null) return -1;
    if (y == null) return 1;
    const xn = /^\d+$/.test(x) ? Number(x) : null;
    const yn = /^\d+$/.test(y) ? Number(y) : null;
    if (xn != null && yn != null) {
      if (xn !== yn) return xn > yn ? 1 : -1;
    } else if (xn != null) {
      return -1;
    } else if (yn != null) {
      return 1;
    } else if (x !== y) {
      return x > y ? 1 : -1;
    }
  }
  return 0;
}

function readJsonSafe(file) {
  try {
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function readPackageMeta(pkgDir = PLUGIN_ROOT) {
  const pkg = readJsonSafe(join(pkgDir, "package.json")) ?? {};
  const nestPkgPath = resolve(pkgDir, "..", "magpie-nest", "package.json");
  const nestPkg = readJsonSafe(nestPkgPath);
  return {
    name: typeof pkg.name === "string" ? pkg.name : "magpie-hud",
    version: typeof pkg.version === "string" ? pkg.version : "0.0.0",
    magpieName: typeof pkg.magpie?.name === "string" ? pkg.magpie.name : "鹊楼",
    description: typeof pkg.description === "string" ? pkg.description : "",
    repositoryUrl: typeof pkg.repository?.url === "string" ? pkg.repository.url : `https://github.com/${GITHUB_REPO}`,
    nestVersion: typeof nestPkg?.version === "string" ? nestPkg.version : null,
    nestDir: nestPkg ? dirname(nestPkgPath) : null,
  };
}

export function magpieConfigDir(env = process.env) {
  if (env.MAGPIE_AGENTS_HOME) {
    return join(env.MAGPIE_AGENTS_HOME, ".config", "magpie");
  }
  const candidates = [];
  if (env.XDG_CONFIG_HOME) candidates.push(join(env.XDG_CONFIG_HOME, "magpie"));
  candidates.push(join(homedir(), ".config", "magpie"));
  if (env.APPDATA) candidates.push(join(env.APPDATA, "magpie"));
  return candidates.find((p) => existsSync(p)) ?? candidates[0];
}

const CLI_FIND_CACHE_MS = 15_000;
let cliFindCache = null; // { key, at, value }
let chinaMirrorCache = null; // { path, sig, value }

export function findMagpieCli(env = process.env, platform = process.platform) {
  if (env.MAGPIE_CLI && existsSync(env.MAGPIE_CLI)) return env.MAGPIE_CLI;
  const cacheKey = `${platform}\0${env.MAGPIE_CLI || ""}\0${env.PATH || env.Path || ""}\0${env.ProgramFiles || ""}\0${env["ProgramFiles(x86)"] || ""}\0${env.LOCALAPPDATA || ""}`;
  const now = Date.now();
  if (cliFindCache && cliFindCache.key === cacheKey && now - cliFindCache.at < CLI_FIND_CACHE_MS) {
    if (!cliFindCache.value || existsSync(cliFindCache.value)) {
      return cliFindCache.value;
    }
  }
  const binNames = platform === "win32"
    ? ["magpie.exe", "magpie-windows-amd64.exe", "magpie.cmd"]
    : ["magpie"];
  const pathDirs = String(env.PATH || env.Path || "").split(platform === "win32" ? ";" : ":").filter(Boolean);
  let found = null;
  for (const dir of pathDirs) {
    for (const name of binNames) {
      const p = join(dir, name);
      if (existsSync(p)) { found = p; break; }
    }
    if (found) break;
  }
  if (!found && platform === "win32") {
    const extras = [
      env.ProgramFiles ? join(env.ProgramFiles, "magpie-windows-amd64.exe") : null,
      env["ProgramFiles(x86)"] ? join(env["ProgramFiles(x86)"], "magpie-windows-amd64.exe") : null,
      env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "magpie", "magpie-windows-amd64.exe") : null,
    ].filter(Boolean);
    for (const p of extras) {
      if (existsSync(p)) { found = p; break; }
    }
  }
  cliFindCache = { key: cacheKey, at: now, value: found };
  return found;
}

/** 轻量读取宿主 settings.json 的 chinaMirror 标志：按文件 stat 签名缓存，绝不扫全 PATH。 */
export function readHostChinaMirror(env = process.env) {
  const settingsFile = join(magpieConfigDir(env), "settings.json");
  let sig = "missing";
  try {
    const st = statSync(settingsFile);
    sig = `${st.size}:${st.mtimeMs}`;
  } catch {
    chinaMirrorCache = { path: settingsFile, sig: "missing", value: false };
    return false;
  }
  if (chinaMirrorCache && chinaMirrorCache.path === settingsFile && chinaMirrorCache.sig === sig) {
    return chinaMirrorCache.value;
  }
  const hostSettings = readJsonSafe(settingsFile) ?? {};
  const value = Boolean(hostSettings.chinaMirror);
  chinaMirrorCache = { path: settingsFile, sig, value };
  return value;
}

function matchPluginSpec(spec, pluginName) {
  if (typeof spec !== "string" || !spec) return false;
  const norm = spec.replace(/\\/g, "/").toLowerCase();
  const needle = pluginName.toLowerCase();
  if (norm === needle || norm === `npm:${needle}`) return true;
  if (norm.startsWith(`${needle}@`) || norm.startsWith(`npm:${needle}@`)) return true;
  if (norm.includes(`/${needle}`) || norm.endsWith(needle)) return true;
  return false;
}

export function stripSpecTag(spec) {
  if (typeof spec !== "string") return "";
  if (spec.startsWith("npm:")) return spec.slice(4).replace(/@[^@/]+$/, "");
  if (/^@[^/]+\/[^@]+@/.test(spec)) return spec.replace(/@[^@]+$/, "");
  if (!spec.startsWith("github:") && !/^[a-zA-Z]:[\\/]|^\.|^\//.test(spec)) {
    return spec.replace(/@[^@/]+$/, "");
  }
  return spec;
}

export function readHostContext(env = process.env) {
  const dir = magpieConfigDir(env);
  const pluginsFile = join(dir, "plugins.json");
  const settingsFile = join(dir, "settings.json");
  const updatesFile = join(dir, "plugin-updates.json");

  const pluginsJson = readJsonSafe(pluginsFile);
  const list = Array.isArray(pluginsJson?.plugins) ? pluginsJson.plugins : [];
  const hudEntry = list.find((e) => matchPluginSpec(e?.spec, "magpie-hud")) ?? null;
  const nestEntry = list.find((e) => matchPluginSpec(e?.spec, "magpie-nest")) ?? null;

  const hostSettings = readJsonSafe(settingsFile) ?? {};
  const updatesJson = readJsonSafe(updatesFile) ?? {};
  const updatedList = Array.isArray(updatesJson.updated) ? updatesJson.updated : [];
  const looked = updatesJson.looked && typeof updatesJson.looked === "object" ? updatesJson.looked : {};

  const hudUpdated = updatedList.filter((u) => matchPluginSpec(u?.package, "magpie-hud")).slice(-3);
  const hudLookedKey = Object.keys(looked).find((k) => matchPluginSpec(k, "magpie-hud")) ?? null;

  return {
    configDir: dir,
    cliPath: findMagpieCli(env),
    registered: Boolean(hudEntry),
    entry: hudEntry ? {
      spec: String(hudEntry.spec || ""),
      autoupdate: hudEntry.autoupdate ?? "default",
      disabled: Boolean(hudEntry.disabled),
    } : null,
    nestRegistered: Boolean(nestEntry),
    nestEntry: nestEntry ? {
      spec: String(nestEntry.spec || ""),
      autoupdate: nestEntry.autoupdate ?? "default",
      disabled: Boolean(nestEntry.disabled),
    } : null,
    updateEveryMinutes: Number.isFinite(hostSettings.updateEvery) ? hostSettings.updateEvery : null,
    chinaMirror: Boolean(hostSettings.chinaMirror),
    hostCheckedAt: typeof updatesJson.checked === "string" ? updatesJson.checked : null,
    hostWaiting: updatesJson.waiting ?? null,
    hostUpdatedHistory: hudUpdated,
    hostLooked: hudLookedKey ? { key: hudLookedKey, ...looked[hudLookedKey] } : null,
  };
}

function findGitRoot(startDir) {
  let cur = resolve(startDir);
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(cur, ".git"))) return cur;
    const parent = dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return null;
}

function isLocalPathSpec(spec) {
  if (typeof spec !== "string" || !spec) return false;
  return /^[a-zA-Z]:[\\/]|^\.{1,2}[\\/]|^\//.test(spec) || (!spec.startsWith("github:") && !spec.startsWith("npm:") && existsSync(spec));
}

export function detectInstallMode(pkgDir = PLUGIN_ROOT, pluginEntry = null, execFn = defaultExec) {
  const spec = typeof pluginEntry?.spec === "string" ? pluginEntry.spec : null;
  if (spec && spec.startsWith("github:")) {
    return {
      mode: "github",
      label: "GitHub 仓库托管",
      canAutoApply: true,
      spec,
      dirty: false,
      branch: null,
      repoRoot: null,
    };
  }
  if (spec && !isLocalPathSpec(spec)) {
    return {
      mode: "npm",
      label: "npm 包托管安装",
      canAutoApply: true,
      spec,
      dirty: false,
      branch: null,
      repoRoot: null,
    };
  }

  const gitRoot = findGitRoot(pkgDir);
  if (gitRoot) {
    let dirty = false;
    let branch = null;
    try {
      const br = execFn("git", ["-C", gitRoot, "rev-parse", "--abbrev-ref", "HEAD"]);
      if (br.ok) branch = br.stdout.trim() || null;
      const st = execFn("git", ["-C", gitRoot, "status", "--porcelain"]);
      if (st.ok) dirty = st.stdout.trim().length > 0;
    } catch { /* ignore */ }
    return {
      mode: "local-git",
      label: "本地 Git 开发仓库",
      canAutoApply: false,
      spec,
      dirty,
      branch,
      repoRoot: gitRoot,
    };
  }

  if (spec) {
    return {
      mode: "local-dir",
      label: "本地文件夹就地加载",
      canAutoApply: false,
      spec,
      dirty: false,
      branch: null,
      repoRoot: null,
    };
  }

  return {
    mode: "unregistered",
    label: "未在 Magpie 登记（独立目录）",
    canAutoApply: false,
    spec: null,
    dirty: false,
    branch: null,
    repoRoot: null,
  };
}

function updateCachePath(env = process.env) {
  return join(agentsRoot(env), "update-cache.json");
}

function summarizeReleaseBody(body) {
  if (typeof body !== "string" || !body.trim()) return "";
  return body
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trimEnd())
    .filter((l) => !/^!\[|^<!--/.test(l.trim()))
    .join("\n")
    .trim()
    .slice(0, 600);
}

async function fetchJsonWithTimeout(url, fetchFn, timeoutMs = 4500, headers = {}) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  timer.unref?.();
  try {
    const res = await fetchFn(url, {
      signal: ac.signal,
      headers: {
        "accept": "application/json",
        "user-agent": "magpie-hud-lifecycle/1.0",
        ...headers,
      },
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* ignore */ }
    return { ok: res.ok, status: res.status, json };
  } catch (error) {
    return { ok: false, status: 0, error: String(error?.message ?? error) };
  } finally {
    clearTimeout(timer);
  }
}

function buildUpdatePayload({ currentVersion, remoteSources, host, offline, cached = false, checkedAt }) {
  let latestVersion = null;
  let releaseUrl = `https://github.com/${GITHUB_REPO}/releases`;
  let releaseNotes = "";
  let publishedAt = null;
  let sourceUsed = null;

  for (const s of remoteSources) {
    if (s.status !== "ok" || !s.version) continue;
    if (!latestVersion || compareSemver(s.version, latestVersion) > 0) {
      latestVersion = s.version;
      sourceUsed = s.id;
    }
    if (s.releaseUrl) releaseUrl = s.releaseUrl;
    if (s.notes && !releaseNotes) releaseNotes = s.notes;
    if (s.publishedAt && !publishedAt) publishedAt = s.publishedAt;
  }

  const hostLatest = host?.hostUpdatedHistory?.[host.hostUpdatedHistory.length - 1]?.to ?? null;
  if (hostLatest && (!latestVersion || compareSemver(hostLatest, latestVersion) > 0)) {
    latestVersion = hostLatest;
    sourceUsed = sourceUsed || "magpie-host";
  }

  const cmp = latestVersion ? compareSemver(latestVersion, currentVersion) : null;
  const available = cmp === 1;

  return {
    currentVersion,
    latestVersion: latestVersion || currentVersion,
    available,
    offline,
    cached,
    checkedAt,
    sourceUsed,
    releaseUrl,
    releaseNotes,
    publishedAt,
    sources: remoteSources,
  };
}

export async function checkForUpdates({
  force = false,
  settings = readSettings(),
  env = process.env,
  fetchFn = fetch,
  pkgDir = PLUGIN_ROOT,
  nowFn = () => Date.now(),
} = {}) {
  const pkg = readPackageMeta(pkgDir);
  const host = readHostContext(env);
  const cacheFile = updateCachePath(env);
  const cachedData = readJsonSafe(cacheFile);
  const updCfg = settings?.updates ?? {};
  const intervalMs = Math.max(0, Number(updCfg.checkIntervalHours ?? 6)) * 3_600_000;
  const now = nowFn();

  const netSnap = getNetworkSnapshot({ settings, env });
  const offline = env.MAGPIE_HUD_OFFLINE === "1" || env.MAGPIE_HUD_INTEL_OFFLINE === "1" || netSnap.profile === "offline";
  if (offline) {
    const cachedSources = Array.isArray(cachedData?.sources) ? cachedData.sources : [];
    const out = buildUpdatePayload({
      currentVersion: pkg.version,
      remoteSources: cachedSources,
      host,
      offline: true,
      cached: Boolean(cachedData),
      checkedAt: cachedData?.checkedAt ?? now,
    });
    return out;
  }

  if (!force && cachedData && cachedData.currentVersion === pkg.version && intervalMs > 0 && now - (cachedData.checkedAt || 0) < intervalMs) {
    return { ...cachedData, cached: true, offline: false };
  }

  if (!force && updCfg.autoCheck === false && cachedData) {
    return { ...cachedData, cached: true, offline: false };
  }

  const preferCn = updCfg.useMirror === "cn" || (updCfg.useMirror !== "official" && (host.chinaMirror || netSnap.recommendedMirror === "cn"));
  const npmPrimary = preferCn
    ? { id: "npmmirror", label: "npm 国内镜像", url: `https://registry.npmmirror.com/${encodeURIComponent(pkg.name)}/latest` }
    : { id: "npmjs", label: "npm 官方源", url: `https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/latest` };
  const npmFallback = preferCn
    ? { id: "npmjs", label: "npm 官方源", url: `https://registry.npmjs.org/${encodeURIComponent(pkg.name)}/latest` }
    : { id: "npmmirror", label: "npm 国内镜像", url: `https://registry.npmmirror.com/${encodeURIComponent(pkg.name)}/latest` };

  const ghUrl = `https://api.github.com/repos/${GITHUB_REPO}/releases?per_page=10`;
  const useCustomFetch = typeof fetchFn === "function" && fetchFn !== fetch;

  const probeNpm = async (spec) => {
    if (!force && !useCustomFetch && isCircuitOpen(spec.id)) {
      return { id: spec.id, label: spec.label, status: "circuit-open", error: "熔断冷却中（已跳过防阻塞）", checkedAt: now };
    }
    const t0 = Date.now();
    const r = await fetchJsonWithTimeout(spec.url, fetchFn, adaptiveTimeoutMs(spec.id, { settings, env }));
    if (r.ok && r.json?.version) {
      recordNetworkSuccess(spec.id, Date.now() - t0);
      return { id: spec.id, label: spec.label, status: "ok", version: String(r.json.version), checkedAt: now };
    }
    if (r.status === 404) {
      return { id: spec.id, label: spec.label, status: "not-published", error: "尚未发布到该 npm 仓库", checkedAt: now };
    }
    recordNetworkFailure(spec.id, r.error || `HTTP ${r.status}`);
    return { id: spec.id, label: spec.label, status: "error", error: r.error || `HTTP ${r.status}`, checkedAt: now };
  };

  const probeGitHub = async () => {
    if (!force && !useCustomFetch && isCircuitOpen("github")) {
      return { id: "github", label: "GitHub Releases", status: "circuit-open", error: "熔断冷却中（已跳过防阻塞）", checkedAt: now };
    }
    const t0 = Date.now();
    const r = await fetchJsonWithTimeout(ghUrl, fetchFn, adaptiveTimeoutMs("github", { settings, env }));
    if (r.ok && Array.isArray(r.json)) {
      recordNetworkSuccess("github", Date.now() - t0);
      const rel = r.json.find((item) => !item.draft && typeof item.tag_name === "string" && item.tag_name.startsWith(RELEASE_TAG_PREFIX));
      if (!rel) {
        return { id: "github", label: "GitHub Releases", status: "not-published", error: "未找到 hud-v* 正式发行版", checkedAt: now };
      }
      const ver = rel.tag_name.slice(RELEASE_TAG_PREFIX.length).replace(/^v/, "");
      return {
        id: "github",
        label: "GitHub Releases",
        status: "ok",
        version: ver,
        releaseUrl: rel.html_url || `https://github.com/${GITHUB_REPO}/releases/tag/${rel.tag_name}`,
        notes: summarizeReleaseBody(rel.body),
        publishedAt: rel.published_at || null,
        checkedAt: now,
      };
    }
    if (r.status === 403 || r.status === 429) {
      return { id: "github", label: "GitHub Releases", status: "rate-limited", error: `GitHub API 限流 (HTTP ${r.status})`, checkedAt: now };
    }
    recordNetworkFailure("github", r.error || `HTTP ${r.status}`);
    return { id: "github", label: "GitHub Releases", status: "error", error: r.error || `HTTP ${r.status}`, checkedAt: now };
  };

  const [primaryNpmRes, ghRes] = await Promise.all([probeNpm(npmPrimary), probeGitHub()]);
  const sources = [primaryNpmRes];
  if (primaryNpmRes.status !== "ok") {
    sources.push(await probeNpm(npmFallback));
  }
  sources.push(ghRes);

  const out = buildUpdatePayload({
    currentVersion: pkg.version,
    remoteSources: sources,
    host,
    offline: false,
    cached: false,
    checkedAt: now,
  });

  try {
    atomicWriteJson(cacheFile, out);
  } catch { /* ignore cache write error */ }

  return out;
}

function dirSizeStats(dir) {
  let files = 0;
  let bytes = 0;
  if (!existsSync(dir)) return { files, bytes };
  const walk = (d) => {
    for (const ent of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, ent.name);
      if (ent.isDirectory()) walk(p);
      else {
        files++;
        try { bytes += statSync(p).size; } catch { /* ignore */ }
      }
    }
  };
  walk(dir);
  return { files, bytes };
}

export function getDataStats(env = process.env) {
  const dir = agentsRoot(env);
  const managedNames = ["hud-settings.json", "update-cache.json", "quota-history.jsonl", "intel-cache.json", "channel", "bin"];
  const managedFiles = [];
  let fileCount = 0;
  let totalBytes = 0;

  for (const name of managedNames) {
    const p = join(dir, name);
    if (!existsSync(p)) continue;
    try {
      const st = statSync(p);
      if (st.isDirectory()) {
        const sub = dirSizeStats(p);
        fileCount += sub.files;
        totalBytes += sub.bytes;
        managedFiles.push({ name, path: p, files: sub.files, bytes: sub.bytes });
      } else {
        fileCount++;
        totalBytes += st.size;
        managedFiles.push({ name, path: p, files: 1, bytes: st.size });
      }
    } catch { /* ignore */ }
  }

  return { dir, exists: existsSync(dir), fileCount, totalBytes, managedFiles };
}

let lifecycleMemo = null; // { at, key, value }
const LIFECYCLE_CACHE_MS = 25_000;

export function invalidateLifecycleCache() {
  lifecycleMemo = null;
  cliFindCache = null;
  chinaMirrorCache = null;
}

export async function getLifecycleStatus({
  forceCheck = false,
  settings = readSettings(),
  env = process.env,
  fetchFn = fetch,
  execFn = defaultExec,
  pkgDir = PLUGIN_ROOT,
  nowFn = () => Date.now(),
  root = channelRoot(env),
} = {}) {
  const isDefault = fetchFn === fetch && execFn === defaultExec && pkgDir === PLUGIN_ROOT && !env.MAGPIE_AGENTS_HOME;
  const memoKey = `${pkgDir}:${root}:${Boolean(settings?.updates?.autoCheck)}`;
  if (!forceCheck && isDefault && lifecycleMemo && lifecycleMemo.key === memoKey && nowFn() - lifecycleMemo.at < LIFECYCLE_CACHE_MS) {
    return {
      ...lifecycleMemo.value,
      at: nowFn(),
      desktop: desktopStatus(),
    };
  }

  const pkg = readPackageMeta(pkgDir);
  const host = readHostContext(env);
  const install = detectInstallMode(pkgDir, host.entry, execFn);
  const update = await checkForUpdates({ force: forceCheck, settings, env, fetchFn, pkgDir, nowFn });
  const overview = channelsOverview(env, root);
  const hooked = overview.hooked ?? [];
  const installedCount = hooked.filter((h) => h.installed).length;
  const outdatedCount = hooked.filter((h) => h.needsUpdate).length;
  const detectedCount = hooked.filter((h) => h.detected).length;

  const out = {
    at: nowFn(),
    package: pkg,
    host,
    install,
    update,
    hooks: {
      hooked,
      installedCount,
      outdatedCount,
      detectedCount,
    },
    desktop: desktopStatus(),
    data: getDataStats(env),
  };
  if (isDefault) {
    lifecycleMemo = { at: nowFn(), key: memoKey, value: out };
  }
  return out;
}

export async function applyPluginUpdate({
  settings = readSettings(),
  env = process.env,
  execFn = defaultExec,
  pkgDir = PLUGIN_ROOT,
  root = channelRoot(env),
  stopDesktopFn = stopAllHudProcesses,
  startDesktopFn = retryDesktop,
  port = 3477,
} = {}) {
  const pkg = readPackageMeta(pkgDir);
  const host = readHostContext(env);
  const install = detectInstallMode(pkgDir, host.entry, execFn);
  const steps = [];
  const wasDesktopAlive = desktopStatus().alive;
  let manualRequired = false;
  let command = null;

  // 1. 先停桌面 HUD，解除 Windows .exe 文件占用
  let stoppedHud = false;
  if (wasDesktopAlive || desktopBinary() != null) {
    try {
      const stopRes = stopDesktopFn({ keepWanted: true });
      stoppedHud = Boolean(stopRes?.stopped);
      steps.push({
        id: "stop-hud",
        label: "停止桌面 HUD 浮窗释放文件锁",
        status: "done",
        detail: stoppedHud ? "已优雅关闭运行中的桌面 HUD 进程" : "桌面 HUD 当前未在运行",
      });
    } catch (error) {
      steps.push({
        id: "stop-hud",
        label: "停止桌面 HUD 浮窗释放文件锁",
        status: "failed",
        detail: String(error?.message ?? error),
      });
    }
  } else {
    steps.push({ id: "stop-hud", label: "停止桌面 HUD 浮窗释放文件锁", status: "skipped", detail: "未检测到桌面二进制" });
  }

  // 2. 按安装形态执行更新
  let upgradeOk = false;
  if (install.mode === "npm" || install.mode === "github") {
    command = host.cliPath ? `"${host.cliPath}" plugin update` : "magpie plugin update";
    if (!host.cliPath) {
      manualRequired = true;
      steps.push({
        id: "upgrade-pkg",
        label: "通过 Magpie 升级插件包",
        status: "failed",
        detail: "未在 PATH 中找到 magpie CLI，请复制下方命令手动执行（或在 Magpie GUI 插件页点检查更新）。",
      });
    } else {
      const res = execFn(host.cliPath, ["plugin", "update"], { env, timeoutMs: 60_000 });
      if (res.ok) {
        upgradeOk = true;
        steps.push({ id: "upgrade-pkg", label: "通过 Magpie 升级插件包", status: "done", detail: "已调用 magpie plugin update 完成更新" });
      } else {
        manualRequired = true;
        steps.push({
          id: "upgrade-pkg",
          label: "通过 Magpie 升级插件包",
          status: "failed",
          detail: (res.stderr || res.stdout || "magpie plugin update 返回非零状态").trim().slice(0, 240),
        });
      }
    }
  } else if (install.mode === "local-git") {
    command = `git -C "${install.repoRoot}" pull --ff-only`;
    if (install.dirty) {
      manualRequired = true;
      steps.push({
        id: "upgrade-pkg",
        label: "安全保护：拉取 Git 最新提交",
        status: "failed",
        detail: `检测到本地仓库（${install.branch || "当前分支"}）有未提交改动，已自动跳过拉取以免覆盖你的代码。`,
      });
    } else {
      const pullRes = execFn("git", ["-C", install.repoRoot, "pull", "--ff-only"], { env, timeoutMs: 45_000 });
      if (pullRes.ok) {
        upgradeOk = true;
        steps.push({
          id: "upgrade-pkg",
          label: "拉取 Git 最新提交 (--ff-only)",
          status: "done",
          detail: pullRes.stdout.trim() || "本地仓库已同步至最新",
        });
      } else {
        manualRequired = true;
        steps.push({
          id: "upgrade-pkg",
          label: "拉取 Git 最新提交 (--ff-only)",
          status: "failed",
          detail: (pullRes.stderr || pullRes.stdout || "git pull 失败").trim().slice(0, 240),
        });
      }
    }
  } else {
    manualRequired = true;
    command = `magpie plugin add ${pkg.name}@latest`;
    steps.push({
      id: "upgrade-pkg",
      label: "升级插件本体",
      status: "skipped",
      detail: "当前以离线目录方式加载，请前往 GitHub Releases 下载新版本压缩包覆盖，或执行下方命令切换为托管包。",
    });
  }

  // 3. 同步所有已安装但过期的 Agent 钩子
  const syncRes = syncInstalledHooks(root, env);
  steps.push({
    id: "sync-hooks",
    label: "同步已安装的 Agent 钩子",
    status: syncRes.ok ? "done" : "failed",
    detail: `更新 ${syncRes.summary.updated} 路，跳过 ${syncRes.summary.skipped} 路${syncRes.summary.failed ? `，失败 ${syncRes.summary.failed} 路` : ""}`,
  });

  // 4. 若原本已启用桌面 HUD 且刚刚停过它，恢复拉起
  let restartedHud = false;
  if (settings?.enabled !== false && (wasDesktopAlive || upgradeOk) && desktopBinary() != null && port) {
    try {
      const stRes = startDesktopFn({ port });
      restartedHud = Boolean(stRes?.started);
      steps.push({
        id: "restart-hud",
        label: "恢复桌面 HUD 浮窗",
        status: restartedHud ? "done" : "skipped",
        detail: restartedHud ? `已重新拉起 HUD（PID ${stRes.pid}）` : (stRes?.reason || "未拉起"),
      });
    } catch (error) {
      steps.push({ id: "restart-hud", label: "恢复桌面 HUD 浮窗", status: "failed", detail: String(error?.message ?? error) });
    }
  }

  const lifecycle = await getLifecycleStatus({ forceCheck: upgradeOk, settings, env, execFn, pkgDir, root });
  return {
    ok: !steps.some((s) => s.status === "failed"),
    upgraded: upgradeOk,
    manualRequired,
    command,
    restartedHud,
    steps,
    lifecycle,
  };
}

export function setHostAutoUpdate({
  target = "magpie-hud",
  mode = "default",
  env = process.env,
  execFn = defaultExec,
  pkgDir = PLUGIN_ROOT,
} = {}) {
  if (!["on", "off", "default"].includes(mode)) {
    return { ok: false, error: "autoUpdate 模式只支持 on / off / default。" };
  }
  if (!["magpie-hud", "magpie-nest"].includes(target)) {
    return { ok: false, error: "只支持设置 magpie-hud 或 magpie-nest。" };
  }
  const host = readHostContext(env);
  const entry = target === "magpie-nest" ? host.nestEntry : host.entry;
  if (!entry) {
    return { ok: false, error: `${target} 尚未在 Magpie 的 plugins.json 中登记。` };
  }
  if (isLocalPathSpec(entry.spec) || (!host.cliPath && detectInstallMode(pkgDir, entry, execFn).mode.startsWith("local-"))) {
    return {
      ok: false,
      error: "当前插件以本地文件夹路径加载，Magpie 宿主的 autoupdate 仅对 npm / GitHub 托管包生效；本地版可通过鹊楼内「自动检查更新」或 git pull 同步。",
    };
  }
  if (!host.cliPath) {
    return {
      ok: false,
      error: "未在 PATH 找到 magpie CLI，请手动执行命令。",
      command: `magpie plugin autoupdate ${stripSpecTag(entry.spec) || target} ${mode}`,
    };
  }
  const pkgRef = stripSpecTag(entry.spec) || target;
  const res = execFn(host.cliPath, ["plugin", "autoupdate", pkgRef, mode], { env, timeoutMs: 15_000 });
  if (!res.ok) {
    return { ok: false, error: (res.stderr || res.stdout || "设置失败").trim() };
  }
  return { ok: true, target, mode, host: readHostContext(env) };
}

export function planUninstall({ env = process.env, root = channelRoot(env), pkgDir = PLUGIN_ROOT } = {}) {
  const pkg = readPackageMeta(pkgDir);
  const host = readHostContext(env);
  const desktop = desktopStatus();
  const overview = channelsOverview(env, root);
  const installedHooks = (overview.hooked ?? []).filter((h) => h.installed);
  const data = getDataStats(env);
  const removeTarget = host.entry?.spec ? stripSpecTag(host.entry.spec) || pkg.name : pkg.name;

  return {
    ok: true,
    dryRun: true,
    package: pkg,
    desktop: {
      alive: desktop.alive,
      pid: desktop.pid,
      binary: desktop.binary,
    },
    hooks: installedHooks.map((h) => ({ id: h.id, name: h.name, path: h.path })),
    data,
    host: {
      registered: host.registered,
      spec: host.entry?.spec ?? null,
      cliPath: host.cliPath,
      rmCommand: `magpie plugin rm ${JSON.stringify(removeTarget)}`,
    },
  };
}

export async function executeUninstall({
  stopDesktop = true,
  removeHooks = true,
  removeData = false,
  unregisterPlugin = true,
  env = process.env,
  root = channelRoot(env),
  pkgDir = PLUGIN_ROOT,
  execFn = defaultExec,
  stopDesktopFn = stopAllHudProcesses,
} = {}) {
  const plan = planUninstall({ env, root, pkgDir });
  const steps = [];
  let manualCommand = null;

  // 1. 停止桌面 HUD + 清空失败标记
  if (stopDesktop) {
    try {
      const stopRes = stopDesktopFn({ keepWanted: false });
      clearFailMark();
      steps.push({
        id: "stop-hud",
        label: "停止桌面 HUD 与小鹊浮窗",
        status: "done",
        detail: stopRes.stopped ? "已终止桌面 HUD 进程并解除文件占用" : "桌面 HUD 未在运行（已清理残留状态）",
      });
    } catch (error) {
      steps.push({ id: "stop-hud", label: "停止桌面 HUD 与小鹊浮窗", status: "failed", detail: String(error?.message ?? error) });
    }
  } else {
    steps.push({ id: "stop-hud", label: "停止桌面 HUD 与小鹊浮窗", status: "skipped", detail: "已跳过" });
  }

  // 2. 卸载三路托管 Agent 钩子
  if (removeHooks) {
    const hookRes = uninstallAllHooks(root, env);
    steps.push({
      id: "remove-hooks",
      label: "安全卸载 Agent 托管钩子（保留既有配置）",
      status: hookRes.ok ? "done" : "failed",
      detail: `已卸载 ${hookRes.summary.removed} 路钩子，跳过 ${hookRes.summary.skipped} 路未接入客户端`,
    });
  } else {
    steps.push({ id: "remove-hooks", label: "安全卸载 Agent 托管钩子", status: "skipped", detail: "按用户选择保留已接入钩子" });
  }

  // 3. 可选清理鹊楼个人配置与统计缓存（默认不删，充分尊重用户数据）
  if (removeData) {
    let removedCount = 0;
    const errors = [];
    for (const item of plan.data.managedFiles) {
      try {
        rmSync(item.path, { recursive: true, force: true });
        removedCount++;
      } catch (error) {
        errors.push(`${item.name}: ${error?.message ?? error}`);
      }
    }
    steps.push({
      id: "remove-data",
      label: "清除个人设置与统计缓存",
      status: errors.length === 0 ? "done" : "failed",
      detail: errors.length === 0 ? `已清理 ${removedCount} 项鹊楼托管数据` : errors.join("; "),
    });
  } else {
    steps.push({
      id: "remove-data",
      label: "个人设置与历史统计数据",
      status: "skipped",
      detail: `已保留在 ${plan.data.dir}（下次重装即刻恢复）`,
    });
  }

  // 4. 从 Magpie 注销插件
  if (unregisterPlugin) {
    if (!plan.host.registered) {
      steps.push({ id: "unregister", label: "从 Magpie 插件列表注销", status: "skipped", detail: "未在 Magpie plugins.json 中登记" });
    } else if (!plan.host.cliPath) {
      manualCommand = plan.host.rmCommand;
      steps.push({
        id: "unregister",
        label: "从 Magpie 插件列表注销",
        status: "skipped",
        detail: "未检测到 magpie CLI，请复制下方命令或在 Magpie「插件 → 已安装」中点击移除。",
      });
    } else {
      const targetArg = stripSpecTag(plan.host.spec) || plan.package.name;
      let rmRes = execFn(plan.host.cliPath, ["plugin", "rm", targetArg], { env, timeoutMs: 20_000 });
      if (!rmRes.ok && targetArg !== plan.package.name) {
        rmRes = execFn(plan.host.cliPath, ["plugin", "rm", plan.package.name], { env, timeoutMs: 20_000 });
      }
      if (rmRes.ok) {
        steps.push({ id: "unregister", label: "从 Magpie 插件列表注销", status: "done", detail: `已移除 ${basename(plan.host.spec || plan.package.name)}` });
      } else {
        manualCommand = plan.host.rmCommand;
        steps.push({
          id: "unregister",
          label: "从 Magpie 插件列表注销",
          status: "failed",
          detail: (rmRes.stderr || rmRes.stdout || "magpie plugin rm 执行失败，请使用下方命令或在 GUI 移除").trim().slice(0, 200),
        });
      }
    }
  } else {
    steps.push({ id: "unregister", label: "从 Magpie 插件列表注销", status: "skipped", detail: "已保留插件登记" });
  }

  return {
    ok: !steps.some((s) => s.status === "failed"),
    dryRun: false,
    steps,
    manualCommand,
  };
}

/**
 * 13 维深度自检（Doctor）：排查配置损坏、桌面引擎残留失败标记、Agent 钩子漂移、
 * 通道目录过期临时文件、JSON 缓存损坏、旧版二进制缓存冗余、宿主数据对齐、待办存储、
 * 网络画像、便签与小鹊对话记忆、语音就绪度及全局快捷键合法性。
 */
export function runDoctor({ env = process.env, pkgDir = PLUGIN_ROOT, root = channelRoot(env) } = {}) {
  const checks = [];
  const pkg = readPackageMeta(pkgDir);
  const host = readHostContext(env);
  const desk = desktopStatus();

  // 1. 配置文件完整性
  const sPath = settingsPath();
  let settingsOk = true;
  let settingsDetail = "默认配置（尚未写入自定义文件）";
  if (existsSync(sPath)) {
    try {
      const raw = JSON.parse(readFileSync(sPath, "utf8"));
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("root is not object");
      settingsOk = true;
      settingsDetail = `配置正常（${sPath}）`;
    } catch (err) {
      settingsOk = false;
      settingsDetail = `配置文件损坏：${String(err?.message ?? err)}`;
    }
  }
  checks.push({
    id: "settings-integrity",
    label: "HUD 配置文件完整性",
    status: settingsOk ? "ok" : "bad",
    detail: settingsDetail,
    healable: !settingsOk,
  });

  // 2. 桌面引擎与失败抑制状态
  const settings = readSettings();
  let deskStatus = "ok";
  let deskDetail = desk.alive
    ? `运行中（PID ${desk.pid} · ${desk.binary || "native"}）`
    : desk.binary
      ? `就绪（${desk.binary}）`
      : "未检测到本地原生二进制（将按需下载或使用网页模式）";
  let deskHealable = false;
  if (desk.failMark) {
    deskStatus = "bad";
    deskDetail = `存在失败抑制标记（退出码 ${desk.failMark.code ?? "?"}），导致桌面 HUD 跳过拉起`;
    deskHealable = true;
  } else if (settings.enabled !== false && desk.binary && !desk.alive && desk.wanted) {
    deskStatus = "warn";
    deskDetail = `已启用桌面 HUD 但进程未在运行（${desk.reason || "待拉起"}）`;
    deskHealable = true;
  }
  checks.push({
    id: "desktop-engine",
    label: "桌面原生 HUD 引擎",
    status: deskStatus,
    detail: deskDetail,
    healable: deskHealable,
  });

  // 3. 三路 Agent 托管钩子健康度
  const overview = channelsOverview(env, root);
  const hooked = overview.hooked ?? [];
  const outdated = hooked.filter((h) => h.needsUpdate);
  const unhooked = hooked.filter((h) => h.detected && !h.installed);
  let hookStatus = "ok";
  let hookDetail = `已接入 ${hooked.filter((h) => h.installed).length} 路托管通道`;
  let hookHealable = false;
  if (outdated.length > 0) {
    hookStatus = "warn";
    hookDetail = `${outdated.map((h) => h.name).join(" / ")} 钩子脚本版本过期，需同步更新`;
    hookHealable = true;
  } else if (unhooked.length > 0 && settings.autoConnectChannels !== false) {
    hookStatus = "warn";
    hookDetail = `检测到 ${unhooked.map((h) => h.name).join(" / ")} 尚未接入实时通道`;
    hookHealable = true;
  }
  checks.push({
    id: "agent-hooks",
    label: "Agent 实时通道与钩子",
    status: hookStatus,
    detail: hookDetail,
    healable: hookHealable,
  });

  // 4. 通道目录卫生（残留 .tmp 与 >15 分钟陈旧未处理审批卡）
  let staleTmp = 0;
  let staleAsks = 0;
  const now = Date.now();
  for (const sub of ["asks", "sessions"]) {
    const dir = join(root, sub);
    if (!existsSync(dir)) continue;
    try {
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        const st = statSync(p);
        if (f.includes(".tmp") && now - st.mtimeMs > 60_000) staleTmp++;
        else if (sub === "asks" && f.endsWith(".json") && !f.includes(".tmp") && now - st.mtimeMs > 15 * 60_000) staleAsks++;
      }
    } catch { /* ignore */ }
  }
  const chDirty = staleTmp + staleAsks > 0;
  checks.push({
    id: "channel-hygiene",
    label: "通道目录与审批队列卫生",
    status: chDirty ? "warn" : "ok",
    detail: chDirty ? `发现 ${staleTmp} 个残留临时文件、${staleAsks} 张超期审批卡` : "通道目录干净，无滞留碎片",
    healable: chDirty,
  });

  // 5. 本地解析缓存完整性（sessions-cache / tokens-cache / update-cache）
  const home = env.MAGPIE_AGENTS_HOME || homedir();
  const cacheFiles = [
    process.env.MAGPIE_HUD_SESSIONS_CACHE || join(home, ".magpie-hud", "sessions-cache.json"),
    process.env.MAGPIE_AGENTS_TOKEN_CACHE || join(agentsRoot(env), "tokens-cache.json"),
    updateCachePath(env),
  ];
  const badCaches = [];
  for (const cf of cacheFiles) {
    if (!existsSync(cf)) continue;
    try {
      const parsed = JSON.parse(readFileSync(cf, "utf8"));
      if (!parsed || typeof parsed !== "object") badCaches.push(cf);
    } catch {
      badCaches.push(cf);
    }
  }
  checks.push({
    id: "cache-integrity",
    label: "扫描与用量索引缓存",
    status: badCaches.length ? "bad" : "ok",
    detail: badCaches.length ? `${badCaches.length} 个缓存文件 JSON 损坏（可自动重建）` : "全部索引缓存格式完好",
    healable: badCaches.length > 0,
  });

  // 6. 旧版本原生二进制缓存冗余清理
  const binRoot = join(agentsRoot(env), "bin");
  const currentVerTag = `v${String(pkg.version || "").replace(/^v/i, "")}`;
  const oldBinDirs = [];
  if (existsSync(binRoot)) {
    try {
      for (const ent of readdirSync(binRoot, { withFileTypes: true })) {
        if (ent.isDirectory() && ent.name.startsWith("v") && ent.name !== currentVerTag) {
          oldBinDirs.push(join(binRoot, ent.name));
        }
      }
    } catch { /* ignore */ }
  }
  checks.push({
    id: "bin-cache-cleanup",
    label: "历史版本原生二进制缓存",
    status: oldBinDirs.length ? "warn" : "ok",
    detail: oldBinDirs.length ? `存在 ${oldBinDirs.length} 个旧版本缓存目录可回收空间` : "无冗余历史二进制目录",
    healable: oldBinDirs.length > 0,
  });

  // 7. 宿主 Magpie 对齐状态
  const quotasFile = join(host.configDir, "quotas.json");
  const ledgerFile = join(host.configDir, "usage.jsonl");
  const hostHints = [];
  if (!host.registered) hostHints.push("未在 plugins.json 登记");
  if (!existsSync(quotasFile)) hostHints.push("缺少 quotas.json");
  if (!existsSync(ledgerFile)) hostHints.push("缺少 usage.jsonl");
  checks.push({
    id: "host-alignment",
    label: "Magpie 宿主配置与账簿对齐",
    status: hostHints.length === 0 ? "ok" : "warn",
    detail: hostHints.length === 0 ? `已对齐宿主配置与账簿（${host.configDir}）` : hostHints.join(" · "),
    healable: false,
  });

  // 8. 桌宠待办存储完整性
  const tdPath = todosPath(env);
  let todosOk = true;
  if (existsSync(tdPath)) {
    try {
      const raw = JSON.parse(readFileSync(tdPath, "utf8"));
      if (!raw || typeof raw !== "object" || !Array.isArray(raw.items)) todosOk = false;
    } catch {
      todosOk = false;
    }
  }
  const tdSummary = todosOk ? listTodos(env) : { openCount: 0, total: 0 };
  checks.push({
    id: "todos-integrity",
    label: "桌宠待办清单存储",
    status: todosOk ? "ok" : "bad",
    detail: todosOk ? `存储正常（当前 ${tdSummary.openCount} 项待办 / 共 ${tdSummary.total} 项）` : "todos.json 格式损坏",
    healable: !todosOk,
  });

  // 9. 网络环境画像与外网熔断容灾状态
  const net = getNetworkSnapshot({ settings, env });
  const openCount = net.openBreakers?.length ?? 0;
  let netStatus = "ok";
  let netDetail = `${net.label}${net.proxyDetected ? ` (${net.proxyHint})` : ""}`;
  let netHealable = false;
  if (openCount > 0) {
    netStatus = "warn";
    netDetail = `${net.label} · ${openCount} 个外网源处于熔断冷却（${net.openBreakers.map((b) => b.id).join(", ")}）`;
    netHealable = true;
  } else if (net.profile === "offline") {
    netStatus = "ok";
    netDetail = "离线纯本地模式（本机会话/Token/额度/桌宠零阻塞）";
  } else if (net.profile === "cn-direct" && settings.updates?.useMirror === "official") {
    netStatus = "warn";
    netDetail = "检测到国内直连，但更新源固定为官方 npmjs（建议切国内镜像防慢请求）";
    netHealable = true;
  }
  checks.push({
    id: "network-connectivity",
    label: "网络画像与外网熔断自愈",
    status: netStatus,
    detail: netDetail,
    healable: netHealable,
  });

  // 10. 便签存储完整性（pet-notes.json）
  const ntPath = notesPath(env);
  let notesOk = true;
  let notesDetail = "pet-notes.json 结构完好（尚无便签）";
  if (existsSync(ntPath)) {
    try {
      const parsed = JSON.parse(readFileSync(ntPath, "utf8"));
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.items)) {
        notesOk = false;
        notesDetail = "pet-notes.json 缺少 items 数组";
      } else {
        notesDetail = `共 ${parsed.items.length} 篇随手便签，格式完好`;
      }
    } catch {
      notesOk = false;
      notesDetail = "pet-notes.json JSON 已损坏";
    }
  }
  checks.push({
    id: "notes-integrity",
    label: "便签存储完整性",
    status: notesOk ? "ok" : "bad",
    detail: notesDetail,
    healable: !notesOk,
  });

  // 11. 桌宠对话记忆完整性（pet-chat.json）
  const chatFile = env.MAGPIE_HUD_PET_CHAT || join(agentsRoot(env), "pet-chat.json");
  let chatOk = true;
  let chatHealable = false;
  let chatDetail = "pet-chat.json 结构完好（尚无对话记录）";
  let chatNeedsTrim = false;
  if (existsSync(chatFile)) {
    try {
      const parsed = JSON.parse(readFileSync(chatFile, "utf8"));
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.messages)) {
        chatOk = false;
        chatHealable = true;
        chatDetail = "pet-chat.json 缺少 messages 数组";
      } else if (parsed.messages.length > 40) {
        chatNeedsTrim = true;
        chatHealable = true;
        chatDetail = `pet-chat.json 含 ${parsed.messages.length} 条记录（超出 40 条上限，建议裁剪）`;
      } else {
        chatDetail = `共 ${parsed.messages.length} 条对话记忆，格式与上限完好`;
      }
    } catch {
      chatOk = false;
      chatHealable = true;
      chatDetail = "pet-chat.json JSON 已损坏";
    }
  }
  checks.push({
    id: "pet-chat-integrity",
    label: "小鹊对话记忆完整性",
    status: !chatOk ? "bad" : (chatNeedsTrim ? "warn" : "ok"),
    detail: chatDetail,
    healable: chatHealable,
  });

  // 12. 语音转写引擎就绪度（离线模式跳过外网探针）
  const petVoiceMode = settings?.pet?.voiceMode || "ptt";
  const sttEngine = settings?.pet?.sttEngine || "auto";
  const sttApiUrl = String(settings?.pet?.sttApiBaseUrl || "").trim();
  const isOffline = net.profile === "offline" || env.MAGPIE_HUD_OFFLINE === "1" || settings?.network?.offlineMode;
  let voiceStatus = "ok";
  let voiceDetail = "";
  if (petVoiceMode === "off") {
    voiceDetail = "语音模式已关闭（零麦克风/守护进程占用）";
  } else if (sttEngine === "api" && !sttApiUrl) {
    voiceStatus = "warn";
    voiceDetail = "已指定 OpenAI 兼容转写 API，但未配置 sttApiBaseUrl（将回退不可用）";
  } else if (isOffline && sttEngine === "api") {
    voiceStatus = "warn";
    voiceDetail = "当前处于离线模式，已跳过远程转写 API 探针（建议切回 auto / sapi）";
  } else if (process.platform === "win32") {
    voiceDetail = sttApiUrl && !isOffline
      ? `API 优先 + Windows 离线 SAPI 双引擎就绪（模式：${petVoiceMode}）`
      : `Windows 离线 SAPI 语音引擎就绪（模式：${petVoiceMode}）`;
  } else if (sttApiUrl) {
    voiceDetail = `OpenAI 兼容转写 API 已配置（模式：${petVoiceMode}）`;
  } else {
    voiceStatus = "warn";
    voiceDetail = `当前平台（${process.platform}）无内置 SAPI，请配置 sttApiBaseUrl 启用语音转写`;
  }
  checks.push({
    id: "voice-readiness",
    label: "语音转写引擎就绪度",
    status: voiceStatus,
    detail: voiceDetail,
    healable: false,
  });

  // 13. 全局快捷键语法与冲突体检（hotkey-sanity）
  const hk = settings?.hotkeys ?? {};
  const hkEntries = [
    ["voice", String(hk.voice || "").trim()],
    ["toggleHud", String(hk.toggleHud || "").trim()],
    ["summonPet", String(hk.summonPet || "").trim()],
  ];
  const validHkRe = /^[A-Za-z0-9+*_-]+$/;
  const badHks = hkEntries.filter(([, v]) => v && !validHkRe.test(v));
  const seenHks = new Map();
  const dupHks = [];
  for (const [k, v] of hkEntries) {
    if (!v) continue;
    const norm = v.toLowerCase();
    if (seenHks.has(norm)) dupHks.push(`${seenHks.get(norm)} 与 ${k} 冲突(${v})`);
    else seenHks.set(norm, k);
  }
  const hkBad = badHks.length > 0 || dupHks.length > 0;
  checks.push({
    id: "hotkey-sanity",
    label: "全局快捷键合法性与冲突",
    status: hkBad ? "warn" : "ok",
    detail: hkBad
      ? [...badHks.map(([k, v]) => `${k} 语法非法(${v})`), ...dupHks].join("；")
      : `快捷键配置无冲突（语音 ${hk.voice || "未设"} · HUD ${hk.toggleHud || "未设"} · 召唤 ${hk.summonPet || "未设"}）`,
    healable: hkBad,
  });

  const okCount = checks.filter((c) => c.status === "ok").length;
  const badCount = checks.filter((c) => c.status === "bad").length;
  const warnCount = checks.filter((c) => c.status === "warn").length;
  const healableCount = checks.filter((c) => c.healable).length;

  return {
    ok: badCount === 0,
    score: Math.round((okCount / checks.length) * 100),
    summary: {
      total: checks.length,
      ok: okCount,
      warn: warnCount,
      bad: badCount,
      healable: healableCount,
    },
    checks,
    network: net,
    _internal: { badCaches, oldBinDirs, settingsOk, todosOk, notesOk, chatOk, chatNeedsTrim, chatFile, hkBad, net },
  };
}

/**
 * 一键自愈修复（Heal）：幂等、安全地修复 runDoctor 发现的可自愈问题。
 */
export function healSystem({
  env = process.env,
  pkgDir = PLUGIN_ROOT,
  root = channelRoot(env),
  port = 3477,
  restartDesktop = true,
} = {}) {
  const before = runDoctor({ env, pkgDir, root });
  const actions = [];
  const settings = readSettings();

  // 1. 损坏的 hud-settings.json 备份并重置为默认值
  if (!before._internal.settingsOk) {
    const sPath = settingsPath();
    try {
      if (existsSync(sPath)) copyFileSync(sPath, `${sPath}.corrupt.${Date.now()}.bak`);
      resetSettings();
      actions.push({ id: "settings-integrity", status: "fixed", detail: "已备份损坏配置并恢复出厂默认值" });
    } catch (err) {
      actions.push({ id: "settings-integrity", status: "failed", detail: String(err?.message ?? err) });
    }
  }

  // 2. 清理损坏的 JSON 缓存文件（下次访问自动重建）
  if (before._internal.badCaches.length > 0) {
    let removed = 0;
    for (const cf of before._internal.badCaches) {
      try { rmSync(cf, { force: true }); removed++; } catch { /* ignore */ }
    }
    actions.push({ id: "cache-integrity", status: "fixed", detail: `已清理 ${removed} 个损坏缓存文件，将自动按需重建` });
  }

  // 3. 修复损坏的 todos.json
  if (!before._internal.todosOk) {
    const tdPath = todosPath(env);
    try {
      if (existsSync(tdPath)) copyFileSync(tdPath, `${tdPath}.corrupt.${Date.now()}.bak`);
      atomicWriteJson(tdPath, { version: 1, updatedAt: Date.now(), items: [] });
      actions.push({ id: "todos-integrity", status: "fixed", detail: "已备份损坏待办文件并重建空清单" });
    } catch (err) {
      actions.push({ id: "todos-integrity", status: "failed", detail: String(err?.message ?? err) });
    }
  }

  // 4. 清理通道目录中的残留 .tmp 与超期未处理审批卡
  const chCheck = before.checks.find((c) => c.id === "channel-hygiene");
  if (chCheck?.healable) {
    let cleaned = 0;
    const now = Date.now();
    for (const sub of ["asks", "sessions"]) {
      const dir = join(root, sub);
      if (!existsSync(dir)) continue;
      try {
        for (const f of readdirSync(dir)) {
          const p = join(dir, f);
          const st = statSync(p);
          if ((f.includes(".tmp") && now - st.mtimeMs > 60_000) || (sub === "asks" && f.endsWith(".json") && !f.includes(".tmp") && now - st.mtimeMs > 15 * 60_000)) {
            rmSync(p, { force: true });
            cleaned++;
          }
        }
      } catch { /* ignore */ }
    }
    actions.push({ id: "channel-hygiene", status: "fixed", detail: `已清理 ${cleaned} 个过期通道碎片与超时审批卡` });
  }

  // 5. 同步或自动接入 Agent 托管钩子
  const hookCheck = before.checks.find((c) => c.id === "agent-hooks");
  if (hookCheck?.healable) {
    const res = settings.autoConnectChannels !== false
      ? autoConnectAll(root, env)
      : syncInstalledHooks(root, env);
    actions.push({
      id: "agent-hooks",
      status: res.ok ? "fixed" : "failed",
      detail: `已同步通道钩子（新增 ${res.summary.installed ?? 0}，更新 ${res.summary.updated ?? 0}）`,
    });
  }

  // 6. 回收旧版本原生二进制缓存
  if (before._internal.oldBinDirs.length > 0) {
    let freed = 0;
    for (const d of before._internal.oldBinDirs) {
      try { rmSync(d, { recursive: true, force: true }); freed++; } catch { /* ignore */ }
    }
    actions.push({ id: "bin-cache-cleanup", status: "fixed", detail: `已清理 ${freed} 个旧版本原生二进制缓存目录` });
  }

  // 7. 清除桌面 HUD 失败抑制标记并按需恢复拉起
  const deskCheck = before.checks.find((c) => c.id === "desktop-engine");
  if (deskCheck?.healable) {
    clearFailMark();
    if (restartDesktop && settings.enabled !== false && desktopBinary() != null && port) {
      const stRes = retryDesktop({ port });
      actions.push({
        id: "desktop-engine",
        status: stRes.started ? "fixed" : "warn",
        detail: stRes.started ? `已清除失败标记并重新拉起桌面 HUD（PID ${stRes.pid}）` : `已清除失败标记（${stRes.reason || "待拉起"}）`,
      });
    } else {
      actions.push({ id: "desktop-engine", status: "fixed", detail: "已清除桌面 HUD 失败抑制标记" });
    }
  }

  // 8. 网络熔断重置与国内直连镜像校准
  const netCheck = before.checks.find((c) => c.id === "network-connectivity");
  if (netCheck?.healable) {
    const fixedBits = [];
    if ((before._internal.net?.openBreakers?.length ?? 0) > 0) {
      resetNetworkState();
      fixedBits.push("已清空外网熔断冷却状态");
    }
    if (before._internal.net?.profile === "cn-direct" && settings.updates?.useMirror === "official") {
      try {
        writeSettings({ updates: { useMirror: "cn" } });
        fixedBits.push("已切换更新镜像至国内 npmmirror");
      } catch { /* ignore */ }
    }
    if (fixedBits.length) {
      actions.push({ id: "network-connectivity", status: "fixed", detail: fixedBits.join(" · ") });
    }
  }

  // 9. 修复损坏的 pet-notes.json
  if (!before._internal.notesOk) {
    const ntPath = notesPath(env);
    try {
      if (existsSync(ntPath)) copyFileSync(ntPath, `${ntPath}.corrupt.${Date.now()}.bak`);
      atomicWriteJson(ntPath, { version: 1, updatedAt: Date.now(), items: [] });
      actions.push({ id: "notes-integrity", status: "fixed", detail: "已备份损坏便签文件并重建空便签本" });
    } catch (err) {
      actions.push({ id: "notes-integrity", status: "failed", detail: String(err?.message ?? err) });
    }
  }

  // 10. 修复损坏或超长的 pet-chat.json
  if (!before._internal.chatOk || before._internal.chatNeedsTrim) {
    const cFile = before._internal.chatFile;
    try {
      if (!before._internal.chatOk) {
        if (existsSync(cFile)) copyFileSync(cFile, `${cFile}.corrupt.${Date.now()}.bak`);
        atomicWriteJson(cFile, { version: 1, updatedAt: Date.now(), messages: [] });
        actions.push({ id: "pet-chat-integrity", status: "fixed", detail: "已备份损坏对话文件并重建空记录" });
      } else {
        const parsed = JSON.parse(readFileSync(cFile, "utf8"));
        atomicWriteJson(cFile, { version: 1, updatedAt: Date.now(), messages: parsed.messages.slice(-40) });
        actions.push({ id: "pet-chat-integrity", status: "fixed", detail: "已将对话历史裁剪至最近 40 条" });
      }
    } catch (err) {
      actions.push({ id: "pet-chat-integrity", status: "failed", detail: String(err?.message ?? err) });
    }
  }

  // 11. 修复冲突或语法非法的全局快捷键
  if (before._internal.hkBad) {
    try {
      writeSettings({ hotkeys: { voice: "RightAlt", toggleHud: "Alt+Space", summonPet: "Alt+Shift+P" } });
      actions.push({ id: "hotkey-sanity", status: "fixed", detail: "已恢复默认无冲突全局快捷键组合" });
    } catch (err) {
      actions.push({ id: "hotkey-sanity", status: "failed", detail: String(err?.message ?? err) });
    }
  }

  invalidateLifecycleCache();
  const after = runDoctor({ env, pkgDir, root });
  const { _internal: _dropBefore, ...cleanBefore } = before;
  const { _internal: _dropAfter, ...cleanAfter } = after;
  return {
    ok: cleanAfter.ok,
    healedCount: actions.filter((a) => a.status === "fixed").length,
    actions,
    before: cleanBefore,
    after: cleanAfter,
  };
}

// CLI：node lib/lifecycle.mjs status|check|doctor|heal|sync-hooks|clean-hooks|stop-hud
if (process.argv[1] && basename(process.argv[1]) === "lifecycle.mjs" && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , cmd = "status", ...rest] = process.argv;
  const force = rest.includes("--force");
  if (cmd === "stop-hud") {
    console.log(JSON.stringify(stopAllHudProcesses({ keepWanted: !rest.includes("--disable") }), null, 2));
  } else if (cmd === "sync-hooks") {
    console.log(JSON.stringify(syncInstalledHooks(channelRoot(), process.env), null, 2));
  } else if (cmd === "clean-hooks") {
    console.log(JSON.stringify(uninstallAllHooks(channelRoot(), process.env), null, 2));
  } else if (cmd === "check") {
    console.log(JSON.stringify(await checkForUpdates({ force: true }), null, 2));
  } else if (cmd === "doctor") {
    const doc = runDoctor();
    const { _internal: _drop, ...clean } = doc;
    console.log(JSON.stringify(clean, null, 2));
  } else if (cmd === "heal") {
    console.log(JSON.stringify(healSystem({ restartDesktop: !rest.includes("--no-restart") }), null, 2));
  } else {
    console.log(JSON.stringify(await getLifecycleStatus({ forceCheck: force }), null, 2));
  }
}
