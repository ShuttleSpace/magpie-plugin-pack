#!/usr/bin/env node
/**
 * 鹊楼 (magpie-hud) 跨平台独立 PC 安装包构建器（零 Node.js 依赖）。
 *
 * 架构组成：
 *   1) Rust 原生桌面壳：magpie-hud-native[.exe]（双击启动时自动拉起同级侧车，退出时自动回收）
 *   2) Bun 单文件编译服务侧车：magpie-hud-server[.exe]（由 plugins/magpie-hud/bin/magpie-hud.mjs 编译，内置全部引擎 + 10 MCP 工具）
 *   3) 静态前端与挂钩资产：webapp/、dsh/、lib/claude-plugin/register.ts、lib/voice/sapi-worker.ps1、package.json
 *
 * 产物形态：
 *   - Windows (x64 / arm64)：MagpieHUD-Setup-<ver>-win32-<arch>.exe (NSIS) + MagpieHUD-<ver>-win32-<arch>.zip
 *   - macOS (arm64 / x64)  ：MagpieHUD-<ver>-darwin-<arch>.dmg (含 Magpie HUD.app) + MagpieHUD-<ver>-darwin-<arch>.tar.gz
 *   - Linux (x64 / arm64)  ：magpie-hud_<ver>_<debArch>.deb + MagpieHUD-<ver>-linux-<arch>.AppImage + MagpieHUD-<ver>-linux-<arch>.tar.gz
 *   - 统一校验文件         ：SHA256SUMS.txt
 *
 * 用法：
 *   node scripts/build-standalone.mjs --dry-run --json
 *   node scripts/build-standalone.mjs --target win32-x64 --binaries-dir <dir> --out-dir dist/standalone
 */
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, "..");
export const HUD_PLUGIN_DIR = join(REPO_ROOT, "plugins", "magpie-hud");
export const WINDOWS_NSI_PATH = join(HERE, "installers", "windows-magpie-hud.nsi");

export const STANDALONE_TARGETS = Object.freeze({
  "win32-x64": Object.freeze({
    id: "win32-x64",
    platform: "win32",
    arch: "x64",
    nativeBin: "magpie-hud-native.exe",
    packagedNativeBin: "magpie-hud-native.exe",
    serverBin: "magpie-hud-server.exe",
    extras: ["WebView2Loader.dll"],
    bunTarget: "bun-windows-x64",
    debArch: null,
    installerFormats: ["nsis-exe", "zip"],
  }),
  "win32-arm64": Object.freeze({
    id: "win32-arm64",
    platform: "win32",
    arch: "arm64",
    nativeBin: "magpie-hud-native.exe",
    packagedNativeBin: "magpie-hud-native.exe",
    serverBin: "magpie-hud-server.exe",
    extras: ["WebView2Loader.dll"],
    bunTarget: "bun-windows-x64",
    debArch: null,
    installerFormats: ["nsis-exe", "zip"],
  }),
  "darwin-arm64": Object.freeze({
    id: "darwin-arm64",
    platform: "darwin",
    arch: "arm64",
    nativeBin: "magpie-hud-native-darwin-arm64",
    packagedNativeBin: "magpie-hud-native",
    serverBin: "magpie-hud-server",
    extras: [],
    bunTarget: "bun-darwin-arm64",
    debArch: null,
    installerFormats: ["dmg", "tar.gz"],
  }),
  "darwin-x64": Object.freeze({
    id: "darwin-x64",
    platform: "darwin",
    arch: "x64",
    nativeBin: "magpie-hud-native-darwin-x64",
    packagedNativeBin: "magpie-hud-native",
    serverBin: "magpie-hud-server",
    extras: [],
    bunTarget: "bun-darwin-x64",
    debArch: null,
    installerFormats: ["dmg", "tar.gz"],
  }),
  "linux-x64": Object.freeze({
    id: "linux-x64",
    platform: "linux",
    arch: "x64",
    nativeBin: "magpie-hud-native-linux-x64",
    packagedNativeBin: "magpie-hud-native",
    serverBin: "magpie-hud-server",
    extras: [],
    bunTarget: "bun-linux-x64",
    debArch: "amd64",
    installerFormats: ["deb", "appimage", "tar.gz"],
  }),
  "linux-arm64": Object.freeze({
    id: "linux-arm64",
    platform: "linux",
    arch: "arm64",
    nativeBin: "magpie-hud-native-linux-arm64",
    packagedNativeBin: "magpie-hud-native",
    serverBin: "magpie-hud-server",
    extras: [],
    bunTarget: "bun-linux-arm64",
    debArch: "arm64",
    installerFormats: ["deb", "appimage", "tar.gz"],
  }),
});

