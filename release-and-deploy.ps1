<#
.SYNOPSIS
Magpie Plugin Pack one-click release + dual-host deployment (GitHub Pages + Cloudflare Pages / custom domain).
.DESCRIPTION
Step 1 calls release.ps1 (CI-First guard: wait Ci -> verify Release assets -> publish npm; fails loudly).
Step 2 calls deploy-site.ps1 -Target both (GitHub Pages mirror + Cloudflare Pages main site + HTTPS 200 verify).
Any failure aborts so npm is never ahead of a stale docs site.
#>
param(
  [ValidateSet('split', 'github', 'github-only', 'rust-only', 'npm-only', 'pack', 'ci', 'local')]
  [string]$Mode = 'split',
  [string]$Version = '',
  [ValidateSet('all', 'hud', 'nest')]
  [string]$ReleaseTarget = 'all',
  [string]$Domain = '',
  [string]$PagesDomain = '',
  [switch]$DryRun,
  [switch]$SkipTests,
  [switch]$AllowDirty,
  [switch]$NoWaitCi,
  [switch]$SkipReleaseVerify,
  [switch]$SkipDeployVerify
)

$ErrorActionPreference = 'Stop'
$root = $PSScriptRoot
$releaseScript = Join-Path $root 'release.ps1'
$deployScript = Join-Path $root 'deploy-site.ps1'

Write-Host "==> [1/2] Release (mode=$Mode target=$ReleaseTarget)"
$releaseArgs = @('-Mode', $Mode, '-Target', $ReleaseTarget)
if ($Version)           { $releaseArgs += @('-Version', $Version) }
if ($DryRun)            { $releaseArgs += '-DryRun' }
if ($SkipTests)         { $releaseArgs += '-SkipTests' }
if ($AllowDirty)        { $releaseArgs += '-AllowDirty' }
if ($NoWaitCi)          { $releaseArgs += '-NoWaitCi' }
if ($SkipReleaseVerify) { $releaseArgs += '-SkipReleaseVerify' }
& $releaseScript @releaseArgs
if ($LASTEXITCODE -ne 0) {
  Write-Error "Release failed; deployment aborted."
  exit $LASTEXITCODE
}

Write-Host "==> [2/2] Dual-host deploy (GitHub Pages + Cloudflare Pages)"
$deployArgs = @('-Target', 'both')
if ($Domain)      { $deployArgs += @('-Domain', $Domain) }
if ($PagesDomain) { $deployArgs += @('-PagesDomain', $PagesDomain) }
if ($DryRun)      { $deployArgs += '-DryRun' }
if ($SkipDeployVerify) { $deployArgs += '-SkipVerify' }
& $deployScript @deployArgs
if ($LASTEXITCODE -ne 0) {
  Write-Error "Deployment failed."
  exit $LASTEXITCODE
}

Write-Host "==> Release + dual-host deployment completed."
