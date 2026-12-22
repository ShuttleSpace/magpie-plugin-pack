#!/usr/bin/env sh
# Magpie Plugin Pack 双托管站点部署入口（macOS / Linux / Git Bash，支持绝对路径调用）
# 例: /path/to/magpie-plugin-pack/deploy-site.sh --target both --domain docs.example.com --pages-domain mirror.example.com --dry-run
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
exec node "$ROOT/scripts/deploy-site.mjs" "$@"
