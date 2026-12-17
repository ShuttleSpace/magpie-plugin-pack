# 鹊楼 HUD v9 七大参考仓全景对标与架构萃取报告

> 生成日期：2026-12-16  
> 调研范围：`E:\project\maple\tmp` 全量工作区参考仓（在 v8 三仓基础上，补齐剩余 4 个核心参考仓深度源码阅读，并对前 3 仓尚未落地的深层机制做二轮补读）  
> 基线对照：`plugins/magpie-hud`（v0.3.5 + v8 Phase 1–3）  
> 约束红线：遵循 `.agents/rules/never.md`——**零新增 npm/Cargo 依赖**，只萃取纯算法、协议契约、状态机与架构范式。

---

## 一、工作区参考仓全盘梳理与纳入边界

| 参考仓库 | 路径 | 角色定位 | 调研阶段 | v9 萃取价值 |
|---|---|---|---|---|
| **`dsh-mnemon`** | `tmp/dsh-mnemon` | DSH 可组合分层记忆与自进化技能插件 | **v9 新增补读** | 极高：纯 JS 中英 BM25 召回、提交回执校验、滑动窗口预算器、轨迹复盘回测 |
| **`dsh-our-free-model`** | `tmp/dsh-our-free-model` | 零依赖免配免费车道、省 Token 与签名热升级插件 | **v9 新增补读** | 极高：Ed25519 清单验签 + 原子回滚升级、Fail-open 实测省 Token、降级链交集能力、静默断流检测 |
| **`orca`** | `tmp/orca` | 多 Agent 编排 IDE（桌面/Web/移动端/远程） | **v9 新增补读** | 高：休眠免疫 `stall`/`hang` 分级看门狗、分工作区三档通知静默、统一状态点契约、环境体检 |
| **`freefall`** | `tmp/freefall` | 语音+屏幕流式桌面执行伴侣（开源 Skydive 替代） | **v9 新增补读** | 高：反混淆 4 层命令安全围栏（POSIX + Windows）、Fail-closed 隐私帧守卫、双速决策分流、Esc×2 急停 |
| **`Coopanion`** | `tmp/Coopanion` | Cortico 跨端语音桌宠与世界引擎 | v8 基础 + **v9 补读** | 高（补读）：`MouseLease` 穿透租约、`renderer-gone` 崩溃观测、`input-shape` 异形点击区、宠物皮肤包导入 |
| **`agent-hud-open`** | `tmp/agent-hud-open` | 原生刘海/悬浮 AI Agent HUD | v8 基础 + **v9 补读** | 高（补读）：`Presentation` 单一持久化所有者 + MCP 内存草案/编辑锁隔离 + 字段误读诊断 |
| **`dsh-pet`** | `tmp/dsh-pet` | DSH 互动桌宠与开放扩展协议 | v8 基础 + **v9 补读** | 中高（补读）：双半侧 `CORDIS-API` 扩展注册表契约、三段式睡觉动画接力（`start→loop→end`） |
| `chatgpt2api` / `wechat-download-api` | `tmp/chatgpt2api`、`tmp/wechat-download-api` | 逆向网关代理 / 公众号下载服务 | 已核对定位，**明确不纳入** | 与 `magpie-hud` 桌面观测/伴侣定位无关，且逆向接口违背本地诚实透明原则 |

---

## 二、四大新增参考仓源码深度拆解

### 2.1 `dsh-mnemon`：分层记忆、零依赖 BM25 与预算治理

1. **纯 JS 中英混合 BM25 召回与 WeakMap 倒排索引**（`src/host/bm25-recall.ts:7-71`）
   * **分词设计**：通过 Unicode 属性正则 `HAN_SEGMENTS = /(\p{Script=Han}+)/u` 与 `WORD_TOKENS = /[\p{L}\p{N}]+(?:[-_:.][\p{L}\p{N}]+)*/gu` 同时处理中文与代码标识符（保留 `-_:.` 连接的符号如 `mode-bar.mjs`、`v8-phase3`），再剔除中英寒暄停用词（`FILLER`：`继续 / 请问 / 帮我 / please / help` 等）。
   * **零开销缓存**：用 `WeakMap<Candidate, readonly string[]>` 与 `WeakMap<readonly Candidate[], CorpusIndex>` 缓存词条与倒排表，输入数组不变时 0 重建、对象释放即自动 GC，且严格限制单次召回上限（`MAX_RECALL_ITEMS = 5`、`MAX_RECALL_CHARACTERS = 1_600`）。
   * **对 `magpie-hud` 的直接映射**：零依赖复制到 `lib/memory/bm25.mjs`，即可让小鹊在 **便签（`pet-notes.json`）+ 待办（`todos.json`）+ 对话历史（`pet-chat.json`）+ 会话标题** 间实现毫秒级中英相关性召回，告别 `String.includes()` 漏检。

