import { ContractError, ERROR_CODES, boundedText } from "./contracts/runtime-errors.js";
import { CAPABILITY_KEYS, normalizeCapabilityProfile } from "./contracts/browser-capabilities.js";
import { isPlainObject } from "./contracts/engine-artifact.js";

/**
 * Stage 5.3 — Capability Detection.
 *
 * Probes a browser through a CDP `send(method, params)` function and returns a
 * complete capability profile. Supported/unsupported entries always carry the
 * probe evidence and probe time; capabilities without a non-invasive probe are
 * reported `not-tested` and are never assumed supported. The caller is expected
 * to bind `send` to an ephemeral probe target/session, never to a user page.
 */

export const DEFAULT_PROBE_TIMEOUT_MS = 5_000;

const NOT_SUPPORTED_RE = /(method not found|wasn't found|is not found|not found|not supported|unsupported|not implemented|not available|unknown method)/i;

function ok(evidence) {
  return { status: "supported", evidence: boundedText(evidence, 450) };
}

function unsupported(evidence) {
  return { status: "unsupported", evidence: boundedText(evidence, 450) };
}

function unknown(evidence) {
  return { status: "unknown", evidence: boundedText(evidence, 450) };
}

async function callCdp(ctx, method, params = {}) {
  return ctx.send(method, params, { timeoutMs: ctx.timeoutMs });
}

function evaluateProbe({ expression, expected, awaitPromise = false, evidence }) {
  return async (ctx) => {
    const result = await callCdp(ctx, "Runtime.evaluate", { expression, returnByValue: true, awaitPromise });
    if (result?.result?.value === expected) return ok(evidence);
    return unsupported(`Runtime.evaluate did not satisfy probe expectation: ${evidence}`);
  };
}

function methodProbe({ method, params = {}, cleanup = null, validate = (result) => isPlainObject(result), evidence }) {
  return probe(async (ctx) => {
    const result = await callCdp(ctx, method, params);
    if (!validate(result)) return unsupported(`${method} returned an unexpected result: ${evidence}`);
    if (cleanup) {
      try {
        await callCdp(ctx, cleanup.method, cleanup.params ?? {});
      } catch {
        return unknown(`${evidence}; probe cleanup ${cleanup.method} failed`);
      }
    }
    return ok(evidence);
  });
}

const probe = (run) => Object.freeze({ kind: "probe", run });
const notTested = (reason) => Object.freeze({ kind: "not-tested", reason });
const evaluate = (options) => probe(evaluateProbe(options));

export const CAPABILITY_PROBES = Object.freeze({
  "javascript-execution": evaluate({
    expression: "(function(){ return 1 + 1; })()",
    expected: 2,
    evidence: "Runtime.evaluate executed 1+1 and returned 2",
  }),
  "dom-query-mutation": evaluate({
    expression: "(function(){var d=document.createElement('div');d.textContent='a';document.body.appendChild(d);d.textContent='b';var v=d.textContent==='b';d.remove();return v?'nest-probe-dom-ok':'no';})()",
    expected: "nest-probe-dom-ok",
    evidence: "Runtime.evaluate created, queried, mutated and removed a DOM element",
  }),
  "css-text-locators": evaluate({
    expression: "(function(){var e=document.querySelector('body');if(!e)return 'no';var s=getComputedStyle(e);return typeof s.display==='string'?'nest-probe-css-ok':'no';})()",
    expected: "nest-probe-css-ok",
    evidence: "Runtime.evaluate resolved document.querySelector and getComputedStyle",
  }),
  "navigation-lifecycle-events": probe(async (ctx) => {
    await callCdp(ctx, "Page.enable");
    const history = await callCdp(ctx, "Page.getNavigationHistory");
    if (Number.isInteger(history?.currentIndex) && Array.isArray(history?.entries)) {
      return ok("Page.enable acknowledged and Page.getNavigationHistory returned currentIndex/entries");
    }
    return unsupported("Page.getNavigationHistory did not return currentIndex/entries");
  }),
  cookies: methodProbe({
    method: "Storage.getCookies",
    validate: (result) => Array.isArray(result?.cookies),
    evidence: "Storage.getCookies returned a cookies array",
  }),
  localstorage: evaluate({
    expression: "(function(){try{var k='__nest_probe__';localStorage.setItem(k,'1');var v=localStorage.getItem(k);localStorage.removeItem(k);return v==='1'?'nest-probe-localstorage-ok':'no';}catch(e){return 'no';}})()",
    expected: "nest-probe-localstorage-ok",
    evidence: "Runtime.evaluate set, read and removed a localStorage probe key",
  }),
  sessionstorage: evaluate({
    expression: "(function(){try{var k='__nest_probe__';sessionStorage.setItem(k,'1');var v=sessionStorage.getItem(k);sessionStorage.removeItem(k);return v==='1'?'nest-probe-sessionstorage-ok':'no';}catch(e){return 'no';}})()",
    expected: "nest-probe-sessionstorage-ok",
    evidence: "Runtime.evaluate set, read and removed a sessionStorage probe key",
  }),
  indexeddb: evaluate({
    expression: "(async function(){try{var name='__nest_probe__';var db=await new Promise(function(res,rej){var r=indexedDB.open(name,1);r.onupgradeneeded=function(){r.result.createObjectStore('p')};r.onsuccess=function(){res(r.result)};r.onerror=function(){rej(r.error)};});db.close();await new Promise(function(res){var r=indexedDB.deleteDatabase(name);r.onsuccess=function(){res()};r.onerror=function(){res()};});return 'nest-probe-indexeddb-ok';}catch(e){return 'no';}})()",
    expected: "nest-probe-indexeddb-ok",
    awaitPromise: true,
    evidence: "Runtime.evaluate opened, closed and deleted an IndexedDB probe database",
  }),
  "context-isolation": probe(async (ctx) => {
    const created = await callCdp(ctx, "Target.createBrowserContext", { disposeOnDetach: false });
    const browserContextId = created?.browserContextId;
    if (typeof browserContextId !== "string" || !browserContextId) {
      return unsupported("Target.createBrowserContext did not return a browserContextId");
    }
    try {
      await callCdp(ctx, "Target.disposeBrowserContext", { browserContextId });
    } catch {
      return unknown("browser context created but disposal failed; context isolation not confirmed");
    }
    return ok("Target.createBrowserContext and Target.disposeBrowserContext succeeded");
  }),
  "persistent-profile": probe(async (ctx) => {
    const commandLine = await callCdp(ctx, "Browser.getBrowserCommandLine");
    const args = Array.isArray(commandLine?.arguments) ? commandLine.arguments : [];
    if (args.some((arg) => typeof arg === "string" && arg.startsWith("--user-data-dir"))) {
      return ok("Browser.getBrowserCommandLine reported --user-data-dir");
    }
    return unknown("Browser.getBrowserCommandLine did not report --user-data-dir; persistence not proven");
  }),
  "network-observation": methodProbe({
    method: "Network.enable",
    cleanup: { method: "Network.disable" },
    evidence: "Network.enable acknowledged and Network.disable cleaned up",
  }),
  "request-interception-routing": methodProbe({
    method: "Fetch.enable",
    params: { patterns: [] },
    cleanup: { method: "Fetch.disable" },
    evidence: "Fetch.enable acknowledged and Fetch.disable cleaned up",
  }),
  "response-body": notTested("requires an observed network response; deferred to session/network stage"),
  downloads: notTested("requires a browser download event; deferred to session lifecycle"),
  "uploads-file-chooser": notTested("requires a file chooser interaction; deferred to session lifecycle"),
  screenshots: methodProbe({
    method: "Page.captureScreenshot",
    validate: (result) => typeof result?.data === "string" && result.data.length > 0,
    evidence: "Page.captureScreenshot returned base64 image data",
  }),
  pdf: methodProbe({
    method: "Page.printToPDF",
    validate: (result) => typeof result?.data === "string" && result.data.length > 0,
    evidence: "Page.printToPDF returned base64 PDF data",
  }),
  "websocket-observation": notTested("requires observed WebSocket traffic; deferred to session/network stage"),
  "service-workers": methodProbe({
    method: "ServiceWorker.enable",
    cleanup: { method: "ServiceWorker.disable" },
    evidence: "ServiceWorker.enable acknowledged and ServiceWorker.disable cleaned up",
  }),
  "iframe-interaction": notTested("requires a frame target traversal; deferred to session lifecycle"),
  "popup-target": methodProbe({
    method: "Target.setDiscoverTargets",
    params: { discover: true },
    cleanup: { method: "Target.setDiscoverTargets", params: { discover: false } },
    evidence: "Target.setDiscoverTargets(discover:true) acknowledged and reset to false",
  }),
  dialogs: notTested("requires a real JavaScript dialog; deferred to session lifecycle"),
  cancellation: methodProbe({
    method: "Runtime.terminateExecution",
    evidence: "Runtime.terminateExecution acknowledged",
  }),
  "process-termination-cleanup": notTested("requires a browser process lifecycle; covered by the process manager (Stage 5.1)"),
});

for (const key of CAPABILITY_KEYS) {
  if (!(key in CAPABILITY_PROBES)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `capability probe catalog is missing ${key}`);
  }
}
for (const key of Object.keys(CAPABILITY_PROBES)) {
  if (!CAPABILITY_KEYS.includes(key)) {
    throw new ContractError(ERROR_CODES.INVALID_CONTRACT, `capability probe catalog has unknown capability ${key}`);
  }
}

