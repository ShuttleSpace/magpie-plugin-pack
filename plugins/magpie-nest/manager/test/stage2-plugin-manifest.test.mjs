import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import vm from "node:vm";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startNestManagerPlugin, MagpieNestManagerPlugin, PLUGIN_INFO } from "../src/server/plugin.js";

const TEST_SECRET = "{{SECRET_cctest0123456789abcdef0123456789abcdef}}";
process.env.MAGPIE_SERVICE_SECRET = TEST_SECRET;

const root = fileURLToPath(new URL("../..", import.meta.url));
const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => { server.once("error", reject); server.listen(0, "127.0.0.1", resolve); });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function rawServer(port, handler) {
  return new Promise((resolve, reject) => {
    const server = createServer(handler);
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

test("manifest declares the manager page, settings switch, icon, read permission and service port", async () => {
  assert.equal(pkg.type, "module");
  assert.equal(pkg.main, "./index.mjs");
  for (const entry of ["manager/index.mjs", "manager/page", "manager/src", "manager/web"]) {
    assert.equal(pkg.files.includes(entry), true, `package.json files must include ${entry}`);
  }
  assert.equal(pkg.files.some((entry) => entry.includes("/ui")), false, "the Vite ui workspace must not ship in the plugin tarball");
  assert.equal(pkg.magpie.permissions.includes("providers:list"), true);
  assert.equal(pkg.magpie.page.title, "Nest");
  assert.deepEqual(pkg.magpie.page.titles, {
    zh: "鹊巢",
    "zh-TW": "鵲巢",
    en: "Nest",
    ja: "ネスト",
    de: "Nest",
    ko: "둥지",
  });
  assert.equal(pkg.magpie.page.file, "manager/page/index.html");
  assert.equal(pkg.magpie.page.icon, "manager/page/icon.svg");
  assert.equal(pkg.magpie.page.service.port, 3487);
  assert.equal(pkg.magpie.page.service.option, "port");
  assert.equal(pkg.magpie.page.showWhen, "showTab");
  assert.equal(pkg.magpie.options.port, 3487);
  assert.equal(pkg.magpie.options.showTab, false);
  const panels = pkg.magpie.panels.filter((p) => p.file === "manager/page/settings.html");
  assert.deepEqual(panels.map((p) => p.slot), ["settings", "provider"]);
  for (const panel of panels) {
    assert.equal(panel.title, "Nest");
    assert.deepEqual(panel.titles, pkg.magpie.page.titles);
  }
  assert.match(pkg.magpie.icon, /^data:image\/svg\+xml;base64,/);
  for (const rel of [
    "manager/page/index.html", "manager/page/icon.svg", "manager/page/boot.js", "manager/page/boot.css",
    "manager/page/settings.html", "manager/page/settings.js", "manager/page/settings.css",
    "manager/web/index.html", "manager/web/app.js", "manager/web/styles.css", "manager/web/icon.svg",
  ]) {
    const text = await readFile(path.join(root, rel), "utf8");
    assert.ok(text.length > 0, rel);
  }
  assert.equal(pkg.dependencies, undefined, "no runtime dependencies");
  assert.equal(pkg.devDependencies, undefined);
});

test("user-visible page and panel names use the localized Nest brand", async () => {
  for (const rel of ["manager/page/index.html", "manager/page/settings.html"]) {
    const html = await readFile(path.join(root, rel), "utf8");
    assert.equal(html.includes("magpie-nest-manager"), false, `${rel} must not expose the internal service name`);
    assert.match(html, /<title>Nest<\/title>/, rel);
  }
  const web = await readFile(path.join(root, "manager/web/index.html"), "utf8");
  assert.match(web, /<title>Nest<\/title>/);
  const webApp = await readFile(path.join(root, "manager/web/app.js"), "utf8");
  assert.match(webApp, /id: "brand-name"/);
  assert.match(webApp, /id: "crumb-brand"/);
  assert.match(webApp, /function brandName\(/);
});

test("showTab can be re-enabled from the plugin settings panel while the tab is hidden", async () => {
  const source = await readFile(path.join(root, "manager/page/settings.js"), "utf8");
  const elements = {
    showTab: { checked: false, disabled: true, listeners: new Map(), addEventListener(type, fn) { this.listeners.set(type, fn); } },
    status: { textContent: "" },
    "panel-title": { textContent: "" },
    "panel-hint": { textContent: "" },
    "switch-label": { textContent: "" },
  };
  let stored = { port: 3487, showTab: false };
  const document = {
    title: "",
    documentElement: { lang: "zh-TW" },
    getElementById(id) { return elements[id] ?? null; },
  };
  const window = {
    magpie: {
      ready: Promise.resolve({ dark: false, lang: "zh-TW" }),
      options: {
        get: async () => ({ ...stored }),
        set: async (next) => { stored = { ...next }; },
      },
    },
  };
  vm.runInContext(source, vm.createContext({ window, document, console }), { filename: "page/settings.js" });
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(elements.showTab.disabled, false);
  assert.equal(elements.showTab.checked, false);
  assert.equal(document.title, "鵲巢");
  assert.equal(elements["panel-title"].textContent, "鵲巢");
  elements.showTab.checked = true;
  await elements.showTab.listeners.get("change")();
  assert.deepEqual(stored, { port: 3487, showTab: true });
  assert.equal(elements.showTab.disabled, false);
  assert.match(elements.status.textContent, /已開啟/);
});

test("page and settings entries only load external bridge scripts and have no inline code", async () => {
  for (const rel of ["manager/page/index.html", "manager/page/settings.html"]) {
    const html = await readFile(path.join(root, rel), "utf8");
    const scripts = html.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
    assert.equal(scripts.length, 2, rel);
    for (const tag of scripts) assert.match(tag, /^<script src="[^"]+"(?: defer)?><\/script>$/, rel);
    assert.match(html, /<script src="_magpie\/bridge\.js"><\/script>/, rel);
    assert.equal(/<style\b/i.test(html), false, rel);
    assert.equal(/\son[a-z]+\s*=/i.test(html), false, rel);
  }
  const settings = await readFile(path.join(root, "manager/page/settings.js"), "utf8");
  assert.match(settings, /options\.set/);
  assert.match(settings, /showTab/);
  const webHtml = await readFile(path.join(root, "manager/web/index.html"), "utf8");
  const webScripts = webHtml.match(/<script\b[^>]*>[\s\S]*?<\/script>/gi) ?? [];
  assert.equal(webScripts.length, 2);
  assert.match(webScripts[0], /^<script src="\.\.\/bridge\.js"><\/script>$/);
  assert.match(webScripts[1], /^<script type="module" src="\.\/app\.js"><\/script>$/);
});

test("manager module exports only its plugin function and the package exposes it", async () => {
  const managerEntry = await import("../index.mjs");
  assert.deepEqual(Object.keys(managerEntry), ["MagpieNestManagerPlugin"]);
  assert.equal(typeof managerEntry.MagpieNestManagerPlugin, "function");
  const entry = await import("../../index.mjs");
  assert.equal(typeof entry.MagpieNestManagerPlugin, "function");
  assert.equal(PLUGIN_INFO.defaultPort, 3487);
  assert.equal(PLUGIN_INFO.name, "magpie-nest-manager");
});

test("plugin lifecycle starts loopback service, reports identity and stops cleanly", async () => {
  const port = await freePort();
  const handle = await startNestManagerPlugin({ options: { port } });
  try {
    assert.equal(handle.running, true);
    assert.equal(handle.port, port);
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/ping`)).status, 403);
    const ping = await (await fetch(`http://127.0.0.1:${port}/api/ping`, { headers: { "X-Magpie-Host-Secret": TEST_SECRET } })).json();
    assert.equal(ping.ok, true);
    assert.equal(ping.service, "magpie-nest-manager");
    assert.equal(ping.version, PLUGIN_INFO.version);
    const same = await startNestManagerPlugin({ options: { port } });
    assert.equal(same, handle);
  } finally {
    await handle.stop();
  }
  assert.equal(handle.running, false);
  await assert.rejects(fetch(`http://127.0.0.1:${port}/api/ping`), /fetch failed|ECONNREFUSED/);
});

test("plugin rejects invalid ports and uses the single entry lifecycle", async () => {
  for (const bad of [{ port: 0 }, { port: 65536 }, { port: "abc" }, { port: 1.5 }]) {
    await assert.rejects(startNestManagerPlugin({ options: bad }), /port must be an integer/);
  }
  const port = await freePort();
  const plugin = await MagpieNestManagerPlugin(undefined, { port });
  try {
    assert.equal(plugin.name, "magpie-nest-manager");
    assert.equal(plugin.service.port, port);
    assert.equal(plugin.service.adopted, false);
    assert.equal(typeof plugin.stop, "function");
  } finally {
    await plugin.stop();
  }
});

test("plugin refuses to adopt an existing listener and leaves it running", async () => {
  for (const payload of [
    { ok: true, service: "magpie-nest-manager", version: PLUGIN_INFO.version },
    { error: "not found" },
  ]) {
    const port = await freePort();
    const foreign = await rawServer(port, (req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(payload));
    });
    try {
      await assert.rejects(startNestManagerPlugin({ options: { port }, bindRetryAttempts: 1 }), /already in use/);
      assert.equal(foreign.listening, true, "the existing listener must not be stopped");
    } finally {
      await new Promise((resolve) => foreign.close(resolve));
    }
  }
});

test("plugin starts in stock Magpie compatibility mode without the Host service secret", async () => {
  const saved = process.env.MAGPIE_SERVICE_SECRET;
  delete process.env.MAGPIE_SERVICE_SECRET;
  let handle = null;
  try {
    const port = await freePort();
    handle = await startNestManagerPlugin({ options: { port } });
    assert.equal(handle.port, port);
    const ping = await fetch(`http://127.0.0.1:${port}/api/ping`, { headers: { Origin: "null" } });
    assert.equal(ping.status, 200);
    assert.equal(ping.headers.get("access-control-allow-origin"), "*");
    assert.equal((await ping.json()).ok, true);
  } finally {
    await handle?.stop();
    process.env.MAGPIE_SERVICE_SECRET = saved;
  }
});

test("plugin entry starts the stock-compatible service when the Host secret is missing and stop releases it", async () => {
  const saved = process.env.MAGPIE_SERVICE_SECRET;
  delete process.env.MAGPIE_SERVICE_SECRET;
  const port = await freePort();
  let plugin = null;
  try {
    plugin = await MagpieNestManagerPlugin(undefined, { port });
    assert.equal(plugin.name, "magpie-nest-manager");
    assert.equal(plugin.unavailable, undefined);
    assert.equal(plugin.service?.port, port);
    assert.equal(typeof plugin.stop, "function");
    const ping = await fetch(`http://127.0.0.1:${port}/api/ping`);
    assert.equal(ping.status, 200);
  } finally {
    await plugin?.stop?.();
    process.env.MAGPIE_SERVICE_SECRET = saved;
  }
  await assert.rejects(fetch(`http://127.0.0.1:${port}/api/ping`), /fetch failed|ECONNREFUSED/);
});
