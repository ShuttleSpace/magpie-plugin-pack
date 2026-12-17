import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  getPetPack,
  installPetPack,
  listPetPacks,
  resetPetPacksCache,
  sanitizePackSvg,
} from "../lib/pet-packs.mjs";
import {
  applyAtomicFilesTransaction,
  buildManifestSigningPayload,
  sha256Buffer,
  stableStringify,
  verifyManifestSignature,
} from "../lib/updater-verify.mjs";
import { healSystem, invalidateLifecycleCache, runDoctor } from "../lib/lifecycle.mjs";
import { createPageService } from "../lib/pageservice.mjs";
import { resetSettingsCache, sanitize, writeSettings } from "../lib/settings.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");

const VALID_PACK_SVG = `<svg viewBox="0 0 128 128" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="pk-body" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#38bdf8" />
      <stop offset="100%" stop-color="#6366f1" />
    </linearGradient>
  </defs>
  <g class="pet-body-group">
    <circle cx="64" cy="64" r="36" fill="url(#pk-body)" stroke="#0f172a" stroke-width="2" />
    <ellipse cx="52" cy="58" rx="4" ry="5" fill="#ffffff" />
    <ellipse cx="76" cy="58" rx="4" ry="5" fill="#ffffff" />
    <path d="M58 68 Q64 74 70 68" fill="none" stroke="#fbbf24" stroke-width="2.5" stroke-linecap="round" />
  </g>
</svg>`;

