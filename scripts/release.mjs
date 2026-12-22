/**
 * 鹊巢 / 鹊楼 双轨解耦发版脚本：
 *   - npm 轨：本地直接验证单测 + 轻量打包（~250 KB）+ 交互授权发布到 npmjs（10 秒完成）；
 *   - Rust 轨：推送 main + `hud-v<ver>` 标签触发 GitHub Actions 云端并行编译 4 平台 Rust + 生成 SHA256SUMS.txt 发布至 GitHub Releases；
 *   - 运行时由 magpie-hud 按 OS/Arch 自动按需拉取并校验 SHA-256 存入版本化缓存目录。
 *
 * 用法:
 *   node scripts/release.mjs [选项]
 *
 * 模式 (--mode):
 *   split      (默认) 本地打包发布 npm + 推送 main & `hud-v<ver>` 标签触发 GitHub 云端编发 Rust 与 4 平台离线包（别名: ci）
 *   github     纯 GitHub 离线分发（不发 npm）：推送 main & `hud-v<ver>` 标签由 GitHub 云端产出 4 平台离线整包 + .tgz + 二进制（别名: github-only, rust-only）
 *   npm-only   仅在本地打包并发布 npm，不推送 Git / 不打标签（别名: local）
 *   pack       仅校验、测试并打包到 dist/，不推 Git、不发 npm
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = resolve(HERE, "..");
export const DEFAULT_REGISTRY = "https://registry.npmjs.org/";
export const GITHUB_REPO = "hongmaple0820/magpie-plugin-pack";
export const REQUIRED_RELEASE_ASSETS = Object.freeze([
  "magpie-hud-native.exe",
  "WebView2Loader.dll",
  "magpie-hud-native-darwin-arm64",
  "magpie-hud-native-darwin-x64",
  "magpie-hud-native-linux-x64",
  "magpie-hud-native-linux-arm64",
]);

const MODE_ALIAS = {
  split: "split",
  ci: "split",
  github: "github",
  "github-only": "github",
  "rust-only": "github",
  "npm-only": "npm-only",
  local: "npm-only",
  pack: "pack",
};

export function parseArgs(argv = []) {
  const opts = {
    mode: "split",
    target: "all",
    version: "",
    dryRun: false,
    buildRust: false,
    skipRust: false,
    skipTests: false,
    skipGit: false,
    waitCi: null,
    verifyRelease: true,
    allowDirty: false,
    keepDist: false,
    otp: "",
    registry: DEFAULT_REGISTRY,
    help: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const nextVal = () => {
      if (i + 1 >= argv.length) throw new Error(`参数 ${a} 缺少取值`);
      return argv[++i];
    };
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "--mode") opts.mode = nextVal();
    else if (a.startsWith("--mode=")) opts.mode = a.slice(7);
    else if (a === "--target") opts.target = nextVal();
    else if (a.startsWith("--target=")) opts.target = a.slice(9);
    else if (a === "--version") opts.version = nextVal();
    else if (a.startsWith("--version=")) opts.version = a.slice(10);
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--build-rust") opts.buildRust = true;
    else if (a === "--skip-rust") opts.skipRust = true;
    else if (a === "--skip-tests") opts.skipTests = true;
    else if (a === "--skip-git") opts.skipGit = true;
    else if (a === "--wait-ci") opts.waitCi = true;
    else if (a === "--no-wait-ci") opts.waitCi = false;
    else if (a === "--skip-release-verify") opts.verifyRelease = false;
    else if (a === "--allow-dirty") opts.allowDirty = true;
    else if (a === "--keep-dist") opts.keepDist = true;
    else if (a === "--otp") opts.otp = nextVal();
    else if (a.startsWith("--otp=")) opts.otp = a.slice(6);
    else if (a === "--registry") opts.registry = nextVal();
    else if (a.startsWith("--registry=")) opts.registry = a.slice(11);
    else throw new Error(`未知参数: ${a}`);
  }

  const canonicalMode = MODE_ALIAS[opts.mode];
  if (!canonicalMode) {
    throw new Error(`--mode 仅支持 split | github | npm-only | pack（兼容 ci | local | rust-only），收到: ${opts.mode}`);
  }
  opts.mode = canonicalMode;
  if (opts.waitCi === null) {
    opts.waitCi = opts.mode === "split" || opts.mode === "github";
  }

  if (!["all", "hud", "nest"].includes(opts.target)) {
    throw new Error(`--target 仅支持 all | hud | nest，收到: ${opts.target}`);
  }
  if (opts.version && !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(opts.version.replace(/^v/i, ""))) {
    throw new Error(`版本号不合法（需 semver 如 0.3.1）: ${opts.version}`);
  }
  opts.version = opts.version.replace(/^v/i, "");
  return opts;
}

export function readRepoVersions(root = REPO_ROOT) {
  const readJson = (rel) => JSON.parse(readFileSync(join(root, rel), "utf8"));
  const rootPkg = readJson("package.json");
  const hudPkg = readJson("plugins/magpie-hud/package.json");
  const nestPkg = readJson("plugins/magpie-nest/package.json");
  const cargoToml = readFileSync(join(root, "plugins/magpie-hud/desktop-rust/Cargo.toml"), "utf8");
  const m = /^version\s*=\s*"([^"]+)"/m.exec(cargoToml);
  return {
    root: rootPkg.version,
    hud: hudPkg.version,
    nest: nestPkg.version,
    rust: m ? m[1] : null,
  };
}

export function validateVersionSync(versions, target = "all") {
  const vals = new Set([versions.root]);
  if (target === "all" || target === "hud") {
    vals.add(versions.hud);
    if (versions.rust) vals.add(versions.rust);
  }
  if (target === "all" || target === "nest") {
    vals.add(versions.nest);
  }
  return { ok: vals.size === 1, versions };
}

export function syncRepoVersions(newVersion, root = REPO_ROOT) {
  for (const rel of ["package.json", "plugins/magpie-hud/package.json", "plugins/magpie-nest/package.json"]) {
    const file = join(root, rel);
    const data = JSON.parse(readFileSync(file, "utf8"));
    data.version = newVersion;
    writeFileSync(file, JSON.stringify(data, null, 2) + "\n", "utf8");
  }
  const cargoPath = join(root, "plugins/magpie-hud/desktop-rust/Cargo.toml");
  const cargo = readFileSync(cargoPath, "utf8");
  const nextCargo = cargo.replace(/^(version\s*=\s*)"[^"]+"/m, `$1"${newVersion}"`);
  writeFileSync(cargoPath, nextCargo, "utf8");
  return readRepoVersions(root);
}

/**
 * 校验轻量 npm tarball：包含核心入口文件，体积 < 1 MB，且不包含任何大型预编译二进制。
 */
