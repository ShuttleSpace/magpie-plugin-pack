# 鹊楼 HUD & 小鹊桌宠 v8 架构迭代详细设计方案

> 生成日期：2026-12-15  
> 状态：设计定稿（待拍板后分 Lane 施工）  
> 前置研究：`docs/magpie-hud-v8-reference-research.md`  
> 目标工程：`E:\project\maple\magpie-plugin-pack\plugins\magpie-hud`  
> 硬性工程红线（遵循 `.agents/rules/never.md`）：
> 1. **零新增依赖**：不改动 `package-lock.json` 与 `desktop-rust/Cargo.lock`；
> 2. **入口契约不变**：`plugins/magpie-hud/index.mjs` 只导出插件函数；
> 3. **诚实与质量门禁**：全量 `npm test` + `npm run check`（`honesty.mjs` / `packaging.mjs`）+ `cargo test --release` 必须全绿。

---

## 一、总体升级目标（对应四大核心需求）

1. **语音系统彻底可用且专业化**：打破 WebView2 语音死穴，支持 **一键关闭语音模式**、**全局快捷键按住说话（PTT）**、**连续长语音免提模式（VAD 自动分段不断句）**、**实时音量电平与边说边出字**、**TTS 播报与气泡同步**。
2. **HUD 形态收敛为严格双形态 + 去 Logo + 极简右侧遥测**：仅保留 **常规屏（`standard`）** 与 **刘海屏（`notch`）**；彻底移除 HUD 上的任何 Logo 与无效抓手；右侧额度/Token/重置预测压缩为极紧凑 **迷你状态环 + 智能单值胶囊（≤ 92px）**，零冗余占地。
3. **整体 UI 与交互高级感跃升**：构建 **单击 / 双击 / 长按 / 右键 / 滚轮 / 全局快捷键** 六维立体交互矩阵；引入平滑几何过渡、`HoverMachine` 防误触状态机、无抖动抽屉与玻璃态层次光影。
4. **桌宠「小鹊」灵动度与伴侣能力全面进化**：移植真实物理抛掷与速度挤压引擎、8 态工具级导演反馈、二分平衡气泡、便签/专注番茄/待办三合一轻工坊，以及全覆盖的可视化设置中心。

---

## 二、模块 1：全新零依赖全链路语音引擎（Voice v2）

### 2.1 核心架构（解决“不可用 / 无法关闭 / 无热键 / 无长语音”）

```text
[麦克风 AudioWorklet 16kHz PCM16 20ms帧]
        │  (前端仅采集 + 实时电平条 + 300ms误触拦截 + 80ms尾音补齐)
        ▼  HTTP Chunk / POST /api/voice/stream & /api/voice/transcribe
[Node 语音服务 lib/voice/index.mjs]
  ├─ 双门限 VAD 切句器 (lib/voice/segmenter.mjs，借鉴 Coopanion)
  │    • preRollMs=240ms（不吞首字）
  │    • dispatchSilenceMs=500ms（提前送转写，藏掉延迟）
  │    • silenceMs=1400ms（长语音续接窗口，不断句）
  │    • maxUtteranceMs=25000ms（长口述自动无缝分段）
  └─ 双引擎识别后端（可设置页切换 + 自动降级）
       ├─ 引擎 A（默认，零配置离线）：Windows 原生流式 SAPI 守护进程
       │    lib/voice/sapi-recognizer.mjs + lib/voice/sapi-worker.ps1
       │    (System.Speech.Recognition，流式出 partial + final 文本)
       └─ 引擎 B（高精度可选）：OpenAI 兼容转写 API
            lib/voice/transcription-api.mjs (44B WAV + fetch POST /audio/transcriptions)
            支持本地 Whisper / FunASR / Groq / OpenAI / 硅基流动
```

### 2.2 四种语音工作模式（支持彻底关闭）

