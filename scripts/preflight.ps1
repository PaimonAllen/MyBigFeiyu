<#
.SYNOPSIS
    包装三方库 deploy-kit/preflight.py：在本仓库根目录做部署前/后体检。

.DESCRIPTION
    默认使用三方库虚拟环境 third_party\dafeiyu-astrbot\.venv 里的 Python（如已创建），
    否则退回系统 python；默认读取根目录 .env（如存在）。

.PARAMETER Stage
    install（默认，安装前体检）或 post（全部启动后复查：6199 / 6185 / 6099 应监听）

.PARAMETER EnvFile
    指定 .env 路径；默认使用仓库根目录 .env

.PARAMETER WithBili
    连同 B 站自主活动插件的依赖与时区一起检查

.PARAMETER Json
    输出机器可读 JSON

.EXAMPLE
    powershell -ExecutionPolicy Bypass -File scripts\preflight.ps1
    powershell -ExecutionPolicy Bypass -File scripts\preflight.ps1 -Stage post
#>
[CmdletBinding()]
param(
    [ValidateSet('install', 'post')]
    [string]$Stage = 'install',
    [string]$EnvFile = '',
    [switch]$WithBili,
    [switch]$Json
)

$ErrorActionPreference = 'Stop'

try {
    [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new()
    $OutputEncoding = [System.Text.UTF8Encoding]::new()
} catch { }

$env:PYTHONUTF8 = '1'
$env:PYTHONIOENCODING = 'utf-8'

$RepoRoot = Split-Path -Parent $PSScriptRoot
$UpstreamRoot = Join-Path $RepoRoot 'third_party\dafeiyu-astrbot'
$Preflight = Join-Path $UpstreamRoot 'deploy-kit\preflight.py'
if (-not (Test-Path -LiteralPath $Preflight)) {
    throw "找不到体检脚本：$Preflight"
}

if (-not $EnvFile) {
    $candidate = Join-Path $RepoRoot '.env'
    if (Test-Path -LiteralPath $candidate) { $EnvFile = $candidate }
} elseif (-not [System.IO.Path]::IsPathRooted($EnvFile)) {
    $EnvFile = Join-Path (Get-Location).Path $EnvFile
}

$venvPy = Join-Path $UpstreamRoot '.venv\Scripts\python.exe'
if (Test-Path -LiteralPath $venvPy) {
    $python = $venvPy
} else {
    $cmd = Get-Command python -ErrorAction SilentlyContinue
    if (-not $cmd) { throw '找不到 python，请先安装 Python 3.10+ 并加入 PATH' }
    $python = $cmd.Source
}

$pyArgs = @($Preflight, '--stage', $Stage)
if ($EnvFile) { $pyArgs += @('--env', $EnvFile) }
if ($WithBili) { $pyArgs += '--with-bili' }
if ($Json) { $pyArgs += '--json' }

& $python @pyArgs
exit $LASTEXITCODE