export function inspectLightweightHudTarball(entries = [], sizeBytes = 0) {
  const set = new Set(entries.map((s) => s.trim()).filter(Boolean));
  const heavy = [...set].filter((n) => /\.(exe|dll)$/.test(n) || /\/magpie-hud-native(?:-[a-z0-9-]+)?$/.test(n));
  const hasEntry = set.has("package/index.mjs") && set.has("package/lib/desktop.mjs");
  const sizeOk = sizeBytes > 0 && sizeBytes < 1024 * 1024;
  return {
    ok: hasEntry && heavy.length === 0 && (sizeBytes === 0 || sizeOk),
    hasEntry,
    heavy,
    sizeOk,
  };
}

function listTarEntries(tgzPath) {
  const dir = dirname(tgzPath);
  const name = basename(tgzPath);
  const raw = execFileSync("tar", ["-tzf", name], {
    cwd: dir,
    encoding: "utf8",
  });
  return raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

function runCmd(cmd, args, { cwd = REPO_ROOT, env = process.env, inherit = true, shell = false, allowFail = false } = {}) {
  const res = spawnSync(cmd, args, {
    cwd,
    env,
    stdio: inherit ? "inherit" : "pipe",
    encoding: "utf8",
    shell,
    windowsHide: !inherit,
  });
  if (res.status !== 0 && !allowFail) {
    const detail = res.stderr ? `\n${String(res.stderr).trim()}` : "";
    throw new Error(`命令执行失败: ${cmd} ${args.join(" ")} (exit=${res.status})${detail}`);
  }
  return res;
}

function npmCmd(args, opts = {}) {
  if (process.platform === "win32") {
    const comspec = process.env.ComSpec || "cmd.exe";
    return runCmd(comspec, ["/d", "/s", "/c", "npm", ...args], { ...opts, shell: false });
  }
  return runCmd("npm", args, { ...opts, shell: false });
}

function stopRepoHudProcess(root = REPO_ROOT) {
  if (process.platform !== "win32") return;
  const targets = [
    join(root, "plugins/magpie-hud/desktop-rust/magpie-hud-native.exe").toLowerCase().replace(/'/g, "''"),
    join(root, "plugins/magpie-hud/desktop-native/magpie-hud-native.exe").toLowerCase().replace(/'/g, "''"),
  ];
  const ps = [
    `$targets = @('${targets.join("','")}')`,
    `$procs = Get-CimInstance Win32_Process -Filter "Name LIKE 'magpie-hud-native%.exe'" -ErrorAction SilentlyContinue`,
    "foreach ($p in $procs) { $ep = [string]$p.ExecutablePath; if ($ep -and ($targets -contains $ep.ToLowerInvariant())) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue } }",
  ].join("; ");
  runCmd("powershell", ["-NoProfile", "-NonInteractive", "-Command", ps], { inherit: false, allowFail: true });
}

function rustEnvWithToolchain(baseEnv = process.env) {
  if (process.platform !== "win32") return baseEnv;
  const home = homedir();
  const extra = [
    join(home, ".cargo", "bin"),
    join(home, ".rustup", "toolchains", "stable-x86_64-pc-windows-gnu", "lib", "rustlib", "x86_64-pc-windows-gnu", "bin", "self-contained"),
  ].filter((p) => existsSync(p));
  if (!extra.length) return baseEnv;
  return { ...baseEnv, PATH: `${extra.join(";")};${baseEnv.PATH || baseEnv.Path || ""}` };
}

function buildLocalRustOptional(root = REPO_ROOT) {
  const rustDir = join(root, "plugins/magpie-hud/desktop-rust");
  const env = rustEnvWithToolchain(process.env);
  console.log("\n==> [Rust] 本机运行 cargo test & release 构建...");
  runCmd("cargo", ["test"], { cwd: rustDir, env });
  runCmd("cargo", ["build", "--release"], { cwd: rustDir, env });

  if (process.platform === "win32") {
    const built = join(rustDir, "target", "release", "magpie-hud-native.exe");
    const staged = join(rustDir, "magpie-hud-native.exe");
    stopRepoHudProcess(root);
    runCmd("powershell", ["-NoProfile", "-Command", `Start-Sleep -Milliseconds 250; Copy-Item -Force '${built.replace(/'/g, "''")}' '${staged.replace(/'/g, "''")}'`], { inherit: false });
    console.log("==> [Rust] 运行 --selftest-chrome 无边框自检...");
    runCmd(staged, ["--selftest-chrome"], { cwd: rustDir, env });
  }
}

function runTestSuites(root = REPO_ROOT, target = "all") {
  const env = { ...process.env, MAGPIE_HUD_INTEL_OFFLINE: "1", MAGPIE_HUD_OFFLINE: "1" };
  console.log("\n==> [Test] 运行插件全量单元测试...");
  npmCmd(["test"], { cwd: root, env });
  if (target === "all" || target === "nest") {
    console.log("\n==> [Smoke] 运行 magpie-nest 27 渠道离线巡检...");
    npmCmd(["run", "smoke:nest"], { cwd: root, env });
  }
  if (target === "all" || target === "hud") {
    console.log("\n==> [Check] 运行 magpie-hud 诚实性与轻量打包检查...");
    npmCmd(["--workspace=plugins/magpie-hud", "run", "check"], { cwd: root, env });
  }
}

function packWorkspace(pluginSubdir, distDir) {
  mkdirSync(distDir, { recursive: true });
  const res = npmCmd(["pack", "--json", "--pack-destination", distDir], { cwd: pluginSubdir, inherit: false });
  const info = JSON.parse(res.stdout || "[]")[0];
  if (!info?.filename) throw new Error(`npm pack 未返回 tarball 文件名: ${pluginSubdir}`);
  return { path: join(distDir, info.filename), size: info.size || 0 };
}

function ensureNpmAuth(registry) {
  console.log(`\n==> [npm] 检查 ${registry} 登录态（强制绕开本地只读镜像）...`);
  const check = npmCmd(["whoami", `--registry=${registry}`], { inherit: false, allowFail: true });
  if (check.status === 0 && check.stdout?.trim()) {
    console.log(`✓ 已授权 npm 账号: ${check.stdout.trim()}`);
    return check.stdout.trim();
  }
  console.log("当前未登录 npmjs，即将打开浏览器 Web 授权登录（只需在浏览器点确认）：");
  npmCmd(["login", "--auth-type=web", `--registry=${registry}`], { inherit: true });
  const verify = npmCmd(["whoami", `--registry=${registry}`], { inherit: false });
  const user = String(verify.stdout || "").trim();
  console.log(`✓ npm 授权成功: ${user}`);
  return user;
}

async function isAlreadyOnNpm(pkgName, version, registry) {
  try {
    const base = registry.replace(/\/+$/, "");
    const res = await fetch(`${base}/${encodeURIComponent(pkgName)}/${encodeURIComponent(version)}`);
    return res.status === 200;
  } catch {
    return false;
  }
}

async function publishTarball(pkgName, version, tgzPath, opts) {
  if (await isAlreadyOnNpm(pkgName, version, opts.registry)) {
    console.log(`- 跳过 ${pkgName}@${version}：npmjs 上已存在该版本`);
    return { published: false, skipped: true };
  }
  const args = ["publish", tgzPath, "--access", "public", `--registry=${opts.registry}`];
  if (opts.otp) args.push(`--otp=${opts.otp}`);
  if (opts.dryRun) {
    console.log(`[dry-run] 将执行: npm ${args.join(" ")}`);
    return { published: false, dryRun: true };
  }
  if (!opts.otp && process.stdin.isTTY && process.stdout.isTTY) {
    console.log("提示：若账号开启了两步验证，终端弹出 npm 授权地址后按一次回车，在浏览器中点确认即可自动完成发布。");
  }
  console.log(`==> [npm] 发布 ${pkgName}@${version} (${basename(tgzPath)})...`);
  try {
    npmCmd(args, { inherit: true });
  } catch (err) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new Error(
        `${err.message}\n提示：检测到当前处于非交互终端，npm 2FA 无法弹出浏览器确认。请在本机终端运行 .\\release.cmd / .\\release.ps1 完成浏览器一键授权，或传入 --otp <6位验证码>。`,
      );
    }
    throw err;
  }
  console.log(`✓ 已发布 https://www.npmjs.com/package/${pkgName}`);
  return { published: true };
}

export async function verifyGithubReleaseAssets(
  tag,
  { fetchFn = fetch, requiredAssets = REQUIRED_RELEASE_ASSETS, retries = 1, retryDelayMs = 0 } = {},
) {
  const sumUrl = `https://github.com/${GITHUB_REPO}/releases/download/${encodeURIComponent(tag)}/SHA256SUMS.txt`;
  const attempts = Math.max(1, retries);
  let lastError = "fetch failed";

  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetchFn(sumUrl, {
        headers: { "user-agent": "magpie-release-verifier/1.0" },
        redirect: "follow",
      });
      if (res.ok) {
        const text = await res.text();
        const foundSet = new Set();
        for (const rawLine of String(text).split(/\r?\n/)) {
          const line = rawLine.trim();
          if (!line || line.startsWith("#")) continue;
          const m = /^[a-fA-F0-9]{64}\s+\*?(.+)$/.exec(line);
          if (!m) continue;
          foundSet.add(basename(m[1].trim()));
        }
        const missing = requiredAssets.filter((name) => !foundSet.has(name));
        return {
          ok: missing.length === 0,
          missing,
          found: [...foundSet],
          ...(missing.length ? { error: `Release ${tag} 缺少必需资产: ${missing.join(", ")}` } : {}),
        };
      }
      lastError = `HTTP ${res.status} (${sumUrl})`;
    } catch (err) {
      lastError = String(err?.message ?? err);
    }
    if (i + 1 < attempts && retryDelayMs > 0) {
      await new Promise((r) => setTimeout(r, retryDelayMs));
    }
  }

  return { ok: false, missing: [...requiredAssets], found: [], error: lastError };
}

