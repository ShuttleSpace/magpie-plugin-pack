#!/usr/bin/env node
// Magpie Plugin Pack 统一生命周期 CLI（零依赖，Node >= 22 ESM）。
//
// 入口：
//   node scripts/magpie-pack.mjs                 # TTY 进入品牌化交互菜单；非 TTY 等价 install --yes（纯 JSON）
//   node scripts/magpie-pack.mjs install         # 安装向导：编号步骤 / 默认项 / 计划摘要 / 结果总结
//   node scripts/magpie-pack.mjs update          # 更新：TTY 先预览「当前版本 → 最新版本」再确认
//   node scripts/magpie-pack.mjs uninstall       # 卸载：先列移除清单与保留数据路径，清除数据二次确认
//   node scripts/magpie-pack.mjs status|doctor|heal
//
// 契约：stdin/stdout 非 TTY、或传入 --yes / --json 时绝不输出横幅、进度或提问，
// stdout 为可直接 JSON.parse 的纯 JSON；交互提示与进度只走 TTY 分支。
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BRAND,
  CancelledError,
  askOrCancel,
  createLineReader,
  createStyler,
  detectLang,
  isInteractiveTerminal,
  parseSelection,
  parseYesNo,
  renderBrandBanner,
  renderBrandFooter,
  renderProgressLine,
  renderStepHeading,
} from "./cli-ui.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(HERE, "..");
const LIFECYCLE_REL = join("plugins", "magpie-hud", "lib", "lifecycle.mjs");
const PLUGIN_ORDER = ["magpie-nest", "magpie-hud"];
const MANAGED_DATA_NAMES = ["hud-settings.json", "update-cache.json", "quota-history.jsonl", "intel-cache.json", "channel", "bin"];

const PLUGIN_LABELS = {
  "magpie-nest": {
    zh: "27 家网页版 / IDE AI 渠道（零运行时依赖）",
    en: "27 web-session / IDE AI channels (zero runtime deps)",
  },
  "magpie-hud": {
    zh: "本机 AI coding agent 桌面 HUD + 7 个 MCP 工具",
    en: "Desktop HUD + 7 MCP tools for local AI coding agents",
  },
};

