// 交互式 CLI 的统一品牌与终端输出组件（零依赖）。
// 目标：任何入口（npx / 全局 CLI / install.ps1 / install.sh）的交互流程都有一致的
// 署名、步骤感与结果总结；非 TTY / --yes / --json 场景不输出任何装饰性文本，
// stdout 保持可直接 JSON.parse 的纯 JSON。
import readline from "node:readline";

export const BRAND = Object.freeze({
  name: "Magpie Plugin Pack",
  taglineZh: "27 家网页版 / IDE AI 渠道 + 本机 AI Agent 桌面 HUD",
  taglineEn: "27 web-session / IDE AI channels + a desktop HUD for local AI coding agents",
  author: "鸿枫 / hongmaple",
  authorUrl: "https://scale-os.hongmaple.top/",
  siteUrl: "https://hongmaple0820.github.io/magpie-plugin-pack/",
  repoUrl: "https://github.com/hongmaple0820/magpie-plugin-pack",
  changelogUrl: "https://hongmaple0820.github.io/magpie-plugin-pack/#changelog",
  roadmapUrl: "https://hongmaple0820.github.io/magpie-plugin-pack/#roadmap",
  tutorialUrl: "https://hongmaple0820.github.io/magpie-plugin-pack/#tutorial",
  faqUrl: "https://hongmaple0820.github.io/magpie-plugin-pack/#faq",
  email: "2496155694@qq.com",
  license: "Magpie Plugin Pack Community License v2.0",
  licenseZh: "Magpie Plugin Pack 社区许可协议 v2.0（制品免费含商用，源码商用需授权）",
});

export function detectLang(env = process.env) {
  const raw = String(env.MAGPIE_LANG || env.MAGPIE_PACK_LANG || "").toLowerCase();
  return raw.startsWith("en") ? "en" : "zh";
}

/** 只有 TTY 且未被显式关闭颜色时才输出 ANSI；NO_COLOR / 非 TTY 一律退化为纯文本符号。 */
export function createStyler(output = process.stdout, { noColor = false, env = process.env } = {}) {
  const enabled = Boolean(output?.isTTY) && !noColor && !env.NO_COLOR && env.TERM !== "dumb";
  const wrap = (open, close) => (text) => (enabled ? `\x1b[${open}m${text}\x1b[${close}m` : String(text));
  return {
    enabled,
    bold: wrap(1, 22),
    dim: wrap(2, 22),
    red: wrap(31, 39),
    green: wrap(32, 39),
    yellow: wrap(33, 39),
    cyan: wrap(36, 39),
    accent: wrap(36, 39),
  };
}

export function isInteractiveTerminal({
  input = process.stdin,
  output = process.stdout,
  env = process.env,
  force = false,
} = {}) {
  if (force === true) return true;
  if (force === false) return false;
  return Boolean(input?.isTTY && output?.isTTY && !env.CI && env.MAGPIE_NON_INTERACTIVE !== "1");
}

/** 品牌横幅：产品名 + 当前版本、一句话价值、作者、作者官网、项目官网、开源协议。 */
export function renderBrandBanner({ lang = "zh", version = "0.0.0", subtitle, styler = createStyler() } = {}) {
  const zh = lang === "zh";
  const s = styler;
  const tagline = subtitle ?? (zh ? BRAND.taglineZh : BRAND.taglineEn);
  const rule = s.dim("  " + "─".repeat(64));
  return [
    "",
    rule,
    `  ${s.bold(s.cyan(`${BRAND.name} v${version}`))}  ${s.dim("·")}  ${tagline}`,
    `  ${s.dim(zh ? "作者" : "Author")}  ${BRAND.author}  ${s.dim("·")}  ${BRAND.authorUrl}`,
    `  ${s.dim(zh ? "官网" : "Site")}  ${BRAND.siteUrl}  ${s.dim("·")}  ${s.dim("GitHub")}  ${BRAND.repoUrl}`,
    `  ${s.dim(zh ? "协议" : "License")}  ${zh ? BRAND.licenseZh : BRAND.license}`,
    rule,
  ];
}

/** 结果总结底部的统一署名与出口。 */
export function renderBrandFooter(lang = "zh", styler = createStyler()) {
  const zh = lang === "zh";
  const s = styler;
  return [
    "",
    s.dim("  " + "─".repeat(64)),
    `  ${s.dim(zh ? "作者" : "Author")} ${BRAND.author} ${s.dim("·")} ${BRAND.authorUrl}`,
    `  ${s.dim(zh ? "官网" : "Site")} ${BRAND.siteUrl}`,
    `  ${s.dim(zh ? "更新日志" : "Changelog")} ${BRAND.changelogUrl}`,
    `  ${s.dim(zh ? "路线图" : "Roadmap")} ${BRAND.roadmapUrl}`,
    `  ${s.dim(zh ? "教程 / FAQ" : "Tutorial / FAQ")} ${BRAND.tutorialUrl} ${s.dim("·")} ${BRAND.faqUrl}`,
    `  ${s.dim(zh ? "问题反馈" : "Issues")} ${BRAND.repoUrl}/issues ${s.dim("·")} ${BRAND.email}`,
    `  ${s.dim(zh ? "如果这个项目对你有帮助，欢迎到 GitHub 点个 Star。" : "If this project helps you, a GitHub star goes a long way.")}`,
    s.dim("  " + "─".repeat(64)),
  ];
}

