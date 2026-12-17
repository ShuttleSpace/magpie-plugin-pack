# 鹊楼 HUD & 小鹊桌宠 v9 架构演进总规划（Master Plan）

> 规划日期：2026-12-16  
> 前置审计：`docs/magpie-hud-v9-code-audit.md`  
> 前置对标：`docs/magpie-hud-v9-reference-benchmark.md`  
> 目标工程：`E:\project\maple\magpie-plugin-pack\plugins\magpie-hud`（基于 v0.3.5 / v8 现状演进）  
> **不可逾越的工程红线（`.agents/rules/never.md`）**：
> 1. **零新增依赖**：不安装/升级依赖，严禁修改 `package-lock.json` 与 `desktop-rust/Cargo.lock`；
> 2. **入口契约冻结**：`plugins/magpie-hud/index.mjs` 仅导出 `MagpieHudPlugin`；
> 3. **受保护资产不动**：不触碰 `.env`、`LICENSE`、预编译 `*.exe` / `*.dll` 与 `corpus/*.log`；
> 4. **全量门禁零妥协**：`npm test` + `npm run check`（`honesty.mjs` / `packaging.mjs`）+ `cargo test --release` 全部通过，且新增模块均附带独立契约测试。

---

## 一、v9 核心演进定位

如果说 v8 完成了“**语音可用、HUD 极简双形态、桌宠物理与全能伴侣**”的功能跃迁，那么 **v9 的主题是「模块化瘦身、确定性安全、原生级可靠与本地记忆闭环」**：

1. **去单体化与契约零漂移**：拆解 4 个 1,500–2,800 行巨型文件、清理 v8 残留死代码与 `DEP0190` 警告、同步 10 个 MCP 工具清单并引入“草案预览 vs 确认落盘”保护。
2. **审批确定性安全围栏 + 密码学可信升级**：在审批卡引入反混淆高危命令分级拦截，在升级器引入纯内置 `node:crypto` Ed25519 验签与原子事务回滚，Doctor 体检扩充至 13 维。
3. **Rust 桌面外壳零卡死与跨端诚实平权**：落地 `MouseLease` 穿透租约、休眠免疫看门狗、渲染进程崩溃观测、Esc×2 语音/动作急停，以及非 Windows 平台的诚实能力回报与热键补齐。
4. **小鹊本地中英 BM25 分层记忆与预算治理**：把便签、待办、聊天与会话标题纳入零依赖 BM25 召回与可解释回合回执，并由统一滑动窗口预算器与分 Agent 三档静默开关守护系统资源与注意力。
5. **声明式安全皮肤包与三段式状态动效**：开放白名单 SVG 宠物皮肤包协议，升级三段式入睡/循环/醒来过渡动效。

---

## 二、五大核心技术支柱详细设计

### Pillar 1：代码瘦身、契约统一与 MCP 草案隔离

#### 1.1 巨型文件模块化拆分目标（不改变外部路由与行为）

| 目标单体 | 当前行数 | 拆分方案与新模块边界 | 拆分后主入口目标 |
|---|---:|---|---:|
| `webapp/pet/pet.mjs` | 2,821 | 拆分为：`pet/state.mjs`（状态与快照）、`pet/flight.mjs`（物理抛掷与巡航循环）、`pet/card-hud.mjs`（管家与遥测 Tab）、`pet/card-chat.mjs`（对话与语音波形 Tab）、`pet/card-todos.mjs`、`pet/card-notes.mjs`、`pet/context-menu.mjs`；`pet.mjs` 仅留装配与调度 | ≤ 650 行 |
| `lib/pageservice.mjs` | 1,754 | 拆分为：`lib/routes/security.mjs`（Host/Origin/CSP/ETag）、`lib/routes/state-api.mjs`（state/quotas/tokens/sessions/channel）、`lib/routes/pet-api.mjs`（todos/notes/pet-chat/voice）、`lib/routes/lifecycle-api.mjs`（desktop/lifecycle/intel）；`pageservice.mjs` 仅留服务组装与静态白名单 | ≤ 550 行 |
| `webapp/app/view-settings.mjs` | 1,974 | 拆分为：`app/settings-hud.mjs`、`app/settings-channels.mjs`、`app/settings-pet-voice.mjs`、`app/settings-lifecycle.mjs`；主文件仅做标签装配 | ≤ 450 行 |
| `desktop-rust/src/main.rs` | 1,516 | 拆分为：`ipc.rs`（协议解析与白名单校验）、`hud_window.rs`（HUD 定位/吸附/自检）、`pet_window.rs`（桌宠几何与拖拽监控）、`mouse_lease.rs`；`main.rs` 仅留事件主循环 | ≤ 550 行 |

