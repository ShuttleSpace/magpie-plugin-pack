# 鹊枢 X（Magpie Hub X）全景产品与技术架构总方案（uni-app x + 微信小程序 + 灵动岛 + 穿戴中枢）

| 元数据项 | 规范定稿值 |
| :--- | :--- |
| **文档状态** | **架构定稿（M0 同步开工）** |
| **作者与官网** | **鸿枫 / hongmaple** · https://scale-os.hongmaple.top/ |
| **商业授权邮箱** | `2496155694@qq.com`（微信号：`mapleCx330` · QQ：`2496155694`） |
| **技术交流 QQ 群** | `628043364`（仅限技术交流，商业授权请走邮箱、官网或联系作者微信/QQ） |
| **自媒体主页** | X (Twitter): https://x.com/hongmaple0820 · B 站: https://space.bilibili.com/435181713 · 微信公众号「鸿枫技术栈」 |
| **目标形态** | 独立多端仓库 `E:\project\maple\magpie-hub-x`（`uni-app x` App + 微信小程序 + E2EE 中继 + `magpie-hubd`）与既有 `plugins/magpie-hud` 零破坏共存 |
| **核心理念** | **零假闭环 · 状态绝对诚实 · 零配置侵入 · 端到端零知识加密** |

---

## 1. 现状盘点与待补齐缺口

