import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const {
  applyPluginUpdate,
  checkForUpdates,
  compareSemver,
  detectInstallMode,
  executeUninstall,
  parseSemver,
  planUninstall,
  setHostAutoUpdate,
} = await import("../lib/lifecycle.mjs");
const { claudeHookStatus, installClaudeHooks } = await import("../lib/claude-hooks.mjs");
const { install: installDsh, status: dshStatus } = await import("../lib/dsh-plugin.mjs");
const {
  autoConnectAll,
  channelsOverview,
  installOpenCodeObserver,
  openCodeHookStatus,
  syncInstalledHooks,
  uninstallAllHooks,
} = await import("../lib/channel-auto.mjs");
const { createPageService } = await import("../lib/pageservice.mjs");
const { readSettings } = await import("../lib/settings.mjs");

function withIsoEnv(fn) {
  return async () => {
    const home = mkdtempSync(join(tmpdir(), "mh-lifecycle-"));
    const dshHome = join(home, ".dsh");
    const keys = [
      "MAGPIE_AGENTS_HOME",
      "MAGPIE_HUD_SETTINGS",
      "MAGPIE_HUD_CHANNEL",
      "DSH_HOME",
      "MAGPIE_HUD_OFFLINE",
      "MAGPIE_HUD_INTEL_OFFLINE",
      "MAGPIE_HUD_DESKTOP",
      "MAGPIE_CLI",
    ];
    const saved = {};
    for (const k of keys) saved[k] = process.env[k];
    process.env.MAGPIE_AGENTS_HOME = home;
    process.env.DSH_HOME = dshHome;
    process.env.MAGPIE_HUD_OFFLINE = "1";
    process.env.MAGPIE_HUD_INTEL_OFFLINE = "1";
    process.env.MAGPIE_HUD_DESKTOP = "0";
    delete process.env.MAGPIE_HUD_SETTINGS;
    delete process.env.MAGPIE_HUD_CHANNEL;
    delete process.env.MAGPIE_CLI;

    try {
      await fn(home, dshHome);
    } finally {
      for (const k of keys) {
        if (saved[k] == null) delete process.env[k];
        else process.env[k] = saved[k];
      }
      rmSync(home, { recursive: true, force: true });
    }
  };
}

test("compareSemver handles standard versions, v prefixes and prereleases", () => {
  assert.equal(compareSemver("v0.3.2", "0.3.1"), 1);
  assert.equal(compareSemver("0.3.1", "v0.3.1"), 0);
  assert.equal(compareSemver("0.3.0", "0.3.1"), -1);
  assert.equal(compareSemver("1.0.0", "1.0.0-beta.1"), 1);
  assert.equal(compareSemver("1.0.0-beta.2", "1.0.0-beta.10"), -1);
  assert.equal(parseSemver("not-a-ver"), null);
});

test("detectInstallMode distinguishes npm, github, local-git (clean/dirty), local-dir and unregistered", withIsoEnv(async (home) => {
  const plainDir = join(home, "plain-plugin");
  mkdirSync(plainDir, { recursive: true });

  assert.equal(detectInstallMode(plainDir, { spec: "magpie-hud@latest" }).mode, "npm");
  assert.equal(detectInstallMode(plainDir, { spec: "magpie-hud@latest" }).canAutoApply, true);
  assert.equal(detectInstallMode(plainDir, { spec: "github:hongmaple0820/magpie-plugin-pack" }).mode, "github");
  assert.equal(detectInstallMode(plainDir, { spec: plainDir }).mode, "local-dir");
  assert.equal(detectInstallMode(plainDir, { spec: plainDir }).canAutoApply, false);
  assert.equal(detectInstallMode(plainDir, null).mode, "unregistered");

  const repoRoot = join(home, "git-repo");
  const subPkg = join(repoRoot, "plugins", "magpie-hud");
  mkdirSync(join(repoRoot, ".git"), { recursive: true });
  mkdirSync(subPkg, { recursive: true });

  const cleanMode = detectInstallMode(subPkg, { spec: subPkg }, (cmd, args) => {
    if (args.includes("HEAD")) return { ok: true, stdout: "main\n", stderr: "" };
    if (args.includes("--porcelain")) return { ok: true, stdout: "", stderr: "" };
    return { ok: false, stdout: "", stderr: "" };
  });
  assert.equal(cleanMode.mode, "local-git");
  assert.equal(cleanMode.branch, "main");
  assert.equal(cleanMode.dirty, false);

  const dirtyMode = detectInstallMode(subPkg, { spec: subPkg }, (cmd, args) => {
    if (args.includes("HEAD")) return { ok: true, stdout: "feat/x\n", stderr: "" };
    if (args.includes("--porcelain")) return { ok: true, stdout: " M lib/lifecycle.mjs\n", stderr: "" };
    return { ok: false, stdout: "", stderr: "" };
  });
  assert.equal(dirtyMode.mode, "local-git");
  assert.equal(dirtyMode.dirty, true);
}));

