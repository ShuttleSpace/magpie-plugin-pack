/**
 * R12 dual-deploy gate（零依赖）：校验 GitHub Pages + Cloudflare Pages 直接部署 + 自定义域名
 * 与 CI-First 发版防线（waitCi / Release SHA256SUMS.txt 核验 / Secrets 非跳过）的契约。
 * 供 scripts/site-check.mjs 调用，并由 scripts/dual-deploy-gate.test.mjs 做负向验证。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const REQUIRED_DUAL_DEPLOY_FILES = Object.freeze([
  "scripts/deploy-site.mjs",
  "scripts/deploy-site.test.mjs",
  "scripts/setup-secrets.mjs",
  "scripts/setup-secrets.test.mjs",
  "scripts/setup-secrets.cmd",
  "scripts/release-both.cmd",
  "deploy-site.ps1",
  "deploy-site.sh",
  "deploy-site.cmd",
  "release-and-deploy.ps1",
  "release-and-deploy.cmd",
]);

export const REQUIRED_PACKAGE_SCRIPTS = Object.freeze([
  "deploy:github",
  "deploy:cloudflare",
  "deploy:both",
  "deploy:dry",
  "secrets:dry",
]);

function includesAll(issues, label, text, needles) {
  for (const needle of needles) {
    if (!text.includes(needle)) issues.push(`${label} missing: ${needle}`);
  }
}

export function validateDualDeployTexts({
  deploySite,
  setupSecrets,
  cfWorkflow,
  releaseScript,
  releasePs1,
  pkg,
  pagesWorkflow,
}) {
  const issues = [];
  const texts = { deploySite, setupSecrets, cfWorkflow, releaseScript, releasePs1, pagesWorkflow };
  for (const [name, text] of Object.entries(texts)) {
    if (!text) issues.push(`dual-deploy missing: ${name}`);
  }

  if (deploySite) {
    includesAll(issues, "deploy-site.mjs", deploySite, [
      '"github-pages"',
      '"cloudflare"',
      '"both"',
      "--dry-run",
      "--domain",
      "--pages-domain",
      "CNAME",
      "detectCloudflareTool",
      "verifyHttps200",
      '"pages.yml"',
      '"cf"',
      '"wrangler"',
      '"pages", "domains"',
    ]);
  }

  if (setupSecrets) {
    includesAll(issues, "setup-secrets.mjs", setupSecrets, [
      "--dry-run",
      "CLOUDFLARE_API_TOKEN",
      "CLOUDFLARE_ACCOUNT_ID",
      "process.env.CLOUDFLARE_API_TOKEN",
      "permissions",
      "admin",
      "SealedBox",
      "PyNaCl",
      "git\", [\"credential\", \"fill\"]",
      "actions/secrets/public-key",
      "dispatches",
    ]);
  }

  if (cfWorkflow) {
    includesAll(issues, "deploy-cloudflare-pages.yml", cfWorkflow, [
      "wrangler-action@v3",
      "CLOUDFLARE_API_TOKEN",
      "CLOUDFLARE_ACCOUNT_ID",
      "::error::",
      "exit 1",
      "pages deploy docs --project-name=magpie-plugin-pack",
      "pages/projects",
      "production_branch",
      "pages/projects/magpie-plugin-pack/domains",
      "dns_records",
      "vars.CLOUDFLARE_PAGES_DOMAIN",
      "curl",
      "HTTP 200",
      "workflow_dispatch",
    ]);
    if (/continue-on-error:\s*true/.test(cfWorkflow)) {
      issues.push("deploy-cloudflare-pages.yml must not continue-on-error when Secrets are missing");
    }
  }

  if (releaseScript) {
    includesAll(issues, "release.mjs", releaseScript, [
      "waitCi",
      "--no-wait-ci",
      "--skip-release-verify",
      "verifyGithubReleaseAssets",
      "SHA256SUMS.txt",
      "REQUIRED_RELEASE_ASSETS",
      'opts.mode === "split" || opts.mode === "github"',
    ]);
    const triggerIdx = releaseScript.indexOf("await triggerGithubRustBuild(");
    const publishIdx = releaseScript.indexOf("await publishTarball(");
    if (triggerIdx === -1 || publishIdx === -1 || triggerIdx > publishIdx) {
      issues.push("release.mjs must trigger GitHub build + verify Release assets before npm publish");
    }
  }

  if (releasePs1) {
    includesAll(issues, "release.ps1", releasePs1, [
      "NoWaitCi",
      "SkipReleaseVerify",
      "--no-wait-ci",
      "--skip-release-verify",
      "scripts/release.mjs",
    ]);
  }

  if (pagesWorkflow) {
    includesAll(issues, "pages.yml", pagesWorkflow, ["npm run docs:sync", "npm run site:check", "deploy-pages"]);
  }

  if (pkg) {
    const scripts = pkg.scripts || {};
    for (const script of REQUIRED_PACKAGE_SCRIPTS) {
      if (!Object.prototype.hasOwnProperty.call(scripts, script)) {
        issues.push(`package.json missing script: ${script}`);
      }
    }
    if (scripts["deploy:both"] && !String(scripts["deploy:both"]).includes("--target both")) {
      issues.push("package.json deploy:both must pass --target both");
    }
    if (scripts["deploy:github"] && !String(scripts["deploy:github"]).includes("github-pages")) {
      issues.push("package.json deploy:github must target github-pages");
    }
    if (scripts["deploy:cloudflare"] && !String(scripts["deploy:cloudflare"]).includes("cloudflare")) {
      issues.push("package.json deploy:cloudflare must target cloudflare");
    }
    if (scripts["deploy:dry"] && !String(scripts["deploy:dry"]).includes("--dry-run")) {
      issues.push("package.json deploy:dry must pass --dry-run");
    }
    if (scripts["secrets:dry"] && !String(scripts["secrets:dry"]).includes("--dry-run")) {
      issues.push("package.json secrets:dry must pass --dry-run");
    }
  }

  return issues;
}

function readOrEmpty(root, rel) {
  const file = join(root, rel);
  return existsSync(file) ? readFileSync(file, "utf8") : "";
}

export function checkDualDeploy(root) {
  const pkgRaw = readOrEmpty(root, "package.json");
  let pkg = null;
  if (pkgRaw) {
    try {
      pkg = JSON.parse(pkgRaw);
    } catch {
      pkg = null;
    }
  }
  const issues = [];
  if (!pkg) issues.push("dual-deploy invalid: package.json missing or unparsable");
  issues.push(
    ...validateDualDeployTexts({
      deploySite: readOrEmpty(root, "scripts/deploy-site.mjs"),
      setupSecrets: readOrEmpty(root, "scripts/setup-secrets.mjs"),
      cfWorkflow: readOrEmpty(root, ".github/workflows/deploy-cloudflare-pages.yml"),
      releaseScript: readOrEmpty(root, "scripts/release.mjs"),
      releasePs1: readOrEmpty(root, "release.ps1"),
      pkg,
      pagesWorkflow: readOrEmpty(root, ".github/workflows/pages.yml"),
    }),
  );
  for (const rel of REQUIRED_DUAL_DEPLOY_FILES) {
    if (!existsSync(join(root, rel))) issues.push(`dual-deploy missing file: ${rel}`);
  }
  const wrappers = {
    "release-and-deploy.ps1": ["release.ps1", "deploy-site.ps1", "'both'"],
    "scripts/release-both.cmd": ["deploy-site.mjs", "--target both"],
    "deploy-site.ps1": ["scripts\\deploy-site.mjs", "-DryRun"],
    "deploy-site.sh": ["scripts/deploy-site.mjs"],
  };
  for (const [rel, needles] of Object.entries(wrappers)) {
    const text = readOrEmpty(root, rel);
    if (!text) continue;
    for (const needle of needles) {
      if (!text.includes(needle)) issues.push(`${rel} missing: ${needle}`);
    }
  }
  return issues;
}
