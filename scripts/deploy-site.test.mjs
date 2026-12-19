import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  CLOUDFLARE_PROJECT,
  REPO_ROOT,
  buildDeployPlan,
  detectCloudflareTool,
  parseArgs,
  verifyHttps200,
} from "./deploy-site.mjs";

test("deploy-site parses dual-host targets, flags and rejects invalid values", () => {
  const defaults = parseArgs([]);
  assert.equal(defaults.target, "github-pages");
  assert.equal(defaults.project, CLOUDFLARE_PROJECT);
  assert.equal(defaults.dryRun, false);
  assert.equal(defaults.json, false);

  const both = parseArgs([
    "--target",
    "both",
    "--domain",
    "docs.example.com",
    "--pages-domain",
    "mirror.example.com",
    "--dry-run",
    "--json",
  ]);
  assert.equal(both.target, "both");
  assert.equal(both.domain, "docs.example.com");
  assert.equal(both.pagesDomain, "mirror.example.com");
  assert.equal(both.dryRun, true);
  assert.equal(both.json, true);

  const equals = parseArgs(["--target=cloudflare", "--domain=docs.example.com"]);
  assert.equal(equals.target, "cloudflare");
  assert.equal(equals.domain, "docs.example.com");

  assert.throws(() => parseArgs(["--target", "vercel"]), /无效 --target/);
  assert.throws(() => parseArgs(["--unknown"]), /未知参数/);
  assert.throws(() => parseArgs(["--domain", "https://docs.example.com/path"]), /纯域名/);
  assert.throws(() => parseArgs(["--pages-domain", "bad domain"]), /纯域名/);
  assert.throws(
    () => parseArgs(["--target", "both", "--domain", "docs.example.com", "--pages-domain", "docs.example.com"]),
    /不能是同一个域名/,
  );
  assert.throws(() => parseArgs(["--project", "bad name"]), /无效 --project/);
  assert.throws(() => parseArgs(["--target"]), /缺少取值/);
});

