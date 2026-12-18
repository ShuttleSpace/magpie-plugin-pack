import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  desktopAlive,
  desktopAssetSpec,
  desktopBinary,
  desktopCacheDir,
  desktopWanted,
  ensureDesktopBinary,
  launchDesktop,
  parseSha256Sums,
  resolveDesktopBinary,
} from "../lib/desktop.mjs";

test("the desktop binary is discovered when present", () => {
  const bin = desktopBinary();
  // 本仓库里 desktop/ 有已构建的桥，找不到时返回 null 也算正确行为
  assert.ok(bin === null || /magpie-hud-(native|desktop)(\.exe)?$/.test(bin), "返回的应是桥的路径或 null: " + bin);
  if (bin) {
    // 优先级：Rust（跨平台）→ Go GDI（Windows 兜底）；两者都无浏览器依赖
    assert.ok(/desktop-(rust|native)/.test(bin), "应是原生实现（无 WebView2 依赖）: " + bin);
  }
});

test("desktopWanted honours the env switch and the plugin option", () => {
  const was = process.env.MAGPIE_HUD_DESKTOP;
  try {
    delete process.env.MAGPIE_HUD_DESKTOP;
    assert.equal(desktopWanted({}), true, "默认拉起");
    assert.equal(desktopWanted({ desktop: false }), false, "option 可关");
    assert.equal(desktopWanted({ desktop: true }), true);
    process.env.MAGPIE_HUD_DESKTOP = "0";
    assert.equal(desktopWanted({}), false, "环境变量可关");
    process.env.MAGPIE_HUD_DESKTOP = "1";
    assert.equal(desktopWanted({}), true);
  } finally {
    if (was == null) delete process.env.MAGPIE_HUD_DESKTOP; else process.env.MAGPIE_HUD_DESKTOP = was;
  }
});

// 回归：启动成功后返回的字段只能是 started / pid / bin。
// 2026-11-16 之前这里多了一个未声明的 assets，ESM 严格模式下必抛 ReferenceError，
// 被同一个 catch 吞成「起点失败」，窗口其实已经起来了——错误信号害了所有桌面验收。
test("launchDesktop 成功后只返回 pid 与 bin，不带未声明的字段", () => {
  const wasRetry = process.env.MAGPIE_HUD_DESKTOP_RETRY;
  process.env.MAGPIE_HUD_DESKTOP_RETRY = "1"; // 跳过历史失败标记
  try {
    let seen = null;
    const child = { pid: 4242, once() {}, unref() {} };
    const result = launchDesktop({
      port: 3477,
      bin: "C:/fake/magpie-hud-native.exe",
      spawnImpl: (bin, args, opts) => { seen = { bin, args, opts }; return child; },
    });
    assert.deepEqual(result, { started: true, pid: 4242, bin: "C:/fake/magpie-hud-native.exe" });
    assert.ok(!("assets" in result), "返回值里不该有 assets");
    assert.deepEqual(seen.args, ["--port", "3477"], "参数只有端口");
    assert.equal(seen.opts.detached, true, "HUD 必须是独立进程");
  } finally {
    if (wasRetry == null) delete process.env.MAGPIE_HUD_DESKTOP_RETRY; else process.env.MAGPIE_HUD_DESKTOP_RETRY = wasRetry;
  }
});

test("launchDesktop 没端口时不 spawn，如实拒绝", () => {
  const wasRetry = process.env.MAGPIE_HUD_DESKTOP_RETRY;
  process.env.MAGPIE_HUD_DESKTOP_RETRY = "1";
  try {
    let spawned = false;
    const result = launchDesktop({ port: 0, bin: "C:/fake/magpie-hud-native.exe", spawnImpl: () => { spawned = true; } });
    assert.equal(result.started, false);
    assert.match(result.reason, /no service port/);
    assert.equal(spawned, false);
  } finally {
    if (wasRetry == null) delete process.env.MAGPIE_HUD_DESKTOP_RETRY; else process.env.MAGPIE_HUD_DESKTOP_RETRY = wasRetry;
  }
});

test("desktopAlive 认本进程，不认不存在的 pid", () => {
  assert.equal(desktopAlive(process.pid), true);
  assert.equal(desktopAlive(0), false);
  assert.equal(desktopAlive(999999), false);
});

