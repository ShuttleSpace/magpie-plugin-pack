// 回归：webapp 的静态资源与模块必须「真能加载」。
//
// 背景（2026-12-05 现场故障）：
//   1) app/view-settings.mjs 在同一函数作用域里用 const 声明了两次 modeSeg，
//      整个模块抛 SyntaxError: Identifier 'modeSeg' has already been declared，
//      /app.js 链条直接断掉 —— 面板一片空白、导航不渲染、状态永远「连接中…」。
//      之前的「named imports 对齐」测试只比 import/export 文本，抓不到这类语法错误。
//   2) app.html / hud.html / pet.html 里写的是根绝对路径（/app.css、/shared/tokens.css）。
//      直连 127.0.0.1:3477 时没事；但 magpie web 会把页面反代到
//      /_magpie/plugin/<token>/_magpie/service/ —— 那时 "/app.css" 会打到 magpie 自己的
//      GUI 上 404，样式与模块全部 404，表现同样是「页面加载不出来」。
import test from "node:test";
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pageBase, pageUrl } from "../webapp/shared/api.mjs";

const execFileAsync = promisify(execFile);

const PLUGIN_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const WEBAPP = join(PLUGIN_ROOT, "webapp");

function walk(dir, out = []) {
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, ent.name);
    if (ent.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

test("every webapp script parses cleanly (no duplicate declarations)", async () => {
  const scripts = walk(WEBAPP).filter((p) => p.endsWith(".mjs") || p.endsWith(".js"));
  assert.ok(scripts.length >= 20, "webapp 应包含全部前端模块");
  const broken = [];
  // 限流并发（6 路）执行 node --check，避免在全量测试高并发下串行 40 次进程创建拖慢总耗时
  let idx = 0;
  const worker = async () => {
    while (idx < scripts.length) {
      const file = scripts[idx++];
      try {
        await execFileAsync(process.execPath, ["--check", file], { encoding: "utf8", windowsHide: true });
      } catch (error) {
        broken.push(`${file}: ${String(error.stderr || error.message).trim()}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, scripts.length) }, () => worker()));
  assert.deepEqual(broken, [], "webapp 模块存在语法错误，浏览器会整包加载失败");
});

test("HTML entry pages use relative asset paths so the magpie service proxy keeps working", () => {
  const pages = ["app.html", "hud.html", "pet.html"];
  for (const name of pages) {
    const html = readFileSync(join(WEBAPP, name), "utf8");
    const refs = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    assert.ok(refs.length >= 3, `${name} 应至少引用 tokens.css、自身样式与入口脚本`);
    const absolute = refs.filter((r) => r.startsWith("/"));
    assert.deepEqual(
      absolute,
      [],
      `${name} 里不能用根绝对路径（反代到 /_magpie/plugin/<token>/_magpie/service/ 后会 404）：${absolute.join(", ")}`,
    );
    // 反向确认：直接以 "/" 开头的内联脚本/样式同样禁止
    assert.equal(/url\(\s*["']?\//.test(html), false, `${name} 的 CSS 引用也不该是根绝对路径`);
  }
});

test("app.html ships a non-module boot guard so blank pages become a visible message", () => {
  const html = readFileSync(join(WEBAPP, "app.html"), "utf8");
  // 守卫必须先于 module 脚本、且不能是 type="module"（模块解析失败会连带它一起死）
  const guardIdx = html.indexOf('src="boot-guard.js"');
  const appIdx = html.indexOf('src="app.js"');
  assert.ok(guardIdx > -1, "app.html 必须引用 boot-guard.js");
  assert.ok(appIdx > guardIdx, "boot-guard.js 必须排在 app.js 之前");
  const guardTag = html.slice(html.lastIndexOf("<script", guardIdx), html.indexOf(">", guardIdx) + 1);
  assert.equal(
    /type\s*=\s*"module"/.test(guardTag),
    false,
    "boot-guard 必须是普通脚本，否则它会和出问题的模块一起挂掉",
  );

  // 守卫自身必须能通过语法检查，且真的挂了错误与超时两道兜底
  const guardSrc = readFileSync(join(WEBAPP, "boot-guard.js"), "utf8");
  execFileSync(process.execPath, ["--check", join(WEBAPP, "boot-guard.js")], { encoding: "utf8", stdio: "pipe" });
  assert.match(guardSrc, /addEventListener\("error"/, "要抓同步脚本/资源错误");
  assert.match(guardSrc, /unhandledrejection/, "要抓未处理的异步错误");
  assert.match(guardSrc, /6000/, "要有「N 秒内没渲染」的兜底提示");
});

test("page service serves boot-guard.js from its static whitelist", async () => {
  const { createPageService } = await import("../lib/pageservice.mjs");
  const service = createPageService({ port: 0, engine: null });
  const port = await service.start();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/boot-guard.js`, { headers: { origin: "null" } });
    assert.equal(res.status, 200, "白名单没有登记 boot-guard.js 的话浏览器会拿到 404");
    assert.match(res.headers.get("content-type") || "", /javascript/);
    const body = await res.text();
    assert.ok(body.includes("unhandledrejection"), "返回的应是真正的守卫脚本");
  } finally {
    await service.stop();
  }
});

test("pageUrl keeps the reverse-proxy prefix so in-page links open the right place", () => {
  const saved = globalThis.location;
  try {
    // 1) 直连服务：页面就在根目录
    globalThis.location = { origin: "http://127.0.0.1:3477", pathname: "/app.html" };
    assert.equal(pageBase(), "/");
    assert.equal(pageUrl("hud.html"), "http://127.0.0.1:3477/hud.html");
    assert.equal(pageUrl("?tab=intel"), "http://127.0.0.1:3477/?tab=intel");

    // 2) magpie web 反代：必须保留 /_magpie/plugin/<token>/_magpie/service/ 前缀，
    //    否则会打到 magpie 自己的 GUI 上 404
    const prefix = "/_magpie/plugin/abc123/_magpie/service/";
    globalThis.location = { origin: "http://127.0.0.1:3477", pathname: prefix };
    assert.equal(pageBase(), prefix);
    assert.equal(pageUrl("hud.html"), `http://127.0.0.1:3477${prefix}hud.html`);
    assert.equal(pageUrl("/pet.html"), `http://127.0.0.1:3477${prefix}pet.html`);
    // 反代根 "/" 页面本身
    globalThis.location = { origin: "http://127.0.0.1:3477", pathname: prefix };
    assert.equal(pageUrl(""), `http://127.0.0.1:3477${prefix}`);
  } finally {
    globalThis.location = saved;
  }
});