test("checkForUpdates supports mirror order, GitHub rate-limit fallback, cache hit and offline bypass", withIsoEnv(async (home) => {
  const pkgDir = join(home, "pkg");
  const magDir = join(home, ".config", "magpie");
  mkdirSync(pkgDir, { recursive: true });
  mkdirSync(magDir, { recursive: true });
  writeFileSync(join(pkgDir, "package.json"), JSON.stringify({ name: "magpie-hud", version: "0.3.1" }));
  writeFileSync(join(magDir, "settings.json"), JSON.stringify({ chinaMirror: true, updateEvery: 360 }));

  // Offline skips fetch completely
  let netCalls = 0;
  const offRes = await checkForUpdates({
    pkgDir,
    env: process.env,
    fetchFn: async () => { netCalls++; throw new Error("should not call fetch offline"); },
  });
  assert.equal(offRes.offline, true);
  assert.equal(offRes.available, false);
  assert.equal(netCalls, 0);

  // Online mode with chinaMirror=true calls npmmirror first, handles GH 403 rate limit gracefully
  delete process.env.MAGPIE_HUD_OFFLINE;
  delete process.env.MAGPIE_HUD_INTEL_OFFLINE;
  const seenUrls = [];
  const fakeFetch = async (url) => {
    seenUrls.push(String(url));
    if (String(url).includes("npmmirror")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ version: "0.3.9" }) };
    }
    if (String(url).includes("api.github.com")) {
      return { ok: false, status: 403, text: async () => JSON.stringify({ message: "rate limit" }) };
    }
    return { ok: false, status: 404, text: async () => "{}" };
  };

  const onRes = await checkForUpdates({ force: true, pkgDir, env: process.env, fetchFn: fakeFetch });
  assert.equal(onRes.offline, false);
  assert.equal(onRes.available, true);
  assert.equal(onRes.latestVersion, "0.3.9");
  assert.equal(onRes.sourceUsed, "npmmirror");
  assert.ok(seenUrls[0].includes("registry.npmmirror.com"));
  assert.equal(onRes.sources.find((s) => s.id === "github")?.status, "rate-limited");

  // Cache hit when not forced
  const callCountBefore = seenUrls.length;
  const cachedRes = await checkForUpdates({ force: false, pkgDir, env: process.env, fetchFn: fakeFetch });
  assert.equal(cachedRes.cached, true);
  assert.equal(seenUrls.length, callCountBefore);

  // Force official npmjs first when useMirror=official
  seenUrls.length = 0;
  await checkForUpdates({
    force: true,
    settings: { ...readSettings(), updates: { autoCheck: true, useMirror: "official", checkIntervalHours: 6 } },
    pkgDir,
    env: process.env,
    fetchFn: async (url) => {
      seenUrls.push(String(url));
      if (String(url).includes("registry.npmjs.org")) {
        return { ok: true, status: 200, text: async () => JSON.stringify({ version: "0.4.0" }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify([{ tag_name: "hud-v0.4.1", draft: false, body: "Fix HUD snap", html_url: "https://example.com/rel" }]) };
    },
  });
  assert.ok(seenUrls.some((u) => u.includes("registry.npmjs.org")));
}));