| 模式 (`pet.voiceMode`) | 行为逻辑 | 适用场景 |
|---|---|---|
| **`off`（完全关闭）** | **彻底关闭麦克风权限、销毁 AudioContext、停止 SAPI 守护进程、隐藏麦克风常驻指示，TTS 静音**（仅保留显式手点朗读按钮）。 | 会议/录屏/隐私/零资源占用 |
| **`ptt`（按住说话，默认）** | 按住全局热键（默认 `RightAlt` 或 `Ctrl+Shift+Space`）或长按小鹊/麦克风键即刻收音，松手补齐 80ms 尾音后自动转写发送。 | 高频短指令，绝不误收环境音 |
| **`continuous`（长语音持续监听）** | 单击开启或短按快捷键进入「持续对话模式」：双门限 VAD 自动分段转写、边说边出字，支持连续说数分钟；说话时自动打断小鹊当前 TTS（Barge-in）；再次单击或按 `Esc`/快捷键即刻闭麦。 | 长时间头脑风暴、边写代码边口述任务 |
| **`hybrid`（智能混合）** | 同一热键自动区分：**长按 > 280ms** = 按住说话松手即停；**快按 < 280ms** = 切换长语音持续监听开/关（借鉴 Coopanion `hotkey.ts`）。 | 极客效率最高 |

### 2.3 全局快捷键引擎（Rust 零依赖扩展）
- **改动位置**：`desktop-rust/src/platform.rs` + `desktop-rust/src/main.rs`
- 复用已有 `user32::GetAsyncKeyState`，新增极轻量 `HotkeyWatcher`（每 25ms 轮询配置中的 4 组虚拟键码 + `others()` 防组合键误触）：
  1. **语音快捷键**（默认 `LeftAlt*2` 或 `RightAlt`，支持 `ptt` / `continuous` / `hybrid`）；
  2. **HUD 展开/收起快捷键**（默认 `Alt+Space` 或 `Ctrl+Shift+H`）；
  3. **召唤小鹊到光标旁**（默认 `Alt+Shift+P`）；
  4. **临时暂停鼠标穿透**（保留 `Alt+Shift` 按住）。
- 触发后通过 `webview.evaluate_script("window.__magpieHotkey(...)")` 毫秒级直达前端，无需窗口获得焦点。

---

## 三、模块 2：HUD 双形态收敛、去 Logo 与极简右侧遥测

### 3.1 严格双形态（彻底移除 `orb` 与 `dock`）

| 形态 | 标识 (`hudMode`) | 几何与视觉定位 | 拖拽与吸附规则 |
|---|---|---|---|
| **常规屏模式** | `standard`（兼容旧 `bar` 自动映射） | 悬浮药丸，距屏幕边缘 8px，全圆角 20px，双层微边框高光 + 极柔和环境投影；支持贴顶/贴底/自由悬浮。 | 拖拽靠近顶部/底部自动水平居中或靠角磁吸，**不再强制变竖条**；松手绝不误触展开。 |
| **刘海屏模式** | `notch` | 物理贴顶（`y = mon.y`），上方直角平切融合屏幕黑边，下方 22px 圆角 + 外展肩角；深曜石纯黑底色（亮/暗主题均与物理刘海无缝融合）；中央可调宽安全区（`120–340px`）。 | 仅贴顶居中，支持安全区宽度实时微调；展开时从刘海下方丝滑向下延展。 |

- **清理清单**：
  - 删除或下线 `webapp/hud/mode-orb.mjs`、`webapp/hud/mode-dock.mjs` 的主路径引用；
  - `lib/settings.mjs` 中 `HUD_MODES = ["standard", "notch"]`（旧配置中的 `"bar" | "orb" | "dock"` 在 `sanitize()` 中静默平滑迁移为 `"standard"`，保证向后兼容零报错）；
  - `desktop-rust/src/settings.rs`、`tray.rs`、抽屉顶部控制栏、设置页全部统一为 **「常规屏 / 刘海屏」二元切换**。

### 3.2 彻底去 Logo 与极简右侧遥测设计
- **移除 Logo**：
  - HUD 顶栏（常规屏 & 刘海屏）**零品牌图标、零文字标题、零常驻三点抓手**；整条胶囊空白区域直接可拖拽（光标仅在 `mousedown` 移动 > 6px 或长按 300ms 后进入拖拽态）。
