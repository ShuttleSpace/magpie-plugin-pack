// 发布包检查（双轨解耦标准）：`npm pack` 出来的轻量包能不能直接跑，且不含几 MB 原生大二进制。
//
// 验证三件事：
//   1) `files` 白名单覆盖核心 JS/WebApp/Page/DSH，不包含废弃 `desktop/` 与预编译 `.exe` / `.dll`；
//   2) 打出的 `.tgz` 总大小 < 1 MB（真正轻量，桌面 Rust 二进制由 GitHub Actions 发往 Releases 按需下载）；
//   3) 解开 tarball、挂载 `fzstd` 后能独立 `import('./index.mjs')` 拿到插件入口函数，且
//      `import('./lib/desktop.mjs')` 导出 `ensureDesktopBinary` / `desktopAssetSpec`。
//
// 用法：node tools/check/packaging.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, existsSync, mkdirSync, symlinkSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(import.meta.url);
const problems = [];
const ok = (msg) => console.log("✓ " + msg);
const bad = (msg) => { problems.push(msg); console.error("✗ " + msg); };

// 1) files 白名单（轻量 npm 轨）
const pkg = JSON.parse(readFileSync(join(HERE, "package.json"), "utf8"));
const files = pkg.files ?? [];
for (const need of ["index.mjs", "lib", "webapp", "page", "dsh"]) {
  files.includes(need) ? ok(`files 含 ${need}`) : bad(`files 缺 ${need}`);
}
files.includes("desktop") ? bad("files 里还有已弃用的 wails 目录 desktop/") : ok("files 不含 desktop/");
const heavyEntries = files.filter((f) => /\.(exe|dll)$/.test(f) || /magpie-hud-native/.test(f));
heavyEntries.length
  ? bad(`npm 包不应再内嵌大型原生二进制（应交 GitHub Releases 按需下载）：${heavyEntries.join(", ")}`)
  : ok("files 已移除预编译原生二进制（双轨解耦）");

