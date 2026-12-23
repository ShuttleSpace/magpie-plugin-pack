import { n as require_client, r as require_react, t as require_jsx_runtime } from "./app-react.js";
import { buildHistoryMessages, finishReasonLabel, formatUsage, parseInline, parseMarkdown, sessionTitle } from "./lib/ui/chat-view-model.js";
import { REFRESH_CHOICES, buildOverview, buildProvidersView, describeBrowserRuntime, describeEnabled, describeExecutionPath, describeFallbackStatus, describeModels, describeQuotaRow, formatTimestamp, loadPreferences, parseBootContext, savePreferences } from "./lib/ui/view-model.js";
import { createNestBridge } from "./lib/ui/nest-bridge.js";
import { createPageTransport } from "./lib/ui/transport-adapter.js";
import { applyChatStreamEvent, createChatStreamState } from "./lib/magpie/chat-contract.js";
import { canSendMessage, draftKeyFor, sendBlockedReason } from "./lib/ui/chat-composer-state.js";
// src/components/Icon.jsx
var import_react = require_react();
var import_client = require_client();
var import_jsx_runtime = require_jsx_runtime();
var PATHS = {
	overview: /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ import_jsx_runtime.jsx("rect", {
			x: "3",
			y: "3",
			width: "7",
			height: "7",
			rx: "1.5"
		}),
		/* @__PURE__ */ import_jsx_runtime.jsx("rect", {
			x: "14",
			y: "3",
			width: "7",
			height: "7",
			rx: "1.5"
		}),
		/* @__PURE__ */ import_jsx_runtime.jsx("rect", {
			x: "3",
			y: "14",
			width: "7",
			height: "7",
			rx: "1.5"
		}),
		/* @__PURE__ */ import_jsx_runtime.jsx("rect", {
			x: "14",
			y: "14",
			width: "7",
			height: "7",
			rx: "1.5"
		})
	] }),
	provider: /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [/* @__PURE__ */ import_jsx_runtime.jsx("circle", {
		cx: "12",
		cy: "12",
		r: "8"
	}), /* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "M4 12h16M12 4c2.5 2.2 3.8 5 3.8 8s-1.3 5.8-3.8 8c-2.5-2.2-3.8-5-3.8-8S9.5 6.2 12 4Z" })] }),
	accounts: /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [/* @__PURE__ */ import_jsx_runtime.jsx("circle", {
		cx: "12",
		cy: "8",
		r: "3.5"
	}), /* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "M5 19c.7-3.2 3.4-5 7-5s6.3 1.8 7 5" })] }),
	models: /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [/* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z" }), /* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "m4 7.5 8 4.5 8-4.5M12 12v9" })] }),
	auth: /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [/* @__PURE__ */ import_jsx_runtime.jsx("rect", {
		x: "5",
		y: "10",
		width: "14",
		height: "10",
		rx: "2"
	}), /* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "M8 10V7a4 4 0 0 1 8 0v3" })] }),
	chat: /* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v7A2.5 2.5 0 0 1 17.5 15H10l-4.5 4v-4H6.5A2.5 2.5 0 0 1 4 12.5v-7Z" }),
	browser: /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [/* @__PURE__ */ import_jsx_runtime.jsx("rect", {
		x: "3",
		y: "4",
		width: "18",
		height: "16",
		rx: "2"
	}), /* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "M3 9h18M7 6.5h.01M10 6.5h.01" })] }),
	activity: /* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "M3 12h4l2.2-6 4.2 12 2.2-6H21" }),
	settings: /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [/* @__PURE__ */ import_jsx_runtime.jsx("circle", {
		cx: "12",
		cy: "12",
		r: "3"
	}), /* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1Z" })] }),
	search: /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [/* @__PURE__ */ import_jsx_runtime.jsx("circle", {
		cx: "11",
		cy: "11",
		r: "6.5"
	}), /* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "m16 16 4 4" })] }),
	shield: /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [/* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "M12 3 5 6v5c0 4.4 2.9 8.1 7 9.5 4.1-1.4 7-5.1 7-9.5V6l-7-3Z" }), /* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "m9 12 2 2 4-4" })] })
};
function Icon({ name }) {
	return /* @__PURE__ */ import_jsx_runtime.jsx("svg", {
		viewBox: "0 0 24 24",
		"aria-hidden": "true",
		children: PATHS[name] ?? PATHS.activity
	});
}
// src/derive.js
function providerViewFor(snapshot, options = {}) {
	return buildProvidersView({
		accountsResult: snapshot?.sources?.accounts,
		modelsResult: snapshot?.sources?.models,
		quotasResult: snapshot?.sources?.quotas,
		providerCatalogue: snapshot?.nestProviders ?? [],
		nowMs: Date.now(),
		...options
	});
}
function initialOf(text) {
	const trimmed = typeof text === "string" ? text.trim() : "";
	return (trimmed ? trimmed.slice(0, 1) : "?").toUpperCase();
}
function aggregateGroup(group) {
	if (group.accounts.length === 0) return {
		text: "未登录",
		tone: "unknown",
		detail: "该 Nest 渠道尚未在 Magpie 中登录或启用。"
	};
	const states = group.accounts.map((account) => account.enabled?.state);
	if (states.includes("enabled")) return {
		text: "已启用",
		tone: "enabled",
		detail: "至少一个账号 on=true；不代表厂商认证。"
	};
	if (states.length > 0 && states.every((value) => value === "disabled")) return {
		text: "已禁用",
		tone: "disabled",
		detail: "该 Provider 的所有账号 on=false。"
	};
	return {
		text: "状态未知",
		tone: "unknown",
		detail: "缺少可判定的 on 状态。"
	};
}
function groupModelsLabel(group) {
	const listed = group.accounts.filter((account) => account.models?.state === "listed");
	if (listed.length > 0) {
		const ids = new Set(listed.flatMap((account) => account.models.ids ?? []));
		return ids.size > 0 ? `${ids.size} 个模型` : "暂无可见模型";
	}
	if (group.accounts.length > 0 && group.accounts.every((account) => account.models?.state === "none")) return "暂无可见模型";
	return "模型未知";
}
function quotaLabel(row) {
	switch (row?.status) {
		case "cached-snapshot": return "缓存快照";
		case "error": return "快照错误";
		case "invalid-read-at": return "时间戳无效";
		default: return "未知";
	}
}
function quotaValue(row) {
	if (Array.isArray(row?.windows) && row.windows.length > 0) return row.windows.map((window) => `${window.name}：${window.display}`).join(" · ");
	return quotaLabel(row);
}
function enabledLabel(enabled) {
	if (enabled.state === "enabled") return "已启用";
	if (enabled.state === "disabled") return "已禁用";
	return "状态未知";
}
function enabledBadgeModel(account) {
	return account?.enabled ?? describeEnabled(account);
}
function modelsLabel(models) {
	if (models.state === "listed") return models.count > 0 ? `${models.count} 个模型` : "暂无可见模型";
	if (models.state === "none") return "暂无可见模型";
	return "模型未知";
}
function modelsBadgeModel(modelsInfo) {
	return modelsInfo?.state ? modelsInfo : describeModels(modelsInfo);
}
// src/components/ui.jsx
function toneClass(tone) {
	switch (tone) {
		case "fresh":
		case "enabled":
		case "good": return "good";
		case "stale":
		case "snapshot":
		case "warn": return "warn";
		case "info": return "info";
		case "error":
		case "bad": return "bad";
		default: return "neutral";
	}
}
function Badge({ text, tone = "neutral", title }) {
	return /* @__PURE__ */ import_jsx_runtime.jsx("span", {
		className: `status ${toneClass(tone)}`,
		title: title ?? text,
		children: text
	});
}
function Select({ id, value, options, onChange, disabled = false, label = null }) {
	return /* @__PURE__ */ import_jsx_runtime.jsx("select", {
		id,
		className: "filter-select",
		disabled,
		"aria-label": label ?? id,
		value: String(value),
		onChange: (event) => onChange?.(event.target.value),
		children: options.map((option) => /* @__PURE__ */ import_jsx_runtime.jsx("option", {
			value: option.value,
			disabled: option.disabled === true,
			children: option.label
		}, option.value))
	});
}
function Inline({ text }) {
	return parseInline(text).map((token, index) => {
		if (token.type === "code") return /* @__PURE__ */ import_jsx_runtime.jsx("code", {
			className: "chat-inline-code",
			children: token.text
		}, index);
		if (token.type === "strong") return /* @__PURE__ */ import_jsx_runtime.jsx("strong", { children: token.text }, index);
		if (token.type === "em") return /* @__PURE__ */ import_jsx_runtime.jsx("em", { children: token.text }, index);
		return token.text;
	});
}
function Markdown({ text }) {
	return parseMarkdown(text).map((block, index) => {
		switch (block.type) {
			case "code": return /* @__PURE__ */ import_jsx_runtime.jsx("pre", {
				className: "chat-code",
				children: /* @__PURE__ */ import_jsx_runtime.jsx("code", { children: block.text })
			}, index);
			case "heading": {
				const Tag = `h${Math.min(4, block.level + 2)}`;
				return /* @__PURE__ */ import_jsx_runtime.jsx(Tag, {
					className: "chat-md-heading",
					children: /* @__PURE__ */ import_jsx_runtime.jsx(Inline, { text: block.text })
				}, index);
			}
			case "list": {
				const Tag = block.ordered ? "ol" : "ul";
				return /* @__PURE__ */ import_jsx_runtime.jsx(Tag, {
					className: "chat-md-list",
					children: block.items.map((item, itemIndex) => /* @__PURE__ */ import_jsx_runtime.jsx("li", { children: /* @__PURE__ */ import_jsx_runtime.jsx(Inline, { text: item }) }, itemIndex))
				}, index);
			}
			case "quote": return /* @__PURE__ */ import_jsx_runtime.jsx("blockquote", {
				className: "chat-md-quote",
				children: /* @__PURE__ */ import_jsx_runtime.jsx(Inline, { text: block.text })
			}, index);
			default: return /* @__PURE__ */ import_jsx_runtime.jsx("p", {
				className: "chat-md-paragraph",
				children: /* @__PURE__ */ import_jsx_runtime.jsx(Inline, { text: block.text })
			}, index);
		}
	});
}
function PageHead({ eyebrow, title, subtitle, right = null }) {
	return /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
		className: "page-head",
		children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [
			/* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "eyebrow",
				children: eyebrow
			}),
			/* @__PURE__ */ import_jsx_runtime.jsx("h1", { children: title }),
			/* @__PURE__ */ import_jsx_runtime.jsx("p", {
				className: "subtitle",
				children: subtitle
			})
		] }), right]
	});
}
function StatCard({ icon, tone, value, label, note }) {
	return /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
		className: "stat-card",
		children: [
			/* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: `stat-icon ${tone}`,
				children: /* @__PURE__ */ import_jsx_runtime.jsx(Icon, { name: icon })
			}),
			/* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "stat-value",
				children: value
			}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "stat-label",
				children: label
			})] }),
			/* @__PURE__ */ import_jsx_runtime.jsx("span", {
				className: "stat-note",
				children: note
			})
		]
	});
}
function QuotaItem({ row }) {
	const value = quotaValue(row);
	return /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
		className: "quota-item",
		children: [
			/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				className: "quota-top",
				children: [/* @__PURE__ */ import_jsx_runtime.jsx("span", {
					className: "quota-name",
					children: row.name
				}), /* @__PURE__ */ import_jsx_runtime.jsx("span", {
					className: "quota-value",
					title: value,
					children: value
				})]
			}),
			/* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "quota-bar",
				"aria-hidden": "true"
			}),
			/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				className: "quota-foot",
				children: [/* @__PURE__ */ import_jsx_runtime.jsx("span", { children: `读取于 ${row.readAtText}` }), /* @__PURE__ */ import_jsx_runtime.jsx("span", { children: quotaLabel(row) })]
			})
		]
	});
}
function DetailRow({ label, value }) {
	return /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
		className: "detail-row",
		children: [/* @__PURE__ */ import_jsx_runtime.jsx("span", { children: label }), /* @__PURE__ */ import_jsx_runtime.jsx("strong", { children: value })]
	});
}
function Banner({ text, type = "info" }) {
	return /* @__PURE__ */ import_jsx_runtime.jsx("div", {
		className: `banner banner-${type}`,
		role: type === "error" ? "alert" : "status",
		children: text
	});
}
function Switch({ checked, onChange, label }) {
	return /* @__PURE__ */ import_jsx_runtime.jsx("button", {
		type: "button",
		role: "switch",
		"aria-checked": checked,
		"aria-label": label,
		className: `switch${checked ? " on" : ""}`,
		onClick: () => onChange(!checked)
	});
}
// src/i18n.js
var VIEWS = Object.freeze({
	overview: "总览",
	providers: "Providers",
	chat: "Chat",
	browser: "Browser Runtime",
	activity: "活动记录",
	settings: "设置"
});
var REFRESH_LABELS = Object.freeze({
	15e3: "15 秒",
	3e4: "30 秒",
	6e4: "60 秒",
	3e5: "5 分钟"
});
var LANGUAGE_NAMES = Object.freeze({
	zh: "简体中文",
	"zh-tw": "繁體中文",
	en: "English",
	ja: "日本語",
	de: "Deutsch",
	ko: "한국어"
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
function hostLang() {
	return normalizeLang(document.documentElement?.lang || globalThis.navigator?.language);
}
function brandName() {
	switch (hostLang()) {
		case "zh": return "鹊巢";
		case "zh-tw": return "鵲巢";
		case "ja": return "ネスト";
		case "ko": return "둥지";
		default: return "Nest";
	}
}
// src/views/Activity.jsx
var CATEGORY = (entry) => {
	if (entry.kind === "connection" || entry.kind === "stream") return "connection";
	if (entry.kind === "refresh" || entry.kind === "operation") return "refresh";
	if (entry.kind === "security") return "security";
	if (entry.kind === "settings") return "settings";
	return "other";
};
var SYMBOLS = {
	connection: "⇄",
	stream: "≋",
	refresh: "↻",
	operation: "＋",
	security: "!",
	settings: "⚙",
	other: "·"
};
var TITLES = {
	connection: "连接",
	stream: "事件流",
	refresh: "刷新",
	operation: "操作",
	security: "安全",
	settings: "设置",
	other: "事件"
};
function Activity({ store }) {
	const { status, error, transportError } = store.state;
	const bridge = store.getBridge();
	const all = bridge ? bridge.getActivity() : [];
	const items = all.filter((entry) => store.state.activityFilter === "all" || CATEGORY(entry) === store.state.activityFilter).sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
	const controls = /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
		className: "filters",
		children: [/* @__PURE__ */ import_jsx_runtime.jsx(Select, {
			id: "activity-filter",
			value: store.state.activityFilter,
			options: [
				{
					value: "all",
					label: "全部事件"
				},
				{
					value: "connection",
					label: "连接与事件流"
				},
				{
					value: "refresh",
					label: "刷新与操作"
				},
				{
					value: "security",
					label: "安全"
				},
				{
					value: "settings",
					label: "设置"
				},
				{
					value: "other",
					label: "其他"
				}
			],
			onChange: (value) => store.setActivityFilter(value),
			label: "筛选活动记录"
		}), /* @__PURE__ */ import_jsx_runtime.jsx("button", {
			className: "activity-clear",
			type: "button",
			disabled: all.length === 0,
			onClick: () => store.clearActivity(),
			children: "清空"
		})]
	});
	return /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ import_jsx_runtime.jsx(PageHead, {
			eyebrow: "LOCAL AUDIT TRAIL",
			title: "活动记录",
			subtitle: "仅保留页面内脱敏事件；不包含提示词内容、Token、PIN 或 Cookie。",
			right: controls
		}),
		transportError ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `Host Bridge 不可用：${transportError}`,
			type: "error"
		}) : null,
		error ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `刷新失败：${error}`,
			type: "error"
		}) : status === "stale" ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: "最近一次刷新失败，当前显示上次成功读取的只读快照。",
			type: "warn"
		}) : null,
		items.length === 0 ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: "activity-empty",
			children: all.length === 0 ? "暂无活动记录。刷新或切换视图后会记录页面事件。" : "没有匹配当前筛选的活动记录。"
		}) : /* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: "activity-list",
			children: items.map((entry, index) => /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				className: "activity-row",
				children: [
					/* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "activity-symbol",
						"aria-hidden": "true",
						children: SYMBOLS[entry.kind] ?? "·"
					}),
					/* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "activity-title",
						children: TITLES[entry.kind] ?? entry.kind
					}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "activity-desc",
						children: entry.message
					})] }),
					/* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "activity-time",
						children: formatTimestamp(entry.at)
					})
				]
			}, `${entry.at}-${index}`))
		})
	] });
}
// src/views/Browser.jsx
var BADGES = {
	"playwright-chromium": "Pw",
	"chrome-for-testing": "Ch",
	"system-chrome": "Cr",
	lightpanda: "Lp",
	obscura: "Ob"
};
var PREFERRED_SOURCE_LABELS = {
	system: "系统引擎（优先使用，不下载）",
	installed: "已安装引擎",
	"download-required": "需要下载（仅此引擎会下载到共享缓存目录）"
};
function Browser({ store }) {
	const { snapshot, status, error, transportError } = store.state;
	const runtime = describeBrowserRuntime(snapshot?.browser ?? null);
	const preferred = runtime.preferredEngine;
	const preferredName = preferred ? runtime.engines.find((engine) => engine.id === preferred.id)?.name ?? preferred.id : "无可用引擎";
	const preferredText = preferred ? `${preferredName} · ${PREFERRED_SOURCE_LABELS[preferred.source] ?? preferred.source}` : runtime.available ? "无可用引擎" : "运行时未接入";
	const cards = runtime.engines.map((engine) => {
		const configured = engine.configured.includes("Enabled");
		const isPreferred = preferred?.id === engine.id;
		return /* @__PURE__ */ import_jsx_runtime.jsxs("article", {
			className: "engine-card",
			children: [
				/* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "engine-icon",
					children: BADGES[engine.id] ?? initialOf(engine.name)
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx("h3", { children: engine.name }),
				/* @__PURE__ */ import_jsx_runtime.jsx("p", { children: engine.detail }),
				/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "account-meta",
					children: [
						/* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
							text: configured ? "配置已启用" : "配置未启用",
							tone: configured ? "enabled" : "disabled",
							title: engine.configured
						}),
						isPreferred ? /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
							text: "首选引擎",
							tone: "enabled",
							title: preferredText
						}) : null,
						/* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
							text: runtime.available ? `安装状态：${engine.installation}` : "安装状态未知",
							tone: "neutral",
							title: engine.installation
						}),
						/* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
							text: runtime.available ? engine.verification : "未验证",
							tone: "neutral",
							title: engine.verification
						})
					]
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx("button", {
					className: "button secondary",
					type: "button",
					disabled: true,
					children: "操作尚未开放"
				})
			]
		}, engine.id);
	});
	const healthPanel = runtime.available ? /* @__PURE__ */ import_jsx_runtime.jsxs("section", {
		className: "panel",
		children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: "panel-head",
			children: /* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("h2", {
				className: "panel-title",
				children: "运行时健康"
			}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "panel-sub",
				children: "来自本地只读状态快照"
			})] })
		}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
			className: "detail-list",
			children: [
				/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
					label: "健康状态",
					value: runtime.healthStatus
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
					label: "进程 / CDP 连接 / 会话",
					value: `${runtime.processCount} / ${runtime.connectionCount} / ${runtime.sessionCount}`
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
					label: "健康计数",
					value: runtime.counts ? `健康 ${runtime.counts.healthy} · 降级 ${runtime.counts.degraded} · 异常 ${runtime.counts.unhealthy} · 未知 ${runtime.counts.unknown}` : "暂无"
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
					label: "快照时间",
					value: runtime.at ? formatTimestamp(runtime.at) : "未知"
				})
			]
		})]
	}) : /* @__PURE__ */ import_jsx_runtime.jsx("section", {
		className: "panel",
		children: /* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: "panel-head",
			children: /* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("h2", {
				className: "panel-title",
				children: "运行时健康"
			}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "panel-sub",
				children: runtime.reason
			})] })
		})
	});
	return /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ import_jsx_runtime.jsx(PageHead, {
			eyebrow: "BROWSER RUNTIME",
			title: "Browser Runtime",
			subtitle: "浏览器引擎目录与运行时状态；页面不探测、下载、安装或启动任何引擎。",
			right: /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
				text: runtime.runtimeConfigured ? "配置已启用" : "配置未启用",
				tone: runtime.runtimeConfigured ? "enabled" : "disabled",
				title: runtime.note
			})
		}),
		transportError ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `Host Bridge 不可用：${transportError}`,
			type: "error"
		}) : null,
		error ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `刷新失败：${error}`,
			type: "error"
		}) : status === "stale" ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: "最近一次刷新失败，当前显示上次成功读取的只读快照。",
			type: "warn"
		}) : null,
		/* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: runtime.note,
			type: "info"
		}),
		/* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: "engine-grid",
			children: cards
		}),
		healthPanel,
		/* @__PURE__ */ import_jsx_runtime.jsxs("section", {
			className: "panel",
			children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "panel-head",
				children: /* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("h2", {
					className: "panel-title",
					children: "策略与约束"
				}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "panel-sub",
					children: "只读检查；不给运行时状态背书"
				})] })
			}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				className: "detail-list",
				children: [
					/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
						label: "当前首选引擎",
						value: preferredText
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
						label: "选择顺序",
						value: "系统 Chrome/Chromium 优先 → 已安装引擎 → 仅按需下载一个默认引擎"
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
						label: "下载目录",
						value: "共享用户目录：Linux ~/.local/share · macOS Application Support · Windows LOCALAPPDATA"
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
						label: "安全校验",
						value: "版本锁定 · SHA-256 · 原子安装（设计与测试目标）"
					})
				]
			})]
		})
	] });
}
// src/views/Chat.jsx
function ChatMessage({ message, messageKey, streaming, chat, store }) {
	const role = message.role === "user" ? "user" : "assistant";
	const path = message.provider ? describeExecutionPath(message.provider) : null;
	const providerLabel = path ? path.id === "fallback" ? `${path.label} · ${path.detail ?? ""}`.trim() : String(message.provider) : null;
	const content = typeof message.content === "string" ? message.content : "";
	const usageText = formatUsage(message.usage, message.usageUnavailable === true);
	const showFoot = Boolean(usageText) || message.status === "done" || Boolean(message.finishReason) || Boolean(content);
	return /* @__PURE__ */ import_jsx_runtime.jsxs("article", {
		className: `chat-message ${role}${message.status ? ` status-${message.status}` : ""}${streaming ? " streaming" : ""}`,
		"data-message-key": messageKey,
		"data-q-anchor": role === "user" ? "1" : void 0,
		children: [
			/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				className: "chat-message-head",
				children: [
					/* @__PURE__ */ import_jsx_runtime.jsx("span", {
						className: "chat-message-role",
						children: role === "user" ? "我" : providerLabel ?? "助手"
					}),
					path?.id === "fallback" ? /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
						text: providerLabel,
						tone: "warn",
						title: `执行路径：${path.label}${path.detail ? ` · ${path.detail}` : ""}`
					}) : null,
					streaming ? /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
						text: "生成中…",
						tone: "warn",
						title: "正在接收流式响应"
					}) : null,
					message.status === "error" ? /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
						text: "中断",
						tone: "bad",
						title: "响应在完成前中断；不会自动重试"
					}) : null,
					message.status === "cancelled" ? /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
						text: "已停止",
						tone: "warn",
						title: "用户停止了生成"
					}) : null,
					message.pending ? /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
						text: "发送中",
						tone: "info",
						title: "等待服务端接受"
					}) : null,
					message.failed ? /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
						text: "未接受",
						tone: "bad",
						title: "请求未被服务端接受"
					}) : null,
					message.finishReason ? /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
						text: finishReasonLabel(message.finishReason),
						tone: "good",
						title: `finish_reason=${message.finishReason}`
					}) : null
				]
			}),
			/* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "chat-message-body",
				children: role === "user" ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "chat-user-text",
					children: message.content ?? ""
				}) : /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [
					message.reasoning ? /* @__PURE__ */ import_jsx_runtime.jsxs("details", {
						className: "chat-reasoning",
						open: streaming || chat.reasoningOpen.has(messageKey) ? true : void 0,
						onToggle: (event) => {
							if (streaming) return;
							const open = event.currentTarget.open;
							if (open !== chat.reasoningOpen.has(messageKey)) store.toggleReasoning(messageKey, open);
						},
						children: [/* @__PURE__ */ import_jsx_runtime.jsxs("summary", { children: ["思考过程", /* @__PURE__ */ import_jsx_runtime.jsx("span", {
							className: "chat-reasoning-hint",
							children: streaming ? "（进行中…）" : "（点击展开）"
						})] }), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "chat-reasoning-body",
							children: /* @__PURE__ */ import_jsx_runtime.jsx(Markdown, { text: message.reasoning })
						})]
					}) : null,
					content ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "chat-markdown",
						children: /* @__PURE__ */ import_jsx_runtime.jsx(Markdown, { text: content })
					}) : streaming ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "chat-typing",
						role: "status",
						"aria-label": "正在生成回复",
						children: /* @__PURE__ */ import_jsx_runtime.jsx("span", {
							className: "chat-spinner",
							"aria-hidden": "true"
						})
					}) : message.toolCalls?.length ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "chat-typing",
						children: "无文本内容"
					}) : null,
					Array.isArray(message.toolCalls) && message.toolCalls.length > 0 ? /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "chat-tools",
						children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "chat-tools-label",
							children: "工具调用预览 · 仅展示，不执行"
						}), message.toolCalls.map((call, index) => /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
							className: "chat-tool-call",
							children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
								className: "chat-tool-head",
								children: [/* @__PURE__ */ import_jsx_runtime.jsx("strong", { children: call.name || "未命名工具" }), call.id ? /* @__PURE__ */ import_jsx_runtime.jsx("code", {
									className: "chat-inline-code",
									children: call.id
								}) : null]
							}), /* @__PURE__ */ import_jsx_runtime.jsx("pre", {
								className: "chat-tool-args",
								children: typeof call.arguments === "string" && call.arguments ? call.arguments : "（尚无参数）"
							})]
						}, index))]
					}) : null,
					message.status === "error" ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "chat-message-error",
						role: "alert",
						children: `已中断${message.error?.code ? ` · ${message.error.code}` : ""}：${message.error?.message ?? "响应失败"}`
					}) : message.status === "cancelled" ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "chat-message-note",
						children: "已停止生成，保留已收到的内容。"
					}) : null,
					showFoot ? /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "chat-message-foot",
						children: [
							usageText ? /* @__PURE__ */ import_jsx_runtime.jsx("span", { children: `用量：${usageText}` }) : null,
							message.usageUnavailable ? /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
								text: "用量不可用",
								tone: "neutral",
								title: "完成帧已到但用量结尾帧缺失"
							}) : null,
							content ? /* @__PURE__ */ import_jsx_runtime.jsx("button", {
								className: "chat-copy",
								type: "button",
								onClick: () => store.copyChatText(content),
								children: "复制"
							}) : null
						]
					}) : null
				] })
			}),
			role === "user" && message.content ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "chat-message-foot",
				children: /* @__PURE__ */ import_jsx_runtime.jsx("button", {
					className: "chat-copy",
					type: "button",
					onClick: () => store.copyChatText(message.content),
					children: "复制"
				})
			}) : null
		]
	});
}
function Chat({ store }) {
	const state = store.state;
	const chat = state.chat;
	const bridge = store.getBridge();
	const built = providerViewFor(store.state.snapshot);
	const messagesRef = import_react.useRef(null);
	import_react.useEffect(() => {
		if (bridge) store.ensureChatSessions();
	}, [bridge]);
	const nestCatalog = Array.isArray(store.state.snapshot?.nestProviders) && store.state.snapshot.nestProviders.length > 0 ? store.state.snapshot.nestProviders : built.providers.map((provider) => ({
		id: provider.id,
		name: provider.name
	}));
	const nestIds = new Set(nestCatalog.map((provider) => provider.id));
	const providers = nestCatalog.map((provider) => provider.id);
	if (store.state.chatProvider && !providers.includes(store.state.chatProvider)) store.state.chatProvider = "";
	const modelMap = /* @__PURE__ */ new Map();
	const qualifiedNest = (provider, rawId) => {
		if (!nestIds.has(provider) || typeof rawId !== "string" || !rawId) return null;
		return rawId.startsWith(`${provider}/`) ? rawId : `${provider}/${rawId}`;
	};
	for (const model of built.availableModels) {
		if (typeof model.id !== "string") continue;
		const sep = model.id.indexOf("/");
		if (sep > 0 && nestIds.has(model.id.slice(0, sep))) modelMap.set(model.id, model.displayName ?? null);
	}
	for (const account of built.accounts) if (account.models?.state === "listed") for (const rawId of account.models.ids ?? []) {
		const id = qualifiedNest(account.provider, rawId);
		if (id && !modelMap.has(id)) modelMap.set(id, null);
	}
	let modelIds = [...modelMap.keys()].sort((a, b) => a.localeCompare(b));
	if (store.state.chatProvider) modelIds = modelIds.filter((id) => id.startsWith(`${store.state.chatProvider}/`));
	if (store.state.chatModel && !modelIds.includes(store.state.chatModel)) store.state.chatModel = "";
	const eligibleAccounts = built.accounts.filter((account) => account.enabled?.state === "enabled" && (!store.state.chatProvider || account.provider === store.state.chatProvider));
	if (store.state.chatAccountRef && !eligibleAccounts.some((account) => account.accountRef === store.state.chatAccountRef)) store.state.chatAccountRef = "";
	const providerOptions = [{
		value: "",
		label: "全部 Nest 渠道"
	}, ...nestCatalog.map((provider) => ({
		value: provider.id,
		label: provider.name
	}))];
	const providerNameLabel = state.chatProvider ? nestCatalog.find((provider) => provider.id === state.chatProvider)?.name ?? state.chatProvider : "全部 Nest 渠道";
	const modelOptions = [{
		value: "",
		label: modelIds.length ? "选择模型…" : "暂无可用模型"
	}, ...modelIds.map((id) => ({
		value: id,
		label: id
	}))];
	const accountOptions = [{
		value: "",
		label: eligibleAccounts.length ? "选择已启用账号…" : "暂无已启用账号"
	}, ...eligibleAccounts.map((account) => ({
		value: account.accountRef,
		label: `${account.title}${account.providerName ? ` · ${account.providerName}` : ""}`
	}))];
	const activeId = chat.activeId;
	const activeSession = activeId && chat.activeSession?.conversationId === activeId ? chat.activeSession : null;
	const activeStream = activeId ? chat.streams.get(activeId) : null;
	const busy = Boolean(activeStream);
	const fallbackView = describeFallbackStatus(state.snapshot?.fallback ?? null);
	const activePath = activeStream?.state?.provider ? describeExecutionPath(activeStream.state.provider) : null;
	const selectedPathLabel = {
		auto: "自动（主通道优先）",
		primary: "仅主通道",
		fallback: "仅备用引擎"
	}[store.state.chatPath] ?? "自动（主通道优先）";
	const currentPathText = activePath ? `${activePath.label}${activePath.detail ? ` · ${activePath.detail}` : ""}` : selectedPathLabel;
	const activeOverlay = activeId ? chat.overlays.get(activeId) ?? [] : [];
	const retryCandidate = activeId ? chat.retries.get(activeId) : null;
	const messageNodes = [];
	if (activeSession?.conversationId === activeId) (activeSession.messages ?? []).forEach((message, index) => {
		const key = `${activeId}:m:${index}`;
		messageNodes.push(/* @__PURE__ */ import_jsx_runtime.jsx(ChatMessage, {
			message,
			messageKey: key,
			chat,
			store
		}, key));
	});
	activeOverlay.forEach((message, index) => {
		const key = `${activeId}:o:${index}`;
		messageNodes.push(/* @__PURE__ */ import_jsx_runtime.jsx(ChatMessage, {
			message,
			messageKey: key,
			chat,
			store
		}, key));
	});
	if (activeStream) {
		const turnState = activeStream.state;
		const streaming = turnState.status === "idle" || turnState.status === "streaming";
		const key = `${activeId}:s`;
		messageNodes.push(/* @__PURE__ */ import_jsx_runtime.jsx(ChatMessage, {
			messageKey: key,
			chat,
			store,
			streaming,
			message: {
				role: "assistant",
				content: turnState.text,
				reasoning: turnState.reasoning,
				toolCalls: turnState.toolCalls,
				usage: turnState.usage,
				usageUnavailable: turnState.usageUnavailable,
				finishReason: turnState.finishReason,
				provider: turnState.provider,
				status: turnState.status === "idle" ? null : turnState.status,
				error: turnState.error
			}
		}, key));
	}
	const draftKey = activeId ?? "";
	const draft = chat.drafts.get(draftKey) ?? "";
	const streamingNow = busy && activeStream && (activeStream.state.status === "idle" || activeStream.state.status === "streaming");
	const hasSession = Boolean(activeSession);
	const canSend = Boolean(bridge) && !busy && store.canSend({
		hasSession,
		draft,
		busy
	});
	const blockedReason = store.sendBlocked({
		hasSession,
		draft,
		busy
	});
	const inputRef = import_react.useRef(null);
	const totalLen = (activeSession?.messages ?? []).reduce((sum, m) => sum + (m.content?.length ?? 0) + (m.reasoning?.length ?? 0), 0) + activeOverlay.reduce((sum, m) => sum + (m.content?.length ?? 0) + (m.reasoning?.length ?? 0), 0) + (activeStream?.state ? (activeStream.state.text?.length ?? 0) + (activeStream.state.reasoning?.length ?? 0) : 0);
	const sessionMessages = activeSession?.messages ?? null;
	const NEAR_BOTTOM_PX = 48;
	const ANCHOR_EPS = 24;
	const ANCHOR_PAD = 8;
	function scrollMessagesToBottom() {
		const box = messagesRef.current;
		if (box) box.scrollTop = box.scrollHeight;
	}
	function jumpTo(top) {
		const box = messagesRef.current;
		if (box) box.scrollTo({
			top,
			behavior: "smooth"
		});
	}
	function anchorTops() {
		const box = messagesRef.current;
		if (!box) return [];
		const base = box.getBoundingClientRect().top - box.scrollTop;
		return Array.from(box.querySelectorAll("[data-q-anchor]")).map((node) => node.getBoundingClientRect().top - base);
	}
	function goTop() {
		jumpTo(0);
	}
	function goBottom() {
		const box = messagesRef.current;
		if (box) jumpTo(box.scrollHeight);
	}
	function goPrevQ() {
		const box = messagesRef.current;
		if (!box) return;
		const hit = anchorTops().filter((top) => top < box.scrollTop - ANCHOR_EPS).pop();
		jumpTo(hit == null ? 0 : hit - ANCHOR_PAD);
	}
	function goNextQ() {
		const box = messagesRef.current;
		if (!box) return;
		const hit = anchorTops().find((top) => top > box.scrollTop + ANCHOR_EPS);
		jumpTo(hit == null ? box.scrollHeight : hit - ANCHOR_PAD);
	}
	import_react.useEffect(() => {
		if (!chat.autoScroll) store.setAutoScroll(true);
		scrollMessagesToBottom();
	}, [activeId, sessionMessages]);
	import_react.useEffect(() => {
		if (chat.autoScroll) scrollMessagesToBottom();
	}, [totalLen, chat.autoScroll]);
	import_react.useEffect(() => {
		const el = inputRef.current;
		if (!el) return;
		el.style.height = "auto";
		el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
	}, [draft]);
	const searchValue = chat.search ?? "";
	const filteredSessions = chat.sessions.filter((session) => {
		if (!searchValue.trim()) return true;
		const needle = searchValue.trim().toLowerCase();
		return sessionTitle(session, "新对话").toLowerCase().includes(needle);
	});
	const toolbar = /* @__PURE__ */ import_jsx_runtime.jsx("div", {
		className: "chat-toolbar",
		children: /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
			className: "chat-selects",
			children: [
				/* @__PURE__ */ import_jsx_runtime.jsx(Select, {
					id: "chat-mode",
					value: store.state.chatMode,
					options: [{
						value: "auto",
						label: "自动路由"
					}, {
						value: "pinned",
						label: "置顶账号"
					}],
					onChange: (value) => store.setChatMode(value),
					label: "路由模式"
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx(Select, {
					id: "chat-path",
					value: state.chatPath,
					options: [
						{
							value: "auto",
							label: "自动（主通道失败后降级）"
						},
						{
							value: "primary",
							label: "仅主通道"
						},
						{
							value: "fallback",
							label: "仅备用引擎"
						}
					],
					onChange: (value) => store.setChatPath(value),
					label: "执行路径"
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx(Select, {
					id: "chat-provider",
					value: store.state.chatProvider,
					options: providerOptions,
					onChange: (value) => store.setChatProvider(value),
					label: "Chat Provider"
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx(Select, {
					id: "chat-model",
					value: store.state.chatModel,
					options: modelOptions,
					onChange: (value) => store.setChatModel(value),
					disabled: modelIds.length === 0,
					label: "Chat 模型"
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx(Select, {
					id: "chat-account",
					value: store.state.chatAccountRef,
					options: accountOptions,
					onChange: (value) => store.setChatAccountRef(value),
					disabled: store.state.chatMode !== "pinned" || eligibleAccounts.length === 0,
					label: "置顶账号"
				})
			]
		})
	});
	const history = /* @__PURE__ */ import_jsx_runtime.jsxs("aside", {
		className: "chat-history",
		children: [
			/* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "eyebrow",
				children: "会话"
			}),
			/* @__PURE__ */ import_jsx_runtime.jsx("button", {
				className: "button secondary",
				type: "button",
				disabled: !bridge,
				onClick: () => store.createChatSession(),
				children: "＋ 新建会话"
			}),
			/* @__PURE__ */ import_jsx_runtime.jsx("input", {
				id: "chat-search",
				className: "chat-search",
				type: "search",
				placeholder: "搜索会话标题…",
				"aria-label": "搜索会话",
				value: searchValue,
				onChange: (event) => store.setChatSearch(event.target.value)
			}),
			/* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "history-label",
				children: "本地会话"
			}),
			chat.sessionsState === "unavailable" && chat.sessionsError ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "chat-history-note",
				children: `会话列表不可用：${chat.sessionsError}`
			}) : null,
			filteredSessions.length === 0 ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "history-empty",
				children: chat.sessions.length === 0 ? "暂无本地会话" : "没有匹配的会话"
			}) : filteredSessions.map((session) => {
				const selected = session.conversationId === activeId;
				const renaming = chat.renameId === session.conversationId;
				const confirming = chat.deleteConfirmId === session.conversationId;
				const title = sessionTitle(session, "新对话");
				if (renaming) return /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "history-item selected renaming",
					children: [/* @__PURE__ */ import_jsx_runtime.jsx("input", {
						id: "chat-rename-input",
						className: "chat-rename-input",
						type: "text",
						value: chat.renameValue ?? title,
						"aria-label": "会话标题",
						onChange: (event) => store.setRenameValue(event.target.value),
						onKeyDown: (event) => {
							if (event.key === "Enter") {
								event.preventDefault();
								store.submitChatRename(session.conversationId, chat.renameValue ?? title);
							} else if (event.key === "Escape") store.cancelRename();
						}
					}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "history-item-actions",
						children: [/* @__PURE__ */ import_jsx_runtime.jsx("button", {
							className: "history-action",
							type: "button",
							onClick: () => store.submitChatRename(session.conversationId, chat.renameValue ?? title),
							children: "保存"
						}), /* @__PURE__ */ import_jsx_runtime.jsx("button", {
							className: "history-action",
							type: "button",
							onClick: () => store.cancelRename(),
							children: "取消"
						})]
					})]
				}, session.conversationId);
				return /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: `history-item${selected ? " selected" : ""}`,
					role: "button",
					tabIndex: 0,
					"aria-current": selected ? "true" : void 0,
					onClick: () => store.selectChatSession(session.conversationId),
					onKeyDown: (event) => {
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							store.selectChatSession(session.conversationId);
						}
					},
					children: [
						/* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "history-item-title",
							children: title
						}),
						/* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "history-item-meta",
							children: `${session.messageCount ?? 0} 条消息${session.mode === "pinned" ? " · 置顶" : " · 自动"}`
						}),
						/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
							className: "history-item-actions",
							children: [/* @__PURE__ */ import_jsx_runtime.jsx("button", {
								className: "history-action",
								type: "button",
								title: "重命名会话",
								onClick: (event) => {
									event.stopPropagation();
									store.startRename(session);
								},
								children: "重命名"
							}), /* @__PURE__ */ import_jsx_runtime.jsx("button", {
								className: `history-action${confirming ? " danger" : ""}`,
								type: "button",
								title: confirming ? "再次点击确认删除" : "删除会话",
								onClick: (event) => {
									event.stopPropagation();
									if (confirming) store.deleteChatSessionById(session.conversationId);
									else store.requestDelete(session.conversationId);
								},
								children: confirming ? "确认删除" : "删除"
							})]
						})
					]
				}, session.conversationId);
			}),
			/* @__PURE__ */ import_jsx_runtime.jsx("div", {
				className: "chat-history-note",
				children: "会话保存在当前 Magpie 进程内存中，重启后清空。聊天内容不会写入浏览器存储。"
			})
		]
	});
	let body;
	if (chat.loadingSession && !activeSession) body = /* @__PURE__ */ import_jsx_runtime.jsx("div", {
		className: "chat-body",
		children: /* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: "chat-empty",
			children: /* @__PURE__ */ import_jsx_runtime.jsx("p", { children: "正在加载会话…" })
		})
	});
	else if (messageNodes.length === 0) body = /* @__PURE__ */ import_jsx_runtime.jsx("div", {
		className: "chat-body",
		children: /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
			className: "chat-empty",
			children: [
				/* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "chat-emblem",
					children: /* @__PURE__ */ import_jsx_runtime.jsx("img", {
						src: "./icon.svg",
						alt: ""
					})
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx("h2", { children: activeSession ? "开始这段对话" : "开始新的对话" }),
				/* @__PURE__ */ import_jsx_runtime.jsx("p", { children: activeSession ? "输入消息并选择模型；账号路由由会话自身的自动/置顶配置决定。" : "选择 Provider、模型与账号路由，先新建会话，再发送第一条消息。" }),
				/* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "chat-reuse",
					children: "只读会话数据 · 不创建重复账号"
				})
			]
		})
	});
	else body = /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
		className: "chat-wrap",
		children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: "chat-messages",
			id: "chat-messages",
			role: "log",
			"aria-live": "polite",
			ref: messagesRef,
			onScroll: (event) => {
				const el = event.currentTarget;
				const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_BOTTOM_PX;
				if (atBottom !== chat.autoScroll) store.setAutoScroll(atBottom);
			},
			children: messageNodes
		}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
			className: "chat-nav",
			role: "group",
			"aria-label": "消息导航",
			children: [
				/* @__PURE__ */ import_jsx_runtime.jsx("button", {
					className: "chat-nav-btn",
					type: "button",
					title: "回到顶端",
					"aria-label": "回到顶端",
					onClick: goTop,
					children: "«"
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx("button", {
					className: "chat-nav-btn",
					type: "button",
					title: "上一个问题",
					"aria-label": "上一个问题",
					onClick: goPrevQ,
					children: "‹"
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx("button", {
					className: "chat-nav-btn",
					type: "button",
					title: "下一个问题",
					"aria-label": "下一个问题",
					onClick: goNextQ,
					children: "›"
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx("button", {
					className: "chat-nav-btn",
					type: "button",
					title: "回到底部",
					"aria-label": "回到底部",
					onClick: goBottom,
					children: "»"
				})
			]
		})]
	});
	const retryBanner = retryCandidate ? /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
		className: "chat-retry",
		role: "alert",
		children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: "chat-retry-text",
			children: `发送失败：${retryCandidate.error?.message ?? "请求未被接受"}（请求未被接受，可安全重试）`
		}), /* @__PURE__ */ import_jsx_runtime.jsx("button", {
			className: "button secondary",
			type: "button",
			onClick: () => store.sendChatMessage({ retry: true }),
			children: "重新发送"
		})]
	}) : null;
	const composer = /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
		className: "chat-composer",
		children: [retryBanner, /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
			className: "composer-box",
			children: [/* @__PURE__ */ import_jsx_runtime.jsx("textarea", {
				id: "chat-input",
				ref: inputRef,
				rows: 2,
				disabled: !bridge,
				value: draft,
				placeholder: busy ? "正在生成回复…可先输入下一条消息" : "输入消息，Enter 发送（Shift+Enter 换行）",
				"aria-label": "消息输入",
				onChange: (event) => store.setChatDraft(draftKey, event.target.value),
				onKeyDown: (event) => {
					if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
						event.preventDefault();
						if (canSend) store.sendChatMessage();
					}
				}
			}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				className: "composer-foot",
				children: [/* @__PURE__ */ import_jsx_runtime.jsx("span", {
					className: "composer-hint",
					children: busy ? "正在接收流式响应…" : blockedReason || "Enter 发送 · Shift+Enter 换行 · 账号选择由会话持有"
				}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "composer-actions",
					children: [streamingNow ? /* @__PURE__ */ import_jsx_runtime.jsx("button", {
						className: "button secondary",
						type: "button",
						onClick: () => store.cancelStream(),
						children: "停止生成"
					}) : null, /* @__PURE__ */ import_jsx_runtime.jsx("button", {
						className: "button primary",
						type: "button",
						disabled: !canSend,
						onClick: () => store.sendChatMessage(),
						children: "发送"
					})]
				})]
			})]
		})]
	});
	return /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ import_jsx_runtime.jsx(PageHead, {
			eyebrow: "CHAT",
			title: "Chat",
			subtitle: "复用 Magpie 账号与模型目录；Desktop 与 Web 共用同一 Chat Pipeline。",
			right: /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
				text: "Chat",
				tone: "info",
				title: "会话保存在当前进程内存中，重启后清空"
			})
		}),
		store.state.transportError ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `Host Bridge 不可用：${store.state.transportError}`,
			type: "error"
		}) : null,
		store.state.error ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `刷新失败：${store.state.error}`,
			type: "error"
		}) : store.state.status === "stale" ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: "最近一次刷新失败，当前显示上次成功读取的只读快照。",
			type: "warn"
		}) : null,
		/* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: "真实 Host / Provider 端到端尚未验证（Stage 3.4.5）；页面不会展示未经确认的认证或计费状态。",
			type: "info"
		}),
		/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
			className: "chat-shell",
			children: [history, /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				className: "chat-main",
				children: [
					/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "chat-session-head",
						children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
							className: "chat-session-title",
							children: [/* @__PURE__ */ import_jsx_runtime.jsx("strong", { children: activeSession ? sessionTitle(activeSession, "新对话") : "新对话" }), /* @__PURE__ */ import_jsx_runtime.jsx("span", {
								className: "chat-session-sub",
								children: providerNameLabel
							})]
						}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
							className: "chat-session-actions",
							children: [/* @__PURE__ */ import_jsx_runtime.jsx("button", {
								className: "button secondary",
								type: "button",
								disabled: !bridge,
								onClick: () => store.createChatSession(),
								children: "新建会话"
							}), /* @__PURE__ */ import_jsx_runtime.jsx("button", {
								className: "button secondary",
								type: "button",
								disabled: !bridge || !activeSession || busy || chat.refreshingSession,
								title: "重新拉取当前会话的消息",
								onClick: () => store.refreshChatSession(),
								children: chat.refreshingSession ? "刷新中…" : "刷新会话"
							})]
						})]
					}),
					/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "chat-runtime-strip",
						id: "chat-runtime-strip",
						children: [
							/* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
								text: `当前执行路径：${currentPathText}`,
								tone: activePath?.id === "fallback" ? "warn" : "info",
								title: "发送前为已选执行路径，收到首个事件后以实际响应为准"
							}),
							/* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
								text: fallbackView.label,
								tone: fallbackView.tone,
								title: "备用引擎来自本地只读快照，不代表已验证真实浏览器引擎"
							}),
							/* @__PURE__ */ import_jsx_runtime.jsx("span", {
								className: "chat-runtime-detail",
								children: fallbackView.detail
							})
						]
					}),
					toolbar,
					body,
					composer
				]
			})]
		})
	] });
}
// src/views/Overview.jsx
function Overview({ store, go, openProviderModal }) {
	const { snapshot, status, error, transportError } = store.state;
	const nowMs = Date.now();
	const overview = buildOverview(snapshot ?? {
		generatedAt: null,
		sources: {}
	}, nowMs);
	const built = providerViewFor(snapshot);
	const accountsStatus = overview.sources.accounts;
	const modelsStatus = overview.sources.models;
	const quotasStatus = overview.sources.quotas;
	const accountsUsable = accountsStatus.status === "fresh" || accountsStatus.status === "stale";
	const modelsUsable = modelsStatus.status === "fresh" || modelsStatus.status === "stale";
	const quotaRows = quotasStatus.status === "fresh" || quotasStatus.status === "stale" ? (snapshot?.sources?.quotas?.data?.quotas ?? []).map((row) => describeQuotaRow(row, nowMs)) : [];
	const providerRows = built.providers.slice(0, 4);
	return /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ import_jsx_runtime.jsxs("section", {
			className: "hero",
			children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				className: "hero-copy",
				children: [
					/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "eyebrow",
						children: [/* @__PURE__ */ import_jsx_runtime.jsx("span", { className: "eyebrow-dot" }), "总览"]
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx("h2", { children: "Provider、配额与运行时" }),
					/* @__PURE__ */ import_jsx_runtime.jsx("p", { children: "数据经本地 Magpie Bridge 只读读取；缺失字段显示 Unknown。" }),
					/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "hero-cta",
						children: [/* @__PURE__ */ import_jsx_runtime.jsx("button", {
							className: "button primary",
							type: "button",
							onClick: () => go("chat"),
							children: "开始对话"
						}), /* @__PURE__ */ import_jsx_runtime.jsx("button", {
							className: "button secondary",
							type: "button",
							onClick: () => go("providers"),
							children: "管理 Providers"
						})]
					})
				]
			}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				className: "hero-art",
				"aria-hidden": "true",
				children: [
					/* @__PURE__ */ import_jsx_runtime.jsx("div", { className: "orbit one" }),
					/* @__PURE__ */ import_jsx_runtime.jsx("div", { className: "orbit two" }),
					/* @__PURE__ */ import_jsx_runtime.jsx("div", { className: "orbit three" }),
					/* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "orb-core",
						children: /* @__PURE__ */ import_jsx_runtime.jsx("img", {
							src: "./icon.svg",
							alt: ""
						})
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx("div", { className: "orb-node n1" }),
					/* @__PURE__ */ import_jsx_runtime.jsx("div", { className: "orb-node n2" }),
					/* @__PURE__ */ import_jsx_runtime.jsx("div", { className: "orb-node n3" })
				]
			})]
		}),
		transportError ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `Host Bridge 不可用：${transportError}`,
			type: "error"
		}) : null,
		error ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `刷新失败：${error}`,
			type: "error"
		}) : status === "stale" ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: "最近一次刷新失败，当前显示上次成功读取的只读快照。",
			type: "warn"
		}) : null,
		/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
			className: "stats",
			children: [
				/* @__PURE__ */ import_jsx_runtime.jsx(StatCard, {
					icon: "provider",
					tone: "purple",
					value: accountsUsable ? overview.sources.providerCount : "—",
					label: "Provider 渠道",
					note: "只读"
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx(StatCard, {
					icon: "accounts",
					tone: "green",
					value: accountsUsable ? overview.sources.accountsCount : "—",
					label: "账号条目",
					note: "含禁用与未知"
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx(StatCard, {
					icon: "models",
					tone: "blue",
					value: modelsUsable ? overview.sources.modelsCount : "—",
					label: "模型目录",
					note: "可见模型"
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx(StatCard, {
					icon: "auth",
					tone: "amber",
					value: "—",
					label: "认证有效性",
					note: "无证据"
				})
			]
		}),
		/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
			className: "grid-main",
			children: [/* @__PURE__ */ import_jsx_runtime.jsxs("section", {
				className: "panel",
				children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "panel-head",
					children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("h2", {
						className: "panel-title",
						children: "Provider 概览"
					}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "panel-sub",
						children: `账号快照 · ${overview.generatedAtText}`
					})] }), /* @__PURE__ */ import_jsx_runtime.jsx("button", {
						className: "text-link",
						type: "button",
						onClick: () => go("providers"),
						children: "查看全部 →"
					})]
				}), !accountsUsable ? /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "notice",
					children: [/* @__PURE__ */ import_jsx_runtime.jsx(Icon, { name: "shield" }), /* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: ["账号快照不可用：", /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
						text: "不可用",
						tone: "unknown"
					})] })]
				}) : providerRows.length === 0 ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "empty-copy",
					children: "没有可展示的账号快照。"
				}) : /* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "provider-mini-list",
					children: providerRows.map((group) => {
						const aggregate = aggregateGroup(group);
						return /* @__PURE__ */ import_jsx_runtime.jsxs("button", {
							className: "provider-mini",
							type: "button",
							onClick: () => openProviderModal(group.id),
							children: [
								/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
									className: "provider-ident",
									children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
										className: "provider-logo",
										children: initialOf(group.name)
									}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
										className: "provider-name",
										children: group.name
									}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
										className: "provider-meta",
										children: `${group.id} · ${group.accounts.length} 个账号`
									})] })]
								}),
								/* @__PURE__ */ import_jsx_runtime.jsx("span", {
									className: "tiny-metric",
									children: groupModelsLabel(group)
								}),
								/* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
									text: aggregate.text,
									tone: aggregate.tone,
									title: aggregate.detail
								})
							]
						}, group.id);
					})
				})]
			}), /* @__PURE__ */ import_jsx_runtime.jsxs("section", {
				className: "panel",
				children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "panel-head",
					children: /* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("h2", {
						className: "panel-title",
						children: "配额快照"
					}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "panel-sub",
						children: "缓存快照，按窗口独立展示"
					})] })
				}), quotaRows.length === 0 ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "empty-copy",
					children: "未取得有效的配额快照。"
				}) : /* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "quota-stack",
					children: quotaRows.slice(0, 3).map((row) => /* @__PURE__ */ import_jsx_runtime.jsx(QuotaItem, { row }, row.name))
				})]
			})]
		}),
		/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
			className: "bottom-grid",
			children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				className: "panel",
				children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "panel-head",
					children: /* @__PURE__ */ import_jsx_runtime.jsx("h2", {
						className: "panel-title",
						children: "快捷操作"
					})
				}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "quick-actions",
					children: [
						/* @__PURE__ */ import_jsx_runtime.jsxs("button", {
							className: "quick-card",
							type: "button",
							onClick: () => go("chat"),
							children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "stat-icon purple",
								children: /* @__PURE__ */ import_jsx_runtime.jsx(Icon, { name: "chat" })
							}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "quick-title",
								children: "开始对话"
							}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "quick-desc",
								children: "选择 Provider 与模型（只读）"
							})] })]
						}),
						/* @__PURE__ */ import_jsx_runtime.jsxs("button", {
							className: "quick-card",
							type: "button",
							onClick: () => go("browser"),
							children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "stat-icon green",
								children: /* @__PURE__ */ import_jsx_runtime.jsx(Icon, { name: "browser" })
							}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "quick-title",
								children: "Browser Runtime"
							}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "quick-desc",
								children: "查看引擎与安全约束"
							})] })]
						}),
						/* @__PURE__ */ import_jsx_runtime.jsxs("button", {
							className: "quick-card",
							type: "button",
							onClick: () => go("providers"),
							children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "stat-icon blue",
								children: /* @__PURE__ */ import_jsx_runtime.jsx(Icon, { name: "provider" })
							}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "quick-title",
								children: "Providers"
							}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "quick-desc",
								children: "搜索、筛选与查看详情"
							})] })]
						}),
						/* @__PURE__ */ import_jsx_runtime.jsxs("button", {
							className: "quick-card",
							type: "button",
							onClick: () => go("activity"),
							children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "stat-icon amber",
								children: /* @__PURE__ */ import_jsx_runtime.jsx(Icon, { name: "activity" })
							}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "quick-title",
								children: "活动记录"
							}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "quick-desc",
								children: "本地脱敏事件"
							})] })]
						})
					]
				})]
			}), /* @__PURE__ */ import_jsx_runtime.jsx("section", {
				className: "panel",
				children: /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "notice",
					children: [/* @__PURE__ */ import_jsx_runtime.jsx(Icon, { name: "shield" }), /* @__PURE__ */ import_jsx_runtime.jsx("div", { children: "页面只通过 Magpie Host Bridge 读取，不直接访问 Provider，也不创建账号或凭据。" })]
				})
			})]
		})
	] });
}
// src/views/Providers.jsx
function Providers({ store, openProviderModal }) {
	const { snapshot, status, error, transportError } = store.state;
	const built = providerViewFor(snapshot, {
		search: store.state.providersSearch,
		filter: store.state.providersFilter
	});
	const groups = [...built.providers];
	if (store.state.providersSort === "models") {
		const count = (group) => new Set(group.accounts.flatMap((account) => account.models?.ids ?? [])).size;
		groups.sort((a, b) => count(b) - count(a) || a.name.localeCompare(b.name));
	}
	const controls = /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
		className: "filters",
		children: [
			/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				className: "searchbox",
				children: [/* @__PURE__ */ import_jsx_runtime.jsx(Icon, { name: "search" }), /* @__PURE__ */ import_jsx_runtime.jsx("input", {
					id: "provider-search",
					type: "search",
					value: store.state.providersSearch,
					placeholder: "搜索 Provider、账号或模型",
					"aria-label": "搜索 Provider、账号或模型",
					onChange: (event) => store.setField("providersSearch", event.target.value)
				})]
			}),
			/* @__PURE__ */ import_jsx_runtime.jsx(Select, {
				id: "provider-filter",
				value: store.state.providersFilter,
				options: [
					{
						value: "all",
						label: "全部状态"
					},
					{
						value: "enabled",
						label: "已启用"
					},
					{
						value: "disabled",
						label: "已禁用"
					},
					{
						value: "unknown",
						label: "状态未知"
					}
				],
				onChange: (value) => store.setField("providersFilter", value),
				label: "按启用状态筛选"
			}),
			/* @__PURE__ */ import_jsx_runtime.jsx(Select, {
				id: "provider-sort",
				value: store.state.providersSort,
				options: [{
					value: "name",
					label: "按名称排序"
				}, {
					value: "models",
					label: "按模型数量排序"
				}],
				onChange: (value) => store.setField("providersSort", value),
				label: "排序方式"
			})
		]
	});
	const accountsUsable = built.accountsStatus.status === "fresh" || built.accountsStatus.status === "stale";
	return /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ import_jsx_runtime.jsx(PageHead, {
			eyebrow: "NEST PROVIDERS",
			title: "Providers",
			subtitle: "Nest 支持的全部网页版 AI 渠道（27 个）；账号与模型状态来自 Magpie，认证状态始终未知。",
			right: controls
		}),
		transportError ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `Host Bridge 不可用：${transportError}`,
			type: "error"
		}) : null,
		error ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `刷新失败：${error}`,
			type: "error"
		}) : status === "stale" ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: "最近一次刷新失败，当前显示上次成功读取的只读快照。",
			type: "warn"
		}) : null,
		built.errors.length > 0 ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `部分数据源未通过校验：${built.errors.join("；")}`,
			type: "warn"
		}) : null,
		!accountsUsable ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: "账号快照不可用；以下仅展示 Nest 渠道目录，账号状态未知。",
			type: "error"
		}) : null,
		groups.length === 0 ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: "empty-copy",
			children: "没有匹配当前搜索与筛选的 Provider。"
		}) : /* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: "provider-grid",
			children: groups.map((group) => {
				const aggregate = aggregateGroup(group);
				return /* @__PURE__ */ import_jsx_runtime.jsxs("article", {
					className: "provider-card",
					tabIndex: 0,
					role: "button",
					"aria-label": `${group.name} 详情`,
					onClick: () => openProviderModal(group.id),
					onKeyDown: (event) => {
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							openProviderModal(group.id);
						}
					},
					children: [
						/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
							className: "provider-card-top",
							children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "provider-logo",
								children: initialOf(group.name)
							}), /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
								text: aggregate.text,
								tone: aggregate.tone,
								title: aggregate.detail
							})]
						}),
						/* @__PURE__ */ import_jsx_runtime.jsx("h3", { children: group.name }),
						/* @__PURE__ */ import_jsx_runtime.jsx("p", { children: `${group.id} · ${group.accounts.length} 个账号` }),
						/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
							className: "provider-card-foot",
							children: [/* @__PURE__ */ import_jsx_runtime.jsx("span", { children: `认证：未知 · ${groupModelsLabel(group)}` }), /* @__PURE__ */ import_jsx_runtime.jsx("span", { children: "查看 →" })]
						})
					]
				}, group.id);
			})
		}),
		/* @__PURE__ */ import_jsx_runtime.jsx("p", {
			className: "subtitle",
			children: "缺失字段保持 Unknown；点击 Provider 卡片查看账号、模型与配额快照。"
		})
	] });
}
// src/views/Settings.jsx
function SettingRow({ name, description, control }) {
	return /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
		className: "setting-row",
		children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: "setting-name",
			children: name
		}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: "setting-desc",
			children: description
		})] }), control]
	});
}
function Settings({ store }) {
	const { status, error, transportError } = store.state;
	const prefs = store.state.prefs;
	const lang = hostLang();
	return /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ import_jsx_runtime.jsx(PageHead, {
			eyebrow: "PREFERENCES",
			title: "设置",
			subtitle: "仅保存非敏感页面偏好；实际账号与凭据始终由 Magpie Host 管理。"
		}),
		transportError ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `Host Bridge 不可用：${transportError}`,
			type: "error"
		}) : null,
		error ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: `刷新失败：${error}`,
			type: "error"
		}) : status === "stale" ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
			text: "最近一次刷新失败，当前显示上次成功读取的只读快照。",
			type: "warn"
		}) : null,
		/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
			className: "settings-grid",
			children: [/* @__PURE__ */ import_jsx_runtime.jsxs("section", {
				className: "panel",
				children: [
					/* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "panel-head",
						children: /* @__PURE__ */ import_jsx_runtime.jsx("h2", {
							className: "panel-title",
							children: "界面与显示"
						})
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx(SettingRow, {
						name: "语言",
						description: "界面语言跟随 Magpie Host 设置；页面名称按 Host 语言显示。",
						control: /* @__PURE__ */ import_jsx_runtime.jsx(Select, {
							id: "setting-language",
							value: lang,
							options: [{
								value: lang,
								label: LANGUAGE_NAMES[lang] ?? "Nest"
							}],
							onChange: () => {},
							disabled: true,
							label: "页面语言"
						})
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx(SettingRow, {
						name: "主题",
						description: "跟随系统，或固定浅色 / 深色。",
						control: /* @__PURE__ */ import_jsx_runtime.jsx(Select, {
							id: "setting-theme",
							value: prefs.theme,
							options: [
								{
									value: "system",
									label: "跟随系统"
								},
								{
									value: "light",
									label: "浅色"
								},
								{
									value: "dark",
									label: "深色"
								}
							],
							onChange: (value) => store.updatePreferences({ theme: value }),
							label: "主题"
						})
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx(SettingRow, {
						name: "紧凑布局",
						description: "减少卡片与内容区间距，适合小屏幕。",
						control: /* @__PURE__ */ import_jsx_runtime.jsx(Switch, {
							checked: prefs.compact,
							onChange: (value) => store.updatePreferences({ compact: value }),
							label: "紧凑布局"
						})
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx(SettingRow, {
						name: "诊断详情",
						description: "活动记录仅显示经过脱敏的页面事件。",
						control: /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
							text: "已脱敏",
							tone: "good",
							title: "不显示凭据或提示词内容"
						})
					})
				]
			}), /* @__PURE__ */ import_jsx_runtime.jsxs("section", {
				className: "panel",
				children: [
					/* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "panel-head",
						children: /* @__PURE__ */ import_jsx_runtime.jsx("h2", {
							className: "panel-title",
							children: "数据与隐私"
						})
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx(SettingRow, {
						name: "自动刷新",
						description: "按间隔请求 Host Bridge 只读快照；离开页面时暂停。",
						control: /* @__PURE__ */ import_jsx_runtime.jsx(Select, {
							id: "setting-refresh",
							value: prefs.refreshMs,
							options: REFRESH_CHOICES.map((value) => ({
								value,
								label: REFRESH_LABELS[value] ?? `${Math.round(value / 1e3)} 秒`
							})),
							onChange: (value) => store.updatePreferences({ refreshMs: Number(value) }),
							label: "自动刷新间隔"
						})
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx(SettingRow, {
						name: "记录提示词内容",
						description: "不记录、不展示提示词。",
						control: /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
							text: "关闭",
							tone: "good",
							title: "始终关闭"
						})
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx(SettingRow, {
						name: "凭据存储",
						description: "页面不保存 API Key、Token、PIN 或 Cookie。",
						control: /* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
							text: "Host 管理",
							tone: "good",
							title: "凭据由 Magpie Host 管理"
						})
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx(SettingRow, {
						name: "恢复默认",
						description: "重置主题、刷新间隔与紧凑布局。",
						control: /* @__PURE__ */ import_jsx_runtime.jsx("button", {
							className: "button secondary",
							type: "button",
							onClick: () => store.updatePreferences({
								theme: "system",
								refreshMs: 6e4,
								compact: false
							}),
							children: "恢复默认"
						})
					})
				]
			})]
		}),
		/* @__PURE__ */ import_jsx_runtime.jsx("section", {
			className: "panel",
			children: /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
				className: "notice",
				children: [/* @__PURE__ */ import_jsx_runtime.jsx(Icon, { name: "shield" }), /* @__PURE__ */ import_jsx_runtime.jsx("div", { children: "这些设置只保存在当前页面的非敏感本地存储中；不包含账号、Token、PIN、Cookie 或提示词内容。页面不会直接访问外部网络。" })]
			})
		})
	] });
}
// src/App.jsx
var NAV_WORKSPACE = [
	{
		id: "overview",
		icon: "overview",
		label: "总览"
	},
	{
		id: "providers",
		icon: "provider",
		label: "Providers"
	},
	{
		id: "chat",
		icon: "chat",
		label: "Chat"
	},
	{
		id: "browser",
		icon: "browser",
		label: "Browser Runtime"
	}
];
var NAV_SYSTEM = [{
	id: "activity",
	icon: "activity",
	label: "活动记录"
}, {
	id: "settings",
	icon: "settings",
	label: "设置"
}];
function connectionSummary(status, hasBridge, transportError) {
	switch (status) {
		case "ready": return {
			state: "ready",
			text: "已连接 · 只读快照",
			pill: "已连接",
			tone: "good"
		};
		case "refreshing": return {
			state: "refreshing",
			text: "刷新中…",
			pill: "连接中",
			tone: "warn"
		};
		case "stale": return {
			state: "stale",
			text: "数据已过期 · 显示上次快照",
			pill: "快照已过期",
			tone: "warn"
		};
		case "unavailable": return {
			state: "unavailable",
			text: "服务不可用",
			pill: "不可用",
			tone: "bad"
		};
		case "loading": return {
			state: "loading",
			text: "正在连接 Host Bridge…",
			pill: "连接中",
			tone: "warn"
		};
		default: return hasBridge ? {
			state: "idle",
			text: "正在连接 Host Bridge…",
			pill: "连接中",
			tone: "warn"
		} : {
			state: "unavailable",
			text: "Host Bridge 不可用",
			pill: "不可用",
			tone: "bad"
		};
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
	const seenQuota = /* @__PURE__ */ new Set();
	for (const account of group.accounts) for (const row of account.quotaRows ?? []) {
		const key = `${row.name}|${row.status}|${row.readAtText}|${row.error ?? ""}`;
		if (seenQuota.has(key)) continue;
		seenQuota.add(key);
		quotaRows.push(row);
	}
	return /* @__PURE__ */ import_jsx_runtime.jsx("div", {
		className: "modal-backdrop open",
		role: "dialog",
		"aria-modal": "true",
		"aria-labelledby": "modal-title",
		onClick: (event) => {
			if (event.target === event.currentTarget) store.closeModal();
		},
		children: /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
			className: "modal wide",
			role: "document",
			children: [
				/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "modal-head",
					children: [/* @__PURE__ */ import_jsx_runtime.jsx("h3", {
						id: "modal-title",
						children: group.name
					}), /* @__PURE__ */ import_jsx_runtime.jsx("button", {
						className: "modal-close",
						type: "button",
						"aria-label": "关闭",
						onClick: () => store.closeModal(),
						children: "×"
					})]
				}),
				/* @__PURE__ */ import_jsx_runtime.jsx("p", {
					id: "modal-description",
					children: `${group.id} · ${group.accounts.length} 个账号 · 只读数据`
				}),
				/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
					className: "modal-body",
					children: [
						/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
							className: "detail-list",
							children: [
								/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
									label: "Provider ID",
									value: group.id
								}),
								/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
									label: "账号条目",
									value: String(group.accounts.length)
								}),
								/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
									label: "启用状态",
									value: aggregate.text
								}),
								/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
									label: "认证状态",
									value: "未知"
								}),
								/* @__PURE__ */ import_jsx_runtime.jsx(DetailRow, {
									label: "模型可见性",
									value: groupModelsLabel(group)
								})
							]
						}),
						/* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "panel-sub",
							children: "账号条目（认证状态未知）"
						}),
						group.accounts.length === 0 ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "panel-sub",
							children: "尚未在 Magpie 中登录或启用该渠道。"
						}) : null,
						/* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "account-list",
							children: group.accounts.map((account) => {
								const meta = [
									account.provider,
									account.plan,
									account.user
								].filter(Boolean).join(" · ");
								const enabled = enabledBadgeModel(account);
								const models = modelsBadgeModel(account.models);
								return /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
									className: "account-card",
									children: [
										/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
											className: "account-top",
											children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
												className: "account-avatar",
												children: initialOf(account.title || account.providerName)
											}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
												className: "account-info",
												children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
													className: "account-name",
													children: account.title
												}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
													className: "account-id",
													children: meta || account.accountRef || "accountRef 未提供"
												})]
											})]
										}),
										/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
											className: "account-meta",
											children: [
												/* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
													text: enabledLabel(enabled),
													tone: enabled.tone,
													title: enabled.detail
												}),
												/* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
													text: "认证未知",
													tone: "unknown",
													title: account.authentication?.detail ?? "没有认证证据"
												}),
												/* @__PURE__ */ import_jsx_runtime.jsx(Badge, {
													text: modelsLabel(models),
													tone: models.tone,
													title: models.detail ?? modelsLabel(models)
												})
											]
										}),
										account.models?.ids?.length ? /* @__PURE__ */ import_jsx_runtime.jsx("div", {
											className: "model-id",
											children: account.models.ids.join(" · ")
										}) : null
									]
								}, account.accountRef ?? account.title);
							})
						}),
						quotaRows.length > 0 ? /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "panel-sub",
							children: "配额快照（按 Provider 关联，只读缓存）"
						}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "quota-stack",
							children: quotaRows.map((row) => /* @__PURE__ */ import_jsx_runtime.jsx(QuotaItem, { row }, `${row.name}|${row.status}|${row.readAtText}`))
						})] }) : null,
						built.errors.length > 0 ? /* @__PURE__ */ import_jsx_runtime.jsx(Banner, {
							text: `部分数据源不可用：${built.errors.join("；")}`,
							type: "warn"
						}) : null
					]
				})
			]
		})
	});
}
function App({ store }) {
	import_react.useSyncExternalStore(store.subscribe, store.getVersion);
	const state = store.state;
	const bridge = store.getBridge();
	const brand = brandName();
	const summary = connectionSummary(state.status, Boolean(bridge), state.transportError);
	const connected = state.status === "ready" || state.status === "refreshing" || state.status === "stale";
	const hostPillText = summary.state === "unavailable" || !bridge && state.status === "idle" ? "OFFLINE" : "HOST BRIDGE";
	const hostPillClass = `host-pill${connected ? " host-pill-ready" : summary.tone === "bad" ? " host-pill-offline" : ""}`;
	const pillClass = `preview-pill${connected ? " host-pill-ready" : summary.tone === "bad" ? " host-pill-offline" : ""}`;
	const overview = state.snapshot ? buildOverview(state.snapshot, Date.now()) : null;
	const accounts = overview?.sources?.accounts;
	const navProviderCount = accounts && (accounts.status === "fresh" || accounts.status === "stale") ? String(overview.sources.providerCount) : "—";
	import_react.useEffect(() => {
		document.title = brand;
	}, [brand]);
	import_react.useEffect(() => {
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
			viewNode = /* @__PURE__ */ import_jsx_runtime.jsx(Providers, {
				store,
				openProviderModal
			});
			break;
		case "chat":
			viewNode = /* @__PURE__ */ import_jsx_runtime.jsx(Chat, { store });
			break;
		case "browser":
			viewNode = /* @__PURE__ */ import_jsx_runtime.jsx(Browser, { store });
			break;
		case "activity":
			viewNode = /* @__PURE__ */ import_jsx_runtime.jsx(Activity, { store });
			break;
		case "settings":
			viewNode = /* @__PURE__ */ import_jsx_runtime.jsx(Settings, { store });
			break;
		default: viewNode = /* @__PURE__ */ import_jsx_runtime.jsx(Overview, {
			store,
			go,
			openProviderModal
		});
	}
	return /* @__PURE__ */ import_jsx_runtime.jsxs(import_jsx_runtime.Fragment, { children: [
		/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
			className: "app",
			children: [/* @__PURE__ */ import_jsx_runtime.jsxs("aside", {
				className: "sidebar",
				children: [
					/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "brand",
						children: [/* @__PURE__ */ import_jsx_runtime.jsx("img", {
							className: "brand-icon",
							src: "./icon.svg",
							alt: "",
							width: "32",
							height: "32"
						}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", { children: [/* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "brand-name",
							id: "brand-name",
							children: brand
						}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "brand-sub",
							children: "NEST"
						})] })]
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "nav-label",
						children: "工作区"
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx("nav", {
						className: "nav-list",
						"aria-label": "主导航",
						children: NAV_WORKSPACE.map((item) => /* @__PURE__ */ import_jsx_runtime.jsxs("button", {
							className: `nav-item${state.view === item.id ? " active" : ""}`,
							type: "button",
							"aria-current": state.view === item.id ? "page" : "false",
							onClick: () => go(item.id),
							children: [
								/* @__PURE__ */ import_jsx_runtime.jsx(Icon, { name: item.icon }),
								/* @__PURE__ */ import_jsx_runtime.jsx("span", {
									className: "nav-text",
									children: item.label
								}),
								item.id === "providers" ? /* @__PURE__ */ import_jsx_runtime.jsx("span", {
									className: "nav-count",
									id: "nav-provider-count",
									children: navProviderCount
								}) : null
							]
						}, item.id))
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "nav-label",
						children: "系统"
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx("nav", {
						className: "nav-list",
						"aria-label": "系统导航",
						children: NAV_SYSTEM.map((item) => /* @__PURE__ */ import_jsx_runtime.jsxs("button", {
							className: `nav-item${state.view === item.id ? " active" : ""}`,
							type: "button",
							"aria-current": state.view === item.id ? "page" : "false",
							onClick: () => go(item.id),
							children: [/* @__PURE__ */ import_jsx_runtime.jsx(Icon, { name: item.icon }), /* @__PURE__ */ import_jsx_runtime.jsx("span", {
								className: "nav-text",
								children: item.label
							})]
						}, item.id))
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx("div", { className: "sidebar-spacer" }),
					/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "host-card",
						children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
							className: "host-head",
							children: [
								/* @__PURE__ */ import_jsx_runtime.jsx("span", { className: `host-dot ${connected ? state.status === "stale" ? "warn" : "good" : "bad"}` }),
								/* @__PURE__ */ import_jsx_runtime.jsx("span", {
									className: "host-label",
									children: "MAGPIE HOST"
								}),
								/* @__PURE__ */ import_jsx_runtime.jsx("span", {
									className: hostPillClass,
									children: hostPillText
								})
							]
						}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
							className: "host-sub",
							id: "host-card-text",
							children: state.transportError ? `Host Bridge 不可用：${state.transportError}` : summary.text
						})]
					}),
					/* @__PURE__ */ import_jsx_runtime.jsx("div", {
						className: "sidebar-foot",
						children: "只读 · 本地桥接"
					})
				]
			}), /* @__PURE__ */ import_jsx_runtime.jsxs("main", {
				className: "main",
				children: [/* @__PURE__ */ import_jsx_runtime.jsxs("header", {
					className: "topbar",
					children: [/* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "crumbs",
						children: [
							/* @__PURE__ */ import_jsx_runtime.jsx("span", {
								id: "crumb-brand",
								children: brand
							}),
							/* @__PURE__ */ import_jsx_runtime.jsx("span", { children: "/" }),
							/* @__PURE__ */ import_jsx_runtime.jsx("span", {
								className: "crumb-current",
								id: "crumb-current",
								children: VIEWS[state.view] ?? "总览"
							})
						]
					}), /* @__PURE__ */ import_jsx_runtime.jsxs("div", {
						className: "top-actions",
						children: [
							/* @__PURE__ */ import_jsx_runtime.jsx("span", {
								className: pillClass,
								id: "bridge-pill",
								children: `MAGPIE BRIDGE · ${summary.pill}`
							}),
							/* @__PURE__ */ import_jsx_runtime.jsx("button", {
								className: "icon-button",
								id: "refresh-button",
								type: "button",
								"aria-label": "刷新 Magpie 数据",
								title: "刷新 Magpie 数据",
								disabled: !bridge || state.status === "loading",
								"aria-busy": state.status === "refreshing" ? "true" : "false",
								onClick: () => store.refresh(true),
								children: /* @__PURE__ */ import_jsx_runtime.jsxs("svg", {
									viewBox: "0 0 24 24",
									width: "16",
									height: "16",
									fill: "none",
									stroke: "currentColor",
									strokeWidth: "1.8",
									"aria-hidden": "true",
									children: [/* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "M20 11a8 8 0 1 0-2.3 5.7" }), /* @__PURE__ */ import_jsx_runtime.jsx("path", { d: "M20 4v7h-7" })]
								})
							}),
							/* @__PURE__ */ import_jsx_runtime.jsx("div", {
								className: "avatar",
								"aria-hidden": "true",
								children: "M"
							})
						]
					})]
				}), /* @__PURE__ */ import_jsx_runtime.jsx("div", {
					className: "content",
					id: "main",
					children: /* @__PURE__ */ import_jsx_runtime.jsx("section", {
						className: "view active",
						children: viewNode
					})
				})]
			})]
		}),
		/* @__PURE__ */ import_jsx_runtime.jsx(ProviderModal, { store }),
		/* @__PURE__ */ import_jsx_runtime.jsx("div", {
			className: `toast${state.toast ? " show" : ""}`,
			id: "toast",
			role: "status",
			"aria-live": "polite",
			children: state.toast ?? ""
		})
	] });
}
// src/store.js
var PUBLIC_CHAT_ERROR_CODES = /* @__PURE__ */ new Set([
	"INVALID_REQUEST",
	"AUTHORIZATION_FAILED",
	"ACCOUNT_UNAVAILABLE",
	"MODEL_UNAVAILABLE",
	"PROVIDER_ERROR",
	"CHAT_STREAM_INTERRUPTED",
	"CHAT_PROVIDER_SWITCH",
	"REQUEST_CANCELLED",
	"STREAM_BACKPRESSURE",
	"INTERNAL_ERROR",
	"SSE_PROTOCOL_ERROR"
]);
function publicChatErrorCode(error) {
	const code = typeof error?.code === "string" ? error.code : "";
	return PUBLIC_CHAT_ERROR_CODES.has(code) ? code : "CHAT_STREAM_INTERRUPTED";
}
function getStorage() {
	try {
		return window.localStorage;
	} catch {
		return null;
	}
}
function toSessionSummary(session) {
	return {
		conversationId: session.conversationId,
		title: session.title ?? null,
		mode: session.mode ?? "auto",
		accountRef: session.accountRef ?? null,
		messageCount: Array.isArray(session.messages) ? session.messages.length : session.messageCount ?? 0,
		createdAt: session.createdAt ?? null,
		updatedAt: session.updatedAt ?? null
	};
}
function finalizedAssistantFromState(turnState) {
	const message = {
		role: "assistant",
		content: turnState.text
	};
	if (turnState.reasoning) message.reasoning = turnState.reasoning;
	if (turnState.toolCalls?.length) message.toolCalls = turnState.toolCalls.map((call) => ({ ...call }));
	if (turnState.usage) message.usage = turnState.usage;
	if (turnState.provider) message.provider = turnState.provider;
	return message;
}
/**
* Single mutable store for the Nest Manager page. React reads it through
* `useSyncExternalStore`; every mutation ends in `notify()` so the composer's
* send-button state (and everything else) is derived on render instead of
* being computed once and left stale.
*/
function createNestStore({ storage = getStorage() } = {}) {
	const bootContext = parseBootContext(typeof window !== "undefined" ? window.location.hash : "");
	const state = {
		view: "overview",
		status: "idle",
		snapshot: null,
		error: null,
		lastSuccessAt: null,
		transportError: null,
		prefs: loadPreferences(storage),
		providersSearch: "",
		providersFilter: "all",
		providersSort: "name",
		activityFilter: "all",
		chatMode: "auto",
		chatPath: "auto",
		chatProvider: "",
		chatModel: "",
		chatAccountRef: "",
		chat: {
			sessions: [],
			sessionsLoaded: false,
			sessionsState: "unknown",
			sessionsError: null,
			activeId: null,
			activeSession: null,
			loadingSession: false,
			refreshingSession: false,
			search: "",
			streams: /* @__PURE__ */ new Map(),
			overlays: /* @__PURE__ */ new Map(),
			retries: /* @__PURE__ */ new Map(),
			configs: /* @__PURE__ */ new Map(),
			drafts: /* @__PURE__ */ new Map(),
			autoScroll: true,
			scrollTop: 0,
			reasoningOpen: /* @__PURE__ */ new Set(),
			renameId: null,
			renameValue: "",
			renameSubmittedFor: null,
			deleteConfirmId: null
		},
		modalProviderId: null,
		toast: null
	};
	let bridge = null;
	let refreshTimer = null;
	let refreshInFlight = false;
	let toastTimer = null;
	let disposed = false;
	let chatSessionsLoading = false;
	let chatRenderFrame = null;
	const listeners = /* @__PURE__ */ new Set();
	let version = 0;
	function notify() {
		if (disposed) return;
		version += 1;
		for (const listener of [...listeners]) try {
			listener();
		} catch {}
	}
	function subscribe(listener) {
		if (typeof listener !== "function") return () => {};
		listeners.add(listener);
		return () => listeners.delete(listener);
	}
	function getVersion() {
		return version;
	}
	function scheduleChatRender() {
		if (chatRenderFrame !== null) return;
		if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
			notify();
			return;
		}
		chatRenderFrame = window.requestAnimationFrame(() => {
			chatRenderFrame = null;
			notify();
		});
	}
	function cancelChatRender() {
		if (chatRenderFrame !== null && typeof window !== "undefined" && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(chatRenderFrame);
		chatRenderFrame = null;
	}
	function notifyToast(message) {
		if (disposed) return;
		state.toast = message;
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => {
			state.toast = null;
			notify();
		}, 2600);
		notify();
	}
	function applyDisplayPreferences() {
		if (typeof document === "undefined") return;
		const systemDark = window.matchMedia?.("(prefers-color-scheme: dark)")?.matches ?? false;
		const theme = state.prefs.theme === "system" ? bootContext.theme ?? (systemDark ? "dark" : "light") : state.prefs.theme;
		document.documentElement.dataset.theme = theme;
		document.body.classList.toggle("compact", state.prefs.compact === true);
	}
	function scheduleRefresh(failed = false) {
		clearTimeout(refreshTimer);
		if (!bridge || disposed || typeof document !== "undefined" && document.hidden) return;
		const base = Number(state.prefs.refreshMs) || 6e4;
		refreshTimer = setTimeout(() => requestRefresh(false), failed ? Math.min(3e5, base * 2) : base);
	}
	function requestRefresh(manual = false) {
		if (!bridge || refreshInFlight || disposed) return;
		refreshInFlight = true;
		clearTimeout(refreshTimer);
		if (manual) {
			bridge.logActivity("info", "operation", "手动刷新只读快照。");
			notifyToast("正在刷新 Magpie 只读快照…");
		}
		Promise.resolve(bridge.refresh()).catch((error) => {
			state.error = error?.safeMessage ?? error?.message ?? "刷新失败。";
		}).finally(() => {
			refreshInFlight = false;
			if (state.status === "ready") scheduleRefresh();
			else if (state.status === "stale" || state.status === "unavailable") scheduleRefresh(true);
			notify();
		});
	}
	function handleControllerState(next) {
		state.status = next.status;
		state.snapshot = next.snapshot ?? state.snapshot;
		state.error = next.error ?? null;
		state.lastSuccessAt = next.lastSuccessAt ?? null;
		if (next.status === "ready" || next.status === "stale" || next.status === "unavailable") {
			refreshInFlight = false;
			scheduleRefresh(next.status !== "ready");
		}
		notify();
	}
	function onVisibilityChange() {
		if (typeof document === "undefined") return;
		if (document.hidden) clearTimeout(refreshTimer);
		else if (bridge) scheduleRefresh();
	}
	function onColorSchemeChange() {
		if (state.prefs.theme === "system") applyDisplayPreferences();
	}
	function bindGlobalEvents() {
		if (typeof document === "undefined") return;
		document.addEventListener("visibilitychange", onVisibilityChange);
		window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener?.("change", onColorSchemeChange);
	}
	function unbindGlobalEvents() {
		if (typeof document === "undefined") return;
		document.removeEventListener("visibilitychange", onVisibilityChange);
		window.matchMedia?.("(prefers-color-scheme: dark)")?.removeEventListener?.("change", onColorSchemeChange);
	}
	function init() {
		if (disposed) return;
		applyDisplayPreferences();
		bindGlobalEvents();
		try {
			bridge = createNestBridge({
				transport: createPageTransport(),
				storage
			});
		} catch (error) {
			state.transportError = error?.safeMessage ?? error?.message ?? "页面传输不可用。";
		}
		if (bridge) {
			state.prefs = bridge.getPreferences();
			applyDisplayPreferences();
			bridge.subscribe(handleControllerState);
			bridge.on("diagnostic", () => notify());
			bridge.initialize().catch((error) => {
				state.error = error?.safeMessage ?? error?.message ?? "初始化失败。";
				notify();
			});
			bridge.startEvents();
		}
		notify();
	}
	function dispose() {
		if (disposed) return;
		disposed = true;
		unbindGlobalEvents();
		cancelChatRender();
		clearTimeout(refreshTimer);
		clearTimeout(toastTimer);
		bridge?.dispose();
		listeners.clear();
	}
	async function updatePreferences(patch) {
		if (!bridge) {
			state.prefs = savePreferences(storage, {
				...state.prefs,
				...patch
			});
			applyDisplayPreferences();
			scheduleRefresh();
			notify();
			return;
		}
		try {
			const updated = await bridge.settings.update(patch);
			state.prefs = updated.data;
			applyDisplayPreferences();
			bridge.logActivity("info", "settings", "页面偏好设置已更新。");
			scheduleRefresh();
			notify();
		} catch (error) {
			notifyToast(error?.safeMessage ?? "设置保存失败。");
		}
	}
	function setView(view) {
		if (![
			"overview",
			"providers",
			"chat",
			"browser",
			"activity",
			"settings"
		].includes(view)) return;
		if (state.view === "chat" && view !== "chat") cancelChatRender();
		state.view = view;
		state.modalProviderId = null;
		notify();
		if (typeof window !== "undefined") window.scrollTo(0, 0);
	}
	function setField(key, value) {
		state[key] = value;
		notify();
	}
	function openProviderModal(providerId) {
		state.modalProviderId = providerId;
		notify();
	}
	function closeModal() {
		if (state.modalProviderId === null) return;
		state.modalProviderId = null;
		notify();
	}
	function saveChatConfig() {
		const id = state.chat.activeId;
		if (!id) return;
		state.chat.configs.set(id, {
			provider: state.chatProvider,
			model: state.chatModel,
			path: state.chatPath
		});
	}
	function applyChatConfig(session) {
		const config = state.chat.configs.get(session.conversationId) ?? {};
		state.chatProvider = config.provider ?? "";
		state.chatModel = config.model ?? "";
		state.chatPath = [
			"auto",
			"primary",
			"fallback"
		].includes(config.path) ? config.path : "auto";
		state.chatMode = session.mode === "pinned" ? "pinned" : "auto";
		state.chatAccountRef = session.accountRef ?? "";
	}
	async function ensureChatSessions(force = false) {
		if (!bridge || chatSessionsLoading) return;
		if (state.chat.sessionsLoaded && !force) return;
		chatSessionsLoading = true;
		state.chat.sessionsLoaded = true;
		try {
			const result = await bridge.chat.listSessions();
			state.chat.sessions = Array.isArray(result.data) ? result.data : [];
			state.chat.sessionsState = result.freshness?.state ?? "unavailable";
			state.chat.sessionsError = result.freshness?.reason ?? null;
			if (state.chat.activeId && !state.chat.sessions.some((session) => session.conversationId === state.chat.activeId)) {
				if (!state.chat.streams.has(state.chat.activeId)) {
					state.chat.activeId = null;
					state.chat.activeSession = null;
				}
			}
		} catch (error) {
			state.chat.sessionsState = "unavailable";
			state.chat.sessionsError = error?.safeMessage ?? error?.message ?? "Chat 会话不可用。";
		} finally {
			chatSessionsLoading = false;
		}
		if (state.view === "chat") scheduleChatRender();
	}
	async function createChatSession() {
		if (!bridge) return null;
		const mode = state.chatMode === "pinned" ? "pinned" : "auto";
		if (mode === "pinned" && !state.chatAccountRef) {
			notifyToast("请选择置顶账号，或切换到自动路由。");
			return null;
		}
		saveChatConfig();
		try {
			const session = (await bridge.chat.createSession({
				mode,
				accountRef: mode === "pinned" ? state.chatAccountRef : null
			})).data;
			state.chat.sessions = [toSessionSummary(session), ...state.chat.sessions.filter((entry) => entry.conversationId !== session.conversationId)];
			state.chat.configs.set(session.conversationId, {
				provider: state.chatProvider,
				model: state.chatModel,
				path: state.chatPath
			});
			const draft = state.chat.drafts.get(state.chat.activeId ?? "") ?? "";
			if (draft) state.chat.drafts.set(session.conversationId, draft);
			state.chat.activeId = session.conversationId;
			state.chat.activeSession = session;
			state.chat.loadingSession = false;
			state.chat.renameId = null;
			state.chat.deleteConfirmId = null;
			notify();
			return session;
		} catch (error) {
			notifyToast(error?.safeMessage ?? "创建会话失败。");
			return null;
		}
	}
	async function selectChatSession(conversationId) {
		if (!bridge || !conversationId) return;
		if (state.chat.activeId === conversationId && state.chat.activeSession) return;
		saveChatConfig();
		state.chat.activeId = conversationId;
		state.chat.activeSession = null;
		state.chat.loadingSession = true;
		state.chat.renameId = null;
		state.chat.deleteConfirmId = null;
		state.chat.autoScroll = true;
		notify();
		try {
			const loaded = await bridge.chat.getSession(conversationId);
			if (state.chat.activeId !== conversationId) return;
			state.chat.activeSession = loaded.data;
			applyChatConfig(loaded.data);
		} catch (error) {
			if (state.chat.activeId === conversationId) {
				notifyToast(error?.safeMessage ?? "加载会话失败。");
				state.chat.activeId = null;
				state.chat.activeSession = null;
			}
		} finally {
			state.chat.loadingSession = false;
		}
		if (state.view === "chat") notify();
	}
	async function patchActiveSession(patch) {
		const conversationId = state.chat.activeId;
		if (!conversationId || !bridge) return;
		try {
			const session = (await bridge.chat.updateSession(conversationId, patch)).data;
			state.chat.sessions = state.chat.sessions.map((entry) => entry.conversationId === conversationId ? toSessionSummary({
				...entry,
				...session,
				messages: session.messages ?? state.chat.activeSession?.messages
			}) : entry);
			if (state.chat.activeId === conversationId) state.chat.activeSession = {
				...session,
				messages: state.chat.activeSession?.conversationId === conversationId ? state.chat.activeSession.messages : session.messages
			};
		} catch (error) {
			notifyToast(error?.safeMessage ?? "会话更新失败。");
		}
	}
	async function deleteChatSessionById(conversationId) {
		if (!bridge) return;
		try {
			await bridge.chat.deleteSession(conversationId);
			state.chat.sessions = state.chat.sessions.filter((entry) => entry.conversationId !== conversationId);
			state.chat.streams.delete(conversationId);
			state.chat.overlays.delete(conversationId);
			state.chat.retries.delete(conversationId);
			state.chat.configs.delete(conversationId);
			state.chat.drafts.delete(conversationId);
			if (state.chat.activeId === conversationId) {
				state.chat.activeId = null;
				state.chat.activeSession = null;
				state.chat.loadingSession = false;
			}
			state.chat.deleteConfirmId = null;
			state.chat.renameId = null;
			notify();
		} catch (error) {
			notifyToast(error?.safeMessage ?? "删除会话失败。");
		}
	}
	async function submitChatRename(conversationId, value) {
		const title = String(value ?? "").trim().slice(0, 200);
		if (!bridge || !conversationId) return;
		if (state.chat.renameSubmittedFor === conversationId) return;
		state.chat.renameSubmittedFor = conversationId;
		try {
			const session = (await bridge.chat.updateSession(conversationId, { title: title || null })).data;
			state.chat.sessions = state.chat.sessions.map((entry) => entry.conversationId === conversationId ? toSessionSummary({
				...entry,
				...session,
				messages: session.messages ?? state.chat.activeSession?.messages
			}) : entry);
			if (state.chat.activeId === conversationId && state.chat.activeSession) state.chat.activeSession = {
				...state.chat.activeSession,
				title: session.title
			};
		} catch (error) {
			notifyToast(error?.safeMessage ?? "重命名失败。");
		} finally {
			state.chat.renameSubmittedFor = null;
			state.chat.renameId = null;
			if (state.view === "chat") notify();
		}
	}
	function setChatSearch(value) {
		state.chat.search = value;
		notify();
	}
	function startRename(session) {
		state.chat.renameId = session.conversationId;
		state.chat.renameValue = session.title ?? "";
		notify();
	}
	function setRenameValue(value) {
		state.chat.renameValue = value;
	}
	function cancelRename() {
		state.chat.renameId = null;
		notify();
	}
	function requestDelete(conversationId) {
		state.chat.deleteConfirmId = conversationId;
		notify();
	}
	function setChatDraft(key, value) {
		state.chat.drafts.set(key, value);
		notify();
	}
	function toggleReasoning(key, open) {
		if (open === void 0 ? !state.chat.reasoningOpen.has(key) : open) state.chat.reasoningOpen.add(key);
		else state.chat.reasoningOpen.delete(key);
		notify();
	}
	async function refreshChatSession() {
		const conversationId = state.chat.activeId;
		const chat = state.chat;
		if (!bridge || !conversationId || !chat.activeSession || chat.refreshingSession) return;
		if (chat.streams.has(conversationId)) return;
		chat.refreshingSession = true;
		notify();
		try {
			const loaded = await bridge.chat.getSession(conversationId);
			if (chat.activeId !== conversationId) return;
			chat.activeSession = loaded.data;
			chat.overlays.delete(conversationId);
			chat.autoScroll = true;
			applyChatConfig(loaded.data);
		} catch (error) {
			notifyToast(error?.safeMessage ?? "刷新会话失败。");
		} finally {
			chat.refreshingSession = false;
			if (state.view === "chat") notify();
		}
	}
	function setAutoScroll(value) {
		state.chat.autoScroll = value;
		notify();
	}
	function setChatMode(value) {
		state.chatMode = value;
		if (value === "auto") {
			state.chatAccountRef = "";
			patchActiveSession({
				mode: "auto",
				accountRef: null
			}).then(() => {
				if (state.view === "chat") notify();
			});
		}
		notify();
	}
	function setChatPath(value) {
		state.chatPath = value;
		saveChatConfig();
		notify();
	}
	function setChatProvider(value) {
		state.chatProvider = value;
		if (state.chatModel && value && !state.chatModel.startsWith(`${value}/`)) state.chatModel = "";
		saveChatConfig();
		notify();
	}
	function setChatModel(value) {
		state.chatModel = value;
		saveChatConfig();
		notify();
	}
	function setChatAccountRef(value) {
		state.chatAccountRef = value;
		if (state.chatMode === "pinned") patchActiveSession({
			mode: "pinned",
			accountRef: value
		}).then(() => {
			if (state.view === "chat") notify();
		});
		notify();
	}
	function finalizeChatTurn(conversationId, session, entry) {
		const chat = state.chat;
		const overlay = chat.overlays.get(conversationId) ?? [];
		const pendingUser = overlay.find((message) => message.role === "user" && message.pending);
		if (entry.state.status === "done") {
			if (chat.activeId === conversationId) chat.autoScroll = true;
			if (chat.activeId === conversationId && chat.activeSession?.conversationId === conversationId) {
				const messages = [...chat.activeSession.messages ?? []];
				if (pendingUser) messages.push({
					role: "user",
					content: pendingUser.content
				});
				messages.push(finalizedAssistantFromState(entry.state));
				const autoTitle = pendingUser ? pendingUser.content.replace(/\s+/g, " ").trim().slice(0, 60) : null;
				chat.activeSession = {
					...chat.activeSession,
					messages,
					title: chat.activeSession.title ?? autoTitle
				};
			}
			chat.overlays.delete(conversationId);
			chat.retries.delete(conversationId);
			ensureChatSessions(true);
			return;
		}
		if (entry.state.status === "error" || entry.state.status === "cancelled") {
			if (entry.yielded) {
				overlay.push({
					...finalizedAssistantFromState(entry.state),
					usageUnavailable: entry.state.usageUnavailable === true,
					finishReason: entry.state.finishReason ?? null,
					status: entry.state.status,
					error: entry.state.error ?? null
				});
				chat.overlays.set(conversationId, overlay.map((message) => ({
					...message,
					pending: false,
					failed: false
				})));
				if (chat.activeId === conversationId) chat.autoScroll = true;
				if (chat.activeId === conversationId && chat.activeSession?.conversationId === conversationId && pendingUser) chat.activeSession = {
					...chat.activeSession,
					messages: [...chat.activeSession.messages ?? [], {
						role: "user",
						content: pendingUser.content
					}]
				};
				ensureChatSessions(true);
				return;
			}
			chat.overlays.set(conversationId, overlay.map((message) => ({
				...message,
				pending: false,
				failed: true
			})));
		}
	}
	async function sendChatMessage({ retry = false } = {}) {
		if (!bridge || disposed) return;
		const chat = state.chat;
		let session = chat.activeSession && chat.activeSession.conversationId === chat.activeId ? chat.activeSession : null;
		if (!session) {
			if (!retry) notifyToast("先新建会话再发送消息。");
			return;
		}
		const conversationId = session.conversationId;
		if (chat.streams.has(conversationId)) return;
		let request;
		let userText;
		if (retry) {
			const candidate = chat.retries.get(conversationId);
			if (!candidate) return;
			request = candidate.request;
			userText = candidate.userText;
			chat.retries.delete(conversationId);
			chat.overlays.set(conversationId, (chat.overlays.get(conversationId) ?? []).map((message) => message.role === "user" ? {
				...message,
				pending: true,
				failed: false
			} : message));
		} else {
			const draftKey = draftKeyFor(conversationId);
			const text = (chat.drafts.get(draftKey) ?? chat.drafts.get("") ?? "").trim();
			const blocked = sendBlockedReason({
				hasSession: true,
				model: state.chatModel,
				draft: text,
				busy: chat.streams.has(conversationId)
			});
			if (blocked) {
				notifyToast(blocked);
				return;
			}
			if (!text) return;
			if (state.chatPath === "fallback" && session.mode === "pinned") {
				notifyToast("置顶账号会话不能使用备用引擎。");
				return;
			}
			if (state.chatMode === "pinned") {
				if (!state.chatAccountRef) {
					notifyToast("请选择置顶账号，或切换到自动路由。");
					return;
				}
				if (session.mode !== "pinned" || session.accountRef !== state.chatAccountRef) try {
					session = (await bridge.chat.updateSession(conversationId, {
						mode: "pinned",
						accountRef: state.chatAccountRef
					})).data;
					if (chat.activeId === conversationId) chat.activeSession = {
						...chat.activeSession ?? session,
						mode: session.mode,
						accountRef: session.accountRef
					};
				} catch (error) {
					notifyToast(error?.safeMessage ?? "置顶账号不可用。");
					return;
				}
			} else if (session.mode !== "auto") try {
				session = (await bridge.chat.updateSession(conversationId, {
					mode: "auto",
					accountRef: null
				})).data;
				if (chat.activeId === conversationId) chat.activeSession = {
					...chat.activeSession ?? session,
					mode: "auto",
					accountRef: null
				};
			} catch (error) {
				notifyToast(error?.safeMessage ?? "路由模式更新失败。");
				return;
			}
			const baseMessages = chat.activeSession?.conversationId === conversationId ? chat.activeSession.messages ?? [] : session.messages ?? [];
			const messages = buildHistoryMessages(baseMessages, text);
			if (messages.length === 0) return;
			if (messages.length > 200) {
				notifyToast("会话消息过多，请新建会话。");
				return;
			}
			chat.overlays.delete(conversationId);
			chat.retries.delete(conversationId);
			chat.overlays.set(conversationId, [{
				role: "user",
				content: text,
				pending: true
			}]);
			request = {
				conversationId,
				model: state.chatModel,
				messages,
				executionPath: state.chatPath
			};
			userText = text;
		}
		chat.drafts.delete(conversationId);
		chat.drafts.delete("");
		let turnState;
		try {
			turnState = createChatStreamState({
				mode: session.mode === "pinned" ? "pinned" : "auto",
				accountRef: session.accountRef ?? null
			});
		} catch {
			turnState = createChatStreamState({});
		}
		const controller = new AbortController();
		const entry = {
			controller,
			state: turnState,
			yielded: false,
			request,
			userText
		};
		chat.streams.set(conversationId, entry);
		chat.autoScroll = true;
		scheduleChatRender();
		try {
			for await (const event of bridge.chat.sendMessage(request, { signal: controller.signal })) {
				entry.yielded = true;
				entry.state = applyChatStreamEvent(entry.state, event);
				scheduleChatRender();
			}
			if (entry.state.status === "idle" || entry.state.status === "streaming") entry.state = applyChatStreamEvent(entry.state, {
				type: "error",
				code: "CHAT_STREAM_INTERRUPTED",
				message: "chat stream ended without a completion frame"
			});
		} catch (error) {
			if (error?.code === "REQUEST_CANCELLED" || controller.signal.aborted) {
				if (entry.state.status === "streaming" || entry.state.status === "idle") try {
					entry.state = applyChatStreamEvent(entry.state, {
						type: "cancelled",
						reason: "cancelled by user"
					});
				} catch {}
			} else if (entry.state.status === "error" || entry.state.status === "done" || entry.state.status === "cancelled") {} else if (entry.yielded) try {
				entry.state = applyChatStreamEvent(entry.state, {
					type: "error",
					code: publicChatErrorCode(error),
					message: error?.safeMessage ?? error?.message ?? "chat stream was interrupted"
				});
			} catch {}
			else chat.retries.set(conversationId, {
				request,
				userText,
				error: {
					code: publicChatErrorCode(error),
					message: error?.safeMessage ?? error?.message ?? "chat request failed"
				}
			});
		} finally {
			if (chat.streams.get(conversationId) === entry) chat.streams.delete(conversationId);
			finalizeChatTurn(conversationId, session, entry);
			scheduleChatRender();
		}
	}
	function cancelStream() {
		const conversationId = state.chat.activeId;
		if (!conversationId) return;
		bridge?.chat.cancel(conversationId);
		notifyToast("正在停止生成…");
	}
	function setActivityFilter(value) {
		state.activityFilter = value;
		notify();
	}
	function clearActivity() {
		bridge?.clearActivity();
		notify();
	}
	async function copyChatText(text) {
		try {
			await navigator.clipboard.writeText(String(text ?? ""));
			notifyToast("已复制消息。");
		} catch {
			notifyToast("复制失败：当前环境不允许访问剪贴板。");
		}
	}
	function logActivity(level, kind, message) {
		bridge?.logActivity(level, kind, message);
		notify();
	}
	return {
		state,
		bootContext,
		getVersion,
		subscribe,
		init,
		dispose,
		getBridge: () => bridge,
		notify,
		notifyToast,
		refresh: requestRefresh,
		setView,
		setField,
		updatePreferences,
		openProviderModal,
		closeModal,
		ensureChatSessions,
		createChatSession,
		selectChatSession,
		patchActiveSession,
		deleteChatSessionById,
		submitChatRename,
		setChatSearch,
		startRename,
		setRenameValue,
		cancelRename,
		requestDelete,
		setChatDraft,
		toggleReasoning,
		refreshChatSession,
		setAutoScroll,
		setChatMode,
		setChatPath,
		setChatProvider,
		setChatModel,
		setChatAccountRef,
		sendChatMessage,
		cancelStream,
		setActivityFilter,
		clearActivity,
		copyChatText,
		logActivity,
		canSend: ({ hasSession, draft, busy }) => canSendMessage({
			hasSession,
			model: state.chatModel,
			draft,
			busy
		}),
		sendBlocked: ({ hasSession, draft, busy }) => sendBlockedReason({
			hasSession,
			model: state.chatModel,
			draft,
			busy
		})
	};
}
// src/main.jsx
var store = createNestStore();
store.init();
import_client.createRoot(document.getElementById("root")).render(/* @__PURE__ */ import_jsx_runtime.jsx(App, { store }));
