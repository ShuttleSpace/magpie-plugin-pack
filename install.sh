#!/usr/bin/env sh
# 鹊巢 / 鹊楼 标准安装、更新、卸载与体检入口（macOS / Linux / Git Bash）
# 品牌化交互流程统一由零依赖 Node CLI（scripts/magpie-pack.mjs）提供：
#   ./install.sh                         # TTY 进入品牌横幅 + 编号菜单；非 TTY 等价 install --yes（纯 JSON）
#   ./install.sh install                 # 安装向导（编号步骤 / 默认项 / 计划摘要 / 结果总结）
#   ./install.sh update [--check-only|--auto]
#   ./install.sh uninstall [--dry-run] [--purge-data] [--yes]
#   ./install.sh status|doctor|heal [--plugin all|hud|nest] [--magpie /path/to/magpie]
set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
CLI="$ROOT/scripts/magpie-pack.mjs"

if [ ! -f "$CLI" ]; then
  echo "未找到 scripts/magpie-pack.mjs，请确认仓库完整。" >&2
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "" >&2
  echo "  Magpie Plugin Pack · 交互式安装需要 Node.js >= 22" >&2
  echo "  作者  鸿枫 / hongmaple · https://scale-os.hongmaple.top/" >&2
  echo "  官网  https://hongmaple0820.github.io/magpie-plugin-pack/" >&2
  echo "  协议  Magpie Plugin Pack 社区许可协议 v2.0（制品免费含商用，源码商用需授权）" >&2
  echo "" >&2
  echo "  请先安装 Node.js >= 22：https://nodejs.org/ ，然后重新运行本脚本。" >&2
  exit 1
fi

ACTION=""
PLUGIN="all"
MAGPIE=""
LANGARG=""
YES=0
PURGE=0
DRY=0
CHECK=0
AUTO=0
JSON=0
NOCOLOR=0
VERSIONFLAG=0

while [ $# -gt 0 ]; do
  case "$1" in
    install|setup|update|uninstall|remove|status|doctor|heal|menu)
      ACTION="$1"
      shift
      ;;
    --plugin)
      PLUGIN="${2:-all}"
      shift 2
      ;;
    --plugin=*)
      PLUGIN="${1#*=}"
      shift
      ;;
    --magpie)
      MAGPIE="${2:-}"
      shift 2
      ;;
    --magpie=*)
      MAGPIE="${1#*=}"
      shift
      ;;
    --lang)
      LANGARG="${2:-}"
      shift 2
      ;;
    --lang=*)
      LANGARG="${1#*=}"
      shift
      ;;
    -y|--yes)
      YES=1
      shift
      ;;
    --purge-data)
      PURGE=1
      shift
      ;;
    --dry-run)
      DRY=1
      shift
      ;;
    --check-only)
      CHECK=1
      shift
      ;;
    --auto)
      AUTO=1
      shift
      ;;
    --json)
      JSON=1
      shift
      ;;
    --no-color)
      NOCOLOR=1
      shift
      ;;
    -v|--version)
      VERSIONFLAG=1
      shift
      ;;
    -h|--help)
      ACTION="help"
      shift
      ;;
    *)
      echo "未知参数: $1（使用 ./install.sh --help 查看用法）" >&2
      exit 2
      ;;
  esac
done

if [ "$VERSIONFLAG" -eq 1 ] && [ -z "$ACTION" ]; then
  exec node "$CLI" --version
fi

if [ -z "$ACTION" ]; then
  if [ -t 0 ] && [ -t 1 ] && [ "$YES" -ne 1 ] && [ "$JSON" -ne 1 ]; then
    ACTION="menu"
  else
    ACTION="install"
  fi
fi

if [ "$ACTION" = "setup" ]; then ACTION="install"; fi
if [ "$ACTION" = "remove" ]; then ACTION="uninstall"; fi

set -- "$CLI" "$ACTION"
[ "$PLUGIN" != "all" ] && set -- "$@" --plugin "$PLUGIN"
[ -n "$MAGPIE" ] && set -- "$@" --magpie "$MAGPIE"
[ -n "$LANGARG" ] && set -- "$@" --lang "$LANGARG"
[ "$YES" -eq 1 ] && set -- "$@" --yes
[ "$PURGE" -eq 1 ] && set -- "$@" --purge-data
[ "$DRY" -eq 1 ] && set -- "$@" --dry-run
[ "$CHECK" -eq 1 ] && set -- "$@" --check-only
[ "$AUTO" -eq 1 ] && set -- "$@" --auto
[ "$JSON" -eq 1 ] && set -- "$@" --json
[ "$NOCOLOR" -eq 1 ] && set -- "$@" --no-color

exec node "$@"