> 注：同步更新 `lib/pageservice.mjs` 的 `FILES` 静态白名单，确保所有新拆分前端子模块均在白名单中并通过 `test/webapp-assets.test.mjs` 与 `packaging.mjs` 语法全检。

#### 1.2 死代码清理与契约校准
* **CSS 瘦身**：清理 `webapp/hud.css` 中约 280 行废弃 `.orb-*` / `.dock-*` 规则与 `webapp/app.css:619-620` 残留预览类；评估 `mode-orb.mjs` / `mode-dock.mjs` 兼容壳的保留期（若测试无直接 import，则从 `FILES` 白名单移除）。
* **MCP 工具契约对齐**：更新 `package.json`（`description` 与 `magpie.summary`）及 `lib/tools.mjs:1` 注释，准确声明全部 **10 个 MCP 工具**；将 `lib/tools.mjs:130` 的 `opacity` 下限对齐至 `0.25`。
* **MCP 内存草案隔离（借鉴 `agent-hud-open/presentation.rs` + `app_rules.rs`）**：
  * `update_hud_settings` 新增可选参数 `draft?: boolean`（默认 `false` 保持向后兼容；当 `draft: true` 时仅写入 `pageservice` 内存草案并通过 SSE `settings-draft` 推送预览 60 秒，HUD 顶部出现「采纳 / 还原」轻提示条，未确认绝不覆盖磁盘 `settings.json`）。
  * 对非法或类型错误的字段返回结构化 `misreadings: string[]` 人类可读说明，不再静默吞掉错误。
* **消除 Node 26 `DEP0190` 警告**：修改 `tools/check/packaging.mjs:38-40,55`，对 `tar` 直接移除 `shell: true`，对 Windows `npm` 使用显式 `process.env.ComSpec || "cmd.exe"` + `["/d", "/s", "/c", ...]` 或 `npm.cmd`，确保 `npm run check` 零警告。

---

### Pillar 2：审批命令安全围栏与可信原子升级

#### 2.1 反混淆高危命令安全围栏（新增 `lib/safety/command-risk.mjs`，借鉴 `freefall/safety/gate.py`）
* **纯 JS、零依赖、毫秒级同步执行**：
  1. `normalizeForDeny(raw)`：仅用于检测（不改原始展示文本），依次展开 `$IFS`/`${IFS}`、合并续行符 `\\\r?\n`、去除内联引号拼字（`ba''sh` / `b"a"sh` / `$'curl'`）、剥离字母数字前转义反斜杠（`s\udo`）。
  2. `classifyCommandRisk(toolName, args, { platform })`：
     * **`critical`（硬阻断级警示）**：命中 POSIX 高危（`rm -rf`、`sudo`、`mkfs`、`dd if=`、fork 炸弹、任意管道/替换形式的 `curl/wget → sh/bash/zsh/eval/source`）或 Windows 命令位高危（`del/rd/diskpart/format/shutdown/taskkill/bcdedit/sc delete/reg delete/vssadmin delete/Remove-Item/iex`、`powershell -enc`）。
     * **`confirm`（需复核级）**：命中写操作、敏感凭证路径（`.env` / `.ssh` / `id_rsa` / `credentials`）、多行换行命令或强推操作（`git push --force` / `git reset --hard`）。
     * **`low`（常规只读/低危）**：其余工具或普通查询命令。
  3. **UI 与通道联动**：
     * `lib/channel.mjs` 在读取待审批卡片时附加 `risk: { level, reasons, normalizedSnippet }`；
     * `webapp/shared/components.mjs`（共享审批卡，同时服务 HUD、小鹊与指挥台）在 `level === "critical"` 时渲染醒目红色高危警示条、展示命中原因，并**默认禁用「本次会话永远允许（allowed-always）」按钮**，强制仅保留「单次允许（需二次确认）」与「拒绝」。

#### 2.2 Ed25519 验签与事务原子升级（新增 `lib/updater-verify.mjs`，借鉴 `dsh-our-free-model/src/updater.js`）
* 使用 Node 原生 `node:crypto`（零外部依赖）实现：
  * `stableStringify(value)`：键名升序规范化 JSON；
  * `verifyManifestSignature(manifest, pinnedPublicKeyBase64)`：固定 Ed25519 SPKI 公钥校验 `['version', 'base', 'publishedAt', 'notes', 'files', 'minSupported']`；
  * 原子落盘事务（`stage → sha256 check → backup → <file>.mh-new + rename with EPERM retry → readback verify → rollback on failure`），并与现有 `lib/desktop.mjs` 二进制 SHA-256 校验统一抽象。

