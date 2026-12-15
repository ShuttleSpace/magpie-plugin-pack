// 官网 · 3D 热敏算力小票在线体验
// 直接复用主项目 plugins/magpie-hud/webapp/shared 的 receipt-webgl.mjs（经 scripts/sync-receipt.mjs 逐字同步到 docs/receipt/），
// 渲染层、Verlet 纸张物理、双主题与复制/保存/打印逻辑与鹊楼总览面板完全一致；这里只提供一份演示用账单数据。
import { mountOrUpdate3DReceipt } from './receipt/receipt-webgl.mjs'
import { summarizeProviders } from './receipt/format.mjs'

const BASE = {
  '24h': {
    totals: { in: 3_012_400, out: 140_600, cacheRead: 64_180_000, total: 3_153_000, cacheHitRate: 0.955, events: 221, peakHour: { at: '2026-12-15T10:00:00+08:00', total: 1_620_000 } },
    cost: { usd: 0.9, priced: 221, unpriced: 0, cacheSavedUsd: 11.31 },
    engines: [
      { id: 'agy', in: 1_720_000, out: 82_000, cacheRead: 30_200_000, total: 1_802_000, cost: 0.52, source: 'gateway' },
      { id: 'codex', in: 822_000, out: 40_000, cacheRead: 18_500_000, total: 862_000, cost: 0.24, source: 'hybrid' },
      { id: 'claude', in: 374_000, out: 15_000, cacheRead: 12_100_000, total: 389_000, cost: 0.11, source: 'local' },
      { id: 'dsh', in: 96_400, out: 3_600, cacheRead: 3_380_000, total: 100_000, cost: 0.03, source: 'gateway' },
    ],
    models: [
      { model: 'claude-sonnet-4.6', in: 1_120_000, out: 52_000, cost: 0.42 },
      { model: 'gpt-5.2-codex', in: 842_000, out: 38_000, cost: 0.23 },
      { model: 'gemini-3-pro', in: 612_000, out: 31_000, cost: 0.15 },
      { model: 'deepseek-v4.1-flash', in: 318_000, out: 14_000, cost: 0.04 },
      { model: 'kimi-k2.5', in: 120_400, out: 5_600, cost: 0.06 },
    ],
    dualScope: { gateway: { total: 2_412_000, events: 168, avgTtftMs: 9600 }, local: { total: 3_618_000, events: 274 } },
  },
  '7d': {
    totals: { in: 19_420_000, out: 980_000, cacheRead: 412_400_000, total: 20_400_000, cacheHitRate: 0.951, events: 1_482, peakHour: { at: '2026-12-11T15:00:00+08:00', total: 6_420_000 } },
    cost: { usd: 5.68, priced: 1_482, unpriced: 0, cacheSavedUsd: 72.4 },
    engines: [
      { id: 'agy', in: 11_240_000, out: 540_000, cacheRead: 196_000_000, total: 11_780_000, cost: 3.28, source: 'gateway' },
      { id: 'codex', in: 5_320_000, out: 260_000, cacheRead: 119_200_000, total: 5_580_000, cost: 1.52, source: 'hybrid' },
      { id: 'claude', in: 2_180_000, out: 110_000, cacheRead: 78_600_000, total: 2_290_000, cost: 0.64, source: 'local' },
      { id: 'dsh', in: 680_000, out: 70_000, cacheRead: 18_600_000, total: 750_000, cost: 0.24, source: 'gateway' },
    ],
    models: [
      { model: 'claude-sonnet-4.6', in: 7_420_000, out: 352_000, cost: 2.72 },
      { model: 'gpt-5.2-codex', in: 5_380_000, out: 248_000, cost: 1.48 },
      { model: 'gemini-3-pro', in: 3_920_000, out: 196_000, cost: 0.94 },
      { model: 'deepseek-v4.1-flash', in: 2_180_000, out: 98_000, cost: 0.3 },
      { model: 'kimi-k2.5', in: 1_500_000, out: 86_000, cost: 0.24 },
    ],
    dualScope: { gateway: { total: 15_800_000, events: 1_102, avgTtftMs: 9800 }, local: { total: 23_600_000, events: 1_764 } },
  },
  '30d': {
    totals: { in: 82_640_000, out: 4_060_000, cacheRead: 1_780_000_000, total: 86_700_000, cacheHitRate: 0.957, events: 6_318, peakHour: { at: '2026-11-27T16:00:00+08:00', total: 8_960_000 } },
    cost: { usd: 24.18, priced: 6_318, unpriced: 0, cacheSavedUsd: 308.6 },
    engines: [
      { id: 'agy', in: 47_800_000, out: 2_240_000, cacheRead: 842_000_000, total: 50_040_000, cost: 13.92, source: 'gateway' },
      { id: 'codex', in: 22_600_000, out: 1_120_000, cacheRead: 512_000_000, total: 23_720_000, cost: 6.48, source: 'hybrid' },
      { id: 'claude', in: 9_240_000, out: 480_000, cacheRead: 336_000_000, total: 9_720_000, cost: 2.72, source: 'local' },
      { id: 'dsh', in: 2_680_000, out: 220_000, cacheRead: 90_000_000, total: 3_220_000, cost: 1.06, source: 'gateway' },
    ],
    models: [
      { model: 'claude-sonnet-4.6', in: 31_600_000, out: 1_480_000, cost: 11.58 },
      { model: 'gpt-5.2-codex', in: 22_800_000, out: 1_060_000, cost: 6.28 },
      { model: 'gemini-3-pro', in: 16_400_000, out: 820_000, cost: 3.94 },
      { model: 'deepseek-v4.1-flash', in: 9_120_000, out: 420_000, cost: 1.26 },
      { model: 'kimi-k2.5', in: 6_720_000, out: 280_000, cost: 1.12 },
    ],
    dualScope: { gateway: { total: 67_200_000, events: 4_702, avgTtftMs: 9700 }, local: { total: 100_400_000, events: 7_512 } },
  },
}

