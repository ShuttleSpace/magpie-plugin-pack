// Browser discovery, launch and teardown for the web-login engine. The user
// signs in inside a real, visible Chrome/Edge window on a profile kept per
// channel (so a repeat login usually sees the remembered session and needs
// no click at all); the engine attaches over the DevTools port and watches
// until the channel's token shows up. The window closes itself afterwards.

import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { nestOptions } from "../options/runtime.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function resolveProxy(env = process.env) {
  const raw =
    env.MAGPIE_NEST_PROXY ||
    env.HTTPS_PROXY ||
    env.https_proxy ||
    env.HTTP_PROXY ||
    env.http_proxy ||
    "";
  return String(raw).trim();
}

function browserGroups(platform) {
  if (platform === "win32") {
    const chrome = [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    ];
    const edge = [
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    ];
    return { chrome, edge, chromium: [], brave: [] };
  }
  if (platform === "darwin") {
    return {
      chrome: ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"],
      edge: ["/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"],
      chromium: ["/Applications/Chromium.app/Contents/MacOS/Chromium"],
      brave: ["/Applications/Brave Browser.app/Contents/MacOS/Brave Browser"],
    };
  }
  return {
    chrome: ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable"],
    edge: ["/usr/bin/microsoft-edge"],
    chromium: ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/snap/bin/chromium"],
    brave: ["/usr/bin/brave-browser"],
  };
}