既有的 [magpie-hud](file:///e:/project/maple/magpie-plugin-pack/plugins/magpie-hud/index.mjs) 已打通 105+ Agent 动态探测、27 类会话扫描、Truth 诚实状态折叠、多源额度仲裁、双口径 Token/费用账簿、多源情报雷达、反混淆高危命令围栏、小鹊桌宠 6 套 SVG 皮肤 + 白名单安全皮肤包以及 10 个 MCP 工具。

面向「移动与小程序超级 Agent 中枢」，必须补齐 5 大能力边界：
1. **跨网 E2EE 远控**：从 `127.0.0.1` 拓展至「LAN / Tailscale / 零知识 E2EE 中继 / 反向 SSH」4 轨自适应连接，原生支持扫码配对与多主机聚合管理。
2. **全链路阻塞式审批**：将 Claude Code 等客户端的 `PermissionRequest` Hook 从“只读观察提醒”升级为阻塞式双向审批桥（支持远程允许/拒绝并附纠偏理由，超时或离线自动 fail-open 防卡死）。
3. **会话全流程与工作区**：支持会话新建、安全删除、原生/交接包分叉（Fork）、时间线树、运行中插话/排队/取消、Git Worktree 隔离舱与普通目录双一等工作区、文件预览/行级 Diff 与 512 KiB 分块上传、零污染隐藏 Git Ref 检查点。
4. **多 Bot × 多群组协同引擎**：持久化 Bot 绑定单一 Agent 平台（Claude/Codex/Gemini/OpenCode/DSH/自定义 ACP 等），群组 = 项目工作区，严格三态零回声消息协议 + SQLite 等待栅栏 + 有向等待图判环 + 3 步无进展自动暂停。
5. **移动端灵动岛 + 桌宠「小鹊」 + 手环 + 实时语音**：`uni-app x`（Android/iOS/HarmonyOS NEXT 原生渲染 + 微信小程序）+ 6 个 UTS 原生插件 + Tier-1/Tier-2 双层穿戴架构 + 三轨低延迟语音中枢。

---

## 2. 七大参考项目「吸收—避坑—合规」矩阵

| 参考项目 | 许可证 | 精准吸收的核心设计 | 坚决避开的短板 / 合规红线 |
| :--- | :--- | :--- | :--- |
| **Orca** (`tmp/orca`) | MIT | Director + Cell 出站中继与 9 态 Splice 状态机；直连/中继并发竞速；v2 加密压缩帧；能力协商与版本熔断；Git Worktree + 普通文件夹双一等公民；零明文日志 Push 网关 | 不引入重型 Electron 桌面壳；所有配对与隧道协议按 `magpie://` 独立实现 |
| **DS-Bot** (`tmp/DS-Bot`) | Apache-2.0 | 本地 CLI 封装为标准 Bot（通过回环 MCP 获团队工具）；群聊三态零回声协议（`visible`/`invite`/`call`）+ `coordination.sqlite` 等待栅栏 + 判环 + 3 步无进展自动暂停；宿主单一真源「需要你」收件箱；4 模远程传输 + Noise IK E2EE；V2 风险审批与 `imageRef` 头像缓存 | 不修改任何 Agent 自身供应商配置与密钥；手机端主动支持完整会话列表与分叉管理 |
| **dsh-Go** (`tmp/dsh-Go`) | **AGPL-3.0** *(仅黑盒思想借鉴)* | 移动端宠物设计原则（状态指示器、零后台调模型、输入框上沿 Perch 站位、物理像素对齐、App 内气泡替代横幅）；Android 悬浮宠（贴边/10s 淡化/30s 半藏探头）与 iOS PiP 画中画宠；`AgentHub` 主机持有活体、`clientMessageId` 幂等、`(instanceId, turnToken)` 围栏取消；`speakable()` 过滤代码 + 端上流式 ASR | **AGPL 红线：零源码/零资产复制**，全部采用 Node/UTS/Swift/Kotlin/ArkTS 洁净室独立重写；不在手机本地跑重型 Node/Ubuntu 运行时 |
| **agent-hud-open** (`tmp/agent-hud-open`) | Apache-2.0 | 桌面/手机/手表三位一体；额度语义呼吸光晕；会话时间线分支树；抬腕语音建会话与回复回传 | 不绑定单一 Apple iCloud 生态，全平台跨网同步 |
| **dsh-pet** (`tmp/dsh-pet`) | MIT 代码 *(素材禁商用)* | 手机重力倾斜 + 摇一摇抛掷 + 碰撞震动；单源版本号 `counter` + 占用锁；对外开放 Pet 控制 API | **坚决不做**每 5 分钟调一次模型闲聊；不用其禁商用素材 |
| **Coopanion** (`tmp/Coopanion`) | **AGPL-3.0** *(仅黑盒思想借鉴)* | 4 档分级确认与打断安全模型；头顶意图微图标；高/中/低三档动态减弱无障碍 | **AGPL 红线：零代码/零资产复用** |
| **freefall** (`tmp/freefall`) | MIT | `~1ms` 本地零模型语音指令文法；6 段延迟时钟遥测；原生 Realtime / Live Mode 工具调用架构 | 默认不开启高危鼠标键盘代操作 |

---

## 3. 总体四层架构（端—网—核—腕）

1. **交互层（`apps/mobile-uniappx`）**：基于 `uni-app x` 构建 Android（Kotlin）、iOS（Swift）、HarmonyOS NEXT（ArkTS）全原生客户端及微信小程序（`mp-weixin`）。核心业务与状态流 85% 共享，15% 系统级能力（Noise IK 硬件加速、灵动岛/实况窗、悬浮宠/PiP、后台保活通知、PCM 语音/WebRTC、BLE/穿戴通信）封装于 6 个精悍 UTS 原生插件。
2. **传输层（`packages/protocol` + `packages/relay-server`）**：
   - 基于 X25519 双 DH 握手 + `HKDF-SHA256` 双向会话密钥 + 单调计数 ChaCha20-Poly1305 AEAD + `zstd` 阈值压缩帧（v2）。
   - App 端支持 LAN/mDNS、Tailscale Serve、E2EE 中继、反向 SSH/CF Tunnel 并发竞速；微信小程序遵循合规域名约束走备案 `wss://` 零知识盲转中继（Cloudflare Workers + Durable Objects 或自建 Docker 单容器）。
3. **主机真核层（`services/magpie-hubd`）**：
   - 复用 `plugins/magpie-hud/lib/**` 真实引擎（27 扫描器、Truth 折叠、额度仲裁、情报雷达、反混淆风控、通道读写、待办/便签/小鹊对话），绝不另起空壳。
   - 增量扩展：`DeviceRegistry`（SQLite WAL + 公钥固定 + OTP 扫码）、`WorkspaceManager`（Git Worktree + Folder + 分块上传 + 零污染隐藏 Git Ref 检查点）、`BotGroupEngine`（`coordination.sqlite` 三态零回声群聊 + 判环 + 3 步停滞暂停）、`UnifiedInboxEngine`（`decide/fix/suggest` + 跨端单调栅栏锁 + 高危门禁）、`VoiceGrammar`（1ms 零模型指令文法）。
4. **插件轻桥层（`plugins/magpie-hud`）**：
   - 严守 `index.mjs` 单插件导出契约与 `< 1 MB` npm 打包红线，升级 Claude Code `PermissionRequest` 阻塞式审批桥与 `answerAsk` 单调幂等校验（防多端并发误批）。

---

## 4. 移动端 HUD 5 Tab 信息架构与平台边界

- **Tab 1 · 指挥台（Cockpit）**：顶部多主机胶囊切换 + 全局待批角标；置顶「需要你」手势审批卡片（右滑放行低危 / 纠偏拒绝 / 高危强制生物识别）；实时工作台；KPI 矩阵；热敏交接小票。
- **Tab 2 · 协作（Collab）**：项目群（Group = Workspace）与单平台 Bot 通讯录；聊天页支持 `@Bot` 并发唤醒、模型/思考/权限切换、`/` 斜杠指令、文件/拍照分块上传、语音听写/实时通话，以及脚踩输入框上沿的「小鹊」Perch 形态。
- **Tab 3 · 会话（Sessions）**：全机 27 类会话全生命周期管理（新建、分叉、时间线分支树、安全删除、插话/排队、取消、Worktree/Folder Diff 审查、隐藏检查点一键回滚）。
- **Tab 4 · 算力（Compute）**：套餐额度（同心环/速率/429 冷却/防爆建议）+ 用量花费（双口径核对/热力图/ROI 回本倍率）+ 情报雷达（官方重置对比/AI 日报/免费羊毛/源健康）。
- **Tab 5 · 我的（Profile）**：设备集群与配对管理、小鹊工坊（6 皮肤/Pack/待办/便签/物理传感开关）、灵动岛与手环设置、三轨语音与隐私设置。

---

## 5. 灵动岛、桌宠与智能手环双层适配规范

- **灵动岛 / 实况窗（`magpie-island-uts`）**：iOS `ActivityKit + WidgetExtension`（Payload ≤ 4KB，APNs `liveactivity` 唤醒）；Android `Live Updates` / 厂商实况胶囊 + 可展开 `RemoteInput` 富通知 + 可选悬浮药丸；HarmonyOS `Live View Kit` + 万能桌面卡片；微信小程序页内全局吸附悬浮药丸。
- **移动端小鹊（`magpie-pet-uts`）**：复用 6 套矢量皮肤 + `Pack v1`；App 内 Perch 站位 + 重力倾斜/摇一摇抛掷 + 一屏只提醒一次；Android 可选 App 外悬浮宠（10s 淡化 60%、30s 半藏探头、禁放无上下文盲批按钮）；iOS 利用 `AVPictureInPictureController` 实现画中画系统级伴随宠。
- **智能手环双层协议（`magpie-wearable-uts`）**：
  - **Tier-1（零安装通用层）**：覆盖 95%+ 现售手环/手表，通过结构化短标题（≤12 字）+ 系统通知 Action / `RemoteInput` 实现抬腕看状态与低危放行；**中高危/高危物理剔除批准按钮**。
  - **Tier-2（旗舰腕端微应用）**：`Magpie Wrist Packet v1`（≤256 字节 JSON，硬编码 `rk >= 2` 禁止腕上渲染批准键），支持小米 Vela 快应用、华为 HarmonyOS Watch、Apple Watch 独立看盘、摩斯触觉波形与抬腕语音下发任务。

---

## 6. 三轨低延迟语音中枢

- **L0 零模型指令文法（~1ms）**：确定性匹配“批准/拒绝/停止/查额度/切群/记待办”，命中后经安全围栏秒级执行并语音回执。
- **L1 流式听写**：16kHz PCM 双门限 VAD 端点检测，App 端优先离线端上流式 ASR（Sherpa-ONNX），降级主机/云端流式转写 API。
- **L2 实时语音通话**：原生 STS 通道（Gemini Live / OpenAI Realtime，由主机签发短效 Ephemeral Token）与任意文本 Bot 级联通道（`speakable()` 过滤代码块与长表格 + 首句 ≥8 字流式 TTS），全程支持 Barge-in 开口即打断。

---

## 7. 分阶段交付路线图（M0 → M5）

- **M0（契约与底座闭环）**：冻结 `packages/protocol`；完成 `magpie-hud` 阻塞式 Claude 审批桥；交付 `relay-server`（Node/Docker/CF Worker）+ `magpie-hubd` 核心网关/群聊协作/工作区引擎 + 全链路 E2E 测试 + `uni-app x` 工程骨架与 6 个 UTS 插件。
- **M1（核心驾驶舱 + 多机控制 + Tier-1 手环）**：全量 HUD 7 面板移动端 5 Tab 落地、微信小程序首发、Android/iOS 原生通知快捷批复。
- **M2（全流程会话 + Worktree + 多 Bot 群组）**：Claude/Codex/ACP/CLI 满血驱动、分叉树、检查点回滚、行级 Diff 批注、多 Bot 并行群聊。
- **M3（灵动岛 + 移动端小鹊）**：iOS ActivityKit / PiP、Android 实况胶囊与悬浮宠、鸿蒙实况窗真机闭环。
- **M4（三轨实时语音 + Tier-2 腕端微应用）**：L0/L1/L2 语音通话与小米 Vela / 华为 Watch / Apple Watch 微端交付。
- **M5（生态开放与 GA 发布）**：皮肤与主题工坊、6 时钟性能压测、全端自动化构建与开源发布（遵循作者「鸿枫 / hongmaple」规范）。