test("applyPluginUpdate protects dirty local-git repo and executes clean/npm upgrades with HUD stop", withIsoEnv(async (home) => {
  const repoRoot = join(home, "repo");
  const pkgDir = join(repoRoot, "plugins", "magpie-hud");
  const magDir = join(home, ".config", "magpie");
  const chRoot = join(home, ".magpie-agents", "channel");
  mkdirSync(join(repoRoot, ".git"), { recursive: true });
  mkdirSync(pkgDir, { recursive: true });
  mkdirSync(magDir, { recursive: true });
  mkdirSync(chRoot, { recursive: true });
  writeFileSync(join(pkgDir, "package.json"), JSON.stringify({ name: "magpie-hud", version: "0.3.1" }));
  writeFileSync(join(magDir, "plugins.json"), JSON.stringify({ plugins: [{ spec: pkgDir }] }));

  // Dirty local-git refuses overwrite
  let pullCalled = false;
  const dirtyOut = await applyPluginUpdate({
    pkgDir,
    env: process.env,
    root: chRoot,
    stopDesktopFn: () => ({ stopped: false }),
    execFn: (cmd, args) => {
      if (args.includes("HEAD")) return { ok: true, stdout: "main\n", stderr: "" };
      if (args.includes("--porcelain")) return { ok: true, stdout: " M README.md\n", stderr: "" };
      if (args.includes("pull")) pullCalled = true;
      return { ok: true, stdout: "", stderr: "" };
    },
  });
  assert.equal(pullCalled, false, "dirty repo must never run git pull");
  assert.equal(dirtyOut.ok, false);
  assert.equal(dirtyOut.steps.find((s) => s.id === "upgrade-pkg")?.status, "failed");

  // npm mode invokes magpie plugin update & host autoupdate check
  const fakeCli = join(home, "magpie.cmd");
  writeFileSync(fakeCli, "@echo off\n");
  process.env.MAGPIE_CLI = fakeCli;
  writeFileSync(join(magDir, "plugins.json"), JSON.stringify({ plugins: [{ spec: "magpie-hud@latest" }] }));
  const ran = [];
  const npmOut = await applyPluginUpdate({
    pkgDir,
    env: process.env,
    root: chRoot,
    stopDesktopFn: () => ({ stopped: true }),
    execFn: (cmd, args) => {
      ran.push([cmd, ...args]);
      return { ok: true, stdout: "updated", stderr: "" };
    },
  });
  assert.equal(npmOut.ok, true);
  assert.equal(npmOut.upgraded, true);
  assert.ok(ran.some((r) => r.includes("plugin") && r.includes("update")));

  const hostRes = setHostAutoUpdate({
    target: "magpie-hud",
    mode: "on",
    env: process.env,
    pkgDir,
    execFn: (cmd, args) => {
      ran.push([cmd, ...args]);
      return { ok: true, stdout: "ok", stderr: "" };
    },
  });
  assert.equal(hostRes.ok, true);
  assert.ok(ran.some((r) => r.includes("autoupdate") && r.includes("on")));
}));

test("hook freshness detection, syncInstalledHooks and executeUninstall preserve user configs and data by default", withIsoEnv(async (home, dshHome) => {
  const chRoot = join(home, ".magpie-agents", "channel");
  const claudeDir = join(home, ".claude");
  const ocDir = join(home, ".config", "opencode", "plugin");
  const magDir = join(home, ".config", "magpie");
  mkdirSync(chRoot, { recursive: true });
  mkdirSync(dshHome, { recursive: true });
  mkdirSync(claudeDir, { recursive: true });
  mkdirSync(ocDir, { recursive: true });
  mkdirSync(magDir, { recursive: true });

  // Seed user's own config alongside hooks
  writeFileSync(join(dshHome, "cordis.patch.yml"), "# user custom patch\n- keep-me: true\n");
  writeFileSync(join(claudeDir, "settings.json"), JSON.stringify({
    model: "claude-sonnet",
    hooks: {
      Notification: [{ matcher: "user", hooks: [{ type: "command", command: "echo user-hook" }] }],
    },
  }, null, 2));
  writeFileSync(join(home, ".magpie-agents", "hud-settings.json"), JSON.stringify({ hudMode: "dock" }));

  const conn = autoConnectAll(chRoot, process.env);
  assert.equal(conn.ok, true);
  assert.equal(conn.summary.installed, 3);
  assert.equal(dshStatus(process.env, chRoot).upToDate, true);
  assert.equal(claudeHookStatus(process.env, chRoot).upToDate, true);
  assert.equal(openCodeHookStatus(process.env, chRoot).upToDate, true);

  // Tamper OpenCode & DSH scripts to simulate outdated hooks after plugin upgrade
  writeFileSync(join(dshHome, "magpie-hud.mjs"), "// old v0.1.0 dsh\n");
  writeFileSync(join(ocDir, "magpie-hud-observer.mjs"), "// old v0.1.0 oc\n");
  const ovBefore = channelsOverview(process.env, chRoot);
  assert.equal(ovBefore.hooked.filter((h) => h.needsUpdate).length, 2);

  const synced = syncInstalledHooks(chRoot, process.env);
  assert.equal(synced.ok, true);
  assert.equal(synced.summary.updated, 2);
  assert.equal(dshStatus(process.env, chRoot).upToDate, true);
  assert.equal(openCodeHookStatus(process.env, chRoot).upToDate, true);

  // Plan uninstall dry-run reports exact 3 hooks + user data
  const plan = planUninstall({ env: process.env, root: chRoot });
  assert.equal(plan.hooks.length, 3);
  assert.ok(plan.data.fileCount >= 1);

  // Uninstall keeping personal data (default removeData: false)
  const unRes = await executeUninstall({
    stopDesktop: true,
    removeHooks: true,
    removeData: false,
    unregisterPlugin: false,
    env: process.env,
    root: chRoot,
    stopDesktopFn: () => ({ stopped: false }),
  });
  assert.equal(unRes.ok, true);
  assert.equal(existsSync(join(home, ".magpie-agents", "hud-settings.json")), true, "user settings kept by default");
  assert.ok(readFileSync(join(dshHome, "cordis.patch.yml"), "utf8").includes("keep-me: true"), "user dsh yaml kept");
  const ccAfter = JSON.parse(readFileSync(join(claudeDir, "settings.json"), "utf8"));
  assert.equal(ccAfter.model, "claude-sonnet");
  assert.equal(ccAfter.hooks.Notification.length, 1, "user Claude hook kept");
  assert.equal(claudeHookStatus(process.env, chRoot).installed, false);
  assert.equal(openCodeHookStatus(process.env, chRoot).installed, false);

  // Also test uninstallAllHooks + removeData: true cleanup
  installDsh(chRoot, process.env);
  installClaudeHooks(chRoot, process.env);
  installOpenCodeObserver(chRoot, process.env);
  uninstallAllHooks(chRoot, process.env);
  await executeUninstall({
    stopDesktop: true,
    removeHooks: true,
    removeData: true,
    unregisterPlugin: false,
    env: process.env,
    root: chRoot,
    stopDesktopFn: () => ({ stopped: false }),
  });
  assert.equal(existsSync(join(home, ".magpie-agents", "hud-settings.json")), false, "removeData clears managed files");
}));