export function findBrowser(override, platform = process.platform, env = process.env, engine = nestOptions().defaultEngine) {
  const groups = browserGroups(platform);
  if (platform === "win32" && env.LOCALAPPDATA) {
    groups.chrome.push(path.join(env.LOCALAPPDATA, "Google", "Chrome", "Application", "chrome.exe"));
  }
  const order = ["chrome", "edge", "chromium", "brave"].includes(engine) ? [engine] : ["chrome", "edge", "chromium", "brave"];
  const candidates = [override ?? env.MAGPIE_NEST_BROWSER];
  for (const key of order) candidates.push(...groups[key]);
  for (const exe of candidates) {
    if (!exe) continue;
    try {
      fs.accessSync(exe, fs.constants.X_OK);
      return exe;
    } catch {}
  }

  if (platform !== "win32") {
    const commands = {
      chrome: ["google-chrome", "google-chrome-stable"],
      edge: ["microsoft-edge"],
      chromium: ["chromium", "chromium-browser"],
      brave: ["brave-browser"],
    };
    const names = ["chrome", "edge", "chromium", "brave"].includes(engine)
      ? commands[engine] ?? []
      : ["google-chrome", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"];
    for (const cmd of names) {
      const probe = spawnSync("which", [cmd], { encoding: "utf8" });
      if (probe.status === 0 && probe.stdout?.trim()) {
        return probe.stdout.trim().split(/\r?\n/)[0];
      }
    }
  }
  return null;
}

export function profileDirFor(channelId) {
  const base = process.env.LOCALAPPDATA || path.join(os.homedir(), ".local", "share");
  return path.join(base, "magpie-nest-weblogin", channelId);
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

/**
 * Chrome 对已占用的 --user-data-dir 是「转发给已有实例然后自己退出」：
 * 新传的 --remote-debugging-port 会被无声忽略，表现为端口永远不通。
 * 所以启动前先把占着这份 profile 的旧实例清掉。
 */
export async function killProfileHolders(profileDir) {
  if (process.platform === "win32") {
    const needle = profileDir.replace(/\\/g, "\\\\");
    await new Promise((resolve) => {
      const ps = spawn(
        "powershell",
        [
          "-NoProfile",
          "-Command",
          `Get-CimInstance Win32_Process -Filter "Name like 'chrome%' or Name like 'msedge%'" | Where-Object { $_.CommandLine -match '${needle}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`,
        ],
        { stdio: "ignore" },
      );
      const done = () => resolve();
      ps.on("close", done);
      ps.on("error", done);
      setTimeout(done, 8000).unref?.();
    });
    await sleep(500);
    return;
  }

  await new Promise((resolve) => {
    const pk = spawn("pkill", ["-f", "--", `--user-data-dir=${profileDir}`], { stdio: "ignore" });
    const done = () => resolve();
    pk.on("close", done);
    pk.on("error", done);
    setTimeout(done, 3000).unref?.();
  });
  // 旧实例还在退出时，新实例会被转发过去：等它真的把 profile 放开。
  for (let i = 0; i < 25; i += 1) {
    const probe = spawnSync("pgrep", ["-f", "--", `--user-data-dir=${profileDir}`], { encoding: "utf8" });
    if (!String(probe.stdout || "").trim()) break;
    await sleep(200);
  }
  await sleep(300);
}

/** 是否按设置显示浏览器窗口：默认无头，仅插件选项 showBrowserUi 开启时显示。 */
export function browserUiEnabled(env = process.env, options = nestOptions()) {
  const forced = env.MAGPIE_NEST_SHOW_BROWSER_UI;
  if (forced !== undefined && forced !== "") return /^(1|true|yes|on)$/i.test(String(forced).trim());
  return options?.showBrowserUi === true;
}

function defaultUserAgent(platform = process.platform, major = "140") {
  const os = platform === "darwin"
    ? "Macintosh; Intel Mac OS X 10_15_7"
    : platform === "win32"
      ? "Windows NT 10.0; Win64; x64"
      : "X11; Linux x86_64";
  return `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

function browserMajor(exe) {
  try {
    const out = spawnSync(exe, ["--version"], { encoding: "utf8" }).stdout || "";
    const match = out.match(/(\d+)\.\d+\.\d+\.\d+/);
    if (match) return match[1];
  } catch {}
  return "140";
}

export function buildLaunchArgs({ profileDir, port, startUrl, launchArgs = [], offscreen = false, headless = false, proxy, userAgent }) {
  const args = [...launchArgs];
  const hasProxyArg = args.some((a) => String(a).startsWith("--proxy-server="));
  const effectiveProxy = proxy === undefined ? resolveProxy() : proxy;
  if (effectiveProxy && !hasProxyArg) {
    args.push("--proxy-server=" + effectiveProxy);
  }
  if (headless) {
    // HeadlessChrome UA trips Cloudflare on chatgpt.com; send a normal Chrome UA.
    if (!args.some((a) => String(a).startsWith("--user-agent="))) {
      args.push("--user-agent=" + (userAgent || defaultUserAgent()));
    }
    args.push("--headless=new");
  } else if (offscreen) {
    args.push("--window-position=-32000,-32000", "--window-size=1280,800");
  }
  args.push(
    "--user-data-dir=" + profileDir,
    "--remote-debugging-port=" + port,
    "--no-first-run",
    "--no-default-browser-check",
    "--new-window",
    startUrl,
  );
  return args;
}

export function launchBrowser({ exe, profileDir, port, startUrl, launchArgs = [], offscreen = false, headless = false, proxy }) {
  fs.mkdirSync(profileDir, { recursive: true });
  const args = buildLaunchArgs({ profileDir, port, startUrl, launchArgs, offscreen, headless, proxy, userAgent: headless ? defaultUserAgent(process.platform, browserMajor(exe)) : undefined });
  const child = spawn(exe, args, { stdio: "ignore" });
  // A missing/non-executable browser emits "error" asynchronously; without a
  // listener Node terminates the whole plugin service and the page reports
  // "Load failed" instead of a readable launch error.
  child.on("error", () => {});
  return child;
}

/**
 * 每次探测都带自己的超时：只靠 deadline 检查是不够的——fetch 本身若挂住
 * （Chrome 起了但 DevTools 端点不答），循环永远走不到那行检查。
 */
export async function waitCdp(port, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const res = await fetch("http://127.0.0.1:" + port + "/json/version", {
        signal: AbortSignal.timeout(Math.max(500, Math.min(2000, deadline - Date.now()))),
      });
      if (res.ok) return await res.json();
    } catch {}
    if (Date.now() > deadline) {
      throw new Error("browser: CDP 端口 " + port + " 在 " + Math.round(timeoutMs / 1000) + " 秒内没有响应");
    }
    await sleep(200);
  }
}

export async function listTargets(port) {
  const res = await fetch("http://127.0.0.1:" + port + "/json/list", {
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error("browser: /json/list " + res.status);
  return await res.json();
}

export async function killBrowser(child) {
  if (!child || child.exitCode !== null || child.signalCode) return;
  if (process.platform === "win32") {
    await new Promise((resolve) => {
      const tk = spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
      const done = () => resolve();
      tk.on("close", done);
      tk.on("error", done);
      setTimeout(done, 3000).unref?.();
    });
    return;
  }
  try {
    child.kill("SIGTERM");
  } catch {}
  await new Promise((resolve) => {
    child.once("exit", resolve);
    setTimeout(resolve, 3000).unref?.();
  });
}
