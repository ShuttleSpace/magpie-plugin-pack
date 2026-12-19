import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import { resolvePluginAssetRoot } from "../lib/asset-root.mjs";
import { MCP_PROTOCOL_VERSION, runStdioMcpServer } from "../lib/mcp-stdio.mjs";
import { parseStandaloneArgs, readStandaloneLock, resolveStandaloneLockPath, runStandaloneCli } from "../lib/standalone.mjs";
import { AGENTS_TOOLS } from "../lib/tools.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");

function createFakeStream() {
  const pt = new PassThrough();
  const chunks = [];
  pt.on("data", (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c), "utf8")));
  return {
    stream: pt,
    readAll: () => Buffer.concat(chunks).toString("utf8"),
  };
}

function parseContentLengthFrames(raw) {
  const buf = Buffer.from(raw, "utf8");
  const msgs = [];
  let offset = 0;
  while (offset < buf.length) {
    const headerEnd = buf.indexOf("\r\n\r\n", offset);
    if (headerEnd === -1) break;
    const header = buf.subarray(offset, headerEnd).toString("ascii");
    const m = /content-length:\s*(\d+)/i.exec(header);
    assert.ok(m, `expected Content-Length header, got: ${header}`);
    const len = Number(m[1]);
    const bodyStart = headerEnd + 4;
    const bodyEnd = bodyStart + len;
    const json = buf.subarray(bodyStart, bodyEnd).toString("utf8");
    msgs.push(JSON.parse(json));
    offset = bodyEnd;
  }
  return msgs;
}

function withTempHome(fn) {
  const dir = mkdtempSync(join(tmpdir(), "magpie-hud-standalone-test-"));
  const prevHome = process.env.MAGPIE_AGENTS_HOME;
  const prevOffline = process.env.MAGPIE_HUD_OFFLINE;
  const prevDesktop = process.env.MAGPIE_HUD_DESKTOP;
  process.env.MAGPIE_AGENTS_HOME = dir;
  process.env.MAGPIE_HUD_OFFLINE = "1";
  process.env.MAGPIE_HUD_DESKTOP = "0";
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => {
      if (prevHome === undefined) delete process.env.MAGPIE_AGENTS_HOME;
      else process.env.MAGPIE_AGENTS_HOME = prevHome;
      if (prevOffline === undefined) delete process.env.MAGPIE_HUD_OFFLINE;
      else process.env.MAGPIE_HUD_OFFLINE = prevOffline;
      if (prevDesktop === undefined) delete process.env.MAGPIE_HUD_DESKTOP;
      else process.env.MAGPIE_HUD_DESKTOP = prevDesktop;
      rmSync(dir, { recursive: true, force: true });
    });
}