export function readHudVersion(pluginDir = HUD_PLUGIN_DIR) {
  try {
    const pkg = JSON.parse(readFileSync(join(pluginDir, "package.json"), "utf8"));
    if (typeof pkg?.version === "string" && pkg.version.trim()) return pkg.version.trim();
  } catch { /* ignore */ }
  return "0.4.1";
}

export function detectHostTarget(platform = process.platform, arch = process.arch) {
  const id = `${platform}-${arch}`;
  return STANDALONE_TARGETS[id] ? id : "win32-x64";
}

export function parseStandaloneBuildArgs(argv = []) {
  const opts = {
    targets: [detectHostTarget()],
    version: "",
    nativeBin: "",
    serverBin: "",
    hubdBin: "",
    binariesDir: "",
    outDir: join(REPO_ROOT, "dist", "standalone"),
    skipCompile: false,
    dryRun: false,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const tok = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`参数 ${tok} 缺少取值`);
      return argv[++i];
    };
    if (tok === "-h" || tok === "--help") opts.help = true;
    else if (tok === "--dry-run") opts.dryRun = true;
    else if (tok === "--json") opts.json = true;
    else if (tok === "--skip-compile") opts.skipCompile = true;
    else if (tok === "--target" || tok.startsWith("--target=")) {
      const raw = tok.startsWith("--target=") ? tok.slice("--target=".length) : nextVal();
      opts.targets = raw === "all"
        ? Object.keys(STANDALONE_TARGETS)
        : raw.split(",").map((s) => s.trim()).filter(Boolean);
    } else if (tok === "--version" || tok.startsWith("--version=")) {
      opts.version = (tok.startsWith("--version=") ? tok.slice("--version=".length) : nextVal()).replace(/^v/i, "");
    } else if (tok === "--native-bin" || tok.startsWith("--native-bin=")) {
      opts.nativeBin = tok.startsWith("--native-bin=") ? tok.slice("--native-bin=".length) : nextVal();
    } else if (tok === "--server-bin" || tok.startsWith("--server-bin=")) {
      opts.serverBin = tok.startsWith("--server-bin=") ? tok.slice("--server-bin=".length) : nextVal();
    } else if (tok === "--hubd-bin" || tok.startsWith("--hubd-bin=")) {
      opts.hubdBin = tok.startsWith("--hubd-bin=") ? tok.slice("--hubd-bin=".length) : nextVal();
    } else if (tok === "--binaries-dir" || tok.startsWith("--binaries-dir=")) {
      opts.binariesDir = tok.startsWith("--binaries-dir=") ? tok.slice("--binaries-dir=".length) : nextVal();
    } else if (tok === "--out-dir" || tok.startsWith("--out-dir=")) {
      opts.outDir = resolve(tok.startsWith("--out-dir=") ? tok.slice("--out-dir=".length) : nextVal());
    } else {
      throw new Error(`未知参数: ${tok}`);
    }
  }

  for (const id of opts.targets) {
    if (!STANDALONE_TARGETS[id]) {
      throw new Error(`不支持的目标平台: ${id}（可选: ${Object.keys(STANDALONE_TARGETS).join(", ")}, all）`);
    }
  }
  return opts;
}

