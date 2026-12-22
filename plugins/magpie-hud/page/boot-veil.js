// 宿主跳转前的极简加载态：这些 page / panel 入口只负责 location.replace 到
// 本地服务（真正的界面在 webapp/app.html），跳转前先画一层轻量提示，
// 避免宿主里先闪一块纯白或透明。
//
// 样式逐项写 CSSOM，不写 <style> / style 属性：Magpie 给页面注入的 CSP
// 没有放开内联样式，但通过 element.style 设置是安全的。
(function () {
  if (typeof document === "undefined" || !document.body) return;

  var veil = document.createElement("div");
  veil.id = "magpie-boot-veil";
  veil.setAttribute("role", "status");
  veil.setAttribute("aria-live", "polite");
  veil.textContent = "鹊楼正在载入…";

  var s = veil.style;
  s.position = "fixed";
  s.inset = "0";
  s.display = "grid";
  s.placeItems = "center";
  s.background = "#0d0f12";
  s.color = "#8b95a7";
  s.zIndex = "2147483647";
  s.font = "600 13px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',sans-serif";
  s.letterSpacing = ".05em";

  document.body.appendChild(veil);

  // 服务迟迟不回来时给一句可行动的提示，而不是永远停在「载入中」
  window.setTimeout(function () {
    if (veil.isConnected) veil.textContent = "鹊楼服务启动较慢，正在重试…";
  }, 6000);
})();