/** 步骤标题：`[1/3] 选择要安装的插件` */
export function renderStepHeading(step, total, title, styler = createStyler()) {
  return `  ${styler.cyan(styler.bold(`[${step}/${total}]`))} ${styler.bold(title)}`;
}

/** 执行进度行：`✓ [1/2] magpie-nest v0.3.5 · 已安装` */
export function renderProgressLine(step, total, label, status, detail, styler = createStyler()) {
  const mark =
    status === "done" ? styler.green("✓") :
    status === "warn" ? styler.yellow("!") :
    status === "skip" || status === "skipped" ? styler.dim("-") :
    status === "failed" ? styler.red("✗") :
    styler.cyan("›");
  const tail = detail ? ` ${styler.dim("·")} ${detail}` : "";
  return `  ${mark} ${styler.dim(`[${step}/${total}]`)} ${label}${tail}`;
}

/** 零依赖行读取器：支持 TTY 交互与测试中的 PassThrough 流。 */
export function createLineReader(input = process.stdin, output = process.stdout) {
  const rl = readline.createInterface({ input, output, terminal: Boolean(input?.isTTY) });
  const queue = [];
  const waiters = [];
  let closed = false;

  rl.on("line", (line) => {
    const waiter = waiters.shift();
    if (waiter) waiter(line);
    else queue.push(line);
  });
  rl.on("close", () => {
    closed = true;
    while (waiters.length > 0) waiters.shift()(null);
  });
  rl.on("SIGINT", () => {
    closed = true;
    while (waiters.length > 0) waiters.shift()(null);
    rl.close();
  });

  return {
    ask(prompt) {
      if (prompt) output.write(prompt);
      if (queue.length > 0) return Promise.resolve(queue.shift());
      if (closed) return Promise.resolve(null);
      return new Promise((resolve) => waiters.push(resolve));
    },
    close() {
      if (!closed) {
        closed = true;
        try { rl.close(); } catch { /* ignore */ }
      }
    },
  };
}

export function parseYesNo(raw, fallback = false) {
  if (raw === null || raw === undefined) return fallback;
  const v = String(raw).trim().toLowerCase();
  if (!v) return fallback;
  if (["y", "yes", "1", "true", "是"].includes(v)) return true;
  if (["n", "no", "0", "false", "否"].includes(v)) return false;
  return fallback;
}

/**
 * 解析编号多选：支持 `1`、`1,2`、`1-2`、`a`/`all`、`d`/`default`、`q`/`quit`。
 * 返回 { indices, cancelled, invalid }，indices 为 0 基下标数组。
 */
export function parseSelection(raw, count, defaults = []) {
  const text = String(raw ?? "").trim().toLowerCase();
  const fallback = Array.from(new Set(defaults)).filter((i) => Number.isInteger(i) && i >= 0 && i < count);
  if (!text || text === "d" || text === "default") return { indices: fallback, cancelled: false, invalid: false };
  if (text === "q" || text === "quit" || text === "cancel") return { indices: [], cancelled: true, invalid: false };
  if (text === "a" || text === "all" || text === "*") {
    return { indices: Array.from({ length: count }, (_, i) => i), cancelled: false, invalid: false };
  }
  const picked = [];
  let invalid = false;
  for (const token of text.split(/[\s,，]+/).filter(Boolean)) {
    const range = /^(\d+)-(\d+)$/.exec(token);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      for (let n = lo; n <= hi; n++) {
        if (n >= 1 && n <= count && !picked.includes(n - 1)) picked.push(n - 1);
      }
      continue;
    }
    if (/^\d+$/.test(token)) {
      const n = Number(token);
      if (n >= 1 && n <= count && !picked.includes(n - 1)) picked.push(n - 1);
      else invalid = true;
      continue;
    }
    invalid = true;
  }
  if (picked.length === 0) return { indices: fallback, cancelled: false, invalid: true };
  picked.sort((a, b) => a - b);
  return { indices: picked, cancelled: false, invalid };
}

/** 统一的取消异常：由 main 捕获后打印提示并返回退出码 130（Ctrl+C / EOF）。 */
export class CancelledError extends Error {
  constructor(reason = "cancelled") {
    super(reason);
    this.name = "CancelledError";
  }
}

export async function askOrCancel(reader, prompt) {
  const answer = await reader.ask(prompt);
  if (answer === null) throw new CancelledError("eof");
  return answer;
}
