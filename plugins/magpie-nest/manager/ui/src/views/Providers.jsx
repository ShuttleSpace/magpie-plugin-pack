import Icon from "../components/Icon.jsx";
import { Badge, Banner, PageHead, Select } from "../components/ui.jsx";
import { aggregateGroup, groupModelsLabel, initialOf, providerViewFor } from "../derive.js";

export default function Providers({ store, openProviderModal }) {
  const { snapshot, status, error, transportError } = store.state;
  const built = providerViewFor(snapshot, {
    search: store.state.providersSearch,
    filter: store.state.providersFilter,
  });
  const groups = [...built.providers];
  if (store.state.providersSort === "models") {
    const count = (group) => new Set(group.accounts.flatMap((account) => account.models?.ids ?? [])).size;
    groups.sort((a, b) => count(b) - count(a) || a.name.localeCompare(b.name));
  }

  const controls = (
    <div className="filters">
      <div className="searchbox">
        <Icon name="search" />
        <input
          id="provider-search"
          type="search"
          value={store.state.providersSearch}
          placeholder="搜索 Provider、账号或模型"
          aria-label="搜索 Provider、账号或模型"
          onChange={(event) => store.setField("providersSearch", event.target.value)}
        />
      </div>
      <Select
        id="provider-filter"
        value={store.state.providersFilter}
        options={[
          { value: "all", label: "全部状态" },
          { value: "enabled", label: "已启用" },
          { value: "disabled", label: "已禁用" },
          { value: "unknown", label: "状态未知" },
        ]}
        onChange={(value) => store.setField("providersFilter", value)}
        label="按启用状态筛选"
      />
      <Select
        id="provider-sort"
        value={store.state.providersSort}
        options={[
          { value: "name", label: "按名称排序" },
          { value: "models", label: "按模型数量排序" },
        ]}
        onChange={(value) => store.setField("providersSort", value)}
        label="排序方式"
      />
    </div>
  );

  const accountsUsable = built.accountsStatus.status === "fresh" || built.accountsStatus.status === "stale";

  return (
    <>
      <PageHead
        eyebrow="NEST PROVIDERS"
        title="Providers"
        subtitle="Nest 支持的全部网页版 AI 渠道（27 个）；账号与模型状态来自 Magpie，认证状态始终未知。"
        right={controls}
      />
      {transportError ? <Banner text={`Host Bridge 不可用：${transportError}`} type="error" /> : null}
      {error ? (
        <Banner text={`刷新失败：${error}`} type="error" />
      ) : status === "stale" ? (
        <Banner text="最近一次刷新失败，当前显示上次成功读取的只读快照。" type="warn" />
      ) : null}
      {built.errors.length > 0 ? <Banner text={`部分数据源未通过校验：${built.errors.join("；")}`} type="warn" /> : null}
      {!accountsUsable ? (
        <Banner text="账号快照不可用；以下仅展示 Nest 渠道目录，账号状态未知。" type="error" />
      ) : null}
      {groups.length === 0 ? (
        <div className="empty-copy">没有匹配当前搜索与筛选的 Provider。</div>
      ) : (
        <div className="provider-grid">
          {groups.map((group) => {
            const aggregate = aggregateGroup(group);
            return (
              <article
                className="provider-card"
                key={group.id}
                tabIndex={0}
                role="button"
                aria-label={`${group.name} 详情`}
                onClick={() => openProviderModal(group.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openProviderModal(group.id);
                  }
                }}
              >
                <div className="provider-card-top">
                  <div className="provider-logo">{initialOf(group.name)}</div>
                  <Badge text={aggregate.text} tone={aggregate.tone} title={aggregate.detail} />
                </div>
                <h3>{group.name}</h3>
                <p>{`${group.id} · ${group.accounts.length} 个账号`}</p>
                <div className="provider-card-foot">
                  <span>{`认证：未知 · ${groupModelsLabel(group)}`}</span>
                  <span>查看 →</span>
                </div>
              </article>
            );
          })}
        </div>
      )}
      <p className="subtitle">缺失字段保持 Unknown；点击 Provider 卡片查看账号、模型与配额快照。</p>
    </>
  );
}
