import { Banner, PageHead, Select } from "../components/ui.jsx";
import { formatTimestamp } from "../derive.js";

const CATEGORY = (entry) => {
  if (entry.kind === "connection" || entry.kind === "stream") return "connection";
  if (entry.kind === "refresh" || entry.kind === "operation") return "refresh";
  if (entry.kind === "security") return "security";
  if (entry.kind === "settings") return "settings";
  return "other";
};

const SYMBOLS = { connection: "⇄", stream: "≋", refresh: "↻", operation: "＋", security: "!", settings: "⚙", other: "·" };
const TITLES = {
  connection: "连接",
  stream: "事件流",
  refresh: "刷新",
  operation: "操作",
  security: "安全",
  settings: "设置",
  other: "事件",
};

export default function Activity({ store }) {
  const { status, error, transportError } = store.state;
  const bridge = store.getBridge();
  const all = bridge ? bridge.getActivity() : [];
  const items = all
    .filter((entry) => store.state.activityFilter === "all" || CATEGORY(entry) === store.state.activityFilter)
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));

  const controls = (
    <div className="filters">
      <Select
        id="activity-filter"
        value={store.state.activityFilter}
        options={[
          { value: "all", label: "全部事件" },
          { value: "connection", label: "连接与事件流" },
          { value: "refresh", label: "刷新与操作" },
          { value: "security", label: "安全" },
          { value: "settings", label: "设置" },
          { value: "other", label: "其他" },
        ]}
        onChange={(value) => store.setActivityFilter(value)}
        label="筛选活动记录"
      />
      <button className="activity-clear" type="button" disabled={all.length === 0} onClick={() => store.clearActivity()}>
        清空
      </button>
    </div>
  );

  return (
    <>
      <PageHead
        eyebrow="LOCAL AUDIT TRAIL"
        title="活动记录"
        subtitle="仅保留页面内脱敏事件；不包含提示词内容、Token、PIN 或 Cookie。"
        right={controls}
      />
      {transportError ? <Banner text={`Host Bridge 不可用：${transportError}`} type="error" /> : null}
      {error ? (
        <Banner text={`刷新失败：${error}`} type="error" />
      ) : status === "stale" ? (
        <Banner text="最近一次刷新失败，当前显示上次成功读取的只读快照。" type="warn" />
      ) : null}
      {items.length === 0 ? (
        <div className="activity-empty">
          {all.length === 0 ? "暂无活动记录。刷新或切换视图后会记录页面事件。" : "没有匹配当前筛选的活动记录。"}
        </div>
      ) : (
        <div className="activity-list">
          {items.map((entry, index) => (
            <div className="activity-row" key={`${entry.at}-${index}`}>
              <div className="activity-symbol" aria-hidden="true">{SYMBOLS[entry.kind] ?? "·"}</div>
              <div>
                <div className="activity-title">{TITLES[entry.kind] ?? entry.kind}</div>
                <div className="activity-desc">{entry.message}</div>
              </div>
              <div className="activity-time">{formatTimestamp(entry.at)}</div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
