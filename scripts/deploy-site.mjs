#!/usr/bin/env node
/**
 * Magpie Plugin Pack 双托管站点部署（开源规范 R12 / v2.7）
 * - GitHub Pages：docs/ 零构建直出，默认触发 .github/workflows/pages.yml
 * - Cloudflare Pages：无 wrangler.* 配置时使用 cf CLI；有配置时才使用 wrangler
 * - 自定义域名：--domain 绑定 Cloudflare 主站；--pages-domain 写 GitHub Pages 镜像的 docs/CNAME
 * - --dry-run 只输出计划（零外部命令 / 零网络）；实发后对目标 URL 做 HTTPS 200 核验
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(HERE, "..");
export const GITHUB_REPO = "hongmaple0820/magpie-plugin-pack";
export const CLOUDFLARE_PROJECT = "magpie-plugin-pack";
const PAGES_WORKFLOW = "pages.yml";
const DOMAIN_PATTERN = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

function nextValue(argv, i, flag) {
  if (i + 1 >= argv.length || String(argv[i + 1]).startsWith("--")) {
    throw new Error(`参数 ${flag} 缺少取值`);
  }
  return String(argv[++i]).trim();
}

function validateDomain(value, flag) {
  const domain = String(value || "").trim().toLowerCase();
  if (!domain) return "";
  if (!DOMAIN_PATTERN.test(domain)) {
    throw new Error(`${flag} 需为纯域名（如 docs.example.com，不含协议 / 路径 / 端口）: ${value}`);
  }
  return domain;
}

export function parseArgs(argv) {
  const opts = {
    target: "github-pages",
    project: CLOUDFLARE_PROJECT,
    domain: "",
    pagesDomain: "",
    dir: path.join(REPO_ROOT, "docs"),
    verifyUrl: "",
    dryRun: false,
    json: false,
    skipVerify: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--skip-verify") opts.skipVerify = true;
    else if (a === "--target") opts.target = nextValue(argv, i++, a).toLowerCase();
    else if (a.startsWith("--target=")) opts.target = a.slice("--target=".length).trim().toLowerCase();
    else if (a === "--project") opts.project = nextValue(argv, i++, a);
    else if (a.startsWith("--project=")) opts.project = a.slice("--project=".length).trim();
    else if (a === "--domain") opts.domain = nextValue(argv, i++, a);
    else if (a.startsWith("--domain=")) opts.domain = a.slice("--domain=".length).trim();
    else if (a === "--pages-domain") opts.pagesDomain = nextValue(argv, i++, a);
    else if (a.startsWith("--pages-domain=")) opts.pagesDomain = a.slice("--pages-domain=".length).trim();
    else if (a === "--dir") opts.dir = path.resolve(REPO_ROOT, nextValue(argv, i++, a));
    else if (a.startsWith("--dir=")) opts.dir = path.resolve(REPO_ROOT, a.slice("--dir=".length).trim());
    else if (a === "--verify-url") opts.verifyUrl = nextValue(argv, i++, a);
    else if (a.startsWith("--verify-url=")) opts.verifyUrl = a.slice("--verify-url=".length).trim();
    else throw new Error(`未知参数: ${a}`);
  }
  if (!["github-pages", "cloudflare", "both"].includes(opts.target)) {
    throw new Error(`无效 --target "${opts.target}"，允许值: github-pages | cloudflare | both`);
  }
  if (!opts.project || /[^a-z0-9-]/i.test(opts.project)) {
    throw new Error(`无效 --project "${opts.project}"（只允许字母、数字与连字符）`);
  }
  opts.domain = validateDomain(opts.domain, "--domain");
  opts.pagesDomain = validateDomain(opts.pagesDomain, "--pages-domain");
  if (opts.verifyUrl && !/^https?:\/\//i.test(opts.verifyUrl)) {
    throw new Error(`--verify-url 需以 http(s):// 开头: ${opts.verifyUrl}`);
  }
  // 双端部署时 --domain 专指 Cloudflare 主站，Pages 镜像用 --pages-domain；同一域名不能同时绑两端。
  if (opts.target === "both" && opts.domain && opts.pagesDomain && opts.domain === opts.pagesDomain) {
    throw new Error("双端部署时 --domain（Cloudflare 主站）与 --pages-domain（GitHub Pages 镜像）不能是同一个域名");
  }
  return opts;
}

export function detectCloudflareTool(root = REPO_ROOT) {
  const wranglerFiles = ["wrangler.toml", "wrangler.jsonc", "wrangler.json"];
  return wranglerFiles.some((f) => fs.existsSync(path.join(root, f))) ? "wrangler" : "cf";
}

export function buildDeployPlan(opts, root = REPO_ROOT) {
  const relDir = path.relative(root, opts.dir) || ".";
  const index = path.join(opts.dir, "index.html");
  if (!fs.existsSync(index)) throw new Error(`发布目录缺少 index.html: ${index}`);

  const steps = [];
  const commands = [];
  const urls = [];
  const tools = [];
  const cloudflareTool = detectCloudflareTool(root);
  // 单独部署 GitHub Pages 时，--domain 即视为 Pages 自定义域名；双端时 --domain 专指 Cloudflare 主站。
  const pagesDomain = opts.pagesDomain || (opts.target === "github-pages" ? opts.domain : "");

  if (opts.target === "cloudflare" || opts.target === "both") {
    tools.push(cloudflareTool);
    const targetUrl = opts.verifyUrl || (opts.domain ? `https://${opts.domain}/` : `https://${opts.project}.pages.dev/`);
    urls.push(targetUrl);
    if (cloudflareTool === "cf") {
      steps.push(`[Cloudflare] 未检测到 Wrangler 配置，按规范选用 cf CLI 部署 ${relDir} -> ${opts.project}`);
      commands.push({ cmd: "cf", args: ["pages", "deploy", relDir, "--project-name", opts.project] });
      if (opts.domain) {
        steps.push(`[Cloudflare] 绑定自定义域名 ${opts.domain}（DNS CNAME Proxy On / SSL Full Strict）`);
        commands.push({ cmd: "cf", args: ["pages", "domains", "add", opts.project, opts.domain] });
      }
    } else {
      steps.push(`[Cloudflare] 检测到 Wrangler 配置，使用 npx wrangler pages deploy ${relDir} --project-name=${opts.project}`);
      commands.push({ cmd: "npx", args: ["wrangler", "pages", "deploy", relDir, "--project-name", opts.project] });
      if (opts.domain) {
        steps.push(`[Cloudflare] 绑定自定义域名 ${opts.domain}（DNS CNAME Proxy On / SSL Full Strict）`);
        commands.push({
          cmd: "npx",
          args: ["wrangler", "pages", "domain", "add", opts.domain, "--project-name", opts.project],
        });
      }
    }
    steps.push(`[Cloudflare] HTTPS 200 核验: ${targetUrl}`);
  }

  if (opts.target === "github-pages" || opts.target === "both") {
    tools.push("gh");
    const mirrorUrl = opts.verifyUrl || (pagesDomain ? `https://${pagesDomain}/` : `https://hongmaple0820.github.io/${opts.project}/`);
    urls.push(mirrorUrl);
    if (pagesDomain) steps.push(`[GitHub Pages] 写入 docs/CNAME: ${pagesDomain}（Enforce HTTPS）`);
    steps.push(`[GitHub Pages] 触发工作流 ${PAGES_WORKFLOW}（发布 ${relDir}/）`);
    steps.push(`[GitHub Pages] HTTPS 200 核验: ${mirrorUrl}`);
    commands.push({ cmd: "gh", args: ["workflow", "run", PAGES_WORKFLOW, "--repo", GITHUB_REPO] });
  }

  return {
    ok: true,
    target: opts.target,
    tool: tools.join("+"),
    project: opts.project,
    domain: opts.domain || null,
    pagesDomain: pagesDomain || null,
    dir: relDir,
    dryRun: opts.dryRun,
    steps,
    commands,
    urls,
  };
}

const WIN_CMD_UNSAFE_RE = /[\r\n\0&|<>^%!]/;

function findWindowsCommand(cmd, env, existsSync) {
  const hasExt = /\.[a-z0-9]+$/i.test(cmd);
  const pathRaw = env?.PATH || env?.Path || "";
  const pathDirs = pathRaw.split(";").map((d) => d.trim().replace(/^"|"$/g, "")).filter(Boolean);
  const rawExts = (env?.PATHEXT || ".COM;.EXE;.CMD;.BAT")
    .split(";")
    .map((e) => e.trim().toLowerCase())
    .filter((e) => [".com", ".exe", ".cmd", ".bat"].includes(e));
  const exts = rawExts.length ? rawExts : [".com", ".exe", ".cmd", ".bat"];

  if (cmd.includes("\\") || cmd.includes("/")) {
    if (existsSync(cmd)) return cmd;
    if (!hasExt) {
      for (const ext of exts) {
        const cand = `${cmd}${ext}`;
        if (existsSync(cand)) return cand;
      }
    }
    return null;
  }

  for (const dir of pathDirs) {
    if (hasExt) {
      const cand = path.win32.join(dir, cmd);
      if (existsSync(cand)) return cand;
    } else {
      for (const ext of exts) {
        const cand = path.win32.join(dir, `${cmd}${ext}`);
        if (existsSync(cand)) return cand;
      }
    }
  }
  return null;
}

function resolveNodeShimEntry(cmdPath, existsSync, readFileSync) {
  let content = "";
  try {
    content = readFileSync(cmdPath, "utf8");
  } catch {
    return null;
  }
  const baseDir = path.win32.dirname(cmdPath);

  // 标准 npm CLI .cmd shim: "%_prog%"  "%dp0%\node_modules\..." %*
  const npmShim = /"%_prog%"\s+"%dp0%\\([^"]+)"\s+%\*/i.exec(content);
  if (npmShim) {
    const entry = path.win32.join(baseDir, npmShim[1]);
    if (existsSync(entry)) return entry;
  }

  // Node.js 自带 npx.cmd / npm.cmd shim: SET "NPX_CLI_JS=%~dp0\node_modules\npm\bin\npx-cli.js"
  const cliVar = /SET\s+"(?:NPX_CLI_JS|NPM_CLI_JS)=%~dp0\\([^"]+)"/i.exec(content);
  if (cliVar) {
    const entry = path.win32.join(baseDir, cliVar[1]);
    if (existsSync(entry)) return entry;
  }

  return null;
}