async function triggerGithubRustBuild(tag, { waitCi, verifyRelease, dryRun, mode }, root = REPO_ROOT) {
  const tagExists = runCmd("git", ["rev-parse", "--verify", "--quiet", `refs/tags/${tag}`], {
    cwd: root,
    inherit: false,
    allowFail: true,
  }).status === 0;

  if (dryRun) {
    console.log(`[dry-run] 将先执行 git push origin main${tagExists ? "" : ` && git tag ${tag}`} && git push origin ${tag}`);
    console.log(`[dry-run] GitHub Actions 将在云端编发 5 平台架构（Windows x64/ARM64、macOS arm64/x64、Linux x64/arm64）Rust + SHA256SUMS.txt 至 Release ${tag}`);
    if (waitCi) {
      console.log(`[dry-run] 将等待 CI 全部绿灯${verifyRelease ? "并校验 SHA256SUMS.txt 含全部必需资产" : ""}，${mode === "split" ? "确认后再发布 npm" : "然后结束"}`);
    }
    return;
  }

  console.log(`\n==> [GitHub Rust 轨] 推送 main 与标签 ${tag} 触发云端 5 平台架构（Windows / macOS / Linux）Rust 编译...`);
  runCmd("git", ["push", "origin", "main"], { cwd: root });
  if (!tagExists) runCmd("git", ["tag", tag], { cwd: root });
  runCmd("git", ["push", "origin", tag], { cwd: root });
  console.log(`✓ 已触发 GitHub Actions 工作流: https://github.com/${GITHUB_REPO}/actions/workflows/hud-native.yml`);
  console.log(`  Release 产物地址: https://github.com/${GITHUB_REPO}/releases/tag/${tag}`);

  if (!waitCi) {
    console.log("  提示：已传 --no-wait-ci；请确认上方 Actions 工作流全部绿灯后再对外公告。如个别 runner 被取消，可执行 gh run rerun <run-id> --failed 重跑。");
    return;
  }

  const ghCheck = runCmd("gh", ["--version"], { inherit: false, allowFail: true });
  if (ghCheck.status !== 0) {
    if (mode === "split") {
      throw new Error(
        "未检测到 gh CLI，split 模式拒绝在未确认云端 Release 就绪前盲发 npm。\n" +
          "请先安装 GitHub CLI (gh)，或改用两步发版：\n" +
          "  1) 先确认 GitHub Actions 绿灯与 Release 资产齐全；\n" +
          "  2) 再运行 node scripts/release.mjs --mode npm-only（若明确要跳过等待可加 --no-wait-ci）。",
      );
    }
    console.log("  未安装 gh CLI，跳过等待；可在上方 GitHub Actions 链接查看实时编译进度。");
    return;
  }

  await new Promise((r) => setTimeout(r, 3000));
  const listRes = runCmd(
    "gh",
    ["run", "list", "--workflow=hud-native.yml", "--limit=5", "--json", "databaseId,headBranch,url"],
    { inherit: false, allowFail: true },
  );
  if (listRes.status !== 0 || !listRes.stdout) {
    throw new Error(`无法查询 ${tag} 的 GitHub Actions 运行记录，已中止以避免 npm 领先于 Release。`);
  }
  const runs = JSON.parse(listRes.stdout);
  const match = runs.find((r) => r.headBranch === tag) || runs[0];
  if (!match?.databaseId) {
    throw new Error(`未找到标签 ${tag} 对应的 hud-native.yml 运行记录，已中止。`);
  }

  console.log(`==> [CI] 等待云端构建完成 (#${match.databaseId}): ${match.url}`);
  runCmd("gh", ["run", "watch", String(match.databaseId), "--exit-status"]);

  if (verifyRelease) {
    console.log(`==> [Verify] 核验 GitHub Release ${tag} 的 SHA256SUMS.txt 与 5 平台资产...`);
    const check = await verifyGithubReleaseAssets(tag, { retries: 3, retryDelayMs: 3000 });
    if (!check.ok) {
      throw new Error(`Release ${tag} 资产核验未通过：${check.error || check.missing.join(", ")}（已阻止发布 npm）`);
    }
    console.log(`✓ Release ${tag} 资产校验通过（${REQUIRED_RELEASE_ASSETS.length} 项核心二进制均在 SHA256SUMS.txt 中）`);
  }
}

