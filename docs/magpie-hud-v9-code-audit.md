# 鹊楼 HUD & 小鹊桌宠 v9 现状深度代码审计报告

> 审计日期：2026-12-16  
> 审计对象：`E:\project\maple\magpie-plugin-pack\plugins\magpie-hud`（基线版本 `0.3.5`，已含 v8 Phase 1–3 与近期 UI/动效精修）  
> 关联文档：`docs/magpie-hud-v9-reference-benchmark.md`、`docs/magpie-hud-v9-master-plan.md`  
> 工程红线依据：`.agents/rules/never.md`（零新增依赖、不改 `package-lock.json` / `Cargo.lock`、入口 `index.mjs` 单一导出、`npm test` + `npm run check` + `cargo test --release` 全绿）

---

## 一、工作区规模与质量门禁基线

### 1.1 代码资产全景统计（实测盘点）

对 `plugins/magpie-hud` 下全部源码文件（排除 `node_modules`、`target`、`.git`）逐行统计，当前核心体量共计 **186 个代码文件、55,131 行**：

| 目录域 | 文件数 | 总行数 | 体量 Top 热点文件 | 当前职责 |
|---|---:|---:|---|---|
| `webapp/` | 45 | 20,887 | `webapp/pet/pet.mjs` (2,821)、`webapp/app/view-settings.mjs` (1,974)、`webapp/hud.css` (1,764)、`webapp/app.css` (1,753)、`webapp/pet.css` (1,206) | 桌面 HUD、小鹊桌宠、完整指挥台、3D 小票与样式系统 |
| `lib/` | 62 | 18,406 | `lib/pageservice.mjs` (1,754)、`lib/lifecycle.mjs` (1,315)、`lib/usage/tokens.mjs` (1,095)、`lib/sessions.mjs` (757)、`lib/scanners/extra.mjs` (695) | HTTP/SSE 面板服务、会话扫描、真值折叠、额度/用量、语音、情报、生命周期与 MCP 工具 |
| `test/` | 49 | 8,696 | `test/v4-upgrade.test.mjs` (820)、`test/deck-bridge.test.mjs` (729)、`test/lifecycle.test.mjs` (386)、`test/v6-overhaul.test.mjs` (375)、`test/v8-phase3-pet.test.mjs` (361) | 单元、集成、HTTP 端到端与视觉/样式契约测试 |
| `desktop-rust/` | 7 | 3,659 | `desktop-rust/src/main.rs` (1,516)、`settings.rs` (741)、`platform.rs` (642)、`hotkey.rs` (476) | 无边框双 WebView2 外壳（HUD + 小鹊）、托盘、全局热键、窗口吸附与跨屏定位 |
| `tools/` | 21 | 2,642 | `tools/corpus/extract.mjs` (298)、`tools/soak/run.mjs` (242)、`tools/oracle/report.mjs` (231)、`tools/bench/hud-smoke.mjs` (218) | 诚实性校验、打包门禁、压测、烟测、变异测试与语料评估 |
| `dsh/` | 1 | 705 | `dsh/magpie-hud.mjs` (705) | DeepSeek Harness 通道插件（心跳、审批卡、提问卡、prompt 投递） |
| `index.mjs` + `page/` | 9 | 136 | `index.mjs` (88)、`page/loader*.js` & `panel-*.html` (48) | 插件唯一入口与 Magpie 宿主沙箱页加载壳 |

### 1.2 实测质量门禁快照（2026-12-16）

| 校验命令 | 实测结果 | 关键指标 / 发现 |
|---|---|---|
| `npm test` | **PASS (289 / 289)** | 0 fail / 0 skip / 耗时 9.86s，覆盖 v2–v8 全阶段与 6 套皮肤动效契约 |
| `cargo test --release` | **PASS (31 / 31)** | 0 fail / 耗时 2.04s，覆盖热键状态机、HTTP dechunk、IPC 白名单、多屏/高 DPI 布局 |
| `npm run check` (`honesty.mjs` + `packaging.mjs`) | **PASS (0 违例)** | 80 条会话诚实性 0 违例；tarball `magpie-hud-0.3.5.tgz` 133 个文件、561,082 字节（548 KB < 1 MB）；**暴露 1 条 Node 26 `DEP0190` 警告** |

