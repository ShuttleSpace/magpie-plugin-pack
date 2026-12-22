// Nest plugin-settings panel: persists the global showTab option through
// the authenticated Host bridge. The panel stays available in Magpie
// Settings > Plugins (and in Nest provider editors) while the tab is hidden.
const input = document.getElementById("showTab");
const status = document.getElementById("status");
const titleNode = document.getElementById("panel-title");
const hintNode = document.getElementById("panel-hint");
const labelNode = document.getElementById("switch-label");

const STRINGS = Object.freeze({
  en: {
    brand: "Nest",
    hint: "Control whether the Nest tab appears in the Magpie sidebar.",
    label: "Show the Nest tab in the sidebar",
    readError: "Could not read plugin settings. Reload Magpie.",
    on: "Enabled. Setting saved.",
    off: "Disabled. Setting saved.",
    saveError: "Save failed. Try again.",
  },
  zh: {
    brand: "鹊巢",
    hint: "控制鹊巢管理页签是否显示在 Magpie 侧边栏。",
    label: "在侧边栏显示鹊巢页签",
    readError: "无法读取插件设置，请重载 Magpie。",
    on: "已开启。设置已保存。",
    off: "已关闭。设置已保存。",
    saveError: "保存失败，请稍后重试。",
  },
  "zh-tw": {
    brand: "鵲巢",
    hint: "控制鵲巢管理分頁是否顯示在 Magpie 側邊欄。",
    label: "在側邊欄顯示鵲巢分頁",
    readError: "無法讀取外掛設定，請重新載入 Magpie。",
    on: "已開啟。設定已儲存。",
    off: "已關閉。設定已儲存。",
    saveError: "儲存失敗，請稍後再試。",
  },
  ja: {
    brand: "ネスト",
    hint: "Magpie のサイドバーにネストタブを表示するかを制御します。",
    label: "サイドバーにネストタブを表示",
    readError: "プラグイン設定を読み込めません。Magpie を再読み込みしてください。",
    on: "有効にしました。設定を保存しました。",
    off: "無効にしました。設定を保存しました。",
    saveError: "保存に失敗しました。後でもう一度お試しください。",
  },
  de: {
    brand: "Nest",
    hint: "Steuert, ob der Nest-Tab in der Magpie-Seitenleiste angezeigt wird.",
    label: "Nest-Tab in der Seitenleiste anzeigen",
    readError: "Plugin-Einstellungen konnten nicht gelesen werden. Magpie neu laden.",
    on: "Aktiviert. Einstellung gespeichert.",
    off: "Deaktiviert. Einstellung gespeichert.",
    saveError: "Speichern fehlgeschlagen. Bitte erneut versuchen.",
  },
  ko: {
    brand: "둥지",
    hint: "Magpie 사이드바에 둥지 탭을 표시할지 제어합니다.",
    label: "사이드바에 둥지 탭 표시",
    readError: "플러그인 설정을 읽을 수 없습니다. Magpie를 다시 불러오세요.",
    on: "사용함. 설정을 저장했습니다.",
    off: "사용 안 함. 설정을 저장했습니다.",
    saveError: "저장하지 못했습니다. 나중에 다시 시도하세요.",
  },
});

function normalizeLang(raw) {
  const value = String(raw || "").toLowerCase().replace(/_/g, "-");
  if (value === "zh-tw" || value === "zh-hk" || value.startsWith("zh-hant")) return "zh-tw";
  if (value.startsWith("zh")) return "zh";
  if (value.startsWith("ja")) return "ja";
  if (value.startsWith("de")) return "de";
  if (value.startsWith("ko")) return "ko";
  return "en";
}

function localeFor(raw) {
  const key = normalizeLang(raw);
  return { key, text: STRINGS[key] };
}

let locale = localeFor(document.documentElement?.lang || globalThis.navigator?.language);

function applyLocale(raw) {
  locale = localeFor(raw);
  document.title = locale.text.brand;
  if (titleNode) titleNode.textContent = locale.text.brand;
  if (hintNode) hintNode.textContent = locale.text.hint;
  if (labelNode) labelNode.textContent = locale.text.label;
}

function setStatus(text) {
  if (status) status.textContent = text;
}

async function readOptions() {
  const opts = await window.magpie?.options?.get?.();
  return opts && typeof opts === "object" && !Array.isArray(opts) ? opts : {};
}

async function init() {
  applyLocale(locale.key);
  let ready = null;
  try {
    ready = await window.magpie?.ready;
  } catch { /* older Host or bridge unavailable: keep document language */ }
  applyLocale(ready?.lang || locale.key);
  if (!input) return;
  try {
    input.checked = (await readOptions()).showTab === true;
    input.disabled = false;
  } catch {
    setStatus(locale.text.readError);
    return;
  }

  input.addEventListener("change", async () => {
    input.disabled = true;
    const next = input.checked;
    try {
      const current = await readOptions();
      await window.magpie.options.set({ ...current, showTab: next });
      setStatus(next ? locale.text.on : locale.text.off);
    } catch {
      input.checked = !next;
      setStatus(locale.text.saveError);
    } finally {
      input.disabled = false;
    }
  });
}

init();
