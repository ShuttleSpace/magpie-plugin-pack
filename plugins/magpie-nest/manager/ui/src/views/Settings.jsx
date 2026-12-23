import Icon from "../components/Icon.jsx";
import { Badge, Banner, PageHead, Select, Switch } from "../components/ui.jsx";
import { hostLang, LANGUAGE_NAMES, REFRESH_LABELS } from "../i18n.js";
import { REFRESH_CHOICES } from "../lib/ui/view-model.js";

function SettingRow({ name, description, control }) {
  return (
    <div className="setting-row">
      <div>
        <div className="setting-name">{name}</div>
        <div className="setting-desc">{description}</div>
      </div>
      {control}
    </div>
  );
}

export default function Settings({ store }) {
  const { status, error, transportError } = store.state;
  const prefs = store.state.prefs;
  const lang = hostLang();

  return (
    <>
      <PageHead eyebrow="PREFERENCES" title="设置" subtitle="仅保存非敏感页面偏好；实际账号与凭据始终由 Magpie Host 管理。" />
      {transportError ? <Banner text={`Host Bridge 不可用：${transportError}`} type="error" /> : null}
      {error ? (
        <Banner text={`刷新失败：${error}`} type="error" />
      ) : status === "stale" ? (
        <Banner text="最近一次刷新失败，当前显示上次成功读取的只读快照。" type="warn" />
      ) : null}
      <div className="settings-grid">
        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">界面与显示</h2>
          </div>
          <SettingRow
            name="语言"
            description="界面语言跟随 Magpie Host 设置；页面名称按 Host 语言显示。"
            control={
              <Select
                id="setting-language"
                value={lang}
                options={[{ value: lang, label: LANGUAGE_NAMES[lang] ?? "Nest" }]}
                onChange={() => {}}
                disabled
                label="页面语言"
              />
            }
          />
          <SettingRow
            name="主题"
            description="跟随系统，或固定浅色 / 深色。"
            control={
              <Select
                id="setting-theme"
                value={prefs.theme}
                options={[
                  { value: "system", label: "跟随系统" },
                  { value: "light", label: "浅色" },
                  { value: "dark", label: "深色" },
                ]}
                onChange={(value) => store.updatePreferences({ theme: value })}
                label="主题"
              />
            }
          />
          <SettingRow
            name="紧凑布局"
            description="减少卡片与内容区间距，适合小屏幕。"
            control={<Switch checked={prefs.compact} onChange={(value) => store.updatePreferences({ compact: value })} label="紧凑布局" />}
          />
          <SettingRow
            name="诊断详情"
            description="活动记录仅显示经过脱敏的页面事件。"
            control={<Badge text="已脱敏" tone="good" title="不显示凭据或提示词内容" />}
          />
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 className="panel-title">数据与隐私</h2>
          </div>
          <SettingRow
            name="自动刷新"
            description="按间隔请求 Host Bridge 只读快照；离开页面时暂停。"
            control={
              <Select
                id="setting-refresh"
                value={prefs.refreshMs}
                options={REFRESH_CHOICES.map((value) => ({ value, label: REFRESH_LABELS[value] ?? `${Math.round(value / 1000)} 秒` }))}
                onChange={(value) => store.updatePreferences({ refreshMs: Number(value) })}
                label="自动刷新间隔"
              />
            }
          />
          <SettingRow
            name="记录提示词内容"
            description="不记录、不展示提示词。"
            control={<Badge text="关闭" tone="good" title="始终关闭" />}
          />
          <SettingRow
            name="凭据存储"
            description="页面不保存 API Key、Token、PIN 或 Cookie。"
            control={<Badge text="Host 管理" tone="good" title="凭据由 Magpie Host 管理" />}
          />
          <SettingRow
            name="恢复默认"
            description="重置主题、刷新间隔与紧凑布局。"
            control={
              <button
                className="button secondary"
                type="button"
                onClick={() => store.updatePreferences({ theme: "system", refreshMs: 60_000, compact: false })}
              >
                恢复默认
              </button>
            }
          />
        </section>
      </div>
      <section className="panel">
        <div className="notice">
          <Icon name="shield" />
          <div>这些设置只保存在当前页面的非敏感本地存储中；不包含账号、Token、PIN、Cookie 或提示词内容。页面不会直接访问外部网络。</div>
        </div>
      </section>
    </>
  );
}