#### 2.3 13 维 Doctor 自愈体检（扩展 `lib/lifecycle.mjs`）
在现有 9 维体检基础上新增 4 维检测与一键修复：
10. `notes-integrity`：校验 `pet-notes.json` 结构与损坏备份重建；
11. `pet-chat-integrity`：校验 `pet-chat.json` 结构、长度上限与损坏修复；
12. `voice-readiness`：检测当前平台 SAPI 语言包可用性或 OpenAI 兼容转写 API 连通性（离线模式跳过网络探针）；
13. `hotkey-sanity`：检测 `hotkeys.*` 表达式语法合法性与按键冲突（如语音键与显隐键重复）。

---

### Pillar 3：Rust 桌面外壳可靠性与跨端诚实平权

#### 3.1 `MouseLease` 鼠标穿透租约（新增 `desktop-rust/src/mouse_lease.rs`，借鉴 `Coopanion/mouse-lease.cjs`）
* 桌宠透明窗口的鼠标接管权限由 Rust 宿主掌握最终裁决权：
  * 前端交互区通过 IPC 发送 `{ cmd: "pet_mouse_lease", hold: true }`，仅获取 `lease_ms = 1500ms` 有限租约；
  * 若 WebView2 阻塞或停止续租，1500ms 后自动释放回点击穿透态；
  * 托盘/快捷键开启“鼠标穿透锁（`lock(true)`）”时优先级最高，无视一切页面请求；
  * 每 `reassert_ms = 2000ms` 重申一次 OS 窗口扩展样式，防止系统重绘或切屏后穿透失效。

#### 3.2 休眠免疫看门狗与崩溃观测（借鉴 `orca/hang-stall-tier.ts` + `Coopanion/renderer-gone.cjs`）
* 在 `desktop-rust/src/main.rs` 维护 `SystemTime`（墙钟）与 `Instant`（单调钟）双基线：当墙钟跳变远大于单调钟增量（差异 > 5s）时，记录 `SuspendReceipt` 事件并广播 `window.__magpieSystemResume()`，抑制休眠恢复后的误判卡顿告警与会话陈旧误报。
* 为 HUD 与桌宠两个 WebView 接入错误日志与异常退出观测（Windows 输出 `0x%08X` 十六进制退出码），若页面未触发 `ready` 或运行期无响应，执行带指数退避（最多 3 次）的受控重建。

#### 3.3 跨平台热键诚实降级与 Esc×2 急停
* `desktop-rust/src/hotkey.rs` 新增能力自报字段 `supported: bool`（Windows 为 `true`；macOS 在不新增外部 crate 前提下通过 `CoreGraphics` `CGEventSourceKeyState` 实现基础修饰键/功能键轮询；Linux Wayland 等受限桌面诚实回报 `supported: false` 与原因，设置页灰显提示而非静默失灵）。
* 在 `hotkey.rs` 与前端语音控制器中统一增加 **400ms 内连按两次 `Esc` 急停**：无论当前处于按住说话、连续长语音、TTS 朗读还是物理飞行状态，立即静音闭麦并归位。

---

### Pillar 4：小鹊分层本地记忆、预算治理与分级静默

#### 4.1 零依赖中英 BM25 本地召回（新增 `lib/memory/bm25.mjs`，借鉴 `dsh-mnemon/src/host/bm25-recall.ts`）
* 实现 Han 双字切分 + 拉丁/代码词元提取 + 停用词过滤 + `WeakMap` 倒排索引。
* 统一索引三类本地记忆源（受限于预算上限 `MAX_ITEMS = 5`、`MAX_CHARS = 1600`）：
  1. `pet-notes.json`（标题权重 2.0 + 正文权重 1.0 + 置顶加权 1.2）；
  2. `todos.json`（未完成待办优先，高优加权 1.3）；
  3. `pet-chat.json` 与当前活跃会话标题/目录摘要。
* **可解释回合回执（Turn Memory Receipt）**：`lib/pet-chat.mjs` 每次回复附带 `receipt: { recalled: [{ kind, id, title, score }], committed: [{ kind, id, action, at }] }`，小鹊聊天气泡底部折叠展示「本轮参考了 2 篇便签 / 已写入 1 条待办」，点击直达对应条目。

