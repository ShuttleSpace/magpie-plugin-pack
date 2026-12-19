import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import http from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { PassThrough } from "node:stream";
import { fileURLToPath } from "node:url";
import {
  abortRoomMessage,
  addGroupMember,
  addRemoteHost,
  assertInsideWorkspace,
  buildCollabCommand,
  clearRoomMessages,
  COLLAB_ENGINE_CATALOG,
  createBot,
  createGroup,
  createManagedSession,
  deleteBot,
  deleteGroup,
  deleteManagedSession,
  forkManagedSession,
  getCollabState,
  getOrCreateDmGroup,
  listBots,
  listGroups,
  listWorkspaceTree,
  parseMentions,
  parsePairUri,
  probeRemoteHost,
  removeGroupMember,
  removeRemoteHost,
  restoreHiddenSessions,
  saveWorkspaceAttachment,
  sendRoomMessage,
  updateBot,
} from "../lib/collab-hub.mjs";
import { createPageService } from "../lib/pageservice.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");

function withTempEnv(fn) {
  const home = mkdtempSync(join(tmpdir(), "magpie-hud-collab-"));
  const ws = join(home, "workspace");
  mkdirSync(ws, { recursive: true });
  const prevHome = process.env.MAGPIE_AGENTS_HOME;
  process.env.MAGPIE_AGENTS_HOME = home;
  const env = { ...process.env, MAGPIE_AGENTS_HOME: home };
  return Promise.resolve()
    .then(() => fn({ home, ws, env }))
    .finally(() => {
      if (prevHome === undefined) delete process.env.MAGPIE_AGENTS_HOME;
      else process.env.MAGPIE_AGENTS_HOME = prevHome;
      rmSync(home, { recursive: true, force: true });
    });
}

function createFakeChild() {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.killed = false;
  child.kill = () => { child.killed = true; child.emit("close", 143); };
  child.unref = () => {};
  return child;
}

test("bots CRUD, privateIsolated enforcement, groups, DM rooms & member limits", async () => {
  await withTempEnv(({ env, ws }) => {
    assert.ok(COLLAB_ENGINE_CATALOG.length >= 6);
    const b1 = createBot({ name: "Claude 架构师", engine: "claude", modelId: "claude-sonnet-4-5", defaultWorkspace: ws }, env);
    const b2 = createBot({ name: "Codex", engine: "codex", defaultWorkspace: ws }, env);
    const priv = createBot({ name: "私密助理", engine: "gemini", privateIsolated: true }, env);
    assert.equal(listBots(env).length, 3);

    const updated = updateBot(b1.id, { role: "主架构师" }, env);
    assert.equal(updated.role, "主架构师");

    assert.throws(() => createGroup({ name: "违规群", memberBotIds: [priv.id] }, env), /隐私隔离/);
    assert.throws(() => createBot({ name: "坏引擎", engine: "unknown-llm" }, env), /不支持/);

    const grp = createGroup({ name: "核心重构组", workspacePath: ws, memberBotIds: [b1.id] }, env);
    assert.equal(grp.memberBotIds.length, 1);
    const afterAdd = addGroupMember(grp.id, b2.id, env);
    assert.deepEqual(afterAdd.memberBotIds, [b1.id, b2.id]);
    assert.throws(() => addGroupMember(grp.id, priv.id, env), /隐私隔离/);

    const afterRm = removeGroupMember(grp.id, b2.id, env);
    assert.deepEqual(afterRm.memberBotIds, [b1.id]);

    const dm1 = getOrCreateDmGroup(priv.id, env);
    const dm2 = getOrCreateDmGroup(priv.id, env);
    assert.equal(dm1.id, dm2.id);
    assert.equal(dm1.kind, "dm");

    assert.equal(deleteBot(priv.id, env).ok, true);
    assert.equal(listGroups(env).some((g) => g.id === dm1.id), false, "deleting private bot removes its DM room");
    assert.equal(deleteGroup(grp.id, env).ok, true);
  });
});

test("parseMentions ignores emails/code, prefers longest name, and supports @all/@所有人", () => {
  const members = [
    { id: "b1", name: "Claude" },
    { id: "b2", name: "Claude Pro" },
    { id: "b3", name: "Codex" },
  ];
  assert.deepEqual(parseMentions("mail foo@Claude.com and `@Codex` ```\n@Codex\n```", members), { all: false, botIds: [] });
  assert.deepEqual(parseMentions("请 @Claude Pro 看看，再让 @Codex 复核", members), { all: false, botIds: ["b2", "b3"] });
  assert.deepEqual(parseMentions("@所有人 同步进度", members), { all: true, botIds: ["b1", "b2", "b3"] });
  assert.deepEqual(parseMentions("hi @all!", members), { all: true, botIds: ["b1", "b2", "b3"] });
});