function readJsonSafe(file) {
  try {
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

export function readRootVersion(root = ROOT) {
  const pkg = readJsonSafe(join(root, "package.json")) ?? {};
  return typeof pkg.version === "string" ? pkg.version : "0.0.0";
}

export function loadPlugins(root = ROOT) {
  const out = [];
  for (const name of PLUGIN_ORDER) {
    const dir = join(root, "plugins", name);
    const pkg = readJsonSafe(join(dir, "package.json"));
    if (!pkg) continue;
    const labels = PLUGIN_LABELS[name] ?? { zh: pkg.description || name, en: pkg.description || name };
    out.push({
      name,
      title: typeof pkg.magpie?.name === "string" ? pkg.magpie.name : name,
      version: typeof pkg.version === "string" ? pkg.version : "0.0.0",
      dir,
      labels,
    });
  }
  return out;
}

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

export function findMagpieCli(env = process.env, platform = process.platform) {
  if (env.MAGPIE_CLI && existsSync(env.MAGPIE_CLI)) return env.MAGPIE_CLI;
  const binNames = platform === "win32"
    ? ["magpie.exe", "magpie-windows-amd64.exe", "magpie.cmd", "magpie"]
    : ["magpie"];
  const pathDirs = String(env.PATH || env.Path || "").split(platform === "win32" ? ";" : ":").filter(Boolean);
  for (const dir of pathDirs) {
    for (const name of binNames) {
      const p = join(dir, name);
      if (existsSync(p)) return p;
    }
  }
  if (platform === "win32") {
    const extras = [
      env.ProgramFiles ? join(env.ProgramFiles, "magpie-windows-amd64.exe") : null,
      env["ProgramFiles(x86)"] ? join(env["ProgramFiles(x86)"], "magpie-windows-amd64.exe") : null,
      env.LOCALAPPDATA ? join(env.LOCALAPPDATA, "magpie", "magpie-windows-amd64.exe") : null,
    ].filter(Boolean);
    for (const p of extras) {
      if (existsSync(p)) return p;
    }
  }
  return null;
}

export function magpieConfigDir(env = process.env) {
  if (env.MAGPIE_AGENTS_HOME) return join(env.MAGPIE_AGENTS_HOME, ".config", "magpie");
  const candidates = [];
  if (env.XDG_CONFIG_HOME) candidates.push(join(env.XDG_CONFIG_HOME, "magpie"));
  candidates.push(join(homedir(), ".config", "magpie"));
  if (env.APPDATA) candidates.push(join(env.APPDATA, "magpie"));
  return candidates.find((p) => existsSync(p)) ?? candidates[0];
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

export function isLocalSpec(spec) {
  if (typeof spec !== "string" || !spec) return false;
  return /^[a-zA-Z]:[\\/]|^\.{1,2}[\\/]|^\//.test(spec) || (!spec.startsWith("github:") && !spec.startsWith("npm:") && existsSync(spec));
}

export function readRegistered(env = process.env) {
  const configDir = magpieConfigDir(env);
  const file = join(configDir, "plugins.json");
  const json = readJsonSafe(file);
  const list = Array.isArray(json?.plugins) ? json.plugins : [];
  const entries = {};
  for (const name of PLUGIN_ORDER) {
    const hit = list.find((e) => matchPluginSpec(e?.spec, name));
    entries[name] = hit ? String(hit.spec || "") : null;
  }
  return { configDir, file, entries };
}

function dirStats(dir) {
  let files = 0;
  let bytes = 0;
  try {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, ent.name);
      if (ent.isDirectory()) {
        const sub = dirStats(p);
        files += sub.files;
        bytes += sub.bytes;
      } else {
        files++;
        try { bytes += statSync(p).size; } catch { /* ignore */ }
      }
    }
  } catch { /* ignore */ }
  return { files, bytes };
}

export function agentsDataDir(env = process.env) {
  const base = env.MAGPIE_AGENTS_HOME ? env.MAGPIE_AGENTS_HOME : homedir();
  return join(base, ".magpie-agents");
}

export function dataPaths(env = process.env) {
  const dir = agentsDataDir(env);
  const items = [];
  for (const name of MANAGED_DATA_NAMES) {
    const p = join(dir, name);
    if (!existsSync(p)) continue;
    try {
      const st = statSync(p);
      if (st.isDirectory()) {
        const sub = dirStats(p);
        items.push({ name, path: p, type: "dir", files: sub.files, bytes: sub.bytes });
      } else {
        items.push({ name, path: p, type: "file", files: 1, bytes: st.size });
      }
    } catch { /* ignore */ }
  }
  return { dir, exists: existsSync(dir), managedNames: [...MANAGED_DATA_NAMES], items };
}

function formatBytes(n) {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function parseJsonOutput(text) {
  try {
    return JSON.parse(String(text || ""));
  } catch {
    return null;
  }
}

function runLifecycle(rt, cmd, extra = [], { timeoutMs = 20_000 } = {}) {
  const script = join(rt.root, LIFECYCLE_REL);
  if (!existsSync(script)) return { ok: false, error: "lifecycle.mjs not found", json: null, raw: "" };
  const res = rt.exec(process.execPath, [script, cmd, ...extra], { timeoutMs, cwd: rt.root });
  const json = parseJsonOutput(res.stdout);
  return { ok: res.ok, json, raw: res.stdout || res.stderr || "", error: res.ok ? null : (res.stderr || res.stdout || "").trim() };
}

function selectPlugins(all, pluginArg = "all") {
  const raw = String(pluginArg || "all").toLowerCase();
  if (raw === "all") return [...all];
  if (raw === "hud" || raw === "magpie-hud") return all.filter((p) => p.name === "magpie-hud");
  if (raw === "nest" || raw === "magpie-nest") return all.filter((p) => p.name === "magpie-nest");
  return [];
}

export function parseArgs(argv = []) {
  const out = {
    command: "",
    plugin: "all",
    yes: false,
    json: false,
    dryRun: false,
    purgeData: false,
    checkOnly: false,
    auto: false,
    magpie: "",
    lang: "",
    noColor: false,
    help: false,
    version: false,
    errors: [],
  };
  const commands = new Set(["install", "setup", "update", "uninstall", "remove", "status", "doctor", "heal", "menu", "help"]);
  const takeValue = (i, flag) => {
    const eq = flag.indexOf("=");
    if (eq > 0) return { value: flag.slice(eq + 1), next: i };
    const v = argv[i + 1];
    if (v === undefined || String(v).startsWith("-")) {
      out.errors.push(`missing value for ${flag}`);
      return { value: "", next: i };
    }
    return { value: v, next: i + 1 };
  };
  for (let i = 0; i < argv.length; i++) {
    const raw = String(argv[i]);
    if (raw === "-y" || raw === "--yes") { out.yes = true; continue; }
    if (raw === "--json") { out.json = true; continue; }
    if (raw === "--dry-run") { out.dryRun = true; continue; }
    if (raw === "--purge-data") { out.purgeData = true; continue; }
    if (raw === "--check-only") { out.checkOnly = true; continue; }
    if (raw === "--auto") { out.auto = true; continue; }
    if (raw === "--no-color") { out.noColor = true; continue; }
    if (raw === "-h" || raw === "--help") { out.help = true; continue; }
    if (raw === "-v" || raw === "--version") { out.version = true; continue; }
    if (raw.startsWith("--plugin")) {
      const { value, next } = takeValue(i, raw);
      out.plugin = value || "all";
      i = next;
      continue;
    }
    if (raw.startsWith("--magpie")) {
      const { value, next } = takeValue(i, raw);
      out.magpie = value || "";
      i = next;
      continue;
    }
    if (raw.startsWith("--lang")) {
      const { value, next } = takeValue(i, raw);
      out.lang = value || "";
      i = next;
      continue;
    }
    if (raw.startsWith("-")) {
      out.errors.push(`unknown option: ${raw}`);
      continue;
    }
    const lower = raw.toLowerCase();
    if (!out.command) {
      if (lower === "remove") out.command = "uninstall";
      else if (lower === "setup") out.command = "install";
      else if (commands.has(lower)) out.command = lower;
      else out.errors.push(`unknown command: ${raw}`);
    } else {
      out.errors.push(`unexpected argument: ${raw}`);
    }
  }
  if (!["all", "hud", "nest", "magpie-hud", "magpie-nest"].includes(String(out.plugin).toLowerCase())) {
    out.errors.push(`invalid --plugin value: ${out.plugin}`);
  }
  if (out.lang && !["zh", "en"].includes(String(out.lang).toLowerCase())) {
    out.errors.push(`invalid --lang value: ${out.lang}`);
  }
  return out;
}

function outputJson(output, payload) {
  output.write(`${JSON.stringify(payload, null, 2)}\n`);
}

function authorBlock() {
  return {
    name: BRAND.author,
    website: BRAND.authorUrl,
    project: BRAND.siteUrl,
    repository: BRAND.repoUrl,
    license: BRAND.license,
    email: BRAND.email,
  };
}

function makeLang(rt) {
  return (zh, en) => (rt.lang === "zh" ? zh : en);
}

function writeLines(output, lines) {
  for (const line of lines) output.write(`${line}\n`);
}

function summarizeSteps(steps) {
  const done = steps.filter((s) => s.status === "done").length;
  const skipped = steps.filter((s) => s.status === "skipped").length;
  const failed = steps.filter((s) => s.status === "failed");
  const warnings = steps.filter((s) => s.status === "warn");
  return { done, skipped, failed: failed.length, warnings: warnings.length };
}

function renderSummary(output, rt, { title, steps, nextSteps = [], extraLines = [] }) {
  const L = makeLang(rt);
  const s = rt.styler;
  const sum = summarizeSteps(steps);
  output.write("\n");
  output.write(`  ${s.bold(title)}\n`);
  output.write(`  ${L("成功", "Done")} ${sum.done} · ${L("跳过", "Skipped")} ${sum.skipped} · ${L("警告", "Warnings")} ${sum.warnings} · ${L("失败", "Failed")} ${sum.failed}\n`);
  for (const line of extraLines) output.write(`  ${line}\n`);
  for (const step of steps) {
    const mark = step.status === "done" ? s.green("✓") : step.status === "skipped" ? s.dim("-") : step.status === "warn" ? s.yellow("!") : s.red("✗");
    output.write(`  ${mark} ${step.label}${step.detail ? ` ${s.dim("·")} ${step.detail}` : ""}\n`);
  }
  if (nextSteps.length) {
    output.write(`\n  ${s.bold(L("下一步", "Next steps"))}\n`);
    for (const item of nextSteps) output.write(`  · ${item}\n`);
  }
  writeLines(output, renderBrandFooter(rt.lang, s));
}

// ───────────────────────────── install ─────────────────────────────

function defaultNextSteps(rt, selected) {
  const L = makeLang(rt);
  const steps = [];
  if (selected.some((p) => p.name === "magpie-nest")) {
    steps.push("magpie plugin login nest-inkstone", "magpie provider test nest-inkstone", "magpie quota");
  }
  if (selected.some((p) => p.name === "magpie-hud")) {
    steps.push(L("打开 Magpie → 插件 → 已安装 → 进入「鹊楼」设置中心", "Open Magpie → Plugins → Installed → open Magpie HUD settings"));
  }
  steps.push("magpie plugin");
  steps.push(`${L("查看更新日志", "Changelog")} ${BRAND.changelogUrl}`);
  steps.push(`${L("使用教程", "Tutorial")} ${BRAND.tutorialUrl}`);
  steps.push(`${L("常见问题", "FAQ")} ${BRAND.faqUrl}`);
  return steps;
}

export async function runInstall(rt, args, flowOpts = {}) {
  const L = makeLang(rt);
  const interactive = Boolean(rt.interactive && !args.yes && !args.json);
  const showBanner = flowOpts.showBanner !== false;
  const all = rt.plugins;
  const initial = selectPlugins(all, args.plugin);
  if (initial.length === 0) {
    const result = { ok: false, action: "install", error: "no plugins selected", author: authorBlock() };
    if (interactive) rt.output.write(`  ${L("未找到匹配的插件。", "No matching plugins.")}\n`);
    else outputJson(rt.output, result);
    return { exitCode: 1, result };
  }

  const registered = readRegistered(rt.env);
  let selected = initial;
  let magpieCli = args.magpie || rt.magpieCli || "";
  let syncHooks = selected.some((p) => p.name === "magpie-hud");

  if (interactive) {
    if (showBanner) writeLines(rt.output, renderBrandBanner({ lang: rt.lang, version: rt.version, styler: rt.styler }));
    const hasHudInitially = all.some((p) => p.name === "magpie-hud");
    const totalSteps = hasHudInitially ? 3 : 2;
    let stepNo = 1;

    // [1/N] 选择插件
    rt.output.write(`${renderStepHeading(stepNo, totalSteps, L("选择要安装的插件", "Choose plugins to install"), rt.styler)}\n`);
    rt.output.write(`    ${L("* 为默认选中；输入编号切换（如 1 或 1,2），a=全部，q=取消，直接回车确认默认。", "* marks the default; enter numbers to toggle (e.g. 1 or 1,2), a=all, q=cancel, Enter accepts defaults.")}\n`);
    all.forEach((p, idx) => {
      const isDefault = initial.includes(p);
      const reg = registered.entries[p.name];
      const status = reg ? L("[已安装]", "[installed]") : L("[未安装]", "[not installed]");
      const line = `    ${isDefault ? "*" : " "} [${idx + 1}] ${p.name} v${p.version}  ${p.labels[rt.lang]}  ${status}`;
      rt.output.write(`${isDefault ? rt.styler.cyan(line) : line}\n`);
    });
    const defaultIdx = initial.map((p) => all.indexOf(p)).filter((i) => i >= 0);
    const defaultLabel = defaultIdx.map((i) => i + 1).join(",");
    const ans1 = await askOrCancel(rt.reader, L(`  选择 [默认 ${defaultLabel}]: `, `  Selection [default ${defaultLabel}]: `));
    const sel = parseSelection(ans1, all.length, defaultIdx);
    if (sel.cancelled) {
      rt.output.write(`  ${L("已取消安装。", "Install cancelled.")}\n`);
      return { exitCode: 0, result: { ok: false, action: "install", cancelled: true, author: authorBlock() } };
    }
    if (sel.invalid) rt.output.write(`  ${rt.styler.yellow("!")} ${L("输入有误，已使用默认选择。", "Invalid input; using defaults.")}\n`);
    selected = sel.indices.map((i) => all[i]);
    stepNo += 1;

    // [2/N] Magpie CLI
    rt.output.write(`${renderStepHeading(stepNo, totalSteps, L("确认 Magpie CLI", "Confirm Magpie CLI"), rt.styler)}\n`);
    if (magpieCli) {
      rt.output.write(`    * ${L("自动发现", "auto-detected")}: ${magpieCli}\n`);
    } else {
      rt.output.write(`    ! ${L("未在 PATH 发现 magpie，请输入完整路径（或用 --magpie 指定）", "magpie not found in PATH; enter its full path (or pass --magpie)")}\n`);
    }
    const ans2 = await askOrCancel(
      rt.reader,
      magpieCli
        ? L("  Magpie CLI 路径（回车使用默认）: ", "  Magpie CLI path (Enter for default): ")
        : L("  Magpie CLI 路径: ", "  Magpie CLI path: "),
    );
    const typedPath = ans2.trim();
    if (typedPath) {
      magpieCli = typedPath;
      if (!existsSync(typedPath)) {
        rt.output.write(`  ${rt.styler.yellow("!")} ${L("该路径不存在，将继续尝试使用它（可能失败）。", "Path does not exist; will still try it (may fail).")}\n`);
      }
    }
    rt.magpieCli = magpieCli;
    stepNo += 1;

    // [3/3] Hooks
    if (selected.some((p) => p.name === "magpie-hud")) {
      rt.output.write(`${renderStepHeading(stepNo, totalSteps, L("同步已检测 Agent 托管钩子（鹊楼）", "Sync detected Agent hooks (HUD)"), rt.styler)}\n`);
      rt.output.write(`    * [Y] ${L("同步（默认）", "Sync (default)")}   [n] ${L("跳过", "Skip")}\n`);
      const ans3 = await askOrCancel(rt.reader, L("  回车确认 [Y]: ", "  Confirm [Y]: "));
      syncHooks = parseYesNo(ans3, true);
    } else {
      syncHooks = false;
    }

    // 计划摘要
    rt.output.write(`\n  ${rt.styler.bold(L("执行计划", "Plan"))}\n`);
    const planPluginText = selected.map((p) => {
      const reg = registered.entries[p.name];
      return `${p.name} v${p.version} (${reg ? L("已安装 → 跳过", "installed → skip") : L("未安装 → 安装", "not installed → install")})`;
    }).join("、");
    rt.output.write(`  · ${L("插件", "Plugins")}    ${planPluginText}\n`);
    rt.output.write(`  · Magpie     ${magpieCli || L("未找到", "not found")}\n`);
    rt.output.write(`  · ${L("同步钩子", "Sync hooks")}  ${syncHooks ? L("是（仅鹊楼）", "yes (HUD only)") : L("否", "no")}\n`);
    const confirm = await askOrCancel(rt.reader, L("  确认执行安装计划? [Y/n]（回车 = 执行）: ", "  Apply this install plan? [Y/n] (Enter = yes): "));
    if (!parseYesNo(confirm, true)) {
      rt.output.write(`  ${L("已取消安装。", "Install cancelled.")}\n`);
      return { exitCode: 0, result: { ok: false, action: "install", cancelled: true, author: authorBlock() } };
    }
    rt.output.write("\n");
  }

  const steps = [];
  const execSteps = [];
  for (const p of selected) {
    const label = `${p.name} v${p.version}`;
    const reg = registered.entries[p.name];
    if (reg) {
      const step = { id: p.name, label, status: "skipped", detail: L("已安装，跳过重复添加", "already installed, skipping") };
      steps.push(step);
      execSteps.push(step);
      continue;
    }
    if (!magpieCli) {
      const step = { id: p.name, label, status: "failed", detail: L("未找到 magpie CLI，请用 --magpie 指定路径", "magpie CLI not found; pass --magpie <path>") };
      steps.push(step);
      execSteps.push(step);
      continue;
    }
    const res = rt.exec(magpieCli, ["plugin", "add", p.dir], { timeoutMs: 60_000 });
    const detail = res.ok ? L("已安装", "installed") : (res.stderr || res.stdout || L("magpie plugin add 失败", "magpie plugin add failed")).trim().slice(0, 200);
    const step = { id: p.name, label, status: res.ok ? "done" : "failed", detail };
    steps.push(step);
    execSteps.push(step);
  }

  let hooksStep = null;
  if (syncHooks && selected.some((p) => p.name === "magpie-hud")) {
    const lc = runLifecycle(rt, "sync-hooks", [], { timeoutMs: 30_000 });
    const summary = lc.json?.summary;
    const detail = lc.ok
      ? L(`已同步托管钩子（新增 ${summary?.installed ?? 0}，更新 ${summary?.updated ?? 0}）`, `hooks synced (installed ${summary?.installed ?? 0}, updated ${summary?.updated ?? 0})`)
      : (lc.error || L("钩子同步失败", "hook sync failed")).slice(0, 200);
    hooksStep = { id: "hooks", label: L("同步已检测 Agent 托管钩子", "Sync detected Agent hooks"), status: lc.ok ? "done" : "warn", detail };
    steps.push(hooksStep);
  }

  const sum = summarizeSteps(steps);
  const result = {
    ok: sum.failed === 0,
    action: "install",
    cancelled: false,
    version: rt.version,
    lang: rt.lang,
    author: authorBlock(),
    plan: {
      plugins: selected.map((p) => ({ name: p.name, version: p.version, dir: p.dir, registered: Boolean(registered.entries[p.name]) })),
      magpieCli: magpieCli || null,
      syncHooks,
    },
    steps,
    results: {
      installed: steps.filter((s) => s.status === "done").map((s) => s.id),
      skipped: steps.filter((s) => s.status === "skipped").map((s) => s.id),
      failed: steps.filter((s) => s.status === "failed").map((s) => s.id),
      warnings: steps.filter((s) => s.status === "warn").map((s) => s.id),
    },
    nextSteps: defaultNextSteps(rt, selected),
  };

  if (interactive) {
    const s = rt.styler;
    execSteps.forEach((step, idx) => {
      const status = step.status === "skipped" ? "skipped" : step.status;
      rt.output.write(`${renderProgressLine(idx + 1, execSteps.length, step.label, status, step.detail, s)}\n`);
    });
    if (hooksStep) rt.output.write(`${renderProgressLine(execSteps.length + 1, execSteps.length + 1, hooksStep.label, hooksStep.status === "warn" ? "warn" : "done", hooksStep.detail, s)}\n`);
    renderSummary(rt.output, rt, {
      title: result.ok ? L("安装完成", "Install complete") : L("安装完成（含失败项）", "Install finished with failures"),
      steps,
      nextSteps: result.nextSteps,
    });
  } else {
    outputJson(rt.output, result);
  }
  return { exitCode: result.ok ? 0 : 1, result };
}

// ───────────────────────────── update ─────────────────────────────

function checkVersions(rt) {
  const currentVersion = rt.version;
  let latestVersion = null;
  let updateAvailable = false;
  let offline = true;
  let releaseUrl = null;
  let releaseNotes = "";
  let sourceUsed = null;
  const lc = runLifecycle(rt, "check", [], { timeoutMs: 8_000 });
  if (lc.ok && lc.json) {
    latestVersion = lc.json.latestVersion || null;
    updateAvailable = Boolean(lc.json.available);
    offline = Boolean(lc.json.offline);
    releaseUrl = lc.json.releaseUrl || null;
    releaseNotes = lc.json.releaseNotes || "";
    sourceUsed = lc.json.sourceUsed || null;
  }
  return { currentVersion, latestVersion, updateAvailable, offline, releaseUrl, releaseNotes, sourceUsed };
}

function runUpdateSteps(rt, selected, versionCheck) {
  const L = makeLang(rt);
  const steps = [];
  const registered = readRegistered(rt.env);
  const hasHud = selected.some((p) => p.name === "magpie-hud");
  const magpieCli = rt.args.magpie || rt.magpieCli || "";

  // 1) 停桌面 HUD 释放文件锁
  if (hasHud) {
    const lc = runLifecycle(rt, "stop-hud", [], { timeoutMs: 15_000 });
    steps.push({
      id: "stop-hud",
      label: L("停止桌面 HUD 释放文件锁", "Stop desktop HUD to release file locks"),
      status: lc.ok ? "done" : "warn",
      detail: lc.ok ? L("已请求停止桌面 HUD", "stop requested") : (lc.error || "").slice(0, 160),
    });
  }

  // 2) 本地 Git 仓库：工作区干净时 git pull --ff-only
  if (existsSync(join(rt.root, ".git"))) {
    const gitVer = rt.exec("git", ["--version"], { timeoutMs: 5_000 });
    if (!gitVer.ok) {
      steps.push({ id: "git-pull", label: L("拉取 Git 最新提交", "Pull latest Git commits"), status: "warn", detail: L("未找到 git，已跳过", "git not found, skipped") });
    } else {
      const st = rt.exec("git", ["-C", rt.root, "status", "--porcelain"], { timeoutMs: 10_000 });
      if (st.ok && st.stdout.trim()) {
        steps.push({ id: "git-pull", label: L("拉取 Git 最新提交", "Pull latest Git commits"), status: "warn", detail: L("检测到未提交改动，已跳过 git pull 以免覆盖代码", "uncommitted changes detected; skipped git pull to avoid overwriting") });
      } else {
        const pull = rt.exec("git", ["-C", rt.root, "pull", "--ff-only"], { timeoutMs: 45_000 });
        steps.push({
          id: "git-pull",
          label: L("拉取 Git 最新提交 (--ff-only)", "Pull latest Git commits (--ff-only)"),
          status: pull.ok ? "done" : "failed",
          detail: pull.ok ? (pull.stdout.trim().split("\n")[0] || L("已是最新", "up to date")).slice(0, 160) : (pull.stderr || pull.stdout || "git pull failed").trim().slice(0, 200),
        });
      }
    }
  } else {
    steps.push({ id: "git-pull", label: L("拉取 Git 最新提交", "Pull latest Git commits"), status: "skipped", detail: L("非 Git 仓库", "not a git checkout") });
  }

  // 3) npm / github 托管安装：magpie plugin update
  const remoteEntries = selected.filter((p) => {
    const spec = registered.entries[p.name];
    return spec && !isLocalSpec(spec);
  });
  if (remoteEntries.length > 0) {
    if (!magpieCli) {
      steps.push({ id: "plugin-update", label: L("通过 Magpie 升级托管插件", "Update managed plugins via Magpie"), status: "warn", detail: L("未找到 magpie CLI，请手动执行 magpie plugin update", "magpie CLI not found; run magpie plugin update manually") });
    } else {
      const res = rt.exec(magpieCli, ["plugin", "update"], { timeoutMs: 60_000 });
      steps.push({
        id: "plugin-update",
        label: L("通过 Magpie 升级托管插件", "Update managed plugins via Magpie"),
        status: res.ok ? "done" : "failed",
        detail: res.ok ? "magpie plugin update" : (res.stderr || res.stdout || "magpie plugin update failed").trim().slice(0, 200),
      });
    }
  } else {
    steps.push({ id: "plugin-update", label: L("通过 Magpie 升级托管插件", "Update managed plugins via Magpie"), status: "skipped", detail: L("所选插件均为本地路径加载或未登记", "selected plugins are local or unregistered") });
  }

  // 4) 同步过期钩子
  if (hasHud) {
    const lc = runLifecycle(rt, "sync-hooks", [], { timeoutMs: 30_000 });
    const summary = lc.json?.summary;
    steps.push({
      id: "sync-hooks",
      label: L("同步过期 Agent 托管钩子", "Sync outdated Agent hooks"),
      status: lc.ok ? "done" : "warn",
      detail: lc.ok ? L(`更新 ${summary?.updated ?? 0} 路，跳过 ${summary?.skipped ?? 0} 路`, `updated ${summary?.updated ?? 0}, skipped ${summary?.skipped ?? 0}`) : (lc.error || "").slice(0, 160),
    });
  }

  return { steps, versionCheck, selected, registered };
}

export async function runUpdate(rt, args, flowOpts = {}) {
  const L = makeLang(rt);
  const interactive = Boolean(rt.interactive && !args.auto && !args.json);
  const showBanner = flowOpts.showBanner !== false;
  const selected = selectPlugins(rt.plugins, args.plugin);
  const registered = readRegistered(rt.env);

  if (args.checkOnly) {
    const versionCheck = checkVersions(rt);
    const result = {
      ok: true,
      action: "update",
      checkOnly: true,
      version: rt.version,
      lang: rt.lang,
      author: authorBlock(),
      versionCheck,
      plugins: selected.map((p) => ({ name: p.name, version: p.version, registered: Boolean(registered.entries[p.name]), spec: registered.entries[p.name] || null })),
    };
    outputJson(rt.output, result);
    return { exitCode: 0, result };
  }

  if (interactive) {
    if (showBanner) writeLines(rt.output, renderBrandBanner({ lang: rt.lang, version: rt.version, styler: rt.styler }));
    const totalSteps = 3;
    rt.output.write(`${renderStepHeading(1, totalSteps, L("检查当前版本与最新版本", "Check installed vs latest version"), rt.styler)}\n`);
    const versionCheck = checkVersions(rt);
    const latestText = versionCheck.latestVersion
      ? `v${versionCheck.latestVersion}${versionCheck.updateAvailable ? "" : L("（已是最新）", " (up to date)")}`
      : L("未知（离线或网络不可用）", "unknown (offline or unreachable)");
    rt.output.write(`    ${L("当前版本", "Installed")}  v${versionCheck.currentVersion}\n`);
    rt.output.write(`    ${L("最新版本", "Latest")}     ${latestText}\n`);
    for (const p of selected) {
      const spec = registered.entries[p.name];
      rt.output.write(`    ${p.name} v${p.version}  ${spec ? `${L("已登记", "registered")}: ${spec}` : L("未在 Magpie 登记", "not registered in Magpie")}\n`);
    }
    rt.output.write("\n");
    rt.output.write(`${renderStepHeading(2, totalSteps, L("将同步的内容", "What will be synced"), rt.styler)}\n`);
    const planLines = [
      L("停止桌面 HUD 释放文件锁（仅鹊楼）", "Stop desktop HUD to release file locks (HUD only)"),
      L("git pull --ff-only（本地 Git 仓库且工作区干净；有未提交改动会跳过）", "git pull --ff-only (clean local git checkout; skipped when dirty)"),
      L("magpie plugin update（仅 npm / github: 托管安装）", "magpie plugin update (managed npm / github: installs only)"),
      L("同步过期 Agent 托管钩子（仅鹊楼）", "Sync outdated Agent hooks (HUD only)"),
    ];
    for (const line of planLines) rt.output.write(`    · ${line}\n`);
    const confirm = await askOrCancel(rt.reader, L("  确认执行更新? [Y/n]（回车 = 执行）: ", "  Apply update? [Y/n] (Enter = yes): "));
    if (!parseYesNo(confirm, true)) {
      rt.output.write(`  ${L("已取消更新。", "Update cancelled.")}\n`);
      return { exitCode: 0, result: { ok: false, action: "update", cancelled: true, author: authorBlock() } };
    }
    rt.output.write("\n");
    rt.output.write(`${renderStepHeading(3, totalSteps, L("执行更新", "Applying update"), rt.styler)}\n`);
    const { steps } = runUpdateSteps(rt, selected, versionCheck);
    steps.forEach((step, idx) => {
      rt.output.write(`${renderProgressLine(idx + 1, steps.length, step.label, step.status, step.detail, rt.styler)}\n`);
    });
    const sum = summarizeSteps(steps);
    const nextSteps = [
      L("若 Magpie 正在运行，请在 GUI「插件 → 已安装」重载插件或重启 Magpie 生效", "If Magpie is running, reload the plugin in Plugins → Installed or restart Magpie"),
      `${L("查看更新日志", "Changelog")} ${BRAND.changelogUrl}`,
      `${L("查看路线图", "Roadmap")} ${BRAND.roadmapUrl}`,
    ];
    renderSummary(rt.output, rt, {
      title: sum.failed === 0 ? L("更新完成", "Update complete") : L("更新完成（含失败项）", "Update finished with failures"),
      steps,
      nextSteps,
    });
    const result = {
      ok: sum.failed === 0,
      action: "update",
      cancelled: false,
      version: rt.version,
      lang: rt.lang,
      author: authorBlock(),
      versionCheck,
      steps,
      results: {
        done: steps.filter((s) => s.status === "done").map((s) => s.id),
        skipped: steps.filter((s) => s.status === "skipped").map((s) => s.id),
        failed: steps.filter((s) => s.status === "failed").map((s) => s.id),
        warnings: steps.filter((s) => s.status === "warn").map((s) => s.id),
      },
      nextSteps,
    };
    return { exitCode: result.ok ? 0 : 1, result };
  }

  // 非交互 / --auto / --json：纯 JSON
  const versionCheck = checkVersions(rt);
  const { steps } = runUpdateSteps(rt, selected, versionCheck);
  const sum = summarizeSteps(steps);
  const result = {
    ok: sum.failed === 0,
    action: "update",
    cancelled: false,
    auto: Boolean(args.auto),
    version: rt.version,
    lang: rt.lang,
    author: authorBlock(),
    versionCheck,
    steps,
    results: {
      done: steps.filter((s) => s.status === "done").map((s) => s.id),
      skipped: steps.filter((s) => s.status === "skipped").map((s) => s.id),
      failed: steps.filter((s) => s.status === "failed").map((s) => s.id),
      warnings: steps.filter((s) => s.status === "warn").map((s) => s.id),
    },
  };
  outputJson(rt.output, result);
  return { exitCode: result.ok ? 0 : 1, result };
}

// ───────────────────────────── uninstall ─────────────────────────────

function buildUninstallPlan(rt, selected) {
  const registered = readRegistered(rt.env);
  const data = dataPaths(rt.env);
  return {
    plugins: selected.map((p) => ({
      name: p.name,
      version: p.version,
      dir: p.dir,
      registered: Boolean(registered.entries[p.name]),
      spec: registered.entries[p.name] || null,
    })),
    hooks: selected.some((p) => p.name === "magpie-hud") ? ["dsh", "claude-code", "opencode"] : [],
    data: { dir: data.dir, keptByDefault: true, items: data.items },
    host: { configDir: registered.configDir, cliPath: rt.args.magpie || rt.magpieCli || null },
  };
}

function runUninstallSteps(rt, plan, { removeData = false } = {}) {
  const L = makeLang(rt);
  const steps = [];
  const magpieCli = rt.args.magpie || rt.magpieCli || "";
  const hasHud = plan.plugins.some((p) => p.name === "magpie-hud");

  if (hasHud) {
    const lc = runLifecycle(rt, "stop-hud", ["--disable"], { timeoutMs: 15_000 });
    steps.push({
      id: "stop-hud",
      label: L("停止桌面 HUD 与小鹊浮窗", "Stop desktop HUD and pet"),
      status: lc.ok ? "done" : "warn",
      detail: lc.ok ? L("已停止桌面 HUD 进程", "desktop HUD stopped") : (lc.error || "").slice(0, 160),
    });
    const clean = runLifecycle(rt, "clean-hooks", [], { timeoutMs: 20_000 });
    const summary = clean.json?.summary;
    steps.push({
      id: "clean-hooks",
      label: L("安全卸载 Agent 托管钩子（保留既有配置）", "Remove managed Agent hooks (keep existing configs)"),
      status: clean.ok ? "done" : "warn",
      detail: clean.ok ? L(`已卸载 ${summary?.removed ?? 0} 路钩子`, `removed ${summary?.removed ?? 0} hooks`) : (clean.error || "").slice(0, 160),
    });
  }

  if (removeData) {
    const data = dataPaths(rt.env);
    let removed = 0;
    const errors = [];
    for (const item of data.items) {
      try {
        rmSync(item.path, { recursive: true, force: true });
        removed++;
      } catch (error) {
        errors.push(`${item.name}: ${error?.message ?? error}`);
      }
    }
    steps.push({
      id: "remove-data",
      label: L("清除个人设置与历史统计数据", "Purge personal settings and history"),
      status: errors.length === 0 ? "done" : "failed",
      detail: errors.length === 0 ? L(`已清理 ${removed} 项托管数据`, `removed ${removed} managed items`) : errors.join("; ").slice(0, 200),
    });
  } else {
    steps.push({
      id: "remove-data",
      label: L("个人设置与历史统计数据", "Personal settings and history"),
      status: "skipped",
      detail: L(`已保留在 ${plan.data.dir}（下次重装即刻恢复）`, `kept at ${plan.data.dir} (restored on reinstall)`),
    });
  }

  for (const p of plan.plugins) {
    if (!p.registered) {
      steps.push({ id: `unregister:${p.name}`, label: L(`从 Magpie 注销 ${p.name}`, `Unregister ${p.name} from Magpie`), status: "skipped", detail: L("未在 plugins.json 登记", "not registered in plugins.json") });
      continue;
    }
    if (!magpieCli) {
      steps.push({ id: `unregister:${p.name}`, label: L(`从 Magpie 注销 ${p.name}`, `Unregister ${p.name} from Magpie`), status: "warn", detail: L(`未找到 magpie CLI，请手动执行 magpie plugin rm ${p.name}`, `magpie CLI not found; run magpie plugin rm ${p.name}`) });
      continue;
    }
    const target = stripSpecTag(p.spec) || p.name;
    let res = rt.exec(magpieCli, ["plugin", "rm", target], { timeoutMs: 20_000 });
    if (!res.ok && target !== p.name) res = rt.exec(magpieCli, ["plugin", "rm", p.name], { timeoutMs: 20_000 });
    steps.push({
      id: `unregister:${p.name}`,
      label: L(`从 Magpie 注销 ${p.name}`, `Unregister ${p.name} from Magpie`),
      status: res.ok ? "done" : "failed",
      detail: res.ok ? L("已从 Magpie 移除", "removed from Magpie") : (res.stderr || res.stdout || "magpie plugin rm failed").trim().slice(0, 200),
    });
  }
  return steps;
}

export async function runUninstall(rt, args, flowOpts = {}) {
  const L = makeLang(rt);
  const showBanner = flowOpts.showBanner !== false;
  const interactive = Boolean(rt.interactive && !args.yes && !args.json);
  const selected = selectPlugins(rt.plugins, args.plugin);
  const plan = buildUninstallPlan(rt, selected);

  if (args.dryRun) {
    const result = { ok: true, action: "uninstall", dryRun: true, version: rt.version, lang: rt.lang, author: authorBlock(), plan };
    if (interactive) {
      if (showBanner) writeLines(rt.output, renderBrandBanner({ lang: rt.lang, version: rt.version, styler: rt.styler }));
      rt.output.write(`  ${rt.styler.bold(L("卸载预览（dry-run，不删除任何文件）", "Uninstall preview (dry-run, nothing is deleted)"))}\n`);
      rt.output.write(`  ${L("将移除", "Will remove")}\n`);
      for (const p of plan.plugins) rt.output.write(`    - ${p.name} v${p.version} ${p.registered ? `(${p.spec})` : L("（未登记）", "(unregistered)")}\n`);
      if (plan.hooks.length) rt.output.write(`    - ${L("托管 Agent 钩子（DSH / Claude Code / OpenCode，保留既有配置）", "Managed Agent hooks (DSH / Claude Code / OpenCode, existing configs kept)")}\n`);
      rt.output.write(`  ${L("将保留", "Will keep")}\n`);
      rt.output.write(`    - ${plan.data.dir}${plan.data.items.length ? `（${plan.data.items.map((i) => i.name).join("、")}）` : L("（当前没有个人数据文件）", " (no personal data files)")}\n`);
      writeLines(rt.output, renderBrandFooter(rt.lang, rt.styler));
    } else {
      outputJson(rt.output, result);
    }
    return { exitCode: 0, result };
  }

  if (!interactive) {
    if (!args.yes) {
      const result = { ok: false, action: "uninstall", cancelled: true, error: "non-interactive uninstall requires --yes", version: rt.version, lang: rt.lang, author: authorBlock(), plan };
      outputJson(rt.output, result);
      return { exitCode: 2, result };
    }
    const steps = runUninstallSteps(rt, plan, { removeData: Boolean(args.purgeData) });
    const sum = summarizeSteps(steps);
    const result = {
      ok: sum.failed === 0,
      action: "uninstall",
      dryRun: false,
      purgeData: Boolean(args.purgeData),
      version: rt.version,
      lang: rt.lang,
      author: authorBlock(),
      plan,
      steps,
      results: {
        done: steps.filter((s) => s.status === "done").map((s) => s.id),
        skipped: steps.filter((s) => s.status === "skipped").map((s) => s.id),
        failed: steps.filter((s) => s.status === "failed").map((s) => s.id),
        warnings: steps.filter((s) => s.status === "warn").map((s) => s.id),
      },
      dataRetained: !args.purgeData,
    };
    outputJson(rt.output, result);
    return { exitCode: result.ok ? 0 : 1, result };
  }

  // 交互式卸载
  if (showBanner) writeLines(rt.output, renderBrandBanner({ lang: rt.lang, version: rt.version, styler: rt.styler }));
  rt.output.write(`  ${rt.styler.bold(L("即将移除", "Will remove"))}\n`);
  for (const p of plan.plugins) {
    rt.output.write(`    - ${p.name} v${p.version}  ${p.registered ? `${L("已登记", "registered")}: ${p.spec}` : L("未在 plugins.json 登记", "not registered")}\n`);
  }
  if (plan.hooks.length) {
    rt.output.write(`    - ${L("桌面 HUD 进程与托管 Agent 钩子（DSH / Claude Code / OpenCode，保留既有配置）", "Desktop HUD process and managed Agent hooks (DSH / Claude Code / OpenCode, existing configs kept)")}\n`);
  }
  rt.output.write(`  ${rt.styler.bold(L("默认保留的个人数据", "Personal data kept by default"))}\n`);
  rt.output.write(`    - ${plan.data.dir}\n`);
  if (plan.data.items.length) {
    rt.output.write(`      ${plan.data.items.map((i) => `${i.name}${i.type === "dir" ? ` (${i.files} ${L("个文件", "files")}, ${formatBytes(i.bytes)})` : ` (${formatBytes(i.bytes)})`}`).join(" · ")}\n`);
  } else {
    rt.output.write(`      ${L("（当前没有个人数据文件）", "(no personal data files)")}\n`);
  }
  rt.output.write("\n");

  const purgeAns = await askOrCancel(
    rt.reader,
    L("  是否同时清除个人设置与历史统计数据? [y/N]（默认保留，回车 = 保留）: ", "  Also purge personal settings and history? [y/N] (default keep, Enter = keep): "),
  );
  let removeData = parseYesNo(purgeAns, false);
  if (removeData) {
    const confirmPurge = await askOrCancel(
      rt.reader,
      L("  此操作不可恢复。请输入 PURGE 确认清除数据（其他任意输入 = 保留）: ", "  This cannot be undone. Type PURGE to confirm purging data (anything else keeps it): "),
    );
    if (String(confirmPurge).trim().toUpperCase() !== "PURGE") {
      removeData = false;
      rt.output.write(`  ${rt.styler.yellow("!")} ${L("未确认 PURGE，个人数据将被保留。", "PURGE not confirmed; personal data will be kept.")}\n`);
    }
  }

  const confirmAns = await askOrCancel(
    rt.reader,
    L("  确认卸载以上插件与托管钩子? [y/N]（默认取消，回车 = 取消）: ", "  Confirm uninstall of the plugins and managed hooks? [y/N] (default cancel, Enter = cancel): "),
  );
  if (!parseYesNo(confirmAns, false)) {
    rt.output.write(`  ${L("已取消卸载，未做任何修改。", "Uninstall cancelled; nothing changed.")}\n`);
    return { exitCode: 0, result: { ok: false, action: "uninstall", cancelled: true, author: authorBlock() } };
  }
  rt.output.write("\n");

  const steps = runUninstallSteps(rt, plan, { removeData });
  steps.forEach((step, idx) => {
    const status = step.status === "done" ? "done" : step.status === "skipped" ? "skipped" : step.status === "warn" ? "warn" : "failed";
    rt.output.write(`${renderProgressLine(idx + 1, steps.length, step.label, status, step.detail, rt.styler)}\n`);
  });
  const sum = summarizeSteps(steps);
  const nextSteps = removeData
    ? [L(`个人数据已清除（${plan.data.dir}）`, `Personal data purged (${plan.data.dir})`)]
    : [L(`个人数据已保留在 ${plan.data.dir}，下次重装会自动恢复`, `Personal data kept at ${plan.data.dir}; restored on next install`), "magpie plugin"];
  renderSummary(rt.output, rt, {
    title: sum.failed === 0 ? L("卸载完成", "Uninstall complete") : L("卸载完成（含失败项）", "Uninstall finished with failures"),
    steps,
    nextSteps,
  });
  const result = {
    ok: sum.failed === 0,
    action: "uninstall",
    cancelled: false,
    dryRun: false,
    purgeData: removeData,
    version: rt.version,
    lang: rt.lang,
    author: authorBlock(),
    plan,
    steps,
    results: {
      done: steps.filter((s) => s.status === "done").map((s) => s.id),
      skipped: steps.filter((s) => s.status === "skipped").map((s) => s.id),
      failed: steps.filter((s) => s.status === "failed").map((s) => s.id),
      warnings: steps.filter((s) => s.status === "warn").map((s) => s.id),
    },
    dataRetained: !removeData,
  };
  return { exitCode: result.ok ? 0 : 1, result };
}

// ───────────────────────────── status / doctor / heal ─────────────────────────────

export async function runStatus(rt, args, flowOpts = {}) {
  const L = makeLang(rt);
  const interactive = Boolean(rt.interactive && !args.json);
  const showBanner = flowOpts.showBanner !== false;
  const registered = readRegistered(rt.env);
  const data = dataPaths(rt.env);
  const lc = runLifecycle(rt, "status", [], { timeoutMs: 10_000 });
  const lcJson = lc.ok ? lc.json : null;
  const plugins = rt.plugins.map((p) => ({
    name: p.name,
    version: p.version,
    dir: p.dir,
    registered: Boolean(registered.entries[p.name]),
    spec: registered.entries[p.name] || null,
  }));
  const result = {
    ok: true,
    action: "status",
    version: rt.version,
    lang: rt.lang,
    author: authorBlock(),
    plugins,
    host: { configDir: registered.configDir, cliPath: args.magpie || rt.magpieCli || null },
    data: { dir: data.dir, exists: data.exists, items: data.items },
    lifecycle: lcJson ? {
      install: lcJson.install ? { mode: lcJson.install.mode, label: lcJson.install.label, dirty: lcJson.install.dirty } : null,
      update: lcJson.update ? { currentVersion: lcJson.update.currentVersion, latestVersion: lcJson.update.latestVersion, available: lcJson.update.available, offline: lcJson.update.offline } : null,
      hooks: lcJson.hooks ? { installedCount: lcJson.hooks.installedCount, outdatedCount: lcJson.hooks.outdatedCount, detectedCount: lcJson.hooks.detectedCount } : null,
      desktop: lcJson.desktop ? { alive: lcJson.desktop.alive, binary: lcJson.desktop.binary } : null,
    } : null,
  };
  if (!interactive) {
    outputJson(rt.output, result);
    return { exitCode: 0, result };
  }
  if (showBanner) writeLines(rt.output, renderBrandBanner({ lang: rt.lang, version: rt.version, styler: rt.styler }));
  rt.output.write(`  ${rt.styler.bold(L("安装与健康状态", "Installation & health status"))}\n`);
  rt.output.write(`  ${L("Magpie CLI", "Magpie CLI")} : ${result.host.cliPath || L("未在 PATH 发现", "not found in PATH")}\n`);
  rt.output.write(`  ${L("配置目录", "Config dir")}  : ${registered.configDir}\n`);
  rt.output.write(`  ${L("数据目录", "Data dir")}    : ${data.dir} (${data.items.length} ${L("项", "items")})\n`);
  for (const p of plugins) {
    const mark = p.registered ? rt.styler.green("✓") : rt.styler.yellow("!");
    rt.output.write(`  ${mark} ${p.name} v${p.version} : ${p.registered ? `${L("已注册", "registered")} (${p.spec})` : L("未注册", "not registered")}\n`);
  }
  if (result.lifecycle) {
    const lcInfo = result.lifecycle;
    if (lcInfo.install) rt.output.write(`  ${L("安装形态", "Install mode")}  : ${lcInfo.install.label}${lcInfo.install.dirty ? L(" (有未提交改动)", " (dirty)") : ""}\n`);
    if (lcInfo.update) rt.output.write(`  ${L("版本", "Version")}      : v${lcInfo.update.currentVersion} → v${lcInfo.update.latestVersion}${lcInfo.update.offline ? L(" (离线)", " (offline)") : ""}\n`);
    if (lcInfo.hooks) rt.output.write(`  ${L("Agent 钩子", "Agent hooks")}  : ${L("已接入", "installed")} ${lcInfo.hooks.installedCount} · ${L("需更新", "outdated")} ${lcInfo.hooks.outdatedCount} · ${L("检测到", "detected")} ${lcInfo.hooks.detectedCount}\n`);
    if (lcInfo.desktop) rt.output.write(`  ${L("桌面 HUD", "Desktop HUD")}    : ${lcInfo.desktop.alive ? L("运行中", "running") : L("未运行", "stopped")}${lcInfo.desktop.binary ? ` (${lcInfo.desktop.binary})` : ""}\n`);
  }
  writeLines(rt.output, renderBrandFooter(rt.lang, rt.styler));
  return { exitCode: 0, result };
}

export async function runDoctor(rt, args, flowOpts = {}) {
  const L = makeLang(rt);
  const interactive = Boolean(rt.interactive && !args.json);
  const showBanner = flowOpts.showBanner !== false;
  const lc = runLifecycle(rt, "doctor", [], { timeoutMs: 30_000 });
  const doctor = lc.ok ? lc.json : null;
  const result = { ok: Boolean(lc.ok && doctor), action: "doctor", version: rt.version, lang: rt.lang, author: authorBlock(), doctor: doctor || null, error: lc.ok ? null : (lc.error || "doctor failed") };
  if (!interactive) {
    outputJson(rt.output, result);
    return { exitCode: lc.ok ? 0 : 1, result };
  }
  if (showBanner) writeLines(rt.output, renderBrandBanner({ lang: rt.lang, version: rt.version, styler: rt.styler }));
  if (!doctor) {
    rt.output.write(`  ${rt.styler.red("✗")} ${L("无法运行体检", "Unable to run doctor")}: ${result.error}\n`);
    writeLines(rt.output, renderBrandFooter(rt.lang, rt.styler));
    return { exitCode: 1, result };
  }
  rt.output.write(`  ${rt.styler.bold(L(`深度体检 · 评分 ${doctor.score} · ${doctor.summary.ok}/${doctor.summary.total} 正常`, `Doctor · score ${doctor.score} · ${doctor.summary.ok}/${doctor.summary.total} ok`))}\n`);
  for (const check of doctor.checks || []) {
    const mark = check.status === "ok" ? rt.styler.green("✓") : check.status === "warn" ? rt.styler.yellow("!") : rt.styler.red("✗");
    rt.output.write(`  ${mark} ${check.label}${check.detail ? ` ${rt.styler.dim("·")} ${check.detail}` : ""}\n`);
  }
  writeLines(rt.output, renderBrandFooter(rt.lang, rt.styler));
  return { exitCode: 0, result };
}

export async function runHeal(rt, args, flowOpts = {}) {
  const L = makeLang(rt);
  const interactive = Boolean(rt.interactive && !args.json);
  const showBanner = flowOpts.showBanner !== false;
  const lc = runLifecycle(rt, "heal", ["--no-restart"], { timeoutMs: 60_000 });
  const heal = lc.ok ? lc.json : null;
  const result = { ok: Boolean(lc.ok && heal), action: "heal", version: rt.version, lang: rt.lang, author: authorBlock(), heal: heal || null, error: lc.ok ? null : (lc.error || "heal failed") };
  if (!interactive) {
    outputJson(rt.output, result);
    return { exitCode: lc.ok ? 0 : 1, result };
  }
  if (showBanner) writeLines(rt.output, renderBrandBanner({ lang: rt.lang, version: rt.version, styler: rt.styler }));
  if (!heal) {
    rt.output.write(`  ${rt.styler.red("✗")} ${L("无法运行一键自愈", "Unable to run heal")}: ${result.error}\n`);
    writeLines(rt.output, renderBrandFooter(rt.lang, rt.styler));
    return { exitCode: 1, result };
  }
  rt.output.write(`  ${rt.styler.bold(L(`一键自愈 · 已修复 ${heal.healedCount} 项`, `Heal · ${heal.healedCount} fixed`))}\n`);
  for (const action of heal.actions || []) {
    const mark = action.status === "fixed" ? rt.styler.green("✓") : action.status === "failed" ? rt.styler.red("✗") : rt.styler.yellow("!");
    rt.output.write(`  ${mark} ${action.detail || action.id}\n`);
  }
  writeLines(rt.output, renderBrandFooter(rt.lang, rt.styler));
  return { exitCode: 0, result };
}

// ───────────────────────────── menu / help / main ─────────────────────────────

export async function runMenu(rt, args) {
  const L = makeLang(rt);
  writeLines(rt.output, renderBrandBanner({ lang: rt.lang, version: rt.version, styler: rt.styler }));
  rt.output.write(`  ${L("请选择操作（回车 = 1 安装 / 更新插件）:", "Choose an action (Enter = 1 install / update plugins):")}\n`);
  const options = [
    L("安装 / 更新插件向导", "Install / update plugins wizard"),
    L("更新（检查版本并同步）", "Update (check versions and sync)"),
    L("查看状态与健康", "Status and health"),
    L("深度体检 (doctor)", "Doctor"),
    L("一键自愈 (heal)", "Heal"),
    L("安全卸载", "Uninstall"),
    L("退出", "Exit"),
  ];
  options.forEach((label, idx) => {
    const num = idx === options.length - 1 ? 0 : idx + 1;
    const prefix = idx === 0 ? "*" : " ";
    const line = `    ${prefix} [${num}] ${label}`;
    rt.output.write(`${idx === 0 ? rt.styler.cyan(line) : line}\n`);
  });
  const ans = await askOrCancel(rt.reader, L("  选择 [1]: ", "  Selection [1]: "));
  const raw = String(ans).trim();
  const n = raw === "" ? 1 : Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > 6) {
    rt.output.write(`  ${rt.styler.yellow("!")} ${L("输入无效，默认执行 1（安装 / 更新插件向导）。", "Invalid choice; defaulting to 1 (install / update plugins).")}\n`);
  }
  const choice = Number.isInteger(n) && n >= 0 && n <= 6 ? n : 1;
  if (choice === 0) {
    rt.output.write(`  ${L("已退出。", "Bye.")}\n`);
    return { exitCode: 0, result: { ok: true, action: "menu", cancelled: true } };
  }
  if (choice === 1) return runInstall(rt, args, { showBanner: false });
  if (choice === 2) return runUpdate(rt, args, { showBanner: false });
  if (choice === 3) return runStatus(rt, args, { showBanner: false });
  if (choice === 4) return runDoctor(rt, args, { showBanner: false });
  if (choice === 5) return runHeal(rt, args, { showBanner: false });
  return runUninstall(rt, args, { showBanner: false });
}

export function renderHelp(lang = "zh") {
  if (lang === "en") {
    return [
      `${BRAND.name} CLI v${readRootVersion()}`,
      "",
      "Usage: magpie-pack [command] [options]",
      "",
      "Commands:",
      "  (none)       Interactive menu on a TTY; silent install JSON otherwise",
      "  install      Install wizard (numbered steps, defaults, plan summary, result recap)",
      "  update       Preview current → latest and update (TTY), or pure JSON with --auto/--check-only",
      "  uninstall    Safe uninstall (keeps personal data by default; purge requires confirmation)",
      "  status       Show versions, registration, HUD and hook health",
      "  doctor       Run the 13-dimension health check",
      "  heal         One-click self-heal",
      "",
      "Options:",
      "  --plugin <all|hud|nest>   Select plugins (default: all)",
      "  --magpie <path>           Path to the magpie CLI",
      "  -y, --yes                 Non-interactive; stdout is pure JSON",
      "  --json                    Force pure JSON output",
      "  --check-only              update: check versions only (JSON)",
      "  --auto                    update: apply without prompts (JSON)",
      "  --dry-run                 uninstall: preview only, delete nothing",
      "  --purge-data              uninstall: also remove ~/.magpie-agents data (needs confirmation / --yes)",
      "  --lang <zh|en>            UI language",
      "  --no-color                Disable ANSI colors (NO_COLOR also works)",
      "  -h, --help / -v, --version",
      "",
      `Tutorial ${BRAND.tutorialUrl}`,
      `FAQ      ${BRAND.faqUrl}`,
      `Author ${BRAND.author} · ${BRAND.authorUrl} · ${BRAND.siteUrl}`,
    ].join("\n") + "\n";
  }
  return [
    `${BRAND.name} CLI v${readRootVersion()}`,
    "",
    "用法: magpie-pack [命令] [选项]",
    "",
    "命令:",
    "  (无)          TTY 下进入品牌化交互菜单；非 TTY 等价 install --yes（纯 JSON）",
    "  install       安装向导（编号步骤、默认项、计划摘要、结果总结）",
    "  update        更新：TTY 先预览「当前版本 → 最新版本」再确认；--auto / --check-only 为纯 JSON",
    "  uninstall     安全卸载（默认保留个人数据，清除数据需二次确认）",
    "  status        查看版本、注册状态、桌面 HUD 与钩子健康度",
    "  doctor        运行 13 维深度体检",
    "  heal          一键自愈",
    "",
    "选项:",
    "  --plugin <all|hud|nest>   选择插件（默认 all）",
    "  --magpie <path>           指定 magpie CLI 路径",
    "  -y, --yes                 非交互模式，stdout 为纯 JSON",
    "  --json                    强制输出纯 JSON",
    "  --check-only              update：仅检查版本（JSON）",
    "  --auto                    update：非交互执行更新（JSON）",
    "  --dry-run                 uninstall：只预览不删除",
    "  --purge-data              uninstall：同时清除 ~/.magpie-agents 个人数据（需二次确认 / --yes）",
    "  --lang <zh|en>            界面语言",
    "  --no-color                关闭 ANSI 颜色（NO_COLOR 同样生效）",
    "  -h, --help / -v, --version",
    "",
    `教程 ${BRAND.tutorialUrl}`,
    `常见问题 ${BRAND.faqUrl}`,
    `作者 ${BRAND.author} · ${BRAND.authorUrl} · ${BRAND.siteUrl}`,
  ].join("\n") + "\n";
}

/**
 * 可测试的入口：所有外部依赖（流、环境变量、exec、根目录、语言）都可注入。
 * 返回进程退出码；不直接调用 process.exit。
 */
export async function main(argv = [], options = {}) {
  const env = options.env ?? process.env;
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const args = parseArgs(argv);
  const lang = String(args.lang || options.lang || detectLang(env)).toLowerCase() === "en" ? "en" : "zh";
  const styler = options.styler ?? createStyler(output, { noColor: args.noColor || Boolean(options.noColor), env });
  const interactiveBase = options.interactive ?? isInteractiveTerminal({ input, output, env });
  const root = options.root ?? ROOT;
  const plugins = options.plugins ?? loadPlugins(root);
  const version = options.version ?? readRootVersion(root);
  const exec = options.exec ?? defaultExec;
  const magpieCli = args.magpie || options.magpieCli || findMagpieCli(env, options.platform ?? process.platform);
  const L = (zh, en) => (lang === "zh" ? zh : en);

  if (args.errors.length > 0) {
    const message = args.errors.join("; ");
    if (!interactiveBase || args.json || args.yes) outputJson(output, { ok: false, error: message, author: authorBlock() });
    else output.write(`  ${styler.red("✗")} ${message}\n\n${renderHelp(lang)}`);
    return 2;
  }
  if (args.help || args.command === "help") {
    output.write(renderHelp(lang));
    return 0;
  }
  if (args.version) {
    output.write(`magpie-plugin-pack v${version}\n`);
    return 0;
  }

  const command = args.command || (interactiveBase && !args.yes && !args.json ? "menu" : "install");
  const rt = { args, env, input, output, lang, styler, root, plugins, version, exec, magpieCli, interactive: interactiveBase, reader: options.reader ?? null };
  const needsPrompt = interactiveBase && !args.yes && !args.json && (
    command === "menu" ||
    command === "install" ||
    (command === "update" && !args.auto && !args.checkOnly) ||
    (command === "uninstall" && !args.dryRun)
  );
  let createdReader = false;
  if (needsPrompt && !rt.reader) {
    rt.reader = createLineReader(input, output);
    createdReader = true;
  }
  try {
    if (command === "menu") return (await runMenu(rt, args)).exitCode;
    if (command === "install") return (await runInstall(rt, args)).exitCode;
    if (command === "update") return (await runUpdate(rt, args)).exitCode;
    if (command === "uninstall") return (await runUninstall(rt, args)).exitCode;
    if (command === "status") return (await runStatus(rt, args)).exitCode;
    if (command === "doctor") return (await runDoctor(rt, args)).exitCode;
    if (command === "heal") return (await runHeal(rt, args)).exitCode;
    outputJson(output, { ok: false, error: `unknown command: ${command}`, author: authorBlock() });
    return 2;
  } catch (error) {
    if (error instanceof CancelledError) {
      if (rt.interactive && !args.json && !args.yes) {
        output.write(`\n  ${L("已取消（Ctrl+C / 输入结束），未做进一步修改。", "Cancelled (Ctrl+C / end of input); no further changes made.")}\n`);
      } else {
        outputJson(output, { ok: false, action: command, cancelled: true, error: "cancelled", author: authorBlock() });
      }
      return 130;
    }
    const message = String(error?.stack || error?.message || error);
    if (!interactiveBase || args.json || args.yes) outputJson(output, { ok: false, action: command, error: message, author: authorBlock() });
    else output.write(`  ${styler.red("✗")} ${message}\n`);
    return 1;
  } finally {
    if (createdReader) rt.reader?.close();
  }
}

// CLI 入口：仅在直接执行本文件时运行
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.on("SIGINT", () => {
    try {
      const lang = detectLang(process.env);
      process.stdout.write(`\n  ${lang === "zh" ? "已取消（Ctrl+C），未做进一步修改。" : "Cancelled (Ctrl+C); no further changes made."}\n`);
    } catch { /* ignore */ }
    process.exit(130);
  });
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    process.stderr.write(`${String(error?.stack || error)}\n`);
    process.exitCode = 1;
  });
}
