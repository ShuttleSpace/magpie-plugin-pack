// magpie-pack CLI 与品牌化交互体验的自动化门禁（零依赖，node --test）。
// 对应 docs/OPEN_SOURCE_GUIDELINES.md §10 的自动化门禁：
//   - TTY 有品牌横幅（含作者与官网）与步骤进度
//   - 非 TTY / --yes stdout 可 JSON.parse
//   - 卸载默认保留数据，清除数据需二次确认
//   - NO_COLOR 降级、EOF / 取消退出码 130、非交互无 --yes 退出码 2
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { main, parseArgs, readRootVersion } from "./magpie-pack.mjs";
import {
  BRAND,
  createStyler,
  parseSelection,
  parseYesNo,
  renderBrandBanner,
  renderBrandFooter,
  renderProgressLine,
  renderStepHeading,
} from "./cli-ui.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function makeOutput({ isTTY = false } = {}) {
  const chunks = [];
  return {
    isTTY,
    write(chunk) {
      chunks.push(String(chunk));
      return true;
    },
    text() {
      return chunks.join("");
    },
  };
}

function makeReader(answers = []) {
  const queue = [...answers];
  const asked = [];
  return {
    asked,
    ask(prompt) {
      asked.push(String(prompt ?? ""));
      if (queue.length === 0) return Promise.resolve(null); // EOF
      return Promise.resolve(queue.shift());
    },
    close() {},
  };
}

