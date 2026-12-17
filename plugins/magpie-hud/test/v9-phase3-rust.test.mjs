import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createPageService } from "../lib/pageservice.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

test("v9 Phase 3: desktop-rust main.rs is modularized and strictly <= 550 lines", () => {
  const mainSrc = readFileSync(join(ROOT, "desktop-rust/src/main.rs"), "utf8");
  const lines = mainSrc.split(/\r?\n/).length;
  assert.ok(lines <= 550, `expected main.rs <= 550 lines, got ${lines}`);

  for (const modName of ["ipc", "hud_window", "pet_window", "mouse_lease", "watchdog", "hotkey"]) {
    assert.match(mainSrc, new RegExp(`mod\\s+${modName};`), `main.rs must declare mod ${modName}`);
    const modSrc = readFileSync(join(ROOT, `desktop-rust/src/${modName}.rs`), "utf8");
    assert.ok(modSrc.length > 200, `${modName}.rs should be populated`);
  }
});

test("v9 Phase 3: /api/display persists and returns hotkeyCapability honestly", async () => {
  const svc = createPageService({ port: 0, engine: null, pluginDir: ROOT });
  const port = await svc.start();
  try {
    const base = `http://127.0.0.1:${port}`;
    const postRes = await fetch(`${base}/api/display`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        screens: [{ id: "DISPLAY1", name: "DISPLAY1", width: 1920, height: 1080, primary: true }],
        hotkeyCapability: {
          supported: false,
          platform: "linux",
          backend: "none",
          reason: "Wayland restricts global key polling",
        },
      }),
    });
    assert.equal(postRes.status, 200);
    const posted = await postRes.json();
    assert.equal(posted.hotkeyCapability.supported, false);
    assert.equal(posted.hotkeyCapability.platform, "linux");

    const getRes = await fetch(`${base}/api/display`);
    assert.equal(getRes.status, 200);
    const got = await getRes.json();
    assert.equal(got.hotkeyCapability.supported, false);
    assert.equal(got.hotkeyCapability.reason, "Wayland restricts global key polling");
    assert.equal(got.screens.length, 1);
  } finally {
    await svc.stop();
  }
});

test("v9 Phase 3: hud.mjs, pet.mjs, and view-settings.mjs wire Escx2 emergency_stop, MouseLease, and resume hook", () => {
  const hudSrc = readFileSync(join(ROOT, "webapp/hud/hud.mjs"), "utf8");
  assert.match(hudSrc, /ev\.action\s*===\s*"emergency_stop"/);
  assert.match(hudSrc, /window\.__magpieSystemResume\s*=/);

  const petSrc = readFileSync(join(ROOT, "webapp/pet/pet.mjs"), "utf8");
  assert.match(petSrc, /triggerEmergencyStop/);
  assert.match(petSrc, /ev\.action\s*===\s*"emergency_stop"/);
  assert.match(petSrc, /cmd:\s*"pet_mouse_lease"/);
  assert.match(petSrc, /window\.__magpieSystemResume\s*=/);

  const settingsSrc = readFileSync(join(ROOT, "webapp/app/view-settings.mjs"), "utf8");
  assert.match(settingsSrc, /hotkeyCapability/);
  assert.match(settingsSrc, /当前环境不支持全局热键/);
});