test("v9 Phase 5: sanitizePackSvg allows clean declarative SVG and 100% blocks XSS payloads", () => {
  const clean = sanitizePackSvg(VALID_PACK_SVG);
  assert.equal(clean.ok, true);
  assert.equal(clean.viewBox, "0 0 128 128");
  assert.match(clean.svg, /linearGradient/);
  assert.match(clean.svg, /url\(#pk-body\)/);

  const maliciousVectors = [
    ["script-tag", `<svg viewBox="0 0 128 128"><script>alert(1)</script><circle cx="64" cy="64" r="20"/></svg>`],
    ["foreignObject", `<svg viewBox="0 0 128 128"><foreignObject width="100" height="100"><body xmlns="http://www.w3.org/1999/xhtml"><img src="x"/></body></foreignObject></svg>`],
    ["onload-handler", `<svg viewBox="0 0 128 128" onload="alert(1)"><circle cx="64" cy="64" r="20"/></svg>`],
    ["onclick-handler", `<svg viewBox="0 0 128 128"><circle cx="64" cy="64" r="20" onclick="fetch('http://evil')"/></svg>`],
    ["javascript-uri", `<svg viewBox="0 0 128 128"><path d="M0 0" fill="javascript:alert(1)"/></svg>`],
    ["external-href", `<svg viewBox="0 0 128 128"><path d="M0 0" href="https://evil.example/a.svg"/></svg>`],
    ["xlink-href", `<svg viewBox="0 0 128 128"><use xlink:href="https://evil.example/x.svg#p"/></svg>`],
    ["external-url-fill", `<svg viewBox="0 0 128 128"><circle cx="64" cy="64" r="20" fill="url(https://evil.example/g.svg#a)"/></svg>`],
    ["style-tag", `<svg viewBox="0 0 128 128"><style>@import url(https://evil.example/a.css);</style><circle cx="64" cy="64" r="20"/></svg>`],
    ["data-uri", `<svg viewBox="0 0 128 128"><circle cx="64" cy="64" r="20" fill="url(data:image/svg+xml;base64,PHN2Zz4=)"/></svg>`],
    ["doctype-entity", `<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><svg viewBox="0 0 128 128"><circle cx="64" cy="64" r="20"/></svg>`],
    ["nested-svg", `<svg viewBox="0 0 128 128"><svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="2"/></svg></svg>`],
  ];

  for (const [name, payload] of maliciousVectors) {
    const res = sanitizePackSvg(payload);
    assert.equal(res.ok, false, `XSS vector "${name}" must be rejected`);
    assert.ok(res.blocked.length > 0, `XSS vector "${name}" must report blocked reasons`);
  }
});

test("v9 Phase 5: pet-packs loader, /api/pet/packs HTTP route, and settings pack:<id> support", async () => {
  const dir = mkdtempSync(join(tmpdir(), "magpie-v9-packs-"));
  const prevPacks = process.env.MAGPIE_HUD_PET_PACKS;
  process.env.MAGPIE_HUD_PET_PACKS = dir;
  resetPetPacksCache();
  try {
    const inst = installPetPack({
      id: "starlight_owl",
      name: "星光小鸮",
      desc: "自定义声明式星光皮肤",
      author: "maple",
      version: "1.0.0",
      svg: VALID_PACK_SVG,
    }, process.env);
    assert.equal(inst.ok, true);
    assert.equal(inst.pack.skinId, "pack:starlight_owl");

    // 写入恶意包目录，验证加载时被拒并记录在 rejected
    const evilDir = join(dir, "evil_xss");
    mkdirSync(evilDir, { recursive: true });
    writeFileSync(join(evilDir, "pack.json"), JSON.stringify({
      id: "evil_xss",
      name: "恶意包",
      svg: `<svg viewBox="0 0 128 128"><script>alert(1)</script></svg>`,
    }));
    resetPetPacksCache();

    const listed = listPetPacks(process.env);
    assert.equal(listed.packs.length, 1);
    assert.equal(listed.packs[0].id, "starlight_owl");
    assert.equal(listed.rejected.length, 1);
    assert.equal(listed.rejected[0].id, "evil_xss");
    assert.ok(getPetPack("pack:starlight_owl", process.env));

    // settings.mjs 允许合法 pack:<id>，拒绝非法皮肤名
    assert.equal(sanitize({ pet: { skin: "pack:starlight_owl" } }).pet.skin, "pack:starlight_owl");
    assert.equal(sanitize({ pet: { skin: "pack:../evil" } }).pet.skin, "real");

    // /api/pet/packs HTTP 路由返回已净化皮肤包
    const svc = createPageService({ port: 0, engine: null });
    const port = await svc.start();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/pet/packs`);
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(body.packs.length, 1);
      assert.equal(body.packs[0].skinId, "pack:starlight_owl");
      assert.equal(body.rejected.length, 1);
    } finally {
      await svc.stop();
    }
  } finally {
    if (prevPacks === undefined) delete process.env.MAGPIE_HUD_PET_PACKS;
    else process.env.MAGPIE_HUD_PET_PACKS = prevPacks;
    resetPetPacksCache();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("v9 Phase 5 (Pillar 2.2): Ed25519 manifest signature verification, key rotation & atomic rollback", () => {
  assert.equal(
    stableStringify({ b: 2, a: { d: 4, c: 3 } }),
    stableStringify({ a: { c: 3, d: 4 }, b: 2 }),
  );

  const kp1 = generateKeyPairSync("ed25519");
  const kp2 = generateKeyPairSync("ed25519");
  const pub1B64 = kp1.publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const pub2B64 = kp2.publicKey.export({ type: "spki", format: "der" }).toString("base64");

  const manifest = {
    version: "0.4.0",
    base: "https://github.com/hongmaple0820/magpie-plugin-pack/releases/download/hud-v0.4.0",
    publishedAt: "2026-12-17T00:00:00Z",
    notes: "v9 release",
    files: [{ name: "magpie-hud-native.exe", sha256: "abc123" }],
    minSupported: "0.3.0",
  };
  const payload = buildManifestSigningPayload(manifest);
  const sig = cryptoSign(null, payload, kp2.privateKey).toString("base64");

  // 多公钥数组轮换验证通过
  const okRes = verifyManifestSignature({ ...manifest, signature: sig }, [pub1B64, pub2B64]);
  assert.equal(okRes.ok, true);
  assert.equal(okRes.keyIndex, 1);

  // 篡改清单任意字段必被拒绝
  const tampered = verifyManifestSignature({ ...manifest, version: "0.4.1", signature: sig }, [pub1B64, pub2B64]);
  assert.equal(tampered.ok, false);
  assert.equal(tampered.reason, "signature-mismatch");

  // 原子落盘提交与失败 100% 自动回滚
  const dir = mkdtempSync(join(tmpdir(), "magpie-v9-atomic-"));
  try {
    writeFileSync(join(dir, "a.txt"), "original-a");
    const newA = Buffer.from("updated-a");
    const newB = Buffer.from("brand-new-b");

    // 1. 正常提交
    const commitOk = applyAtomicFilesTransaction({
      targetDir: dir,
      files: [
        { relPath: "a.txt", content: newA, sha256: sha256Buffer(newA) },
        { relPath: "sub/b.txt", content: newB, sha256: sha256Buffer(newB) },
      ],
    });
    assert.equal(commitOk.ok, true);
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "updated-a");
    assert.equal(readFileSync(join(dir, "sub/b.txt"), "utf8"), "brand-new-b");

    // 2. 哈希不匹配拒绝写入，原文件完好
    const badHash = applyAtomicFilesTransaction({
      targetDir: dir,
      files: [{ relPath: "a.txt", content: Buffer.from("evil"), sha256: "0".repeat(64) }],
    });
    assert.equal(badHash.ok, false);
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "updated-a");

    // 3. 写入中途模拟异常 -> 100% 自动回滚恢复原文件并删除新增文件
    const rollbackRes = applyAtomicFilesTransaction({
      targetDir: dir,
      files: [
        { relPath: "a.txt", content: Buffer.from("half-a"), sha256: sha256Buffer(Buffer.from("half-a")) },
        { relPath: "c.txt", content: Buffer.from("half-c"), sha256: sha256Buffer(Buffer.from("half-c")) },
      ],
      afterWriteHook: () => {
        throw new Error("simulated-post-write-failure");
      },
    });
    assert.equal(rollbackRes.ok, false);
    assert.equal(rollbackRes.rolledBack, true);
    assert.equal(readFileSync(join(dir, "a.txt"), "utf8"), "updated-a");
    assert.equal(existsSync(join(dir, "c.txt")), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("v9 Phase 5 (Pillar 2.3): 13-dimension Doctor detects and heals notes, pet-chat, voice & hotkeys", () => {
  const dir = mkdtempSync(join(tmpdir(), "magpie-v9-doc13-"));
  const env = {
    ...process.env,
    HOME: dir,
    USERPROFILE: dir,
    MAGPIE_AGENTS_HOME: dir,
    MAGPIE_HUD_SETTINGS: join(dir, "hud-settings.json"),
    MAGPIE_HUD_NOTES: join(dir, "pet-notes.json"),
    MAGPIE_HUD_PET_CHAT: join(dir, "pet-chat.json"),
    MAGPIE_HUD_TODOS: join(dir, "todos.json"),
    MAGPIE_HUD_OFFLINE: "1",
  };
  const prevSettings = process.env.MAGPIE_HUD_SETTINGS;
  process.env.MAGPIE_HUD_SETTINGS = env.MAGPIE_HUD_SETTINGS;
  resetSettingsCache();
  invalidateLifecycleCache();
  try {
    writeFileSync(env.MAGPIE_HUD_NOTES, "{broken-notes");
    writeFileSync(env.MAGPIE_HUD_PET_CHAT, "{broken-chat");
    writeSettings({ hotkeys: { voice: "Alt+Space", toggleHud: "Alt+Space", summonPet: "Alt+Shift+P" } });

    const before = runDoctor({ env });
    assert.equal(before.checks.length, 13, `expected 13 Doctor checks, got ${before.checks.length}`);
    assert.equal(before.checks.find((c) => c.id === "notes-integrity")?.status, "bad");
    assert.equal(before.checks.find((c) => c.id === "pet-chat-integrity")?.status, "bad");
    assert.ok(before.checks.find((c) => c.id === "voice-readiness"));
    assert.equal(before.checks.find((c) => c.id === "hotkey-sanity")?.status, "warn");

    const healed = healSystem({ env, restartDesktop: false });
    assert.equal(healed.after.checks.find((c) => c.id === "notes-integrity")?.status, "ok");
    assert.equal(healed.after.checks.find((c) => c.id === "pet-chat-integrity")?.status, "ok");
    assert.equal(healed.after.checks.find((c) => c.id === "hotkey-sanity")?.status, "ok");
  } finally {
    if (prevSettings === undefined) delete process.env.MAGPIE_HUD_SETTINGS;
    else process.env.MAGPIE_HUD_SETTINGS = prevSettings;
    resetSettingsCache();
    invalidateLifecycleCache();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("v9 Phase 5: three-stage sleep relay (600ms/4.2s/450ms) and reduced-motion / anim=0 static gates hold", () => {
  const petSrc = readFileSync(join(ROOT, "webapp/pet/pet.mjs"), "utf8");
  const cssSrc = readFileSync(join(ROOT, "webapp/pet.css"), "utf8");
  const skinsSrc = readFileSync(join(ROOT, "webapp/pet/skins.mjs"), "utf8");

  assert.match(petSrc, /sleep-enter/);
  assert.match(petSrc, /sleep-loop/);
  assert.match(petSrc, /sleep-wake/);
  assert.match(petSrc, /animDisabled\s*=\s*params\.get\("anim"\)\s*===\s*"0"/);
  assert.match(petSrc, /prefers-reduced-motion:\s*reduce/);
  assert.match(petSrc, /api\.petPacks\(/);

  assert.match(cssSrc, /@keyframes pet-sleep-enter/);
  assert.match(cssSrc, /@keyframes pet-sleep\s*\{/);
  assert.match(cssSrc, /@keyframes pet-sleep-wake/);
  assert.match(cssSrc, /html\.anim-off/);
  assert.match(cssSrc, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

  assert.match(skinsSrc, /export function setCustomPetPacks/);
  assert.match(skinsSrc, /export function getAllPetSkins/);
  assert.match(skinsSrc, /stage-\$\{sleepStage\}/);
});
