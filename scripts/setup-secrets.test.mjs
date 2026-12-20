import assert from "node:assert/strict";
import test from "node:test";
import {
  detectRepo,
  dispatchGithubWorkflow,
  encryptSecretWithPyNaCl,
  fetchGithubAdminAndPublicKey,
  getGithubTokenFromGcm,
  parseArgs,
  parseGithubRepoFromRemote,
  putGithubRepoSecret,
  resolveCloudflareToken,
  verifyCloudflareTokenAndAccount,
} from "./setup-secrets.mjs";

test("parseArgs handles defaults, explicit flags and rejects invalid values", () => {
  const def = parseArgs([]);
  assert.equal(def.dryRun, false);
  assert.equal(def.workflow, "deploy-cloudflare-pages.yml");
  assert.equal(def.ref, "main");

  const custom = parseArgs(["--repo", "hongmaple0820/magpie-plugin-pack", "--account-id=acct_1", "--dry-run", "--json"]);
  assert.equal(custom.repo, "hongmaple0820/magpie-plugin-pack");
  assert.equal(custom.accountId, "acct_1");
  assert.equal(custom.dryRun, true);
  assert.equal(custom.json, true);

  const eq = parseArgs(["--workflow=deploy-cloudflare-pages.yml", "--ref=release"]);
  assert.equal(eq.workflow, "deploy-cloudflare-pages.yml");
  assert.equal(eq.ref, "release");

  assert.throws(() => parseArgs(["--repo", "invalid"]), /owner\/name/);
  assert.throws(() => parseArgs(["--workflow", "../evil.yml"]), /工作流文件名/);
  assert.throws(() => parseArgs(["--unknown"]), /未知参数/);
});

test("resolveCloudflareToken prefers CLOUDFLARE_API_TOKEN from env and falls back to hidden input", async () => {
  const fromEnv = await resolveCloudflareToken({
    env: { CLOUDFLARE_API_TOKEN: "  env-token  " },
    readHiddenInputImpl: async () => {
      throw new Error("环境变量存在时不应提示输入");
    },
  });
  assert.deepEqual(fromEnv, { token: "env-token", source: "environment" });

  const fromStdin = await resolveCloudflareToken({
    env: {},
    readHiddenInputImpl: async () => " typed-token \n",
  });
  assert.deepEqual(fromStdin, { token: "typed-token", source: "stdin" });
});

test("parseGithubRepoFromRemote parses HTTPS and SSH remotes cleanly", () => {
  assert.equal(
    parseGithubRepoFromRemote("https://github.com/hongmaple0820/magpie-plugin-pack.git"),
    "hongmaple0820/magpie-plugin-pack",
  );
  assert.equal(parseGithubRepoFromRemote("git@github.com:hongmaple0820/magpie-plugin-pack.git"), "hongmaple0820/magpie-plugin-pack");
  assert.equal(parseGithubRepoFromRemote("ssh://git@github.com/hongmaple0820/magpie-plugin-pack.git"), "hongmaple0820/magpie-plugin-pack");
  assert.throws(() => parseGithubRepoFromRemote("https://gitlab.com/a/b.git"), /无法从 origin 解析 GitHub 仓库/);
});

test("detectRepo and GCM token helpers fail loudly without credentials", () => {
  const repo = detectRepo(process.cwd(), () => "https://github.com/hongmaple0820/magpie-plugin-pack.git\n");
  assert.equal(repo, "hongmaple0820/magpie-plugin-pack");

  const fromGcm = getGithubTokenFromGcm({
    execFileSyncImpl: (cmd) => {
      if (cmd === "git") return "protocol=https\nhost=github.com\nusername=x\npassword=gcm-token\n\n";
      throw new Error("should not fall back");
    },
  });
  assert.deepEqual(fromGcm, { token: "gcm-token", source: "git-credential-manager" });

  const fromGh = getGithubTokenFromGcm({
    execFileSyncImpl: (cmd) => {
      if (cmd === "git") throw new Error("no gcm");
      return "gh-token\n";
    },
  });
  assert.deepEqual(fromGh, { token: "gh-token", source: "gh-cli" });
  assert.throws(
    () =>
      getGithubTokenFromGcm({
        execFileSyncImpl: () => {
          throw new Error("no creds");
        },
      }),
    /未能从本机 Git Credential Manager 或 gh CLI 获取 GitHub Token/,
  );
});

