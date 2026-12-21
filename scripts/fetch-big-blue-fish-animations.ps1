param(
  [string]$OutDir = "",
  [switch]$CompatOnly,
  [switch]$Force,
  [ValidateSet("all", "regular", "winter")]
  [string]$Outfit = "all",
  [ValidateRange(1, 32)]
  [int]$ThrottleLimit = 8
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if ([string]::IsNullOrWhiteSpace($OutDir)) {
  $OutDir = Join-Path $root "bot\assets\big-blue-fish\animations"
}
$manifestPath = Join-Path $root "bot\assets\big-blue-fish\animations-manifest.txt"
$base = "https://raw.githubusercontent.com/Bai-Cute/big-blue-fish-desktop-pet/main/code/BigBlueFish.Windows/assets/fish/"

if (-not (Test-Path $manifestPath)) {
  throw "找不到动作清单：$manifestPath"
}

$paths = @(Get-Content -Path $manifestPath -Encoding UTF8 | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$filtered = @($paths | Where-Object {
  $p = $_
  $okOutfit = $Outfit -eq "all" -or ($Outfit -eq "regular" -and -not $p.StartsWith("winter/")) -or ($Outfit -eq "winter" -and $p.StartsWith("winter/"))
  $okCompat = (-not $CompatOnly) -or $p.StartsWith("compat/") -or $p.StartsWith("winter/compat/")
  $okOutfit -and $okCompat
})

$todo = @()
foreach ($rel in $filtered) {
  $dest = Join-Path $OutDir ($rel -replace "/", [IO.Path]::DirectorySeparatorChar)
  if (-not $Force -and (Test-Path $dest) -and ((Get-Item $dest).Length -gt 0)) { continue }
  $todo += [pscustomobject]@{ Rel = $rel; Dest = $dest }
}

Write-Host "动作清单：$($paths.Count) 个；本次筛选：$($filtered.Count) 个；待下载：$($todo.Count) 个"
Write-Host "保存目录：$OutDir"
if ($todo.Count -eq 0) {
  Write-Host "全部文件已存在，无需下载。"
  exit 0
}

$done = 0
$failed = @()

if ($PSVersionTable.PSVersion.Major -ge 7 -and $todo.Count -gt 1) {
  Write-Host "使用 PowerShell 7 并行下载（并发 $ThrottleLimit）..."
  $todo | ForEach-Object -Parallel {
    $rel = $_.Rel
    $dest = $_.Dest
    $baseUrl = $using:base
    $encoded = (($rel -split "/") | ForEach-Object { [uri]::EscapeDataString($_) }) -join "/"
    $url = $baseUrl + $encoded
    $dir = Split-Path -Parent $dest
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $ok = $false
    for ($try = 1; $try -le 3 -and -not $ok; $try++) {
      try {
        Invoke-WebRequest -Uri $url -OutFile $dest -TimeoutSec 180 -UseBasicParsing -ErrorAction Stop
        if ((Test-Path $dest) -and ((Get-Item $dest).Length -gt 0)) { $ok = $true }
      } catch {
        if (Test-Path $dest) { Remove-Item $dest -Force -ErrorAction SilentlyContinue }
        if ($try -lt 3) { Start-Sleep -Seconds ($try * 2) }
      }
    }
    [pscustomobject]@{ Rel = $rel; Ok = $ok }
  } -ThrottleLimit $ThrottleLimit | ForEach-Object {
    if ($_.Ok) {
      $done += 1
      if ($done % 10 -eq 0 -or $done -eq $todo.Count) {
        Write-Host "进度：$done / $($todo.Count)"
      }
    } else {
      $failed += $_.Rel
      Write-Host "失败：$($_.Rel)"
    }
  }
} else {
  Write-Host "逐文件下载（当前 PowerShell $($PSVersionTable.PSVersion.Major)，PowerShell 7+ 可并行加速）..."
  foreach ($item in $todo) {
    $dest = $item.Dest
    $dir = Split-Path -Parent $dest
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    $encoded = (($item.Rel -split "/") | ForEach-Object { [uri]::EscapeDataString($_) }) -join "/"
    $url = $base + $encoded
    $ok = $false
    for ($try = 1; $try -le 3 -and -not $ok; $try++) {
      try {
        Invoke-WebRequest -Uri $url -OutFile $dest -TimeoutSec 180 -UseBasicParsing -ErrorAction Stop
        if ((Test-Path $dest) -and ((Get-Item $dest).Length -gt 0)) { $ok = $true }
      } catch {
        if (Test-Path $dest) { Remove-Item $dest -Force -ErrorAction SilentlyContinue }
        if ($try -lt 3) { Start-Sleep -Seconds ($try * 2) }
      }
    }
    if ($ok) {
      $done += 1
      if ($done % 10 -eq 0 -or $done -eq $todo.Count) {
        Write-Host "进度：$done / $($todo.Count)"
      }
    } else {
      $failed += $item.Rel
      Write-Host "失败：$($item.Rel)"
    }
  }
}

if ($failed.Count -gt 0) {
  Write-Warning "有 $($failed.Count) 个文件下载失败，重新运行本脚本会跳过已成功文件并续传："
  $failed | ForEach-Object { Write-Host "  $_" }
  exit 1
}
Write-Host "完成：本次下载 $done 个文件。"
Write-Host "如果还需要另一种画风/清晰度，可加 -Outfit regular|winter 或 -CompatOnly 再运行。"
