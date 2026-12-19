import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  HUD_PLUGIN_DIR,
  STANDALONE_TARGETS,
  WINDOWS_NSI_PATH,
  assemblePortableDir,
  parseStandaloneBuildArgs,
  planStandaloneBuild,
  renderAppRunScript,
  renderDebianControl,
  renderLinuxDesktopEntry,
  renderMacosInfoPlist,
  renderStandaloneReadme,
  writeSha256Sums,
} from "./build-standalone.mjs";

function assertAuthorStandard(text, label) {
  assert.doesNotMatch(text, /黄枫|huangmaple/i, `${label} must never contain wrong author spelling`);
}

test("parseStandaloneBuildArgs supports all, multi-target, dry-run, json, and rejects invalid target", () => {
  const all = parseStandaloneBuildArgs(["--target", "all", "--dry-run", "--json"]);
  assert.deepEqual(all.targets, Object.keys(STANDALONE_TARGETS));
  assert.equal(all.dryRun, true);
  assert.equal(all.json, true);

  const pair = parseStandaloneBuildArgs(["--target=win32-x64,darwin-arm64", "--version", "v0.9.0"]);
  assert.deepEqual(pair.targets, ["win32-x64", "darwin-arm64"]);
  assert.equal(pair.version, "0.9.0");

  assert.throws(() => parseStandaloneBuildArgs(["--target", "plan9-mips"]), /不支持的目标平台/);
});

test("planStandaloneBuild reports expected artifact names for win32-x64, darwin-arm64, linux-x64", () => {
  const plan = planStandaloneBuild({
    version: "0.4.1",
    targets: ["win32-x64", "darwin-arm64", "linux-x64"],
  });
  const byId = Object.fromEntries(plan.targets.map((t) => [t.id, t]));
  assert.deepEqual(byId["win32-x64"].expectedArtifacts, [
    "MagpieHUD-Setup-0.4.1-win32-x64.exe",
    "MagpieHUD-0.4.1-win32-x64.zip",
  ]);
  assert.deepEqual(byId["darwin-arm64"].expectedArtifacts, [
    "MagpieHUD-0.4.1-darwin-arm64.dmg",
    "MagpieHUD-0.4.1-darwin-arm64.tar.gz",
  ]);
  assert.deepEqual(byId["linux-x64"].expectedArtifacts, [
    "magpie-hud_0.4.1_amd64.deb",
    "MagpieHUD-0.4.1-linux-x64.AppImage",
    "MagpieHUD-0.4.1-linux-x64.tar.gz",
  ]);
});

