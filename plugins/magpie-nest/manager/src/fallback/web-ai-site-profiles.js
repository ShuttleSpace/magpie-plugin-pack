import { ContractError, ERROR_CODES } from "../browser-runtime/contracts/runtime-errors.js";
import { isRecord } from "../magpie/parse-utils.js";

/**
 * Stage 6.2/6.3 — Web AI browser site profiles.
 *
 * Nest owns the page interaction: prompt submission, streaming capture and
 * stop control are plain DOM scripts executed through the Stage 5 browser
 * session. No external OmniChat/Playwright project code is involved.
 * Selectors are best-effort descriptors and stay unverified until a live
 * adapter test proves them on the site.
 */
const SCRIPT_IDS = Object.freeze(["loginCheck", "submit", "read", "stop"]);

function validateSelectors(selectors) {
  if (!isRecord(selectors)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI selectors must be an object");
  for (const key of ["promptSelector", "sendSelector", "responseSelector", "stopSelector"]) {
    if (typeof selectors[key] !== "string" || !selectors[key].trim()) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `web AI selector "${key}" must be a non-empty string`);
    }
  }
  if (selectors.loginSelector !== undefined && (typeof selectors.loginSelector !== "string" || !selectors.loginSelector.trim())) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI selector \"loginSelector\" must be a non-empty string");
  }
  if (selectors.reasoningSelector !== undefined && selectors.reasoningSelector !== null && (typeof selectors.reasoningSelector !== "string" || !selectors.reasoningSelector.trim())) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI selector \"reasoningSelector\" must be a string or null");
  }
  return selectors;
}

function domScripts(selectors) {
  const loginSelector = selectors.loginSelector ?? selectors.promptSelector;
  return Object.freeze({
    loginCheck: () => `(() => Boolean(document.querySelector(${JSON.stringify(loginSelector)})))()`,
    submit: (prompt) => `(() => {
      const prompt = ${JSON.stringify(prompt)};
      const input = document.querySelector(${JSON.stringify(selectors.promptSelector)});
      if (!input) return false;
      input.focus?.();
      if (input.isContentEditable) {
        input.textContent = prompt;
        input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: prompt }));
      } else {
        const proto = input.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
        if (setter) setter.call(input, prompt); else input.value = prompt;
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }
      const button = document.querySelector(${JSON.stringify(selectors.sendSelector)});
      if (button && !button.disabled) { button.click(); return true; }
      const event = new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true });
      input.dispatchEvent(event);
      return true;
    })()`,
    read: () => `(() => {
      const nodes = Array.from(document.querySelectorAll(${JSON.stringify(selectors.responseSelector)}));
      const last = nodes.length ? nodes[nodes.length - 1] : null;
      const reasoning = ${selectors.reasoningSelector ? `(() => {
        const items = Array.from(document.querySelectorAll(${JSON.stringify(selectors.reasoningSelector)}));
        return items.length ? String(items[items.length - 1]?.innerText ?? "") : "";
      })()` : `""`};
      const text = last ? String(last.innerText ?? last.textContent ?? "") : "";
      const streaming = Boolean(document.querySelector(${JSON.stringify(selectors.stopSelector)}));
      return { text, reasoning, done: Boolean(text.trim()) && !streaming };
    })()`,
    stop: () => `(() => {
      const button = document.querySelector(${JSON.stringify(selectors.stopSelector)});
      if (button) { button.click(); return true; }
      return false;
    })()`,
  });
}

export function createDomSiteProfile({ id, url, models = [], selectors, scripts = null }) {
  if (typeof id !== "string" || !id.trim()) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI site id must be a non-empty string");
  if (typeof url !== "string" || !/^https?:\/\//.test(url)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI site url must be an http(s) url");
  const cleanSelectors = validateSelectors(selectors);
  const modelIds = Array.isArray(models) ? models.map((entry) => {
    if (typeof entry !== "string" || !entry.trim() || entry.length > 200) {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI model ids must be bounded strings");
    }
    return entry;
  }) : null;
  if (!modelIds) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI models must be an array");
  const built = scripts ?? domScripts(cleanSelectors);
  if (!isRecord(built)) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI scripts must be an object");
  for (const key of SCRIPT_IDS) {
    if (typeof built[key] !== "function") throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `web AI script "${key}" must be a function`);
  }
  return Object.freeze({
    id,
    url,
    models: Object.freeze(modelIds),
    selectors: Object.freeze({ ...cleanSelectors }),
    scripts: Object.freeze({ ...built }),
  });
}

export const WEB_AI_SITE_PROFILES = Object.freeze({
  chatgpt: createDomSiteProfile({
    id: "chatgpt",
    url: "https://chatgpt.com/",
    models: ["chatgpt-web"],
    selectors: {
      promptSelector: "#prompt-textarea",
      sendSelector: '[data-testid="send-button"]',
      responseSelector: '[data-message-author-role="assistant"]',
      stopSelector: '[data-testid="stop-button"]',
    },
  }),
  claude: createDomSiteProfile({
    id: "claude",
    url: "https://claude.ai/new",
    models: ["claude-web"],
    selectors: {
      promptSelector: 'div[contenteditable="true"].ProseMirror',
      sendSelector: 'button[aria-label="Send message"]',
      responseSelector: '[data-testid="assistant-message"]',
      stopSelector: 'button[aria-label="Stop response"]',
    },
  }),
  gemini: createDomSiteProfile({
    id: "gemini",
    url: "https://gemini.google.com/app",
    models: ["gemini-web"],
    selectors: {
      promptSelector: 'div.ql-editor[contenteditable="true"]',
      sendSelector: 'button[aria-label="Send message"]',
      responseSelector: "model-response",
      stopSelector: 'button[aria-label="Stop response"]',
    },
  }),
  perplexity: createDomSiteProfile({
    id: "perplexity",
    url: "https://www.perplexity.ai/",
    models: ["perplexity-web"],
    selectors: {
      promptSelector: "textarea",
      sendSelector: 'button[aria-label="Submit"]',
      responseSelector: '[data-testid="perplexity-answer"]',
      stopSelector: 'button[aria-label="Stop"]',
    },
  }),
});

export function resolveWebAiSite(site, sites = WEB_AI_SITE_PROFILES) {
  if (typeof site === "string") {
    const found = sites?.[site] ?? WEB_AI_SITE_PROFILES[site];
    if (!found) throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `unknown web AI site "${site}"`);
    return found;
  }
  if (!isRecord(site) || typeof site.url !== "string" || !isRecord(site.scripts)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, "web AI site must be a profile object or known site id");
  }
  for (const key of SCRIPT_IDS) {
    if (typeof site.scripts[key] !== "function") {
      throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `web AI site script "${key}" must be a function`);
    }
  }
  return site;
}
