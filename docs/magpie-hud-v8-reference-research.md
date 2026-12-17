# 鹊楼 HUD v8 三大参考项目深度源码研究报告

> 生成日期：2026-12-15  
> 研究对象：`E:\project\maple\tmp\Coopanion`、`E:\project\maple\tmp\agent-hud-open`、`E:\project\maple\tmp\dsh-pet`  
> 对照基线：`E:\project\maple\magpie-plugin-pack\plugins\magpie-hud`（v0.3.5）  
> 核心约束（见 `.agents/rules/never.md`）：**零新增 npm 运行时依赖、严禁修改 `package-lock.json` 与 `Cargo.lock`、严禁破坏插件入口导出契约、不削弱测试与 `honesty.mjs`/`packaging.mjs` 契约**。

---

## 1. 现状病灶溯源（`magpie-hud` 为什么“不好用”）

| 维度 | 现状源码位置 | 根本缺陷 |
|---|---|---|
| **语音完全不可用 / 无开关 / 无热键 / 无长语音** | `webapp/pet/voice.mjs:135-207`<br>`webapp/pet/pet.mjs:555-600`<br>`lib/pageservice.mjs:1360` | 1. STT 仅调用 `window.SpeechRecognition`，Windows WebView2 **无 Google 云端语音密钥**，必然报不支持或 `network` 失败。<br>2. 硬编码 `rec.continuous = false`，说一句话即断，无法长语音/持续对话。<br>3. 无总语音模式开关、无静音/闭麦状态指示、无全局快捷键（仅窗口聚焦时 `window.keydown`）。<br>4. 后端仅有 `/api/pet/speak`（TTS），**无任何 `/api/voice/*` 音频接收、VAD 切分或转写接口**。 |
| **HUD 形态发散 & 右侧遥测臃肿** | `webapp/hud/hud.mjs:57-73`<br>`webapp/hud/mode-{bar,notch,orb,dock}.mjs`<br>`desktop-rust/src/settings.rs:195-210` | 1. 维护 4 套形态（`bar`/`notch`/`orb`/`dock`），拖到左右边缘还会强制变 `dock` 竖条，打断用户预期且分散打磨精力。<br>2. 右侧 `bar-tok` + `bar-quotas`（轮播卡片）+ 图标按钮在 `full` 模式下宽度膨胀，即使 `compact` 模式下仍缺少更优雅的微弧/胶囊视觉层次与多态手势（点击/长按/右键/滚轮）。<br>3. 仍有遗留形态切换按钮与冗余视觉噪点。 |
| **桌宠不够灵动聪明 & 设置不全** | `webapp/pet/pet.mjs`<br>`webapp/pet/skins.mjs`<br>`webapp/app/view-settings.mjs` | 1. 飞行是简单二次贝塞尔 `flyTo`，拖拽松手直接 `bridge.post({ cmd: "drag_pet" })`，**无跟手弹簧、无甩抛重力、无边界反弹、无速度相关落地挤压**。<br>2. 状态联动仅看粗粒度 `working/waiting/idle`，**不能识别具体工具动作**（读代码/改文件/跑长命令/上下文压缩）。<br>3. 气泡不会等 TTS 播完再收、无二分换行宽度平衡（易出孤字）、缺少「便签/专注番茄/快捷自定义右键菜单/完整语音与热键设置面板」。 |
| **交互层次扁平** | `webapp/hud/engine-bar.mjs:313-321`<br>`webapp/pet/pet.mjs:1388-1460` | 几乎所有交互都堆在“单击”和“双击”上，**缺失长按（Hold）、右键上下文菜单（Context Menu）、滚轮（Wheel）、全局热键（Global Hotkey）** 的立体分工。 |

---

## 2. 项目一：`Coopanion` 深度拆解

仓库路径：`E:\project\maple\tmp\Coopanion`（重点在 `packages/cortico-world-desktop-pet`）