// 2) 真打一次包，看 tarball 体积与文件结构
const tmp = mkdtempSync(join(tmpdir(), "magpie-hud-pack-"));
try {
  // Windows 下通过 ComSpec 直接执行 npm，避免 execFileSync + shell:true 触发 Node 26 DEP0190 弃用警告
  const npmBin = process.platform === "win32" ? (process.env.ComSpec || "cmd.exe") : "npm";
  const npmArgs = process.platform === "win32"
    ? ["/d", "/s", "/c", "npm", "pack", "--json", "--pack-destination", tmp]
    : ["pack", "--json", "--pack-destination", tmp];
  const packed = JSON.parse(execFileSync(npmBin, npmArgs, {
    cwd: HERE, encoding: "utf8",
  }));
  const info = packed[0];
  const names = [...info.files.map((f) => f.path)];
  console.log(`tarball ${info.filename}：${info.entryCount} 个文件、${info.size} 字节`);

  info.size < 1024 * 1024
    ? ok(`npm 包体轻量（${Math.round(info.size / 1024)} KB < 1 MB）`)
    : bad(`npm 包体过大（${info.size} 字节 >= 1 MB）`);

  const prebuiltInTar = names.filter((n) => /\.(exe|dll)$/.test(n) || /\/magpie-hud-native(?:-darwin|-linux)?$/.test(n));
  prebuiltInTar.length
    ? bad(`tarball 不应包含预编译二进制：${prebuiltInTar.join(", ")}`)
    : ok("tarball 不含预编译桌面二进制（Rust 交由 GitHub Releases 分发）");

  // 3) 解开、独立加载（Windows 10/11 内置原生 tar.exe，无需 shell:true）
  execFileSync("tar", ["-xzf", info.filename, "-C", "."], { cwd: tmp, encoding: "utf8" });
  const root = join(tmp, readdirSync(tmp).find((n) => n.startsWith("package")) ?? "package");
  if (!existsSync(join(root, "index.mjs"))) {
    bad("解开后没有 index.mjs");
  } else {
    // 3a) 发布门禁：包内每个前端脚本都必须能通过语法解析。
    // v0.3.1 曾经把一个「同一作用域重复 const」的模块发上 npmjs，用户装完页面整片空白，
    // 而当时的检查只比对入口能否 import，抓不到这种语法错误。这里逐个 --check。
    const brokenScripts = [];
    const walkWebapp = (dir) => {
      for (const ent of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, ent.name);
        if (ent.isDirectory()) walkWebapp(p);
        else if (p.endsWith(".mjs") || p.endsWith(".js")) {
          try {
            execFileSync(process.execPath, ["--check", p], { encoding: "utf8", stdio: "pipe" });
          } catch (error) {
            brokenScripts.push(`${p.slice(root.length + 1)}: ${String(error.stderr || error.message).split("\n")[0]}`);
          }
        }
      }
    };
    if (existsSync(join(root, "webapp"))) walkWebapp(join(root, "webapp"));
    brokenScripts.length
      ? bad(`包内前端脚本有语法错误（用户会看到空白页）：${brokenScripts.join("; ")}`)
      : ok("包内前端脚本全部通过语法解析");

    // 3b) 页面不得使用根绝对资源路径：magpie web 反代到 /_magpie/... 时会 404
    const absoluteHits = [];
    for (const name of ["webapp/app.html", "webapp/hud.html", "webapp/pet.html"]) {
      const pagePath = join(root, name);
      if (!existsSync(pagePath)) continue;
      const html = readFileSync(pagePath, "utf8");
      for (const m of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) absoluteHits.push(`${name} → ${m[1]}`);
    }
    absoluteHits.length
      ? bad(`页面存在根绝对资源路径（反代后会 404）：${absoluteHits.join(", ")}`)
      : ok("页面资源路径均为相对路径（反代可用）");

    // 3c) 空白页兜底：app.html 必须带一个「普通脚本」的启动守卫，且它真的在包里。
    // 没有它的话，任何前端模块语法错误都会表现成「一片空白 + 零报错」，用户无从下手。
    const appHtmlPath = join(root, "webapp/app.html");
    if (existsSync(appHtmlPath)) {
      const html = readFileSync(appHtmlPath, "utf8");
      const hasGuard = /<script\s+src="boot-guard\.js"\s*><\/script>/.test(html);
      const hasFile = existsSync(join(root, "webapp/boot-guard.js"));
      hasGuard && hasFile
        ? ok("app.html 带启动守卫（空白页会给出可读提示）")
        : bad(`app.html 缺少启动守卫：引用=${hasGuard}，文件=${hasFile}`);
    }

    const deps = Object.keys(pkg.dependencies ?? {});
    let linked = 0;
    for (const dep of deps) {
      let src = null;
      try {
        let dir = dirname(require.resolve(dep));
        while (!existsSync(join(dir, "package.json")) && dirname(dir) !== dir) dir = dirname(dir);
        src = existsSync(join(dir, "package.json")) ? dir : null;
      } catch { /* 没装 */ }
      if (!src) continue;
      mkdirSync(join(root, "node_modules"), { recursive: true });
      symlinkSync(src, join(root, "node_modules", dep), "junction");
      linked += 1;
    }
    if (deps.length && !linked) {
      console.log(`（本机没装 ${deps.join(", ")}，独立加载这一步没验到）`);
    } else {
      const out = execFileSync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          "const m = await import('./index.mjs'); const d = await import('./lib/desktop.mjs'); process.stdout.write(JSON.stringify({ plugin: typeof m.MagpieHudPlugin, dl: typeof d.ensureDesktopBinary, spec: typeof d.desktopAssetSpec }));",
        ],
        { cwd: root, encoding: "utf8", env: { ...process.env, MAGPIE_HUD_DESKTOP: "0", MAGPIE_HUD_PAGE_PORT: "0", MAGPIE_HUD_OFFLINE: "1" } },
      ).trim();
      const parsed = JSON.parse(out);
      parsed.plugin === "function" && parsed.dl === "function" && parsed.spec === "function"
        ? ok("解开的包能独立 import，入口函数与桌面二进制下载器均完整可用")
        : bad(`入口或导出校验不对：${out}`);
    }
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (problems.length) {
  console.error(`\n${problems.length} 个问题`);
  process.exit(1);
}
console.log("\n发布包检查通过");