#### 4.2 全局滑动窗口预算器（新增 `lib/budget-governor.mjs`，借鉴 `dsh-mnemon/src/host/idle-review-budget.ts`）
* 为后台非用户显式触发的任务建立统一预算桶：
  * `intel-refresh`：`maxConcurrent: 1, maxPerHour: 12, maxPerDay: 120`；
  * `pet-proactive`（主动关怀/播报）：`maxConcurrent: 1, maxPerHour: 18, maxPerDay: 180`；
  * `pet-llm-chat`（本地/远程 LLM 对话调用）：`maxConcurrent: 2, maxPerHour: 60, maxPerDay: 500`；
* 超额时诚实返回 `{ deferred: true, reason, nextAvailableAt }`，绝不静默丢弃或死循环重试。

#### 4.3 按 Agent 粒度的三档通知静默（借鉴 `orca/src/shared/bot-notifications.ts`）
* 在 `lib/settings.mjs` 新增 `notifications.byAgent: Record<string, { needsPermission?: boolean, taskComplete?: boolean, couldNotFinish?: boolean }>`；
* HUD 右键 Agent 菜单可直接勾选“静音该 Agent 完成提示”（默认仍保留高危审批与失败告警），大幅减少多 Agent 并行工作时的弹窗噪音。

---

### Pillar 5：声明式安全皮肤包与三段式状态动效

#### 5.1 零脚本声明式宠物皮肤包（新增 `lib/pet-packs.mjs`，借鉴 `Coopanion/packs.ts`）
* 支持用户将自定义皮肤放入 `~/.magpie-agents/pet-packs/<packId>/pack.json`（含 `id / name / desc / author / version / svg`）。
* **严格安全净化**：服务端加载时使用白名单 SVG 标签与属性过滤（仅允许 `svg / defs / linearGradient / radialGradient / stop / g / path / circle / ellipse / rect / polygon / line` 及几何/样式属性；**硬性拒绝 `<script>`、`<foreignObject>`、`on*` 事件属性、`javascript:`、`href` 外链**），确保零 XSS 风险。

#### 5.2 三段式睡觉接力与动效一致性（借鉴 `dsh-pet/MAKE-YOUR-OWN-PET.md`）
* 将小鹊睡觉态细化为 `sleep-enter`（600ms 收翼闭眼缩团）→ `sleep-loop`（4.2s 均匀起伏呼吸 + `Zzz`）→ `sleep-wake`（450ms 伸懒腰展翅抖羽），并统一接入 `prefers-reduced-motion` 与 `?anim=0` 静态门禁。

---

## 三、分阶段实施路线与 Lane 分工