2. **严格提交回执校验（Committed Mutation Receipt）**（`src/host/receipts.ts:1-54`）
   * 明确区分 `COMMITTED_MUTATION_STATES`（`stored / updated / deleted / committed`）与 `UNCOMMITTED_MUTATION_STATES`（`accepted / queued / pending / partial / skipped`），防止把“已入队”误报为“已落盘生效”。
   * **对 `magpie-hud` 的映射**：统一小鹊聊天动作回执与记忆写入回执结构，在气泡/聊天记录下显示可点击的“本轮引用/写入溯源标签”。

3. **全局滑动窗口预算器（`IdleReviewBudget`）**（`src/host/idle-review-budget.ts:21-131`）
   * 单文件 132 行纯逻辑，同时约束 `maxConcurrent`（并发上限）、`globalMaxPerHour`（小时限额）、`globalMaxPerDay`（日限额），提供 `tryAcquire()`（含 `release` 记账与 `cancel` 撤销记账）及 `nextAvailableAt` 冷却预报。
   * **对 `magpie-hud` 的映射**：用于治理小鹊主动闲聊、后台情报探测、本地 LLM 摘要等周期性任务，杜绝多事件并发打爆本机 CPU 或外部 API 限流。

4. **轨迹复盘 → 草案生成 → 回测打分 → 人工/安全采纳**（`src/host/skill-evolution.ts:52-130`）
   * 失败 3 次自动熔断（`MAX_CONSECUTIVE_FAILURES = 3`）、并发上限 2、强制 `AbortSignal` 与 15 分钟截止线，且默认仅产出可审阅草案、由用户决定是否采纳。

---

### 2.2 `dsh-our-free-model`：可信原子升级、实测省 Token 与诚实降级链

1. **Ed25519 固定公钥验签 + 原子替换回滚升级器**（`src/updater.js:1-160`）
   * **完整安全流水线**：`download → verify(Ed25519 + per-file SHA-256) → stage → backup → atomic rename (<file>.new) → verify readback → reload`。
   * **防伪造关键点**：SHA-256 校验值随清单传输，若不验清单签名，攻击者可一并篡改清单与哈希；`updater.js:80-135` 使用 Node 内置 `node:crypto` 的 Ed25519 固定 SPKI 公钥 + 确定性键序序列化 `stableStringify()`（第 91 行），**零第三方依赖**即可封死中间人/镜像篡改风险；同时应对 Windows 索引器导致的瞬时 `EPERM` 重试，以及 `Symbol.for` 跨热重载全局事务锁（第 155–160 行）。
   * **对 `magpie-hud` 的映射**：升级 `lib/lifecycle.mjs` 与 `lib/desktop.mjs` 的清单/二进制更新验证流程，补齐签名验证与失败自动回滚。

2. **Fail-Open 测量哲学（Measurement over Claim）**（`src/token-saver/index.js:18-22,105-128`）
   * 每个优化器独立开关且异常必 fail-open（绝不因优化器报错拖死主请求）；统计累加器显式区分“跑了 400 次省 0 字节”和“跑了 0 次”（`calls` 计数），所有看板数字均为实测值而非估算口号。

3. **虚拟路由降级链与“能力交集”诚实原则**（`src/combos.js:16-38,106-130`）
   * 链式策略覆盖 `fallback / round-robin / smart / usage / pace`，启动前做 DFS 环检测防止自引用死循环；向外声明上下文窗口与视觉能力时取所有成员的**交集**而非并集。
   * **对 `magpie-hud` 的映射**：在 HUD「额度与重置」智能推荐（`lib/usage/recommendations.mjs`）中，推荐备用渠道时严格对齐目标能力交集（如需要长上下文/高剩余），不再盲推低配模型。

4. **推理静默断流与输出截断识别**（`src/recovery.js:24-44,65-82`）
   * 区分“只有 `reasoning` 无正文却收到 `stop` 的空停”与“触及 `length` 上限被腰斩的半截回答”。这为 `magpie-hud` 会话真值折叠器（`lib/truth/`）提供了新的异常态识别维度。

---

### 2.3 `orca`：休眠免疫看门狗、分级静默与多端状态协议

