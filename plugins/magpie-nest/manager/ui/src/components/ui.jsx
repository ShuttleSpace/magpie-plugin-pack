import { parseMarkdown, parseInline } from "../lib/ui/chat-view-model.js";
import { quotaLabel, quotaValue, resultDetail, resultLabel } from "../derive.js";
import { describeResult } from "../lib/ui/view-model.js";
import Icon from "./Icon.jsx";

export function toneClass(tone) {
  switch (tone) {
    case "fresh":
    case "enabled":
    case "good":
      return "good";
    case "stale":
    case "snapshot":
    case "warn":
      return "warn";
    case "info":
      return "info";
    case "error":
    case "bad":
      return "bad";
    default:
      return "neutral";
  }
}

export function Badge({ text, tone = "neutral", title }) {
  return (
    <span className={`status ${toneClass(tone)}`} title={title ?? text}>
      {text}
    </span>
  );
}

export function ResultBadge({ result, nowMs = Date.now() }) {
  const view = describeResult(result, nowMs);
  return <Badge text={resultLabel(view)} tone={view.tone} title={resultDetail(view)} />;
}

export function Select({ id, value, options, onChange, disabled = false, label = null }) {
  return (
    <select
      id={id}
      className="filter-select"
      disabled={disabled}
      aria-label={label ?? id}
      value={String(value)}
      onChange={(event) => onChange?.(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value} disabled={option.disabled === true}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

function Inline({ text }) {
  return parseInline(text).map((token, index) => {
    if (token.type === "code") return <code key={index} className="chat-inline-code">{token.text}</code>;
    if (token.type === "strong") return <strong key={index}>{token.text}</strong>;
    if (token.type === "em") return <em key={index}>{token.text}</em>;
    return token.text;
  });
}

export function Markdown({ text }) {
  return parseMarkdown(text).map((block, index) => {
    switch (block.type) {
      case "code":
        return (
          <pre key={index} className="chat-code">
            <code>{block.text}</code>
          </pre>
        );
      case "heading": {
        const Tag = `h${Math.min(4, block.level + 2)}`;
        return <Tag key={index} className="chat-md-heading"><Inline text={block.text} /></Tag>;
      }
      case "list": {
        const Tag = block.ordered ? "ol" : "ul";
        return (
          <Tag key={index} className="chat-md-list">
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}><Inline text={item} /></li>
            ))}
          </Tag>
        );
      }
      case "quote":
        return <blockquote key={index} className="chat-md-quote"><Inline text={block.text} /></blockquote>;
      default:
        return <p key={index} className="chat-md-paragraph"><Inline text={block.text} /></p>;
    }
  });
}

export function PageHead({ eyebrow, title, subtitle, right = null }) {
  return (
    <div className="page-head">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p className="subtitle">{subtitle}</p>
      </div>
      {right}
    </div>
  );
}

export function StatCard({ icon, tone, value, label, note }) {
  return (
    <div className="stat-card">
      <div className={`stat-icon ${tone}`}>
        <Icon name={icon} />
      </div>
      <div>
        <div className="stat-value">{value}</div>
        <div className="stat-label">{label}</div>
      </div>
      <span className="stat-note">{note}</span>
    </div>
  );
}

export function QuotaItem({ row }) {
  const value = quotaValue(row);
  return (
    <div className="quota-item">
      <div className="quota-top">
        <span className="quota-name">{row.name}</span>
        <span className="quota-value" title={value}>{value}</span>
      </div>
      <div className="quota-bar" aria-hidden="true" />
      <div className="quota-foot">
        <span>{`读取于 ${row.readAtText}`}</span>
        <span>{quotaLabel(row)}</span>
      </div>
    </div>
  );
}

export function DetailRow({ label, value }) {
  return (
    <div className="detail-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

export function Banner({ text, type = "info" }) {
  return (
    <div className={`banner banner-${type}`} role={type === "error" ? "alert" : "status"}>
      {text}
    </div>
  );
}

export function Switch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch${checked ? " on" : ""}`}
      onClick={() => onChange(!checked)}
    />
  );
}
