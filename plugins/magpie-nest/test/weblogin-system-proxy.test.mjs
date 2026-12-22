import test from "node:test";
import assert from "node:assert/strict";
import { parseScutilProxy, systemProxy } from "../lib/weblogin/system-proxy.mjs";

const SCUTIL = `<dictionary> {
  ExceptionsList : <array> {
    0 : localhost
  }
  HTTPEnable : 1
  HTTPPort : 12334
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 12334
  HTTPSProxy : 127.0.0.1
  SOCKSEnable : 1
  SOCKSPort : 12334
  SOCKSProxy : 127.0.0.1
}`;

test("system-proxy: parses macOS scutil output with HTTPS preferred", () => {
  assert.equal(parseScutilProxy(SCUTIL), "http://127.0.0.1:12334");
  assert.equal(parseScutilProxy("HTTPEnable : 1\nHTTPProxy : 10.0.0.2\nHTTPPort : 8080"), "http://10.0.0.2:8080");
  assert.equal(parseScutilProxy("SOCCKSEnable : 0"), "");
  assert.equal(parseScutilProxy("HTTPEnable : 0\nHTTPProxy : 127.0.0.1\nHTTPPort : 12334"), "");
});

test("system-proxy: only macOS and not when disabled", () => {
  let calls = 0;
  const run = () => {
    calls += 1;
    return { status: 0, stdout: SCUTIL };
  };
  assert.equal(systemProxy({ platform: "linux", run }), "");
  assert.equal(calls, 0);
  assert.equal(systemProxy({ platform: "darwin", env: { MAGPIE_NEST_NO_SYSTEM_PROXY: "1" }, run }), "");
  assert.equal(systemProxy({ platform: "darwin", env: {}, run }), "http://127.0.0.1:12334");
  assert.equal(calls, 1);
});