// 面板设置页那一行「桌面 HUD」的数据源：说清是关了、没装、还是起不来。
test("desktopStatus 区分「关了」「没起来」「在跑」", async () => {
  const { desktopStatus, noteLaunch } = await import("../lib/desktop.mjs");
  noteLaunch({ wanted: false, started: false, reason: "已按设置关闭" });
  let st = desktopStatus();
  assert.equal(st.wanted, false);
  assert.equal(st.alive, false);
  assert.equal(st.reason, "已按设置关闭");

  noteLaunch({ wanted: true, started: true, pid: process.pid, bin: "C:/fake/magpie-hud-native.exe" });
  st = desktopStatus();
  assert.equal(st.wanted, true);
  assert.equal(st.alive, true, "本进程 pid 一定活着");
  assert.equal(st.pid, process.pid);

  noteLaunch({ wanted: true, started: false, reason: "spawn EACCES" });
  st = desktopStatus();
  assert.equal(st.alive, false);
  assert.equal(st.reason, "spawn EACCES");
});

test("retryDesktop 先清失败标记，再拉起一次，并把新状态带回去", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const { desktopBinary, retryDesktop, desktopStatus } = await import("../lib/desktop.mjs");
  const bin = desktopBinary();
  if (!bin) return; // 包里没有 exe：重试只能如实说没有二进制
  const mark = path.join(path.dirname(bin), "..", "." + path.basename(bin) + ".failed");
  // 本机可能真有上一次失败留下的标记：先存下来，测完原样放回去，别把真信息测没了
  const before = fs.existsSync(mark) ? fs.readFileSync(mark, "utf8") : null;
  fs.writeFileSync(mark, JSON.stringify({ at: Date.now(), code: 3 }) + "\n");
  try {
    const res = retryDesktop({ port: 0 }); // 端口 0 → launchDesktop 会拒绝，正好验证不 spawn
    assert.equal(res.started, false);
    assert.equal(fs.existsSync(mark), false, "重试必须把 .failed 删掉，否则用户只能自己去找隐藏文件");
    assert.equal(res.status.failMark, null);
    assert.equal(desktopStatus().failMark, null);
  } finally {
    if (before == null) fs.rmSync(mark, { force: true });
    else fs.writeFileSync(mark, before);
    delete process.env.MAGPIE_HUD_DESKTOP_RETRY;
  }
});

test("desktopAssetSpec resolves supported platforms and returns null for unsupported ones", () => {
  assert.deepEqual(desktopAssetSpec("win32", "x64"), { binName: "magpie-hud-native.exe", extras: ["WebView2Loader.dll"] });
  assert.deepEqual(desktopAssetSpec("win32", "arm64"), { binName: "magpie-hud-native.exe", extras: ["WebView2Loader.dll"] });
  assert.deepEqual(desktopAssetSpec("darwin", "arm64"), { binName: "magpie-hud-native-darwin-arm64", extras: [] });
  assert.deepEqual(desktopAssetSpec("darwin", "x64"), { binName: "magpie-hud-native-darwin-x64", extras: [] });
  assert.deepEqual(desktopAssetSpec("linux", "x64"), { binName: "magpie-hud-native-linux-x64", extras: [] });
  assert.deepEqual(desktopAssetSpec("linux", "arm64"), { binName: "magpie-hud-native-linux-arm64", extras: [] });
  assert.equal(desktopAssetSpec("freebsd", "x64"), null);
});