test("resolvePluginAssetRoot prefers env, fallbackRoot, execDir, and macOS Resources", () => {
  const tmp = mkdtempSync(join(tmpdir(), "magpie-hud-asset-root-"));
  try {
    const envRoot = join(tmp, "env-root");
    const fallbackRoot = join(tmp, "fallback-root");
    const execDir = join(tmp, "bin");
    const macAppRoot = join(tmp, "Magpie HUD.app", "Contents");
    const macResources = join(macAppRoot, "Resources");

    for (const d of [envRoot, fallbackRoot, execDir, macResources]) {
      mkdirSync(join(d, "webapp"), { recursive: true });
      writeFileSync(join(d, "webapp", "hud.html"), "<!doctype html>\n", "utf8");
    }

    const fakeExe = join(execDir, "magpie-hud-server.exe");
    assert.equal(resolvePluginAssetRoot(fallbackRoot, { env: { MAGPIE_HUD_APP_ROOT: envRoot }, execPath: fakeExe }), resolve(envRoot));
    assert.equal(resolvePluginAssetRoot(fallbackRoot, { env: {}, execPath: fakeExe }), resolve(fallbackRoot));

    const emptyFallback = join(tmp, "empty-fallback");
    mkdirSync(emptyFallback, { recursive: true });
    assert.equal(resolvePluginAssetRoot(emptyFallback, { env: {}, execPath: fakeExe }), resolve(execDir));

    const macExe = join(macAppRoot, "MacOS", "magpie-hud-server");
    assert.equal(resolvePluginAssetRoot(emptyFallback, { env: {}, execPath: macExe }), resolve(macResources));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("parseStandaloneArgs covers commands, flags, defaults, and invalid inputs", () => {
  const def = parseStandaloneArgs([]);
  assert.equal(def.command, "start");
  assert.equal(def.port, 3477);
  assert.equal(def.errors.length, 0);

  const start = parseStandaloneArgs(["start", "--port=0", "--no-hud", "--offline", "--json"]);
  assert.equal(start.command, "start");
  assert.equal(start.port, 0);
  assert.equal(start.portSpecified, true);
  assert.equal(start.noHud, true);
  assert.equal(start.offline, true);
  assert.equal(start.json, true);
  assert.equal(start.errors.length, 0);

  const mcp = parseStandaloneArgs(["mcp"]);
  assert.equal(mcp.command, "mcp");
  assert.equal(mcp.errors.length, 0);

  const status = parseStandaloneArgs(["status", "--port", "4010", "--json"]);
  assert.equal(status.command, "status");
  assert.equal(status.port, 4010);
  assert.equal(status.portSpecified, true);
  assert.equal(status.json, true);

  const stop = parseStandaloneArgs(["stop", "--all"]);
  assert.equal(stop.command, "stop");
  assert.equal(stop.all, true);

  const doctor = parseStandaloneArgs(["doctor", "--heal"]);
  assert.equal(doctor.command, "doctor");
  assert.equal(doctor.heal, true);

  for (const act of ["status", "install", "uninstall"]) {
    const hooks = parseStandaloneArgs(["hooks", act]);
    assert.equal(hooks.command, "hooks");
    assert.equal(hooks.hooksAction, act);
    assert.equal(hooks.errors.length, 0);
  }

  assert.ok(parseStandaloneArgs(["--port", "99999"]).errors.length > 0);
  assert.ok(parseStandaloneArgs(["--port=abc"]).errors.length > 0);
  assert.ok(parseStandaloneArgs(["--bogus-flag"]).errors.length > 0);
  assert.ok(parseStandaloneArgs(["unknown-cmd"]).errors.length > 0);
  assert.ok(parseStandaloneArgs(["hooks", "bogus"]).errors.length > 0);
});

test("runStandaloneCli handles version, help, status, doctor, and live start/shutdown lifecycle", async () => {
  await withTempHome(async (homeDir) => {
    const env = { ...process.env, MAGPIE_AGENTS_HOME: homeDir, MAGPIE_HUD_OFFLINE: "1", MAGPIE_HUD_DESKTOP: "0" };
    const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));

    // version --json
    {
      const out = createFakeStream();
      const err = createFakeStream();
      const res = await runStandaloneCli(["version", "--json"], { env, stdout: out.stream, stderr: err.stream });
      assert.equal(res.exitCode, 0);
      const body = JSON.parse(out.readAll());
      assert.equal(body.name, "magpie-hud");
      assert.equal(body.version, pkg.version);
    }

    // help
    {
      const out = createFakeStream();
      const err = createFakeStream();
      const res = await runStandaloneCli(["help"], { env, stdout: out.stream, stderr: err.stream });
      assert.equal(res.exitCode, 0);
      assert.match(out.readAll(), /npx magpie-hud/);
    }

    // status --json
    {
      const out = createFakeStream();
      const err = createFakeStream();
      const res = await runStandaloneCli(["status", "--json", "--port", "0"], { env, stdout: out.stream, stderr: err.stream });
      assert.equal(res.exitCode, 0);
      const body = JSON.parse(out.readAll());
      assert.equal(body.ok, true);
      assert.equal(body.serviceRunning, false);
    }

    // doctor --json
    {
      const out = createFakeStream();
      const err = createFakeStream();
      const res = await runStandaloneCli(["doctor", "--json"], { env, stdout: out.stream, stderr: err.stream });
      assert.ok(Array.isArray(res.report?.checks) && res.report.checks.length >= 10);
      const body = JSON.parse(out.readAll());
      assert.ok(Array.isArray(body.checks));
    }

    // start --port 0 --no-hud --offline --json
    {
      const out = createFakeStream();
      const err = createFakeStream();
      const res = await runStandaloneCli(["start", "--port", "0", "--no-hud", "--offline", "--json"], {
        env,
        stdout: out.stream,
        stderr: err.stream,
        installSignalHandlers: false,
        waitForExit: false,
      });
      assert.equal(res.exitCode, 0);
      const started = JSON.parse(out.readAll().trim());
      assert.equal(started.ok, true);
      assert.ok(Number.isInteger(started.port) && started.port > 0);

      const lockPath = resolveStandaloneLockPath(env);
      assert.ok(existsSync(lockPath), "standalone.lock must exist while running");
      const lock = readStandaloneLock(env);
      assert.equal(lock.port, started.port);
      assert.equal(lock.pid, process.pid);

      const base = `http://127.0.0.1:${started.port}`;
      try {
        for (const p of ["/", "/hud.html", "/api/lifecycle", "/api/remote-hub"]) {
          const r = await fetch(`${base}${p}`);
          assert.equal(r.status, 200, `expected HTTP 200 for ${p}, got ${r.status}`);
        }
      } finally {
        await res.shutdown();
      }

      assert.equal(existsSync(lockPath), false, "standalone.lock must be removed on shutdown");
      await assert.rejects(() => fetch(`${base}/api/lifecycle`));
    }
  });
});

test("runStdioMcpServer handles NDJSON framing with all 10 tools and unknown tool error", async () => {
  await withTempHome(async () => {
    const stdin = new PassThrough();
    const out = createFakeStream();
    const serverPromise = runStdioMcpServer({ stdin, stdout: out.stream, version: "0.4.1" });

    const requests = [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: MCP_PROTOCOL_VERSION, clientInfo: { name: "test", version: "1.0" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "ping" },
      { jsonrpc: "2.0", id: 3, method: "tools/list" },
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "list_sessions", arguments: {} } },
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "does_not_exist", arguments: {} } },
    ];
    stdin.end(requests.map((r) => JSON.stringify(r)).join("\n") + "\n");
    await serverPromise;

    const lines = out.readAll().trim().split(/\r?\n/).filter(Boolean).map((l) => JSON.parse(l));
    assert.equal(lines.length, 5, "notification must not emit a response");

    assert.equal(lines[0].id, 1);
    assert.equal(lines[0].result.protocolVersion, MCP_PROTOCOL_VERSION);
    assert.equal(lines[0].result.serverInfo.name, "magpie-hud");

    assert.equal(lines[1].id, 2);
    assert.deepEqual(lines[1].result, {});

    assert.equal(lines[2].id, 3);
    const toolNames = lines[2].result.tools.map((t) => t.name).sort();
    assert.deepEqual(toolNames, Object.keys(AGENTS_TOOLS).sort());
    assert.equal(toolNames.length, 10);

    assert.equal(lines[3].id, 4);
    assert.equal(lines[3].result.isError, false);
    const parsedSessions = JSON.parse(lines[3].result.content[0].text);
    assert.ok(parsedSessions && typeof parsedSessions === "object");

    assert.equal(lines[4].id, 5);
    assert.equal(lines[4].error.code, -32602);
  });
});

