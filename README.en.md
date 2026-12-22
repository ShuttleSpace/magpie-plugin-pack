<p align="center"><img src="logo.svg" width="128" alt="Magpie Plugin Pack logo"/></p>

<h1 align="center">Magpie Plugin Pack · <code>magpie-plugin-pack</code></h1>

> **Author:** 鸿枫 / [hongmaple](https://scale-os.hongmaple.top/) · **Upstream:** [github.com/hongmaple0820/magpie-plugin-pack](https://github.com/hongmaple0820/magpie-plugin-pack)
> **License:** [Magpie Plugin Pack Community License v2.0](LICENSE) — artifacts are free for any use, commercial use included; commercial use of the source code requires a paid license
> **Author Website:** <https://scale-os.hongmaple.top/> · **GitHub Pages Site:** <https://hongmaple0820.github.io/magpie-plugin-pack/> · **Cloudflare Primary Site:** <https://magpie-plugin-pack.hongmaple.top/> · **Commercial Licensing:** [2496155694@qq.com](mailto:2496155694@qq.com)

<p align="center">Two independent Magpie / OpenCode v1 plugins: <strong>27 web-session &amp; IDE AI channels (<code>magpie-nest</code>)</strong> + <strong>Desktop HUD &amp; 7 MCP tools for local AI coding agents (<code>magpie-hud</code>)</strong></p>

<p align="center">
  <strong><a href=".github/README.md">English</a> · <a href="README.md">简体中文</a></strong> · <strong><a href="https://hongmaple0820.github.io/magpie-plugin-pack/">GitHub Pages Site</a></strong> · <strong><a href="https://magpie-plugin-pack.hongmaple.top/">Cloudflare Primary Site</a></strong> · <strong><a href="CHANGELOG.md">Changelog</a></strong> · <strong><a href="ROADMAP.md">Roadmap</a></strong> · <strong><a href="TUTORIAL.md">Tutorial</a></strong> · <strong><a href="FAQ.md">FAQ</a></strong> · <strong><a href="CONTRIBUTING.md">Contributing</a></strong>
</p>

> \[ ✅ **Artifacts free — any use, commercial included, no application** \] · 💼 \[ **Commercial use of the source requires a paid written license** \] · 📌 \[ **Attribution &amp; upstream link required either way** \] · [Full license](LICENSE)

> This root English README mirrors [`.github/README.md`](./.github/README.md), which GitHub displays by default. See [`README.md`](./README.md) for the Simplified Chinese default README.

---

## Included Plugins

- **[`plugins/magpie-nest`](./plugins/magpie-nest)** — Zero-dependency omnibus package exporting 27 web-session & IDE AI channels (`nest-*` isolated namespace) with Coding-Agent Tool Bridge, RiskGuard v2 anti-ban guardrails, and one-click OAuth / browser login.
- **[`plugins/magpie-hud`](./plugins/magpie-hud)** — Desktop HUD (Rust + WebView2 default shell & Go + Win32 GDI fallback), 105+ host-aligned agents, 27 local session scanners, quota ring cards, usage/cost tracking (`unpriced` separated honestly), and 7 MCP tools.

Full channel table, screenshots, installation, and architecture notes are maintained in [`.github/README.md`](./.github/README.md) and on the [Live Docs Website](https://hongmaple0820.github.io/magpie-plugin-pack/).

## Quick Start

```powershell
git clone https://github.com/hongmaple0820/magpie-plugin-pack.git
cd magpie-plugin-pack
.\install.ps1                       # Interactive menu with branded banner (or ./install.sh on macOS / Linux)
.\install.ps1 -Action install -Yes  # Silent one-shot install, pure JSON on stdout
.\install.ps1 -Action status        # Inspect version, registration, HUD & hook health
.\install.ps1 -Action update        # Preview current → latest, confirm, sync hooks
.\uninstall.ps1 -DryRun             # Preview uninstall (keeps ~/.magpie-agents by default)
npm test                            # Run cross-platform test suite for both plugins
```

## Changelog & Roadmap

- **Changelog**: [`CHANGELOG.md`](./CHANGELOG.md) (Keep a Changelog, bilingual, latest version aligned with `package.json`) · site [`#changelog`](https://hongmaple0820.github.io/magpie-plugin-pack/#changelog)
- **Roadmap**: [`ROADMAP.md`](./ROADMAP.md) (Now / Next / Later — a direction, not a contract) · site [`#roadmap`](https://hongmaple0820.github.io/magpie-plugin-pack/#roadmap)

## Release & Dual-Host Deployment

- **CI-First release**: `scripts/release.mjs` waits for GitHub Actions, verifies every `REQUIRED_RELEASE_ASSETS` entry in the Release `SHA256SUMS.txt`, and only then publishes the lightweight npm packages; missing `gh` CLI refuses to publish blind by default.
- **GitHub Pages + Cloudflare Pages / custom domain**: `node <project-root>/scripts/deploy-site.mjs --target both --domain <main-domain> --pages-domain <mirror-domain> --dry-run --json` previews the plan; without a Wrangler config the script uses the `cf` CLI and only switches to `wrangler` when a config exists.
- **Secrets**: `node <project-root>/scripts/setup-secrets.mjs --dry-run --json` validates GitHub admin rights, the Actions public key and PyNaCl SealedBox encryption without uploading anything; run without `--dry-run` to store `CLOUDFLARE_API_TOKEN` / `CLOUDFLARE_ACCOUNT_ID` and dispatch the Cloudflare workflow; it reads `CLOUDFLARE_API_TOKEN` from the current terminal environment when set (never echoed), otherwise prompts with hidden input.
- **One-click release + deploy**: `powershell -NoProfile -ExecutionPolicy Bypass -File "<project-root>\release-and-deploy.ps1" -Mode split -Domain <main-domain>`; full guide in [`docs/RELEASE.md`](./docs/RELEASE.md) section 8 (Chinese).

## Tutorial & FAQ

- **Tutorial**: [`TUTORIAL.md`](./TUTORIAL.md) (prerequisites → install → sign-in verification → HUD → update / uninstall → developer checks, bilingual) · site [`#tutorial`](https://hongmaple0820.github.io/magpie-plugin-pack/#tutorial)
- **FAQ**: [`FAQ.md`](./FAQ.md) (licensing, environment, channels, HUD, updates, uninstall, non-TTY and contacts, bilingual) · site [`#faq`](https://hongmaple0820.github.io/magpie-plugin-pack/#faq)

## License

Licensed under the **[Magpie Plugin Pack Community License v2.0](./LICENSE)**. The short version: **using the artifacts we publish is free — commercially too; making money out of our source code is what needs a paid written license.** Built on the PolyForm Perimeter License 1.0.1, plus the artifact/source split and mandatory attribution. Copies obtained under v1.0 remain licensed under v1.0.

- ✅ **Free:** the npm packages (`magpie-nest` / `magpie-hud`), the four-platform Release bundles and offline `.tgz`, `dist/`, and the docs site — internal company use, deployment inside a commercial product, paid client delivery, paid training, personal/teaching/research use.
- 💼 **Paid:** forking or modifying the source for a commercial purpose, redistributing a modified source, shipping a closed-source derivative as your own product, or selling a hosted / packaged / white-labelled service built on the source.
- 📌 **Either way:** keep the `LICENSE` and third-party notices, credit the author and upstream repo in at least two prominent places, and do not sell a product whose main purpose is to replace Magpie Plugin Pack.

Commercial source licensing: [2496155694@qq.com](mailto:2496155694@qq.com) — state the entity, intended use, deployment model, expected revenue scale, and term.

## Community

> This project calls the whole block — license, author, knowledge base, more products, sponsorship, community — **Community** (社区). The license terms themselves live in the section above.

- **Author**: 鸿枫 / hongmaple · **Author Website**: https://scale-os.hongmaple.top/
- **Both website entries (kept in sync, no single point of failure)**:
  - **GitHub Pages mirror**: https://hongmaple0820.github.io/magpie-plugin-pack/
  - **Cloudflare Pages custom-domain primary site**: https://magpie-plugin-pack.hongmaple.top/ (origin: https://magpie-plugin-pack.pages.dev/)
- **Single source of truth for site links**: [`docs/site-links.js`](./docs/site-links.js). The site footer, both bilingual READMEs, the release guide and `site-check` all read from it; when changing a domain, update it there first and then run `docs:sync`.
- **Email (Commercial License)**: [2496155694@qq.com](mailto:2496155694@qq.com) · **WeChat**: `mapleCx330` · **QQ**: `2496155694`
- **QQ Group (Tech Discussion)**: `628043364` · **X (Twitter)**: https://x.com/hongmaple0820 · **Bilibili**: https://space.bilibili.com/435181713
- **WeChat Official Account**: 鸿枫技术栈 · **GitHub Upstream**: https://github.com/hongmaple0820/magpie-plugin-pack

### 🪐 Knowledge Planet · 枫琳agent社群 (¥99/year)

A **paid learning community, not a commercial licensing channel**. Exclusive skill packs & config templates, deep case-study breakdowns, 1v1 Q&A with community experts, early access to new features.

- Join link: [https://t.zsxq.com/6T5Eq](https://t.zsxq.com/6T5Eq)

<p align="center">
  <img src="docs/assets/zsxq.jpg" alt="Knowledge Planet — 枫琳agent社群" width="220" />
</p>

### 📚 Knowledge Base (public)

**Agent OS knowledge & engineering governance** — a continuously updated public knowledge base: Agent OS blueprints, field practice, memory and context strategy, evaluation methods, open-source recommendations and model rankings.

- Open the knowledge base: [https://my.feishu.cn/wiki/CtlXw9ZXQiDWf6kg8oVcBocfnWb](https://my.feishu.cn/wiki/CtlXw9ZXQiDWf6kg8oVcBocfnWb)

### 🤝 Sponsorship & Partners

- **[OpenDesign Router](https://go.open-design.ai/?utm_source=affiliate&utm_medium=creator&utm_campaign=affiliate_evergreen&utm_content=aff_097&ref=899f3749b63f4190961a5d37396e860a)** *(sponsored link)*: an AI model gateway for multi-agent teams — one API key for 100+ language, image, video and audio models with unlimited team seats and usage-based per-member budgets, handy when running many `magpie-nest` channels under one cost line. Signing up through this link may support the project at no extra cost to you; we never see your prompts or usage.

### 🧩 More Products

- [Memloom](https://github.com/hongmaple0820/memloom) · layered cognition and procedural memory OS
- [DSH Plugin Pack](https://github.com/hongmaple0820/dsh-plugin-pack) · native plugin suite for DeepSeek Harness
- [MapleStrike (枫击)](https://github.com/hongmaple0820/maple-strike) · browser tactics game with zero external assets
- More products: [https://scale-os.hongmaple.top/](https://scale-os.hongmaple.top/)

<p align="center">
  <img src="docs/assets/wechat-mp.png" alt="WeChat Official Account: 鸿枫技术栈" width="200" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/assets/wxPay.jpg" alt="Sponsor via WeChat Pay" width="200" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="docs/assets/zfb.jpg" alt="Sponsor via Alipay" width="200" />
</p>

---

## ⭐ Star History

[![Star History Chart](https://api.star-history.com/svg?repos=hongmaple0820/magpie-plugin-pack&type=Date)](https://star-history.com/#hongmaple0820/magpie-plugin-pack&Date)
