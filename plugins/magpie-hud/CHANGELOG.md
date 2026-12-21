# 变更记录 · 鹊楼 (magpie-hud)

## 0.5.0 — 2026-12-20

### 桌面 HUD 形态重构、零宿主独立版、多 Bot 协作与热路径优化
- **桌面 HUD 交互与视觉重构（`desktop-rust/src/`、`webapp/hud/`、`webapp/shared/icons.mjs`）**：40px 超薄横屏、触碰左右边框变形 62px 竖状屏与反向抽屉、全形态自由移动及四边中心居中吸附、紧凑自适应刘海屏（`notchWidth: 0`）/ 离顶悬浮灵动岛，以及 35+ Agent 专属高辨识度品牌图标与状态/工具阶段短标。
- **零宿主独立运行与 Stdio MCP（`bin/magpie-hud.mjs`、`lib/standalone.mjs`、`lib/mcp-stdio.mjs`、`desktop-rust/src/sidecar.rs`）**：Rust 原生壳自动托管同级 `magpie-hud-server` 侧车并保证退出零孤儿进程；新增 `NDJSON` / `Content-Length` 双帧 Stdio MCP 服务暴露全部 10 个工具，配套独立便携包与 NSIS 安装包构建流水线。
- **多 Bot 群聊协作、阻塞式 Claude 审批与鹊枢 X 配对桥（`lib/collab-hub.mjs`、`lib/claude-hooks.mjs`、`lib/hub-bridge.mjs`、`lib/qr-svg.mjs`）**：新增多 Bot 工作区群聊、`@Bot`/`@all` 并发派发、工作区浏览与附件上传、受管会话生命周期、Claude `PermissionRequest` 真实阻塞审批（单调锁 + fail-open 保护）及 `magpie-hubd` 一键启停与 SVG 扫码配对。
- **服务端热路径缓存与单飞防击穿（`lib/pageservice.mjs`、`lib/lifecycle.mjs`、`lib/network.mjs`、`lib/usage/`）**：新增零 `PATH` 扫描 `readHostChinaMirror` 与 15s `findMagpieCli` 缓存、`/api/hud-snapshot` 单飞锁与 `snapshotEpoch` 防脏写回、`/api/state` / `/api/quotas` / `/api/tokens` 序列化 Buffer 复用与 `gateway` 账簿签名缓存。
- **回归验收**：`magpie-hud` **347/347** 单测、`desktop-rust` `cargo test --release` **57/57**、`npm run check`（80 会话 0 违例，tarball `643 KB < 1 MB`）全部通过。

## 0.4.1 — 2026-12-18

### 桌面探测、下载响应与测试加固
- **跨进程桌面 HUD 探测（`lib/desktop.mjs`、`lib/lifecycle.mjs`）**：新增 Windows `tasklist` CSV / POSIX `pgrep -f` 跨进程探测与 13 维体检文案对齐（`webapp/app/view-settings.mjs`），解决独立 CLI `status` / `doctor` 将宿主已拉起的 HUD 误报为未运行的问题。
- **异步下载接口与事件循环防阻塞（`lib/pageservice.mjs`、`lib/desktop.mjs`）**：修复 `POST /api/desktop {action:"download"}` 单次请求触发 3 次同步 `tasklist` 的阻塞问题（预检查改用 `desktopStatus({ probeExternal: false })` 并复用单次 `desktopStatus()`），为 `detectExternalDesktopPids` 增加 2 秒短 TTL 内存缓存（`noteLaunch()` 清缓存，自定义 `spawnSyncImpl` 不走缓存）。
- **回归测试加固（`test/desktop-download.test.mjs`、`test/desktop.test.mjs`、`test/v6-overhaul.test.mjs`）**：隔离下载回归用例的外网请求并验证重复请求去重，补充 `probeExternal: false` 与自定义 `spawnSyncImpl` 单测，并将并发压测提升至 100 并发全接口预热及总耗时护栏（`magpie-hud` 321/321 全通过）。

## 0.4.0 — 2026-12-17

围绕 HUD v8（双形态六维交互、双引擎流式语音、桌宠物理与便签）与 v9（设置草案隔离、高危审批护栏、Rust 原生壳模块化、本地 BM25 分层记忆与预算治理、安全皮肤包、Ed25519 原子更新、13 维体检自愈）完成五阶段全量升级。