- **右侧极简遥测（收起态目标总宽 ≤ 88–96px）**：
  - 由单一高工艺 **「微环遥测胶囊（Micro Telemetry Pill）」** 承载全部核心数据，取代以往庞大的 `bar-tok` + `bar-quotas` 双区块：
    - **左侧 16px SVG 迷你进度环（借鉴 `agent-hud-open` `UsageRing`）**：实时映射最紧额度百分比与状态色（绿/琥珀/红/灰陈旧），有官方重置预告时外圈带柔和蓝光脉冲。
    - **右侧单行极简数值（`tabular-nums`）**：默认智能优先展示（有预警优先显示最紧剩余如 `18%`，否则显示 24h Token 如 `1.4M`，临近重置显示 `↻2h`）。
    - **零占地交互**：
      - **滚轮上下**：原地丝滑切换视图（`最紧额度 %` ↔ `24h Token` ↔ `折算花费` ↔ `最近重置倒计时`）；
      - **单击**：直接展开抽屉并定位到「额度与用量」Tab；
      - **右键**：弹出紧凑快捷菜单（一键强制刷新额度 / 切换剩余或已用口径 / 开启隐私模糊 / 切换常规屏或刘海屏）；
      - **悬停 300ms**：展示不遮挡操作的结构化轻量悬浮卡（同时列出 24h Token、Top3 额度条、最近重置预测与官方公告）。
- **抽屉排版重构（高级感 & 易用性）**：
  - 顶部精简为单行：左侧 **「常规屏 / 刘海屏」** 二元分段 + 右侧 4 个极简图标按钮（隐私 / 刷新 / 语音总开关 / 设置）。
  - 双 Tab 保持清晰（`工作台` / `额度与重置`），采用统一 8px 栅格间距、更克制的边框对比度、平滑高度插值与 `HoverMachine` 200ms 退出宽限期。

---

## 四、模块 3：六维立体交互矩阵（点击 / 双击 / 长按 / 右键 / 滚轮 / 快捷键）

让每一个视觉元素都“一物多用、符合直觉、无需翻多层菜单”：

| 交互目标 | 单击 (Click) | 双击 (Double Click) | 长按 (Hold ≥ 320ms) | 右键 (Context Menu) | 滚轮 (Wheel) | 快捷键 (Hotkey) |
|---|---|---|---|---|---|---|
| **HUD 空白区 / 刘海安全区** | 展开 / 收起指挥抽屉 | 一键切换常规屏 ↔ 刘海屏 | 进入高精度拖拽定位（带虚线吸附框预览） | HUD 快捷菜单（形态/透明度/隐私/穿透/置顶/打开指挥台） | 调节 HUD 玻璃不透明度（±4%） | `Alt+Space` 显隐/展开 |
| **HUD 单个 Agent 芯片** | 展开并聚焦该 Agent 工作证明与快捷指令框 | 一键前置/启动该 Agent 窗口或终端 | 直接进入对该 Agent 的**语音下发指令**（松手即发！） | Agent 快捷菜单（钉选常驻 / 前置窗口 / 发起新会话 / 查看最新转录） | 在多个 Agent 芯片间横向滚动 | `1`–`6`（展开态）快速聚焦 |
| **HUD 右侧微遥测胶囊** | 展开抽屉并直达「额度与重置」页 | 立即强制刷新额度与会话 | 临时切换隐私脱敏（松手恢复，防旁人窥屏） | 遥测菜单（切换剩余/已用、USD/CNY、强制刷新） | 循环切换展示指标（额度 / Token / 花费 / 重置倒计时） | `R`（展开态）强刷 |
| **桌宠「小鹊」本体** | 唤醒（睡觉时）或展开/收起「快捷环 / 管家卡」+ Q 弹挤压 | 摸头互动（亲密度 +1、开心笑眼、触发随机灵动台词） | **直接按住语音对话**（出现声波环，松手自动识别并回复！） | 弹出**可定制全功能右键菜单**（聊一聊 / 语音模式 / 待办 / 便签 / 专注 / 投喂 / 唤回 / 换肤 / 睡觉 / 穿透 / 设置） | 实时无级缩放桌宠大小（64px–140px，带弹簧回弹） | 全局：`RightAlt` 语音；`Alt+Shift+P` 唤到光标；聚焦：`T`管家 / `M`聊天 / `D`待办 / `N`便签 / `S`睡觉 |
| **桌宠底部状态胶囊** | 直达当前最优先事项（待批 > 工作中 > 待办） | 快速开启/关闭「长语音持续模式」 | 切换「安静停栖 / 自由飞翔」 | 快速切换语音模式（关 / 按住说话 / 长语音 / 混合） | 切换查看最近重置预测队列 | — |