| 阶段 | 目标周期 | 负责 Lane | 核心交付物与路径范围 | 量化验收标准 |
|---|---|---|---|---|
| **Phase 1：架构解耦、死代码清理与契约校准** | Sprint 1 | `@hud-core`<br>`@hud-ui`<br>`@tests` | • 拆分 `lib/pageservice.mjs` → `lib/routes/*.mjs`<br>• 拆分 `webapp/pet/pet.mjs` 与 `webapp/app/view-settings.mjs`<br>• 清理 `hud.css` / `app.css` 废弃 `orb`/`dock` 样式<br>• 对齐 `package.json` & `lib/tools.mjs`（10 工具 + `opacity >= 0.25` + `draft` 预览模式 + `misreadings`）<br>• 修复 `tools/check/packaging.mjs` Node 26 `DEP0190` | • 4 个前端/后端主入口均降至目标行数以下<br>• `npm run check` 0 违例且 0 `DEP0190` 警告<br>• tarball 体积 ≤ 580 KB<br>• 新增 `test/v9-phase1-hygiene.test.mjs` 全绿 |
| **Phase 2：审批安全围栏 + Ed25519 原子升级 + 13 维自愈** | Sprint 2 | `@hud-core`<br>`@hud-ui`<br>`@tests` | • 新增 `lib/safety/command-risk.mjs`（反混淆 + POSIX/Win 高危判定）并接入 `lib/channel.mjs` 与共享审批卡 UI<br>• 新增 `lib/updater-verify.mjs`（Ed25519 + `stableStringify` + 原子回滚）集成进 `lib/lifecycle.mjs`<br>• 扩展 Doctor 至 13 维 | • 反混淆测试覆盖 `$IFS`、续行、引号拼字、反斜杠与 Win/POSIX 30+ 攻击用例 + 10+ 零误报自然语言用例<br>• 篡改清单/哈希必被拒绝并 100% 自动回滚<br>• 新增 `test/v9-phase2-safety.test.mjs` 全绿 |
| **Phase 3：Rust 外壳瘦身、MouseLease、休眠看门狗与跨端热键** | Sprint 3 | `@hud-rust`<br>`@hud-ui`<br>`@tests` | • 拆分 `desktop-rust/src/main.rs` → `ipc.rs` / `hud_window.rs` / `pet_window.rs` / `mouse_lease.rs`<br>• 接入 `SuspendReceipt` 休眠排除与 WebView 异常退出退避重建<br>• 补齐 `hotkey.rs` 平台能力自报、macOS CoreGraphics 轮询及 Esc×2 急停 | • `cargo test --release` 新增 ≥ 15 条单元测试（覆盖 `MouseLease` TTL/锁优先、休眠检测、Esc×2）<br>• `main.rs` ≤ 550 行<br>• `npm run smoke:hud` 全绿 |
| **Phase 4：本地中英 BM25 记忆、预算器与分级通知静默** | Sprint 4 | `@hud-core`<br>`@hud-ui`<br>`@tests` | • 新增 `lib/memory/bm25.mjs` 与 `lib/budget-governor.mjs`<br>• 升级 `lib/notes.mjs`、`lib/pet-chat.mjs` 支持跨源 BM25 召回与可解释回合回执<br>• 扩展 `lib/settings.mjs` 与通知中心支持分 Agent 3 档静默 | • 1,000 篇混合中英便签 BM25 召回 P95 < 10ms<br>• 预算器并发/小时/日限额与回退时间单测 100% 覆盖<br>• 新增 `test/v9-phase4-memory.test.mjs` 全绿 |
| **Phase 5：声明式安全皮肤包、三段睡觉与全量验收** | Sprint 5 | `@hud-core`<br>`@hud-ui`<br>`@verifier` | • 新增 `lib/pet-packs.mjs`（白名单 SVG 净化）及 `/api/pet/packs`<br>• 升级小鹊三段式睡觉过渡动效<br>• 全链路回归、实机截图、内存/CPU 空闲压测 | • XSS 恶意 SVG 注入测试 100% 拦截<br>• 空闲态 0% 额外 rAF<br>• 全量 `npm test` + `npm run check` + `npm run smoke:hud` + `cargo test --release` 全绿，`@verifier` 签字 `[approved]` |

---

## 四、风险矩阵与回滚预案

| 风险项 | 触发条件 | 预防与缓解策略 | 回滚手段 |
|---|---|---|---|
| **巨型文件拆分导致前端静态白名单遗漏或反代 404** | 新增子 `.mjs` 未同步登记 `FILES` 或使用了根绝对路径 | 每次拆分后立即执行 `test/webapp-assets.test.mjs` 与 `npm run check`（自动解包 tarball 逐文件 `--check` + 扫描相对路径） | 按 Phase 独立提交，单阶段可原子 `git revert` |
| **高危命令围栏误伤正常开发命令** | 正则匹配过于宽泛（如误拦截含 `format` 的文案或 `curl \| shasum`） | 严格采用 `freefall` 命令位锚定 + 词边界 + 换行截断设计；高危模式仅“高亮阻断永久授权”，仍允许人类二次确认单次放行 | 配置项 `safety.commandRiskGuard` 支持降级为仅提示模式 |
| **Ed25519 公钥轮换与旧版本兼容** | 旧版升级到带验签新版时清单格式变化 | 支持多公钥数组（当前公钥 + 过渡公钥）；无签名旧清单仅在本地开发模式显式允许，正式发布统一走签名清单 | 保留备份目录与一键回滚，升级失败自动恢复上一可用副本 |
| **Rust 鼠标穿透租约与快速拖拽冲突** | 拖拽中 `lease_ms` 过短导致中途误穿透 | 处于 `PetDragWatch` 活跃拖拽态时自动挂起租约过期计时，拖拽结束再恢复 1500ms 计时 | 托盘菜单与 `Alt+Shift` 保持硬覆盖逃生通道 |

---

## 五、全周期统一验证门禁清单

每个 Phase 合入前，必须按顺序执行并贴出真实终端输出：

```powershell
# 1. Node 全量单测与新增 v9 契约测试
cd E:\project\maple\magpie-plugin-pack\plugins\magpie-hud
npm test

# 2. 诚实性门禁 + 轻量打包解包门禁（要求 0 违例、0 DEP 警告、< 1 MB）
npm run check

# 3. Rust 原生外壳 release 级单测（覆盖热键、IPC、多屏布局、MouseLease）
cd desktop-rust
cargo test --release

# 4. 桌面 HUD 烟测（Phase 3 / Phase 5 必跑）
cd ..
npm run smoke:hud
```
