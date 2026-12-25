// Plugin options passed by Magpie to every exported plugin function.
//
// One package-level default (browser window visibility, browser engine) plus a
// per-provider override map, so a provider's own panel changes only that
// provider. Keys are Magpie provider ids ("nest-chatgpt-web").
//
// The browser window switch a provider declares in its auth.options is read
// from the Host (input.magpie.options) and wins over the package defaults:
// Magpie renders that switch in its own provider editor, so the user sets it
// there.

export const NEST_OPTION_DEFAULTS = Object.freeze({
  showBrowserUi: false,
  defaultEngine: "auto",
  providers: Object.freeze({}),
});

export const DEFAULT_ENGINES = Object.freeze(["auto", "chrome", "edge", "chromium", "brave"]);

/**
 * The browser-window switch a browser-driven provider declares in its
 * auth.options: Magpie renders it in its own provider editor, so the user
 * turns the window on for that provider alone.
 */
export function browserUiOptions() {
  return [
    {
      key: "showBrowserUi",
      label: "显示浏览器窗口",
      description: "在本机浏览器窗口里跑这次对话；关闭时后台无头运行。",
      default: false,
    },
  ];
}

let current = NEST_OPTION_DEFAULTS;
let hostMagpie = null;

/**
 * The Host's own switches of a provider, or null when it declares none.
 * The Host hands them over in one of three shapes: options(provider) as a
 * map, options as the provider's own map, or option(provider, key) for a
 * single switch. All three are read, so a Host change does not silently
 * drop the switch.
 */
function hostProviderOptions(providerId) {
  if (!hostMagpie || !providerId) return null;
  const values = {};
  if (typeof hostMagpie.options === "function") {
    try {
      const raw = hostMagpie.options(providerId);
      if (raw && typeof raw === "object") Object.assign(values, raw);
    } catch {}
  } else if (hostMagpie.options && typeof hostMagpie.options === "object") {
    Object.assign(values, hostMagpie.options);
  }
  if (typeof hostMagpie.option === "function") {
    try {
      const single = hostMagpie.option(providerId, "showBrowserUi");
      if (typeof single === "boolean") values.showBrowserUi = single;
    } catch {}
  }
  return Object.keys(values).length ? values : null;
}

export function normalizeNestOptions(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const providers = {};
  const rawProviders =
    src.providers && typeof src.providers === "object" && !Array.isArray(src.providers) ? src.providers : {};
  for (const [id, value] of Object.entries(rawProviders)) {
    if (!id || !value || typeof value !== "object" || Array.isArray(value)) continue;
    const entry = {};
    if (typeof value.showBrowserUi === "boolean") entry.showBrowserUi = value.showBrowserUi;
    if (DEFAULT_ENGINES.includes(value.defaultEngine)) entry.defaultEngine = value.defaultEngine;
    if (Object.keys(entry).length) providers[id] = entry;
  }
  return {
    showBrowserUi: src.showBrowserUi === true,
    defaultEngine: DEFAULT_ENGINES.includes(src.defaultEngine)
      ? src.defaultEngine
      : NEST_OPTION_DEFAULTS.defaultEngine,
    providers,
  };
}

export function configureNestOptions(raw, input) {
  current = normalizeNestOptions(raw);
  hostMagpie = input?.magpie && typeof input.magpie === "object" ? input.magpie : null;
  return { ...current };
}

/** Package defaults, with the provider's own overrides applied. */
export function nestOptions(providerId) {
  const over = providerId ? current.providers?.[providerId] : undefined;
  const merged = { ...current, ...(over || {}) };
  const host = hostProviderOptions(providerId);
  if (typeof host?.showBrowserUi === "boolean") merged.showBrowserUi = host.showBrowserUi;
  return merged;
}

export function wrapNestPlugin(plugin) {
  const wrapped = async (input, options) => {
    configureNestOptions(options, input);
    return await plugin(input, options);
  };
  Object.defineProperty(wrapped, "name", { value: plugin.name });
  return wrapped;
}