test("lifecycle & channel HTTP endpoints work end-to-end", withIsoEnv(async (home) => {
  const svc = createPageService({ port: 0, engine: null });
  const port = await svc.start();
  try {
    const lcRes = await fetch(`http://127.0.0.1:${port}/api/lifecycle`);
    assert.equal(lcRes.status, 200);
    const lc = await lcRes.json();
    assert.equal(lc.package.name, "magpie-hud");
    assert.ok(lc.update && lc.install && lc.hooks && lc.data);

    // Export / Import / Reset settings roundtrip (v8 dual-mode: bar / notch)
    await fetch(`http://127.0.0.1:${port}/api/settings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hudMode: "notch", updates: { mode: "auto", useMirror: "cn" } }),
    });
    const expRes = await fetch(`http://127.0.0.1:${port}/api/lifecycle/export-settings`);
    const exp = await expRes.json();
    assert.equal(exp.schema, "magpie-hud-settings/v1");
    assert.equal(exp.settings.hudMode, "notch");
    assert.equal(exp.settings.updates.useMirror, "cn");

    const rstRes = await fetch(`http://127.0.0.1:${port}/api/lifecycle/reset-settings`, { method: "POST" });
    const rst = await rstRes.json();
    assert.equal(rst.ok, true);
    assert.equal(rst.settings.hudMode, "bar");

    const impRes = await fetch(`http://127.0.0.1:${port}/api/lifecycle/import-settings`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ settings: exp.settings }),
    });
    const imp = await impRes.json();
    assert.equal(imp.ok, true);
    assert.equal(imp.settings.hudMode, "notch");

    // Dry-run uninstall endpoint
    const dryRes = await fetch(`http://127.0.0.1:${port}/api/lifecycle/uninstall`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dryRun: true }),
    });
    const dry = await dryRes.json();
    assert.equal(dry.dryRun, true);
    assert.ok(dry.data.dir);

    // Install & uninstall Claude hook via HTTP
    mkdirSync(join(home, ".claude"), { recursive: true });
    const inst = await fetch(`http://127.0.0.1:${port}/api/channel/install`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "install", target: "claude" }),
    });
    assert.equal((await inst.json()).ok, true);
    const uninstAll = await fetch(`http://127.0.0.1:${port}/api/channel/install`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "uninstall", target: "all" }),
    });
    const uninstJson = await uninstAll.json();
    assert.equal(uninstJson.ok, true);
    assert.equal(uninstJson.summary.removed, 1);
  } finally {
    await svc.stop();
  }
}));
