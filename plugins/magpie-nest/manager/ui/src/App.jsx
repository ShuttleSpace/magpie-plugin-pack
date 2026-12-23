import { useEffect, useSyncExternalStore } from "react";
import Icon from "./components/Icon.jsx";
import { Badge, DetailRow, Banner, QuotaItem } from "./components/ui.jsx";
import { aggregateGroup, buildOverview, enabledBadgeModel, enabledLabel, groupModelsLabel, initialOf, modelsBadgeModel, modelsLabel, providerViewFor } from "./derive.js";
import { brandName, VIEWS } from "./i18n.js";
import Activity from "./views/Activity.jsx";
import Browser from "./views/Browser.jsx";
import Chat from "./views/Chat.jsx";
import Overview from "./views/Overview.jsx";
import Providers from "./views/Providers.jsx";
import Settings from "./views/Settings.jsx";

const NAV_WORKSPACE = [
  { id: "overview", icon: "overview", label: "总览" },
  { id: "providers", icon: "provider", label: "Providers" },
  { id: "chat", icon: "chat", label: "Chat" },
  { id: "browser", icon: "browser", label: "Browser Runtime" },
];
const NAV_SYSTEM = [
  { id: "activity", icon: "activity", label: "活动记录" },
  { id: "settings", icon: "settings", label: "设置" },
];

function connectionSummary(status, hasBridge, transportError) {
  switch (status) {
    case "ready":
      return { state: "ready", text: "已连接 · 只读快照", pill: "已连接", tone: "good" };
    case "refreshing":
      return { state: "refreshing", text: "刷新中…", pill: "连接中", tone: "warn" };
    case "stale":
      return { state: "stale", text: "数据已过期 · 显示上次快照", pill: "快照已过期", tone: "warn" };
    case "unavailable":
      return { state: "unavailable", text: "服务不可用", pill: "不可用", tone: "bad" };
    case "loading":
      return { state: "loading", text: "正在连接 Host Bridge…", pill: "连接中", tone: "warn" };
    default:
      return hasBridge
        ? { state: "idle", text: "正在连接 Host Bridge…", pill: "连接中", tone: "warn" }
        : { state: "unavailable", text: "Host Bridge 不可用", pill: "不可用", tone: "bad" };
  }
}

