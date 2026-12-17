// 零依赖反混淆高危命令安全围栏（借鉴 freefall/src/freefall/safety/gate.py）。
//
// 职责：
//   1. normalizeForDeny：仅用于风控判定（不改写展示原文），还原 $IFS、续行符、引号拼字、
//      ANSI-C 引号与字母数字前反斜杠等常见 Shell 混淆绕过；
//   2. classifyCommandRisk：输出确定性的三级风险结论（critical / confirm / low），
//      覆盖 POSIX 与 Windows 高危破坏/提权/远程脚本直灌 Shell，同时通过命令位锚定与词边界
//      避免误伤自然语言文案或安全查询命令（如 `curl x | shasum`、`please format the report`）。

const MAX_INSPECT_CHARS = 16_384;

const SHELL_TOOL_RE =
  /(?:^|[_-])(?:bash|sh|zsh|shell|exec|execute|terminal|command|cmd|powershell|pwsh|run_terminal_command|run_command|run_shell_command|local_shell|computer)(?:$|[_-])/i;

const MUTATING_TOOL_RE =
  /(?:^|[_-])(?:write|edit|patch|delete|remove|move|rename|create|replace|registry|process|kill|uninstall)(?:$|[_-])/i;

const READONLY_TOOL_RE =
  /^(?:read|view|list|search|grep|glob|find|ls|cat|inspect|read_file|list_directory|get_file_info|hub_read_files|hub_fast_search|hub_code_outline)$/i;

// ── POSIX 高危硬阻断规则 ────────────────────────────────────────
const POSIX_SHELL_NAME = "(?:(?:ba|z|da|k|a|c|tc|mk|ya)?sh|fish)\\b";
const POSIX_FETCH = "\\b(?:curl|wget)\\b";
const POSIX_WRAP =
  "(?:env|command|exec|nohup|xargs|busybox|nice|setsid|time|stdbuf|timeout|sudo|doas|caffeinate|unbuffer)";
const POSIX_PIPE = "(?<!\\|)(?<!\\|\\s)\\|(?!\\|)&?";
const POSIX_TARGET =
  `[({]?\\s*(?:(?:[\\w./-]*/)?${POSIX_WRAP}\\b[^|;&()\\r\\n]*?\\s)?` +
  `(?:(?:[\\w./-]*/)?${POSIX_SHELL_NAME}|\\$\\{?SHELL\\b)`;

// 1) curl/wget 同行管道或输出进程替换进 Shell：
//    - 词边界避免误伤 `curl x | shasum`
//    - 禁止跨换行避免误伤多行 Markdown 说明
//    - 排除 `| |` 空管段避免误伤单行 Markdown 表格 `| curl | 8.4 | | bash |`
const RE_REMOTE_PIPE = new RegExp(
  `${POSIX_FETCH}(?:(?!${POSIX_FETCH}|\\|\\s*\\|)[^\\r\\n])*?(?:${POSIX_PIPE}|>\\()\\s*${POSIX_TARGET}`,
  "i",
);

// 2) Shell / eval / source 通过命令替换或进程替换执行 curl/wget：
//    `sh -c "$(curl x)"`, `bash <(exec curl x)`, `zsh =(wget -qO- x)`, `eval "`curl x`"`
const POSIX_STARTER = `(?:\\b${POSIX_SHELL_NAME}|\\beval\\b|\\bsource\\b|(?:^|(?<=[\\s;&|(]))\\.(?=\\s))`;
const RE_REMOTE_SUBST = new RegExp(
  `${POSIX_STARTER}[^;&|\\r\\n]{0,160}?(?:\\$\\(|<\\(|(?<![\\w\\]])=\\(|\`)[^)\`\\r\\n]{0,240}?${POSIX_FETCH}`,
  "i",
);