export function resolveCommandInvocation(
  cmd,
  args = [],
  {
    platform = process.platform,
    env = process.env,
    existsSync = fs.existsSync,
    readFileSync = fs.readFileSync,
    nodeExecPath = process.execPath,
  } = {},
) {
  const safeArgs = Array.isArray(args) ? args.map(String) : [];
  if (platform !== "win32") {
    return { file: cmd, args: safeArgs };
  }

  const resolved = findWindowsCommand(cmd, env, existsSync);
  if (!resolved) {
    return { file: cmd, args: safeArgs };
  }

  if (/\.(cmd|bat)$/i.test(resolved)) {
    const nodeEntry = resolveNodeShimEntry(resolved, existsSync, readFileSync);
    if (nodeEntry) {
      return { file: nodeExecPath, args: [nodeEntry, ...safeArgs] };
    }
    for (const a of safeArgs) {
      if (WIN_CMD_UNSAFE_RE.test(a)) {
        throw new Error(`Windows 批处理参数包含不安全字符: ${a}`);
      }
    }
    const comspec = env?.ComSpec || env?.COMSPEC || "cmd.exe";
    return { file: comspec, args: ["/d", "/s", "/c", resolved, ...safeArgs] };
  }

  return { file: resolved, args: safeArgs };
}

