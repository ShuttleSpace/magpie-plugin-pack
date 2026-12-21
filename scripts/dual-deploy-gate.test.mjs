import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  checkDualDeploy,
  checkSiteLinks,
  validateDualDeployTexts,
  validateSiteLinkTexts,
} from "./dual-deploy-gate.mjs";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

function baseTexts() {
  return {
    deploySite: read("scripts/deploy-site.mjs"),
    setupSecrets: read("scripts/setup-secrets.mjs"),
    cfWorkflow: read(".github/workflows/deploy-cloudflare-pages.yml"),
    releaseScript: read("scripts/release.mjs"),
    releasePs1: read("release.ps1"),
    pkg: JSON.parse(read("package.json")),
    pagesWorkflow: read(".github/workflows/pages.yml"),
  };
}

test("dual-deploy gate passes on current worktree", () => {
  assert.deepEqual(checkDualDeploy(ROOT), []);
});

test("site-links gate passes on current worktree", () => {
  assert.deepEqual(checkSiteLinks(ROOT), []);
});

test("site-links gate rejects missing footer entries, wrong script order and docs drift", () => {
  const siteLinks = {
    githubPages: "https://hongmaple0820.github.io/magpie-plugin-pack/",
    cloudflare: "https://magpie-plugin-pack.hongmaple.top/",
  };
  const html = read("docs/index.html");
  const siteJs = read("docs/site.js");
  const docs = { "README.md": read("README.md"), "docs/RELEASE.md": read("docs/RELEASE.md") };
  const guidelines = read("docs/OPEN_SOURCE_GUIDELINES.md");
  const base = { siteLinks, html, siteJs, docs, guidelines };

  assert.deepEqual(validateSiteLinkTexts(base), []);
  assert.ok(
    validateSiteLinkTexts({ ...base, html: html.replaceAll('data-site-link="cloudflare"', "") }).some((i) =>
      i.includes('data-site-link="cloudflare"'),
    ),
  );
  assert.ok(
    validateSiteLinkTexts({ ...base, html: html.replaceAll(siteLinks.cloudflare, "") }).some((i) =>
      i.includes("missing fallback URL"),
    ),
  );
  assert.ok(
    validateSiteLinkTexts({ ...base, siteJs: siteJs.replaceAll("MAGPIE_SITE_LINKS", "") }).some((i) =>
      i.includes("MAGPIE_SITE_LINKS"),
    ),
  );
  assert.ok(
    validateSiteLinkTexts({ ...base, docs: { "README.md": docs["README.md"].replaceAll(siteLinks.cloudflare, "") } }).some((i) =>
      i.includes("missing Cloudflare entry"),
    ),
  );
  assert.ok(validateSiteLinkTexts({ ...base, siteLinks: null }).some((i) => i.includes("site-links missing")));
});

test("dual-deploy gate rejects missing channels / dry-run / custom-domain flags / CNAME", () => {
  const base = baseTexts();
  const cases = [
    ["--pages-domain", base.deploySite.replaceAll("--pages-domain", "")],
    ["--domain", base.deploySite.replaceAll("--domain", "")],
    ["--dry-run", base.deploySite.replaceAll("--dry-run", "")],
    ["CNAME", base.deploySite.replaceAll("CNAME", "")],
    ["verifyHttps200", base.deploySite.replaceAll("verifyHttps200", "")],
    ["detectCloudflareTool", base.deploySite.replaceAll("detectCloudflareTool", "")],
  ];
  for (const [needle, deploySite] of cases) {
    const issues = validateDualDeployTexts({ ...base, deploySite });
    assert.ok(issues.some((i) => i.includes(needle)), `missing ${needle} must fail, got: ${issues.join("; ")}`);
  }
  assert.ok(validateDualDeployTexts({ ...base, deploySite: "" }).some((i) => i.includes("missing: deploySite")));
});