test("installer metadata renderers follow author standard", () => {
  const plist = renderMacosInfoPlist({ version: "0.4.1" });
  assert.match(plist, /鸿枫 \(hongmaple\)/);
  assert.match(plist, /<string>0\.4\.1<\/string>/);
  assertAuthorStandard(plist, "Info.plist");

  const desktop = renderLinuxDesktopEntry({ version: "0.4.1" });
  assert.match(desktop, /\[Desktop Entry\]/);
  assert.match(desktop, /Exec=\/usr\/bin\/magpie-hud/);
  assertAuthorStandard(desktop, "desktop entry");

  const control = renderDebianControl({ version: "0.4.1", arch: "amd64" });
  assert.match(control, /Maintainer: 鸿枫 \(hongmaple\) <2496155694@qq\.com>/);
  assert.match(control, /Homepage: https:\/\/scale-os\.hongmaple\.top\//);
  assert.match(control, /Architecture: amd64/);
  assertAuthorStandard(control, "DEBIAN/control");

  const appRun = renderAppRunScript();
  assert.match(appRun, /MAGPIE_HUD_APP_ROOT=/);
  assert.match(appRun, /magpie-hud-native/);

  const readme = renderStandaloneReadme({ version: "0.4.1", target: STANDALONE_TARGETS["win32-x64"] });
  assert.match(readme, /鸿枫 \/ hongmaple/);
  assert.match(readme, /https:\/\/scale-os\.hongmaple\.top\//);
  assert.match(readme, /2496155694@qq\.com/);
  assertAuthorStandard(readme, "STANDALONE-README.txt");
});

test("Windows NSIS script uses user-level install and preserves .magpie-agents", () => {
  const nsi = readFileSync(WINDOWS_NSI_PATH, "utf8");
  assert.match(nsi, /^Unicode True$/m);
  assert.match(nsi, /^RequestExecutionLevel user$/m);
  assert.match(nsi, /\$LOCALAPPDATA\\Programs\\MagpieHUD/);
  assert.match(nsi, /鸿枫 \(hongmaple\)/);
  assertAuthorStandard(nsi, "windows-magpie-hud.nsi");

  const uninstallIdx = nsi.indexOf('Section "Uninstall"');
  assert.ok(uninstallIdx !== -1, "NSIS must define Uninstall section");
  const uninstallBody = nsi.slice(uninstallIdx);
  assert.doesNotMatch(uninstallBody, /RMDir.*magpie-agents|Delete.*magpie-agents/i, "Uninstall must never delete .magpie-agents");
});

test("assemblePortableDir and writeSha256Sums stage win32-x64, darwin-arm64, linux-x64 correctly", () => {
  const tmp = mkdtempSync(join(tmpdir(), "magpie-hud-build-standalone-"));
  try {
    const dummyNative = join(tmp, "dummy-native");
    const dummyServer = join(tmp, "dummy-server");
    const dummyHubd = join(tmp, "dummy-hubd");
    const dummyDll = join(tmp, "WebView2Loader.dll");
    writeFileSync(dummyNative, "native-bin", "utf8");
    writeFileSync(dummyServer, "server-bin", "utf8");
    writeFileSync(dummyHubd, "hubd-bin", "utf8");
    writeFileSync(dummyDll, "webview2-dll", "utf8");

    // win32-x64
    const win = assemblePortableDir({
      target: "win32-x64",
      version: "0.4.1",
      pluginDir: HUD_PLUGIN_DIR,
      nativeBinPath: dummyNative,
      serverBinPath: dummyServer,
      hubdBinPath: dummyHubd,
      extrasDir: tmp,
      destDir: join(tmp, "out-win"),
    });
    assert.ok(existsSync(join(win.portableDir, "webapp", "hud.html")));
    assert.ok(existsSync(join(win.portableDir, "dsh", "magpie-hud.mjs")));
    assert.ok(existsSync(join(win.portableDir, "lib", "claude-plugin", "register.ts")));
    assert.ok(existsSync(join(win.portableDir, "lib", "voice", "sapi-worker.ps1")));
    assert.ok(existsSync(join(win.portableDir, "magpie-hud-native.exe")));
    assert.ok(existsSync(join(win.portableDir, "magpie-hud-server.exe")));
    assert.ok(existsSync(join(win.portableDir, "magpie-hubd.exe")));
    assert.ok(existsSync(join(win.portableDir, "WebView2Loader.dll")));
    assert.equal(win.hubdBundled, true);

    // darwin-arm64
    const mac = assemblePortableDir({
      target: "darwin-arm64",
      version: "0.4.1",
      pluginDir: HUD_PLUGIN_DIR,
      nativeBinPath: dummyNative,
      serverBinPath: dummyServer,
      destDir: join(tmp, "out-mac"),
    });
    assert.ok(existsSync(join(mac.appBundleDir, "Contents", "Info.plist")));
    assert.ok(existsSync(join(mac.appBundleDir, "Contents", "MacOS", "magpie-hud-native")));
    assert.ok(existsSync(join(mac.appBundleDir, "Contents", "Resources", "magpie-hud-server")));
    assert.ok(existsSync(join(mac.appBundleDir, "Contents", "Resources", "webapp", "hud.html")));

    // linux-x64
    const linux = assemblePortableDir({
      target: "linux-x64",
      version: "0.4.1",
      pluginDir: HUD_PLUGIN_DIR,
      nativeBinPath: dummyNative,
      serverBinPath: dummyServer,
      destDir: join(tmp, "out-linux"),
    });
    assert.ok(existsSync(join(linux.debRootDir, "DEBIAN", "control")));
    assert.ok(existsSync(join(linux.debRootDir, "usr", "bin", "magpie-hud")));
    assert.ok(existsSync(join(linux.debRootDir, "usr", "lib", "magpie-hud", "magpie-hud-native")));
    assert.ok(existsSync(join(linux.debRootDir, "usr", "lib", "magpie-hud", "magpie-hud-server")));
    assert.ok(existsSync(join(linux.appDir, "AppRun")));
    assert.ok(existsSync(join(linux.appDir, "magpie-hud.desktop")));

    // writeSha256Sums
    const sumsDir = join(tmp, "sums");
    mkdirSync(sumsDir, { recursive: true });
    const winNative = join(win.portableDir, "magpie-hud-native.exe");
    const winServer = join(win.portableDir, "magpie-hud-server.exe");
    const { sumsPath, count } = writeSha256Sums(sumsDir, [winNative, winServer]);
    assert.equal(count, 2);
    const sumsText = readFileSync(sumsPath, "utf8").trim().split("\n");
    assert.equal(sumsText.length, 2);
    const expectedNativeHash = createHash("sha256").update("native-bin").digest("hex");
    const expectedServerHash = createHash("sha256").update("server-bin").digest("hex");
    assert.ok(sumsText.some((l) => l === `${expectedNativeHash}  magpie-hud-native.exe`));
    assert.ok(sumsText.some((l) => l === `${expectedServerHash}  magpie-hud-server.exe`));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
