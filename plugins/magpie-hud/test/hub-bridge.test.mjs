import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { encodeQrMatrix, encodeQrSvg } from "../lib/qr-svg.mjs";
import { probeHubdStatus, requestHubdPairOffer, resolveHubdEntry, revokeHubdDevice, startHubdDaemon, stopHubdDaemon } from "../lib/hub-bridge.mjs";
import { createPageService } from "../lib/pageservice.mjs";

test("QR encoder produces valid Level-L V1 and V10+ matrices and safe SVG without scripts", () => {
  const shortMat = encodeQrMatrix("HELLO MAGPIE");
  assert.equal(shortMat.version, 1);
  assert.equal(shortMat.size, 21);
  // Top-left 7x7 finder outer corners are dark (1)
  assert.equal(shortMat.modules[0][0], 1);
  assert.equal(shortMat.modules[0][6], 1);
  assert.equal(shortMat.modules[6][0], 1);
  assert.equal(shortMat.modules[shortMat.size - 8][8], 1); // dark module

  const sampleUri = "magpie://pair?v=1&code=" + "A".repeat(360);
  const longMat = encodeQrMatrix(sampleUri);
  assert.ok(longMat.version >= 10);
  assert.equal(longMat.size, 21 + 4 * (longMat.version - 1));

  const svg = encodeQrSvg(sampleUri, { size: 196, margin: 2 });
  assert.ok(svg.startsWith("<svg "));
  assert.ok(!/<script/i.test(svg));
  assert.ok(svg.includes('shape-rendering="crispEdges"'));
});

test("hub-bridge probes offline safely, reads hubd.lock, generates QR offer & revokes devices", async () => {
  const dir = mkdtempSync(join(tmpdir(), "magpie-hud-hubbridge-"));
  try {
    const offline = await probeHubdStatus({ dir });
    assert.equal(offline.ok, true);
    assert.equal(offline.running, false);

    // Spin up mock local hubd HTTP control server
    const token = "secret-local-token";
    let revokedId = null;
    const mockHub = http.createServer((req, res) => {
      if (req.headers.authorization !== `Bearer ${token}`) {
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
        return;
      }
      if (req.url === "/local/status" && req.method === "GET") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          ok: true,
          hostId: "host_abc",
          hostName: "Win-Dev",
          fingerprint: "1234567890abcdef",
          directPort: 4310,
          devices: [{ deviceId: "iphone-1", name: "iPhone", platform: "ios", fingerprint: "aa11" }],
          transportStatus: { candidates: [{ track: "lan", url: "ws://192.168.1.6:4310/ws" }] },
        }));
        return;
      }
      if (req.url === "/local/pair-offer" && req.method === "POST") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({
          ok: true,
          offer: { hostId: "host_abc", otp: "123456", fingerprint: "1234567890abcdef" },
          uri: "magpie://pair?v=1&code=eyJ2IjoxfQ",
        }));
        return;
      }
      if (req.url === "/local/devices/revoke" && req.method === "POST") {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
          const b = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          revokedId = b.deviceId;
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: true }));
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise((r) => mockHub.listen(0, "127.0.0.1", r));
    const mockPort = mockHub.address().port;

    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, "hubd.lock"),
      JSON.stringify({ version: 1, pid: process.pid, port: mockPort, token }),
    );

    try {
      const st = await probeHubdStatus({ dir });
      assert.equal(st.running, true);
      assert.equal(st.hostId, "host_abc");

      const pair = await requestHubdPairOffer({ dir });
      assert.equal(pair.ok, true);
      assert.ok(pair.qrSvg.startsWith("<svg "));

      const rev = await revokeHubdDevice("iphone-1", { dir });
      assert.equal(rev.ok, true);
      assert.equal(revokedId, "iphone-1");
    } finally {
      await new Promise((r) => mockHub.close(r));
    }

    // Verify pageservice /api/remote-hub HTTP route mounts cleanly
    const svc = createPageService({ port: 0, engine: null });
    const pagePort = await svc.start();
    try {
      const r = await fetch(`http://127.0.0.1:${pagePort}/api/remote-hub`);
      assert.equal(r.status, 200);
      const body = await r.json();
      assert.equal(body.ok, true);
    } finally {
      await svc.stop();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("hub-bridge resolves MAGPIE_HUBD_BIN, starts daemon safely, and handles stopHubdDaemon", () => {
  const dir = mkdtempSync(join(tmpdir(), "magpie-hud-hubd-ctrl-"));
  try {
    const fakeBin = join(dir, process.platform === "win32" ? "magpie-hubd.exe" : "magpie-hubd");
    writeFileSync(fakeBin, "fake-hubd", "utf8");
    const env = { ...process.env, MAGPIE_HUBD_BIN: fakeBin };
    const entry = resolveHubdEntry(env);
    assert.deepEqual(entry, { kind: "binary", path: fakeBin });

    let spawnedCmd = null;
    const started = startHubdDaemon({
      dir,
      env,
      spawnImpl: (cmd, args, opts) => {
        spawnedCmd = { cmd, args, opts };
        return { pid: 999999, unref() {} };
      },
    });
    assert.equal(started.ok, true);
    assert.equal(started.started, true);
    assert.equal(spawnedCmd.cmd, fakeBin);
    assert.equal(spawnedCmd.opts.shell, false);

    // When lock points to current PID, start reports alreadyRunning without respawning
    writeFileSync(
      join(dir, "hubd.lock"),
      JSON.stringify({ version: 1, pid: process.pid, port: 4310, token: "tok" }),
    );
    const already = startHubdDaemon({
      dir,
      env,
      spawnImpl: () => { throw new Error("must not respawn"); },
    });
    assert.equal(already.alreadyRunning, true);
    assert.equal(already.pid, process.pid);

    // Offline stop returns stopped: false cleanly
    const stoppedOffline = stopHubdDaemon({ dir: join(dir, "missing"), env });
    assert.equal(stoppedOffline.ok, true);
    assert.equal(stoppedOffline.stopped, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