### 2.1 零云端依赖的跨端语音采集 + 双门限 VAD + 流式转写架构
- **端侧 16kHz PCM16 采集**（`web/mic.js` + `web/mic-worklet.js`）：
  - 使用原生 `AudioContext({ sampleRate: 16000 })` + `AudioWorkletProcessor`（`pet-mic`），重采样平均降采输出 20ms 一帧（320 samples）的 `Int16Array`，零延迟通过 `Transferable` 抛出。
  - 关闭 `autoGainControl: false` 防止 Windows 系统麦克风增益被浏览器悄悄拉爆；监听 `navigator.mediaDevices.devicechange` 自动热切换拔插麦克风。
- **双门限 VAD 切句器**（`src/asr/segmenter.ts`）：
  - `preRollMs`：保留越过能量门限（`thresholdDb`）前的若干帧，**绝不吞掉开口第一个字**。
  - `minSpeechMs`：过滤键盘敲击、咳嗽、鼠标点击。
  - **核心亮点——双静音门限**：
    - `dispatchSilenceMs`（短门限，如 400–600ms）：停顿达到即刻提前送去转写，把识别耗时藏进人的自然气口里。
    - `silenceMs`（长门限，如 1200–1800ms）：真正判定“说完发车”。如果人在窗口内继续说，打包层把前后两段自动拼接成一句，**实现丝滑长语音不断句**。
  - `maxUtteranceMs`：单句超长时自动分段强切并无缝继续录音，支持无限时长连续口述。
- **Windows 原生零依赖流式 SAPI 识别器**（`src/asr/system-recognizer.ts` + `src/asr/system-sapi.ps1`）：
  - 启动单个常驻 `powershell.exe -EncodedCommand`（绕过执行策略与控制台代码页乱码），通过 C# `Add-Type` 调用系统内置 `System.Speech.Recognition`（中文 Windows 自带 `zh-CN` 识别器，**0 字节额外下载、100% 离线**）。
  - 极简行协议：stdin 接收 `B <id>`（起句）/ `A <base64_pcm16>`（流式音频帧）/ `E`（结句）；stdout 输出 JSON 行 `{"id":1,"partial":"..."}`（边说边出字）与 `{"id":1,"text":"..."}`。
- **OpenAI 兼容高精度转写引擎**（`src/asr/transcription-api.ts`）：
  - 44 字节纯手写 WAV 封装（`wavFile(pcm)`）+ `FormData` `POST {baseUrl}/audio/transcriptions`，支持本地 Whisper / Groq / OpenAI / 硅基流动，零依赖 `fetch`。

### 2.2 全局快捷键与短按/长按/双击状态机
- **源码**：`src/asr/hotkey.ts`
- **原理**：Windows 通过 `GetAsyncKeyState(vk)` 轮询，支持组合键（`Ctrl+Space`）、单修饰键双击（`LeftAlt*2`、`LeftCtrl*2`）、鼠标侧键（`Mouse4`/`Mouse5`）。
- **误触隔离**：检测按键按下到释放期间是否有其他键按下（`others()`），确保 `Ctrl+C` 不会被误判成单按 `Ctrl`。
- **短按 vs 长按分离**：以 `TAP_MAX_MS` 区分“快按切换长语音开关”和“按住说话、松手即发”。
- **对 `magpie-hud` 的零依赖落地启示**：`desktop-rust/src/platform.rs:341-354` **已经直接链接了 `user32.dll` 的 `GetAsyncKeyState`**！只需在 Rust 侧扩展极轻量的全局热键轮询器，通过 WebView `evaluate_script` 下发事件，**无需新增任何 Cargo/npm 依赖**。

### 2.3 桌面伴侣的高级 UI 微工艺
- **`balancedWidth(el)`**（`web/ui.js:35-55`）：用二分查找把气泡宽度收缩到“行数不变的最小宽度”，彻底消灭气泡右侧大块留白和最后一行孤字。
- **`tailAt` & `holdControls`**（`web/ui.js:27-90`）：气泡尖角随文字增长平滑滑动对齐桌宠；悬停操作按钮锚定在身体外侧固定坐标，不随桌宠呼吸动画上下抖动导致点不中。
- **`frame-loop.js`**：静止时自动降帧省电，交互/移动时切回 60fps。

---