---

## 五、模块 4：桌宠「小鹊」灵动感、智能度与全能伴侣升级

### 5.1 真实物理手感引擎（`webapp/pet/physics.mjs`，纯数学零依赖移植自 `dsh-pet`）
- **跟手弹簧拖拽**：拖动小鹊时引入过阻尼弹簧 `springStep`，身体随拖拽速度自然倾斜（`tiltDeg`）并扑腾翅膀；
- **甩抛与重力落地**：快速拖拽松手后计算末速度，经 `softClampSpeed` 软钳速进入抛物线滑翔/坠落，碰到当前显示器工作区四边或 HUD 顶部边缘时产生**物理反弹 + 按撞击速度换算的 `landingSquash` + `easeOutBack` Q 弹回弹**，落地后稳稳停栖在任务栏或 HUD 栏上！
- **多形态灵动外观与 60fps 帧循环**：
  - 优化「林间喜鹊」及各皮肤的关节分层（独立头/眼/上下喙/双翼/尾羽/双爪），增加 **眨眼随机间隔、歪头倾听（录音态）、开口声波同步（说话态）、叼嫩枝庆祝（任务完成）、缩成毛球呼吸（睡觉态）**。
  - 引入 `frame-loop` 动态帧率：静止时 0% 额外 rAF，运动/眼动/录音/物理飞行期间满帧 60fps。

### 5.2 聪明度升级：8 态工具级导演（借鉴 `agent-hud-open` + `dsh-pet`）
在 `lib/pet-chat.mjs` 与 `webapp/pet/pet.mjs` 联动 `engine.proof` / `truth.activity`：
- 细分 8 种具象状态与拟人化口语气泡（使用 `balancedWidth` 二分换行，绝不出孤字）：
  - `waiting`（待审批/提问）→ 跳起招手 + 琥珀叹号 + “`Claude` 想跑 `rm`/`git` 等你拍板呢”
  - `tool-edit`（改代码）→ 认真盯屏 + “正在打磨 `mode-bar.mjs` 呢”
  - `tool-command` / `tool-long-command`（跑命令 ≥20s）→ 踱步盯终端 + “`npm test` 跑了 24 秒，我帮你盯着”
  - `tool-read`（翻代码/搜文件）→ 歪头翻找 + “正在翻看 `settings.mjs`”
  - `thinking` / `compacting` → 托腮/微光环 + “正在深度思考 / 整理上下文记忆”
  - `done` → 衔绿枝庆祝 + 音效 + 气泡点击直达会话
  - `sleep` → 缩团打盹 + 偶尔轻声说梦话（不发声、不打扰）
- **气泡等语音播完再收**：开启 TTS 时，气泡与朗读生命周期绑定，播完后再延迟 1.2s 淡出，彻底解决字音不同步。

