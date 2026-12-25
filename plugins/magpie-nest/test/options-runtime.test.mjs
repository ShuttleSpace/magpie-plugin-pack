import { test } from "node:test";
import assert from "node:assert/strict";
import {
  browserUiOptions,
  configureNestOptions,
  nestOptions,
  wrapNestPlugin,
} from "../lib/options/runtime.mjs";
import { ChatGptWebPlugin } from "../lib/chatgpt-web/index.mjs";
import { DeepSeekWebPlugin } from "../lib/deepseek-web/index.mjs";
import { DoubaoPlugin } from "../lib/doubao/index.mjs";

test("the browser-window switch is declared for magpie's own provider editor", () => {
  const [option] = browserUiOptions();
  assert.equal(option.key, "showBrowserUi");
  assert.equal(option.default, false);
  assert.ok(option.label);
});

test("the browser-driven channels declare the switch", async () => {
  for (const plugin of [ChatGptWebPlugin, DeepSeekWebPlugin, DoubaoPlugin]) {
    const hooks = await plugin();
    const options = hooks.auth?.options ?? [];
    assert.ok(
      options.some((option) => option.key === "showBrowserUi"),
      `${hooks.auth?.provider}: 必须声明 showBrowserUi 开关`,
    );
  }
});

test("magpie's own switch wins over the package default", () => {
  const input = { magpie: { options: (provider) => (provider === "nest-chatgpt-web" ? { showBrowserUi: true } : {}) } };
  configureNestOptions({ showBrowserUi: false }, input);
  assert.equal(nestOptions("nest-chatgpt-web").showBrowserUi, true);
  // A provider that declares no switch keeps the package default.
  assert.equal(nestOptions("nest-doubao").showBrowserUi, false);
});

test("the plugin default holds when magpie hands no switch", () => {
  configureNestOptions({ showBrowserUi: true });
  assert.equal(nestOptions("nest-chatgpt-web").showBrowserUi, true);
});

test("the switch is read from every host shape", () => {
  configureNestOptions({ showBrowserUi: false }, { magpie: { options: { showBrowserUi: true } } });
  assert.equal(nestOptions("nest-chatgpt-web").showBrowserUi, true);

  configureNestOptions({ showBrowserUi: false }, {
    magpie: { options: () => ({}), option: (provider, key) => (provider === "nest-chatgpt-web" && key === "showBrowserUi" ? true : undefined) },
  });
  assert.equal(nestOptions("nest-chatgpt-web").showBrowserUi, true);

  configureNestOptions({ showBrowserUi: true }, {
    magpie: { options: () => ({ showBrowserUi: false }) },
  });
  assert.equal(nestOptions("nest-chatgpt-web").showBrowserUi, false);
});

test("a per-provider package override still applies", () => {
  configureNestOptions({ providers: { "nest-doubao": { showBrowserUi: true } } });
  assert.equal(nestOptions("nest-doubao").showBrowserUi, true);
});

test("the wrapper hands magpie's input to the option reader", async () => {
  let seen = null;
  const wrapped = wrapNestPlugin(async (input) => {
    seen = input;
    return { ok: true };
  });
  const input = { magpie: { options: () => ({ showBrowserUi: true }) } };
  const result = await wrapped(input, {});
  assert.deepEqual(result, { ok: true });
  assert.equal(seen, input);
  assert.equal(nestOptions("nest-chatgpt-web").showBrowserUi, true);
});
