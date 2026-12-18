/**
 * 纯 GitHub Releases 离线整包构建器：
 * 为 Windows (x64/ARM64)、macOS (arm64 / x64)、Linux (x64 / arm64) 各打包一份「解压即用、彻底零联网」的全功能整包：
 *   - plugins/magpie-nest/（27 渠道合订，零依赖）
 *   - plugins/magpie-hud/（已内嵌 node_modules/fzstd 等全部 prod 运行时依赖 + 对应平台原生 Rust 二进制 + Windows WebView2Loader.dll）
 *   - scripts/magpie-pack.mjs / scripts/cli-ui.mjs / package.json / install.ps1 / uninstall.ps1 / install.sh / uninstall.sh / README / LICENSE / OFFLINE-README.txt
 * 同时将两个独立 .tgz 包与统一 SHA256SUMS.txt 一起写入输出目录。
 *
 * 用法:
 *   node scripts/pack-offline.mjs [--version <ver>] --binaries-dir <dir> --out-dir <dir> [--platforms win32-x64,...] [--skip-tarballs]
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, "..");

export const OFFLINE_PLATFORMS = Object.freeze({
  "win32-x64": Object.freeze({
    id: "win32-x64",
    platform: "win32",
    arch: "x64",
    format: "zip",
    binName: "magpie-hud-native.exe",
    extras: ["WebView2Loader.dll"],
  }),
  "darwin-arm64": Object.freeze({
    id: "darwin-arm64",
    platform: "darwin",
    arch: "arm64",
    format: "tar.gz",
    binName: "magpie-hud-native-darwin-arm64",
    extras: [],
  }),
  "darwin-x64": Object.freeze({
    id: "darwin-x64",
    platform: "darwin",
    arch: "x64",
    format: "tar.gz",
    binName: "magpie-hud-native-darwin-x64",
    extras: [],
  }),
  "linux-x64": Object.freeze({
    id: "linux-x64",
    platform: "linux",
    arch: "x64",
    format: "tar.gz",
    binName: "magpie-hud-native-linux-x64",
    extras: [],
  }),
  "linux-arm64": Object.freeze({
    id: "linux-arm64",
    platform: "linux",
    arch: "arm64",
    format: "tar.gz",
    binName: "magpie-hud-native-linux-arm64",
    extras: [],
  }),
});

export function parseOfflineArgs(argv = []) {
  const opts = {
    version: "",
    binariesDir: "",
    outDir: "",
    platforms: Object.keys(OFFLINE_PLATFORMS),
    skipTarballs: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`参数 ${a} 缺少取值`);
      return argv[++i];
    };
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "--version") opts.version = nextVal();
    else if (a.startsWith("--version=")) opts.version = a.slice(10);
    else if (a === "--binaries-dir") opts.binariesDir = nextVal();
    else if (a.startsWith("--binaries-dir=")) opts.binariesDir = a.slice(15);
    else if (a === "--out-dir") opts.outDir = nextVal();
    else if (a.startsWith("--out-dir=")) opts.outDir = a.slice(10);
    else if (a === "--platforms") opts.platforms = nextVal().split(",").map((s) => s.trim()).filter(Boolean);
    else if (a.startsWith("--platforms=")) opts.platforms = a.slice(12).split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--skip-tarballs") opts.skipTarballs = true;
    else throw new Error(`未知参数: ${a}`);
  }

  for (const p of opts.platforms) {
    if (!OFFLINE_PLATFORMS[p]) {
      throw new Error(`不支持的离线目标平台 ${p}，可选: ${Object.keys(OFFLINE_PLATFORMS).join(", ")}`);
    }
  }
  opts.version = opts.version.replace(/^v/i, "");
  return opts;
}

function packNpmTarball(workspaceDir, destDir) {
  mkdirSync(destDir, { recursive: true });
  const raw = execFileSync("npm", ["pack", "--json", "--pack-destination", destDir], {
    cwd: workspaceDir,
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  const info = JSON.parse(raw || "[]")[0];
  if (!info?.filename) throw new Error(`npm pack 未返回 filename: ${workspaceDir}`);
  return join(destDir, info.filename);
}

/**
 * 在离线目录下解压 npm tarball，避免 Windows bsdtar 对盘符冒号的解析歧义。
 */
function extractTarballClean(tgzPath, targetDir) {
  mkdirSync(targetDir, { recursive: true });
  const tmpName = `_pack_${basename(tgzPath)}`;
  const tmpCopy = join(targetDir, tmpName);
  cpSync(tgzPath, tmpCopy);
  try {
    execFileSync("tar", ["-xzf", tmpName, "-C", "."], {
      cwd: targetDir,
      encoding: "utf8",
      shell: process.platform === "win32",
    });
  } finally {
    rmSync(tmpCopy, { force: true });
  }
  const unpacked = join(targetDir, "package");
  if (!existsSync(unpacked)) {
    throw new Error(`解压后缺少 package/ 目录: ${tgzPath}`);
  }
  return unpacked;
}

