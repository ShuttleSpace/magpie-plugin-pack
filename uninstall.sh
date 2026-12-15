#!/usr/bin/env sh
# 安全卸载脚本（薄封装转发至 install.sh uninstall）
# 默认保留 ~/.magpie-agents 下的个人数据；只有显式 --purge-data 才会清除，且交互模式下需输入 PURGE 二次确认。
# 用法:
#   ./uninstall.sh                        # TTY 先预览「将移除 / 将保留」再确认
#   ./uninstall.sh --dry-run              # 只预览不删除
#   ./uninstall.sh --plugin hud --yes     # 非交互（纯 JSON），保留个人数据
#   ./uninstall.sh --plugin hud --yes --purge-data
DIR="$(cd "$(dirname "$0")" && pwd)"
exec "$DIR/install.sh" uninstall "$@"
