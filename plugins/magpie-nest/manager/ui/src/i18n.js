export const VIEWS = Object.freeze({
  overview: "总览",
  providers: "Providers",
  chat: "Chat",
  browser: "Browser Runtime",
  activity: "活动记录",
  settings: "设置",
});

export const REFRESH_LABELS = Object.freeze({
  15_000: "15 秒",
  30_000: "30 秒",
  60_000: "60 秒",
  300_000: "5 分钟",
});

export const LANGUAGE_NAMES = Object.freeze({
  zh: "简体中文",
  "zh-tw": "繁體中文",
  en: "English",
  ja: "日本語",
  de: "Deutsch",
  ko: "한국어",
});

export function normalizeLang(raw) {
  const value = String(raw || "").toLowerCase().replace(/_/g, "-");
  if (value === "zh-tw" || value === "zh-hk" || value.startsWith("zh-hant")) return "zh-tw";
  if (value.startsWith("zh")) return "zh";
  if (value.startsWith("ja")) return "ja";
  if (value.startsWith("de")) return "de";
  if (value.startsWith("ko")) return "ko";
  return "en";
}

export function hostLang() {
  return normalizeLang(document.documentElement?.lang || globalThis.navigator?.language);
}

export function brandName() {
  switch (hostLang()) {
    case "zh": return "鹊巢";
    case "zh-tw": return "鵲巢";
    case "ja": return "ネスト";
    case "ko": return "둥지";
    default: return "Nest";
  }
}
