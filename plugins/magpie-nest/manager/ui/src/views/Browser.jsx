import { Badge, Banner, DetailRow, PageHead } from "../components/ui.jsx";
import { describeBrowserRuntime, formatTimestamp, initialOf } from "../derive.js";

const BADGES = {
  "playwright-chromium": "Pw",
  "chrome-for-testing": "Ch",
  "system-chrome": "Cr",
  lightpanda: "Lp",
  obscura: "Ob",
};

const PREFERRED_SOURCE_LABELS = {
  system: "系统引擎（优先使用，不下载）",
  installed: "已安装引擎",
  "download-required": "需要下载（仅此引擎会下载到共享缓存目录）",
};

export default function Browser({ store }) {
  const { snapshot, status, error, transportError } = store.state;
  const runtime = describeBrowserRuntime(snapshot?.browser ?? null);
  const preferred = runtime.preferredEngine;
  const preferredName = preferred
    ? (runtime.engines.find((engine) => engine.id === preferred.id)?.name ?? preferred.id)
    : "无可用引擎";
  const preferredText = preferred
    ? `${preferredName} · ${PREFERRED_SOURCE_LABELS[preferred.source] ?? preferred.source}`
    : runtime.available ? "无可用引擎" : "运行时未接入";

  const cards = runtime.engines.map((engine) => {
    const configured = engine.configured.includes("Enabled");
    const isPreferred = preferred?.id === engine.id;
    return (
      <article className="engine-card" key={engine.id}>
        <div className="engine-icon">{BADGES[engine.id] ?? initialOf(engine.name)}</div>
        <h3>{engine.name}</h3>
        <p>{engine.detail}</p>
        <div className="account-meta">
          <Badge text={configured ? "配置已启用" : "配置未启用"} tone={configured ? "enabled" : "disabled"} title={engine.configured} />
          {isPreferred ? <Badge text="首选引擎" tone="enabled" title={preferredText} /> : null}
          <Badge text={runtime.available ? `安装状态：${engine.installation}` : "安装状态未知"} tone="neutral" title={engine.installation} />
          <Badge text={runtime.available ? engine.verification : "未验证"} tone="neutral" title={engine.verification} />
        </div>
        <button className="button secondary" type="button" disabled>操作尚未开放</button>
      </article>
    );
  });

  const healthPanel = runtime.available ? (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2 className="panel-title">运行时健康</h2>
          <div className="panel-sub">来自本地只读状态快照</div>
        </div>
      </div>
      <div className="detail-list">
        <DetailRow label="健康状态" value={runtime.healthStatus} />
        <DetailRow label="进程 / CDP 连接 / 会话" value={`${runtime.processCount} / ${runtime.connectionCount} / ${runtime.sessionCount}`} />
        <DetailRow
          label="健康计数"
          value={runtime.counts
            ? `健康 ${runtime.counts.healthy} · 降级 ${runtime.counts.degraded} · 异常 ${runtime.counts.unhealthy} · 未知 ${runtime.counts.unknown}`
            : "暂无"}
        />
        <DetailRow label="快照时间" value={runtime.at ? formatTimestamp(runtime.at) : "未知"} />
      </div>
    </section>
  ) : (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2 className="panel-title">运行时健康</h2>
          <div className="panel-sub">{runtime.reason}</div>
        </div>
      </div>
    </section>
  );

  return (
    <>
      <PageHead
        eyebrow="BROWSER RUNTIME"
        title="Browser Runtime"
        subtitle="浏览器引擎目录与运行时状态；页面不探测、下载、安装或启动任何引擎。"
        right={<Badge text={runtime.runtimeConfigured ? "配置已启用" : "配置未启用"} tone={runtime.runtimeConfigured ? "enabled" : "disabled"} title={runtime.note} />}
      />
      {transportError ? <Banner text={`Host Bridge 不可用：${transportError}`} type="error" /> : null}
      {error ? (
        <Banner text={`刷新失败：${error}`} type="error" />
      ) : status === "stale" ? (
        <Banner text="最近一次刷新失败，当前显示上次成功读取的只读快照。" type="warn" />
      ) : null}
      <Banner text={runtime.note} type="info" />
      <div className="engine-grid">{cards}</div>
      {healthPanel}
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2 className="panel-title">策略与约束</h2>
            <div className="panel-sub">只读检查；不给运行时状态背书</div>
          </div>
        </div>
        <div className="detail-list">
          <DetailRow label="当前首选引擎" value={preferredText} />
          <DetailRow label="选择顺序" value="系统 Chrome/Chromium 优先 → 已安装引擎 → 仅按需下载一个默认引擎" />
          <DetailRow label="下载目录" value="共享用户目录：Linux ~/.local/share · macOS Application Support · Windows LOCALAPPDATA" />
          <DetailRow label="安全校验" value="版本锁定 · SHA-256 · 原子安装（设计与测试目标）" />
        </div>
      </section>
    </>
  );
}
