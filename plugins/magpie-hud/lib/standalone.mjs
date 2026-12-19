// 鹊楼 (magpie-hud) 独立运行 CLI 与生命周期控制器（零宿主依赖）。
//
// 让用户无需安装 Magpie 宿主，通过以下两种方式即可独立使用全部能力：
//   1) npm / npx: `npx magpie-hud` / `npm i -g magpie-hud`
//   2) PC 独立安装包侧车：`magpie-hud-server[.exe] start --port 3477 --no-hud`
//
// 支持子命令：
//   start (默认)  启动本地 HUD 服务（3477）+ 按需拉起原生桌面 HUD 窗口
//   mcp           以标准 MCP stdio 服务器模式运行（暴露全部 10 个鹊楼工具）
//   status        查看服务端口、桌面浮窗与已接入 Agent 钩子状态
//   stop          停止独立运行的 HUD 服务与桌面浮窗
//   doctor        运行 13 项自检（支持 --heal 一键自愈）
//   hooks         管理 Agent 钩子（status | install | uninstall）
//   version       输出版本号
//   help          输出帮助与 MCP 配置示例
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { bridgeEngine, startQuotaSampler } from "./engine.mjs";
import { createPageService, probeHudService, startPageService, stopPageServices } from "./pageservice.mjs";
import {
  desktopAlive,
  desktopBinary,
  desktopStatus,
  desktopWanted,
  ensureAndLaunchDesktop,
  launchDesktop,
  noteLaunch,
  pluginVersion,
  stopAllHudProcesses,
  stopDesktop,
} from "./desktop.mjs";
import { readSettings } from "./settings.mjs";
import { channelRoot } from "./channel.mjs";
import { autoConnectAll, channelsOverview, uninstallAllHooks } from "./channel-auto.mjs";
import { healSystem, runDoctor } from "./lifecycle.mjs";
import { runStdioMcpServer } from "./mcp-stdio.mjs";

export const STANDALONE_COMMANDS = new Set([
  "start",
  "mcp",
  "status",
  "stop",
  "doctor",
  "hooks",
  "help",
  "version",
]);

export function parseStandaloneArgs(argv = []) {
  const args = Array.isArray(argv) ? argv.map(String) : [];
  let command = null;
  let hooksAction = "status";
  let port = 3477;
  let portSpecified = false;
  let noHud = false;
  let open = false;
  let offline = false;
  let heal = false;
  let json = false;
  let all = false;
  const errors = [];

  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (tok === "-h" || tok === "--help") {
      command = "help";
      continue;
    }
    if (tok === "-v" || tok === "--version") {
      command = "version";
      continue;
    }
    if (tok === "--no-hud" || tok === "--no-desktop") {
      noHud = true;
      continue;
    }
    if (tok === "--open") {
      open = true;
      continue;
    }
    if (tok === "--offline") {
      offline = true;
      continue;
    }
    if (tok === "--heal") {
      heal = true;
      continue;
    }
    if (tok === "--json") {
      json = true;
      continue;
    }
    if (tok === "--all") {
      all = true;
      continue;
    }
    if (tok === "-p" || tok === "--port" || tok.startsWith("--port=")) {
      const raw = tok.startsWith("--port=") ? tok.slice("--port=".length) : args[++i];
      if (raw === undefined || !/^\d+$/.test(String(raw).trim())) {
        errors.push(`无效端口值：${raw ?? "(缺失)"}（应为 0 或 1..65535 的整数）`);
        continue;
      }
      const n = Number(String(raw).trim());
      if (!Number.isInteger(n) || n < 0 || n > 65535) {
        errors.push(`端口超出范围：${n}（应为 0 或 1..65535）`);
        continue;
      }
      port = n;
      portSpecified = true;
      continue;
    }
    if (tok.startsWith("-")) {
      errors.push(`未知参数：${tok}`);
      continue;
    }
    if (!command) {
      if (STANDALONE_COMMANDS.has(tok)) {
        command = tok;
      } else {
        errors.push(`未知子命令：${tok}（支持：start, mcp, status, stop, doctor, hooks, version, help）`);
      }
      continue;
    }
    if (command === "hooks") {
      if (["status", "install", "uninstall"].includes(tok)) {
        hooksAction = tok;
      } else {
        errors.push(`hooks 子命令仅支持 status / install / uninstall，收到：${tok}`);
      }
      continue;
    }
    errors.push(`多余的位置参数：${tok}`);
  }

  return {
    command: command ?? "start",
    hooksAction,
    port,
    portSpecified,
    noHud,
    open,
    offline,
    heal,
    json,
    all,
    errors,
  };
}