function tokensFor(period, scope) {
  const base = BASE[period] || BASE['24h']
  if (scope !== 'gateway') {
    return {
      source: 'hybrid',
      totals: base.totals,
      cost: base.cost,
      byClient: Object.fromEntries(base.engines.map((e) => [e.id, { in: e.in, out: e.out, cacheRead: e.cacheRead, total: e.total, cost: e.cost, source: e.source }])),
      byModel: base.models,
      dualScope: base.dualScope,
    }
  }
  // 网关严格口径：只统计走 Magpie 网关的引擎
  const gwEngines = base.engines.filter((e) => e.source === 'gateway')
  const sum = (key) => gwEngines.reduce((acc, e) => acc + e[key], 0)
  const total = sum('total')
  const ratio = total / base.totals.total
  const inTok = sum('in'), outTok = sum('out')
  const gwModels = base.models.map((m) => {
    const mt = Math.round(((m.in + m.out) * ratio) / 100) * 100
    const mi = Math.round(m.in * ratio)
    return { model: m.model, in: mi, out: Math.max(0, mt - mi), cost: Math.round(m.cost * ratio * 100) / 100 }
  })
  return {
    source: 'ledger',
    totals: {
      in: inTok, out: outTok, cacheRead: sum('cacheRead'), total,
      cacheHitRate: base.totals.cacheHitRate,
      events: base.dualScope.gateway.events,
      peakHour: base.totals.peakHour ? { at: base.totals.peakHour.at, total: Math.round(base.totals.peakHour.total * ratio) } : null,
    },
    cost: {
      usd: Math.round(gwEngines.reduce((acc, e) => acc + e.cost, 0) * 100) / 100,
      priced: base.dualScope.gateway.events,
      unpriced: 0,
      cacheSavedUsd: Math.round(base.cost.cacheSavedUsd * ratio * 100) / 100,
    },
    byClient: Object.fromEntries(gwEngines.map((e) => [e.id, { in: e.in, out: e.out, cacheRead: e.cacheRead, total: e.total, cost: e.cost, source: e.source }])),
    byModel: gwModels,
    dualScope: base.dualScope,
  }
}

const QUOTA_ROWS = [
  ['codex', 'Codex', 'Pro', 100],
  ['antigravity', 'Antigravity', 'Ultra', 92],
  ['claude', 'Claude Code', 'Max', 86],
  ['workbuddy', 'WorkBuddy', 'Pro', 64],
  ['minimax', 'MiniMax', 'Plus', 55],
  ['gemini', 'Gemini CLI', 'AI Pro', 41],
  ['cursor', 'Cursor', 'Pro', 33],
  ['kimi', 'Kimi Code', 'Pro', 28],
  ['opencode', 'OpenCode', 'Team', 18],
  ['qwen', 'Qwen Code', 'Max', 12],
  ['zhipu', '智谱清言', 'Pro', 7],
  ['grok', 'Grok Build', 'SuperGrok', 4],
]

function makeQuotas() {
  const now = Date.now()
  return {
    providers: QUOTA_ROWS.map(([provider, name, plan, percent]) => ({
      provider,
      name,
      plan,
      windows: [{ name: '5h', percent, resetsAt: new Date(now + 3600_000).toISOString() }],
      freshness: 'fresh',
      readAtMs: now,
    })),
    clients: [
      { client: 'claude', status: 'ok' },
      { client: 'codex', status: 'ok' },
      { client: 'gemini', status: 'degraded' },
    ],
  }
}

function makeSessions() {
  return [
    { id: 's1', state: 'running', title: 'Refactor ledger tail reader' },
    { id: 's2', state: 'running', title: 'Fix receipt drag physics' },
    { id: 's3', state: 'idle', pending: true, title: 'Approve release notes' },
    { id: 's4', state: 'done', title: 'Sync docs to site' },
    { id: 's5', state: 'done', title: 'Audit quota windows' },
    { id: 's6', state: 'idle', title: 'Scan MCP tools' },
  ]
}

const demo = {
  period: '24h',
  scope: 'all',
  theme: 'thermal',
  settings: { currency: 'USD', cnyRate: 7.25, quotaPolarity: 'remaining' },
}

function render(host) {
  const tokens = tokensFor(demo.period, demo.scope)
  const quotas = makeQuotas()
  const summaryProviders = summarizeProviders(quotas)
  mountOrUpdate3DReceipt(host, {
    tokens,
    quotas,
    summaryProviders,
    recommendations: { rateLimited: [{ provider: 'codex' }], summary: { ok: 9, tight: 2, warn: 0, limited: 1 } },
    sessions: makeSessions(),
    settings: demo.settings,
    period: demo.period,
    scope: demo.scope,
    theme: demo.theme,
    onChangePeriod: (p) => { demo.period = p; render(host) },
    onChangeScope: (sc) => { demo.scope = sc; render(host) },
    onChangeTheme: (th) => { demo.theme = th; render(host) },
  })
}

const host = document.getElementById('receiptHost')
if (host) render(host)