function ProviderModal({ store }) {
  const providerId = store.state.modalProviderId;
  if (providerId === null) return null;
  const built = providerViewFor(store.state.snapshot);
  const group = built.providers.find((entry) => entry.id === providerId);
  if (!group) return null;
  const aggregate = aggregateGroup(group);
  const quotaRows = [];
  const seenQuota = new Set();
  for (const account of group.accounts) {
    for (const row of account.quotaRows ?? []) {
      const key = `${row.name}|${row.status}|${row.readAtText}|${row.error ?? ""}`;
      if (seenQuota.has(key)) continue;
      seenQuota.add(key);
      quotaRows.push(row);
    }
  }

  return (
    <div
      className="modal-backdrop open"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) store.closeModal();
      }}
    >
      <div className="modal wide" role="document">
        <div className="modal-head">
          <h3 id="modal-title">{group.name}</h3>
          <button className="modal-close" type="button" aria-label="关闭" onClick={() => store.closeModal()}>×</button>
        </div>
        <p id="modal-description">{`${group.id} · ${group.accounts.length} 个账号 · 只读数据`}</p>
        <div className="modal-body">
          <div className="detail-list">
            <DetailRow label="Provider ID" value={group.id} />
            <DetailRow label="账号条目" value={String(group.accounts.length)} />
            <DetailRow label="启用状态" value={aggregate.text} />
            <DetailRow label="认证状态" value="未知" />
            <DetailRow label="模型可见性" value={groupModelsLabel(group)} />
          </div>
          <div className="panel-sub">账号条目（认证状态未知）</div>
          {group.accounts.length === 0 ? (
            <div className="panel-sub">尚未在 Magpie 中登录或启用该渠道。</div>
          ) : null}
          <div className="account-list">
            {group.accounts.map((account) => {
              const meta = [account.provider, account.plan, account.user].filter(Boolean).join(" · ");
              const enabled = enabledBadgeModel(account);
              const models = modelsBadgeModel(account.models);
              return (
                <div className="account-card" key={account.accountRef ?? account.title}>
                  <div className="account-top">
                    <div className="account-avatar">{initialOf(account.title || account.providerName)}</div>
                    <div className="account-info">
                      <div className="account-name">{account.title}</div>
                      <div className="account-id">{meta || account.accountRef || "accountRef 未提供"}</div>
                    </div>
                  </div>
                  <div className="account-meta">
                    <Badge text={enabledLabel(enabled)} tone={enabled.tone} title={enabled.detail} />
                    <Badge text="认证未知" tone="unknown" title={account.authentication?.detail ?? "没有认证证据"} />
                    <Badge text={modelsLabel(models)} tone={models.tone} title={models.detail ?? modelsLabel(models)} />
                  </div>
                  {account.models?.ids?.length ? (
                    <div className="model-id">{account.models.ids.join(" · ")}</div>
                  ) : null}
                </div>
              );
            })}
          </div>
          {quotaRows.length > 0 ? (
            <>
              <div className="panel-sub">配额快照（按 Provider 关联，只读缓存）</div>
              <div className="quota-stack">
                {quotaRows.map((row) => <QuotaItem key={`${row.name}|${row.status}|${row.readAtText}`} row={row} />)}
              </div>
            </>
          ) : null}
          {built.errors.length > 0 ? (
            <Banner text={`部分数据源不可用：${built.errors.join("；")}`} type="warn" />
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function App({ store }) {
  useSyncExternalStore(store.subscribe, store.getVersion);
  const state = store.state;
  const bridge = store.getBridge();
  const brand = brandName();
  const summary = connectionSummary(state.status, Boolean(bridge), state.transportError);
  const connected = state.status === "ready" || state.status === "refreshing" || state.status === "stale";
  const hostPillText = summary.state === "unavailable" || (!bridge && state.status === "idle") ? "OFFLINE" : "HOST BRIDGE";
  const hostPillClass = `host-pill${connected ? " host-pill-ready" : summary.tone === "bad" ? " host-pill-offline" : ""}`;
  const pillClass = `preview-pill${connected ? " host-pill-ready" : summary.tone === "bad" ? " host-pill-offline" : ""}`;

  const overview = state.snapshot ? buildOverview(state.snapshot, Date.now()) : null;
  const accounts = overview?.sources?.accounts;
  const usable = accounts && (accounts.status === "fresh" || accounts.status === "stale");
  const navProviderCount = usable ? String(overview.sources.providerCount) : "—";

  useEffect(() => {
    document.title = brand;
  }, [brand]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === "Escape") store.closeModal();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [store]);

  const go = (view) => store.setView(view);
  const openProviderModal = (id) => store.openProviderModal(id);

  let viewNode;
  switch (state.view) {
    case "providers":
      viewNode = <Providers store={store} openProviderModal={openProviderModal} />;
      break;
    case "chat":
      viewNode = <Chat store={store} />;
      break;
    case "browser":
      viewNode = <Browser store={store} />;
      break;
    case "activity":
      viewNode = <Activity store={store} />;
      break;
    case "settings":
      viewNode = <Settings store={store} />;
      break;
    default:
      viewNode = <Overview store={store} go={go} openProviderModal={openProviderModal} />;
  }

  return (
    <>
      <div className="app">
        <aside className="sidebar">
          <div className="brand">
            <img className="brand-icon" src="./icon.svg" alt="" width="32" height="32" />
            <div>
              <div className="brand-name" id="brand-name">{brand}</div>
              <div className="brand-sub">NEST</div>
            </div>
          </div>

          <div className="nav-label">工作区</div>
          <nav className="nav-list" aria-label="主导航">
            {NAV_WORKSPACE.map((item) => (
              <button
                key={item.id}
                className={`nav-item${state.view === item.id ? " active" : ""}`}
                type="button"
                aria-current={state.view === item.id ? "page" : "false"}
                onClick={() => go(item.id)}
              >
                <Icon name={item.icon} />
                <span className="nav-text">{item.label}</span>
                {item.id === "providers" ? <span className="nav-count" id="nav-provider-count">{navProviderCount}</span> : null}
              </button>
            ))}
          </nav>

          <div className="nav-label">系统</div>
          <nav className="nav-list" aria-label="系统导航">
            {NAV_SYSTEM.map((item) => (
              <button
                key={item.id}
                className={`nav-item${state.view === item.id ? " active" : ""}`}
                type="button"
                aria-current={state.view === item.id ? "page" : "false"}
                onClick={() => go(item.id)}
              >
                <Icon name={item.icon} />
                <span className="nav-text">{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="sidebar-spacer" />

          <div className="host-card">
            <div className="host-head">
              <span className={`host-dot ${connected ? (state.status === "stale" ? "warn" : "good") : "bad"}`} />
              <span className="host-label">MAGPIE HOST</span>
              <span className={hostPillClass}>{hostPillText}</span>
            </div>
            <div className="host-sub" id="host-card-text">
              {state.transportError ? `Host Bridge 不可用：${state.transportError}` : summary.text}
            </div>
          </div>
          <div className="sidebar-foot">只读 · 本地桥接</div>
        </aside>

        <main className="main">
          <header className="topbar">
            <div className="crumbs">
              <span id="crumb-brand">{brand}</span><span>/</span><span className="crumb-current" id="crumb-current">{VIEWS[state.view] ?? "总览"}</span>
            </div>
            <div className="top-actions">
              <span className={pillClass} id="bridge-pill">{`MAGPIE BRIDGE · ${summary.pill}`}</span>
              <button
                className="icon-button"
                id="refresh-button"
                type="button"
                aria-label="刷新 Magpie 数据"
                title="刷新 Magpie 数据"
                disabled={!bridge || state.status === "loading"}
                aria-busy={state.status === "refreshing" ? "true" : "false"}
                onClick={() => store.refresh(true)}
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M20 11a8 8 0 1 0-2.3 5.7" />
                  <path d="M20 4v7h-7" />
                </svg>
              </button>
              <div className="avatar" aria-hidden="true">M</div>
            </div>
          </header>

          <div className="content" id="main">
            <section className="view active">{viewNode}</section>
          </div>
        </main>
      </div>

      <ProviderModal store={store} />

      <div className={`toast${state.toast ? " show" : ""}`} id="toast" role="status" aria-live="polite">
        {state.toast ?? ""}
      </div>
    </>
  );
}
