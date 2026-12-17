// 目标 Agent 启动、窗口前置与项目目录跳转模块（零外部依赖，跨平台安全白名单）。
//
// 职责：
//   1. GUI 类 Agent（Antigravity / Codex / DSH / Cursor / TRAE / VS Code / Windsurf 等）：
//      优先查找已运行窗口并置顶（若传入 project 优先匹配标题含项目名的窗口）；未运行时拉起应用。
//   2. CLI 类 Agent（Claude Code / OpenCode / MiMo / Gemini / Qwen / Kimi / Pi 等）：
//      在目标项目目录中打开终端窗口并可附带续会命令（如 `claude --resume <id>`）。
//   3. 严格白名单校验 client id 与路径，拒绝命令注入。
import { existsSync } from "node:fs";
import { basename, join } from "node:path";
import { execFile, spawn } from "node:child_process";
import { homedir } from "node:os";

const HOME = () => process.env.MAGPIE_AGENTS_HOME || homedir();

// 各客户端启动与窗口前置描述表
export const LAUNCH_SPECS = Object.freeze({
  claude: {
    kind: "cli",
    bin: "claude",
    procNames: ["claude"],
    resumeArgs: (id) => (id ? ["--resume", id] : []),
  },
  "claude-desktop": {
    kind: "gui",
    procNames: ["Claude"],
    winExe: ["AppData/Local/AnthropicClaude/claude.exe", "AppData/Local/Programs/claude-desktop/Claude.exe"],
    winAppId: "Claude_pzs8sxrjxfjjc!Claude",
    winAppxName: "Claude",
    macApp: "Claude",
  },
  codex: {
    kind: "gui",
    bin: "codex",
    procNames: ["Codex", "codex"],
    winAppId: "OpenAI.Codex_2p2nqsd0c76g0!App",
    winAppxName: "OpenAI.Codex",
    uri: "codex://",
    macApp: "Codex",
    resumeArgs: (id) => (id ? ["resume", id] : []),
  },
  dsh: {
    kind: "gui",
    bin: "dsh",
    procNames: ["DeepSeek Harness", "dsh"],
    winExe: [
      "AppData/Local/Programs/DeepSeek Harness/DeepSeek Harness.exe",
      "E:/Users/Administrator/AppData/Local/Programs/DeepSeek Harness/DeepSeek Harness.exe",
    ],
    macApp: "DeepSeek Harness",
  },
  antigravity: {
    kind: "gui",
    procNames: ["Antigravity"],
    winExe: ["AppData/Local/Programs/antigravity/Antigravity.exe"],
    winAppId: "electron.app.Antigravity",
    macApp: "Antigravity",
  },
  agy: {
    kind: "cli",
    bin: "agy",
    procNames: ["agy"],
  },
  opencode: {
    kind: "cli",
    bin: "opencode",
    procNames: ["opencode"],
    resumeArgs: (id) => (id ? ["-s", id] : []),
  },
  mimocode: {
    kind: "cli",
    bin: "mimocode",
    procNames: ["mimocode"],
    resumeArgs: (id) => (id ? ["-s", id] : []),
  },
  gemini: {
    kind: "cli",
    bin: "gemini",
    procNames: ["gemini"],
    resumeArgs: (id) => (id ? ["--resume", id] : []),
  },
  qwen: {
    kind: "cli",
    bin: "qwen",
    procNames: ["qwen"],
    resumeArgs: (id) => (id ? ["--resume", id] : []),
  },
  kimi: {
    kind: "cli",
    bin: "kimi",
    procNames: ["kimi"],
  },
  cursor: {
    kind: "gui",
    bin: "cursor",
    procNames: ["Cursor"],
    winExe: ["AppData/Local/Programs/cursor/Cursor.exe"],
    macApp: "Cursor",
  },
  trae: {
    kind: "gui",
    bin: "trae",
    procNames: ["Trae", "TRAE"],
    winExe: ["AppData/Local/Programs/Trae/Trae.exe"],
    macApp: "Trae",
  },
  "trae-cn": {
    kind: "gui",
    bin: "trae",
    procNames: ["Trae CN", "Trae"],
    winExe: ["AppData/Local/Programs/Trae CN/Trae CN.exe"],
    macApp: "Trae CN",
  },
  vscode: {
    kind: "gui",
    bin: "code",
    procNames: ["Code"],
    winExe: ["AppData/Local/Programs/Microsoft VS Code/Code.exe"],
    macApp: "Visual Studio Code",
  },
  windsurf: {
    kind: "gui",
    bin: "windsurf",
    procNames: ["Windsurf"],
    winExe: ["AppData/Local/Programs/Windsurf/Windsurf.exe"],
    macApp: "Windsurf",
  },
  codebuddy: {
    kind: "gui",
    bin: "codebuddy",
    procNames: ["CodeBuddy", "codebuddy"],
    winExe: ["AppData/Local/Programs/CodeBuddy/CodeBuddy.exe"],
    macApp: "CodeBuddy",
  },
  workbuddy: {
    kind: "gui",
    bin: "workbuddy",
    procNames: ["WorkBuddy", "workbuddy"],
    winExe: ["AppData/Local/Programs/WorkBuddy/WorkBuddy.exe"],
    macApp: "WorkBuddy",
  },
  "workbuddy-ai": {
    kind: "gui",
    bin: "workbuddy-ai",
    procNames: ["WorkBuddy AI", "WorkBuddy"],
    macApp: "WorkBuddy AI",
  },
  qoder: {
    kind: "gui",
    bin: "qoder",
    procNames: ["Qoder"],
    winExe: ["AppData/Local/Programs/Qoder/Qoder.exe"],
    macApp: "Qoder",
  },
  zcode: {
    kind: "cli",
    bin: "zcode",
    procNames: ["zcode"],
  },
  zed: {
    kind: "gui",
    bin: "zed",
    procNames: ["Zed"],
    macApp: "Zed",
  },
  kiro: {
    kind: "gui",
    bin: "kiro",
    procNames: ["Kiro"],
    winExe: ["AppData/Local/Programs/Kiro/Kiro.exe"],
    macApp: "Kiro",
  },
  cherrystudio: {
    kind: "gui",
    procNames: ["Cherry Studio"],
    winExe: ["AppData/Local/Programs/cherry-studio/Cherry Studio.exe"],
    macApp: "Cherry Studio",
  },
  obsidian: {
    kind: "gui",
    procNames: ["Obsidian"],
    winExe: ["AppData/Local/Programs/obsidian/Obsidian.exe"],
    macApp: "Obsidian",
  },
  openclaw: {
    kind: "cli",
    bin: "openclaw",
    procNames: ["openclaw"],
  },
  pi: {
    kind: "cli",
    bin: "pi",
    procNames: ["pi"],
  },
  goose: {
    kind: "cli",
    bin: "goose",
    procNames: ["goose"],
  },
  copilot: {
    kind: "cli",
    bin: "copilot",
    procNames: ["copilot"],
  },
  droid: {
    kind: "cli",
    bin: "droid",
    procNames: ["droid"],
  },
  magpie: {
    kind: "gui",
    bin: "magpie",
    procNames: ["magpie"],
    macApp: "Magpie",
  },
});

