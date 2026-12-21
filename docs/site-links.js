/**
 * 官网入口的唯一数据源：GitHub Pages（镜像）+ Cloudflare Pages（自定义域名主站）。
 *
 * 用法：
 * - 浏览器：在 site.js 之前以普通 <script> 加载，读取 window.MAGPIE_SITE_LINKS。
 * - Node：门禁脚本用 createRequire 加载本文件，校验文档与官网底部入口一致。
 *
 * 新增/更换托管入口时只改这里，然后同步文档中的链接并运行 docs:sync / site-check。
 * 两个入口必须同时保留，避免任一托管方故障时用户失联。
 */
(function (root) {
  "use strict";

  const SITE_LINKS = Object.freeze({
    project: "magpie-plugin-pack",
    githubPages: "https://hongmaple0820.github.io/magpie-plugin-pack/",
    cloudflare: "https://magpie-plugin-pack.hongmaple.top/",
    cloudflareOrigin: "https://magpie-plugin-pack.pages.dev/",
    repository: "https://github.com/hongmaple0820/magpie-plugin-pack",
  });

  if (root) root.MAGPIE_SITE_LINKS = SITE_LINKS;
  if (typeof module === "object" && module && module.exports) module.exports = SITE_LINKS;
})(typeof globalThis !== "undefined" ? globalThis : this);
