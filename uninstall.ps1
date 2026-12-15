# 安全卸载脚本（薄封装转发至 install.ps1 -Action uninstall）
# 默认保留 ~/.magpie-agents 下的个人数据；只有显式 -PurgeData 才会清除，且交互模式下需输入 PURGE 二次确认。
# 用法:
#   .\uninstall.ps1                        # TTY 先预览「将移除 / 将保留」再确认
#   .\uninstall.ps1 -DryRun                # 只预览不删除
#   .\uninstall.ps1 -Plugin hud -Yes       # 非交互（纯 JSON），保留个人数据
#   .\uninstall.ps1 -Plugin hud -Yes -PurgeData
param(
    [ValidateSet("all", "hud", "nest")]
    [string]$Plugin = "all",
    [string]$Magpie = "",
    [switch]$Yes,
    [switch]$PurgeData,
    [switch]$DryRun,
    [switch]$Json,
    [switch]$NoColor
)

& (Join-Path $PSScriptRoot "install.ps1") -Action uninstall -Plugin $Plugin -Magpie $Magpie -Yes:$Yes -PurgeData:$PurgeData -DryRun:$DryRun -Json:$Json -NoColor:$NoColor
exit $LASTEXITCODE