function runCmd({ cmd, args }, execImpl = execFileSync) {
  const inv = resolveCommandInvocation(cmd, args);
  execImpl(inv.file, inv.args, { cwd: REPO_ROOT, stdio: "inherit", shell: false });
}

export async function verifyHttps200(url, fetchImpl = globalThis.fetch, attempts = 10, delayMs = 3000) {
  let lastStatus = 0;
  let lastError = "";
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetchImpl(url, { redirect: "follow" });
      lastStatus = res.status;
      if (res.ok) return { url, status: res.status, attempt: i };
    } catch (err) {
      lastError = String(err?.message ?? err);
    }
    if (i < attempts && delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
  }
  throw new Error(`站点核验失败 ${url}: HTTP ${lastStatus || "000"}${lastError ? ` (${lastError})` : ""}（重试 ${attempts} 次）`);
}

export async function runDeploy(argv = process.argv.slice(2), { root = REPO_ROOT, fetchImpl = globalThis.fetch } = {}) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(
      "用法: node scripts/deploy-site.mjs --target <github-pages|cloudflare|both> [--project magpie-plugin-pack] [--domain <fqdn>] [--pages-domain <fqdn>] [--dir docs] [--verify-url <url>] [--dry-run] [--json] [--skip-verify]",
    );
    return { ok: true, help: true };
  }

  const plan = buildDeployPlan(opts, root);
  if (!opts.dryRun) {
    if (plan.pagesDomain) fs.writeFileSync(path.join(opts.dir, "CNAME"), `${plan.pagesDomain}\n`, "utf8");
    for (const command of plan.commands) runCmd(command);
    if (!opts.skipVerify) {
      for (const url of plan.urls) {
        const check = await verifyHttps200(url, fetchImpl);
        plan.steps.push(`[verify] ${url} -> HTTP ${check.status} (attempt ${check.attempt})`);
      }
    }
  }

  const out = {
    ok: true,
    target: plan.target,
    tool: plan.tool,
    project: plan.project,
    domain: plan.domain,
    pagesDomain: plan.pagesDomain,
    dryRun: opts.dryRun,
    verified: !opts.dryRun && !opts.skipVerify,
    steps: plan.steps,
  };
  if (opts.json) {
    console.log(JSON.stringify(out, null, 2));
  } else {
    console.log(`\n=== Magpie Plugin Pack 双托管部署 (${plan.target}${opts.dryRun ? " dry-run" : ""}) · tool=${plan.tool} ===`);
    for (const s of plan.steps) console.log(`- ${s}`);
    console.log();
  }
  return out;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runDeploy().catch((err) => {
    console.error(`[deploy-site] ERROR: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
