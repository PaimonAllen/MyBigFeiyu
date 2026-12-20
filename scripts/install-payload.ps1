<#
.SYNOPSIS
    把三方库组装好的 payload（插件）复制到 AstrBot 数据目录。

.DESCRIPTION
    读取 third_party\dafeiyu-astrbot\payload\plugins\*（由 scripts\prepare.ps1 生成），
    复制到 <AstrBotData>\plugins\。覆盖同名插件文件，但不会删除目标里已有的 config.json。
    人格需要按提示手动粘贴到 AstrBot 面板（脚本会打印正文路径）。

.PARAMETER AstrBotData
    AstrBot 的数据目录（Launcher 版在 …\instances\<实例id>\core\data\，手动/Docker 版在 data\）

.PARAMETER PayloadDir
    可选：自定义 payload 目录（默认 third_party\dafeiyu-astrbot\payload）

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\install-payload.ps1 -AstrBotData "C:\AstrBot\data"
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$AstrBotData,
    [string]$PayloadDir = ''
)

$ErrorActionPreference = 'Stop'

try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
    $OutputEncoding = [System.Text.UTF8Encoding]::new()
} catch { }

$RepoRoot = Split-Path -Parent $PSScriptRoot
$UpstreamRoot = Join-Path $RepoRoot 'third_party\dafeiyu-astrbot'
if (-not $PayloadDir) { $PayloadDir = Join-Path $UpstreamRoot 'payload' }
$pluginsSrc = Join-Path $PayloadDir 'plugins'

if (-not (Test-Path -LiteralPath $pluginsSrc)) {
    throw "找不到已组装的 payload：$pluginsSrc`n请先运行 scripts\prepare.ps1（或上游 deploy-kit 的 bootstrap / preflight --stage-payload）"
}
if (-not (Test-Path -LiteralPath $AstrBotData)) {
    throw "AstrBot 数据目录不存在：$AstrBotData`nLauncher 版通常在 …\instances\<实例id>\core\data\，手动/Docker 版在 AstrBot 根目录的 data\"
}

$absData = (Resolve-Path -LiteralPath $AstrBotData).Path
$pluginsDst = Join-Path $absData 'plugins'
New-Item -ItemType Directory -Force -Path $pluginsDst | Out-Null

$count = 0
foreach ($plugin in Get-ChildItem -LiteralPath $pluginsSrc -Directory) {
    $target = Join-Path $pluginsDst $plugin.Name
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    foreach ($item in Get-ChildItem -LiteralPath $plugin.FullName -Force) {
        Copy-Item -LiteralPath $item.FullName -Destination $target -Recurse -Force
    }
    Write-Host "[OK] 插件已复制：$($plugin.Name) -> $target"
    $count++
}

$prompt = Join-Path $PayloadDir 'persona\大肥鱼-system-prompt.txt'
Write-Host ''
if (Test-Path -LiteralPath $prompt) {
    Write-Host "人格正文已备好：$prompt" -ForegroundColor Yellow
    Write-Host '请打开 AstrBot 面板 → 配置 → 人格 → 新建，把整段正文粘贴进去并设为默认人格。'
}

$req = Join-Path $UpstreamRoot 'deploy-kit\requirements-plugin.txt'
Write-Host ''
Write-Host '提醒：插件依赖需装在 AstrBot 自己的 Python 环境里：'
Write-Host "  <AstrBot的python> -m pip install -r `"$req`" tzdata"
Write-Host '  （tzdata 在 Windows 上必需：schedule_awareness 的时区换算依赖它，缺失会回退 UTC）'
Write-Host "已处理 $count 个插件（未删除目标目录里已有的 config.json）。"
