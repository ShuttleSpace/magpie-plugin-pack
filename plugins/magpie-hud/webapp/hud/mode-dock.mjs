// 向后兼容转发壳：v8 起 HUD 严格收敛为「常规屏 (bar) / 刘海屏 (notch)」双形态。
import { renderBarMode } from "./mode-bar.mjs";

export function renderDockMode(root, ctx) {
  return renderBarMode(root, { ...ctx, mode: "bar" });
}