test("verifyCloudflareTokenAndAccount validates token and resolves single or selected account", async () => {
  const singleFetch = async (url) => {
    if (url.includes("/user/tokens/verify")) {
      return { ok: true, status: 200, json: async () => ({ success: true, result: { status: "active" } }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ success: true, result: [{ id: "acc_single", name: "Main" }] }),
    };
  };
  const single = await verifyCloudflareTokenAndAccount({ token: "cf-test-token", fetchImpl: singleFetch });
  assert.equal(single.accountId, "acc_single");

  const multiFetch = async (url) => {
    if (url.includes("/user/tokens/verify")) {
      return { ok: true, status: 200, json: async () => ({ success: true, result: { status: "active" } }) };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        success: true,
        result: [
          { id: "acc_1", name: "One" },
          { id: "acc_2", name: "Two" },
        ],
      }),
    };
  };
  await assert.rejects(
    () => verifyCloudflareTokenAndAccount({ token: "cf-test-token", fetchImpl: multiFetch }),
    /--account-id/,
  );
  const selected = await verifyCloudflareTokenAndAccount({
    token: "cf-test-token",
    accountId: "acc_2",
    fetchImpl: multiFetch,
  });
  assert.equal(selected.accountId, "acc_2");
  await assert.rejects(
    () =>
      verifyCloudflareTokenAndAccount({
        token: "cf-test-token",
        accountId: "acc_missing",
        fetchImpl: multiFetch,
      }),
    /不在当前 Token 可访问账号列表中/,
  );
  await assert.rejects(
    () =>
      verifyCloudflareTokenAndAccount({
        token: "bad",
        fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ success: false }) }),
      }),
    /Token 校验失败/,
  );
});

test("fetchGithubAdminAndPublicKey enforces repo admin permission", async () => {
  const nonAdminFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ permissions: { admin: false, push: true } }),
  });
  await assert.rejects(
    () =>
      fetchGithubAdminAndPublicKey({
        repo: "hongmaple0820/magpie-plugin-pack",
        ghToken: "tok",
        fetchImpl: nonAdminFetch,
      }),
    /缺少 repo admin 权限/,
  );

  const adminFetch = async (url) => {
    if (url.endsWith("/actions/secrets/public-key")) {
      return { ok: true, status: 200, json: async () => ({ key_id: "kid_1", key: "cGtfYmFzZTY0" }) };
    }
    return { ok: true, status: 200, json: async () => ({ permissions: { admin: true } }) };
  };
  const out = await fetchGithubAdminAndPublicKey({
    repo: "hongmaple0820/magpie-plugin-pack",
    ghToken: "tok",
    fetchImpl: adminFetch,
  });
  assert.equal(out.keyId, "kid_1");
  assert.equal(out.publicKey, "cGtfYmFzZTY0");
});

test("encryptSecretWithPyNaCl passes secret exclusively via stdin JSON and never via argv", () => {
  let capturedArgs = null;
  let capturedInput = "";
  const mockExec = (_cmd, args, opts) => {
    capturedArgs = args;
    capturedInput = opts.input;
    return "encrypted_b64_payload\n";
  };
  const cipher = encryptSecretWithPyNaCl({
    publicKeyBase64: "cGtfYmFzZTY0",
    secretValue: "super-secret-value",
    pyCmd: { cmd: "py", prefixArgs: ["-3.12"] },
    execFileSyncImpl: mockExec,
  });
  assert.equal(cipher, "encrypted_b64_payload");
  assert.equal(capturedArgs.join(" ").includes("super-secret-value"), false);
  assert.deepEqual(JSON.parse(capturedInput), {
    public_key: "cGtfYmFzZTY0",
    value: "super-secret-value",
  });
});

test("putGithubRepoSecret and dispatchGithubWorkflow handle success and HTTP failures", async () => {
  const putOk = await putGithubRepoSecret({
    repo: "hongmaple0820/magpie-plugin-pack",
    name: "CLOUDFLARE_API_TOKEN",
    encryptedValue: "abc",
    keyId: "kid_1",
    ghToken: "tok",
    fetchImpl: async () => ({ status: 204 }),
  });
  assert.equal(putOk.stored, true);

  await assert.rejects(
    () =>
      putGithubRepoSecret({
        repo: "hongmaple0820/magpie-plugin-pack",
        name: "CLOUDFLARE_API_TOKEN",
        encryptedValue: "abc",
        keyId: "kid_1",
        ghToken: "tok",
        fetchImpl: async () => ({ status: 403 }),
      }),
    /HTTP 403/,
  );

  const triggered = await dispatchGithubWorkflow({
    repo: "hongmaple0820/magpie-plugin-pack",
    workflow: "deploy-cloudflare-pages.yml",
    ref: "main",
    ghToken: "tok",
    fetchImpl: async () => ({ status: 204 }),
  });
  assert.equal(triggered.triggered, true);

  await assert.rejects(
    () =>
      dispatchGithubWorkflow({
        repo: "hongmaple0820/magpie-plugin-pack",
        workflow: "deploy-cloudflare-pages.yml",
        ref: "main",
        ghToken: "tok",
        fetchImpl: async () => ({ status: 404 }),
      }),
    /触发工作流 deploy-cloudflare-pages\.yml 失败: HTTP 404/,
  );
});
