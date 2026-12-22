// 启动守卫：把「整页空白且没有任何报错」变成看得见的一句话。
//
// 为什么需要它（2026-12-05 用户实测）：
//   0.3.1 的 npm 包里 webapp/app/view-settings.mjs 有重复的 const 声明，
//   整个模块抛 SyntaxError，app.js 的 import 链直接断掉。页面 HTML 本身
//   是 200、服务也在跑，于是用户看到的是「一片空白 + 零报错」——
//   最糟的一种失败形态：既没功能，也没线索。
//
// 这个文件是普通脚本（不是 module），因此：
//   - 它自己不会因为别的模块语法错误而一起死掉；
//   - 它能在 window 的 error / unhandledrejection 上抓到模块解析失败；
//   - CSP 是 script-src 'self'（没有 unsafe-inline），所以必须独立成文件。
(function () {
  "use strict";

  var shown = false;

  function paint(title, detail) {
    if (shown) return;
    shown = true;
    try {
      var host = document.getElementById("view-body") || document.body;
      var card = document.createElement("div");
      card.setAttribute("role", "alert");
      card.style.cssText = [
        "margin:24px auto",
        "max-width:720px",
        "padding:18px 20px",
        "border-radius:12px",
        "border:1px solid rgba(248,113,113,.45)",
        "background:rgba(248,113,113,.08)",
        "color:#f4f4f7",
        "font:13px/1.7 -apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif",
      ].join(";");

      var h = document.createElement("div");
      h.textContent = "鹊楼页面没能加载起来";
      h.style.cssText = "font-weight:600;font-size:14px;margin-bottom:8px;color:#fca5a5";
      card.appendChild(h);

      var p = document.createElement("div");
      p.textContent = title;
      card.appendChild(p);

      if (detail) {
        var pre = document.createElement("pre");
        pre.textContent = detail;
        pre.style.cssText =
          "margin:10px 0 0;padding:8px 10px;border-radius:8px;background:rgba(0,0,0,.35);" +
          "white-space:pre-wrap;word-break:break-word;font:11.5px/1.5 ui-monospace,Consolas,monospace;color:#c8cad2";
        card.appendChild(pre);
      }

      var hint = document.createElement("div");
      hint.style.cssText = "margin-top:10px;color:#8b8e9a;font-size:12px";
      hint.textContent =
        "处理：升级到 magpie-hud 0.3.2 及以上（0.3.1 的前端模块有语法错误），" +
        "或在 Magpie「插件 → 已安装」里重载该插件后刷新。详见 docs/RELEASE.md 第 7 节。";
      card.appendChild(hint);

      host.appendChild(card);
    } catch (_) {
      /* 连兜底都画不出来时也不能再抛 */
    }
  }

  window.addEventListener("error", function (ev) {
    var msg = ev && ev.message ? String(ev.message) : "";
    // 资源加载失败（link/script 404）没有 message，用 target 兜底
    if (!msg && ev && ev.target && ev.target.src) msg = "资源加载失败：" + ev.target.src;
    if (!msg && ev && ev.target && ev.target.href) msg = "资源加载失败：" + ev.target.href;
    paint(msg || "脚本执行出错", ev && ev.filename ? ev.filename + ":" + ev.lineno : "");
  });

  window.addEventListener("unhandledrejection", function (ev) {
    var reason = ev && ev.reason;
    paint("未处理的异步错误", String((reason && (reason.stack || reason.message)) || reason || ""));
  });

  // 最后一道：脚本没报错但也没渲染（模块图被别的模块拖死、或 app.js 根本没跑）。
  // 开机动画最短 5 秒、硬上限 9 秒，所以这里等到 10 秒再判定；
  // 若 10 秒时既无导航也只剩静态骨架屏，说明 app.js 根本没成功挂载，必须给出可见错误。
  window.setTimeout(function () {
    if (shown) return;
    if (document.getElementById("boot-splash")) return;
    var nav = document.getElementById("sb-nav");
    var body = document.getElementById("view-body");
    var hasRealBody = false;
    if (body) {
      for (var i = 0; i < body.children.length; i += 1) {
        if (body.children[i].id !== "view-skeleton") {
          hasRealBody = true;
          break;
        }
      }
      if (!hasRealBody && !document.getElementById("view-skeleton") && body.textContent.trim().length > 0) {
        hasRealBody = true;
      }
    }
    var rendered = (nav && nav.children.length > 0) || hasRealBody;
    if (!rendered) {
      paint(
        "界面在 10 秒内没有渲染出任何内容（前端脚本未完成加载）",
        "location=" + location.href,
      );
    }
  }, 10000);
})();