/**
 * 递归解析并收集插件全部运行时 prod 依赖目录名（如 fzstd 及其嵌套依赖）。
 */
export function resolveProdDepDirs(pluginDir, rootDir = REPO_ROOT) {
  const pkg = JSON.parse(readFileSync(join(pluginDir, "package.json"), "utf8"));
  const rootDeps = Object.keys(pkg.dependencies || {});
  const collected = new Map(); // depName -> resolvedSrcDir
  const req = createRequire(join(pluginDir, "package.json"));

  const queue = rootDeps.map((name) => ({ name, fromDir: pluginDir }));
  while (queue.length > 0) {
    const { name, fromDir } = queue.shift();
    if (collected.has(name)) continue;

    let pkgJsonPath = null;
    for (const candidateBase of [fromDir, pluginDir, rootDir]) {
      const p = join(candidateBase, "node_modules", name, "package.json");
      if (existsSync(p)) {
        pkgJsonPath = p;
        break;
      }
    }
    if (!pkgJsonPath) {
      try {
        pkgJsonPath = req.resolve(`${name}/package.json`);
      } catch { /* ignore */ }
    }
    if (!pkgJsonPath || !existsSync(pkgJsonPath)) {
      throw new Error(`缺少运行时依赖 ${name}（请先在仓库根目录运行 npm ci）`);
    }

    const depDir = dirname(pkgJsonPath);
    collected.set(name, depDir);

    const depPkg = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
    for (const child of Object.keys(depPkg.dependencies || {})) {
      if (!collected.has(child)) {
        queue.push({ name: child, fromDir: depDir });
      }
    }
  }
  return collected;
}

function buildOfflineReadme(version, spec) {
  const binLine = [spec.binName, ...spec.extras].join(", ");
  return [
    `鹊巢 / 鹊楼 全功能离线发行包 (magpie-plugin-pack v${version} · ${spec.id})`,
    "====================================================================",
    "",
    "本离线包已完整内置：",
    "  1. plugins/magpie-nest/ — 27 家网页版 / IDE AI 渠道插件（零运行时依赖）",
    "  2. plugins/magpie-hud/  — 鹊楼面板 + 7 个 MCP 工具（已预装 node_modules 依赖）",
    `  3. plugins/magpie-hud/desktop-rust/ — ${spec.id} 原生桌面 HUD（${binLine}）`,
    "",
    "无需联网、无需 npmjs、无需再次下载 Rust 二进制，解压后即可安装使用：",
    "",
    "Windows:",
    "  powershell -NoProfile -ExecutionPolicy Bypass -File .\\install.ps1",
    "",
    "macOS / Linux:",
    "  chmod +x ./install.sh ./uninstall.sh && ./install.sh",
    "",
    "或直接在 Magpie 桌面端「插件 -> 添加插件」中依次选择以下两个本地目录：",
    "  - plugins/magpie-nest",
    "  - plugins/magpie-hud",
    "",
    "安全更新与卸载：",
    "  Windows: .\\install.ps1 -Action status / update / uninstall",
    "  macOS/Linux: ./install.sh status / update / uninstall",
    "",
  ].join("\n");
}

function verifyBundledOfflineInstall(bundleDir, spec) {
  const script = `
    import { existsSync } from "node:fs";
    import { resolve } from "node:path";
    import { pathToFileURL } from "node:url";

    const nestMod = await import(pathToFileURL(resolve("./plugins/magpie-nest/index.mjs")).href);
    const fnCount = Object.values(nestMod).filter((v) => typeof v === "function").length;
    const hudMod = await import(pathToFileURL(resolve("./plugins/magpie-hud/index.mjs")).href);
    const deskMod = await import(pathToFileURL(resolve("./plugins/magpie-hud/lib/desktop.mjs")).href);
    const resolved = deskMod.resolveDesktopBinary(${JSON.stringify(spec.platform)}, ${JSON.stringify(spec.arch)}, {}, { pluginDir: resolve("./plugins/magpie-hud") });
    process.stdout.write(JSON.stringify({
      nestExports: fnCount,
      hudPlugin: typeof hudMod.MagpieHudPlugin,
      resolvedSource: resolved?.source ?? null,
      resolvedExists: resolved?.path ? existsSync(resolved.path) : false,
    }));
  `;
  const raw = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
    cwd: bundleDir,
    encoding: "utf8",
    env: {
      ...process.env,
      MAGPIE_HUD_DESKTOP: "0",
      MAGPIE_HUD_PAGE_PORT: "0",
      MAGPIE_HUD_OFFLINE: "1",
      MAGPIE_HUD_INTEL_OFFLINE: "1",
    },
  }).trim();
  const parsed = JSON.parse(raw);
  if (parsed.nestExports < 27 || parsed.hudPlugin !== "function" || parsed.resolvedSource !== "local" || !parsed.resolvedExists) {
    throw new Error(`离线整包独立自检失败 (${spec.id}): ${raw}`);
  }
  const cliVer = execFileSync(process.execPath, ["scripts/magpie-pack.mjs", "--version"], {
    cwd: bundleDir,
    encoding: "utf8",
  }).trim();
  if (!cliVer) {
    throw new Error(`离线整包 CLI 自检失败 (${spec.id}): magpie-pack.mjs --version 返回空`);
  }
  return { ...parsed, cliVer };
}

