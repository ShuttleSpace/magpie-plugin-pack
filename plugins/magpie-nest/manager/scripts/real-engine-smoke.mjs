// Operator-run real engine download/install smoke. Not part of npm test (network + ~160MB).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import net from "node:net";
import { createEngineStore } from "../src/browser-runtime/engine-store.js";
import { createCdpConnectionManager } from "../src/browser-runtime/cdp-connection-manager.js";
import { detectCapabilities } from "../src/browser-runtime/capability-detector.js";
import { DEFAULT_CONFIG } from "../src/config/defaults.js";

const cacheDir = process.env.NEST_ENGINE_CACHE || path.join(os.tmpdir(), "nest-engine-downloads");
const rootDir = process.env.NEST_ENGINE_ROOT || path.join(os.tmpdir(), "nest-real-engine-store");
const bundleRoot = path.join(os.tmpdir(), "nest-engine-bundles");

const sha256 = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const size = (file) => fs.statSync(file).size;
const PLATFORM = process.platform;
const ARCH = process.arch;
const SUFFIX = `${ARCH === "arm64" ? "aarch64" : "x86_64"}-${PLATFORM === "darwin" ? "macos" : "linux"}`;

async function fetchTo(url, destination) {
  if (fs.existsSync(destination)) return;
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) throw new Error(`download failed ${response.status}: ${url}`);
  fs.writeFileSync(destination, Buffer.from(await response.arrayBuffer()));
}

function writeBundle(manifest, files) {
  const dir = path.join(bundleRoot, manifest.engineId, manifest.version);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, "payload"), { recursive: true });
  for (const [relative, source] of Object.entries(files)) {
    const target = path.join(dir, "payload", relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
  }
  fs.writeFileSync(path.join(dir, "engine-manifest.json"), JSON.stringify(manifest, null, 2));
  return dir;
}

async function lightpandaBundle() {
  const version = "1.0.10";
  const file = path.join(cacheDir, `lightpanda-${SUFFIX}`);
  await fetchTo(`https://github.com/lightpanda-io/browser/releases/download/${version}/lightpanda-${SUFFIX}`, file);
  fs.chmodSync(file, 0o755);
  const checksum = sha256(file);
  const manifest = {
    engineId: "lightpanda", version, platform: PLATFORM, arch: ARCH,
    url: `https://github.com/lightpanda-io/browser/releases/download/${version}/lightpanda-${SUFFIX}`,
    checksumSource: "local-hash-only", checksum, sizeBytes: size(file),
    license: { id: "AGPL-3.0", url: "https://github.com/lightpanda-io/browser/blob/main/LICENSE" },
    files: [{ path: "lightpanda", sha256: checksum, sizeBytes: size(file) }],
    executablePath: "lightpanda",
  };
  return writeBundle(manifest, { lightpanda: file });
}

async function obscuraBundle() {
  const version = "0.2.9";
  const archive = path.join(cacheDir, `obscura-${SUFFIX}.tar.gz`);
  const sums = path.join(cacheDir, "obscura-SHA256SUMS");
  const base = `https://github.com/h4ckf0r0day/obscura/releases/download/v${version}`;
  await fetchTo(`${base}/obscura-${SUFFIX}.tar.gz`, archive);
  await fetchTo(`${base}/SHA256SUMS`, sums);
  const archiveChecksum = sha256(archive);
  const published = fs.readFileSync(sums, "utf8").split("\n").find((line) => line.endsWith(`obscura-${SUFFIX}.tar.gz`));
  if (!published || published.split(/\s+/)[0] !== archiveChecksum) throw new Error("obscura publisher checksum mismatch");
  const extracted = path.join(cacheDir, "obscura-extracted");
  fs.mkdirSync(extracted, { recursive: true });
  const unpack = spawnSync("tar", ["-xzf", archive, "-C", extracted], { encoding: "utf8" });
  if (unpack.status !== 0) throw new Error(`obscura extract failed: ${unpack.stderr}`);
  const files = ["obscura", "obscura-worker"];
  const manifest = {
    engineId: "obscura", version, platform: PLATFORM, arch: ARCH, url: `${base}/obscura-${SUFFIX}.tar.gz`,
    checksumSource: "publisher", checksum: archiveChecksum, sizeBytes: size(archive),
    license: { id: "Apache-2.0", url: "https://github.com/h4ckf0r0day/obscura/blob/main/LICENSE" },
    files: files.map((name) => ({ path: name, sha256: sha256(path.join(extracted, name)), sizeBytes: size(path.join(extracted, name)) })),
    executablePath: "obscura",
  };
  return writeBundle(manifest, Object.fromEntries(files.map((name) => [name, path.join(extracted, name)])));
}

const config = structuredClone(DEFAULT_CONFIG);
config.browserRuntime.engines.lightpanda.enabled = true;
config.browserRuntime.engines.lightpanda.version = "1.0.10";
config.browserRuntime.engines.obscura.enabled = true;
config.browserRuntime.engines.obscura.version = "0.2.9";
fs.rmSync(rootDir, { recursive: true, force: true });
const store = createEngineStore({ config, rootDir });

for (const [engineId, build, versionArgs] of [
  ["lightpanda", lightpandaBundle, ["version"]],
  ["obscura", obscuraBundle, ["--version"]],
]) {
  const bundleDirectory = await build();
  const installed = await store.installBundle({ engineId, bundleDirectory });
  const verified = await store.verifyEngine({ engineId });
  const active = store.getActiveEngine({ engineId });
  const run = spawnSync(active.executablePath, versionArgs, { encoding: "utf8", timeout: 15000 });
  const output = `${run.stdout || ""}${run.stderr || ""}`.trim().split("\n")[0];
  console.log(JSON.stringify({ engineId, version: installed.version, checksumSource: installed.checksumSource, verified, executablePath: active.executablePath, versionOutput: output, exitCode: run.status }));
  if (verified.ok !== true || run.status !== 0 || !output.includes(installed.version)) process.exitCode = 1;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
    server.on("error", reject);
  });
}

async function waitForVersion(port) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) return await response.json();
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("CDP server did not become ready");
}

for (const engineId of ["lightpanda", "obscura"]) {
  const active = store.getActiveEngine({ engineId });
  const port = await freePort();
  const child = spawn(active.executablePath, ["serve", "--host", "127.0.0.1", "--port", String(port)], { stdio: "ignore" });
  const manager = createCdpConnectionManager({ reconnect: { enabled: false } });
  try {
    const info = await waitForVersion(port);
    const connection = await manager.connect(info.webSocketDebuggerUrl);
    const send = (method, params, options) => manager.send(connection.connectionId, method, params, options);
    const version = await send("Browser.getVersion");
    const detected = await detectCapabilities({ send, timeoutMs: 3000 });
    console.log(JSON.stringify({ engineId, browser: version.product, capabilityCounts: detected.summary, profile: detected.profile }));
    manager.release(connection.connectionId);
  } catch (error) {
    console.log(JSON.stringify({ engineId, cdpError: error.message, code: error.code ?? null }));
    process.exitCode = 1;
  } finally {
    manager.shutdown();
    child.kill("SIGTERM");
  }
}
console.log(JSON.stringify({ engines: store.listEngines() }, null, 2));