function classifyError(error) {
  const code = error && typeof error === "object" ? error.code : null;
  const message = boundedText(error && typeof error.message === "string" ? error.message : "", 300);
  if (code === ERROR_CODES.CDP_PROTOCOL_ERROR) {
    if (NOT_SUPPORTED_RE.test(message)) return unsupported(`CDP rejected probe: ${message}`);
    return unknown(`CDP probe error: ${message || "protocol error"}`);
  }
  return unknown(`probe did not complete: ${code ?? "ERROR"}${message ? `: ${message}` : ""}`);
}

function normalizeOutcome(outcome) {
  if (!isPlainObject(outcome)) return unknown("probe returned an invalid outcome");
  const status = outcome.status;
  const evidence = typeof outcome.evidence === "string" && outcome.evidence.trim() ? boundedText(outcome.evidence.trim(), 450) : null;
  if (status === "supported" || status === "unsupported") {
    if (!evidence) return unknown("probe returned no evidence; status refused");
    return { status, evidence };
  }
  if (status === "unknown" || status === "not-tested") return { status, evidence };
  return unknown("probe returned an unknown status");
}

/**
 * Probe every capability in the profile.
 *
 * @param {{send: (method: string, params?: object, options?: {timeoutMs?: number}) => Promise<unknown>, now?: () => Date|string, timeoutMs?: number}} options
 */
