# 鹊巢 / 鹊楼 标准安装、更新、卸载与体检脚本（Windows PowerShell）
# 用法:
#   .\install.ps1                                       # 幂等安装全部插件
#   .\install.ps1 -Action update                        # 安全停 HUD 后更新仓库/远端插件并同步钩子
#   .\install.ps1 -Action uninstall [-Yes] [-PurgeData] # 安全卸载插件与托管钩子（默认保留个人设置）
#   .\install.ps1 -Action status                        # 查看版本、注册状态、HUD 进程与钩子健康度
#   .\install.ps1 -Action doctor                        # 运行 8 维深度体检诊断
#   .\install.ps1 -Action heal                          # 一键自愈修复异常配置、过期钩子与残余碎片
#   .\install.ps1 -Plugin hud|nest -Magpie "D:\...\magpie.exe"
param(
    [ValidateSet("install", "update", "uninstall", "status", "doctor", "heal")]
    [string]$Action = "install",
    [ValidateSet("all", "hud", "nest")]
    [string]$Plugin = "all",
    [string]$Magpie = "",
    [switch]$Yes,
    [switch]$PurgeData
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot

function Find-MagpieExe {
    $candidates = @()
    if ($Magpie -and (Test-Path -LiteralPath $Magpie)) { $candidates += $Magpie }
    $fromPath = Get-Command magpie -ErrorAction SilentlyContinue
    if ($fromPath) { $candidates += $fromPath.Source }
    $candidates += @(
        "$env:ProgramFiles\magpie-windows-amd64.exe",
        "${env:ProgramFiles(x86)}\magpie-windows-amd64.exe",
        "$env:LOCALAPPDATA\magpie\magpie-windows-amd64.exe"
    )
    foreach ($c in $candidates) {
        if ($c -and (Test-Path -LiteralPath $c)) { return $c }
    }
    return $null
}

function Get-PluginsJsonPath {
    $candidates = @()
    if ($env:XDG_CONFIG_HOME) { $candidates += (Join-Path $env:XDG_CONFIG_HOME "magpie\plugins.json") }
    $candidates += (Join-Path $HOME ".config\magpie\plugins.json")
    if ($env:APPDATA) { $candidates += (Join-Path $env:APPDATA "magpie\plugins.json") }
    foreach ($p in $candidates) {
        if (Test-Path -LiteralPath $p) { return $p }
    }
    return $candidates[0]
}

function Get-RegisteredEntries {
    $file = Get-PluginsJsonPath
    if (-not (Test-Path -LiteralPath $file)) { return @() }
    try {
        $json = Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($null -ne $json.plugins) { return @($json.plugins) }
    } catch {}
    return @()
}

function Match-PluginEntry($entries, [string]$pluginName) {
    $needle = $pluginName.ToLowerInvariant()
    foreach ($e in $entries) {
        $spec = ([string]$e.spec).Replace('\', '/').ToLowerInvariant()
        if ($spec -eq $needle -or $spec -eq "npm:$needle" -or $spec.StartsWith("$needle@") -or $spec.StartsWith("npm:$needle@") -or $spec.EndsWith("/$needle") -or $spec.Contains("/$needle/")) {
            return $e
        }
    }
    return $null
}

function Strip-SpecTag([string]$spec) {
    if (-not $spec) { return "" }
    if ($spec -match '^[a-zA-Z]:[\\/]|^\.|^/') { return $spec }
    if ($spec.StartsWith("github:")) { return $spec }
    if ($spec.StartsWith("npm:")) { $spec = $spec.Substring(4) }
    return ($spec -replace '(?<!^)@[^@/]+$', '')
}

function Stop-HudFromRepo {
    $targets = @(
        (Join-Path $root "plugins\magpie-hud\desktop-rust\magpie-hud-native.exe"),
        (Join-Path $root "plugins\magpie-hud\desktop-native\magpie-hud-native.exe")
    ) | ForEach-Object { $_.ToLowerInvariant() }

    $procs = Get-CimInstance Win32_Process -Filter "Name LIKE 'magpie-hud-native%.exe'" -ErrorAction SilentlyContinue
    $stopped = 0
    foreach ($p in $procs) {
        $ep = [string]$p.ExecutablePath
        if ($ep -and ($targets -contains $ep.ToLowerInvariant())) {
            Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
            Write-Host ("  [停浮窗] 已关闭 PID " + $p.ProcessId + " 以释放文件锁") -ForegroundColor DarkGray
            $stopped++
        }
    }
    return $stopped
}

$wantNames = switch ($Plugin) {
    "hud"  { @("magpie-hud") }
    "nest" { @("magpie-nest") }
    default { @("magpie-nest", "magpie-hud") }
}

$plugins = @()
foreach ($nm in $wantNames) {
    $dir = Join-Path (Join-Path $root "plugins") $nm
    $pkgFile = Join-Path $dir "package.json"
    if (Test-Path -LiteralPath $pkgFile) {
        $pkg = Get-Content -LiteralPath $pkgFile -Raw -Encoding UTF8 | ConvertFrom-Json
        $plugins += [pscustomobject]@{
            Name = $nm
            Dir  = $dir
            Version = [string]$pkg.version
        }
    }
}

if ($plugins.Count -eq 0) {
    Write-Host "plugins/ 下未找到可操作插件（请检查目录结构）。" -ForegroundColor Red
    exit 1
}

$exe = Find-MagpieExe
if (-not $exe -and $Action -notin @("status", "doctor", "heal")) {
    Write-Host '找不到 magpie，请用 -Magpie 指定完整路径：' -ForegroundColor Red
    Write-Host '  powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Magpie "D:\Program Files\magpie-windows-amd64.exe"'
    exit 1
}

$entries = Get-RegisteredEntries
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
$lifecycleScript = Join-Path $root "plugins\magpie-hud\lib\lifecycle.mjs"

if ($Action -eq "doctor") {
    if (-not $nodeCmd -or -not (Test-Path -LiteralPath $lifecycleScript)) {
        Write-Host "未找到 Node.js 或 lifecycle.mjs，无法运行体检。" -ForegroundColor Red
        exit 1
    }
    & $nodeCmd.Source $lifecycleScript doctor
    exit $LASTEXITCODE
}

if ($Action -eq "heal") {
    if (-not $nodeCmd -or -not (Test-Path -LiteralPath $lifecycleScript)) {
        Write-Host "未找到 Node.js 或 lifecycle.mjs，无法运行一键自愈。" -ForegroundColor Red
        exit 1
    }
    & $nodeCmd.Source $lifecycleScript heal --no-restart
    exit $LASTEXITCODE
}

if ($Action -eq "status") {
    Write-Host "=== 鹊巢 / 鹊楼 安装与健康状态 ===" -ForegroundColor Cyan
    Write-Host ("Magpie CLI : " + $(if ($exe) { $exe } else { "未在 PATH 发现" }))
    Write-Host ("配置目录   : " + (Split-Path -Parent (Get-PluginsJsonPath)))
    Write-Host ""
    foreach ($p in $plugins) {
        $ent = Match-PluginEntry $entries $p.Name
        $regText = if ($ent) { "已注册 (" + $ent.spec + ")" } else { "未注册" }
        $color = if ($ent) { "Green" } else { "Yellow" }
        Write-Host ("  - " + $p.Name + " v" + $p.Version + " : " + $regText) -ForegroundColor $color
    }
    if ($nodeCmd -and (Test-Path -LiteralPath $lifecycleScript)) {
        Write-Host ""
        $lcJson = & $nodeCmd.Source $lifecycleScript status
        if ($LASTEXITCODE -eq 0 -and $lcJson) {
            $lc = $lcJson | ConvertFrom-Json
            Write-Host ("  桌面 HUD 进程 : " + $(if ($lc.desktop.binary) { $lc.desktop.binary } else { "未内置" }))
            Write-Host ("  安装形态      : " + $lc.install.label + $(if ($lc.install.dirty) { " (有未提交改动)" } else { "" }))
            Write-Host ("  Agent 钩子    : 已接入 " + $lc.hooks.installedCount + " 路 · 需更新 " + $lc.hooks.outdatedCount + " 路")
            Write-Host ("  数据目录      : " + $lc.data.dir + " (" + $lc.data.fileCount + " 个文件)")
        }
    }
    exit 0
}

if ($Action -eq "install") {
    Write-Host ("magpie: " + $exe) -ForegroundColor DarkGray
    $failed = @()
    foreach ($p in $plugins) {
        $ent = Match-PluginEntry $entries $p.Name
        if ($ent) {
            Write-Host ("✓ " + $p.Name + " (v" + $p.Version + ") 已安装，跳过重复添加。如需升级请使用 -Action update") -ForegroundColor Green
            continue
        }
        Write-Host ("==> 安装 " + $p.Name + " v" + $p.Version) -ForegroundColor Cyan
        & $exe plugin add $p.Dir
        if ($LASTEXITCODE -ne 0) { $failed += $p.Name }
    }
    if ($failed.Count -gt 0) {
        Write-Host ("部分插件安装失败：" + ($failed -join ", ")) -ForegroundColor Red
        exit 1
    }
    if (($wantNames -contains "magpie-hud") -and $nodeCmd -and (Test-Path -LiteralPath $lifecycleScript)) {
        Write-Host "==> 同步已检测 Agent 通道钩子" -ForegroundColor Cyan
        & $nodeCmd.Source $lifecycleScript sync-hooks | Out-Null
    }
    Write-Host ""
    Write-Host "安装完成。打开 Magpie → 插件 → 已安装 即可登录渠道或进入「鹊楼」设置中心。" -ForegroundColor Green
    exit 0
}

if ($Action -eq "update") {
    Write-Host "==> 1/3 安全停止本地桌面 HUD 进程（解除文件占用）" -ForegroundColor Cyan
    Stop-HudFromRepo | Out-Null

    Write-Host "==> 2/3 检查仓库与插件更新" -ForegroundColor Cyan
    $gitCmd = Get-Command git -ErrorAction SilentlyContinue
    if ($gitCmd -and (Test-Path -LiteralPath (Join-Path $root ".git"))) {
        $dirty = & $gitCmd.Source -C $root status --porcelain
        if ($dirty) {
            Write-Host "  [提示] 检测到当前 Git 工作区存在未提交改动，跳过 git pull 以免覆盖代码。" -ForegroundColor Yellow
        } else {
            & $gitCmd.Source -C $root pull --ff-only
        }
    }
    if ($exe) {
        $hasRemote = $false
        foreach ($p in $plugins) {
            $ent = Match-PluginEntry $entries $p.Name
            if ($ent -and -not ($ent.spec -match '^[a-zA-Z]:[\\/]|^\.|^/')) { $hasRemote = $true }
        }
        if ($hasRemote) {
            & $exe plugin update
        }
    }

    if (($wantNames -contains "magpie-hud") -and $nodeCmd -and (Test-Path -LiteralPath $lifecycleScript)) {
        Write-Host "==> 3/3 同步更新过期 Agent 钩子" -ForegroundColor Cyan
        & $nodeCmd.Source $lifecycleScript sync-hooks | Out-Null
    }
    Write-Host ""
    Write-Host "更新流程完成！若 Magpie 应用正在运行，请在 GUI「插件 → 已安装」重载插件或重启 Magpie 生效。" -ForegroundColor Green
    exit 0
}

if ($Action -eq "uninstall") {
    Write-Host "=== 即将安全卸载以下组件 ===" -ForegroundColor Yellow
    foreach ($p in $plugins) {
        $ent = Match-PluginEntry $entries $p.Name
        Write-Host ("  - 插件: " + $p.Name + $(if ($ent) { " (" + $ent.spec + ")" } else { " (未在 plugins.json 登记)" }))
    }
    if ($wantNames -contains "magpie-hud") {
        Write-Host "  - 停止桌面 HUD 与小鹊浮窗进程（解除文件锁）"
        Write-Host "  - 安全卸载 DSH / Claude Code / OpenCode 托管钩子（完整保留原有配置）"
        if ($PurgeData) {
            Write-Host "  - 清除 ~/.magpie-agents 下鹊楼个人设置与统计缓存 (-PurgeData)" -ForegroundColor Red
        } else {
            Write-Host "  - 保留 ~/.magpie-agents 个人设置与历史统计（加 -PurgeData 可一并清除）" -ForegroundColor DarkGray
        }
    }

    if (-not $Yes) {
        $ans = Read-Host "确认执行以上卸载操作？(y/N)"
        if ($ans -notin @("y", "Y", "yes", "YES")) {
            Write-Host "已取消卸载。" -ForegroundColor DarkGray
            exit 0
        }
    }

    if ($wantNames -contains "magpie-hud") {
        Stop-HudFromRepo | Out-Null
        if ($nodeCmd -and (Test-Path -LiteralPath $lifecycleScript)) {
            & $nodeCmd.Source $lifecycleScript clean-hooks | Out-Null
            Write-Host "✓ 已安全清理 Agent 托管钩子" -ForegroundColor Green
        }
        if ($PurgeData) {
            $agentsDir = if ($env:MAGPIE_AGENTS_HOME) { Join-Path $env:MAGPIE_AGENTS_HOME ".magpie-agents" } else { Join-Path $HOME ".magpie-agents" }
            foreach ($item in @("hud-settings.json", "update-cache.json", "quota-history.jsonl", "intel-cache.json", "channel")) {
                $target = Join-Path $agentsDir $item
                if (Test-Path -LiteralPath $target) {
                    Remove-Item -LiteralPath $target -Recurse -Force -ErrorAction SilentlyContinue
                }
            }
            Write-Host "✓ 已清除鹊楼托管个人数据" -ForegroundColor Green
        }
    }

    $rmFailed = @()
    foreach ($p in $plugins) {
        $ent = Match-PluginEntry $entries $p.Name
        if (-not $ent) {
            Write-Host ("  - 跳过 " + $p.Name + "（未登记）") -ForegroundColor DarkGray
            continue
        }
        $rmTarget = Strip-SpecTag ([string]$ent.spec)
        if (-not $rmTarget) { $rmTarget = $p.Name }
        & $exe plugin rm $rmTarget
        if ($LASTEXITCODE -ne 0 -and $rmTarget -ne $p.Name) {
            & $exe plugin rm $p.Name
        }
        if ($LASTEXITCODE -ne 0) {
            $rmFailed += $p.Name
        } else {
            Write-Host ("✓ 已从 Magpie 移除 " + $p.Name) -ForegroundColor Green
        }
    }

    if ($rmFailed.Count -gt 0) {
        Write-Host ("以下插件未能自动注销：" + ($rmFailed -join ", ") + "；请在 Magpie GUI「插件 → 已安装」手动点击移除。") -ForegroundColor Yellow
        exit 1
    }
    Write-Host ""
    Write-Host "安全卸载全部完成。" -ForegroundColor Green
    exit 0
}