export function renderMacosInfoPlist({ version, bundleId = "top.hongmaple.magpie-hud" } = {}) {
  const cleanVer = String(version || "0.4.1").replace(/^v/i, "");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key>
  <string>Magpie HUD</string>
  <key>CFBundleDisplayName</key>
  <string>Magpie HUD (鹊楼)</string>
  <key>CFBundleIdentifier</key>
  <string>${bundleId}</string>
  <key>CFBundleVersion</key>
  <string>${cleanVer}</string>
  <key>CFBundleShortVersionString</key>
  <string>${cleanVer}</string>
  <key>CFBundleExecutable</key>
  <string>magpie-hud-native</string>
  <key>CFBundlePackageType</key>
  <string>APPL</string>
  <key>LSMinimumSystemVersion</key>
  <string>12.0</string>
  <key>NSHighResolutionCapable</key>
  <true/>
  <key>NSHumanReadableCopyright</key>
  <string>Copyright © 鸿枫 (hongmaple). All rights reserved.</string>
</dict>
</plist>
`;
}

export function renderLinuxDesktopEntry({ version = "0.4.1", execPath = "/usr/bin/magpie-hud" } = {}) {
  return `[Desktop Entry]
Type=Application
Version=1.0
Name=Magpie HUD (鹊楼)
GenericName=AI Coding Agent HUD
Comment=Desktop HUD and MCP hub for local AI coding agents (v${version})
Exec=${execPath}
Icon=magpie-hud
Terminal=false
Categories=Development;Utility;
StartupNotify=false
`;
}

export function renderDebianControl({ version = "0.4.1", arch = "amd64" } = {}) {
  const cleanVer = String(version || "0.4.1").replace(/^v/i, "");
  return `Package: magpie-hud
Version: ${cleanVer}
Section: devel
Priority: optional
Architecture: ${arch}
Depends: libwebkit2gtk-4.1-0 | libwebkit2gtk-4.0-37, libgtk-3-0
Maintainer: 鸿枫 (hongmaple) <2496155694@qq.com>
Homepage: https://scale-os.hongmaple.top/
Description: Magpie HUD (鹊楼) standalone desktop HUD & MCP server
 Zero-Node standalone desktop HUD for 105+ local AI coding agents,
 27 session scanners, quota monitoring, and 10 MCP tools.
`;
}

export function renderAppRunScript() {
  return `#!/bin/sh
set -eu
HERE="$(dirname "$(readlink -f "$0")")"
export MAGPIE_HUD_APP_ROOT="$HERE/usr/lib/magpie-hud"
exec "$HERE/usr/lib/magpie-hud/magpie-hud-native" "$@"
`;
}

export function renderStandaloneReadme({ version, target }) {
  return [
    `鹊楼 Magpie HUD v${version} — 独立桌面版 (${target.id})`,
    "================================================================",
    "作者：鸿枫 / hongmaple  |  官网：https://scale-os.hongmaple.top/",
    "商业授权：2496155694@qq.com  |  技术交流 QQ 群：628043364",
    "",
    "1. 零依赖直接启动（无需安装 Node.js 或 Magpie 宿主）",
    target.platform === "win32"
      ? "   双击 magpie-hud-native.exe（或桌面快捷方式），会自动在后台启动内置服务并弹出桌面 HUD 浮窗。"
      : target.platform === "darwin"
        ? "   将 Magpie HUD.app 拖入「应用程序」文件夹后双击打开，会自动启动内置服务并显示桌面 HUD 浮窗。"
        : "   直接运行 magpie-hud / AppImage / magpie-hud-native，会自动启动内置服务并显示桌面 HUD 浮窗。",
    "   控制台地址：http://127.0.0.1:3477/",
    "",
    "2. 接入任意 MCP 客户端（Claude Code / Cursor / Codex / Antigravity）",
    `   将 ${target.serverBin} 以 mcp 子命令加入客户端 MCP 配置即可挂载全部 10 个鹊楼工具：`,
    `   { "mcpServers": { "magpie-hud": { "command": "<安装目录>/${target.serverBin}", "args": ["mcp"] } } }`,
    "",
    "3. 个人数据目录（卸载或升级均完整保留）",
    target.platform === "win32"
      ? "   %USERPROFILE%\\.magpie-agents"
      : "   ~/.magpie-agents",
    "",
  ].join("\n");
}

function commandExists(cmd) {
  const probe = process.platform === "win32" ? "where" : "which";
  const res = spawnSync(probe, [cmd], { stdio: "ignore", windowsHide: true });
  return res.status === 0;
}

export function expectedArtifactsForTarget(target, version) {
  const ver = String(version || "0.4.1").replace(/^v/i, "");
  if (target.platform === "win32") {
    return [
      `MagpieHUD-Setup-${ver}-${target.id}.exe`,
      `MagpieHUD-${ver}-${target.id}.zip`,
    ];
  }
  if (target.platform === "darwin") {
    return [
      `MagpieHUD-${ver}-${target.id}.dmg`,
      `MagpieHUD-${ver}-${target.id}.tar.gz`,
    ];
  }
  return [
    `magpie-hud_${ver}_${target.debArch}.deb`,
    `MagpieHUD-${ver}-${target.id}.AppImage`,
    `MagpieHUD-${ver}-${target.id}.tar.gz`,
  ];
}

export function planStandaloneBuild(opts = {}) {
  const version = (opts.version || readHudVersion(opts.pluginDir || HUD_PLUGIN_DIR)).replace(/^v/i, "");
  const targetIds = Array.isArray(opts.targets) && opts.targets.length > 0 ? opts.targets : [detectHostTarget()];
  const outDir = resolve(opts.outDir || join(REPO_ROOT, "dist", "standalone"));
  const targets = targetIds.map((id) => {
    const spec = STANDALONE_TARGETS[id];
    if (!spec) throw new Error(`未知目标平台: ${id}`);
    return {
      ...spec,
      expectedArtifacts: expectedArtifactsForTarget(spec, version),
    };
  });
  return {
    version,
    outDir,
    nsiScript: WINDOWS_NSI_PATH,
    tools: {
      bun: commandExists("bun"),
      makensis: commandExists("makensis"),
      hdiutil: process.platform === "darwin" && commandExists("hdiutil"),
      dpkgDeb: process.platform === "linux" && commandExists("dpkg-deb"),
      appimagetool: process.platform === "linux" && commandExists("appimagetool"),
    },
    targets,
  };
}

function copyHudRuntimeAssets(pluginDir, destDir, platform) {
  mkdirSync(destDir, { recursive: true });
  cpSync(join(pluginDir, "webapp"), join(destDir, "webapp"), { recursive: true });
  cpSync(join(pluginDir, "dsh"), join(destDir, "dsh"), { recursive: true });

  const registerTs = join(pluginDir, "lib", "claude-plugin", "register.ts");
  if (existsSync(registerTs)) {
    const dst = join(destDir, "lib", "claude-plugin", "register.ts");
    mkdirSync(dirname(dst), { recursive: true });
    copyFileSync(registerTs, dst);
  }
  if (platform === "win32") {
    const sapiPs1 = join(pluginDir, "lib", "voice", "sapi-worker.ps1");
    if (existsSync(sapiPs1)) {
      const dst = join(destDir, "lib", "voice", "sapi-worker.ps1");
      mkdirSync(dirname(dst), { recursive: true });
      copyFileSync(sapiPs1, dst);
    }
  }

  const rawPkg = JSON.parse(readFileSync(join(pluginDir, "package.json"), "utf8"));
  const slimPkg = {
    name: rawPkg.name || "magpie-hud",
    version: rawPkg.version || "0.4.1",
    magpie: {
      name: rawPkg.magpie?.name || "鹊楼",
      page: {
        service: rawPkg.magpie?.page?.service || { port: 3477, option: "port" },
      },
    },
  };
  writeFileSync(join(destDir, "package.json"), JSON.stringify(slimPkg, null, 2) + "\n", "utf8");

  const licenseSrc = join(pluginDir, "LICENSE");
  if (existsSync(licenseSrc)) copyFileSync(licenseSrc, join(destDir, "LICENSE"));
}

/**
 * 组装指定平台的便携运行目录与系统安装器暂存目录（纯文件操作，便于单测与 CI 复用）。
 */
export function assemblePortableDir({
  target,
  version,
  pluginDir = HUD_PLUGIN_DIR,
  nativeBinPath,
  serverBinPath,
  hubdBinPath = null,
  extrasDir = null,
  destDir,
}) {
  const spec = typeof target === "string" ? STANDALONE_TARGETS[target] : target;
  if (!spec) throw new Error(`无效目标规格: ${target}`);
  if (!nativeBinPath || !existsSync(nativeBinPath)) {
    throw new Error(`找不到原生桌面二进制：${nativeBinPath || "(未提供)"}`);
  }
  if (!serverBinPath || !existsSync(serverBinPath)) {
    throw new Error(`找不到编译态服务侧车二进制：${serverBinPath || "(未提供)"}`);
  }

  const cleanVer = String(version || readHudVersion(pluginDir)).replace(/^v/i, "");
  const portableDir = join(destDir, "portable");
  rmSync(destDir, { recursive: true, force: true });
  mkdirSync(portableDir, { recursive: true });

  // 1. 通用便携目录（Windows 直接作为安装内容与 .zip 内容；Linux/macOS 同时作 .tar.gz 内容）
  copyHudRuntimeAssets(pluginDir, portableDir, spec.platform);
  const dstNative = join(portableDir, spec.packagedNativeBin);
  const dstServer = join(portableDir, spec.serverBin);
  copyFileSync(nativeBinPath, dstNative);
  copyFileSync(serverBinPath, dstServer);
  if (spec.platform !== "win32") {
    try { chmodSync(dstNative, 0o755); } catch { /* ignore */ }
    try { chmodSync(dstServer, 0o755); } catch { /* ignore */ }
  }
  for (const extra of spec.extras) {
    const candidates = [
      extrasDir ? join(extrasDir, extra) : null,
      join(dirname(nativeBinPath), extra),
      join(pluginDir, "desktop-rust", extra),
    ].filter(Boolean);
    const found = candidates.find((p) => existsSync(p));
    if (found) copyFileSync(found, join(portableDir, extra));
  }
  const hubdName = spec.platform === "win32" ? "magpie-hubd.exe" : "magpie-hubd";
  const resolvedHubd = [hubdBinPath, extrasDir ? join(extrasDir, hubdName) : null].find((p) => p && existsSync(p)) ?? null;
  if (resolvedHubd) {
    const dstHubd = join(portableDir, hubdName);
    copyFileSync(resolvedHubd, dstHubd);
    if (spec.platform !== "win32") {
      try { chmodSync(dstHubd, 0o755); } catch { /* ignore */ }
    }
  }
  writeFileSync(join(portableDir, "STANDALONE-README.txt"), renderStandaloneReadme({ version: cleanVer, target: spec }), "utf8");

  const result = {
    target: spec.id,
    version: cleanVer,
    portableDir,
    hubdBundled: Boolean(resolvedHubd),
    appBundleDir: null,
    debRootDir: null,
    appDir: null,
  };

  // 2. macOS .app 应用包结构
  if (spec.platform === "darwin") {
    const appDir = join(destDir, "macos", "Magpie HUD.app");
    const contents = join(appDir, "Contents");
    const macosDir = join(contents, "MacOS");
    const resourcesDir = join(contents, "Resources");
    mkdirSync(macosDir, { recursive: true });
    mkdirSync(resourcesDir, { recursive: true });
    writeFileSync(join(contents, "Info.plist"), renderMacosInfoPlist({ version: cleanVer }), "utf8");
    copyFileSync(nativeBinPath, join(macosDir, "magpie-hud-native"));
    copyFileSync(serverBinPath, join(resourcesDir, "magpie-hud-server"));
    if (resolvedHubd) copyFileSync(resolvedHubd, join(resourcesDir, hubdName));
    copyHudRuntimeAssets(pluginDir, resourcesDir, "darwin");
    writeFileSync(join(resourcesDir, "STANDALONE-README.txt"), renderStandaloneReadme({ version: cleanVer, target: spec }), "utf8");
    try {
      chmodSync(join(macosDir, "magpie-hud-native"), 0o755);
      chmodSync(join(resourcesDir, "magpie-hud-server"), 0o755);
      if (resolvedHubd) chmodSync(join(resourcesDir, hubdName), 0o755);
    } catch { /* ignore */ }
    result.appBundleDir = appDir;
  }

  // 3. Linux .deb 与 AppDir 目录结构
  if (spec.platform === "linux") {
    const debRoot = join(destDir, "deb-root");
    const debLib = join(debRoot, "usr", "lib", "magpie-hud");
    const debBin = join(debRoot, "usr", "bin");
    const debApps = join(debRoot, "usr", "share", "applications");
    const debIcons = join(debRoot, "usr", "share", "icons", "hicolor", "scalable", "apps");
    mkdirSync(join(debRoot, "DEBIAN"), { recursive: true });
    mkdirSync(debLib, { recursive: true });
    mkdirSync(debBin, { recursive: true });
    mkdirSync(debApps, { recursive: true });
    mkdirSync(debIcons, { recursive: true });

    writeFileSync(join(debRoot, "DEBIAN", "control"), renderDebianControl({ version: cleanVer, arch: spec.debArch }), "utf8");
    copyHudRuntimeAssets(pluginDir, debLib, "linux");
    copyFileSync(nativeBinPath, join(debLib, "magpie-hud-native"));
    copyFileSync(serverBinPath, join(debLib, "magpie-hud-server"));
    if (resolvedHubd) copyFileSync(resolvedHubd, join(debLib, hubdName));
    const launcher = `#!/bin/sh\nexport MAGPIE_HUD_APP_ROOT="/usr/lib/magpie-hud"\nexec /usr/lib/magpie-hud/magpie-hud-native "$@"\n`;
    writeFileSync(join(debBin, "magpie-hud"), launcher, "utf8");
    writeFileSync(join(debApps, "magpie-hud.desktop"), renderLinuxDesktopEntry({ version: cleanVer, execPath: "/usr/bin/magpie-hud" }), "utf8");
    const svgSrc = join(pluginDir, "webapp", "icon.svg");
    if (existsSync(svgSrc)) copyFileSync(svgSrc, join(debIcons, "magpie-hud.svg"));
    try {
      chmodSync(join(debLib, "magpie-hud-native"), 0o755);
      chmodSync(join(debLib, "magpie-hud-server"), 0o755);
      chmodSync(join(debBin, "magpie-hud"), 0o755);
    } catch { /* ignore */ }
    result.debRootDir = debRoot;

    const appDir = join(destDir, "MagpieHUD.AppDir");
    const appLib = join(appDir, "usr", "lib", "magpie-hud");
    mkdirSync(appLib, { recursive: true });
    copyHudRuntimeAssets(pluginDir, appLib, "linux");
    copyFileSync(nativeBinPath, join(appLib, "magpie-hud-native"));
    copyFileSync(serverBinPath, join(appLib, "magpie-hud-server"));
    if (resolvedHubd) copyFileSync(resolvedHubd, join(appLib, hubdName));
    writeFileSync(join(appDir, "AppRun"), renderAppRunScript(), "utf8");
    writeFileSync(join(appDir, "magpie-hud.desktop"), renderLinuxDesktopEntry({ version: cleanVer, execPath: "magpie-hud-native" }), "utf8");
    if (existsSync(svgSrc)) copyFileSync(svgSrc, join(appDir, "magpie-hud.svg"));
    try {
      chmodSync(join(appDir, "AppRun"), 0o755);
      chmodSync(join(appLib, "magpie-hud-native"), 0o755);
      chmodSync(join(appLib, "magpie-hud-server"), 0o755);
      if (resolvedHubd) chmodSync(join(appLib, hubdName), 0o755);
    } catch { /* ignore */ }
    result.appDir = appDir;
  }

  return result;
}