### HUD 双形态与设置草案预览（v8 Phase 1 + v9 Phase 1）
- **常规悬浮条 & 刘海屏双形态收敛**：统一 `bar` / `notch` 双形态（自动迁移旧 `dock` / `orb` 配置），清理死样式，补齐六维交互矩阵（`webapp/hud/interaction.mjs`）、微环遥测胶囊（`webapp/hud/telemetry.mjs`）与 `HoverMachine` 4 态状态机。
- **10 个 MCP 工具与草案预览隔离**：`package.json` 与 `lib/tools.mjs` 对齐 10 个 MCP 工具；`update_hud_settings` 与 `/api/settings/draft` 支持 TTL 草案预览隔离与误读诊断，HUD 顶栏内联呈现接受/放弃横幅。

### 高危命令审批护栏（v9 Phase 2）
- **零依赖混淆还原与风险定级（`lib/safety/`）**：支持 POSIX / Windows Shell 混淆还原，拦截 32 类高危绕过攻击载荷，14 类常规开发命令 0 误报。
- **审批链硬防线**：`lib/channel.mjs`、`lib/pet-chat.mjs` 与 `webapp/shared/components.mjs` 对 `critical` 风险强制禁用「总是允许」与小鹊盲批，要求二次确认。

### 流式语音、桌宠物理、本地 BM25 记忆与安全皮肤包（v8 Phase 2–3 + v9 Phase 4–5）
- **双引擎流式语音与双门限 VAD（`lib/voice/`、`webapp/pet/voice.mjs`、`mic-worklet.js`）**：支持 Windows SAPI 离线流式转写 + OpenAI 兼容 API 自动回退、双门限静音切分与 `voiceMode=off` 零占用硬开关。
- **桌宠物理、8 态导演与 Markdown 便签（`webapp/pet/physics.mjs`、`lib/notes.mjs`）**：落地弹簧抛掷与 HUD 檐口落脚物理、8 态工具级导演、TTS 同步自适应气泡、滚轮缩放、本地安全 Markdown 便签与番茄钟专注模式。
- **本地中英 BM25 分层记忆与预算治理（`lib/memory/bm25.mjs`、`lib/budget-governor.mjs`）**：千篇中英混合便签召回 P95 < 10ms，小鹊每轮附带可解释记忆回执；内置 3 桶滑动窗口预算治理器（`/api/budget`）与按 Agent 三档通知静默（`notifications.byAgent`）。
- **声明式安全皮肤包与三段式睡觉（`lib/pet-packs.mjs`、`/api/pet/packs`、`webapp/pet/skins.mjs`）**：前后端双层白名单 100% 拦截 12 类 SVG XSS 载荷；落地 600ms / 4.2s / 450ms 三段式睡觉接力与 `prefers-reduced-motion` / `?anim=0` 静态门禁。

### Rust 原生壳模块化、Ed25519 验签与 13 维自愈（v9 Phase 3 & 5）
- **Rust 原生壳拆分（`desktop-rust/src/`）**：`main.rs` 精简至 <= 550 行，拆出 `hotkey.rs` / `hud_window.rs` / `pet_window.rs` / `ipc.rs` / `mouse_lease.rs` / `watchdog.rs`，落地全局 `Esc×2` 急停、有限 `MouseLease` 与休眠恢复看门狗。
- **Ed25519 原子更新与 13 维自愈（`lib/updater-verify.mjs`、`lib/lifecycle.mjs`）**：纯内置 `node:crypto` 实现多公钥轮换验签与 `.mh-new` 原子事务回滚；Doctor 体检扩充至 13 维（新增 `notes-integrity`、`pet-chat-integrity`、`voice-readiness`、`hotkey-sanity`）并接入 `healSystem` 一键修复。

### 回归测试与验收
- `plugins/magpie-hud` **318/318**、`desktop-rust` `cargo test --release` **53/53**、`npm run check`（80 会话 0 违例，tarball 591 KB < 1 MB，0 条 `DEP0190` 警告）、`npm run smoke:hud` 冷启动 233ms 全部通过。

## 0.3.5 — 2026-12-14