function sanitizeId(s) {
  const clean = String(s || "").trim();
  return /^[a-zA-Z0-9._:@#-]{1,96}$/.test(clean) ? clean : "";
}

function stripPrefix(client, sessionId) {
  const s = String(sessionId || "").trim();
  if (!s) return "";
  const idx = s.indexOf(":");
  const raw = idx > 0 && s.slice(0, idx) === client ? s.slice(idx + 1) : s;
  return /^[a-zA-Z0-9._-]{1,128}$/.test(raw) ? raw : "";
}

function psRun(script, timeout = 5000) {
  return new Promise((resolve) => {
    try {
      execFile(
        "powershell.exe",
        ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script],
        { timeout, windowsHide: true },
        (err, stdout) => {
          resolve({ ok: !err, stdout: String(stdout || "").trim(), error: err ? String(err.message) : "" });
        },
      );
    } catch (e) {
      resolve({ ok: false, stdout: "", error: String(e?.message ?? e) });
    }
  });
}

function psSingleQuote(s) {
  return "'" + String(s || "").replace(/'/g, "''") + "'";
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * 尝试前置已运行的桌面应用或终端窗口（参考 agent-hud-open navigation：
 * 使用 EnumWindows 覆盖 Electron 多进程与最小化窗口，并经 AttachThreadInput 绕过 Win32 前台锁）。
 */
async function focusRunningWindow(procNames, titleHint = "") {
  if (!procNames?.length) return false;
  if (process.platform === "win32") {
    const namesArr = procNames.map(psSingleQuote).join(",");
    const hint = psSingleQuote(titleHint);
    const script = `
Add-Type @"
using System;
using System.Text;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
public class MagpieWinFocus {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, StringBuilder sb, int max);

  public static string FocusMatch(string[] names, string hint) {
    var nameSet = new HashSet<string>(names, StringComparer.OrdinalIgnoreCase);
    var pidName = new Dictionary<uint, string>();
    foreach (var p in Process.GetProcesses()) {
      try {
        if (nameSet.Contains(p.ProcessName)) pidName[(uint)p.Id] = p.ProcessName;
      } catch {}
    }
    if (pidName.Count == 0) return "";
    IntPtr best = IntPtr.Zero;
    int bestScore = -1;
    string bestTitle = "";
    string bestProc = "";
    EnumWindows((h, l) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (!pidName.ContainsKey(pid)) return true;
      var sb = new StringBuilder(256);
      GetWindowTextW(h, sb, 256);
      string title = sb.ToString().Trim();
      if (string.IsNullOrEmpty(title)) return true;
      bool vis = IsWindowVisible(h);
      bool iconic = IsIconic(h);
      if (!vis && !iconic) return true;
      int score = vis ? 10 : 5;
      if (!string.IsNullOrEmpty(hint) && title.IndexOf(hint, StringComparison.OrdinalIgnoreCase) >= 0) score += 50;
      if (score > bestScore) { bestScore = score; best = h; bestTitle = title; bestProc = pidName[pid]; }
      return true;
    }, IntPtr.Zero);
    if (best == IntPtr.Zero) return "";
    if (IsIconic(best)) ShowWindow(best, 9); else ShowWindow(best, 5);
    IntPtr fg = GetForegroundWindow();
    uint fgPid; uint fgTid = fg != IntPtr.Zero ? GetWindowThreadProcessId(fg, out fgPid) : 0;
    uint curTid = GetCurrentThreadId();
    uint dummy; uint targetTid = GetWindowThreadProcessId(best, out dummy);
    if (fgTid != 0 && fgTid != curTid) AttachThreadInput(curTid, fgTid, true);
    if (targetTid != 0 && targetTid != curTid) AttachThreadInput(curTid, targetTid, true);
    BringWindowToTop(best);
    SetForegroundWindow(best);
    if (fgTid != 0 && fgTid != curTid) AttachThreadInput(curTid, fgTid, false);
    if (targetTid != 0 && targetTid != curTid) AttachThreadInput(curTid, targetTid, false);
    return "FOCUSED:" + bestProc + "|" + bestTitle;
  }
}
"@
$names = @(${namesArr})
$hint = ${hint}
$res = [MagpieWinFocus]::FocusMatch($names, $hint)
if ($res) { Write-Output $res }
`;
    const r = await psRun(script, 5000);
    return r.stdout.includes("FOCUSED:");
  }
  if (process.platform === "darwin") {
    const app = procNames[0];
    return new Promise((resolve) => {
      execFile("open", ["-a", app], { timeout: 3000 }, (err) => resolve(!err));
    });
  }
  return false;
}

/**
 * 构建精确会话深链（对齐 agent-hud-open/crates/platform/src/navigation.rs）：
 *   - Codex 线程：codex://threads/<uuid>
 *   - Cursor 云端/本地会话：cursor://anysphere.cursor-deeplink/agent?id=<bc-...> 或 cursor://file/<path>
 */
export function buildSessionDeepLink(client, rawSid, validProject = "") {
  const cid = String(client || "").toLowerCase();
  if (cid === "codex" && rawSid && UUID_RE.test(rawSid)) {
    return `codex://threads/${rawSid}`;
  }
  if (cid === "cursor") {
    if (rawSid && rawSid.startsWith("bc-") && /^[A-Za-z0-9_-]{4,128}$/.test(rawSid)) {
      return `cursor://anysphere.cursor-deeplink/agent?id=${encodeURIComponent(rawSid)}`;
    }
    if (validProject) {
      const normalized = validProject.replace(/\\/g, "/").replace(/^\/?/, "/");
      return `cursor://file${normalized}`;
    }
  }
  return null;
}

function findWinExe(candidates = []) {
  const h = HOME();
  for (const rel of candidates) {
    const p = /^[a-zA-Z]:[\\/]/.test(rel) ? rel : join(h, rel);
    if (existsSync(p)) return p;
  }
  return null;
}

/**
 * 拉起 Windows Store / MSIX 桌面应用（如 OpenAI.Codex、Claude Desktop）。
 * 优先按包名动态查询 Get-StartApps 获取最新 AUMID，失败再回退静态 winAppId，经 explorer.exe 启动。
 */
async function launchWinStoreApp(winAppId, winAppxName) {
  if (process.platform !== "win32" || (!winAppId && !winAppxName)) return false;
  const fallback = String(winAppId || "").trim();
  const appx = String(winAppxName || "").trim();
  const script = `
$fallback = ${psSingleQuote(fallback)}
$appx = ${psSingleQuote(appx)}
$appId = $fallback
if ($appx) {
  try {
    $hit = Get-StartApps | Where-Object { $_.AppID -ilike "$appx*" -or $_.Name -ieq $appx } | Select-Object -First 1
    if ($hit -and $hit.AppID) { $appId = $hit.AppID }
  } catch {}
}
if ($appId -and $appId -match '^[A-Za-z0-9._!-]+$') {
  Start-Process explorer.exe -ArgumentList @("shell:AppsFolder\\$appId")
  Write-Output "MSIX_OK"
}
`;
  const r = await psRun(script, 5000);
  return r.stdout.includes("MSIX_OK");
}

async function isWinUriRegistered(uri) {
  const scheme = String(uri || "").split(":")[0].trim();
  if (!/^[a-zA-Z0-9+.-]+$/.test(scheme)) return false;
  const r = await psRun(`if (Test-Path "Registry::HKEY_CLASSES_ROOT\\${scheme}\\shell\\open\\command") { Write-Output "YES" }`, 2500);
  return r.stdout.includes("YES");
}

function spawnDetached(cmd, args = [], cwd = undefined) {
  try {
    const child = spawn(cmd, args, {
      cwd: cwd && existsSync(cwd) ? cwd : undefined,
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

/**
 * 打开项目目录（资源管理器 / Finder）。
 */
export async function openFolder(dirPath) {
  const p = String(dirPath || "").trim();
  if (!p || !existsSync(p)) return { ok: false, error: "目标项目目录不存在。" };
  if (process.platform === "win32") {
    const ok = spawnDetached("explorer.exe", [p]);
    return ok ? { ok: true, action: "folder", path: p } : { ok: false, error: "无法打开资源管理器。" };
  }
  if (process.platform === "darwin") {
    return spawnDetached("open", [p]) ? { ok: true, action: "folder", path: p } : { ok: false, error: "无法打开 Finder。" };
  }
  return spawnDetached("xdg-open", [p]) ? { ok: true, action: "folder", path: p } : { ok: false, error: "无法打开目录。" };
}

/**
 * 聚焦或启动目标 Agent / 恢复目标会话。
 * @param {{ client: string, sessionId?: string, project?: string, mode?: "focus"|"launch"|"resume"|"folder" }} opts
 */
export async function launchOrFocusAgent({ client, sessionId = "", project = "", mode = "focus" } = {}) {
  const cid = sanitizeId(client).split("@")[0].split("#")[0];
  if (!cid) return { ok: false, error: "无效的 Agent 标识。" };

  if (mode === "folder") {
    return openFolder(project);
  }

  const spec = LAUNCH_SPECS[cid] ?? { kind: "cli", bin: cid, procNames: [cid] };
  const validProject = project && existsSync(project) ? project : "";
  const titleHint = validProject ? basename(validProject) : "";
  const rawSid = stripPrefix(cid, sessionId);

  // 0. 精确会话深链优先（如 codex://threads/<uuid>、cursor://anysphere.cursor-deeplink/agent?id=...）
  if (mode !== "launch") {
    const deepLink = buildSessionDeepLink(cid, rawSid, validProject);
    if (deepLink && process.platform === "win32" && (await isWinUriRegistered(deepLink))) {
      const ok = spawnDetached("cmd.exe", ["/c", "start", "", deepLink]);
      if (ok) {
        return { ok: true, action: "deeplink", client: cid, url: deepLink, message: `已直达 ${cid} 具体会话` };
      }
    }
  }

  // 1. 若是 GUI 应用且非强制新建，先尝试把已运行窗口（按项目目录标题优先）置顶
  if (spec.kind === "gui" && mode !== "resume") {
    const focused = await focusRunningWindow(spec.procNames, titleHint);
    if (focused) {
      return { ok: true, action: "focused", client: cid, message: titleHint ? `已前置 ${cid}（${titleHint}）窗口` : `已前置 ${cid} 窗口` };
    }
  }

  // 1.5 CLI 会话（Claude/Gemini/Qwen/OpenCode）：focus 模式下优先找含项目名的活跃终端窗口前置
  if (spec.kind === "cli" && mode === "focus" && titleHint) {
    const termFocused = await focusRunningWindow(["WindowsTerminal", "pwsh", "powershell", "cmd", "Code", "Cursor", "Antigravity"], titleHint);
    if (termFocused) {
      return { ok: true, action: "focused-terminal", client: cid, message: `已前置含 ${titleHint} 的终端/编辑器窗口` };
    }
  }

  // 2. 启动 GUI 应用
  if (spec.kind === "gui") {
    if (process.platform === "win32") {
      const exe = findWinExe(spec.winExe);
      if (exe) {
        const args = validProject ? [validProject] : [];
        if (spawnDetached(exe, args, validProject)) {
          return { ok: true, action: "launched", client: cid, message: `已启动 ${cid}` };
        }
      }
      if (spec.winAppId || spec.winAppxName) {
        if (await launchWinStoreApp(spec.winAppId, spec.winAppxName)) {
          return { ok: true, action: "launched", client: cid, message: `已启动 ${cid}` };
        }
      }
      if (spec.uri && (await isWinUriRegistered(spec.uri))) {
        const ok = spawnDetached("cmd.exe", ["/c", "start", "", spec.uri]);
        if (ok) return { ok: true, action: "launched", client: cid, message: `已拉起 ${cid}` };
      }
      if (spec.bin) {
        const args = validProject ? [validProject] : [];
        if (spawnDetached("cmd.exe", ["/c", "start", "", spec.bin, ...args], validProject)) {
          return { ok: true, action: "launched", client: cid, message: `已通过命令启动 ${cid}` };
        }
      }
    } else if (process.platform === "darwin" && spec.macApp) {
      const args = validProject ? ["-a", spec.macApp, validProject] : ["-a", spec.macApp];
      if (spawnDetached("open", args)) {
        return { ok: true, action: "launched", client: cid, message: `已启动 ${spec.macApp}` };
      }
    }
    return { ok: false, error: `未找到 ${cid} 可执行程序或未能拉起。` };
  }

  // 3. CLI 类 Agent：在新终端窗口启动或续会
  const bin = spec.bin || cid;
  if (!/^[a-zA-Z0-9._-]+$/.test(bin)) {
    return { ok: false, error: `非法命令名：${bin}` };
  }
  const cliArgs = rawSid && typeof spec.resumeArgs === "function" ? spec.resumeArgs(rawSid) : [];
  if (process.platform === "win32") {
    const cwd = validProject || HOME();
    const cmdLine = [bin, ...cliArgs].join(" ");
    // 优先使用 Windows Terminal (wt.exe)，不存在则回落到 powershell
    const script = `
$cwd = ${psSingleQuote(cwd)}
$cmd = ${psSingleQuote(cmdLine)}
$wt = Get-Command wt.exe -ErrorAction SilentlyContinue
if ($wt) {
  Start-Process wt.exe -ArgumentList @("-d", $cwd, "powershell.exe", "-NoExit", "-Command", $cmd)
  Write-Output "OK:WT"
} else {
  Start-Process powershell.exe -WorkingDirectory $cwd -ArgumentList @("-NoExit", "-Command", $cmd)
  Write-Output "OK:PS"
}
`;
    const r = await psRun(script, 5000);
    if (r.stdout.includes("OK:")) {
      return {
        ok: true,
        action: rawSid ? "resumed" : "launched",
        client: cid,
        command: cmdLine,
        message: rawSid ? `已在终端恢复 ${cid} 会话` : `已在终端启动 ${cid}`,
      };
    }
    return { ok: false, error: r.error || `无法在终端拉起 ${bin}` };
  }

  if (process.platform === "darwin") {
    const cwd = validProject || HOME();
    const cmdLine = `cd ${JSON.stringify(cwd)} && ${[bin, ...cliArgs].join(" ")}`;
    const ok = spawnDetached("osascript", ["-e", `tell application "Terminal" to do script ${JSON.stringify(cmdLine)}`]);
    return ok ? { ok: true, action: "launched", client: cid } : { ok: false, error: "无法打开 Terminal" };
  }

  return { ok: false, error: "当前平台暂不支持自动打开终端启动 CLI。" };
}

/**
 * 原生系统通知兜底（Windows PowerShell Toast / BalloonTip，macOS osascript）。
 * 当 HUD 运行在浏览器或需要测试系统通知时，直接经本地服务弹出系统级通知。
 */
export async function sendNativeNotification({ title = "鹊楼 Magpie HUD", body = "" } = {}) {
  const cleanTitle = String(title || "鹊楼 Magpie HUD").slice(0, 120);
  const cleanBody = String(body || "").slice(0, 320);
  if (process.platform === "win32") {
    const t = psSingleQuote(cleanTitle);
    const b = psSingleQuote(cleanBody);
    const script = `
$title = ${t}
$body = ${b}
try {
  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
  [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
  $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
  $escT = [System.Security.SecurityElement]::Escape($title)
  $escB = [System.Security.SecurityElement]::Escape($body)
  $xml.LoadXml("<toast><visual><binding template='ToastGeneric'><text>$escT</text><text>$escB</text></binding></visual></toast>")
  $toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
  $appId = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe"
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
  Write-Output "TOAST_OK"
} catch {
  Add-Type -AssemblyName System.Windows.Forms
  $n = New-Object System.Windows.Forms.NotifyIcon
  $n.Icon = [System.Drawing.SystemIcons]::Information
  $n.BalloonTipTitle = $title
  $n.BalloonTipText = $body
  $n.Visible = $true
  $n.ShowBalloonTip(4500)
  Start-Sleep -Milliseconds 1200
  $n.Dispose()
  Write-Output "BALLOON_OK"
}
`;
    const r = await psRun(script, 6000);
    return { ok: r.stdout.includes("_OK"), method: r.stdout.includes("TOAST_OK") ? "toast" : "balloon", error: r.error || null };
  }
  if (process.platform === "darwin") {
    return new Promise((resolve) => {
      execFile(
        "osascript",
        ["-e", `display notification ${JSON.stringify(cleanBody)} with title ${JSON.stringify(cleanTitle)}`],
        { timeout: 3000 },
        (err) => resolve({ ok: !err, method: "osascript", error: err ? String(err.message) : null }),
      );
    });
  }
  return { ok: false, error: "当前系统不支持原生通知命令。" };
}

// ── 本机原生 TTS 兜底（Windows System.Speech / macOS say）─────────────────
let activeSpeechChild = null;

export function stopNativeSpeech() {
  if (activeSpeechChild) {
    try { activeSpeechChild.kill(); } catch { /* ignore */ }
    activeSpeechChild = null;
  }
  return { ok: true };
}

/**
 * 异步非阻塞朗读文本（供小鹊桌宠在 WebView2 speechSynthesis 无音色时的本机 SAPI 兜底）。
 */
export function speakNativeText({ text = "", rate = 1.0, volume = 0.9 } = {}) {
  const clean = String(text || "")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 260);
  if (!clean) return { ok: false, error: "朗读文本为空" };
  stopNativeSpeech();

  if (process.platform === "win32") {
    const sapiRate = Math.max(-4, Math.min(4, Math.round((Number(rate) - 1) * 6)));
    const sapiVol = Math.max(0, Math.min(100, Math.round(Number(volume) * 100)));
    const b64 = Buffer.from(clean, "utf8").toString("base64");
    const script = `
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$zh = $s.GetInstalledVoices() | Where-Object { $_.Enabled -and $_.VoiceInfo.Culture.Name -like 'zh*' } | Select-Object -First 1
if ($zh) { $s.SelectVoice($zh.VoiceInfo.Name) }
$s.Rate = ${sapiRate}
$s.Volume = ${sapiVol}
$txt = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String('${b64}'))
$s.Speak($txt)
$s.Dispose()
`;
    try {
      const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script], {
        stdio: "ignore",
        windowsHide: true,
      });
      activeSpeechChild = child;
      child.once("exit", () => { if (activeSpeechChild === child) activeSpeechChild = null; });
      child.unref?.();
      return { ok: true, engine: "windows-sapi" };
    } catch (error) {
      return { ok: false, error: String(error?.message ?? error) };
    }
  }
  if (process.platform === "darwin") {
    try {
      const wpm = Math.max(120, Math.min(320, Math.round(190 * (Number(rate) || 1))));
      const child = spawn("say", ["-r", String(wpm), clean], { stdio: "ignore" });
      activeSpeechChild = child;
      child.once("exit", () => { if (activeSpeechChild === child) activeSpeechChild = null; });
      child.unref?.();
      return { ok: true, engine: "macos-say" };
    } catch (error) {
      return { ok: false, error: String(error?.message ?? error) };
    }
  }
  return { ok: false, error: "当前平台不支持原生 TTS" };
}
