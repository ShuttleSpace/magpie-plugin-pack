# 鹊巢 / 鹊楼 标准安装、更新、卸载与体检入口（Windows PowerShell）
# 品牌化交互流程统一由零依赖 Node CLI（scripts/magpie-pack.mjs）提供：
#   .\install.ps1                                       # TTY 进入品牌横幅 + 编号菜单；非 TTY 等价 install --yes（纯 JSON）
#   .\install.ps1 -Action install                       # 安装向导（编号步骤 / 默认项 / 计划摘要 / 结果总结）
#   .\install.ps1 -Action update [-CheckOnly|-Auto]     # 更新：TTY 先预览「当前版本 → 最新版本」再确认
#   .\install.ps1 -Action uninstall [-DryRun] [-PurgeData] [-Yes]
#   .\install.ps1 -Action status|doctor|heal
#   .\install.ps1 -Plugin hud|nest -Magpie "D:\...\magpie.exe" -Yes -Json -NoColor
param(
    [ValidateSet("", "menu", "install", "setup", "update", "uninstall", "status", "doctor", "heal")]
    [string]$Action = "",
    [ValidateSet("all", "hud", "nest")]
    [string]$Plugin = "all",
    [string]$Magpie = "",
    [switch]$Yes,
    [switch]$PurgeData,
    [switch]$DryRun,
    [switch]$CheckOnly,
    [switch]$Auto,
    [switch]$Json,
    [switch]$NoColor
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$cli = Join-Path $root "scripts\magpie-pack.mjs"

if (-not (Test-Path -LiteralPath $cli)) {
    Write-Host "未找到 scripts\magpie-pack.mjs，请确认仓库完整。" -ForegroundColor Red
    exit 1
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Host ""
    Write-Host "  Magpie Plugin Pack · 交互式安装需要 Node.js >= 22" -ForegroundColor Cyan
    Write-Host "  作者  鸿枫 / hongmaple · https://scale-os.hongmaple.top/"
    Write-Host "  官网  https://hongmaple0820.github.io/magpie-plugin-pack/"
    Write-Host "  协议  Magpie Plugin Pack 社区许可协议 v2.0（制品免费含商用，源码商用需授权）"
    Write-Host ""
    Write-Host "  请先安装 Node.js >= 22：https://nodejs.org/ ，然后重新运行本脚本。" -ForegroundColor Yellow
    exit 1
}

$isTty = $false
try {
    $isTty = (-not [Console]::IsInputRedirected) -and (-not [Console]::IsOutputRedirected)
} catch {
    $isTty = $false
}

$effectiveAction = $Action
if (-not $effectiveAction) {
    $effectiveAction = if ($isTty -and -not $Yes -and -not $Json) { "menu" } else { "install" }
}
if ($effectiveAction -eq "setup") { $effectiveAction = "install" }

$cliArgs = @($cli, $effectiveAction)
if ($Plugin -and $Plugin -ne "all") { $cliArgs += @("--plugin", $Plugin) }
if ($Magpie) { $cliArgs += @("--magpie", $Magpie) }
if ($Yes) { $cliArgs += "--yes" }
if ($PurgeData) { $cliArgs += "--purge-data" }
if ($DryRun) { $cliArgs += "--dry-run" }
if ($CheckOnly) { $cliArgs += "--check-only" }
if ($Auto) { $cliArgs += "--auto" }
if ($Json) { $cliArgs += "--json" }
if ($NoColor) { $cliArgs += "--no-color" }

& $nodeCmd.Source @cliArgs
exit $LASTEXITCODE