## 3. 项目二：`agent-hud-open` 深度拆解

仓库路径：`E:\project\maple\tmp\agent-hud-open`

### 3.1 双形态极简架构（Notch vs Standard）
- **源码**：`docs/parity/c06-notch-surface.md`、`src/packages/hud/src/scene/NotchSurface.tsx`、`NotchWing.tsx`
- **核心设计**：
  - **Notch（刘海双翼）**：紧贴物理屏幕顶端（`y = mon.y`），上方直角平切与屏幕黑边融为一体，下方大圆角 + 外展平滑肩角（quadratic flare），中央物理刘海安全区可调宽。
  - **Standard（常规屏悬浮条）**：距屏幕边缘微悬浮（3–8px lift），纯圆角药丸，**无品牌 Logo 占位**，仅保留最核心的「Agent 活跃芯片 + 极简右侧微遥测」。
  - 统一几何插值（`useNotchGeometry`）：展开/收起时宽度、高度、圆角同步用同一条 `cubic-bezier(0.2, 0.8, 0.2, 1)` 400ms 曲线过渡，展开前先测自然高度，**首帧即终态、绝不闪烁跳动**。

### 3.2 高级交互状态机（零误触、不打断工作）
- **源码**：`src/packages/hud/src/scene/useHUDInteraction.ts`、`docs/parity/c06-notch-surface.md` #7, #14, #19, #23, #24, #42
- **四态悬停机（HoverMachine）**：`collapsed → opening(delay) → open → closing(grace 200ms)`。离开后有 200ms 宽限期，鼠标再划回直接无缝恢复，不反复抽搐。
- **输入态保护**：正在抽屉里打字（回复问答 / 下发指令）时强制锁开，鼠标移走绝不收起；结束打字后恢复正常宽限关闭。
- **拖拽防误触**：移动超过 6px 或静止按住 300ms 才进入拖拽态，避免点击被误判成拖动；拖拽结束绝不误触展开抽屉。
- **审批收尾礼仪**：处理完最后一条待审批卡片后直接优雅收起，且在鼠标移出前不自动重开抽屉。

### 3.3 极简右侧遥测与微弧视觉
- **源码**：`src/packages/hud/src/usage-meter/UsageRing.tsx`、`src/packages/hud/src/panel/QuotaSection.tsx`
- **空间压缩**：常规收起态绝不放宽大的柱状卡片与长文本，而是用 **16–22px 迷你同心/分段进度环（`UsageRing`）+ 极简主数值（如 `68%` 或 `1.2M`）**，通过颜色电平（绿/琥珀/红）一瞥知健康度。
- **真值与预测文案**（`c06` #89）：缺失值统一 `—`、`N/A` 与 `0` 严格区分；重置预测 `< 1m` / 7 天内显示相对时间（如 `2h14m`） / 超过 7 天显示日期；陈旧读数降饱和灰显并标读取时间，绝不误导。

### 3.4 细腻的 Bot 导演状态机
- **源码**：`src/crates/hud/src/bots/wants.rs`
- 根据会话的实时工具活动（`openCall.work`）映射出 **8 种具象行为状态**：
  - `permission` / `question` / `plan`（待你决策，最高优先级）
  - `compacting`（正在压缩上下文）
  - `tool-long-command`（Shell 命令运行 ≥ 20s，焦急/专注盯终端）
  - `tool-command` / `tool-edit` / `tool-read`（敲命令 / 改代码 / 翻文档）
  - `thinking`（深度推理中）
  - `asleep`（超过 1 小时无事件自动打盹）

---

## 4. 项目三：`dsh-pet` 深度拆解

仓库路径：`E:\project\maple\tmp\dsh-pet`