function makeSandbox() {
  const dir = mkdtempSync(join(tmpdir(), "magpie-pack-test-"));
  const dataDir = join(dir, ".magpie-agents");
  const configDir = join(dir, ".config", "magpie");
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(configDir, { recursive: true });
  const env = {
    ...process.env,
    MAGPIE_AGENTS_HOME: dir,
    MAGPIE_LANG: "zh",
    NO_COLOR: "1",
    TERM: "dumb",
    CI: "",
  };
  delete env.MAGPIE_CLI;
  return {
    dir,
    env,
    dataDir,
    configDir,
    seedData() {
      writeFileSync(join(dataDir, "hud-settings.json"), JSON.stringify({ theme: "light" }));
    },
    seedRegistered() {
      writeFileSync(join(configDir, "plugins.json"), JSON.stringify({
        plugins: [{ spec: "magpie-hud@0.3.5" }, { spec: "magpie-nest@0.3.5" }],
      }));
    },
    cleanup() {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function lifecyclePayload(sub) {
  if (sub === "sync-hooks") return { ok: true, summary: { installed: 2, updated: 1, skipped: 0, removed: 0 } };
  if (sub === "clean-hooks") return { ok: true, summary: { removed: 3 } };
  if (sub === "stop-hud") return { ok: true, stopped: true };
  if (sub === "check") return { latestVersion: readRootVersion(), available: false, offline: false, sourceUsed: "cache" };
  if (sub === "status") return { install: { mode: "repo", label: "Git checkout", dirty: false }, hooks: { installedCount: 2, outdatedCount: 0, detectedCount: 3 }, desktop: { alive: false, binary: null } };
  return { ok: true };
}

function makeExec() {
  const calls = [];
  const exec = (cmd, args = []) => {
    calls.push({ cmd, args: [...args] });
    const lifecycleIdx = args.findIndex((a) => String(a).includes("lifecycle.mjs"));
    if (lifecycleIdx !== -1) {
      const sub = String(args[lifecycleIdx + 1] || "");
      return { ok: true, status: 0, stdout: JSON.stringify(lifecyclePayload(sub)), stderr: "" };
    }
    if (cmd === "git") {
      if (args.includes("--version")) return { ok: true, status: 0, stdout: "git version 2.45.0\n", stderr: "" };
      if (args.includes("status")) return { ok: true, status: 0, stdout: "", stderr: "" };
      return { ok: true, status: 0, stdout: "Already up to date.\n", stderr: "" };
    }
    return { ok: true, status: 0, stdout: "ok\n", stderr: "" };
  };
  exec.calls = calls;
  return exec;
}

function runCli(argv, sandbox, overrides = {}) {
  const output = overrides.output ?? makeOutput({ isTTY: overrides.isTTY ?? false });
  const exec = overrides.exec ?? makeExec();
  const options = {
    env: overrides.env ?? sandbox.env,
    output,
    exec,
    interactive: overrides.interactive ?? false,
    magpieCli: "magpie",
    platform: "linux",
    ...(overrides.reader ? { reader: overrides.reader } : {}),
    ...(overrides.lang ? { lang: overrides.lang } : {}),
  };
  return main(argv, options).then((code) => ({ code, output, exec, text: output.text() }));
}

function parseJsonOutput(text) {
  return JSON.parse(text.trim());
}

// ───────────────────────────── 纯函数 ─────────────────────────────

test("parseArgs 解析命令与选项并报告非法输入", () => {
  const parsed = parseArgs(["uninstall", "--plugin", "hud", "--dry-run", "--purge-data", "-y", "--lang", "en", "--no-color"]);
  assert.equal(parsed.command, "uninstall");
  assert.equal(parsed.plugin, "hud");
  assert.equal(parsed.dryRun, true);
  assert.equal(parsed.purgeData, true);
  assert.equal(parsed.yes, true);
  assert.equal(parsed.lang, "en");
  assert.equal(parsed.noColor, true);
  assert.deepEqual(parsed.errors, []);

  assert.equal(parseArgs(["remove"]).command, "uninstall");
  assert.equal(parseArgs(["setup"]).command, "install");
  assert.equal(parseArgs(["--magpie=C:\\Tools\\magpie.exe"]).magpie, "C:\\Tools\\magpie.exe");

  assert.ok(parseArgs(["--bogus"]).errors.some((e) => e.includes("unknown option")));
  assert.ok(parseArgs(["nope"]).errors.some((e) => e.includes("unknown command")));
  assert.ok(parseArgs(["--plugin", "bogus"]).errors.some((e) => e.includes("invalid --plugin")));
  assert.ok(parseArgs(["--lang", "fr"]).errors.some((e) => e.includes("invalid --lang")));
});

test("parseSelection 支持编号 / 范围 / 全部 / 默认 / 取消", () => {
  assert.deepEqual(parseSelection("", 2, [0, 1]), { indices: [0, 1], cancelled: false, invalid: false });
  assert.deepEqual(parseSelection("1", 2, [0, 1]), { indices: [0], cancelled: false, invalid: false });
  assert.deepEqual(parseSelection("1,2", 2, []).indices, [0, 1]);
  assert.deepEqual(parseSelection("1-2", 2, []).indices, [0, 1]);
  assert.deepEqual(parseSelection("a", 3, []).indices, [0, 1, 2]);
  assert.equal(parseSelection("q", 2, [0]).cancelled, true);
  const invalid = parseSelection("9", 2, [0]);
  assert.equal(invalid.invalid, true);
  assert.deepEqual(invalid.indices, [0]);
});

test("parseYesNo 支持中英文与默认值", () => {
  assert.equal(parseYesNo("", true), true);
  assert.equal(parseYesNo("", false), false);
  assert.equal(parseYesNo("y", false), true);
  assert.equal(parseYesNo("YES", false), true);
  assert.equal(parseYesNo("是", false), true);
  assert.equal(parseYesNo("n", true), false);
  assert.equal(parseYesNo("随便", true), true);
  assert.equal(parseYesNo(null, false), false);
});

test("品牌横幅 / 页脚 / 步骤与进度行包含作者、官网与协议", () => {
  const styler = createStyler({ isTTY: false });
  const zhBanner = renderBrandBanner({ lang: "zh", version: "9.9.9", styler }).join("\n");
  assert.ok(zhBanner.includes(`${BRAND.name} v9.9.9`));
  assert.ok(zhBanner.includes(BRAND.author));
  assert.ok(zhBanner.includes(BRAND.authorUrl));
  assert.ok(zhBanner.includes(BRAND.siteUrl));
  assert.ok(zhBanner.includes("协议"));
  assert.ok(zhBanner.includes(BRAND.licenseZh));

  const enBanner = renderBrandBanner({ lang: "en", version: "9.9.9", styler }).join("\n");
  assert.ok(enBanner.includes("Author"));
  assert.ok(enBanner.includes("License"));
  assert.ok(enBanner.includes(BRAND.license));

  const footer = renderBrandFooter("zh", styler).join("\n");
  assert.ok(footer.includes(BRAND.changelogUrl));
  assert.ok(footer.includes(BRAND.roadmapUrl));
  assert.ok(footer.includes(BRAND.tutorialUrl), "页脚缺少教程入口");
  assert.ok(footer.includes(BRAND.faqUrl), "页脚缺少 FAQ 入口");
  assert.ok(footer.includes(BRAND.email));

  assert.equal(renderStepHeading(2, 3, "确认", styler).trim(), "[2/3] 确认");
  assert.ok(renderProgressLine(1, 2, "magpie-nest", "done", "已安装", styler).includes("✓"));
  assert.ok(renderProgressLine(2, 2, "magpie-hud", "failed", "", styler).includes("✗"));
});

test("createStyler 在 NO_COLOR 或非 TTY 时关闭 ANSI", () => {
  const tty = { isTTY: true };
  assert.equal(createStyler(tty, { env: {} }).enabled, true);
  assert.ok(createStyler(tty, { env: {} }).cyan("x").includes("\x1b["));
  assert.equal(createStyler(tty, { env: { NO_COLOR: "1" } }).enabled, false);
  assert.equal(createStyler(tty, { env: {}, noColor: true }).enabled, false);
  assert.equal(createStyler({ isTTY: false }, { env: {} }).enabled, false);
  assert.equal(createStyler(tty, { env: { TERM: "dumb" } }).enabled, false);
  assert.equal(createStyler(tty, { env: { NO_COLOR: "1" } }).cyan("x"), "x");
});

// ───────────────────────────── install ─────────────────────────────

test("install 非 TTY 输出纯 JSON 且包含作者信息", async () => {
  const sandbox = makeSandbox();
  try {
    const { code, text, exec } = await runCli(["install"], sandbox);
    assert.equal(code, 0);
    assert.ok(text.trim().startsWith("{"), "非交互输出必须是纯 JSON");
    assert.ok(!text.includes("\x1b["), "非交互输出不得包含 ANSI 转义");
    const json = parseJsonOutput(text);
    assert.equal(json.ok, true);
    assert.equal(json.action, "install");
    assert.equal(json.version, readRootVersion());
    assert.equal(json.author.name, BRAND.author);
    assert.equal(json.author.website, BRAND.authorUrl);
    assert.equal(json.author.project, BRAND.siteUrl);
    assert.equal(json.plan.plugins.length, 2);
    assert.equal(json.plan.syncHooks, true);
    assert.deepEqual(json.results.installed.sort(), ["hooks", "magpie-hud", "magpie-nest"]);
    assert.ok(exec.calls.some((c) => c.cmd === "magpie" && c.args.join(" ") === `plugin add ${join(ROOT, "plugins", "magpie-nest")}`));
    assert.ok(exec.calls.some((c) => c.args.some((a) => String(a).includes("lifecycle.mjs")) && c.args.includes("sync-hooks")));
  } finally {
    sandbox.cleanup();
  }
});

test("install --yes 在 TTY 上仍输出纯 JSON 且不读取输入", async () => {
  const sandbox = makeSandbox();
  try {
    const { code, text } = await runCli(["install", "--yes"], sandbox, { interactive: true, isTTY: true });
    const json = parseJsonOutput(text);
    assert.equal(code, 0);
    assert.equal(json.action, "install");
    assert.ok(!text.includes("─"), "不得输出品牌横幅");
  } finally {
    sandbox.cleanup();
  }
});

test("install 交互向导：品牌横幅、3 步、计划摘要与结果总结", async () => {
  const sandbox = makeSandbox();
  try {
    const reader = makeReader(["", "", "", ""]);
    const { code, text, exec } = await runCli(["install"], sandbox, { interactive: true, reader });
    assert.equal(code, 0);
    assert.ok(text.includes(`${BRAND.name} v${readRootVersion()}`), "缺少品牌横幅");
    assert.ok(text.includes(BRAND.author));
    assert.ok(text.includes(BRAND.authorUrl));
    assert.ok(text.includes(BRAND.siteUrl));
    assert.ok(text.includes("协议"));
    assert.ok(text.includes("[1/3]") && text.includes("[2/3]") && text.includes("[3/3]"), "缺少编号步骤");
    assert.ok(text.includes("执行计划"), "缺少计划摘要");
    assert.ok(text.includes("安装完成"), "缺少结果总结");
    assert.ok(text.includes("下一步"));
    assert.ok(text.includes("✓"));
    assert.ok(text.includes(BRAND.changelogUrl), "页脚缺少更新日志链接");
    assert.ok(text.includes(BRAND.roadmapUrl), "页脚缺少路线图链接");
    assert.equal(reader.asked.length, 4);
    assert.equal(exec.calls.filter((c) => c.cmd === "magpie" && c.args[0] === "plugin" && c.args[1] === "add").length, 2);
  } finally {
    sandbox.cleanup();
  }
});

test("install 交互：q 取消与计划摘要拒绝都不执行任何命令", async () => {
  const sandbox = makeSandbox();
  try {
    const cancelled = await runCli(["install"], sandbox, { interactive: true, reader: makeReader(["q"]) });
    assert.equal(cancelled.code, 0);
    assert.ok(cancelled.text.includes("已取消安装"));
    assert.equal(cancelled.exec.calls.length, 0);

    const declined = await runCli(["install"], sandbox, { interactive: true, reader: makeReader(["", "", "", "n"]) });
    assert.equal(declined.code, 0);
    assert.ok(declined.text.includes("已取消安装"));
    assert.equal(declined.exec.calls.length, 0);
  } finally {
    sandbox.cleanup();
  }
});

test("install 交互英文界面", async () => {
  const sandbox = makeSandbox();
  try {
    const { code, text } = await runCli(["install", "--lang", "en"], sandbox, { interactive: true, reader: makeReader(["", "", "", ""]) });
    assert.equal(code, 0);
    assert.ok(text.includes("Author"));
    assert.ok(text.includes("License"));
    assert.ok(text.includes("Plan"));
    assert.ok(text.includes("Install complete"));
    assert.ok(text.includes("Next steps"));
  } finally {
    sandbox.cleanup();
  }
});

test("install 交互：EOF 触发取消并返回退出码 130", async () => {
  const sandbox = makeSandbox();
  try {
    const { code, text } = await runCli(["install"], sandbox, { interactive: true, reader: makeReader([]) });
    assert.equal(code, 130);
    assert.ok(text.includes("已取消"));
    assert.ok(!text.includes("安装完成"));
  } finally {
    sandbox.cleanup();
  }
});

test("交互输出在 TTY 上带 ANSI，NO_COLOR 与 --no-color 时降级为纯文本符号", async () => {
  const sandbox = makeSandbox();
  try {
    const coloredEnv = { ...sandbox.env, TERM: "xterm-256color" };
    delete coloredEnv.NO_COLOR;
    const colored = await runCli(["install"], sandbox, {
      interactive: true,
      isTTY: true,
      env: coloredEnv,
      reader: makeReader(["", "", "", ""]),
    });
    assert.ok(colored.text.includes("\x1b["), "TTY 且未禁用颜色时应输出 ANSI");

    const noColor = await runCli(["install"], sandbox, {
      interactive: true,
      isTTY: true,
      env: sandbox.env,
      reader: makeReader(["", "", "", ""]),
    });
    assert.ok(!noColor.text.includes("\x1b["), "NO_COLOR 必须关闭 ANSI");

    const flag = await runCli(["install", "--no-color"], sandbox, {
      interactive: true,
      isTTY: true,
      env: coloredEnv,
      reader: makeReader(["", "", "", ""]),
    });
    assert.ok(!flag.text.includes("\x1b["), "--no-color 必须关闭 ANSI");
    assert.ok(flag.text.includes("✓") || flag.text.includes("!") || flag.text.includes("-"));
  } finally {
    sandbox.cleanup();
  }
});

// ───────────────────────────── update ─────────────────────────────

test("update --check-only 输出纯 JSON 版本检查", async () => {
  const sandbox = makeSandbox();
  try {
    const { code, text, exec } = await runCli(["update", "--check-only"], sandbox);
    assert.equal(code, 0);
    const json = parseJsonOutput(text);
    assert.equal(json.ok, true);
    assert.equal(json.checkOnly, true);
    assert.equal(json.versionCheck.currentVersion, readRootVersion());
    assert.equal(json.versionCheck.latestVersion, readRootVersion());
    assert.equal(json.versionCheck.updateAvailable, false);
    assert.equal(json.plugins.length, 2);
    assert.ok(exec.calls.some((c) => c.args.some((a) => String(a).includes("lifecycle.mjs")) && c.args.includes("check")));
  } finally {
    sandbox.cleanup();
  }
});

test("update 交互：先展示当前 → 最新再确认，拒绝时不改动", async () => {
  const sandbox = makeSandbox();
  try {
    const declined = await runCli(["update"], sandbox, { interactive: true, reader: makeReader(["n"]) });
    assert.equal(declined.code, 0);
    assert.ok(declined.text.includes("当前版本"));
    assert.ok(declined.text.includes("最新版本"));
    assert.ok(declined.text.includes("已取消更新"));
    assert.equal(declined.exec.calls.filter((c) => c.cmd === "git").length, 0, "取消后不得执行 git pull");

    const accepted = await runCli(["update"], sandbox, { interactive: true, reader: makeReader([""]) });
    assert.equal(accepted.code, 0);
    assert.ok(accepted.text.includes("[1/3]") && accepted.text.includes("[2/3]") && accepted.text.includes("[3/3]"));
    assert.ok(accepted.text.includes("更新完成"));
    assert.ok(accepted.text.includes(BRAND.changelogUrl));
    assert.ok(accepted.exec.calls.some((c) => c.args.some((a) => String(a).includes("lifecycle.mjs")) && c.args.includes("stop-hud")));
  } finally {
    sandbox.cleanup();
  }
});

// ───────────────────────────── uninstall ─────────────────────────────

test("uninstall 非交互且无 --yes 被拒绝（退出码 2，不删除数据）", async () => {
  const sandbox = makeSandbox();
  try {
    sandbox.seedData();
    sandbox.seedRegistered();
    const { code, text, exec } = await runCli(["uninstall"], sandbox);
    assert.equal(code, 2);
    const json = parseJsonOutput(text);
    assert.equal(json.ok, false);
    assert.equal(json.cancelled, true);
    assert.ok(String(json.error).includes("--yes"));
    assert.equal(exec.calls.length, 0);
    assert.ok(existsSync(join(sandbox.dataDir, "hud-settings.json")));
  } finally {
    sandbox.cleanup();
  }
});

test("uninstall --yes 默认保留个人数据并输出纯 JSON", async () => {
  const sandbox = makeSandbox();
  try {
    sandbox.seedData();
    sandbox.seedRegistered();
    const { code, text, exec } = await runCli(["uninstall", "--yes"], sandbox);
    assert.equal(code, 0);
    const json = parseJsonOutput(text);
    assert.equal(json.ok, true);
    assert.equal(json.dryRun, false);
    assert.equal(json.purgeData, false);
    assert.equal(json.dataRetained, true);
    assert.ok(existsSync(join(sandbox.dataDir, "hud-settings.json")), "默认卸载必须保留个人数据");
    assert.deepEqual(json.results.skipped.includes("remove-data"), true);
    assert.ok(json.plan.data.dir.endsWith(".magpie-agents"));
    assert.ok(exec.calls.some((c) => c.args.includes("clean-hooks")));
    assert.equal(exec.calls.filter((c) => c.cmd === "magpie" && c.args.join(" ") === "plugin rm magpie-hud").length, 1);
    assert.equal(exec.calls.filter((c) => c.cmd === "magpie" && c.args.join(" ") === "plugin rm magpie-nest").length, 1);
  } finally {
    sandbox.cleanup();
  }
});

test("uninstall --yes --purge-data 清除个人数据", async () => {
  const sandbox = makeSandbox();
  try {
    sandbox.seedData();
    const { code, text } = await runCli(["uninstall", "--yes", "--purge-data"], sandbox);
    assert.equal(code, 0);
    const json = parseJsonOutput(text);
    assert.equal(json.purgeData, true);
    assert.equal(json.dataRetained, false);
    assert.ok(json.results.done.includes("remove-data"));
    assert.equal(existsSync(join(sandbox.dataDir, "hud-settings.json")), false);
  } finally {
    sandbox.cleanup();
  }
});

test("uninstall --dry-run 只预览不删除、不调用外部命令", async () => {
  const sandbox = makeSandbox();
  try {
    sandbox.seedData();
    sandbox.seedRegistered();
    const { code, text, exec } = await runCli(["uninstall", "--dry-run"], sandbox);
    assert.equal(code, 0);
    const json = parseJsonOutput(text);
    assert.equal(json.dryRun, true);
    assert.equal(json.ok, true);
    assert.equal(json.plan.data.keptByDefault, true);
    assert.equal(exec.calls.length, 0);
    assert.ok(existsSync(join(sandbox.dataDir, "hud-settings.json")));
  } finally {
    sandbox.cleanup();
  }
});

test("uninstall 交互：默认回车 = 保留数据并取消卸载", async () => {
  const sandbox = makeSandbox();
  try {
    sandbox.seedData();
    sandbox.seedRegistered();
    const reader = makeReader(["", ""]);
    const { code, text, exec } = await runCli(["uninstall"], sandbox, { interactive: true, reader });
    assert.equal(code, 0);
    assert.ok(text.includes("即将移除"));
    assert.ok(text.includes("默认保留的个人数据"));
    assert.ok(text.includes("已取消卸载"));
    assert.equal(exec.calls.length, 0);
    assert.ok(existsSync(join(sandbox.dataDir, "hud-settings.json")));
  } finally {
    sandbox.cleanup();
  }
});

test("uninstall 交互：清除数据必须输入 PURGE 二次确认", async () => {
  const sandbox = makeSandbox();
  try {
    sandbox.seedData();
    sandbox.seedRegistered();
    const notConfirmed = await runCli(["uninstall"], sandbox, { interactive: true, reader: makeReader(["y", "no", "y"]) });
    assert.equal(notConfirmed.code, 0);
    assert.ok(notConfirmed.text.includes("未确认 PURGE"));
    assert.ok(notConfirmed.text.includes("卸载完成"));
    assert.ok(notConfirmed.text.includes("个人数据已保留"), "未输入 PURGE 时必须保留数据");
    assert.ok(existsSync(join(sandbox.dataDir, "hud-settings.json")));

    const confirmed = await runCli(["uninstall"], sandbox, { interactive: true, reader: makeReader(["y", "PURGE", "y"]) });
    assert.equal(confirmed.code, 0);
    assert.ok(confirmed.text.includes("个人数据已清除"));
    assert.equal(existsSync(join(sandbox.dataDir, "hud-settings.json")), false);
  } finally {
    sandbox.cleanup();
  }
});

// ───────────────────────────── menu / help / 脚本转发 ─────────────────────────────

test("menu：0 退出；子命令不重复打印品牌横幅", async () => {
  const sandbox = makeSandbox();
  try {
    const exitRun = await runCli([], sandbox, { interactive: true, reader: makeReader(["0"]) });
    assert.equal(exitRun.code, 0);
    assert.ok(exitRun.text.includes("请选择操作"));
    assert.ok(exitRun.text.includes("已退出"));
    assert.equal(exitRun.text.split(`${BRAND.name} v`).length - 1, 1);

    const statusRun = await runCli([], sandbox, { interactive: true, reader: makeReader(["3"]) });
    assert.equal(statusRun.code, 0);
    assert.equal(statusRun.text.split(`${BRAND.name} v`).length - 1, 1, "菜单分发到子命令后不得再次打印横幅");
    assert.ok(statusRun.text.includes("安装与健康状态"));
    assert.ok(statusRun.text.includes(BRAND.authorUrl));
  } finally {
    sandbox.cleanup();
  }
});

test("--help 与 --version 输出作者信息与版本", async () => {
  const sandbox = makeSandbox();
  try {
    const help = await runCli(["--help"], sandbox);
    assert.equal(help.code, 0);
    assert.ok(help.text.includes("--purge-data"));
    assert.ok(help.text.includes(BRAND.author));
    assert.ok(help.text.includes(BRAND.authorUrl));
    assert.ok(help.text.includes(BRAND.tutorialUrl), "help 缺少教程入口");
    assert.ok(help.text.includes(BRAND.faqUrl), "help 缺少 FAQ 入口");

    const version = await runCli(["--version"], sandbox);
    assert.equal(version.code, 0);
    assert.equal(version.text.trim(), `magpie-plugin-pack v${readRootVersion()}`);

    const bad = await runCli(["uninstall", "--bogus"], sandbox);
    assert.equal(bad.code, 2);
    const json = parseJsonOutput(bad.text);
    assert.equal(json.ok, false);
    assert.ok(String(json.error).includes("unknown option"));
  } finally {
    sandbox.cleanup();
  }
});

test("install.ps1 / install.sh / uninstall.* 均转发到统一 CLI", () => {
  const ps1 = readFileSync(join(ROOT, "install.ps1"), "utf8");
  const sh = readFileSync(join(ROOT, "install.sh"), "utf8");
  const unPs1 = readFileSync(join(ROOT, "uninstall.ps1"), "utf8");
  const unSh = readFileSync(join(ROOT, "uninstall.sh"), "utf8");
  assert.ok(ps1.includes("scripts\\magpie-pack.mjs"));
  assert.ok(ps1.includes("$isTty") && ps1.includes('"menu"'));
  assert.ok(ps1.includes(BRAND.authorUrl), "缺 Node 时的品牌化提示应包含作者官网");
  assert.ok(sh.includes("scripts/magpie-pack.mjs"));
  assert.ok(sh.includes("magpie-pack.mjs"));
  assert.ok(sh.includes(BRAND.authorUrl));
  assert.ok(unPs1.includes('-Action uninstall'));
  assert.ok(unPs1.includes("-PurgeData") && unPs1.includes("-DryRun"));
  assert.ok(unSh.includes("install.sh") && unSh.includes("uninstall"));
});