### 5.3 伴侣功能全能化与设置中心补全
1. **四标签轻工坊卡片**：`管家`（审批/Agent 直达/微遥测）| `聊天`（文字 + 语音波形 + 长语音开关 + 快捷指令）| `待办`（优先级 + 到期时间 + 阶梯提醒）| `便签`（新增！Markdown 极速随手记 + 600ms 自动落盘 `~/.magpie-agents/pet-notes.json` + 关联待办）。
2. **番茄专注模式**：右键或语音说“专注 25 分钟”，小鹊进入专注陪伴态（自动静音非紧急闲聊，底部胶囊显示倒计时，结束报喜）。
3. **小鹊设置中心补全（`webapp/app/view-settings.mjs`「小鹊桌宠与语音」分栏）**：
   - **语音控制专卡**：总开关（彻底关闭语音模式）、语音模式（关闭 / 按住说话 / 长语音持续 / 智能混合）、STT 引擎选择（Windows 原生离线 SAPI / 自定义 OpenAI 兼容转写 API + 地址/Key/模型 + 一键试录与实时音量电平测试）、TTS 开关/自动朗读/语速/音量/试听、全局语音快捷键自定义录键器。
   - **物理与灵动行为专卡**：物理抛掷反弹开关、自由飞行频率（静止 / 舒缓 / 活泼）、允许停栖 HUD 开关、无级尺寸滑块、透明度滑块、睡觉勿扰与梦话开关、工作状态拟人播报开关。
   - **交互与外观专卡**：皮肤实景预览切换、双击动作自定义（摸头 / 打开聊天 / 切换长语音）、右键菜单项勾选定制、全局热键总览表。

---

## 六、分阶段实施路线与 Lane 分工（可直接按此推进）

| 阶段 | 负责 Lane | 核心交付物与改动文件 | 验收标准 |
|---|---|---|---|
| **Phase 1：HUD 双形态收敛 + 去 Logo + 极简右侧遥测** | `@hud-ui`<br>`@hud-core`<br>`@hud-rust` | • `lib/settings.mjs` 收敛 `HUD_MODES = ["standard", "notch"]`（兼容旧值迁移）<br>• `webapp/hud/{hud,mode-bar,mode-notch,engine-bar}.mjs` & `hud.css`：去 Logo、重构迷你 `UsageRing` 右侧单胶囊、升级六维手势与 `HoverMachine`<br>• `desktop-rust/src/{settings,main,tray}.rs`：移除 `orb`/`dock` 分支与自动变竖条 | 仅保留常规屏与刘海屏；无 Logo；收起态右侧遥测 ≤ 96px；`npm test` + `npm run check` + `cargo test --release` 全绿 |
| **Phase 2：零依赖全链路语音 + 全局热键** | `@hud-core`<br>`@hud-rust`<br>`@hud-ui` | • 新增 `lib/voice/{segmenter,sapi-recognizer,transcription-api,index}.mjs` 与 `sapi-worker.ps1`<br>• `lib/pageservice.mjs` 新增 `/api/voice/{status,transcribe,stream,stop}`<br>• `webapp/pet/{mic-worklet,voice}.mjs`：16kHz AudioWorklet 采音 + 4 种语音模式（含彻底关闭）+ 实时电平 + 长语音连续对话<br>• `desktop-rust/src/{platform,main}.rs`：零依赖全局热键轮询与事件直推 | Windows WebView2 下 100% 离线可用中文识别；支持彻底关闭语音；支持按住说话与连续长语音；全局热键任意窗口生效；单测覆盖 VAD 与 API |
| **Phase 3：桌宠物理引擎 + 8 态导演 + 便签/专注 + 全量设置** | `@hud-ui`<br>`@hud-core`<br>`@tests` | • 新增 `webapp/pet/physics.mjs`（弹簧/抛掷/反弹/速度挤压）与 `lib/notes.mjs`<br>• 升级 `webapp/pet/{pet,skins}.mjs` & `pet.css`（8 态工具导演、`balancedWidth` 气泡、滚轮缩放、长按语音、便签/专注）<br>• 补全 `webapp/app/view-settings.mjs` 完整语音/热键/物理/交互设置页 | 拖拽甩抛有物理反弹与 Q 弹落地；气泡不早于 TTS 消失；便签 600ms 自动落盘；新增契约测试全绿 |
| **Phase 4：视觉验收、性能压测与回归** | `@verifier`<br>`@tests` | • 实景截图对比（常规屏 + 刘海屏 + 抽屉 + 桌宠录音/飞行/卡片）<br>• 静止态 CPU/内存检查（确保空闲 0% rAF、无泄漏）<br>• 全量 `npm test` + `npm run check` + `npm run smoke:hud` + `cargo test --release` | 全部门禁 0 失败，`@verifier` 签字 `[approved]` |