---

## 二、分层问题审计清单（按严重度排序）

### P0 — 巨型单体文件膨胀，维护与局部回归风险高

多个核心模块在 v3→v8 连续迭代后职责过度集中，超过千行的文件已达 **10 个**，其中 4 个属于高变更频率的“巨型枢纽”：

| 文件路径 | 当前行数 | 混杂职责 | 工程隐患 |
|---|---:|---|---|
| `webapp/pet/pet.mjs` | 2,821 | 桌宠渲染、物理引擎驱动、自由飞行、8 态导演、四标签轻工坊（管家/聊天/待办/便签）、右键菜单、番茄钟、语音 UI 联动、键盘快捷键 | 任何 UI 或状态调整都需通读近三千行共享闭包状态；模块间无显式边界，难以做独立单测 |
| `webapp/app/view-settings.mjs` | 1,974 | HUD 形态实时预览、常规/外观设置、Engine 筛选、频道连接、语音与热键录键器、桌宠皮肤工坊、生命周期升级/卸载与 9 维自愈体检 UI | 单文件承担全应用 7 个设置子域，增改表单项极易引入状态同步遗漏 |
| `lib/pageservice.mjs` | 1,754 | HTTP 安全围栏（Host/Origin/CSP）、静态资源白名单与 ETag、SSE 广播、25+ 业务 API 路由分发、缓存协调与 `deckBridge` 代理 | 路由逻辑与安全围栏、缓存策略紧耦合，新增 `/api/*` 路由需在超大 `if/else` 链中穿插 |
| `desktop-rust/src/main.rs` | 1,516 | 自检模式、双窗口生命周期、IPC 解析与分发、拖拽监控（`PetDragWatch`）、定时轮询（热键/设置/全屏/穿透）、系统托盘联动 | 平台兼容补丁、窗口几何与 IPC 协议混在同一主循环文件内，跨平台扩展成本高 |
| `lib/lifecycle.mjs` | 1,315 | 版本比较、安装形态探测、多源更新检查、更新编排、渐进式卸载、9 维 Doctor 诊断与 `healSystem` 自愈 | 更新器与诊断器耦合；缺少独立可复用的签名验证与事务回滚单元 |

---

### P1 — 遗留死代码、契约漂移与运行期警告

#### 1. v8 双形态收敛后的死代码与冗余样式残留
* **静态路由白名单残留**：`lib/pageservice.mjs:118-119` 仍白名单放行 `hud/mode-orb.mjs` 与 `hud/mode-dock.mjs`；对应文件（`webapp/hud/mode-orb.mjs:1-7`、`webapp/hud/mode-dock.mjs:1-7`）已退化为仅转调 `renderBarMode` 的 7 行兼容空壳。
* **大量废弃 CSS 未清理**：`webapp/hud.css:1382-1670` 仍保留约 280 行 `.orb-stage` / `.orb-disc` / `.orb-node` / `.dock-shell` / `.dock-strip` / `.dock-quota` 样式；`webapp/app.css:619-620` 亦残留 `.hp-pill.mode-dock` 与 `.hp-pill.mode-orb`。这不仅增加样式排查噪音，也导致打包体积无效膨胀。
* **历史 Go 外壳目录滞留工作区**：`plugins/magpie-hud/desktop/`（旧 Wails）与 `plugins/magpie-hud/desktop-native/`（旧 Go 原生及预编译 `.exe`）虽已被 `package.json` `files` 排除，但仍留在源码树中易误导贡献者。

#### 2. MCP 工具清单与参数契约漂移
* **文档/清单数字过时**：`package.json:4,57-58` 仍宣称“seven MCP tools”，`lib/tools.mjs:1` 顶部注释甚至还写着“5 个工具”，而 `lib/tools.mjs:19-234` 实际已导出 **10 个 MCP 工具**：
  1. `list_sessions`
  2. `send_message`
  3. `start_session`
  4. `get_message`
  5. `list_quotas`
  6. `get_usage_summary`
  7. `update_hud_settings`
  8. `get_reset_radar`
  9. `get_ai_briefing`
  10. `get_free_token_deals`
