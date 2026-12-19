#!/usr/bin/env node
// 鹊楼 (magpie-hud) 独立 CLI 入口：支持 npx magpie-hud / npm i -g magpie-hud / 单文件编译侧车。
import { runStandaloneCli } from "../lib/standalone.mjs";

const res = await runStandaloneCli(process.argv.slice(2));
if (res && typeof res.exitCode === "number" && res.exitCode !== 0) {
  process.exitCode = res.exitCode;
}