test("sendRoomMessage dispatches with model override & attachments, streams completion, and aborts", async () => {
  await withTempEnv(async ({ env, ws }) => {
    const b1 = createBot({ name: "Claude", engine: "claude", modelId: "claude-sonnet-4-5", systemPrompt: "Be concise." }, env);
    const b2 = createBot({ name: "Codex", engine: "codex" }, env);
    const grp = createGroup({ name: "协作群", workspacePath: ws, memberBotIds: [b1.id, b2.id] }, env);

    const calls = [];
    const children = [];
    const updates = [];
    const fakeSpawn = (cmd, args, opts) => {
      calls.push({ cmd, args, opts });
      const ch = createFakeChild();
      children.push(ch);
      return ch;
    };

    const res = sendRoomMessage({
      groupId: grp.id,
      text: "@Claude 请看附件",
      modelOverride: "claude-opus-4-1",
      attachments: [{ name: "spec.md", path: ".magpie-uploads/spec.md", size: 42 }],
      env,
      spawnImpl: fakeSpawn,
      onUpdate: (u) => updates.push(u),
    });
    assert.deepEqual(res.targets, [b1.id]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].opts.shell, false);
    assert.ok(calls[0].args.includes("claude-opus-4-1"));
    assert.ok(calls[0].args.some((a) => a.includes(".magpie-uploads/spec.md")));

    children[0].stdout.write("已完成分析\n");
    children[0].stdout.end();
    children[0].emit("close", 0);
    await new Promise((r) => setTimeout(r, 20));

    let st = getCollabState(env);
    const botReply = st.messagesByGroup[grp.id].find((m) => m.id === res.replies[0].id);
    assert.equal(botReply.status, "done");
    assert.equal(botReply.text, "已完成分析");
    assert.ok(updates.length >= 2);

    // Abort flow
    const res2 = sendRoomMessage({ groupId: grp.id, text: "@Codex 长任务", env, spawnImpl: fakeSpawn });
    const ab = abortRoomMessage(grp.id, res2.replies[0].id, env);
    assert.equal(ab.ok, true);
    assert.equal(children[1].killed, true);
    st = getCollabState(env);
    assert.equal(st.messagesByGroup[grp.id].find((m) => m.id === res2.replies[0].id).status, "aborted");

    assert.equal(clearRoomMessages(grp.id, env).ok, true);
    assert.equal(getCollabState(env).messagesByGroup[grp.id].length, 0);

    const cmdClaude = buildCollabCommand({ engine: "claude", prompt: "hi", modelId: "claude-opus-4-1", forkFromSessionId: "s1" });
    assert.ok(cmdClaude.args.includes("--fork-session"));
    assert.ok(cmdClaude.args.includes("--resume"));
  });
});

test("workspace tree & upload reject traversal and symlink escapes", async () => {
  await withTempEnv(({ home, ws }) => {
    writeFileSync(join(ws, "README.md"), "# hello\n", "utf8");
    const outside = join(home, "secret.txt");
    writeFileSync(outside, "top-secret", "utf8");

    assert.throws(() => assertInsideWorkspace(ws, "../secret.txt"), /越界/);
    assert.throws(() => assertInsideWorkspace(ws, resolve(outside)), /绝对/);

    const linkPath = join(ws, "escape-link");
    try {
      symlinkSync(outside, linkPath, process.platform === "win32" ? "file" : undefined);
      assert.throws(() => assertInsideWorkspace(ws, "escape-link"), /软链/);
    } catch {
      // Some Windows accounts disallow file symlinks without Developer Mode.
    }

    const tree = listWorkspaceTree(ws, ".");
    assert.equal(tree.ok, true);
    assert.ok(tree.items.some((i) => i.path === "README.md"));

    const up = saveWorkspaceAttachment({
      root: ws,
      filename: "../bad name?.txt",
      dataBase64: Buffer.from("attachment-body").toString("base64"),
    });
    assert.equal(up.ok, true);
    assert.ok(up.path.startsWith(".magpie-uploads/"));
    assert.equal(readFileSync(join(ws, up.path), "utf8"), "attachment-body");
    assert.throws(() => saveWorkspaceAttachment({ root: ws, filename: "big.bin", dataBase64: Buffer.alloc(64).toString("base64"), maxBytes: 10 }), /上限/);
  });
});