export function writeSha256Sums(outDir, filePaths = null) {
  const entries = (filePaths ?? readdirSync(outDir).map((name) => join(outDir, name)))
    .filter((p) => existsSync(p) && statSync(p).isFile() && basename(p) !== "SHA256SUMS.txt")
    .sort((a, b) => basename(a).localeCompare(basename(b)));

  const lines = entries.map((filePath) => {
    const hash = createHash("sha256").update(readFileSync(filePath)).digest("hex");
    return `${hash}  ${basename(filePath)}`;
  });
  const sumsPath = join(outDir, "SHA256SUMS.txt");
  writeFileSync(sumsPath, lines.join("\n") + (lines.length ? "\n" : ""), "utf8");
  return { sumsPath, count: lines.length };
}

function compileServerSidecar(target, outFile, { pluginDir = HUD_PLUGIN_DIR } = {}) {
  const entry = join(pluginDir, "bin", "magpie-hud.mjs");
  mkdirSync(dirname(outFile), { recursive: true });
  execFileSync(
    "bun",
    ["build", "--compile", "--minify", `--target=${target.bunTarget}`, entry, "--outfile", outFile],
    { cwd: REPO_ROOT, stdio: "inherit" },
  );
  return outFile;
}

function resolveNativeBinaryPath(target, opts) {
  if (opts.nativeBin && existsSync(opts.nativeBin)) return resolve(opts.nativeBin);
  const candidates = [
    opts.binariesDir ? join(opts.binariesDir, target.nativeBin) : null,
    opts.binariesDir ? join(opts.binariesDir, target.packagedNativeBin) : null,
    join(HUD_PLUGIN_DIR, "desktop-rust", "target", "release", target.packagedNativeBin),
    join(HUD_PLUGIN_DIR, "desktop-rust", target.nativeBin),
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) ?? null;
}

