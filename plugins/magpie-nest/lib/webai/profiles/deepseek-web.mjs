import { BLOCKS_JS } from "../answer-markdown.mjs";

function js(value) {
  return JSON.stringify(value);
}

export const deepseekWebAiProfile = Object.freeze({
  id: "deepseek-web",
  label: "deepseek-web",
  providerId: "nest-deepseek-web",
  channelId: "deepseek-web",
  url: "https://chat.deepseek.com/",
  targetDomains: ["chat.deepseek.com", "deepseek.com"],
  tokenKeys: [],
  loginWaitMs: 10000,
  submitTimeoutMs: 30000,
  responseTimeoutMs: 180000,
  pollIntervalMs: 500,
  settleMs: 1000,
  afterNavigateMs: 1800,
  loginRequiredMessage: "chat.deepseek.com 未登录，请先在 magpie 中完成 DeepSeek 网页登录",
  scripts: {
    loginCheck() {
      return `(function () {
        var input = document.querySelector(${js('textarea, div[role="textbox"][contenteditable="true"]')});
        var login = document.querySelector(${js('a[href*="login"], button[data-testid*="login"], [class*="login"]')});
        if (input) return true;
        if (login) return false;
        return Boolean(document.querySelector('div.ds-markdown, [class*="chat"], textarea'));
      })()`;
    },
    submit(prompt) {
      return `(async function () {
        var prompt = ${js(prompt)};
        var input = document.querySelector(${js('textarea')}) || document.querySelector(${js('div[role="textbox"][contenteditable="true"]')});
        if (!input) return { ok: false, reason: "PROMPT_INPUT_NOT_FOUND" };
        input.focus();
        if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
          var proto = input instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
          var setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
          if (setter) setter.call(input, prompt); else input.value = prompt;
        } else {
          input.textContent = prompt;
        }
        input.dispatchEvent(new InputEvent("input", { bubbles: true, data: prompt, inputType: "insertText" }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise(function (r) { setTimeout(r, 150); });
        var send = document.querySelector(${js('div[role="button"].ds-button--primary, div.ds-button.ds-button--primary[role="button"], button[type="submit"]')});
        if (send && !send.getAttribute("aria-disabled") && !send.disabled) {
          send.click();
        } else {
          input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true }));
          input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true }));
        }
        return { ok: true };
      })()`;
    },
    read() {
      return `(function () {
        var nodes = Array.from(document.querySelectorAll(${js('div.ds-markdown, .ds-markdown, [data-message-author-role="assistant"] .markdown')}));
        var last = nodes[nodes.length - 1];
        var text = last ? String(last.innerText || last.textContent || "").trim() : "";
        var stop = document.querySelector(${js('button[aria-label*="Stop"], button[aria-label*="停止"], [aria-label*="停止生成"], .ds-icon-button--danger, div[role="button"][aria-label*="stop" i]')});
        var generating = Boolean(stop) || Boolean(document.querySelector(${js('.bcc55ca1, [class*="generating"]')}));
        // Done only when generation stopped AND we have text; avoids returning an
        // empty answer before the assistant starts rendering.
        var done = !generating && text.length > 0;
        ${BLOCKS_JS}
        var blocks = collectBlocks(last);
        return { text: text, blocks: blocks, reasoning: "", done: done, generating: generating, count: nodes.length };
      })()`;
    },
    stop() {
      return `(function () {
        var stop = document.querySelector(${js('button[aria-label*="Stop"], button[aria-label*="停止"], [aria-label*="停止生成"], .ds-icon-button--danger, div[role="button"][aria-label*="stop" i]')});
        if (stop) { stop.click(); return { ok: true }; }
        return { ok: false };
      })()`;
    },
  },
});