test("runStdioMcpServer handles Content-Length framing with all 10 tools and unknown tool error", async () => {
  await withTempHome(async () => {
    const stdin = new PassThrough();
    const out = createFakeStream();
    const serverPromise = runStdioMcpServer({ stdin, stdout: out.stream, version: "0.4.1" });

    const encode = (obj) => {
      const json = JSON.stringify(obj);
      return `Content-Length: ${Buffer.byteLength(json, "utf8")}\r\n\r\n${json}`;
    };

    const payload = [
      { jsonrpc: "2.0", id: 10, method: "initialize", params: { protocolVersion: MCP_PROTOCOL_VERSION } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 11, method: "ping" },
      { jsonrpc: "2.0", id: 12, method: "tools/list" },
      { jsonrpc: "2.0", id: 13, method: "tools/call", params: { name: "list_sessions", arguments: {} } },
      { jsonrpc: "2.0", id: 14, method: "tools/call", params: { name: "unknown_tool", arguments: {} } },
    ].map(encode).join("");

    stdin.end(payload);
    await serverPromise;

    const frames = parseContentLengthFrames(out.readAll());
    assert.equal(frames.length, 5);
    assert.equal(frames[0].id, 10);
    assert.equal(frames[0].result.serverInfo.name, "magpie-hud");
    assert.equal(frames[1].id, 11);
    assert.equal(frames[2].id, 12);
    assert.deepEqual(
      frames[2].result.tools.map((t) => t.name).sort(),
      Object.keys(AGENTS_TOOLS).sort(),
    );
    assert.equal(frames[3].id, 13);
    assert.equal(frames[3].result.isError, false);
    assert.equal(frames[4].id, 14);
    assert.equal(frames[4].error.code, -32602);
  });
});