function resolveHubdBinaryPath(target, opts) {
  if (opts.hubdBin) {
    if (!existsSync(opts.hubdBin)) {
      throw new Error(`指定的 --hubd-bin 不存在：${opts.hubdBin}`);
    }
    return resolve(opts.hubdBin);
  }
  const hubdName = target.platform === "win32" ? "magpie-hubd.exe" : "magpie-hubd";
  const candidates = [
    process.env.MAGPIE_HUBD_BIN || null,
    opts.binariesDir ? join(opts.binariesDir, hubdName) : null,
    resolve(REPO_ROOT, "..", "magpie-hub-x", "dist", hubdName),
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) ?? null;
}

function createZipArchive(sourceDir, outZip) {
  rmSync(outZip, { force: true });
  if (process.platform === "win32") {
    execFileSync(
      "powershell",
      [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        `Compress-Archive -Path '${sourceDir.replace(/'/g, "''")}\\*' -DestinationPath '${outZip.replace(/'/g, "''")}' -Force`,
      ],
      { stdio: "inherit", windowsHide: true },
    );
  } else {
    execFileSync("zip", ["-rq", outZip, "."], { cwd: sourceDir, stdio: "inherit" });
  }
}

function createTarGzArchive(sourceDir, outTarGz) {
  rmSync(outTarGz, { force: true });
  execFileSync("tar", ["-czf", outTarGz, "-C", sourceDir, "."], { stdio: "inherit" });
}