围绕「热路径提速、HUD 交互与视觉闭环、小鹊桌宠 v3.0 物理手感与待办伴侣、8 维系统健康体检与一键自愈」进行全链路升级。

### 性能优化（热路径提速）

- **增量尾读请求账簿（`lib/usage/ledger.mjs`）**：引入 `(path, size, mtimeMs, pricingSig)` 内存索引缓存；`usage.jsonl` 未变化时跳过磁盘读取直接倒序切片返回（`ledgerRows("24h")` 稳态 **0.411 ms**）；文件追加增长时仅通过 `openSync` / `readSync` 读取新增尾部字节并解析追加，避免每次全量重读。
- **修复扫描绕过缓存与配置/日志 `stat` 缓存（`lib/usage/tokens.mjs`、`lib/settings.mjs`、`lib/theme.mjs`、`lib/journal.mjs`）**：修复 `scanning === true` 时绕过 15 秒结果缓存的问题，分离账簿与转录扫描缓存生命周期；`tokenUsage("24h", "all")` 稳态从 **87.680 ms** 降至 **0.018 ms**，`tokenUsage("30d", "all")` 首次从 **616.210 ms** 降至 **8.601 ms**（稳态 **0.036 ms**）；为 `readSettings`、`hostTheme`、`Journal` 建立 `(size, mtimeMs)` 内存缓存，写入时同步刷新内存副本。
- **快照预序列化、`ETag / 304` 与心跳限频（`lib/pageservice.mjs`、`webapp/shared/api.mjs`）**：
  - `GET /api/hud-snapshot` 维护 2 秒预序列化 Buffer 与业务状态指纹 `ETag`，HUD 与桌宠携带 `If-None-Match` 命中直接返回 `304 Not Modified`（实测 **4.745 ms**、**0.0 KB** 响应体）；
  - `WEBAPP` 静态资源升级为 `(size, mtimeMs)` 内存 Buffer + `ETag` 缓存（`GET /hud.css` 304 命中 **3.099 ms**）；
  - `beat(root)` 限频至每 3 秒最多落盘一次；新增 `todos` 与 `snapshot` SSE 广播事件。

### 桌面 HUD 视觉与交互闭环

- **五态流体光晕边框（`webapp/hud.css`、`webapp/hud/hud.mjs`）**：新增 `data-aura="idle|working|waiting|alert|offline"` 状态映射——空闲态关闭循环动画降低 GPU 占用，运行态呈现翡翠流光边框，待审批或 429 限流触发双脉冲琥珀警示光环。
- **低闪烁渲染与输入态保护（`webapp/hud/hud.mjs`）**：比对渲染指纹（状态未变跳过 DOM 重建），保留 `.hud-drawer` 滚动位置，并在用户于输入框打字期间延后后台 DOM 重建，避免丢字或焦点丢失。
- **抽屉内联指令与缓存态提示横幅（`webapp/hud/mode-bar.mjs`）**：聚焦支持投递的 Agent（DSH / Claude / Codex / OpenCode / MiMo / Gemini / Qwen）时直接在桌面抽屉内展示快捷指令输入框（回车投递）；本地服务短暂失联时顶部显式提示当前为缓存快照并提供「立即重连」按钮。

### 互动桌宠「小鹊」v3.0（物理手感、睡觉模式与桌面待办）

- **第 5 套旗舰皮肤与阻尼眼动追踪（`webapp/pet/skins.mjs`、`webapp/pet/pet.mjs`）**：新增「**星轨灵鹊（mecha）**」皮肤（鎏金星盘光环 + 翡翠晶核）；为全部皮肤加入 `<g class="pet-pupils">` 阻尼眼神追踪（`d / (d + 120)` 衰减，指针静止 1.5 秒自动停止 `rAF` 降低空闲 CPU 占用）。
- **Q 弹物理挤压与打盹勿扰模式（`webapp/pet/pet.mjs`、`webapp/pet.css`、`webapp/app/view-settings.mjs`）**：移植 `squashScale` 挤压回弹曲线到点击、摸头、唤醒与任务完成反馈；新增持久化打盹勿扰模式（快捷键 `S` / 浮坞 / 右键 / 单击唤醒 / 设置页开关）与 6 档工作状态联动播报。
- **桌面常驻待办清单（`lib/todos.mjs`、`/api/todos`、`webapp/pet/pet.mjs`）**：新增 `~/.magpie-agents/todos.json` 原子存储与 `/api/todos` 路由，桌宠快捷卡内置「管家 / 待办」双标签页（快捷键 `D`），支持高优先级 `!` 标记、回车新增、一键勾销与清理已完成项。

