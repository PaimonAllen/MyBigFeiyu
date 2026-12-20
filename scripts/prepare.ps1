<#
.SYNOPSIS
    MyBigFeiyu 一键准备：调用三方库 dafeiyu-astrbot 的 bootstrap.ps1。

.DESCRIPTION
    - 首次运行会从根目录 .env.example 生成 .env（之后请填入真实密钥与 QQ 号）
    - 建虚拟环境、安装核心插件依赖、组装 payload、跑离线回归测试与部署前体检
    - 实际逻辑在 third_party\dafeiyu-astrbot\deploy-kit\bootstrap.ps1，本脚本只做根目录包装

.PARAMETER WithBili
    同时准备 B 站自主活动插件（Pillow / mcp，需 Python 3.12+）

.PARAMETER Offline
    跳过联网 pip 安装，只组装 payload 并跑标准库离线测试

.PARAMETER IndexUrl
    Python 包镜像源，默认清华镜像（国内直连 PyPI 容易卡住）；传空字符串则用上游默认源

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\prepare.ps1
#>
[CmdletBinding()]
param(
    [switch]$WithBili,
    [switch]$Offline,
    [string]$IndexUrl = 'https://pypi.tuna.tsinghua.edu.cn/simple'
)

$ErrorActionPreference = 'Stop'

try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
    $OutputEncoding = [System.Text.UTF8Encoding]::new()
} catch { }

$env:PYTHONUTF8 = '1'
$env:PYTHONIOENCODING = 'utf-8'
if ($IndexUrl -and -not $Offline) {
    $env:UV_DEFAULT_INDEX = $IndexUrl
    $env:PIP_INDEX_URL = $IndexUrl
}

$RepoRoot = Split-Path -Parent $PSScriptRoot
$UpstreamRoot = Join-Path $RepoRoot 'third_party\dafeiyu-astrbot'
$Bootstrap = Join-Path $UpstreamRoot 'deploy-kit\bootstrap.ps1'

if (-not (Test-Path -LiteralPath $Bootstrap)) {
    throw "找不到三方库引导脚本：$Bootstrap"
}

$envFile = Join-Path $RepoRoot '.env'
$envExample = Join-Path $RepoRoot '.env.example'
if (-not (Test-Path -LiteralPath $envFile) -and (Test-Path -LiteralPath $envExample)) {
    Copy-Item -LiteralPath $envExample -Destination $envFile
    Write-Host "==> 已从 .env.example 生成 .env：$envFile" -ForegroundColor Yellow
    Write-Host '    请填入 DEEPSEEK_API_KEY / DASHSCOPE_API_KEY / QQ_ACCOUNT / OWNER_QQ（.env 不会被提交）' -ForegroundColor Yellow
}

# --- 预置虚拟环境与依赖（含 tzdata）---
# Windows 上 zoneinfo 依赖 tzdata 包；缺失会让 schedule_awareness 的时区换算回退 UTC。
if (-not $Offline) {
    $venv = Join-Path $UpstreamRoot '.venv'
    $venvPy = Join-Path $venv 'Scripts\python.exe'
    if (-not (Test-Path -LiteralPath $venvPy)) {
        $venvPy = Join-Path $venv 'bin\python'
    }
    $uvCmd = Get-Command uv -ErrorAction SilentlyContinue
    if (-not (Test-Path -LiteralPath $venvPy)) {
        if ($uvCmd) {
            Write-Host '==> 用 uv 创建虚拟环境（三方库 .venv）'
            & $uvCmd.Source venv --quiet $venv
        } else {
            $pyCmd = Get-Command python -ErrorAction Stop
            Write-Host '==> 创建虚拟环境（三方库 .venv）'
            & $pyCmd.Source -m venv $venv
        }
        if ($LASTEXITCODE -ne 0) { throw "创建虚拟环境失败（退出码 $LASTEXITCODE）" }
        $venvPy = Join-Path $venv 'Scripts\python.exe'
        if (-not (Test-Path -LiteralPath $venvPy)) { $venvPy = Join-Path $venv 'bin\python' }
    }

    $reqArgs = @('-r', (Join-Path $UpstreamRoot 'deploy-kit\requirements-plugin.txt'), 'tzdata')
    if ($WithBili) {
        $biliReq = Join-Path $UpstreamRoot 'plugin\astrbot_plugin_bili_activity\requirements.txt'
        if (Test-Path -LiteralPath $biliReq) { $reqArgs += @('-r', $biliReq) }
    }

    Write-Host '==> 预装插件依赖（dashscope / imageio-ffmpeg / aiohttp / tzdata ...）'
    if ($uvCmd) {
        $installArgs = @('pip', 'install', '--python', $venvPy, '-q')
        if ($IndexUrl) { $installArgs += @('-i', $IndexUrl) }
        $installArgs += $reqArgs
        & $uvCmd.Source @installArgs
        $installCode = $LASTEXITCODE
    } else {
        $installArgs = @('-m', 'pip', 'install', '-q', '--disable-pip-version-check')
        if ($IndexUrl) { $installArgs += @('-i', $IndexUrl) }
        $installArgs += $reqArgs
        & $venvPy @installArgs
        $installCode = $LASTEXITCODE
    }
    if ($installCode -ne 0) {
        throw "预装插件依赖失败（退出码 $installCode）；可尝试更换 -IndexUrl 或加 -Offline"
    }
}

# 优先用 PowerShell 7（pwsh）跑上游脚本，避免 Windows PowerShell 5.1 下 UTF-8 中文输出乱码
$shell = Get-Command pwsh -ErrorAction SilentlyContinue
$psExe = if ($shell) { $shell.Source } else { 'powershell.exe' }

$bootstrapArgs = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $Bootstrap)
if ($WithBili) { $bootstrapArgs += '-WithBili' }
if ($Offline) { $bootstrapArgs += '-Offline' }

& $psExe @bootstrapArgs
$code = $LASTEXITCODE
if ($code -ne 0) {
    throw "bootstrap.ps1 失败（退出码 $code）"
}

Write-Host ''
Write-Host '==> 本地准备完成。接下来：' -ForegroundColor Cyan
Write-Host "  1. 填写 $envFile 中的密钥与 QQ 号"
Write-Host '  2. 按 docs\启动清单.md 安装并启动 AstrBot + NapCat'
Write-Host '  3. 运行 scripts\install-payload.ps1 -AstrBotData "<AstrBot数据目录>" 导入插件'
Write-Host '  4. 全部启动后运行 scripts\preflight.ps1 -Stage post 复查'