1. **分级卡顿看门狗与系统休眠排除**（`src/main/hang-watchdog/hang-stall-tier.ts:15-61`）
   * 严格区分 `stall`（短暂阻塞）与 `hang`（超过阈值升级，且 `recoveredTier` 保证已升级的 hang 不会被降级掩盖）；最关键的是 `suspendedSince(power, startedAt)`（第 45 行）：若静默区间内存在系统 `suspend` 电源回执，则判定为**机器休眠而非进程假死**，彻底消除合盖唤醒后的误报。
   * **对 `magpie-hud` 的映射**：`desktop-rust` 主事件循环与 Node `pageservice` 心跳监控引入单调时钟 vs 墙钟跳变检测（识别系统休眠），避免唤醒瞬间误判所有在线会话为 stale 或误拉起冗余重载。

2. **按工作区/Agent 三档通知静默开关**（`src/shared/bot-notifications.ts:7-25`）
   * 将 Agent 需要人类关注的事件精准切分为 3 个独立布尔开关：`needsPermission`（需审批/提问）、`taskComplete`（正常完成）、`couldNotFinish`（异常失败），允许对特定工作区或噪声 Agent 单独静音而不影响全局告警。
   * **对 `magpie-hud` 的映射**：扩展 `settings.notifications` 与 HUD 右键 Agent 菜单，支持对单个 Agent 一键静音“完成提示”但保留“高危审批”。

3. **宿主单一派生的状态点契约**（`src/shared/agent-dot-state.ts:1-5`）
   * 所有前端界面（HUD 条、小鹊、完整指挥台）共享同一份由后端派生的 `AgentDotState` 枚举，杜绝不同视图对同一会话出现“HUD 显示工作中、桌宠显示待机”的口径分叉。

---

### 2.4 `freefall`：反混淆命令安全围栏与 Fail-Closed 隐私守护

1. **四层命令安全围栏与反混淆器**（`src/freefall/safety/gate.py:1-160`）
   * **反混淆规范化（`normalize_for_deny`，第 148–158 行）**：仅用于风控检查（不改动原始显示文本），先还原 Shell 常见绕过手法——将 `$IFS`/`${IFS}` 还原为空格、拼接 `\\\n` 续行、拆解引号拼字（如 `ba''sh`、`'cu'rl`、`$'sh'`）、剥离字母前反斜杠（`s\udo`）。
   * **跨平台硬拒绝正则**：
     * POSIX（`DENY_TEXT`，第 96–124 行）：精准识别 `rm -rf`、`sudo`、`mkfs`、`dd if=`、Fork 炸弹、`diskutil erase`，以及所有变体的网络脚本直灌 Shell（`curl ... | env -i sh`、`bash <(curl ...)`、`sh -c "$(wget ...)"`），同时避免误伤普通文档里的 `curl | shasum` 或 Markdown 表格。
     * Windows（`WINDOWS_DENY_TEXT`，第 127–142 行）：覆盖命令位上的 `del/rd/diskpart/shutdown/taskkill/bcdedit/format/sc delete/reg delete/vssadmin delete/Remove-Item/iex` 与 `powershell -enc`，且仅匹配命令起始位（不误伤自然语言句子如 `"please format the report"`）。
   * **对 `magpie-hud` 的映射**：纯 JS 移植为 `lib/safety/command-risk.mjs`（~160 行，零依赖），在审批卡入队时即时标注 `riskLevel: "critical" | "confirm" | "low"` 与命中的风险解释，高危审批在 HUD 与小鹊上强制红框警示并禁用“一键永远允许”。

2. **Fail-Closed 隐私守卫与双按 Esc 急停**（`src/freefall/privacy.py:69-120`、`README.md:74,87`）
   * 隐私守卫在尺寸未知或越界时默认拒绝放行（Fail-closed）；用户连续按两次 `Esc` 立即终止所有自动操作与语音采集，给用户绝对控制感。

---

## 三、前三仓 v9 二轮深挖补遗