export function resolveStandaloneLockPath(env = process.env) {
  const home = env?.MAGPIE_AGENTS_HOME || homedir();
  return join(home, ".magpie-agents", "standalone.lock");
}

export function readStandaloneLock(env = process.env) {
  const file = resolveStandaloneLockPath(env);
  if (!existsSync(file)) return null;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    if (!raw || typeof raw !== "object") return null;
    const pid = Number.isInteger(raw.pid) ? raw.pid : null;
    return {
      file,
      pid,
      port: Number.isInteger(raw.port) ? raw.port : null,
      startedAt: Number.isFinite(raw.startedAt) ? raw.startedAt : null,
      alive: pid != null ? desktopAlive(pid) : false,
      mode: typeof raw.mode === "string" ? raw.mode : "standalone",
    };
  } catch {
    return null;
  }
}

export function writeStandaloneLock(record, env = process.env) {
  const file = resolveStandaloneLockPath(env);
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ ...record, updatedAt: Date.now() }, null, 2) + "\n", "utf8");
  renameSync(tmp, file);
  return file;
}

export function removeStandaloneLock(env = process.env, { onlyPid = null } = {}) {
  const file = resolveStandaloneLockPath(env);
  if (!existsSync(file)) return false;
  if (onlyPid != null) {
    const cur = readStandaloneLock(env);
    if (cur?.pid != null && cur.pid !== onlyPid) return false;
  }
  try {
    rmSync(file, { force: true });
    return true;
  } catch {
    return false;
  }
}