test("ensureDesktopBinary downloads, verifies SHA-256, falls back on 404, and respects offline", async () => {
  const home = mkdtempSync(join(tmpdir(), "mh-dl-"));
  const emptyPluginDir = join(home, "empty-plugin");
  mkdirSync(emptyPluginDir, { recursive: true });
  writeFileSync(join(emptyPluginDir, "package.json"), JSON.stringify({ name: "magpie-hud", version: "0.3.1" }));

  try {
    // 1) Offline skips network
    let calls = 0;
    const off = await ensureDesktopBinary({
      version: "0.3.1",
      platform: "win32",
      arch: "x64",
      pluginDir: emptyPluginDir,
      env: { MAGPIE_AGENTS_HOME: home, MAGPIE_HUD_OFFLINE: "1" },
      fetchFn: async () => { calls++; throw new Error("offline must not fetch"); },
    });
    assert.equal(off.ok, false);
    assert.equal(off.offline, true);
    assert.equal(calls, 0);

    // 2) Valid download + SHA-256 verification writes into versioned ~/.magpie-agents/bin/v0.3.1/
    const exeBytes = Buffer.from("MZ-fake-hud-binary-payload-v0.3.1");
    const dllBytes = Buffer.from("MZ-fake-webview2loader-dll-payload");
    const shaExe = createHash("sha256").update(exeBytes).digest("hex");
    const shaDll = createHash("sha256").update(dllBytes).digest("hex");
    const sumsTxt = `${shaExe}  magpie-hud-native.exe\n${shaDll}  WebView2Loader.dll\n`;
    const parsed = parseSha256Sums(sumsTxt);
    assert.equal(parsed.get("magpie-hud-native.exe"), shaExe);

    const okFetch = async (url) => {
      const s = String(url);
      if (s.includes("SHA256SUMS.txt")) return { ok: true, status: 200, text: async () => sumsTxt };
      if (s.endsWith("/magpie-hud-native.exe")) return { ok: true, status: 200, arrayBuffer: async () => exeBytes };
      if (s.endsWith("/WebView2Loader.dll")) return { ok: true, status: 200, arrayBuffer: async () => dllBytes };
      return { ok: false, status: 404, text: async () => "" };
    };

    const res = await ensureDesktopBinary({
      version: "0.3.1",
      platform: "win32",
      arch: "x64",
      pluginDir: emptyPluginDir,
      env: { MAGPIE_AGENTS_HOME: home },
      fetchFn: okFetch,
    });
    assert.equal(res.ok, true);
    assert.equal(res.downloaded, true);
    assert.equal(res.verified, true);
    assert.equal(res.source, "cache");
    const cacheDir = desktopCacheDir("0.3.1", { MAGPIE_AGENTS_HOME: home });
    assert.equal(res.bin, join(cacheDir, "magpie-hud-native.exe"));
    assert.equal(existsSync(join(cacheDir, "WebView2Loader.dll")), true);
    assert.equal(readFileSync(res.bin).toString(), exeBytes.toString());

    // resolveDesktopBinary locates cached binary without touching repo desktop-rust/
    const resolved = resolveDesktopBinary("win32", "x64", { MAGPIE_AGENTS_HOME: home }, { pluginDir: emptyPluginDir, version: "0.3.1" });
    assert.deepEqual(resolved, { path: res.bin, source: "cache" });

    // 3) SHA-256 mismatch rejects and deletes temp file without corrupting destination
    const homeBad = mkdtempSync(join(tmpdir(), "mh-dl-bad-"));
    try {
      const badRes = await ensureDesktopBinary({
        version: "0.3.9",
        platform: "linux",
        arch: "x64",
        pluginDir: emptyPluginDir,
        env: { MAGPIE_AGENTS_HOME: homeBad },
        fetchFn: async (url) => {
          if (String(url).includes("SHA256SUMS.txt")) {
            return { ok: true, status: 200, text: async () => `${"0".repeat(64)}  magpie-hud-native-linux-x64\n` };
          }
          return { ok: true, status: 200, arrayBuffer: async () => Buffer.from("tampered-linux-elf-payload") };
        },
      });
      assert.equal(badRes.ok, false);
      assert.match(badRes.error, /SHA-256/);
      assert.equal(existsSync(join(desktopCacheDir("0.3.9", { MAGPIE_AGENTS_HOME: homeBad }), "magpie-hud-native-linux-x64")), false);
    } finally {
      rmSync(homeBad, { recursive: true, force: true });
    }

    // 4) Exact tag 404 falls back to latest hud-v* GitHub Release
    const homeFb = mkdtempSync(join(tmpdir(), "mh-dl-fb-"));
    try {
      const elfBytes = Buffer.from("\x7fELF-fake-linux-x64-binary-payload");
      const shaElf = createHash("sha256").update(elfBytes).digest("hex");
      const fbRes = await ensureDesktopBinary({
        version: "0.3.2",
        platform: "linux",
        arch: "x64",
        pluginDir: emptyPluginDir,
        env: { MAGPIE_AGENTS_HOME: homeFb },
        fetchFn: async (url) => {
          const s = String(url);
          if (s.includes("/download/hud-v0.3.2/")) return { ok: false, status: 404 };
          if (s.includes("api.github.com")) return { ok: true, status: 200, json: async () => [{ tag_name: "hud-v0.3.1", draft: false }] };
          if (s.includes("/download/hud-v0.3.1/SHA256SUMS.txt")) return { ok: true, status: 200, text: async () => `${shaElf}  magpie-hud-native-linux-x64\n` };
          if (s.includes("/download/hud-v0.3.1/magpie-hud-native-linux-x64")) return { ok: true, status: 200, arrayBuffer: async () => elfBytes };
          return { ok: false, status: 404 };
        },
      });
      assert.equal(fbRes.ok, true);
      assert.equal(fbRes.tag, "hud-v0.3.1");
      assert.equal(fbRes.verified, true);
    } finally {
      rmSync(homeFb, { recursive: true, force: true });
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("ensureDesktopBinary falls back to /releases/latest/download/ (with mirror) when exact tag 404s and GitHub API rate-limits", async () => {
  const home = mkdtempSync(join(tmpdir(), "mh-dl-latest-"));
  const emptyPluginDir = join(home, "empty-plugin");
  mkdirSync(emptyPluginDir, { recursive: true });
  writeFileSync(join(emptyPluginDir, "package.json"), JSON.stringify({ name: "magpie-hud", version: "0.4.1" }));

  try {
    const exeBytes = Buffer.from("MZ-fake-hud-latest-fallback-payload");
    const dllBytes = Buffer.from("MZ-fake-wv2-latest-fallback-payload");
    const shaExe = createHash("sha256").update(exeBytes).digest("hex");
    const shaDll = createHash("sha256").update(dllBytes).digest("hex");
    const sumsTxt = `${shaExe}  magpie-hud-native.exe\n${shaDll}  WebView2Loader.dll\n`;
    const seenUrls = [];

    const res = await ensureDesktopBinary({
      version: "0.4.1",
      platform: "win32",
      arch: "arm64",
      pluginDir: emptyPluginDir,
      env: { MAGPIE_AGENTS_HOME: home, MAGPIE_HUD_GITHUB_MIRROR: "https://mirror.example.test" },
      fetchFn: async (url) => {
        const s = String(url);
        seenUrls.push(s);
        if (s.includes("/download/hud-v0.4.1/")) return { ok: false, status: 404 };
        if (s.includes("api.github.com")) return { ok: false, status: 403 };
        if (s.startsWith("https://mirror.example.test/https://github.com/") && s.endsWith("/releases/latest/download/SHA256SUMS.txt")) {
          return { ok: true, status: 200, text: async () => sumsTxt };
        }
        if (s.startsWith("https://mirror.example.test/https://github.com/") && s.endsWith("/releases/latest/download/magpie-hud-native.exe")) {
          return { ok: true, status: 200, arrayBuffer: async () => exeBytes };
        }
        if (s.startsWith("https://mirror.example.test/https://github.com/") && s.endsWith("/releases/latest/download/WebView2Loader.dll")) {
          return { ok: true, status: 200, arrayBuffer: async () => dllBytes };
        }
        return { ok: false, status: 404 };
      },
    });

    assert.equal(res.ok, true);
    assert.equal(res.tag, "latest");
    assert.equal(res.verified, true);
    assert.ok(seenUrls.some((u) => u.startsWith("https://mirror.example.test/https://github.com/") && u.includes("/releases/latest/download/")));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("ensureDesktopBinary skips releases whose assets lack the target platform binary", async () => {
  const home = mkdtempSync(join(tmpdir(), "mh-dl-assets-"));
  const emptyPluginDir = join(home, "empty-plugin");
  mkdirSync(emptyPluginDir, { recursive: true });
  writeFileSync(join(emptyPluginDir, "package.json"), JSON.stringify({ name: "magpie-hud", version: "0.4.1" }));

  try {
    const binBytes = Buffer.from("\x7fELF-fake-linux-arm64-binary-payload");
    const shaBin = createHash("sha256").update(binBytes).digest("hex");
    const res = await ensureDesktopBinary({
      version: "0.4.1",
      platform: "linux",
      arch: "arm64",
      pluginDir: emptyPluginDir,
      env: { MAGPIE_AGENTS_HOME: home },
      fetchFn: async (url) => {
        const s = String(url);
        if (s.includes("/download/hud-v0.4.1/")) return { ok: false, status: 404 };
        if (s.includes("api.github.com")) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              { tag_name: "hud-v0.4.1-incomplete", draft: false, assets: [{ name: "magpie-hud-native.exe" }] },
              { tag_name: "hud-v0.4.0", draft: false, assets: [{ name: "magpie-hud-native-linux-arm64" }] },
            ],
          };
        }
        if (s.includes("/download/hud-v0.4.0/SHA256SUMS.txt")) {
          return { ok: true, status: 200, text: async () => `${shaBin}  magpie-hud-native-linux-arm64\n` };
        }
        if (s.includes("/download/hud-v0.4.0/magpie-hud-native-linux-arm64")) {
          return { ok: true, status: 200, arrayBuffer: async () => binBytes };
        }
        return { ok: false, status: 404 };
      },
    });

    assert.equal(res.ok, true);
    assert.equal(res.tag, "hud-v0.4.0");
    assert.equal(res.verified, true);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("detectExternalDesktopPids parses Windows CSV and POSIX pgrep outputs", async () => {
  const { detectExternalDesktopPids } = await import("../lib/desktop.mjs");

  const winPids = detectExternalDesktopPids({
    binName: "magpie-hud-native.exe",
    platform: "win32",
    spawnSyncImpl: () => ({
      status: 0,
      stdout: [
        '"magpie-hud-native.exe","35724","Console","1","18,432 K"',
        '"magpie-hud-native.exe","38152","Console","1","12,000 K"',
        '"other.exe","9999","Console","1","1,000 K"',
      ].join("\r\n"),
    }),
  });
  assert.deepEqual(winPids, [35724, 38152]);

  const winEmpty = detectExternalDesktopPids({
    binName: "magpie-hud-native.exe",
    platform: "win32",
    spawnSyncImpl: () => ({
      status: 0,
      stdout: "信息: 没有运行的任务匹配指定标准。\r\n",
    }),
  });
  assert.deepEqual(winEmpty, []);

  const posixPids = detectExternalDesktopPids({
    binName: "magpie-hud-native-darwin-arm64",
    platform: "darwin",
    spawnSyncImpl: () => ({
      status: 0,
      stdout: `41200\n${process.pid}\n41201\n`,
    }),
  });
  assert.deepEqual(posixPids, [41200, 41201]);
});

test("desktopStatus probes external process only when lastLaunch is unset", async () => {
  const { desktopBinary, desktopStatus, noteLaunch } = await import("../lib/desktop.mjs");
  const bin = desktopBinary();
  if (!bin) return;
  const { basename } = await import("node:path");
  const binName = basename(bin);
  const fakeSpawn = () => ({
    status: 0,
    stdout: process.platform === "win32" ? `"${binName}","42424","Console","1","10,000 K"\r\n` : "42424\n",
  });

  noteLaunch(null);
  const ext = desktopStatus({ spawnSyncImpl: fakeSpawn });
  assert.equal(ext.alive, true, "独立 CLI 场景下应识别到宿主已拉起的 HUD 进程");
  assert.equal(ext.started, true);
  assert.equal(ext.external, true);
  assert.equal(ext.pid, 42424);

  // 一旦本进程显式记下停止/失败状态，不再被外部进程探测覆盖
  noteLaunch({ wanted: false, started: false, reason: "已按设置关闭" });
  const stopped = desktopStatus({ spawnSyncImpl: fakeSpawn });
  assert.equal(stopped.alive, false);
  assert.equal(stopped.external, false);
  assert.equal(stopped.reason, "已按设置关闭");
  noteLaunch(null);
});

test("detectExternalDesktopPids skips cache for custom spawnSyncImpl and desktopStatus respects probeExternal:false", async () => {
  const { detectExternalDesktopPids, desktopStatus, noteLaunch } = await import("../lib/desktop.mjs");

  let callCount = 0;
  const outputs = [
    '"magpie-hud-native.exe","11111","Console","1","10,000 K"\r\n',
    '"magpie-hud-native.exe","22222","Console","1","10,000 K"\r\n',
  ];
  const fakeSpawn = () => {
    const out = outputs[Math.min(callCount, outputs.length - 1)];
    callCount++;
    return { status: 0, stdout: out };
  };

  const first = detectExternalDesktopPids({
    binName: "magpie-hud-native.exe",
    platform: "win32",
    spawnSyncImpl: fakeSpawn,
  });
  const second = detectExternalDesktopPids({
    binName: "magpie-hud-native.exe",
    platform: "win32",
    spawnSyncImpl: fakeSpawn,
  });
  assert.deepEqual(first, [11111]);
  assert.deepEqual(second, [22222]);
  assert.equal(callCount, 2);

  let probeCalls = 0;
  noteLaunch(null);
  const st = desktopStatus({
    probeExternal: false,
    spawnSyncImpl: () => {
      probeCalls++;
      return { status: 0, stdout: '"magpie-hud-native.exe","33333","Console","1","10,000 K"\r\n' };
    },
  });
  assert.equal(probeCalls, 0);
  assert.equal(st.external, false);
});
