import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installClaudeHooks } from "../lib/claude-hooks.mjs";
import { answerAsk, beat, pendingAsks } from "../lib/channel.mjs";

function makeTempEnv() {
  const dir = mkdtempSync(join(tmpdir(), "magpie-hud-cc-block-"));
  const home = join(dir, "home");
  const ch = join(dir, "channel");
  mkdirSync(join(home, ".claude"), { recursive: true });
  mkdirSync(ch, { recursive: true });
  return {
    dir,
    home,
    ch,
    env: { ...process.env, MAGPIE_AGENTS_HOME: home, MAGPIE_HUD_CHANNEL: ch },
    cleanup: () => rmSync(dir, { recursive: true, force: true }),
  };
}

function runHookProcess(scriptPath, eventName, stdinObj, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath, eventName], {
      env,
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d.toString("utf8"); });
    child.stderr.on("data", (d) => { stderr += d.toString("utf8"); });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(JSON.stringify(stdinObj));
  });
}

async function waitForAsk(chDir, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const asks = pendingAsks(chDir);
    if (asks.length > 0) return asks[0];
    await new Promise((r) => setTimeout(r, 30));
  }
  throw new Error("Timed out waiting for ask file in " + chDir);
}

test("Claude PermissionRequest 阻塞审批：远程允许一次后输出官方 allow JSON 并原子清理文件", async () => {
  const ctx = makeTempEnv();
  try {
    const inst = installClaudeHooks(ctx.ch, ctx.env);
    assert.equal(inst.ok, true);
    assert.equal(beat(ctx.ch), true);

    const hookPromise = runHookProcess(
      inst.status.scriptPath,
      "PermissionRequest",
      {
        session_id: "sess-allow-1",
        cwd: ctx.dir,
        tool_name: "Bash",
        tool_input: { command: "npm test" },
        message: "Run unit tests",
      },
      ctx.env,
    );

    const ask = await waitForAsk(ctx.ch);
    assert.equal(ask.blocking, true);
    assert.equal(ask.toolName, "Bash");
    assert.equal(ask.cwd, ctx.dir);

    const ans = answerAsk(ask.id, "allowed-once", ctx.ch, { by: "mobile" });
    assert.equal(ans.ok, true);

    const res = await hookPromise;
    assert.equal(res.code, 0, res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.deepEqual(parsed, {
      hookSpecificOutput: {
        hookEventName: "PermissionRequest",
        decision: { behavior: "allow" },
      },
    });
    assert.equal(readdirSync(join(ctx.ch, "asks")).length, 0);
  } finally {
    ctx.cleanup();
  }
});

test("Claude PermissionRequest 阻塞审批：拒绝并附纠偏理由透传到 decision.message", async () => {
  const ctx = makeTempEnv();
  try {
    const inst = installClaudeHooks(ctx.ch, ctx.env);
    assert.equal(inst.ok, true);
    assert.equal(beat(ctx.ch), true);

    const hookPromise = runHookProcess(
      inst.status.scriptPath,
      "PermissionRequest",
      {
        session_id: "sess-deny-1",
        cwd: ctx.dir,
        tool_name: "Edit",
        tool_input: { file_path: "test/app.test.mjs" },
        message: "Edit test file",
      },
      ctx.env,
    );

    const ask = await waitForAsk(ctx.ch);
    const ans = answerAsk(ask.id, "rejected", ctx.ch, {
      by: "mobile",
      feedback: "不要修改测试文件，请修复源码",
    });
    assert.equal(ans.ok, true);

    const res = await hookPromise;
    assert.equal(res.code, 0, res.stderr);
    const parsed = JSON.parse(res.stdout);
    assert.deepEqual(parsed, {
      hookSpecificOutput: {
        hookEventName: "PermissionRequest",
        decision: {
          behavior: "deny",
          message: "不要修改测试文件，请修复源码",
        },
      },
    });
  } finally {
    ctx.cleanup();
  }
});

test("跨端单调栅栏锁：同一阻塞审批二次应答被拒绝并返回 ALREADY_ANSWERED", async () => {
  const ctx = makeTempEnv();
  try {
    const inst = installClaudeHooks(ctx.ch, ctx.env);
    assert.equal(inst.ok, true);
    assert.equal(beat(ctx.ch), true);

    const hookPromise = runHookProcess(
      inst.status.scriptPath,
      "PermissionRequest",
      { session_id: "sess-race-1", tool_name: "Bash", tool_input: { command: "npm test" } },
      ctx.env,
    );

    const ask = await waitForAsk(ctx.ch);
    const first = answerAsk(ask.id, "allowed-once", ctx.ch, { by: "wrist" });
    assert.equal(first.ok, true);
    const second = answerAsk(ask.id, "rejected", ctx.ch, { by: "mobile" });
    assert.equal(second.ok, false);
    assert.equal(second.code, "ALREADY_ANSWERED");

    const res = await hookPromise;
    assert.equal(res.code, 0);
    assert.equal(JSON.parse(res.stdout).hookSpecificOutput.decision.behavior, "allow");
  } finally {
    ctx.cleanup();
  }
});

test("Fail-open 保护：无 HUD 心跳时立即非阻塞退出，不卡死 Claude Code", async () => {
  const ctx = makeTempEnv();
  try {
    const inst = installClaudeHooks(ctx.ch, ctx.env);
    assert.equal(inst.ok, true);
    const t0 = Date.now();
    const res = await runHookProcess(
      inst.status.scriptPath,
      "PermissionRequest",
      { session_id: "sess-no-hud", tool_name: "Bash", tool_input: { command: "ls" } },
      ctx.env,
    );
    assert.equal(res.code, 0);
    assert.equal(res.stdout.trim(), "");
    assert.ok(Date.now() - t0 < 2000, "should return immediately without blocking");
    const asks = pendingAsks(ctx.ch);
    assert.equal(asks.length, 1);
    assert.equal(asks[0].blocking, false);
  } finally {
    ctx.cleanup();
  }
});

test("Fail-open 超时保护：等待超时后自动清理 ask 文件并交回终端", async () => {
  const ctx = makeTempEnv();
  try {
    const inst = installClaudeHooks(ctx.ch, ctx.env);
    assert.equal(inst.ok, true);
    assert.equal(beat(ctx.ch), true);
    const res = await runHookProcess(
      inst.status.scriptPath,
      "PermissionRequest",
      { session_id: "sess-timeout", tool_name: "Bash", tool_input: { command: "ls" } },
      { ...ctx.env, MAGPIE_HUD_HOOK_WAIT_MS: "250" },
    );
    assert.equal(res.code, 0);
    assert.equal(res.stdout.trim(), "");
    assert.equal(existsSync(join(ctx.ch, "asks")) && readdirSync(join(ctx.ch, "asks")).length, 0);
  } finally {
    ctx.cleanup();
  }
});