* **`update_hud_settings` Schema 与真实配置脱节**：
  * `lib/tools.mjs:130` 将 `opacity` 最小校验值硬编码为 `minimum: 0.4`，而 `lib/settings.mjs` 已放开至 `0.25–1.0`（且 `test/v4-upgrade.test.mjs` 明确验收 `0.25–1`）。
  * `lib/tools.mjs:141-145` 允许任意 Agent 调用 `update_hud_settings` 直接覆盖持久化 `settings.json`，**缺少“内存态预览草案 vs 用户确认落盘”的隔离机制**，也未返回字段级“误读说明（misreading）”。

#### 3. 打包脚本触发 Node 26 `DEP0190` 弃用警告
* `tools/check/packaging.mjs:38-40` 与 `tools/check/packaging.mjs:55` 对 `execFileSync("npm", [...], { shell: process.platform === "win32" })` 和 `execFileSync("tar", [...], { shell: process.platform === "win32" })` 同时传入了参数数组与 `shell: true`，在 Node v26.15.0 下触发 `DeprecationWarning [DEP0190]`。Windows 下可直接通过 `npm.cmd` 或 `cmd.exe /d /s /c` 安全调用、对 `tar.exe` 去掉 `shell: true` 彻底消除告警。

---

### P1 — 跨平台能力不对称与原生外壳鲁棒性缺口

| 缺口域 | 精确源码位置 | 当前行为 | 潜在风险 |
|---|---|---|---|
| **非 Windows 全局热键静默失效** | `desktop-rust/src/hotkey.rs:300-312` | `#[cfg(not(windows))] fn os_key_down(_vk: i32) -> bool { false }` | macOS/Linux 上设置页显示热键已开启，但实际永远不触发，且未向前端诚实回报 `hotkeysSupported: false` |
| **非 Windows 离线语音无本地兜底** | `lib/voice/sapi-recognizer.mjs:48-50,86-90` | 仅 `platform === "win32"` 支持离线 SAPI；macOS/Linux 未配 API Key 时直接报错 | 跨端体验断层；缺少能力前置探测与清晰引导（如 macOS/Linux 优先提示配置本地 Whisper 兼容端点或一键切 `off`） |
| **桌宠穿透缺少鼠标租约（Mouse Lease）** | `desktop-rust/src/main.rs` & `platform.rs` | 依赖前端事件与 `Alt+Shift` 轮询切换鼠标穿透，无 TTL 租约自动回收 | 若桌宠 WebView2 短暂卡死或失焦漏发释放消息，可能出现局部窗口截获鼠标点击、无法穿透的“假死遮挡” |
| **WebView2 渲染进程崩溃与主循环卡顿缺乏自恢复** | `desktop-rust/src/main.rs` | 未捕获渲染进程异常退出码、未区分“系统休眠唤醒”与“真实主循环卡死” | 笔记本合盖休眠后唤醒可能误触发超时告警或状态漂移；渲染进程意外崩溃后需手工重启 HUD |

---

### P2 — 安全围栏、升级信任链与智能伴侣深度缺口

#### 1. 审批卡与高危命令缺少确定性风险分级围栏
* `lib/channel.mjs` 与 `webapp/hud/mode-bar.mjs`、`webapp/pet/pet.mjs` 仅原样透传工具名（如 `bash`、`shell`）与原始参数，**未对命令文本做反混淆与高危模式识别**。
* 当 Agent 企图执行 `curl ... | sh`、`rm -rf`、`powershell -enc`、`reg delete`、`diskpart`、`ba''sh` 或含 `$IFS` 混淆的破坏性命令时，HUD 审批卡与普通安全命令（如 `git status`）在视觉权重上完全一致，用户容易在高频审批中误点“允许”。

#### 2. 应用内升级缺少密码学签名校验与原子事务回滚
* `lib/lifecycle.mjs` 支持 npmmirror/npmjs/GitHub Releases 检测与升级编排，但对远端清单与文件替换尚未建立 **Ed25519 固定公钥验签 + 规范 JSON（`stableStringify`）+ 暂存区校验 → 备份 → `.tmp` 原子替换 → 失败回滚** 的完整信任链；在镜像节点被劫持或 Windows 文件索引器短暂锁文件（`EPERM`）时存在半更新风险。