test("dual-deploy gate rejects secrets / workflow non-skip violations", () => {
  const base = baseTexts();
  assert.ok(
    validateDualDeployTexts({ ...base, setupSecrets: base.setupSecrets.replaceAll("--dry-run", "") }).some((i) =>
      i.includes("--dry-run"),
    ),
  );
  assert.ok(
    validateDualDeployTexts({ ...base, setupSecrets: base.setupSecrets.replaceAll("SealedBox", "") }).some((i) =>
      i.includes("SealedBox"),
    ),
  );
  assert.ok(
    validateDualDeployTexts({ ...base, setupSecrets: base.setupSecrets.replaceAll("CLOUDFLARE_ACCOUNT_ID", "") }).some((i) =>
      i.includes("CLOUDFLARE_ACCOUNT_ID"),
    ),
  );
  assert.ok(
    validateDualDeployTexts({ ...base, setupSecrets: base.setupSecrets.replaceAll("process.env.CLOUDFLARE_API_TOKEN", "") }).some((i) =>
      i.includes("process.env.CLOUDFLARE_API_TOKEN"),
    ),
  );
  assert.ok(validateDualDeployTexts({ ...base, cfWorkflow: "" }).some((i) => i.includes("missing: cfWorkflow")));
  assert.ok(
    validateDualDeployTexts({ ...base, cfWorkflow: base.cfWorkflow.replaceAll("exit 1", "exit 0") }).some((i) =>
      i.includes("exit 1"),
    ),
  );
  assert.ok(
    validateDualDeployTexts({ ...base, cfWorkflow: base.cfWorkflow.replaceAll("vars.CLOUDFLARE_PAGES_DOMAIN", "") }).some((i) =>
      i.includes("vars.CLOUDFLARE_PAGES_DOMAIN"),
    ),
  );
  assert.ok(
    validateDualDeployTexts({ ...base, cfWorkflow: base.cfWorkflow.replaceAll("pages/projects/magpie-plugin-pack/domains", "") }).some((i) =>
      i.includes("pages/projects/magpie-plugin-pack/domains"),
    ),
  );
  assert.ok(
    validateDualDeployTexts({ ...base, cfWorkflow: `${base.cfWorkflow}\ncontinue-on-error: true` }).some((i) =>
      i.includes("continue-on-error"),
    ),
  );
});

test("dual-deploy gate rejects CI-first release guard and wrapper regressions", () => {
  const base = baseTexts();
  assert.ok(
    validateDualDeployTexts({ ...base, releaseScript: base.releaseScript.replaceAll("verifyGithubReleaseAssets", "") }).some((i) =>
      i.includes("verifyGithubReleaseAssets"),
    ),
  );
  assert.ok(
    validateDualDeployTexts({ ...base, releaseScript: base.releaseScript.replaceAll("--no-wait-ci", "") }).some((i) =>
      i.includes("--no-wait-ci"),
    ),
  );
  assert.ok(
    validateDualDeployTexts({ ...base, releaseScript: base.releaseScript.replaceAll("SHA256SUMS.txt", "") }).some((i) =>
      i.includes("SHA256SUMS.txt"),
    ),
  );
  const swapped = base.releaseScript
    .replace("await triggerGithubRustBuild(", "TMP_TRIGGER(")
    .replace("await publishTarball(", "await triggerGithubRustBuild(")
    .replace("TMP_TRIGGER(", "await publishTarball(");
  assert.ok(
    validateDualDeployTexts({ ...base, releaseScript: swapped }).some((i) => i.includes("before npm publish")),
  );
  assert.ok(
    validateDualDeployTexts({ ...base, releasePs1: base.releasePs1.replaceAll("NoWaitCi", "") }).some((i) =>
      i.includes("NoWaitCi"),
    ),
  );
  const pkg = { ...base.pkg, scripts: { ...base.pkg.scripts } };
  delete pkg.scripts["deploy:both"];
  delete pkg.scripts["secrets:dry"];
  const pkgIssues = validateDualDeployTexts({ ...base, pkg });
  assert.ok(pkgIssues.some((i) => i.includes("missing script: deploy:both")));
  assert.ok(pkgIssues.some((i) => i.includes("missing script: secrets:dry")));

  const emptyDir = mkdtempSync(join(tmpdir(), "magpie-dual-deploy-"));
  try {
    const issues = checkDualDeploy(emptyDir);
    assert.ok(issues.some((i) => i.includes("missing file: deploy-site.ps1")));
    assert.ok(issues.some((i) => i.includes("missing file: scripts/setup-secrets.mjs")));
    assert.ok(issues.some((i) => i.includes("missing: deploySite")));
  } finally {
    rmSync(emptyDir, { recursive: true, force: true });
  }
});
