# 更新路线图 / Roadmap

> 最后更新：2026-12-20 · 当前版本：v0.5.0
> 路线图表达方向而非合同；已完成项记录在 [CHANGELOG.md](./CHANGELOG.md)，官网同步展示在 [hongmaple0820.github.io/magpie-plugin-pack/#roadmap](https://hongmaple0820.github.io/magpie-plugin-pack/#roadmap)。

## 正在进行 / Now

### 跨平台原生体验与签名离线分发 / Cross-Platform Native Shell & Signed Bundles
收敛 macOS / Linux 与 Windows 在托盘、点击穿透、全局快捷键与窗口前置上的差异，并将 Ed25519 清单验签正式接入离线整包与 Release 流水线。

## 下一步 / Next（v0.5.x / v0.6）

- **渠道协议回归常态化**：27 家网页渠道的离线 smoke 继续进 CI，并按上游改版节奏补充协议漂移回归用例。
- **HUD 设置跨设备迁移**：配置、便签与自定义皮肤包的一键导出 / 导入与版本兼容提示。
- **社区皮肤包与插件模板**：为自定义声明式宠物皮肤包、新渠道适配器与 HUD 面板提供脚手架与安全校验清单。

## 之后 / Later（v0.6+）

- **更多 Agent 宿主与渠道适配**：跟随主流 AI 编程宿主扩展协议与网页渠道改版持续补齐。
- **双插件发布看板**：在官网集中呈现两个包的历史版本、离线包与校验值。
- **多端遥测与协作回执**：面向团队或双机开发的本地只读状态镜像与会话导出。

---

## English

### Now
- **Cross-Platform Native Shell & Signed Bundles**: close the remaining macOS / Linux vs Windows gaps in tray, click-through, global hotkeys and window focus, and wire Ed25519 manifest signing into offline bundles and the Release pipeline.

### Next (v0.5.x / v0.6)
- Keep the 27-channel offline smoke suite in CI and add protocol-drift regressions as upstream vendors change.
- One-click export / import for HUD settings, Markdown notes and custom pet packs across machines with version compatibility hints.
- Community templates and safety verification checklists for declarative pet packs, new channel adapters and HUD panels.

### Later (v0.6+)
- More AI coding host integrations and web-channel adapters following mainstream extension protocols and vendor changes.
- A unified release dashboard for both packages on the site, with historical versions, bundles and checksums.
- Local read-only status mirroring and session export for multi-machine developer workflows.