#### 3. 小鹊记忆、检索与后台任务治理能力薄弱
* **记忆扁平且无召回**：`lib/pet-chat.mjs:16-42` 仅把最近 40 条对话扁平写入 `pet-chat.json`，`lib/notes.mjs:84-99` 仅做基础大小写子串过滤，**不支持中英文分词 BM25 相关度排序**，也不支持“本轮对话引用了哪条便签/待办/历史结论”的可解释回执。
* **后台任务无全局预算限流**：情报刷新、定时主动闲聊、语音/LLM 调用分散使用各自定时器，缺少统一的 `maxConcurrent / globalMaxPerHour / globalMaxPerDay` 滑动窗口预算器；同时缺少按工作区/按 Agent 粒度的细化通知静默开关（审批 / 完成 / 失败三档独立控制）。
* **Doctor 自愈覆盖不全**：`lib/lifecycle.mjs:1112-1225` 的 9 维体检已覆盖 `settings.json`、`todos.json`、缓存与旧二进制，但**漏检 `pet-notes.json`、`pet-chat.json` 完整性、SAPI 语音守护进程状态以及热键配置冲突**。

---

## 三、技术债优先级与 v9 映射总表

| 编号 | 问题摘要 | 严重度 | 涉及核心文件 | v9 归属支柱 |
|---|---|---|---|---|
| **A-01** | `pet.mjs` / `view-settings.mjs` / `pageservice.mjs` / `main.rs` 巨型文件拆分 | **P0** | `webapp/pet/pet.mjs`、`webapp/app/view-settings.mjs`、`lib/pageservice.mjs`、`desktop-rust/src/main.rs` | Pillar 1（架构解耦） |
| **A-02** | 清理 `orb`/`dock` 废弃 CSS 与白名单残留、修正 10 个 MCP 工具清单与 `opacity` 边界、消除 `DEP0190` | **P1** | `webapp/hud.css`、`webapp/app.css`、`lib/pageservice.mjs`、`lib/tools.mjs`、`package.json`、`tools/check/packaging.mjs` | Pillar 1（契约与洁净度） |
| **A-03** | MCP 设置修改引入“内存草案预览 vs 确认落盘”与字段误读诊断 | **P1** | `lib/tools.mjs`、`lib/settings.mjs`、`lib/pageservice.mjs` | Pillar 1（状态边界） |
| **A-04** | 审批卡接入反混淆 Shell/Windows 高危命令分级安全围栏 | **P1** | 新增 `lib/safety/command-risk.mjs`、`lib/channel.mjs`、`webapp/shared/components.mjs` | Pillar 2（安全围栏） |
| **A-05** | 升级器引入 Ed25519 验签 + 原子回滚，Doctor 从 9 维扩至 13 维 | **P2** | `lib/lifecycle.mjs`、新增 `lib/updater-verify.mjs` | Pillar 2（可信运维） |
| **A-06** | Rust 外壳补齐 `MouseLease` 穿透租约、休眠免疫卡顿看门狗、跨平台热键诚实降级与 Esc×2 急停 | **P1** | `desktop-rust/src/{main,hotkey,platform}.rs`、新增 `mouse_lease.rs` | Pillar 3（原生鲁棒性） |
| **A-07** | 本地零依赖中英 BM25 分层召回 + 回合记忆回执 + 后台滑动窗口预算器 + 分 Agent 静默开关 | **P2** | 新增 `lib/memory/bm25.mjs`、`lib/budget-governor.mjs`、`lib/pet-chat.mjs`、`lib/notes.mjs` | Pillar 4（记忆与治理） |
| **A-08** | 声明式安全宠物皮肤包（白名单 SVG）与三段式入睡/循环/醒来动效接力 | **P3** | `webapp/pet/skins.mjs`、`webapp/pet/pet.mjs`、`lib/settings.mjs` | Pillar 5（开放外观） |
