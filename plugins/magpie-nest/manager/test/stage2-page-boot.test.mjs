import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../page/boot.js", import.meta.url), "utf8");

function element(hidden = false) {
  const listeners = new Map();
  return {
    textContent: "",
    hidden,
    addEventListener(type, fn) {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    click() {
      for (const fn of listeners.get("click") ?? []) fn();
    },
  };
}

function runBoot({ hostname = "127.0.0.1", href, origin, magpie = {} } = {}) {
  const elements = { said: element(), detail: element(), retry: element(true) };
  const timers = [];
  const pageHref = href || `http://${hostname}/`;
  const location = {
    hostname,
    href: pageHref,
    origin: origin || new URL(pageHref).origin,
    portrait: false,
    replaced: null,
    reloaded: 0,
    replace(url) { this.replaced = url; },
    reload() { this.reloaded += 1; },
  };
  const window = { magpie };
  const document = {
    title: "",
    documentElement: { lang: "en" },
    body: { contains(node) { return node === elements.said; } },
    getElementById(id) { return elements[id]; },
  };
  const context = vm.createContext({
    window,
    document,
    location,
    URL,
    TextEncoder,
    btoa,
    console,
    setTimeout(fn, ms) {
      const timer = { fn, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimeout(timer) { if (timer) timer.cleared = true; },
  });
  vm.runInContext(source, context, { filename: "page/boot.js" });
  return { elements, timers, location, window, document };
}

const settle = () => new Promise((resolve) => setImmediate(resolve));
const HOST_BRIDGE = { request: async () => new Response() };

test("page boot navigates the Host bridge service path with validated provider metadata", async () => {
  const run = runBoot({
    href: "http://wails.localhost/_magpie/plugin/tok/page/index.html",
    magpie: {
      ready: Promise.resolve({ dark: true }),
      service: "http://wails.localhost/_magpie/plugin/tok/_magpie/service/",
      bridge: HOST_BRIDGE,
      options: { get: async () => ({ port: 4601 }) },
      read: async (name) => {
        assert.equal(name, "providers:list");
        return [
          { id: " p1 ", name: " Provider One ", icon: { src: "data:image/svg+xml;base64,SECRET" } },
          { id: "p1", name: "Duplicate" },
          { id: "", name: "No id" },
          null,
          { id: "p2", name: "" },
          { id: "p3", name: "x".repeat(300) },
        ];
      },
    },
  });
  await settle();
  await settle();
  assert.match(run.location.replaced, /^http:\/\/wails\.localhost\/_magpie\/plugin\/tok\/_magpie\/service\/\?source=magpie-page#boot=/);
  const token = run.location.replaced.split("#boot=")[1];
  const payload = JSON.parse(Buffer.from(token.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  assert.deepEqual(payload, {
    theme: "dark",
    providers: [
      { id: "p1", name: "Provider One" },
      { id: "p2", name: "p2" },
      { id: "p3", name: "x".repeat(160) },
    ],
  });
  assert.equal(run.elements.retry.hidden, true);
  assert.equal(run.elements.said.textContent, "");
  assert.equal(run.timers.filter((t) => !t.cleared).length, 0);
});

test("page boot normalizes Web service URL and avoids loopback navigation", async () => {
  const run = runBoot({
    hostname: "magpie.example",
    href: "https://magpie.example/_magpie/plugin/tok/page/index.html",
    magpie: {
      ready: Promise.resolve({ dark: false }),
      service: "https://magpie.example/_magpie/plugin/tok/_magpie/service?stale=1#old",
      bridge: HOST_BRIDGE,
      options: { get: async () => ({}) },
      read: async () => { throw new Error("read denied"); },
    },
  });
  await settle();
  await settle();
  assert.equal(
    run.location.replaced,
    "https://magpie.example/_magpie/plugin/tok/_magpie/service/?source=magpie-page#boot=" +
      run.location.replaced.split("#boot=")[1],
  );
  const token = run.location.replaced.split("#boot=")[1];
  const payload = JSON.parse(Buffer.from(token.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  assert.deepEqual(payload, { theme: "light", providers: [] });
});

test("page boot localizes the page name and errors from the Host language", async () => {
  const run = runBoot({
    magpie: {
      ready: Promise.resolve({ lang: "zh-TW" }),
      service: "javascript:alert(1)",
      bridge: HOST_BRIDGE,
      options: { get: async () => ({ port: 4100 }) },
    },
  });
  await settle();
  await settle();
  assert.equal(run.document.title, "鵲巢");
  assert.match(run.elements.said.textContent, /無效服務位址/);
});

test("page boot on official Magpie Desktop navigates to the loopback service", async () => {
  const run = runBoot({
    magpie: { ready: Promise.resolve({}), options: { get: async () => ({ port: 4100 }) } },
  });
  await settle();
  await settle();
  assert.equal(
    run.location.replaced,
    "http://127.0.0.1:4100/?source=magpie-page#boot=eyJ0aGVtZSI6bnVsbCwicHJvdmlkZXJzIjpbXX0",
  );
  assert.equal(run.elements.retry.hidden, true);
  assert.equal(run.timers.every((t) => t.cleared), true);
});

test("page boot on official Magpie Web navigates the same-origin proxied service", async () => {
  const run = runBoot({
    magpie: {
      ready: Promise.resolve({}),
      service: "http://127.0.0.1/_magpie/plugin/tok/_magpie/service/",
      options: { get: async () => ({ port: 4100 }) },
      read: async () => [],
    },
  });
  await settle();
  await settle();
  assert.equal(
    run.location.replaced,
    "http://127.0.0.1/_magpie/plugin/tok/_magpie/service/?source=magpie-page#boot=eyJ0aGVtZSI6bnVsbCwicHJvdmlkZXJzIjpbXX0",
  );
  assert.equal(run.elements.retry.hidden, true);
});

test("page boot fails closed when a bridged Host omits the service address", async () => {
  const run = runBoot({
    magpie: { ready: Promise.resolve({}), bridge: HOST_BRIDGE, options: { get: async () => ({ port: 4100 }) } },
  });
  await settle();
  await settle();
  assert.equal(run.location.replaced, null);
  assert.equal(run.elements.retry.hidden, false);
  assert.match(run.elements.said.textContent, /could not find its local service/);
});

test("page boot times out unanswered bridge reads and ignores late resolution", async () => {
  let resolveReady;
  const ready = new Promise((resolve) => { resolveReady = resolve; });
  const run = runBoot({
    magpie: { ready, options: { get: async () => ({ port: 4200 }) } },
  });
  await settle();
  const active = run.timers.find((t) => !t.cleared);
  assert.ok(active);
  assert.equal(active.ms, 5000);
  active.fn();
  assert.equal(run.elements.retry.hidden, false);
  assert.match(run.elements.said.textContent, /did not answer/);
  resolveReady({ dark: true });
  await settle();
  await settle();
  assert.equal(run.location.replaced, null);
  assert.equal(run.elements.retry.hidden, false);
});

test("page boot rejects malformed service URLs and retry reloads the page", async () => {
  const run = runBoot({
    magpie: {
      ready: Promise.resolve({}),
      service: "http://",
      bridge: HOST_BRIDGE,
      options: { get: async () => ({}) },
      read: async () => [],
    },
  });
  await settle();
  await settle();
  assert.equal(run.location.replaced, null);
  assert.match(run.elements.said.textContent, /invalid service address/);
  run.elements.retry.click();
  assert.equal(run.location.reloaded, 1);
});

test("page boot rejects a non-same-origin bridge service string", async () => {
  const run = runBoot({
    magpie: { ready: Promise.resolve({}), service: "javascript:alert(1)", bridge: HOST_BRIDGE, options: { get: async () => ({ port: 4301 }) }, read: async () => [] },
  });
  await settle();
  await settle();
  assert.equal(run.location.replaced, null);
  assert.equal(run.elements.retry.hidden, false);
  assert.match(run.elements.said.textContent, /invalid service address/);
});

test("page boot caps provider catalogue at 200 entries", async () => {
  const providers = Array.from({ length: 230 }, (_, i) => ({ id: `p${i}`, name: `Prov ${i}` }));
  const run = runBoot({
    magpie: {
      ready: Promise.resolve({}),
      service: "http://127.0.0.1/_magpie/plugin/tok/_magpie/service/",
      bridge: HOST_BRIDGE,
      options: { get: async () => ({ port: 4300 }) },
      read: async () => providers,
    },
  });
  await settle();
  await settle();
  const token = run.location.replaced.split("#boot=")[1];
  const payload = JSON.parse(Buffer.from(token.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"));
  assert.equal(payload.providers.length, 200);
  assert.equal(payload.providers[199].id, "p199");
});