### 8 维系统健康体检与一键自愈中心 + Rust 原生壳升级

- **8 维体检与一键自愈（`lib/lifecycle.mjs`、`/api/doctor`、`/api/doctor/heal`、`install.ps1`、`install.sh`）**：落地 `runDoctor()`（实测 **8.425 ms**）与 `healSystem()`，覆盖配置文件完整性、桌面引擎 `.failed` 标记清理与重启、三路 Agent 钩子漂移同步、通道碎片与超期审批卡清理、损坏 JSON 缓存重建、旧版本二进制目录回收、宿主文件对齐与待办存储校验；同步接入设置页第 8 节可视化卡片及 `install.ps1` / `install.sh` 的 `doctor` / `heal` 子命令。
- **Rust 原生壳升级（`desktop-rust/src/{http.rs,settings.rs,tray.rs,open_url.rs,main.rs}`）**：后台 2 秒设置轮询支持响应体未变化跳过 JSON 反序列化；`PetDragWatch` 升级为 `16ms` 瞬时松手检测 + 后台线程写回坐标；系统托盘新增「桌宠小鹊 打盹 / 唤醒」与「系统体检与一键自愈」入口。

### 回归测试与验收

- 新增 `test/v5-upgrade.test.mjs`（覆盖增量账簿尾读、待办 CRUD、`ETag / 304` 快照与静态资源缓存、8 维体检自愈及 `mecha` 皮肤/睡眠设置清洗）；`magpie-hud` **268/268**、`desktop-rust` `cargo test` **27/27**、Release 编译与 `--selftest-chrome` / `--selftest-clickthrough` 通过，`npm run check`（80 条真实会话 0 违例，包体 435 KB < 1 MB）通过。

## 0.3.4 — 2026-12-06

修掉「点『下载并启用桌面 HUD』只弹一句 `Failed to fetch`」的现场故障。

### 修复

- **引擎下载改为异步受理**：`POST /api/desktop {action:"download"}` 之前把整个下载 `await` 在同一个 HTTP 请求里 —— 单文件 fetch 超时 45 秒、Windows 还要多下 `WebView2Loader.dll`，Magpie 的反代与浏览器自身会先断开，页面只剩一句没有上下文的 `Failed to fetch`（无进度、无真实原因）。
  - 现在服务端立刻返回 `202 {accepted:true, download:{state:"downloading"}, status}`（实测 **84 ms**，原先几十秒），下载在后台跑；
  - 并发点击不会起第二个下载（`download.state === "downloading"` 时返回 `alreadyRunning:true`）；
  - 后台任务结束通过 SSE 广播 `desktop` 事件（`started` / `failed`），页面据此收尾。
- **前端新增 `pollDesktopDownload()`**：点按钮后每 1.5 秒读 `GET /api/desktop` 的 `download.state`，按钮文案随状态变化（`下载中… N KB` → `重启浮窗` / `重试下载`），失败时把真实 `download.error` 弹出来，而不是 `Failed to fetch`。
- **`actions.getDesktop()`**：只读一次 `/api/desktop`、**不**触发整页重渲染（重渲染会把正在轮询的按钮换掉，进度就断了）。
- **SSE 增加 `desktop` 事件订阅**（`shared/api.mjs`），下载完成/失败即时反映到设置页。

### 回归测试

- 新增 `test/desktop-download.test.mjs`：断言 `POST /api/desktop {action:"download"}` **必须在 4 秒内返回 202/200 且 `accepted:true`**（真下载要几十秒，等于把「再次阻塞」钉死在测试里）；并断言 `GET /api/desktop` 暴露合法 `download.state` 供页面轮询。

### 验收

`magpie-hud` 254/254、`magpie-nest` 300/300、`npm run check` 8 项门禁全绿；包体 408 KB < 1 MB。