function printHelp() {
  console.log(`
鹊巢 / 鹊楼 双轨发版与纯 GitHub 离线分发工具（先云端出 Release 并核验资产，再发 npm）

用法:
  node scripts/release.mjs [选项]
  .\\release.ps1 [-Mode split|github|npm-only|pack] [-Target all|hud|nest] [-Version x.y.z] [-DryRun]
  或直接双击 .\\release.cmd

模式 (--mode):
  split      (默认) 先推 main & hud-v<ver> 等 GitHub 云端编发 5 平台 Rust 并核验 Release 资产齐全，再发轻量 npm
  github     纯 GitHub 离线分发（不发 npm）：推 main & hud-v<ver> 标签交 GitHub 产出 5 平台离线整包 + .tgz + 二进制
  npm-only   仅本地打包并发布 npm（浏览器授权），不推 Git 标签
  pack       仅做测试校验与本地打包到 dist/，不推 Git、不发 npm

常用选项:
  --target all|hud|nest   发布范围 (默认 all)
  --version <x.y.z>       同步所有 package.json 与 Cargo.toml 版本并刷新 lockfile
  --build-rust            在本地额外编验 Windows Rust（默认跳过，Rust 交由 GitHub 云端编译）
  --wait-ci               等待 GitHub Actions 完成（split / github 模式默认开启）
  --no-wait-ci            不等待 CI 直接继续（不推荐；可能出现 npm 领先于 Release 的 404 窗口）
  --skip-release-verify   跳过下载 SHA256SUMS.txt 核验 5 平台资产
  --dry-run               完整演练（不执行 git push / git tag / npm publish）
  --skip-tests            跳过单元测试与打包检查
  --skip-git              split 模式下跳过 git push / 打标签
  --allow-dirty           允许有未提交改动
  --keep-dist             保留临时 dist/ 构建目录（默认在发布完成后自动清理）
  --otp <code6>           npm 2FA 验证码（非交互终端备用；本机终端留空可跳转浏览器授权）
  --registry <url>        发布仓库 (默认 ${DEFAULT_REGISTRY})
`.trim());
}

