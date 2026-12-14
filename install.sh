#!/usr/bin/env sh
# 鹊巢 / 鹊楼 标准安装、更新、卸载与体检脚本（macOS / Linux / Git Bash）
# 用法:
#   ./install.sh [install|update|uninstall|status] [--plugin all|hud|nest] [--yes] [--purge-data]
#   MAGPIE=/path/to/magpie ./install.sh
set -e

ROOT="$(cd "$(dirname "$0")" && pwd)"
ACTION="install"
PLUGIN="all"
YES=0
PURGE_DATA=0

while [ $# -gt 0 ]; do
  case "$1" in
    install|update|uninstall|status|doctor|heal)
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
    -y|--yes)
      YES=1
      shift
      ;;
    --purge-data)
      PURGE_DATA=1
      shift
      ;;
    -h|--help)
      echo "用法: ./install.sh [install|update|uninstall|status] [--plugin all|hud|nest] [--yes] [--purge-data]"
      exit 0
      ;;
    *)
      echo "未知参数: $1" >&2
      exit 1
      ;;
  esac
done

EXE=""
if [ -n "$MAGPIE" ]; then
  EXE="$MAGPIE"
elif command -v magpie >/dev/null 2>&1; then
  EXE="$(command -v magpie)"
fi

if [ -z "$EXE" ] && [ "$ACTION" != "status" ] && [ "$ACTION" != "doctor" ] && [ "$ACTION" != "heal" ]; then
  echo "找不到 magpie。请把 magpie 放进 PATH，或：MAGPIE=/path/to/magpie ./install.sh" >&2
  exit 1
fi

TARGETS="magpie-nest magpie-hud"
if [ "$PLUGIN" = "hud" ]; then
  TARGETS="magpie-hud"
elif [ "$PLUGIN" = "nest" ]; then
  TARGETS="magpie-nest"
fi

LIFECYCLE_MJS="$ROOT/plugins/magpie-hud/lib/lifecycle.mjs"

if [ "$ACTION" = "doctor" ]; then
  node "$LIFECYCLE_MJS" doctor
  exit $?
fi

if [ "$ACTION" = "heal" ]; then
  node "$LIFECYCLE_MJS" heal --no-restart
  exit $?
fi

check_registered() {
  name="$1"
  if command -v node >/dev/null 2>&1 && [ -f "$LIFECYCLE_MJS" ]; then
    LC_PATH="$LIFECYCLE_MJS" PLUGIN_NAME="$name" node --input-type=module -e '
      import { pathToFileURL } from "node:url";
      const { readHostContext } = await import(pathToFileURL(process.env.LC_PATH).href);
      const h = readHostContext();
      const hit = process.env.PLUGIN_NAME === "magpie-nest" ? h.nestEntry : h.entry;
      process.stdout.write(hit ? hit.spec : "");
    ' 2>/dev/null || true
  fi
}

if [ "$ACTION" = "status" ]; then
  echo "=== 鹊巢 / 鹊楼 安装与健康状态 ==="
  echo "Magpie CLI : ${EXE:-未在 PATH 发现}"
  for nm in $TARGETS; do
    dir="$ROOT/plugins/$nm"
    [ -f "$dir/package.json" ] || continue
    reg="$(check_registered "$nm")"
    echo "  - $nm : ${reg:-未注册或无法读取 plugins.json}"
  done
  if command -v node >/dev/null 2>&1 && [ -f "$LIFECYCLE_MJS" ]; then
    node "$LIFECYCLE_MJS" status
  fi
  exit 0
fi

if [ "$ACTION" = "install" ]; then
  echo "magpie: $EXE"
  FAILED=0
  for nm in $TARGETS; do
    dir="$ROOT/plugins/$nm"
    [ -d "$dir" ] && [ -f "$dir/package.json" ] || continue
    reg="$(check_registered "$nm")"
    if [ -n "$reg" ]; then
      echo "✓ $nm 已安装 ($reg)，跳过重复添加（升级请用 ./install.sh update）"
      continue
    fi
    echo "==> 安装 $nm"
    "$EXE" plugin add "$dir" || { echo "!! 失败: $nm" >&2; FAILED=1; }
  done
  if [ "$FAILED" -ne 0 ]; then
    exit 1
  fi
  if [ "$PLUGIN" != "nest" ] && command -v node >/dev/null 2>&1 && [ -f "$LIFECYCLE_MJS" ]; then
    node "$LIFECYCLE_MJS" sync-hooks >/dev/null 2>&1 || true
  fi
  echo "全部完成。GUI 里到 插件 -> 已安装 打开渠道或进入「鹊楼」设置中心。"
  exit 0
fi

if [ "$ACTION" = "update" ]; then
  if [ "$PLUGIN" != "nest" ] && command -v node >/dev/null 2>&1 && [ -f "$LIFECYCLE_MJS" ]; then
    node "$LIFECYCLE_MJS" stop-hud >/dev/null 2>&1 || true
  fi
  if command -v git >/dev/null 2>&1 && [ -d "$ROOT/.git" ]; then
    if [ -n "$(git -C "$ROOT" status --porcelain 2>/dev/null)" ]; then
      echo "[提示] 当前 Git 工作区存在未提交改动，跳过 git pull 以免覆盖代码。"
    else
      git -C "$ROOT" pull --ff-only || true
    fi
  fi
  "$EXE" plugin update || true
  if [ "$PLUGIN" != "nest" ] && command -v node >/dev/null 2>&1 && [ -f "$LIFECYCLE_MJS" ]; then
    node "$LIFECYCLE_MJS" sync-hooks >/dev/null 2>&1 || true
  fi
  echo "更新流程完成。若 Magpie 正在运行，请在 GUI 重载插件或重启生效。"
  exit 0
fi

if [ "$ACTION" = "uninstall" ]; then
  echo "=== 即将安全卸载: $TARGETS ==="
  if [ "$YES" -ne 1 ]; then
    printf "确认卸载？(y/N): "
    read -r ans
    case "$ans" in
      y|Y|yes|YES) ;;
      *) echo "已取消卸载。"; exit 0 ;;
    esac
  fi

  if [ "$PLUGIN" != "nest" ] && command -v node >/dev/null 2>&1 && [ -f "$LIFECYCLE_MJS" ]; then
    node "$LIFECYCLE_MJS" stop-hud --disable >/dev/null 2>&1 || true
    node "$LIFECYCLE_MJS" clean-hooks >/dev/null 2>&1 || true
    if [ "$PURGE_DATA" -eq 1 ]; then
      AGENTS_DIR="${MAGPIE_AGENTS_HOME:-$HOME}/.magpie-agents"
      rm -rf "$AGENTS_DIR/hud-settings.json" "$AGENTS_DIR/update-cache.json" "$AGENTS_DIR/quota-history.jsonl" "$AGENTS_DIR/intel-cache.json" "$AGENTS_DIR/channel"
    fi
  fi

  for nm in $TARGETS; do
    "$EXE" plugin rm "$ROOT/plugins/$nm" >/dev/null 2>&1 || "$EXE" plugin rm "$nm" || true
    echo "✓ 已尝试从 Magpie 移除 $nm"
  done
  echo "安全卸载完成。"
  exit 0
fi