## 0.3.3 — 2026-12-05

`0.3.2` 的收尾版本：把「页面空白却没有任何报错」这一类故障彻底堵死，并补齐发布门禁。

### 修复与加固

- **新增启动守卫 [`webapp/boot-guard.js`](../webapp/boot-guard.js)**：普通脚本（非 ES module，因此不会被别的模块语法错误带死），监听 `error` / `unhandledrejection`，并在 **6 秒内页面仍未渲染**时，直接在页面顶部画出「鹊楼页面没能加载起来 + 原因 + 升级指引」。`0.3.1` 那种「HTML 200、服务在跑、界面全白、宿主零日志」的静默失败从此会自报家门。
- **`app.html` 在 `app.js` 之前引入守卫**，并在 `lib/pageservice.mjs` 的静态白名单登记 `boot-guard.js`（CSP 无 `unsafe-inline`，守卫必须是独立文件）。

### 发布门禁（第三项）

`tools/check/packaging.mjs` 现在强制三项，任一不过直接发版失败：

1. 包内每个前端脚本逐个 `node --check`（`0.3.1` 的重复 `const modeSeg` 会被拦下）；
2. 页面不得含根绝对资源路径（Magpie 反代到 `/_magpie/...` 时会 404）；
3. `app.html` 必须引用启动守卫且包内确实带该文件。

### 回归测试

- `test/webapp-assets.test.mjs` 新增两条：守卫必须排在 `app.js` 之前且必须是普通脚本；`/boot-guard.js` 必须能从页面服务白名单取到 200。

### 验收

`magpie-hud` 252/252、`magpie-nest` 300/300、`npm run check` 三项门禁全绿；npm 包体 406 KB < 1 MB。

## 0.3.2 — 2026-12-05

修掉 `0.3.1` 从 npm 安装后「页面全白 + 没有 HUD」的现场事故，并把这类问题变成发布前必拦的门禁。

### 修复

- **整页空白（npm 装法独有）**：`webapp/app/view-settings.mjs` 在同一函数作用域里用 `const` 重复声明了 `modeSeg`，整个模块抛 `SyntaxError: Identifier 'modeSeg' has already been declared`，静态 `import` 链从 `/app.js` 起全部断掉 —— 导航 0 项、状态永远「连接中…」、正文空白。已改名 `updateModeSeg`。
- **反代下资源 404**：`app.html` / `hud.html` / `pet.html` 原先写根绝对路径（`/app.css`、`/shared/tokens.css`、`/app.js`）。直连 `127.0.0.1:3477` 正常，但 Magpie web 把页面反代到 `/_magpie/plugin/<token>/_magpie/service/` 时这些路径打到 Magpie 自己的 GUI 上 404，样式与模块全丢。现在全部改为相对路径，页面内跳转统一走 `shared/api.mjs` 的 `pageUrl()`（保留反代前缀）。
- **插件装载超时导致 HUD 不启动**：宿主重启后旧 host 进程还占着 `127.0.0.1:3477`，旧 `startPageService` 会硬等 12 次退避（≈8.6 秒），叠在 `bridgeEngine` 之上顶爆 Magpie 的 20 秒装载超时，于是插件被判「load didn't finish in 20s」，桌面 HUD 也不再拉起。现在端口被占时先用 `/api/lifecycle` 的独有形状做身份探测：是自家服务就**直接复用**（秒级），不是才短退避重试（总预算 ≤1 秒），并在错误里说清「端口被其他程序占用」。

### 新增发布门禁

- `tools/check/packaging.mjs` 增加两项：**包内每个前端脚本逐个 `node --check`**（语法错误不许发版）、**页面不得含根绝对资源路径**。
- 新增 `test/webapp-assets.test.mjs`：前端模块语法、页面相对路径、`pageUrl()` 反代前缀三条回归。
- 新增 `pageservice.test.mjs` 两条：端口被自家服务占用必须秒级复用；被外人占用必须如实报错。

### 验收

`magpie-hud` 251/251、`magpie-nest` 300/300、`npm run check`（0 违例 + 门禁全过）全绿；真实浏览器验证七个视图全部渲染、控制台 0 错误。

## 0.3.1 — 2026-12-02