export async function runRelease(argv = process.argv.slice(2), root = REPO_ROOT) {
  const opts = parseArgs(argv);
  if (opts.help) {
    printHelp();
    return { ok: true, help: true };
  }

  let versions = readRepoVersions(root);
  if (opts.version) {
    console.log(`==> [Version] 同步版本至 ${opts.version}...`);
    versions = syncRepoVersions(opts.version, root);
    if (!opts.dryRun) {
      npmCmd(["install", "--package-lock-only", "--no-audit", "--no-fund"], { cwd: root });
    }
  }

  const syncCheck = validateVersionSync(versions, opts.target);
  if (!syncCheck.ok) {
    throw new Error(
      `版本号不一致：root=${versions.root}, hud=${versions.hud}, rust=${versions.rust}, nest=${versions.nest}。请先统一版本或传 --version <x.y.z>`,
    );
  }
  const version = opts.target === "nest" ? versions.nest : versions.hud;
  console.log(`=== 准备发版 [${opts.mode}] target=${opts.target} version=${version}${opts.dryRun ? " (DRY-RUN)" : ""} ===`);

  if (opts.mode !== "pack" && !opts.allowDirty && !opts.skipGit && !opts.dryRun) {
    const st = runCmd("git", ["status", "--porcelain"], { cwd: root, inherit: false });
    const dirty = String(st.stdout || "").trim();
    if (dirty) {
      // 必须把「哪些文件」说出来：只说「有未提交改动」的话，用户根本不知道该处理什么
      // （2026-12-06 现场卡住的就是一个被测 HUD 写下的运行期标记 .magpie-hud-native.exe.failed）。
      const lines = dirty.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      const shown = lines.slice(0, 12).map((l) => `  ${l}`);
      if (lines.length > 12) shown.push(`  … 另有 ${lines.length - 12} 个`);
      throw new Error(
        `当前工作区有未提交改动，请先 git commit（或传 --allow-dirty / 使用 --mode pack）：\n${shown.join("\n")}\n` +
          "提示：以 ?? 开头的多为运行期产物（如 .<bin>.failed / dist/），确认后可删掉或加进 .gitignore。",
      );
    }
  }

  // 可选：显式传 --build-rust 时才在本地编 Windows Rust；默认直接交由 GitHub Actions 云端编 4 平台
  if (opts.buildRust && !opts.skipRust && (opts.target === "all" || opts.target === "hud")) {
    buildLocalRustOptional(root);
  }

  // 运行全部测试与轻量打包契约检查
  if (!opts.skipTests) {
    runTestSuites(root, opts.target);
  }

  const distDir = join(root, "dist");
  const tarballs = {};

  // 先在本地打轻量包并校验包体（先失败早退出，尚未碰远端 Git 与 npm）
  if (opts.mode !== "github") {
    mkdirSync(distDir, { recursive: true });
    if (opts.target === "all" || opts.target === "nest") {
      tarballs.nest = packWorkspace(join(root, "plugins/magpie-nest"), distDir);
      console.log(`✓ 已打包 magpie-nest -> ${tarballs.nest.path} (${Math.round(tarballs.nest.size / 1024)} KB)`);
    }
    if (opts.target === "all" || opts.target === "hud") {
      tarballs.hud = packWorkspace(join(root, "plugins/magpie-hud"), distDir);
      const check = inspectLightweightHudTarball(listTarEntries(tarballs.hud.path), tarballs.hud.size);
      console.log(`✓ 已打包轻量 magpie-hud -> ${tarballs.hud.path} (${Math.round(tarballs.hud.size / 1024)} KB)`);
      if (!check.ok) {
        throw new Error(`轻量包校验失败：heavy=${check.heavy.join(",") || "none"}, hasEntry=${check.hasEntry}, sizeOk=${check.sizeOk}`);
      }
    }
  }

  // 第一步（先 GitHub Release）：推送 main + hud-v<ver> 并等待云端 5 平台资产全部就绪
  if ((opts.mode === "split" || opts.mode === "github") && !opts.skipGit && (opts.target === "all" || opts.target === "hud")) {
    await triggerGithubRustBuild(
      `hud-v${version}`,
      { waitCi: opts.waitCi, verifyRelease: opts.verifyRelease, dryRun: opts.dryRun, mode: opts.mode },
      root,
    );
  } else if ((opts.mode === "split" || opts.mode === "github") && opts.target === "nest" && !opts.skipGit && !opts.dryRun) {
    runCmd("git", ["push", "origin", "main"], { cwd: root });
  }

  // 第二步（再发 npm）：确认 GitHub Release 二进制与 SHA256SUMS.txt 就绪后再公布 npm 版本，彻底杜绝 404 窗口
  if (opts.mode !== "github" && opts.mode !== "pack") {
    if (!opts.dryRun) ensureNpmAuth(opts.registry);
    else console.log(`\n[dry-run] 发布时将强制使用 ${opts.registry} 并校验 npm 登录授权`);

    if (tarballs.nest) await publishTarball("magpie-nest", versions.nest, tarballs.nest.path, opts);
    if (tarballs.hud) await publishTarball("magpie-hud", versions.hud, tarballs.hud.path, opts);
    if (!opts.keepDist) {
      // 演练同样清理临时 dist/，避免把演练产物留在工作区造成脏工作区误判
      rmSync(distDir, { recursive: true, force: true });
    }
  }

  console.log("\n=== 发版流程完成 ===");
  return { ok: true, mode: opts.mode, target: opts.target, version, tarballs };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runRelease().catch((err) => {
    console.error("\n✗ 发版中断:", err?.message || err);
    process.exit(1);
  });
}