| 仓库 | v9 新挖掘源码 | 核心机制 | 对 `magpie-hud` 的增量价值 |
|---|---|---|---|
| **`Coopanion`** | `packages/cortico-world-desktop-pet/host/mouse-lease.cjs:1-78` | **`MouseLease` 穿透租约**：前端请求接管鼠标仅获 `leaseMs=1500ms` 租约，需持续续租；页面停止上报自动归还穿透；`lock(true)`（托盘穿透锁）永远优先于页面请求；每 `reassertMs=2000ms` 重申一次窗口状态防 OS 重置 | 彻底根治透明桌宠窗口偶发“卡住鼠标、无法点穿透底层窗口”的顽疾 |
| **`Coopanion`** | `host/renderer-gone.cjs:1-25` | 监听渲染进程异常退出并按平台格式化退出码（Windows 16 进制 `0x80000003`）且标注是否“首屏尚未加载完成” | 给 `desktop-rust` WebView2 增加崩溃可观测性与自动重建退避 |
| **`agent-hud-open`** | `src/crates/hud/src/presentation.rs:1-120` & `app_rules.rs:1-130` | **单一持久化所有者 + MCP 内存草案隔离**：Agent 通过 MCP 提议修改 HUD 外观/布局时，仅写入内存态 `draft` 预览，**无法未经用户确认覆盖磁盘上的 `saved` 设置**；并对每个不合法字段输出人类可读的 `misreadings` 诊断 | 升级 `magpie-hud` 的 `update_hud_settings` MCP 工具，防止 Agent 误改用户桌面配置 |
| **`dsh-pet`** | `CORDIS-API.md:1-43` & `MAKE-YOUR-OWN-PET.md:22-29` | **只读观测与注册表分离**（`voice`/`speech`/`memory` 可插拔注册）+ **睡觉三段式接力**（`start → loop → end` 共用地面线与首尾帧对齐） | 为小鹊睡觉动画补齐入睡/醒来过渡，并为第三方声明式皮肤包定好隔离边界 |

---

## 四、七大参考仓 × `magpie-hud` 能力对标矩阵

| 能力维度 | `dsh-mnemon` | `dsh-our-free-model` | `orca` | `freefall` | `Coopanion` | `agent-hud-open` | `dsh-pet` | `magpie-hud` v8 现状 | **v9 目标态** |
|---|---|---|---|---|---|---|---|---|---|
| **HUD 双形态与极简遥测** | — | — | 侧栏状态点 | 菜单栏伴侣 | 桌宠为主 | 标杆（Notch/Std） | — | 已收敛双形态+微环 | 清除死代码+MCP 草案隔离 |
| **原生外壳防卡死与穿透** | — | — | `stall`/`hang`+休眠排除 | Esc×2 急停 | `MouseLease`+崩溃观测 | 多屏 Presence | Electron 伴侣 | 静态穿透+Windows 热键 | `MouseLease`+休眠免疫+跨端热键降级 |
| **审批安全围栏** | 写审批 | 信任围栏 | 权限阻塞态 | **4 层反混淆围栏** | — | 审批收尾礼仪 | — | 原样透传无风险分级 | **POSIX+Win 反混淆高危标红** |
| **本地记忆与检索** | **三层+中英 BM25+回执** | — | Vault 搜索 | — | 记忆提示 | — | `memory.register` | 40 条扁平数组+子串搜 | **中英 BM25 跨源召回+回合回执** |
| **升级与运维自愈** | 自动备份 | **Ed25519 签名+原子回滚** | Environment Doctor | `doctor --ping` | — | — | — | 无验签+9 维体检 | **Ed25519 验签回滚+13 维体检** |
| **后台预算与通知治理** | **滑动窗口预算器** | 429 断路器 | **3 档分工作区静默** | 双速决策分流 | — | — | 睡觉勿扰 | 全局静音+各管各定时器 | **统一滑动预算+分 Agent 3 档静默** |
| **桌宠灵动与开放皮肤** | — | — | Bot 吉祥物 | 屏幕光标伴侣 | `balancedWidth`+皮肤包 | 8 态导演 | 物理引擎+三段睡觉 | 物理+8 态+6 内置皮肤 | **声明式白名单 SVG 皮肤包+三段睡觉** |

---

## 五、明确不借鉴清单（防过度设计与违背红线）

1. **不引入 Electron / Tauri 多 WebView 重壳**（`orca` / `Coopanion` / `agent-hud-open`）：`magpie-hud` 保持 `tao + wry` 单二进制轻量路线与 `< 1 MB` npm 轻量包体。
2. **不引入原生 FFI / C++ 依赖**（如 `koffi`、`sherpa-onnx-node`、SQLite 原生扩展）：严格守住 `.agents/rules/never.md` 零新增依赖红线，BM25、Ed25519、反混淆围栏全部用纯 JS + Node 内置 `node:crypto` 实现。
3. **不做屏幕自动点击/接管键鼠执行器**（`freefall` Executor）：`magpie-hud` 的核心定位是“诚实的 AI Agent 观察台、快捷指挥与陪伴桌宠”，不越界做 OS 级 GUI 自动点击木马式执行器，仅借鉴其**安全围栏、隐私守卫与急停交互**。
4. **不内置第三方免费模型转发代理/账号池**（`dsh-our-free-model` 业务层）：该职责属于上游网关（`magpie` / `magpie-nest`），`magpie-hud` 仅消费诚实遥测并借鉴其**签名升级、Fail-open 实测与能力交集推荐算法**。