面向全量本地 Agent 生态与工业级桌面的完整闭环版本，统一 `magpie-hud` 与 `magpie-nest` 为 `0.3.1`。

### 桌面 HUD 与互动桌宠

- **四形态桌面 HUD（`desktop-rust` + `webapp/hud/`）**：支持 **灵动药丸（bar）/ 刘海双翼（notch）/ 圆形星环（orb）/ 侧边竖条（dock）**，实时显示活跃 Engine、24h Token/花费与额度轮播。
- **零延迟四边磁吸与横竖自适应**：16ms 拖拽采样 + 鼠标松手瞬时 settle，支持上下左右四边阈值可配吸附；拖贴屏幕左/右缘或左上/右上角自动切换为 1:1 全功能 `dock` 竖条并原子缩放（Win32 单次 `SetWindowPos` 同步边界与最小尺寸放开至 `56×40`），拖回中央自动恢复横条。
- **独立互动桌宠「小鹊（Pip）」**：多皮肤动态矢量形象，支持审批/提问头顶自动气泡与圆形 Engine 快捷环。
- **Rust 失联守卫与无锁退出**：`settings::try_fetch` 连续失联超过 `MAX_MISSED_POLLS`（~16s）优雅退出（退出码 0），彻底解决 Windows 下卸载/更新时的 `.exe` 文件锁与孤儿窗口；单实例复用退出不再误报 `.failed`。

### 多源情报雷达、3D 算力小票与全引擎通道

- **多源重置监控与 AI 情报雷达（`lib/intel/` + `/api/intel`）**：聚合 AIHOT、Si Reset（`si.160410.xyz`）、官方 Statuspage、OpenRouter、Hacker News 与 Hugging Face，交叉对比 Antigravity / Codex / Claude 重置预告与确认动态，支持 AI 日报、热点榜、Token 羊毛检索与故障自动容灾；活跃官方重置预告自动并入 HUD 与桌宠轮播（标有「公告」徽章，与个人额度严格区分）。
- **双口径用量与 3D 热敏算力小票**：支持全本机 + 网关与纯网关双口径切换，提供复古热敏纸 / 暗夜赛博双主题可拖拽/可打印算力小票。
- **三路 Agent 钩子自动接入、同步与安全卸载**：支持 DSH、Claude Code 原生 Hooks 与 OpenCode Observer，状态精准区分「在线 · 最新 / 已接入 · 最新 / 有新版可更新 / 检测到客户端 · 未接入 / 未检测到安装」，新增 `syncInstalledHooks` 与 `uninstallAllHooks`。

### 标准化安装、更新、自动更新与安全卸载体系

- **核心生命周期引擎（`lib/lifecycle.mjs` + `/api/lifecycle/*`）**：对齐宿主 Magpie 的 `plugins.json`、`settings.json`（`updateEvery`/`chinaMirror`）与 `plugin-updates.json`，诚实识别 `npm` / `github` / `local-git` / `local-dir` / `unregistered` 安装形态；支持 `npmmirror`/`npmjs`/`GitHub Releases` 多源检查更新、安全停锁升级、Git 脏工作区保护、配置 JSON 导出/导入/恢复默认与 4 步干跑预览安全卸载向导（默认保留个人数据）。
- **跨平台标准脚本**：[install.ps1](../../install.ps1) / [uninstall.ps1](../../uninstall.ps1) / [install.sh](../../install.sh) / [uninstall.sh](../../uninstall.sh) 支持 `install` / `update` / `uninstall` / `status`。

### 验收

`cargo test` 27/27、`cargo build --release` 0 警告、`magpie-hud` 243/243、`magpie-nest` 300/300、`npm run check`（`honesty.mjs` 0 违例 + `packaging.mjs`）全绿。

## 0.2.x 历史归档 — Codex 事件真值与 token 源修复（2026-11-18）

「多 agent 状态没实现、token 计量不完善」的落地：本机 `~/.codex/sessions` 实测 763 个会话，
543 个是 `.jsonl.zst`（zstd 压缩），而旧扫描只认 `.jsonl`——Codex 会话一个都扫不到。

### 新

