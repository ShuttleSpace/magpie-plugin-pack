import test from "node:test";
import assert from "node:assert/strict";
import { buildLaunchArgs, resolveProxy } from "../lib/weblogin/browser.mjs";
import { cookieMatchesDomains, describeNetError } from "../lib/weblogin/cdp.mjs";
import { WEB_LOGIN_CHANNELS, webLoginChannel } from "../lib/weblogin/channels.mjs";
import { buildResult } from "../lib/weblogin/index.mjs";

test("weblogin browser: resolves proxy env and builds launch args with offscreen option", () => {
  assert.equal(resolveProxy({ HTTPS_PROXY: "http://127.0.0.1:7890" }), "http://127.0.0.1:7890");
  assert.equal(
    resolveProxy({ MAGPIE_NEST_PROXY: "socks5://127.0.0.1:1080", HTTPS_PROXY: "http://127.0.0.1:7890" }),
    "socks5://127.0.0.1:1080",
  );

  const args = buildLaunchArgs({
    profileDir: "/tmp/p",
    port: 9222,
    startUrl: "https://chat.deepseek.com",
    offscreen: true,
    proxy: "http://127.0.0.1:7890",
  });
  assert.ok(args.includes("--proxy-server=http://127.0.0.1:7890"));
  assert.ok(args.includes("--window-position=-32000,-32000"));
  assert.ok(args.includes("--remote-debugging-port=9222"));
  assert.equal(args.at(-1), "https://chat.deepseek.com");
});

test("weblogin browser: headless launch uses a normal Chrome user agent", () => {
  const args = buildLaunchArgs({
    profileDir: "/tmp/p",
    port: 9222,
    startUrl: "https://chatgpt.com/",
    headless: true,
    proxy: "",
  });
  assert.ok(args.includes("--headless=new"));
  const ua = args.find((a) => a.startsWith("--user-agent="));
  assert.ok(ua && !/HeadlessChrome/.test(ua));
  assert.match(ua, /Chrome\/\d+\./);
  assert.ok(!args.includes("--window-position=-32000,-32000"));
});

test("weblogin cdp: matches sibling subdomain cookies and explains net errors", () => {
  assert.equal(cookieMatchesDomains(".chat.qwen.ai", ["qwen.ai"]), true);
  assert.equal(cookieMatchesDomains("qwen.ai", ["qwen.ai"]), true);
  assert.equal(cookieMatchesDomains("evilqwen.ai", ["qwen.ai"]), false);

  const hint = describeNetError("net::ERR_CONNECTION_TIMED_OUT", "https://chatgpt.com");
  assert.match(hint, /国际代理/);
  assert.match(hint, /chatgpt\.com/);
});

test("weblogin channels: registers 10 channels including deepseek-web and chatgpt-web with JSON packing", () => {
  assert.equal(Object.keys(WEB_LOGIN_CHANNELS).length, 10);
  const ds = webLoginChannel("deepseek-web");
  assert.ok(ds);
  const dsRes = buildResult("ds-tok-1234567890123456", ds, {
    cookieJar: "a=1; b=2",
    extraHeaders: { "x-hif-dliq": "d1", "x-client-version": "2.5.0" },
    userAgent: "Chrome/145",
  });
  const dsParsed = JSON.parse(dsRes.access);
  assert.equal(dsParsed.token, "ds-tok-1234567890123456");
  assert.equal(dsParsed.cookie, "a=1; b=2");
  assert.equal(dsParsed.hifDliq, "d1");
  assert.equal(dsParsed.clientVersion, "2.5.0");
  assert.equal(dsParsed.userAgent, "Chrome/145");

  const gpt = webLoginChannel("chatgpt-web");
  assert.ok(gpt);
  const gptRes = buildResult("eyJ-chatgpt-token-123456", gpt, {
    cookieJar: "__Secure-next-auth=1",
    extraHeaders: { "oai-device-id": "dev-1" },
    userAgent: "Chrome/145",
  });
  const gptParsed = JSON.parse(gptRes.access);
  assert.equal(gptParsed.accessToken, "eyJ-chatgpt-token-123456");
  assert.equal(gptParsed.deviceId, "dev-1");
  assert.equal(gptParsed.cookie, "__Secure-next-auth=1");
});