export function openExternalUrl(url, { platform = process.platform, spawnImpl = spawn } = {}) {
  if (typeof url !== "string" || !/^https?:\/\//i.test(url)) return false;
  try {
    const cmd = platform === "win32" ? "explorer.exe" : platform === "darwin" ? "open" : "xdg-open";
    const child = spawnImpl(cmd, [url], {
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      shell: false,
    });
    child?.unref?.();
    return true;
  } catch {
    return false;
  }
}

export function formatStandaloneHelp(version = pluginVersion()) {
  return [
    `鹊楼 Magpie HUD v${version} — 独立桌面 HUD、监控控制台与 MCP 工具服务`,
    "",
    "用法：",
    "  npx magpie-hud [command] [options]",
    "  magpie-hud [command] [options]",
    "",
    "子命令：",
    "  start (默认)             启动本地服务（默认 127.0.0.1:3477）与桌面 HUD 浮窗",
    "  mcp                      以标准 MCP stdio 模式运行（暴露全部 10 个鹊楼工具）",
    "  status                   查看本地服务、桌面 HUD 与 Agent 钩子状态",
    "  stop                     停止独立运行的鹊楼服务与桌面 HUD",
    "  doctor [--heal]          运行 13 项体检（加 --heal 自动修复）",
    "  hooks [status|install|uninstall]",
    "                           查看、自动安装或卸载 Claude Code / DSH / OpenCode 钩子",
    "  version / -v             查看当前版本号",
    "  help / -h                显示本帮助",
    "",
    "常用选项：",
    "  --port, -p <port>        指定监听端口（默认 3477；传 0 分配随机临时端口）",
    "  --no-hud                 仅启动本地控制台与 API，不拉起桌面 HUD 浮窗",
    "  --open                   启动后在默认浏览器打开控制台",
    "  --offline                离线模式（跳过 GitHub Releases 二进制下载与远端探测）",
    "  --json                   以结构化 JSON 输出",
    "",
    "在 Claude Code / Cursor / Codex 中接入独立 MCP：",
    '  { "mcpServers": { "magpie-hud": { "command": "npx", "args": ["-y", "magpie-hud", "mcp"] } } }',
    "",
  ].join("\n");
}

function writeOut(stream, text) {
  stream.write(text.endsWith("\n") ? text : `${text}\n`);
}

/**
 * 执行独立 CLI。返回 { exitCode, ... }，start 命令在不传 waitForExit:false 时常驻等待信号。
 */
export async function runStandaloneCli(
  argv = process.argv.slice(2),
  {
    env = process.env,
    stdin = process.stdin,
    stdout = process.stdout,
    stderr = process.stderr,
    installSignalHandlers = true,
    waitForExit = true,
  } = {},
) {
  const parsed = parseStandaloneArgs(argv);
  if (parsed.errors.length > 0) {
    if (parsed.json) {
      writeOut(stderr, JSON.stringify({ ok: false, errors: parsed.errors }, null, 2));
    } else {
      for (const e of parsed.errors) writeOut(stderr, `错误：${e}`);
      writeOut(stderr, "运行 `magpie-hud --help` 查看用法。");
    }
    return { exitCode: 2, errors: parsed.errors };
  }

  const ver = pluginVersion();

  if (parsed.command === "version") {
    if (parsed.json) writeOut(stdout, JSON.stringify({ name: "magpie-hud", version: ver }, null, 2));
    else writeOut(stdout, `magpie-hud v${ver}`);
    return { exitCode: 0, version: ver };
  }

  if (parsed.command === "help") {
    if (parsed.json) {
      writeOut(stdout, JSON.stringify({ name: "magpie-hud", version: ver, commands: [...STANDALONE_COMMANDS] }, null, 2));
    } else {
      writeOut(stdout, formatStandaloneHelp(ver));
    }
    return { exitCode: 0 };
  }

  if (parsed.command === "mcp") {
    await runStdioMcpServer({ stdin, stdout, version: ver });
    return { exitCode: 0 };
  }

  if (parsed.command === "status") {
    const lock = readStandaloneLock(env);
    const probePort = parsed.portSpecified ? parsed.port : (lock?.port ?? parsed.port);
    const service = probePort > 0 ? await probeHudService(probePort) : null;
    const desktop = desktopStatus();
    const hooks = channelsOverview(env, channelRoot(env));
    const payload = {
      ok: true,
      version: ver,
      port: probePort,
      url: probePort > 0 ? `http://127.0.0.1:${probePort}/` : null,
      serviceRunning: Boolean(service),
      serviceInfo: service?.body ?? null,
      lock,
      desktop,
      hooks,
    };
    if (parsed.json) {
      writeOut(stdout, JSON.stringify(payload, null, 2));
    } else {
      writeOut(stdout, `鹊楼 Magpie HUD v${ver}`);
      writeOut(stdout, `  服务状态：${service ? `运行中 (${payload.url})` : `未运行 (端口 ${probePort})`}`);
      writeOut(stdout, `  独立锁檔：${lock ? `PID ${lock.pid} (${lock.alive ? "存活" : "已残留"})` : "无"}`);
      writeOut(stdout, `  桌面 HUD：${desktop.alive ? `运行中 (PID ${desktop.pid}, ${desktop.binary || "native"})` : `未运行 (${desktop.reason || desktop.binary || "无二进制"})`}`);
      const hookItems = Object.entries(hooks?.channels ?? {})
        .map(([k, v]) => `${k}:${v?.installed ? (v?.upToDate ? "已就绪" : "待更新") : (v?.detected ? "已发现未接" : "未装")}`)
        .join(" | ");
      if (hookItems) writeOut(stdout, `  实时钩子：${hookItems}`);
    }
    return { exitCode: 0, payload };
  }

  if (parsed.command === "stop") {
    const lock = readStandaloneLock(env);
    let stoppedServer = false;
    let killedPid = null;
    if (lock?.pid && lock.pid !== process.pid && lock.alive) {
      try {
        process.kill(lock.pid, "SIGTERM");
        stoppedServer = true;
        killedPid = lock.pid;
      } catch { /* ignore */ }
    }
    const lockRemoved = removeStandaloneLock(env);
    const desktopRes = parsed.all
      ? stopAllHudProcesses({ keepWanted: true })
      : stopDesktop({ keepWanted: true });
    const payload = {
      ok: true,
      stoppedServer,
      killedPid,
      lockRemoved,
      desktop: desktopRes,
    };
    if (parsed.json) {
      writeOut(stdout, JSON.stringify(payload, null, 2));
    } else {
      writeOut(
        stdout,
        stoppedServer
          ? `已向独立鹊楼服务 (PID ${killedPid}) 发送停止信号。`
          : "未检测到运行中的独立鹊楼服务进程。",
      );
      if (desktopRes?.stopped) writeOut(stdout, "已停止桌面 HUD 浮窗。");
    }
    return { exitCode: 0, payload };
  }

  if (parsed.command === "doctor") {
    const report = parsed.heal
      ? healSystem({ env, port: parsed.port, restartDesktop: false })
      : (() => {
          const doc = runDoctor({ env });
          const { _internal: _drop, ...clean } = doc;
          return clean;
        })();
    if (parsed.json) {
      writeOut(stdout, JSON.stringify(report, null, 2));
    } else if (parsed.heal) {
      writeOut(stdout, `鹊楼自愈完成：修复 ${report.healedCount} 项，当前得分 ${report.after?.score ?? 0}/100`);
      for (const act of report.actions ?? []) {
        writeOut(stdout, `  [${act.status}] ${act.id}: ${act.detail}`);
      }
    } else {
      writeOut(
        stdout,
        `鹊楼体检得分：${report.score}/100（正常 ${report.summary.ok} / 警告 ${report.summary.warn} / 异常 ${report.summary.bad}）`,
      );
      for (const item of report.checks ?? []) {
        const icon = item.status === "ok" ? "✓" : item.status === "warn" ? "!" : "✗";
        writeOut(stdout, `  ${icon} ${item.label}: ${item.detail}`);
      }
    }
    return { exitCode: report.ok ? 0 : 1, report };
  }

  if (parsed.command === "hooks") {
    const root = channelRoot(env);
    const out =
      parsed.hooksAction === "install"
        ? autoConnectAll(root, env)
        : parsed.hooksAction === "uninstall"
          ? uninstallAllHooks(root, env)
          : channelsOverview(env, root);
    if (parsed.json) {
      writeOut(stdout, JSON.stringify(out, null, 2));
    } else {
      writeOut(stdout, `鹊楼实时钩子 [${parsed.hooksAction}]：${JSON.stringify(out.summary ?? out.channels ?? out)}`);
    }
    return { exitCode: out?.ok === false ? 1 : 0, result: out };
  }

  // ── start：独立拉起鹊楼本地服务 + 桌面 HUD ──
  const prevOffline = process.env.MAGPIE_HUD_OFFLINE;
  if (parsed.offline) process.env.MAGPIE_HUD_OFFLINE = "1";

  const engine = await bridgeEngine();
  let service;
  let ownsLocalService = false;
  if (parsed.port === 0) {
    const svc = createPageService({ port: 0, engine });
    await svc.start();
    service = svc;
    ownsLocalService = true;
  } else {
    service = await startPageService({ port: parsed.port }, engine);
    ownsLocalService = Boolean(service && !service.adopted && !service.error);
  }

  if (!service || service.error) {
    const msg = service?.error || "无法启动本地页面服务";
    if (parsed.json) writeOut(stderr, JSON.stringify({ ok: false, error: msg }, null, 2));
    else writeOut(stderr, `启动失败：${msg}`);
    if (parsed.offline && prevOffline === undefined) delete process.env.MAGPIE_HUD_OFFLINE;
    return { exitCode: 1, error: msg };
  }

  const actualPort = service.port;
  const stopSampler = engine ? startQuotaSampler(engine) : () => {};
  let wroteLock = false;
  if (ownsLocalService) {
    try {
      writeStandaloneLock({ pid: process.pid, port: actualPort, startedAt: Date.now(), mode: "standalone" }, env);
      wroteLock = true;
    } catch { /* best effort */ }
  }

  let hudSettings = null;
  try { hudSettings = readSettings(); } catch { /* ignore */ }

  let desktopLaunch = { wanted: false, started: false, reason: "已通过 --no-hud 跳过" };
  const wantDesktop = !parsed.noHud && desktopWanted({ desktop: true }, hudSettings);
  if (wantDesktop) {
    if (desktopBinary()) {
      desktopLaunch = noteLaunch({ wanted: true, ...launchDesktop({ port: actualPort }) });
    } else if (!parsed.offline && env.MAGPIE_HUD_OFFLINE !== "1" && env.MAGPIE_HUD_INTEL_OFFLINE !== "1") {
      desktopLaunch = noteLaunch({ wanted: true, started: false, reason: "正在按需获取当前平台桌面 HUD…" });
      ensureAndLaunchDesktop({ port: actualPort, env })
        .then((res) => {
          if (res?.started) writeOut(stderr, `[magpie-hud] 已下载并启动桌面 HUD (PID ${res.pid})`);
          else if (res?.error) writeOut(stderr, `[magpie-hud] 桌面 HUD 下载失败：${res.error}`);
        })
        .catch(() => {});
    } else {
      desktopLaunch = noteLaunch({ wanted: true, started: false, reason: "离线模式未下载桌面引擎" });
    }
  } else {
    noteLaunch({ wanted: false, started: false, reason: parsed.noHud ? "命令行 --no-hud" : "已按设置关闭" });
  }

  const panelUrl = `http://127.0.0.1:${actualPort}/`;
  const hudUrl = `http://127.0.0.1:${actualPort}/hud.html`;
  if (parsed.open) openExternalUrl(panelUrl);

  const info = {
    ok: true,
    version: ver,
    pid: process.pid,
    port: actualPort,
    adopted: Boolean(service.adopted),
    panelUrl,
    hudUrl,
    desktop: desktopLaunch,
  };

  if (parsed.json) {
    writeOut(stdout, JSON.stringify(info));
  } else {
    writeOut(stdout, `鹊楼 Magpie HUD v${ver} 已就绪（独立模式）`);
    writeOut(stdout, `  控制台地址：${panelUrl}`);
    writeOut(stdout, `  桌面浮窗页：${hudUrl}`);
    if (service.adopted) {
      writeOut(stdout, `  服务复用：已连接运行中的本地服务（端口 ${actualPort}）`);
    }
    if (desktopLaunch.started) {
      writeOut(stdout, `  原生桌面 HUD：已启动 (PID ${desktopLaunch.pid})`);
    } else if (wantDesktop) {
      writeOut(stdout, `  原生桌面 HUD：${desktopLaunch.reason}`);
    }
    writeOut(stdout, "  按 Ctrl+C 停止独立服务。");
  }

  let stopped = false;
  let resolveExit = null;
  const shutdown = async () => {
    if (stopped) return;
    stopped = true;
    try { stopSampler(); } catch { /* ignore */ }
    if (desktopLaunch.started) {
      try { stopDesktop({ keepWanted: true }); } catch { /* ignore */ }
    }
    if (ownsLocalService) {
      try {
        if (parsed.port === 0 && typeof service.stop === "function") await service.stop();
        else await stopPageServices();
      } catch { /* ignore */ }
    }
    if (wroteLock) {
      removeStandaloneLock(env, { onlyPid: process.pid });
    }
    if (parsed.offline) {
      if (prevOffline === undefined) delete process.env.MAGPIE_HUD_OFFLINE;
      else process.env.MAGPIE_HUD_OFFLINE = prevOffline;
    }
    if (resolveExit) resolveExit({ exitCode: 0, info });
  };

  if (installSignalHandlers) {
    const onSig = () => { void shutdown(); };
    process.once("SIGINT", onSig);
    process.once("SIGTERM", onSig);
  }

  if (!waitForExit) {
    return { exitCode: 0, info, shutdown };
  }

  return new Promise((resolve) => {
    resolveExit = resolve;
  });
}