- `lib/truth/codex-fold.mjs`：Codex 事件 reducer（`task_started`/`task_complete`/
  `turn_aborted` 判 turn 开关，`custom_tool_call(_output)` 判工具在跑，
  `request_user_input_async` 判「等你回答」；ordinal 缺口/无证据一律 unknown，不猜 mtime）。
- `lib/truth/codex-collect.mjs`：读 Codex 转录（`.jsonl`/`.zst`/`.zstd`）尾部窗口折叠，
  输出与 DSH `sessionTruth` 同构的 `phase/state/rule/evidence`（`source.kind="transcript"`）。
- `test/codex-truth.test.mjs`：12 个场景（turn 开/收、用户消息、工具挂起、等输入、
  中断清理、ordinal 缺口、幂等、`.zst`/明文文件真值）。

### 修

- `sessions.mjs`：Codex 会话扫描支持 `.jsonl.zst/.zstd`；状态改由事件真值判定
  （真值走 `metaOf` 的 (mtime,size) 缓存 + 后台补全队列，763 个会话不拖 8 秒轮询）；
  `truthSource` 认 `transcript` 为可证伪来源；缓存版本 3→4。
- `usage/tokens.mjs`：修 `byModel` 的 output 恒 0 bug（model 计数拆成 [in, out]）；
  Codex 支持新 `token_usage_record` 格式（`input/cached/cache_write/output/reasoning`）
  与旧 `token_count`；转录源可读 `.zst/.zstd`。
- `clients.mjs`：Codex 状态源 `mtime → events`，徽标「近似 → 证据」。
- 测试环境隔离（预存缺陷）：DSH 宿主把 `DSH_HOME` 带进测试进程，「空环境」测试会扫到
  真实 `~/.dsh/sessions`。`tools-contract.test.mjs` 的 `withHome` 与 `tools.test.mjs`
  补隔离/钉死 `DSH_HOME`（及 `CODEX_HOME`/`CLAUDE_CONFIG_DIR`/`GEMINI_CLI_HOME`）。

### 验收

`node --test test/*.test.mjs` 199/199（含新增 codex 真值 12 项），仓库根 `npm test`
全插件通过。

## 0.2.x 历史归档 — 桌面 HUD 换成页面外壳（2026-11-16）

「桌面上没看到页面」「太丑太模糊」的直接修法：不再用 canvas 手绘，改成 tao + wry 开一个
无边框透明窗口，里面加载插件自己的 `webapp/hud.html`。

### 新

- `webapp/hud.{html,css,js}`：52px 状态栏（在跑数 / 客户端 / 待批 / 24h token / 24h 成本 / 最满额度环 / 展开）
  + 展开面板（在跑会话可点进面板、待批审批就地批准/拒绝、汇总、打开完整面板）；`?expand=1` 直接展开。
- 窗口高度由页面内容决定：页面发 `{cmd:"resize", h}`，外壳 clamp 40–900 后改窗；设置里的 `height` 只当初始值。
- 托盘新增「点击穿透（开 / 关）」。
- 页面服务白名单加 `hud.html` / `hud.js` / `hud.css` / `icon.svg`（白名单外仍 404）。
- `tools/dev/hud.mjs --port N`：本机起服务并拉 HUD 的预览入口（`--no-hud` 只起服务）。
- `package.json` 的 `files` 加 `desktop-rust/WebView2Loader.dll`——漏了它装完 HUD 起不来；
  `tools/check/packaging.mjs` 为这条单列一项检查。

### 修

- **拖动落点写不回去**：tao 重写时丢了「页面发 drag → 主循环装观察器」这一步，`drag` 永远是 `None`，
  拖完不会落盘。补上后停稳 600ms 写回 `/api/settings`（`position=custom`）。
- **页面整段不执行**：`hud.js` 里的 `const ipc` 与 wry 注入的全局 `ipc` 重名 →
  `SyntaxError: Identifier 'ipc' has already been declared`，窗口里只剩「—」。改名 `bridge` 并整段包 IIFE。
- 补回被误删的 `$` / `el` 两个辅助函数（`ReferenceError` 同样会让整页停在占位符）。
- `platform.rs` 的 `set_click_through` 读扩展样式时运算符链写错（`prev != -1 && … == on`），改为读回 EXSTYLE 核对目标位。
- 状态栏上的口径标签写实：`tok / 24h`、`24h`（`/api/tokens` 默认是滚动 24 小时，不是自然日）。
- WebView2 用户数据目录指到 `%LOCALAPPDATA%\magpie-hud\webview`，不再往插件目录写几百个缓存文件。