const POSIX_CRITICAL_RULES = [
  {
    id: "posix-rm-rf",
    re: /\brm\s+(?:-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r|--recursive\s+--force|--force\s+--recursive)\b/i,
    reason: "包含递归强制删除命令 (rm -rf)",
  },
  {
    id: "posix-sudo",
    re: /\b(?:sudo|doas)\b/i,
    reason: "包含提权执行命令 (sudo/doas)",
  },
  {
    id: "posix-mkfs-dd",
    re: /\bmkfs(?:\.[a-z0-9]+)?\b|\bdd\s+if=/i,
    reason: "包含底层磁盘格式化或原始写入命令 (mkfs / dd)",
  },
  {
    id: "posix-fork-bomb",
    re: /:\(\)\s*\{/,
    reason: "疑似 Fork 炸弹进程耗尽攻击",
  },
  {
    id: "posix-disk-sip",
    re: /\bdiskutil\s+erase|\bcsrutil\s+disable/i,
    reason: "包含磁盘擦除或系统完整性保护禁用命令",
  },
  {
    id: "posix-chmod-root",
    re: /\bchmod\s+(?:-R\s+)?(?:777|a\+rwx)\s+\/(?:\s|$)/i,
    reason: "包含根目录全开放权限高危变更",
  },
];

// ── Windows 命令位高危规则（严格锚定命令起始位，避免误伤普通英文句子） ──
const WIN_CMD_PREFIX =
  "(?:^|[;&|({'\\r\\n\"]|\\b(?:cmd|powershell|pwsh)(?:\\.exe)?\\s+(?:[/-]\\w+\\s+)*)\\s*@?(?:(?:[a-z]:)?[\\\\/\\w.-]*[\\\\/])?";

const WINDOWS_CRITICAL_RULES = [
  {
    id: "win-destructive-cmd",
    re: new RegExp(
      `${WIN_CMD_PREFIX}(?:del|erase|rd|rmdir|deltree|diskpart|shutdown|taskkill|bcdedit|cipher\\s+/w|remove-item|clear-disk|initialize-disk|format-volume|remove-partition|remove-volume|stop-computer|restart-computer|stop-process)(?:\\.exe)?(?=[\\s/;"']|$)`,
      "im",
    ),
    reason: "包含 Windows 高危删除、磁盘、进程或关机命令",
  },
  {
    id: "win-format-drive",
    re: new RegExp(`${WIN_CMD_PREFIX}format(?:\\.com|\\.exe)?\\s+(?:[a-z]:|/)`, "im"),
    reason: "包含 Windows 磁盘格式化命令 (format)",
  },
  {
    id: "win-sc-delete",
    re: new RegExp(`${WIN_CMD_PREFIX}sc(?:\\.exe)?\\s+delete\\b`, "im"),
    reason: "包含删除 Windows 系统服务命令 (sc delete)",
  },
  {
    id: "win-reg-danger",
    re: new RegExp(`${WIN_CMD_PREFIX}reg(?:\\.exe)?\\s+(?:delete|import|restore)\\b`, "im"),
    reason: "包含修改或删除 Windows 注册表命令 (reg delete/import/restore)",
  },
  {
    id: "win-vssadmin-delete",
    re: new RegExp(`${WIN_CMD_PREFIX}vssadmin(?:\\.exe)?\\s+delete\\b`, "im"),
    reason: "包含删除系统卷影副本命令 (vssadmin delete)",
  },
  {
    id: "win-ps-encoded",
    re: new RegExp(
      `${WIN_CMD_PREFIX}(?:powershell|pwsh)(?:\\.exe)?\\s+(?:-[a-z0-9]+(?:\\s+[^-;&|\\r\\n\\s]+)?\\s+)*-e(?:nc(?:odedcommand)?)?\\s`,
      "im",
    ),
    reason: "包含 Base64 编码的 PowerShell 命令 (-EncodedCommand)",
  },
  {
    id: "win-iex",
    re: new RegExp(`${WIN_CMD_PREFIX}(?:invoke-expression|iex)(?:\\.exe)?(?=[\\s/;"']|$)`, "im"),
    reason: "包含动态脚本执行命令 (Invoke-Expression / iex)",
  },
];

// ── 中危复核规则（confirm） ─────────────────────────────────────
const CONFIRM_RULES = [
  {
    id: "git-destructive",
    re: /\bgit\s+(?:push\s+(?:--force\b|-f\b|--force-with-lease\b)|reset\s+--hard\b|clean\s+-[a-z]*f|branch\s+-D\b)/i,
    reason: "包含不可逆 Git 历史或工作区变更（force push / reset --hard / clean -f）",
  },
  {
    id: "sql-destructive",
    re: /\b(?:drop\s+(?:table|database|schema)|truncate\s+table)\b/i,
    reason: "包含破坏性数据库结构或清表语句 (DROP / TRUNCATE)",
  },
];

const SENSITIVE_PATH_RE =
  /(?:^|[\s"'/\\=:])(?:\.env(?:\.[a-z0-9_-]+)?|\.ssh[/\\][^/\s"']*|id_rsa(?:\.pub)?|id_ed25519(?:\.pub)?|credentials\.json|\.npmrc|\.pypirc|\.netrc|\.aws[/\\]credentials|secrets?\.(?:json|ya?ml|toml))(?=$|[\s"'/\\:])/i;

/**
 * 反混淆规范化（仅用于风控检查，不改动原展示文本）。
 * @param {string} text
 * @param {{ stripBackslash?: boolean }} [opts]
 */
export function normalizeForDeny(text, { stripBackslash = true } = {}) {
  let out = String(text ?? "").slice(0, MAX_INSPECT_CHARS);
  // 剔除零宽字符与空字节，防止不可见字符拆分关键字
  out = out.replace(/[\u0000\u200B-\u200D\uFEFF]/g, "");
  // 展开 Shell $IFS / ${IFS}
  out = out.replace(/\$\{IFS\}|\$IFS/g, " ");
  // 拼接行尾反斜杠续行
  out = out.replace(/\\\r?\n/g, " ");
  // 展开引号拼字与 ANSI-C 引号：ba''sh、b"a"sh、'sh'、$'curl'（最多 3 轮处理相邻空引号）
  for (let i = 0; i < 3; i++) {
    const prev = out;
    out = out.replace(/\$'([\w./-]*)'/g, "$1");
    out = out.replace(/(['"])([\w./-]*)\1/g, "$2");
    if (out === prev) break;
  }
  if (stripBackslash) {
    // 剥离字母或数字前的转义反斜杠：s\udo -> sudo
    out = out.replace(/\\(?=[A-Za-z0-9])/g, "");
  }
  return out;
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function parseArguments(args) {
  if (isPlainObject(args)) return { obj: args, rawText: "" };
  if (typeof args !== "string") return { obj: null, rawText: "" };
  const trimmed = args.trim();
  if (!trimmed) return { obj: null, rawText: "" };
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (isPlainObject(parsed)) return { obj: parsed, rawText: trimmed };
    } catch { /* 按纯文本处理 */ }
  }
  return { obj: null, rawText: trimmed };
}

function collectFields(obj) {
  const commands = [];
  const paths = [];
  if (!isPlainObject(obj)) return { commands, paths };

  const cmdKeys = new Set([
    "command",
    "cmd",
    "script",
    "code",
    "shell",
    "commandline",
    "command_line",
    "powershell",
  ]);
  const pathKeys = new Set([
    "path",
    "file",
    "file_path",
    "filepath",
    "target",
    "filename",
    "destination",
    "dest",
    "source",
    "src",
    "cwd",
  ]);

  const walk = (node, depth = 0) => {
    if (depth > 3 || !node) return;
    if (Array.isArray(node)) {
      for (const item of node.slice(0, 16)) walk(item, depth + 1);
      return;
    }
    if (!isPlainObject(node)) return;
    for (const [k, v] of Object.entries(node)) {
      const kl = k.toLowerCase();
      if (typeof v === "string" && v.trim()) {
        if (cmdKeys.has(kl)) commands.push(v);
        else if (pathKeys.has(kl)) paths.push(v);
      } else if (Array.isArray(v) && kl === "commands") {
        for (const item of v.slice(0, 16)) {
          if (typeof item === "string" && item.trim()) commands.push(item);
          else walk(item, depth + 1);
        }
      } else if (isPlainObject(v)) {
        walk(v, depth + 1);
      }
    }
  };
  walk(obj);
  return { commands, paths };
}

function hasObfuscationMarker(raw) {
  return (
    /\$\{IFS\}|\$IFS/.test(raw) ||
    /\\\r?\n/.test(raw) ||
    /[\u0000\u200B-\u200D\uFEFF]/.test(raw) ||
    /(?:[A-Za-z0-9]['"]{2}[A-Za-z0-9]|['"][A-Za-z0-9./-]+['"][A-Za-z0-9]|[A-Za-z0-9]['"][A-Za-z0-9./-]+['"]|\$'[A-Za-z0-9./-]+')/.test(raw) ||
    /(?:^|[\s;&|(])[A-Za-z]{1,4}\\[A-Za-z]{1,12}/.test(raw)
  );
}

/**
 * 评估单次工具调用/审批卡的命令安全风险。
 *
 * @param {string} toolName
 * @param {string|object} args
 * @param {{ platform?: "all"|"win32"|"posix", guardMode?: "enforce"|"warn"|"off", reason?: string }} [opts]
 */
export function classifyCommandRisk(toolName = "", args = "", opts = {}) {
  const guardMode = opts.guardMode === "off" || opts.guardMode === "warn" ? opts.guardMode : "enforce";
  if (guardMode === "off") {
    return {
      level: "low",
      rules: [],
      reasons: [],
      normalizedSnippet: "",
      obfuscated: false,
      allowAlwaysBlocked: false,
      guardMode: "off",
    };
  }

  const platform = opts.platform || "all";
  const checkWindows = platform === "all" || platform === "win32";
  const tool = String(toolName || "").trim();
  const isShellTool = SHELL_TOOL_RE.test(tool);
  const isMutatingTool = !isShellTool && MUTATING_TOOL_RE.test(tool);
  const isReadonlyTool = READONLY_TOOL_RE.test(tool);

  const { obj, rawText } = parseArguments(args);
  const { commands, paths } = collectFields(obj);

  // 仅对显式命令字段或 Shell/未知工具的原始参数运行 Shell 危险规则，避免误伤写文档的正文 content
  const commandSamples = [...commands];
  if (commandSamples.length === 0) {
    if (rawText && !obj) {
      if (isShellTool || !tool || (!isReadonlyTool && !isMutatingTool)) {
        commandSamples.push(rawText);
      }
    } else if (isShellTool && typeof obj?.input === "string" && obj.input.trim()) {
      commandSamples.push(obj.input);
    }
  }

  const criticalRules = [];
  const criticalReasons = [];
  const confirmRules = [];
  const confirmReasons = [];
  let obfuscated = false;
  let normalizedSnippet = "";

  const pushUnique = (ids, msgs, id, msg) => {
    if (!ids.includes(id)) {
      ids.push(id);
      msgs.push(msg);
    }
  };

  for (const sample of commandSamples) {
    const raw = String(sample).slice(0, MAX_INSPECT_CHARS);
    const keepSlash = normalizeForDeny(raw, { stripBackslash: false });
    const stripped = normalizeForDeny(raw, { stripBackslash: true });
    const sampleObfuscated = hasObfuscationMarker(raw);
    if (sampleObfuscated) obfuscated = true;

    const candidates = keepSlash === stripped ? [keepSlash] : [keepSlash, stripped];
    let hitCriticalOnSample = false;

    for (const text of candidates) {
      for (const rule of POSIX_CRITICAL_RULES) {
        if (rule.re.test(text)) {
          pushUnique(criticalRules, criticalReasons, rule.id, rule.reason);
          hitCriticalOnSample = true;
        }
      }
      if (RE_REMOTE_PIPE.test(text) || RE_REMOTE_SUBST.test(text)) {
        pushUnique(
          criticalRules,
          criticalReasons,
          "posix-remote-script",
          "疑似从网络下载脚本并直接交由 Shell 执行",
        );
        hitCriticalOnSample = true;
      }
      if (checkWindows) {
        for (const rule of WINDOWS_CRITICAL_RULES) {
          if (rule.re.test(text)) {
            pushUnique(criticalRules, criticalReasons, rule.id, rule.reason);
            hitCriticalOnSample = true;
          }
        }
      }
    }

    if (hitCriticalOnSample && !normalizedSnippet) {
      normalizedSnippet = (sampleObfuscated ? stripped : keepSlash).replace(/\s+/g, " ").trim().slice(0, 200);
    }

    // 中危检查（confirm）
    for (const text of candidates) {
      for (const rule of CONFIRM_RULES) {
        if (rule.re.test(text)) {
          pushUnique(confirmRules, confirmReasons, rule.id, rule.reason);
        }
      }
    }
    if (SENSITIVE_PATH_RE.test(keepSlash)) {
      pushUnique(confirmRules, confirmReasons, "sensitive-path", "命令涉及敏感凭证或环境密钥文件");
    }
    if (/[\r\n]/.test(raw.trim())) {
      pushUnique(confirmRules, confirmReasons, "multiline-command", "包含多行复合命令，请逐行核对");
    }
    if (!normalizedSnippet && confirmRules.length > 0) {
      normalizedSnippet = keepSlash.replace(/\s+/g, " ").trim().slice(0, 200);
    }
  }

  // 非 Shell 工具的路径敏感度与写入复核
  for (const p of paths) {
    if (SENSITIVE_PATH_RE.test(p)) {
      pushUnique(confirmRules, confirmReasons, "sensitive-path", "操作目标涉及敏感凭证或环境密钥文件");
      if (!normalizedSnippet) normalizedSnippet = p.slice(0, 200);
    }
  }
  if (isMutatingTool && criticalRules.length === 0 && confirmRules.length === 0) {
    pushUnique(confirmRules, confirmReasons, "mutating-tool", "涉及文件修改或系统写入操作");
  }

  if (criticalRules.length > 0) {
    return {
      level: "critical",
      rules: criticalRules,
      reasons: criticalReasons,
      normalizedSnippet,
      obfuscated,
      allowAlwaysBlocked: guardMode === "enforce",
      guardMode,
    };
  }

  if (confirmRules.length > 0) {
    return {
      level: "confirm",
      rules: confirmRules,
      reasons: confirmReasons,
      normalizedSnippet,
      obfuscated,
      allowAlwaysBlocked: false,
      guardMode,
    };
  }

  return {
    level: "low",
    rules: [],
    reasons: [],
    normalizedSnippet: "",
    obfuscated,
    allowAlwaysBlocked: false,
    guardMode,
  };
}