export async function detectCapabilities({ send, now = () => new Date(), timeoutMs = DEFAULT_PROBE_TIMEOUT_MS } = {}) {
  if (typeof send !== "function") {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "capability detection requires a CDP send function");
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "capability detection timeoutMs must be a positive number");
  }
  let probedAt;
  try {
    probedAt = new Date(now()).toISOString();
  } catch {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "capability detection requires a valid clock");
  }
  if (probedAt === "Invalid Date") {
    throw new ContractError(ERROR_CODES.INVALID_REQUEST, "capability detection requires a valid clock");
  }

  const ctx = { send, timeoutMs };
  /** @type {Record<string, any>} */
  const entries = {};
  for (const key of CAPABILITY_KEYS) {
    const descriptor = CAPABILITY_PROBES[key];
    if (descriptor.kind === "not-tested") {
      entries[key] = {
        status: "not-tested",
        evidence: boundedText(descriptor.reason, 450),
        evidenceKind: null,
        probedAt: null,
      };
      continue;
    }
    let outcome;
    try {
      outcome = normalizeOutcome(await descriptor.run(ctx));
    } catch (error) {
      outcome = classifyError(error);
    }
    entries[key] = {
      status: outcome.status,
      evidence: outcome.evidence ?? null,
      evidenceKind: outcome.evidence ? "probe" : null,
      probedAt: outcome.status === "not-tested" ? null : probedAt,
    };
  }

  const profile = normalizeCapabilityProfile(entries);
  const summary = { supported: 0, unsupported: 0, unknown: 0, "not-tested": 0 };
  for (const key of CAPABILITY_KEYS) summary[profile[key].status] += 1;
  return Object.freeze({ profile, summary: Object.freeze(summary), probedAt });
}