export function buildStandaloneArtifacts(opts = {}) {
  const plan = planStandaloneBuild(opts);
  if (opts.dryRun) return { dryRun: true, plan, outputs: [] };

  mkdirSync(plan.outDir, { recursive: true });
  const stageRoot = join(plan.outDir, ".staging");
  const outputs = [];
  const skipped = [];

  for (const target of plan.targets) {
    const targetStage = join(stageRoot, target.id);
    mkdirSync(targetStage, { recursive: true });

    const nativeBinPath = resolveNativeBinaryPath(target, opts);
    if (!nativeBinPath) {
      throw new Error(`找不到 ${target.id} 的原生桌面二进制 ${target.nativeBin}（可通过 --native-bin 或 --binaries-dir 指定）`);
    }

    let serverBinPath = opts.serverBin ? resolve(opts.serverBin) : join(targetStage, target.serverBin);
    if (!opts.skipCompile && !opts.serverBin) {
      if (!plan.tools.bun) {
        throw new Error("未检测到 bun 命令，无法编译零 Node 侧车（请安装 Bun 或通过 --server-bin 指定预编译侧车）");
      }
      compileServerSidecar(target, serverBinPath);
    }

    const hubdBinPath = resolveHubdBinaryPath(target, opts);

    const assembled = assemblePortableDir({
      target,
      version: plan.version,
      pluginDir: HUD_PLUGIN_DIR,
      nativeBinPath,
      serverBinPath,
      hubdBinPath,
      extrasDir: opts.binariesDir || dirname(nativeBinPath),
      destDir: join(targetStage, "bundle"),
    });

    if (target.platform === "win32") {
      const zipPath = join(plan.outDir, `MagpieHUD-${plan.version}-${target.id}.zip`);
      createZipArchive(assembled.portableDir, zipPath);
      outputs.push(zipPath);

      const nsisOut = join(plan.outDir, `MagpieHUD-Setup-${plan.version}-${target.id}.exe`);
      if (plan.tools.makensis) {
        execFileSync(
          "makensis",
          [
            `/DAPP_VERSION=${plan.version}`,
            `/DAPP_ARCH=${target.arch}`,
            `/DSOURCE_DIR=${assembled.portableDir}`,
            `/DOUT_FILE=${nsisOut}`,
            WINDOWS_NSI_PATH,
          ],
          { stdio: "inherit" },
        );
        outputs.push(nsisOut);
      } else {
        skipped.push({ target: target.id, format: "nsis-exe", reason: "makensis not installed on host" });
      }
    } else if (target.platform === "darwin") {
      const tarPath = join(plan.outDir, `MagpieHUD-${plan.version}-${target.id}.tar.gz`);
      createTarGzArchive(dirname(assembled.appBundleDir), tarPath);
      outputs.push(tarPath);

      const dmgPath = join(plan.outDir, `MagpieHUD-${plan.version}-${target.id}.dmg`);
      if (plan.tools.hdiutil) {
        rmSync(dmgPath, { force: true });
        execFileSync(
          "hdiutil",
          ["create", "-volname", `Magpie HUD ${plan.version}`, "-srcfolder", dirname(assembled.appBundleDir), "-ov", "-format", "UDZO", dmgPath],
          { stdio: "inherit" },
        );
        outputs.push(dmgPath);
      } else {
        skipped.push({ target: target.id, format: "dmg", reason: "hdiutil only available on macOS" });
      }
    } else if (target.platform === "linux") {
      const tarPath = join(plan.outDir, `MagpieHUD-${plan.version}-${target.id}.tar.gz`);
      createTarGzArchive(assembled.portableDir, tarPath);
      outputs.push(tarPath);

      const debPath = join(plan.outDir, `magpie-hud_${plan.version}_${target.debArch}.deb`);
      if (plan.tools.dpkgDeb) {
        execFileSync("dpkg-deb", ["--build", "--root-owner-group", assembled.debRootDir, debPath], { stdio: "inherit" });
        outputs.push(debPath);
      } else {
        skipped.push({ target: target.id, format: "deb", reason: "dpkg-deb not installed on host" });
      }

      const appImgPath = join(plan.outDir, `MagpieHUD-${plan.version}-${target.id}.AppImage`);
      if (plan.tools.appimagetool) {
        execFileSync("appimagetool", [assembled.appDir, appImgPath], {
          stdio: "inherit",
          env: { ...process.env, ARCH: target.arch === "arm64" ? "aarch64" : "x86_64" },
        });
        outputs.push(appImgPath);
      } else {
        skipped.push({ target: target.id, format: "appimage", reason: "appimagetool not installed on host" });
      }
    }
  }

  rmSync(stageRoot, { recursive: true, force: true });
  const sums = writeSha256Sums(plan.outDir, outputs);
  return { dryRun: false, plan, outputs, skipped, sha256Sums: sums.sumsPath };
}

