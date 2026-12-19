// 运行时静态资产根目录解析：
// 同时支持普通 Node/npm 安装形态与单文件编译（Bun compile / Node SEA）侧车形态：
//   1) 显式环境变量 MAGPIE_HUD_APP_ROOT；
//   2) 标准源码/npm 包目录（fallbackRoot）；
//   3) 与可执行文件同级目录（Windows/Linux 独立安装包）；
//   4) macOS .app 包内的 ../Resources 目录。
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

function hasHudAssets(dir) {
  if (!dir || typeof dir !== "string") return false;
  return existsSync(join(dir, "webapp", "hud.html"));
}

export function resolvePluginAssetRoot(fallbackRoot, { env = process.env, execPath = process.execPath } = {}) {
  const candidates = [];
  if (typeof env?.MAGPIE_HUD_APP_ROOT === "string" && env.MAGPIE_HUD_APP_ROOT.trim()) {
    candidates.push(resolve(env.MAGPIE_HUD_APP_ROOT.trim()));
  }
  if (fallbackRoot) {
    candidates.push(resolve(fallbackRoot));
  }
  if (execPath) {
    const execDir = dirname(resolve(execPath));
    candidates.push(execDir);
    candidates.push(resolve(execDir, "..", "Resources"));
    candidates.push(resolve(execDir, ".."));
  }
  for (const dir of candidates) {
    if (hasHudAssets(dir)) return dir;
  }
  return resolve(fallbackRoot || process.cwd());
}