### 验收

`cargo test --release` 22/22、插件 187/187、`npm run check`、`packaging` 全过；
真机：`576x62` 收起 / `576x189` 展开、拖 −120/+80 后设置变 `x=280 y=380`、`POST x=400 y=300` 两秒内跟随。
详见 `docs/magpie-hud-verification.md` §零。

## 0.2.0 — 2026-11-16

v7 方案 P0–P6 一轮落地。每一处都对应一个「面板上看起来没事、其实在骗人」的具体毛病。

### 诚实性

- 只有写入时间的会话不再假装知道在跑没在跑：`source.kind === "mtime"` 的行 `phase` 一律 `unknown`，并给闭集原因（`no-truth-source` 等）；界面按证据等级分三档（证据 / 在线 / 近似）。
- 新增 `tools/check/honesty.mjs`：扫这台机器上真实会话，违例项退出码 1（无来源、mtime 声称状态、unknown 没原因、原因写成散文）。

### 额度

- 新增 `lib/usage/arbitrate.mjs`：同一窗口多源按 `observedAt` 取最新，同秒本地直连优先；结构不符只降级那一条源；读不出百分比 → `unknown`，不落 0。
- `/api/quotas` 增加 `windows` 与 `arbitration{sources,conflicts}`；面板标「N 源」「不一致」「读不出百分比」。

### 计价

- 新增 `lib/usage/pricing.mjs`：价格快照按事件时刻生效，历史成本换价后不变；同 `effectiveFrom` 不覆盖。
- 成本行带 `cost.quality{exact,backfilled,approximate,unknown}` 与 `costSnapshot`；查不到价格记 `usd: null`，不写 0。

### 桌面 HUD

- 单实例：命名互斥（`Local\magpie-hud-<port>`），第二个实例把已有窗口前置后退出；崩溃时内核释放，不留死文件。
- 摆位：按显示器**工作区**（`GetMonitorInfoW` 的 `rcWork`）clamp，留 8px；物理 → 逻辑像素折算修好高 DPI 偏移；`custom` 也 clamp。
- 拖动松手把 `(screen, x, y, w, h)` 写回设置。
- 修：建窗那一刻 `set_outer_position` 在 Windows 上被忽略（窗口还没 map），服务连不上时窗口停在占位坐标；第一轮事件循环补一次摆位。
- `started: true` 的含义收紧为「子进程已创建、拿到 pid」；面板设置页显示「桌面 HUD」真实状态（运行中 / 已关闭 / 启动失败 + 退出码 / 没有可执行文件）并可一键重试（重试会先删 `.failed` 标记）。
- 新增 `tools/bench/hud-smoke.mjs`：冷启动出窗 ≤3s、重复启动只剩一实例、窗口在工作区内留 8px、`started` 的进程状态可判定。

### 工具面

- 五个工具（`list_sessions` / `send_message` / `start_session` / `get_message` / `list_quotas`）各有三条契约断言（能用 / 拒绝 / 不可用），共 15 条，全部走 `AGENTS_TOOLS`。
- `start_session` 描述补全状态集：`started` / `refused` / `uncertain`（CLI 起不来或没报 job id —— 是的，确实不知道起没起）。

### 打包与 CI

- `package.json` 的 `files` 覆盖 `desktop-rust/` 与 `desktop-native/`，wails 时代的 `desktop/` 不再发布。
- 新增 `tools/check/packaging.mjs`：`files` 白名单、tarball 里 exe 存在且大小一致、解开的包能脱离仓库独立 `import`。
- 新增脚本：`npm run check`（诚实性 + 发布包）、`npm run smoke:hud`（桌面冒烟）。
- PR 上跑 `npm test` 与 `npm run check`；推 `hud-v*` 标签产出三平台二进制并把 tarball 附到 Release。

### 浸泡

- 采样改固定容量环形（20,000），不再无界增长；每 10s 写心跳；`status.mjs` 用 pid + 心跳 mtime 双判。