if (process.argv[1] && basename(process.argv[1]) === "build-standalone.mjs" && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const opts = parseStandaloneBuildArgs(process.argv.slice(2));
    if (opts.help) {
      console.log(
        [
          "鹊楼 (magpie-hud) 跨平台独立 PC 安装包构建器",
          "用法: node scripts/build-standalone.mjs [--target win32-x64|darwin-arm64|...|all] [--version <ver>] [--binaries-dir <dir>] [--out-dir <dir>] [--dry-run] [--json]",
        ].join("\n"),
      );
      process.exit(0);
    }
    const res = buildStandaloneArtifacts(opts);
    if (opts.json) {
      console.log(JSON.stringify(res, null, 2));
    } else if (res.dryRun) {
      console.log(`Dry-run 计划（v${res.plan.version}）：输出至 ${res.plan.outDir}`);
      for (const t of res.plan.targets) {
        console.log(`  - ${t.id}: ${t.expectedArtifacts.join(", ")}`);
      }
    } else {
      console.log(`构建完成：生成 ${res.outputs.length} 个产物，校验文件 ${res.sha256Sums}`);
      for (const f of res.outputs) console.log(`  ✓ ${f}`);
      for (const s of res.skipped) console.log(`  ! 跳过 ${s.target} (${s.format}): ${s.reason}`);
    }
  } catch (err) {
    console.error(`构建失败: ${err?.message ?? err}`);
    process.exit(1);
  }
}