### 4.1 真实物理手感套件（纯数学、零依赖、可直接移植）
- **源码**：`dsh-pet/src/shared/physics/{spring,squash,throw}.ts`
- **跟手弹簧（`springStep`）**：过阻尼弹簧 `v += ((target - x) * K - v * C) * power * dt`，拖拽时桌宠带轻微惯性跟手而非僵硬锁死。
- **软钳速（`softClampSpeed`）**：`cap * (1 - exp(-speed / cap))`，无论甩多快都单调可区分且不飞穿屏幕。
- **抛掷重力与多屏反弹（`throwStep`）**：按每块显示器的独立 AABB 工作区（扣任务栏）做碰撞检测与法向反弹、切向摩擦，支持跨屏穿越。
- **冲击速度映射 Q 弹挤压（`landingSquash` + `squashScale`）**：落地越重压得越扁，回弹段采用 `easeOutBack`（约 4% 过冲），手感极具弹性生命力。

### 4.2 按住说话状态机 & 静音/误触防护
- **源码**：`dsh-pet/src/shared/chat/hear-hold.ts`、`dsh-pet/src/shared/hear.ts`
- **按住说话（`createHearHold`）**：吃掉系统自动 `keydown` repeat 防止向输入框灌字母；窗口失焦时自动 `release()` 防止卡死在录音态。
- **工程级边界处理**：
  - `MIN_RECORD_MS = 300ms`：短于 300ms 按误触静默丢弃，不弹“没听清”骚扰用户。
  - `TAIL_SETTLE_MS = 80ms`：松手后多收 80ms 尾音，绝不把最后一个字砍半。
  - `SILENCE_PEAK = 0.002`：端侧峰值检测无声直接拦截，不白发一次识别请求。

### 4.3 完整的桌宠伴侣功能与可定制右键菜单
- **源码**：`FEATURES.md`、`dsh-pet/src/shared/menu/catalog.ts`
- **气泡等语音**：TTS 播放期间气泡锁定停留，播完再淡出，绝不出现“字没了还在说话”。
- **工作状态拟人台词**：把工具名/文件名转化为生动口语（如改 `hud.mjs` → “正在打磨 `hud.mjs` 呢”、跑 `npm test` → “跑一遍测试看看稳不稳”）。
- **伴侣四件套**：待办（含到期时间与阶梯提醒）+ 便签笔记（Markdown + 600ms 自动保存 + 与待办互链）+ 睡觉勿扰（说梦话 + 拦截打扰）+ 可自由开关/排序的右键菜单与全量设置项。

---

## 5. 综合借鉴与取舍矩阵（贴合 `magpie-hud` 约束）

| 能力模块 | 借鉴来源 | 落地策略（严格零新增依赖） | 明确不借（避坑） |
|---|---|---|---|
| **语音识别 (STT)** | `Coopanion` + `dsh-pet` | WebAudio `AudioWorklet` 16kHz 采音 + 双门限 VAD + **双引擎后端**：默认 Windows 原生流式 `System.Speech` PowerShell 守护进程（零依赖离线可用）+ 可选 OpenAI 兼容 `/audio/transcriptions` 接口 | 不引入 `sherpa-onnx-node`（需改 `package-lock.json` 与重型原生包） |
| **全局热键系统** | `Coopanion` (`hotkey.ts`) + `dsh-pet` (`hear-hold.ts`) | 复用 `desktop-rust/src/platform.rs` 已有 `user32::GetAsyncKeyState`，升级为可配置全局热键状态机（支持短按开关长语音 / 长按说话 / 唤出 HUD / 唤宠） | 不引入 `koffi` 等 Node FFI 依赖 |
| **HUD 双形态与动效** | `agent-hud-open` | 收敛为 **`standard`（常规屏）** 与 **`notch`（刘海屏）** 双形态；去 Logo；右侧改为迷你 `UsageRing` + 单行紧凑遥测胶囊；升级 `HoverMachine` 与弹性动效 | 不借 Tauri 多 WebView（单屏 70–170MB 内存开销）与 `orb`/`dock` 冗余形态 |
| **桌宠物理与导演** | `dsh-pet` + `agent-hud-open` + `Coopanion` | 纯 JS 移植 `spring/squash/throw` 物理引擎；移植 `wants.rs` 8 态工具导演；移植 `balancedWidth` 气泡与便签/番茄/全量设置 | 不引入 WebGL Live2D 重型纹理包，保持高清轻量多关节 SVG + 物理形变的高帧率与小体积 |