function createArchive(stageParentDir, bundleFolderName, outFilePath, format) {
  if (format === "tar.gz") {
    execFileSync("tar", ["-czf", basename(outFilePath), "-C", stageParentDir, bundleFolderName], {
      cwd: dirname(outFilePath),
      encoding: "utf8",
      shell: process.platform === "win32",
    });
    return;
  }
  if (format === "zip") {
    if (process.platform === "win32") {
      const src = join(stageParentDir, bundleFolderName).replace(/'/g, "''");
      const dst = outFilePath.replace(/'/g, "''");
      execFileSync(
        "powershell",
        ["-NoProfile", "-NonInteractive", "-Command", `Compress-Archive -Force -Path '${src}' -DestinationPath '${dst}'`],
        { encoding: "utf8" },
      );
      return;
    }
    execFileSync("zip", ["-r", "-q", resolve(outFilePath), bundleFolderName], {
      cwd: stageParentDir,
      encoding: "utf8",
    });
    return;
  }
  throw new Error(`未知归档格式: ${format}`);
}

export function writeSha256Sums(outDir, { exclude = ["SHA256SUMS.txt"] } = {}) {
  const skip = new Set(exclude);
  const files = readdirSync(outDir)
    .filter((name) => !skip.has(name) && statSync(join(outDir, name)).isFile())
    .sort((a, b) => a.localeCompare(b));
  const lines = files.map((name) => {
    const hash = createHash("sha256").update(readFileSync(join(outDir, name))).digest("hex").toLowerCase();
    return `${hash}  ${name}`;
  });
  const sumsPath = join(outDir, "SHA256SUMS.txt");
  writeFileSync(sumsPath, lines.join("\n") + "\n", "utf8");
  return { path: sumsPath, entries: lines };
}

export async function packOfflineBundles({
  root = REPO_ROOT,
  version,
  binariesDir,
  outDir,
  platforms = Object.keys(OFFLINE_PLATFORMS),
  keepTarballs = true,
} = {}) {
  const pkgRoot = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const resolvedVer = String(version || pkgRoot.version || "0.3.1").replace(/^v/i, "");
  const resolvedBinDir = resolve(binariesDir || join(root, "plugins/magpie-hud/desktop-rust"));
  const resolvedOutDir = resolve(outDir || join(root, "dist/offline"));
  mkdirSync(resolvedOutDir, { recursive: true });

  const specs = platforms.map((id) => {
    const spec = OFFLINE_PLATFORMS[id];
    if (!spec) throw new Error(`未知目标平台: ${id}`);
    return spec;
  });

  // 校验全部所需原生二进制就绪
  for (const spec of specs) {
    for (const file of [spec.binName, ...spec.extras]) {
      const full = join(resolvedBinDir, file);
      if (!existsSync(full)) {
        throw new Error(`缺少 ${spec.id} 原生资产 ${file}（查找路径: ${full}）`);
      }
    }
  }

  const workTmp = mkdtempSync(join(tmpdir(), "magpie-offline-"));
  const tarTempDir = keepTarballs ? resolvedOutDir : join(workTmp, "tarballs");
  mkdirSync(tarTempDir, { recursive: true });

  try {
    const nestTgz = packNpmTarball(join(root, "plugins/magpie-nest"), tarTempDir);
    const hudTgz = packNpmTarball(join(root, "plugins/magpie-hud"), tarTempDir);
    const hudDeps = resolveProdDepDirs(join(root, "plugins/magpie-hud"), root);

    const bundles = [];
    let verifiedFirst = false;

    for (const spec of specs) {
      const bundleName = `magpie-plugin-pack-v${resolvedVer}-${spec.id}`;
      const stageDir = join(workTmp, bundleName);
      const nestTarget = join(stageDir, "plugins/magpie-nest");
      const hudTarget = join(stageDir, "plugins/magpie-hud");

      mkdirSync(join(stageDir, "plugins"), { recursive: true });

      for (const rootFile of ["package.json", "README.md", "README.en.md", "LICENSE", "install.ps1", "uninstall.ps1", "install.sh", "uninstall.sh"]) {
        const src = join(root, rootFile);
        if (!existsSync(src)) continue;
        const dst = join(stageDir, rootFile);
        cpSync(src, dst);
        if (rootFile.endsWith(".sh") && process.platform !== "win32") {
          try { chmodSync(dst, 0o755); } catch { /* ignore */ }
        }
      }
      const scriptsDstDir = join(stageDir, "scripts");
      mkdirSync(scriptsDstDir, { recursive: true });
      for (const scriptFile of ["magpie-pack.mjs", "cli-ui.mjs"]) {
        const src = join(root, "scripts", scriptFile);
        if (existsSync(src)) cpSync(src, join(scriptsDstDir, scriptFile));
      }
      writeFileSync(join(stageDir, "OFFLINE-README.txt"), buildOfflineReadme(resolvedVer, spec), "utf8");

      const tmpExtractNest = join(workTmp, `_ex_nest_${spec.id}`);
      const tmpExtractHud = join(workTmp, `_ex_hud_${spec.id}`);
      cpSync(extractTarballClean(nestTgz, tmpExtractNest), nestTarget, { recursive: true });
      cpSync(extractTarballClean(hudTgz, tmpExtractHud), hudTarget, { recursive: true });

      // 写入预装 prod 依赖（fzstd 等），确保脱离外网与父级 node_modules 也能运行
      if (hudDeps.size > 0) {
        const nmDir = join(hudTarget, "node_modules");
        mkdirSync(nmDir, { recursive: true });
        for (const [depName, depSrc] of hudDeps.entries()) {
          const dst = join(nmDir, depName);
          mkdirSync(dirname(dst), { recursive: true });
          cpSync(depSrc, dst, { recursive: true, dereference: true });
        }
      }

      // 注入当前平台对应的 Rust 原生桌面二进制
      const rustDstDir = join(hudTarget, "desktop-rust");
      mkdirSync(rustDstDir, { recursive: true });
      for (const file of [spec.binName, ...spec.extras]) {
        const dst = join(rustDstDir, file);
        cpSync(join(resolvedBinDir, file), dst);
        if (!file.endsWith(".exe") && !file.endsWith(".dll") && process.platform !== "win32") {
          try { chmodSync(dst, 0o755); } catch { /* ignore */ }
        }
      }

      if (!verifiedFirst) {
        verifyBundledOfflineInstall(stageDir, spec);
        verifiedFirst = true;
      }

      const ext = spec.format === "zip" ? "zip" : "tar.gz";
      const archiveName = `${bundleName}.${ext}`;
      const archivePath = join(resolvedOutDir, archiveName);
      createArchive(workTmp, bundleName, archivePath, spec.format);
      bundles.push({
        id: spec.id,
        file: archiveName,
        path: archivePath,
        size: statSync(archivePath).size,
      });
    }

    const sums = writeSha256Sums(resolvedOutDir);
    return {
      ok: true,
      version: resolvedVer,
      outDir: resolvedOutDir,
      tarballs: keepTarballs ? [nestTgz, hudTgz] : [],
      bundles,
      sums,
    };
  } finally {
    rmSync(workTmp, { recursive: true, force: true });
  }
}

function main() {
  const opts = parseOfflineArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(`
用法: node scripts/pack-offline.mjs [选项]
  --version <ver>        发行版本号 (默认读取根 package.json)
  --binaries-dir <dir>   5 平台 Rust 原生产物所在目录
  --out-dir <dir>        离线整包、.tgz 与 SHA256SUMS.txt 输出目录
  --platforms <csv>      目标平台子集 (默认全部: ${Object.keys(OFFLINE_PLATFORMS).join(",")})
  --skip-tarballs        不在输出目录保留单独 .tgz 包
`.trim());
    return;
  }
  packOfflineBundles({
    version: opts.version || undefined,
    binariesDir: opts.binariesDir || undefined,
    outDir: opts.outDir || undefined,
    platforms: opts.platforms,
    keepTarballs: !opts.skipTarballs,
  }).then((res) => {
    for (const b of res.bundles) {
      console.log(`✓ [Offline] ${b.file} (${Math.round(b.size / 1024)} KB)`);
    }
    console.log(`✓ [SHA256SUMS] ${res.sums.path} (${res.sums.entries.length} 条校验记录)`);
  }).catch((err) => {
    console.error("✗ 离线打包失败:", err?.message || err);
    process.exit(1);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