test("cloudflare tool red line: cf CLI by default, wrangler only when config exists", () => {
  assert.equal(detectCloudflareTool(REPO_ROOT), "cf");
  const work = mkdtempSync(join(tmpdir(), "magpie-cf-tool-"));
  try {
    assert.equal(detectCloudflareTool(work), "cf");
    writeFileSync(join(work, "wrangler.toml"), 'name = "magpie-plugin-pack"\n');
    assert.equal(detectCloudflareTool(work), "wrangler");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("deploy plan covers GitHub Pages mirror and Cloudflare custom domain", () => {
  const both = buildDeployPlan({
    target: "both",
    project: "magpie-plugin-pack",
    domain: "docs.example.com",
    pagesDomain: "mirror.example.com",
    dir: join(REPO_ROOT, "docs"),
    verifyUrl: "",
    dryRun: true,
    json: true,
    skipVerify: false,
  });
  assert.equal(both.tool, "cf+gh");
  assert.equal(both.domain, "docs.example.com");
  assert.equal(both.pagesDomain, "mirror.example.com");
  assert.deepEqual(
    both.commands.map((c) => c.cmd),
    ["cf", "cf", "gh"],
  );
  assert.deepEqual(both.commands[0].args, ["pages", "deploy", "docs", "--project-name", "magpie-plugin-pack"]);
  assert.deepEqual(both.commands[1].args, ["pages", "domains", "add", "magpie-plugin-pack", "docs.example.com"]);
  assert.deepEqual(both.commands[2].args, ["workflow", "run", "pages.yml", "--repo", "hongmaple0820/magpie-plugin-pack"]);
  assert.deepEqual(both.urls, ["https://docs.example.com/", "https://mirror.example.com/"]);
  assert.match(both.steps.join("\n"), /CNAME: mirror\.example\.com/);

  const bothDefault = buildDeployPlan({
    target: "both",
    project: "magpie-plugin-pack",
    domain: "docs.example.com",
    pagesDomain: "",
    dir: join(REPO_ROOT, "docs"),
    verifyUrl: "",
    dryRun: true,
    json: false,
    skipVerify: false,
  });
  assert.equal(bothDefault.pagesDomain, null);
  assert.deepEqual(bothDefault.urls, [
    "https://docs.example.com/",
    "https://hongmaple0820.github.io/magpie-plugin-pack/",
  ]);

  const pagesOnly = buildDeployPlan({
    target: "github-pages",
    project: "magpie-plugin-pack",
    domain: "docs.example.com",
    pagesDomain: "",
    dir: join(REPO_ROOT, "docs"),
    verifyUrl: "",
    dryRun: true,
    json: false,
    skipVerify: false,
  });
  assert.equal(pagesOnly.pagesDomain, "docs.example.com");
  assert.deepEqual(
    pagesOnly.commands.map((c) => c.cmd),
    ["gh"],
  );

  const cfOnly = buildDeployPlan({
    target: "cloudflare",
    project: "magpie-plugin-pack",
    domain: "",
    pagesDomain: "",
    dir: join(REPO_ROOT, "docs"),
    verifyUrl: "",
    dryRun: true,
    json: false,
    skipVerify: false,
  });
  assert.equal(cfOnly.tool, "cf");
  assert.deepEqual(cfOnly.urls, ["https://magpie-plugin-pack.pages.dev/"]);
  assert.equal(cfOnly.commands.length, 1);
});

test("deploy plan uses wrangler when a wrangler config exists", () => {
  const work = mkdtempSync(join(tmpdir(), "magpie-cf-plan-"));
  try {
    mkdirSync(join(work, "docs"), { recursive: true });
    writeFileSync(join(work, "docs", "index.html"), "<!doctype html><title>t</title>");
    writeFileSync(join(work, "wrangler.jsonc"), "{}\n");
    const plan = buildDeployPlan(
      {
        target: "cloudflare",
        project: "magpie-plugin-pack",
        domain: "docs.example.com",
        pagesDomain: "",
        dir: join(work, "docs"),
        verifyUrl: "",
        dryRun: true,
        json: false,
        skipVerify: false,
      },
      work,
    );
    assert.equal(plan.tool, "wrangler");
    assert.deepEqual(plan.commands[0], {
      cmd: "npx",
      args: ["wrangler", "pages", "deploy", "docs", "--project-name", "magpie-plugin-pack"],
    });
    assert.deepEqual(plan.commands[1], {
      cmd: "npx",
      args: ["wrangler", "pages", "domain", "add", "docs.example.com", "--project-name", "magpie-plugin-pack"],
    });
    assert.throws(
      () =>
        buildDeployPlan({
          target: "cloudflare",
          project: "magpie-plugin-pack",
          domain: "",
          pagesDomain: "",
          dir: join(work, "missing"),
          verifyUrl: "",
          dryRun: true,
          json: false,
          skipVerify: false,
        }),
      /缺少 index\.html/,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("verifyHttps200 retries until HTTP 200 and fails loudly on persistent errors", async () => {
  let calls = 0;
  const flaky = async () => {
    calls += 1;
    const status = calls === 2 ? 200 : 503;
    return { ok: status === 200, status };
  };
  const ok = await verifyHttps200("https://docs.example.com/", flaky, 3, 0);
  assert.deepEqual(ok, { url: "https://docs.example.com/", status: 200, attempt: 2 });

  await assert.rejects(
    () => verifyHttps200("https://docs.example.com/", async () => ({ ok: false, status: 503 }), 2, 0),
    /HTTP 503/,
  );
  await assert.rejects(
    () =>
      verifyHttps200(
        "https://docs.example.com/",
        async () => {
          throw new Error("fetch failed");
        },
        1,
        0,
      ),
    /fetch failed/,
  );
});