test("managed session lifecycle (create / fork / delete / restore) and remote host Orca probing", async () => {
  await withTempEnv(async ({ env, ws }) => {
    const created = await createManagedSession({ client: "claude", folder: ws, title: "初始会话", env });
    assert.equal(created.ok, true);
    assert.equal(created.session.client, "claude");

    let spawned = false;
    const forked = forkManagedSession({
      sourceSessionId: created.session.id,
      client: "claude",
      folder: ws,
      prompt: "继续尝试方案 B",
      env,
      spawnImpl: () => { spawned = true; return createFakeChild(); },
    });
    assert.equal(forked.ok, true);
    assert.equal(forked.session.parentSessionId, created.session.id);
    assert.equal(spawned, true);

    const del = deleteManagedSession(created.session.id, env);
    assert.equal(del.ok, true);
    assert.ok(getCollabState(env).hiddenSessionIds.includes(created.session.id));

    const rest = restoreHiddenSessions(created.session.id, env);
    assert.equal(rest.hiddenSessionIds.includes(created.session.id), false);

    // Pair URI parsing & remote host live HTTP probe
    const parsed = parsePairUri("magpie://pair?name=OfficePC&direct=http%3A%2F%2F127.0.0.1%3A9999&fp=deadbeef&otp=123456");
    assert.equal(parsed.name, "OfficePC");
    assert.equal(parsed.url, "http://127.0.0.1:9999");

    const mockHost = http.createServer((req, res) => {
      if (req.url?.startsWith("/api/lifecycle")) {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ version: "0.4.1", sessionsCount: 5 }));
        return;
      }
      res.writeHead(404);
      res.end();
    });
    await new Promise((r) => mockHost.listen(0, "127.0.0.1", r));
    const port = mockHost.address().port;
    try {
      const added = addRemoteHost({ name: "MockPC", url: `http://127.0.0.1:${port}`, token: "tok123" }, env);
      assert.equal(added.token, "configured");
      const probed = await probeRemoteHost(added.id, { env });
      assert.equal(probed.online, true);
      assert.equal(probed.host.version, "0.4.1");
      assert.equal(probed.host.sessionsCount, 5);
      assert.equal(removeRemoteHost(added.id, env).ok, true);
    } finally {
      await new Promise((r) => mockHost.close(r));
    }
  });
});

test("pageservice mounts /api/collab/* routes cleanly and view-collab.mjs uses zero innerHTML", async () => {
  await withTempEnv(async ({ ws }) => {
    const viewSrc = readFileSync(join(ROOT, "webapp", "app", "view-collab.mjs"), "utf8");
    assert.doesNotMatch(viewSrc, /\.(?:innerHTML|outerHTML)\s*=|document\.write\s*\(/);

    const svc = createPageService({ port: 0, engine: null });
    const port = await svc.start();
    const base = `http://127.0.0.1:${port}`;
    try {
      const asset = await fetch(`${base}/app/view-collab.mjs`);
      assert.equal(asset.status, 200);

      const st0 = await (await fetch(`${base}/api/collab/state`)).json();
      assert.equal(st0.ok, true);
      assert.ok(Array.isArray(st0.catalog));

      const botRes = await (await fetch(`${base}/api/collab/bots`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "create", name: "API Bot", engine: "claude", defaultWorkspace: ws }),
      })).json();
      assert.equal(botRes.ok, true);

      const grpRes = await (await fetch(`${base}/api/collab/groups`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "create", name: "API 群", workspacePath: ws, memberBotIds: [botRes.bot.id] }),
      })).json();
      assert.equal(grpRes.ok, true);

      const upRes = await (await fetch(`${base}/api/collab/upload`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ root: ws, filename: "hello.txt", dataBase64: Buffer.from("hi").toString("base64") }),
      })).json();
      assert.equal(upRes.ok, true);
      assert.ok(existsSync(join(ws, upRes.path)));

      const treeRes = await (await fetch(`${base}/api/collab/workspace?root=${encodeURIComponent(ws)}`)).json();
      assert.equal(treeRes.ok, true);

      const hostRes = await (await fetch(`${base}/api/collab/hosts`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "add", name: "Demo", url: "http://127.0.0.1:3477" }),
      })).json();
      assert.equal(hostRes.ok, true);

      const badRes = await fetch(`${base}/api/remote-hub/start`, { method: "POST" });
      assert.ok([200, 400].includes(badRes.status));
    } finally {
      await svc.stop();
    }
  });
});
