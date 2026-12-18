import { execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import {
  DEFAULT_REGISTRY,
  REQUIRED_RELEASE_ASSETS,
  inspectLightweightHudTarball,
  parseArgs,
  readRepoVersions,
  syncRepoVersions,
  validateVersionSync,
  verifyGithubReleaseAssets,
} from "./release.mjs";
import { packOfflineBundles, parseOfflineArgs } from "./pack-offline.mjs";

test("parseArgs parses split/github release flags, aliases and rejects invalid values", () => {
  const def = parseArgs([]);
  assert.equal(def.mode, "split");
  assert.equal(def.target, "all");
  assert.equal(def.registry, DEFAULT_REGISTRY);
  assert.equal(def.keepDist, false);
  assert.equal(def.waitCi, true);
  assert.equal(def.verifyRelease, true);

  const noWait = parseArgs(["--no-wait-ci", "--skip-release-verify"]);
  assert.equal(noWait.waitCi, false);
  assert.equal(noWait.verifyRelease, false);

  assert.equal(parseArgs(["--mode=pack"]).waitCi, false);
  assert.equal(parseArgs(["--mode=npm-only"]).waitCi, false);
  assert.equal(parseArgs(["--mode=github"]).waitCi, true);

  assert.equal(parseArgs(["--mode=ci"]).mode, "split");
  assert.equal(parseArgs(["--mode", "local"]).mode, "npm-only");
  assert.equal(parseArgs(["--mode=github"]).mode, "github");
  assert.equal(parseArgs(["--mode", "github-only"]).mode, "github");
  assert.equal(parseArgs(["--mode=rust-only"]).mode, "github");

  const custom = parseArgs(["--mode=npm-only", "--target", "hud", "--version", "v0.3.2", "--dry-run", "--build-rust", "--wait-ci", "--keep-dist", "--otp=123456"]);
  assert.equal(custom.mode, "npm-only");
  assert.equal(custom.target, "hud");
  assert.equal(custom.version, "0.3.2");
  assert.equal(custom.dryRun, true);
  assert.equal(custom.buildRust, true);
  assert.equal(custom.waitCi, true);
  assert.equal(custom.keepDist, true);
  assert.equal(custom.otp, "123456");

  assert.throws(() => parseArgs(["--mode", "nope"]));
  assert.throws(() => parseArgs(["--target", "other"]));
  assert.throws(() => parseArgs(["--version", "bad"]));
});

test("verifyGithubReleaseAssets verifies SHA256SUMS.txt completeness across all 5 platforms", async () => {
  const hash = "a".repeat(64);
  const fullSums = REQUIRED_RELEASE_ASSETS.map((name) => `${hash}  ${name}`).join("\n") + "\n";

  const okRes = await verifyGithubReleaseAssets("hud-v0.4.1", {
    fetchFn: async () => ({ ok: true, status: 200, text: async () => fullSums }),
  });
  assert.equal(okRes.ok, true);
  assert.deepEqual(okRes.missing, []);

  const partialSums = REQUIRED_RELEASE_ASSETS
    .filter((name) => name !== "magpie-hud-native-darwin-x64" && name !== "magpie-hud-native-linux-arm64")
    .map((name) => `${hash}  ${name}`)
    .join("\n");

  const missRes = await verifyGithubReleaseAssets("hud-v0.4.1", {
    fetchFn: async () => ({ ok: true, status: 200, text: async () => partialSums }),
  });
  assert.equal(missRes.ok, false);
  assert.deepEqual(missRes.missing, ["magpie-hud-native-darwin-x64", "magpie-hud-native-linux-arm64"]);

  const notFound = await verifyGithubReleaseAssets("hud-v0.4.1", {
    fetchFn: async () => ({ ok: false, status: 404 }),
  });
  assert.equal(notFound.ok, false);
  assert.match(notFound.error, /HTTP 404/);
});

test("packOfflineBundles builds self-contained offline archive, tgz and SHA256SUMS.txt", async () => {
  const defOffline = parseOfflineArgs([]);
  assert.ok(defOffline.platforms.includes("linux-arm64"), "default offline platforms must include linux-arm64");

  const parsed = parseOfflineArgs(["--version", "v0.3.1", "--platforms=win32-x64,linux-arm64"]);
  assert.equal(parsed.version, "0.3.1");
  assert.deepEqual(parsed.platforms, ["win32-x64", "linux-arm64"]);

  const work = mkdtempSync(join(tmpdir(), "magpie-offline-test-"));
  const binDir = join(work, "bins");
  const outDir = join(work, "out");
  try {
    mkdirSync(binDir, { recursive: true });
    writeFileSync(join(binDir, "magpie-hud-native.exe"), "MZ-mock-win-exe");
    writeFileSync(join(binDir, "WebView2Loader.dll"), "MZ-mock-wv2-dll");
    writeFileSync(join(binDir, "magpie-hud-native-linux-arm64"), "\x7fELF-mock-linux-arm64");

    const res = await packOfflineBundles({
      binariesDir: binDir,
      outDir,
      platforms: ["win32-x64", "linux-arm64"],
      keepTarballs: true,
    });
    assert.equal(res.ok, true);
    assert.equal(res.bundles.length, 2);
    const zipPath = res.bundles[0].path;
    const arm64Tgz = res.bundles[1].path;
    assert.ok(existsSync(zipPath), "win32 offline zip must exist");
    assert.ok(existsSync(arm64Tgz), "linux-arm64 offline tar.gz must exist");
    assert.ok(existsSync(join(outDir, `magpie-nest-${res.version}.tgz`)), "nest tgz must exist");
    assert.ok(existsSync(join(outDir, `magpie-hud-${res.version}.tgz`)), "hud tgz must exist");
    assert.ok(existsSync(res.sums.path), "SHA256SUMS.txt must exist");

    const tarEntries = execFileSync("tar", ["-tzf", basename(arm64Tgz)], {
      cwd: dirname(arm64Tgz),
      encoding: "utf8",
    });
    assert.match(tarEntries, /scripts\/magpie-pack\.mjs/);
    assert.match(tarEntries, /scripts\/cli-ui\.mjs/);
    assert.match(tarEntries, /package\.json/);
    assert.match(tarEntries, /magpie-hud-native-linux-arm64/);

    const sumsText = readFileSync(res.sums.path, "utf8");
    const zipHash = createHash("sha256").update(readFileSync(zipPath)).digest("hex").toLowerCase();
    assert.ok(sumsText.includes(`${zipHash}  ${res.bundles[0].file}`), "SHA256SUMS.txt must record real zip sha256");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("readRepoVersions, validateVersionSync and syncRepoVersions operate cleanly on temp workspace", () => {
  const dir = mkdtempSync(join(tmpdir(), "magpie-rel-"));
  try {
    mkdirSync(join(dir, "plugins", "magpie-hud", "desktop-rust"), { recursive: true });
    mkdirSync(join(dir, "plugins", "magpie-nest"), { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "magpie-plugin-pack", version: "0.3.1" }));
    writeFileSync(join(dir, "plugins", "magpie-hud", "package.json"), JSON.stringify({ name: "magpie-hud", version: "0.3.1" }));
    writeFileSync(join(dir, "plugins", "magpie-nest", "package.json"), JSON.stringify({ name: "magpie-nest", version: "0.3.0" }));
    writeFileSync(join(dir, "plugins", "magpie-hud", "desktop-rust", "Cargo.toml"), '[package]\nname = "magpie-hud-native"\nversion = "0.3.1"\n');

    const vBefore = readRepoVersions(dir);
    assert.equal(validateVersionSync(vBefore, "hud").ok, true);
    assert.equal(validateVersionSync(vBefore, "all").ok, false);

    const vAfter = syncRepoVersions("0.3.2", dir);
    assert.deepEqual(vAfter, { root: "0.3.2", hud: "0.3.2", nest: "0.3.2", rust: "0.3.2" });
    assert.equal(validateVersionSync(vAfter, "all").ok, true);
    assert.match(readFileSync(join(dir, "plugins", "magpie-hud", "desktop-rust", "Cargo.toml"), "utf8"), /version = "0\.3\.2"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("inspectLightweightHudTarball enforces small npm package without prebuilt binaries", () => {
  const light = inspectLightweightHudTarball(
    ["package/index.mjs", "package/lib/desktop.mjs", "package/desktop-rust/src/main.rs"],
    260 * 1024,
  );
  assert.equal(light.ok, true);
  assert.deepEqual(light.heavy, []);

  const heavy = inspectLightweightHudTarball(
    ["package/index.mjs", "package/lib/desktop.mjs", "package/desktop-rust/magpie-hud-native.exe"],
    3400 * 1024,
  );
  assert.equal(heavy.ok, false);
  assert.equal(heavy.heavy.length, 1);
  assert.equal(heavy.sizeOk, false);

  const heavyPosix = inspectLightweightHudTarball(
    [
      "package/index.mjs",
      "package/lib/desktop.mjs",
      "package/desktop-rust/magpie-hud-native-darwin-arm64",
      "package/desktop-rust/magpie-hud-native-linux-arm64",
    ],
    500 * 1024,
  );
  assert.equal(heavyPosix.ok, false);
  assert.equal(heavyPosix.heavy.length, 2);
});
