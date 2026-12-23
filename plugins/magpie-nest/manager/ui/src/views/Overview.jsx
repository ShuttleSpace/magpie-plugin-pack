import Icon from "../components/Icon.jsx";
import { Badge, Banner, QuotaItem, StatCard } from "../components/ui.jsx";
import { aggregateGroup, buildOverview, describeQuotaRow, groupModelsLabel, initialOf, providerViewFor } from "../derive.js";

export default function Overview({ store, go, openProviderModal }) {
  const { snapshot, status, error, transportError } = store.state;
  const nowMs = Date.now();
  const current = snapshot ?? { generatedAt: null, sources: {} };
  const overview = buildOverview(current, nowMs);
  const built = providerViewFor(snapshot);
  const accountsStatus = overview.sources.accounts;
  const modelsStatus = overview.sources.models;
  const quotasStatus = overview.sources.quotas;
  const accountsUsable = accountsStatus.status === "fresh" || accountsStatus.status === "stale";
  const modelsUsable = modelsStatus.status === "fresh" || modelsStatus.status === "stale";
  const quotasUsable = quotasStatus.status === "fresh" || quotasStatus.status === "stale";
  const quotaRows = quotasUsable
    ? (snapshot?.sources?.quotas?.data?.quotas ?? []).map((row) => describeQuotaRow(row, nowMs))
    : [];
  const providerRows = built.providers.slice(0, 4);

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">
            <span className="eyebrow-dot" />
            总览
          </div>
          <h2>Provider、配额与运行时</h2>
          <p>数据经本地 Magpie Bridge 只读读取；缺失字段显示 Unknown。</p>
          <div className="hero-cta">
            <button className="button primary" type="button" onClick={() => go("chat")}>开始对话</button>
            <button className="button secondary" type="button" onClick={() => go("providers")}>管理 Providers</button>
          </div>
        </div>
        <div className="hero-art" aria-hidden="true">
          <div className="orbit one" />
          <div className="orbit two" />
          <div className="orbit three" />
          <div className="orb-core">
            <img src="./icon.svg" alt="" />
          </div>
          <div className="orb-node n1" />
          <div className="orb-node n2" />
          <div className="orb-node n3" />
        </div>
      </section>

      {transportError ? <Banner text={`Host Bridge 不可用：${transportError}`} type="error" /> : null}
      {error ? (
        <Banner text={`刷新失败：${error}`} type="error" />
      ) : status === "stale" ? (
        <Banner text="最近一次刷新失败，当前显示上次成功读取的只读快照。" type="warn" />
      ) : null}

      <div className="stats">
        <StatCard icon="provider" tone="purple" value={accountsUsable ? overview.sources.providerCount : "—"} label="Provider 渠道" note="只读" />
        <StatCard icon="accounts" tone="green" value={accountsUsable ? overview.sources.accountsCount : "—"} label="账号条目" note="含禁用与未知" />
        <StatCard icon="models" tone="blue" value={modelsUsable ? overview.sources.modelsCount : "—"} label="模型目录" note="可见模型" />
        <StatCard icon="auth" tone="amber" value="—" label="认证有效性" note="无证据" />
      </div>

      <div className="grid-main">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">Provider 概览</h2>
              <div className="panel-sub">{`账号快照 · ${overview.generatedAtText}`}</div>
            </div>
            <button className="text-link" type="button" onClick={() => go("providers")}>查看全部 →</button>
          </div>
          {!accountsUsable ? (
            <div className="notice">
              <Icon name="shield" />
              <div>账号快照不可用：<Badge text="不可用" tone="unknown" /></div>
            </div>
          ) : providerRows.length === 0 ? (
            <div className="empty-copy">没有可展示的账号快照。</div>
          ) : (
            <div className="provider-mini-list">
              {providerRows.map((group) => {
                const aggregate = aggregateGroup(group);
                return (
                  <button className="provider-mini" type="button" key={group.id} onClick={() => openProviderModal(group.id)}>
                    <div className="provider-ident">
                      <div className="provider-logo">{initialOf(group.name)}</div>
                      <div>
                        <div className="provider-name">{group.name}</div>
                        <div className="provider-meta">{`${group.id} · ${group.accounts.length} 个账号`}</div>
                      </div>
                    </div>
                    <span className="tiny-metric">{groupModelsLabel(group)}</span>
                    <Badge text={aggregate.text} tone={aggregate.tone} title={aggregate.detail} />
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2 className="panel-title">配额快照</h2>
              <div className="panel-sub">缓存快照，按窗口独立展示</div>
            </div>
          </div>
          {quotaRows.length === 0 ? (
            <div className="empty-copy">未取得有效的配额快照。</div>
          ) : (
            <div className="quota-stack">
              {quotaRows.slice(0, 3).map((row) => <QuotaItem key={row.name} row={row} />)}
            </div>
          )}
        </section>
      </div>

      <div className="bottom-grid">
        <div className="panel">
          <div className="panel-head">
            <h2 className="panel-title">快捷操作</h2>
          </div>
          <div className="quick-actions">
            <button className="quick-card" type="button" onClick={() => go("chat")}>
              <div className="stat-icon purple"><Icon name="chat" /></div>
              <div><div className="quick-title">开始对话</div><div className="quick-desc">选择 Provider 与模型（只读）</div></div>
            </button>
            <button className="quick-card" type="button" onClick={() => go("browser")}>
              <div className="stat-icon green"><Icon name="browser" /></div>
              <div><div className="quick-title">Browser Runtime</div><div className="quick-desc">查看引擎与安全约束</div></div>
            </button>
            <button className="quick-card" type="button" onClick={() => go("providers")}>
              <div className="stat-icon blue"><Icon name="provider" /></div>
              <div><div className="quick-title">Providers</div><div className="quick-desc">搜索、筛选与查看详情</div></div>
            </button>
            <button className="quick-card" type="button" onClick={() => go("activity")}>
              <div className="stat-icon amber"><Icon name="activity" /></div>
              <div><div className="quick-title">活动记录</div><div className="quick-desc">本地脱敏事件</div></div>
            </button>
          </div>
        </div>
        <section className="panel">
          <div className="notice">
            <Icon name="shield" />
            <div>页面只通过 Magpie Host Bridge 读取，不直接访问 Provider，也不创建账号或凭据。</div>
          </div>
        </section>
      </div>
    </>
  );
}
