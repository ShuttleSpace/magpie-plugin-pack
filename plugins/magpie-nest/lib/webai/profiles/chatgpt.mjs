import { BLOCKS_JS } from "../answer-markdown.mjs";

function js(value) {
  return JSON.stringify(value);
}

export const chatgptWebAiProfile = Object.freeze({
  id: "chatgpt",
  label: "chatgpt-web",
  providerId: "nest-chatgpt-web",
  channelId: "chatgpt-web",
  url: "https://chatgpt.com/",
  targetDomains: ["chatgpt.com", "openai.com"],
  tokenKeys: [],
  loginWaitMs: 5000,
  // The web composer takes about 30k characters; a longer paste is dropped
  // silently by the page, which left the request waiting for an answer that
  // was never sent.
  maxPromptChars: 30000,
  submitTimeoutMs: 30000,
  responseTimeoutMs: 180000,
  pollIntervalMs: 500,
  settleMs: 1000,
  afterNavigateMs: 1800,
  loginRequiredMessage: "chatgpt.com 未登录，请先在 magpie 中完成 ChatGPT 网页登录",
  // The 2026 app shell paints the composer a few seconds after navigation;
  // checking for it too early reads the page as "not logged in".
  async prepare({ profile, session, evaluateInPage, sleep }) {
    const home = profile.url;
    const where = await evaluateInPage(session, "location.href", { awaitPromise: false }).catch(() => "");
    const onTarget = typeof where === "string" && /^https?:\/\/chatgpt\.com/.test(where);
    if (!onTarget) {
      await evaluateInPage(session, `location.assign(${JSON.stringify(home)})`, { awaitPromise: false }).catch(() => {});
      await sleep(profile.afterNavigateMs ?? 1800);
    } else if (new URL(where).pathname !== "/") {
      await evaluateInPage(session, `location.assign(${JSON.stringify(home)})`, { awaitPromise: false }).catch(() => {});
    }
    const deadline = Date.now() + 20000;
    for (;;) {
      const ready = await evaluateInPage(
        session,
        `!!document.querySelector(${js('#prompt-textarea, div.ProseMirror[contenteditable="true"], div[role="textbox"][contenteditable="true"]')})`,
        { awaitPromise: false },
      ).catch(() => false);
      if (ready === true) break;
      if (Date.now() > deadline) break;
      await sleep(500);
    }
    await sleep(profile.settleMs ?? 800);
  },
  scripts: {
    loginCheck() {
      return `(function () {
        var prompt = document.querySelector(${js('#prompt-textarea, div.ProseMirror[contenteditable="true"], div[role="textbox"][contenteditable="true"]')});
        var login = document.querySelector(${js('[data-testid="login-button"], a[href*="/auth/login"]')});
        if (prompt) return true;
        if (login) return false;
        return Boolean(document.querySelector('[data-testid="profile-button"]'));
      })()`;
    },
    submit(prompt) {
      return `(async function () {
        var prompt = ${js(prompt)};
        var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
        // Dismiss modal dialogs that can intercept clicks (mobile auth / upsell).
        try {
          var dialogs = document.querySelectorAll('dialog[open], #mobile-auth-dialog');
          dialogs.forEach(function (d) { try { d.close(); } catch {} try { d.remove(); } catch {} });
        } catch {}

        var input = document.querySelector(${js("#prompt-textarea")}) || document.querySelector(${js('div.ProseMirror[contenteditable="true"], div[role="textbox"][contenteditable="true"]')});
        if (!input) return { ok: false, reason: "PROMPT_INPUT_NOT_FOUND" };

        // Clear any residual draft, then insert text in a way React picks up.
        input.focus();
        await sleep(80);
        try { document.execCommand("selectAll", false, null); } catch {}
        try { document.execCommand("delete", false, null); } catch {}
        if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
          var proto = input instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
          var setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
          if (setter) setter.call(input, ""); else input.value = "";
          input.dispatchEvent(new Event("input", { bubbles: true }));
        } else {
          input.textContent = "";
        }
        await sleep(80);

        input.focus();
        var inserted = false;
        try { inserted = document.execCommand("insertText", false, prompt) === true; } catch {}
        if (!inserted) {
          if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
            var proto2 = input instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
            var setter2 = Object.getOwnPropertyDescriptor(proto2, "value")?.set;
            if (setter2) setter2.call(input, prompt); else input.value = prompt;
          } else {
            input.textContent = prompt;
          }
          input.dispatchEvent(new InputEvent("input", { bubbles: true, data: prompt, inputType: "insertText" }));
        }
        input.dispatchEvent(new Event("change", { bubbles: true }));
        // React registers the draft a tick later; clicking before that lands
        // leaves the text in the composer and sends nothing.
        await sleep(prompt.length > 10000 ? 600 : 350);

        // Verify text landed; retry once if React state didn't pick it up.
        var val = (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) ? (input.value || "") : (input.innerText || input.textContent || "");
        if (!String(val).trim()) {
          input.focus();
          if (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) {
            var proto3 = input instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
            var setter3 = Object.getOwnPropertyDescriptor(proto3, "value")?.set;
            if (setter3) setter3.call(input, prompt); else input.value = prompt;
          } else {
            input.textContent = prompt;
          }
          input.dispatchEvent(new InputEvent("input", { bubbles: true, data: prompt, inputType: "insertText" }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
          await sleep(200);
        }

        var clickSend = function () {
          var candidates = [
            ${js("button[data-composer-primary-action]")},
            ${js('button[data-testid="send-button"]')},
            ${js('button[aria-label="发送"]')},
            ${js('button[aria-label*="发送"]')},
            ${js('button[aria-label="Send prompt"]')},
            ${js('button[aria-label*="Send"]')}
          ];
          for (var i = 0; i < candidates.length; i++) {
            var send = document.querySelector(candidates[i]);
            if (!send) continue;
            // The composer primary action becomes the stop control while the
            // answer streams; clicking it then would abort the reply.
            var label = send.getAttribute("aria-label") || "";
            if (/停止|Stop/i.test(label)) continue;
            if (send.disabled || send.getAttribute("aria-disabled") === "true") continue;
            try {
              var box = send.getBoundingClientRect();
              if (box && box.width > 0 && box.height > 0) {
                send.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window, clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }));
              } else {
                send.click();
              }
            } catch { try { send.click(); } catch {} }
            return "clicked";
          }
          return "missing";
        };

        var clicked = clickSend();
        if (clicked === "missing") {
          input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, keyCode: 13, which: 13 }));
          input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true, keyCode: 13, which: 13 }));
        }

        // Confirm submission started; re-click once if text is still sitting there.
        await sleep(1500);
        var stopSel = ${js('button[data-testid="stop-button"], button[aria-label*="停止"], button[aria-label*="Stop" i]')};
        var stopSeen = document.querySelector(stopSel);
        if (!stopSeen) {
          var remaining = (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) ? (input.value || "") : (input.innerText || input.textContent || "");
          if (String(remaining).trim().length > 0) {
            var retry = clickSend();
            if (retry === "missing") {
              input.focus();
              input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, keyCode: 13, which: 13 }));
              input.dispatchEvent(new KeyboardEvent("keyup", { key: "Enter", code: "Enter", bubbles: true, keyCode: 13, which: 13 }));
            }
            await sleep(500);
            remaining = (input instanceof HTMLTextAreaElement || input instanceof HTMLInputElement) ? (input.value || "") : (input.innerText || input.textContent || "");
            if (String(remaining).trim().length > 0 && !document.querySelector(stopSel)) {
              return { ok: false, reason: (clicked === "disabled" || retry === "disabled") ? "SEND_DISABLED" : "SUBMIT_NOT_CONFIRMED" };
            }
          }
        }
        return { ok: true };
      })()`;
    },
    read() {
      return `(function () {
        // The 2026 ChatGPT app renders replies as markdown blocks, not
        // [data-message-author-role="assistant"] any more.
        var nodes = Array.from(document.querySelectorAll(${js('[data-markdown-text-style="assistant-message"]')}));
        if (!nodes.length) nodes = Array.from(document.querySelectorAll(${js('[data-message-author-role="assistant"]')}));
        if (!nodes.length) nodes = Array.from(document.querySelectorAll(${js('[data-chatgpt-assistant-response]')}));
        var last = nodes[nodes.length - 1];
        var text = last ? String(last.innerText || last.textContent || "").trim() : "";
        var stop = document.querySelector(${js('button[data-testid="stop-button"], button[aria-label*="停止"], button[aria-label*="Stop" i]')});
        // A turn that is still streaming has no data-final-response yet.
        var blocks = Array.from(document.querySelectorAll(${js('[data-chatgpt-assistant-response]')}));
        var block = blocks[blocks.length - 1];
        var streaming = Boolean(block) && !block.hasAttribute("data-final-response");
        var generating = Boolean(stop) || streaming;
        var errorNode = document.querySelector(${js('[data-testid="error-dialog"], .rate-limit')});
        var error = errorNode ? String(errorNode.innerText || errorNode.textContent || "").trim().slice(0, 200) : "";
        var done = !generating && text.length > 0;
        ${BLOCKS_JS}
        var blocks = collectBlocks(last);
        return { text: text, blocks: blocks, reasoning: "", done: done, generating: generating, count: nodes.length, error: error };
      })()`;
    },
    stop() {
      return `(function () {
        var stop = document.querySelector(${js('button[data-testid="stop-button"], button[aria-label*="停止"], button[aria-label*="Stop" i]')});
        if (stop) { stop.click(); return { ok: true }; }
        return { ok: false };
      })()`;
    },
  },
});
