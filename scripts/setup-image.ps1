# 安装 /画图 本地开源二次元绘图环境（Windows PowerShell）
# 默认使用 NoobAI-XL V-Pred 1.0（diffusers 组件约 6.5GB，权重写入 gitignored 目录）
# 前置：Node.js >= 20、Python 3.10+（建议已有 CUDA 版 torch 环境；脚本会复用已有 runtime\voice-venv）
# 用法：powershell -ExecutionPolicy Bypass -File scripts\setup-image.ps1 [-BasePython "python"] [-VenvDir "runtime\image-venv"] [-ModelDir "D:\models\noobai-xl-vpred"]
# 说明：模型许可为 Fair AI Public License 1.0-SD + NoobAI 条款，仅限个人非商业使用；详见 README/CREDITS。
param(
  [string]$BasePython = "python",
  [string]$VenvDir = "",
  [string]$ModelDir = "",
  [switch]$SkipPackages,
  [switch]$SkipAssets
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

if (-not $VenvDir) {
  $imageVenv = Join-Path $root "runtime\image-venv"
  $voiceVenv = Join-Path $root "runtime\voice-venv"
  if (Test-Path (Join-Path $imageVenv "Scripts\python.exe")) {
    $venv = $imageVenv
  } elseif (Test-Path (Join-Path $voiceVenv "Scripts\python.exe")) {
    $venv = $voiceVenv
    Write-Host "检测到已有 runtime\voice-venv（含 CUDA torch），复用它安装绘图依赖。" -ForegroundColor Cyan
  } else {
    $venv = $imageVenv
  }
} else {
  $venv = if ([System.IO.Path]::IsPathRooted($VenvDir)) { $VenvDir } else { Join-Path $root $VenvDir }
}
$py = Join-Path $venv "Scripts\python.exe"
$uv = Get-Command uv -ErrorAction SilentlyContinue

function Invoke-Pip {
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$PipArgs)
  if ($uv) {
    & uv pip install --python $py @PipArgs
  } else {
    & $py -m pip install @PipArgs
  }
  if ($LASTEXITCODE -ne 0) { throw "pip 安装失败：$($PipArgs -join ' ')" }
}

if (-not (Test-Path $py)) {
  Write-Host "创建 Python 绘图虚拟环境：$venv" -ForegroundColor Cyan
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $venv) | Out-Null
  if ($uv) {
    & uv venv --python $BasePython $venv
  } else {
    & $BasePython -m venv $venv
  }
  if ($LASTEXITCODE -ne 0) { throw "创建 Python 虚拟环境失败" }
}

if (-not $SkipPackages) {
  Write-Host "检查/安装 CUDA torch（已有可用 CUDA torch 时不会重装）..." -ForegroundColor Cyan
  $null = & $py -c "import torch, sys; sys.exit(0 if torch.cuda.is_available() else 1)" 2>$null
  if ($LASTEXITCODE -ne 0) {
    Invoke-Pip "torch==2.3.1" "torchvision==0.18.1" "torchaudio==2.3.1" "--index-url" "https://download.pytorch.org/whl/cu121"
  }

  Write-Host "安装 diffusers / transformers / accelerate（固定兼容 torch 2.3.1 版本，避免覆盖 CUDA torch）..." -ForegroundColor Cyan
  Invoke-Pip "numpy==1.26.4" "pillow" "safetensors" "regex" "requests" "pyyaml" "filelock" "tqdm" "psutil" "importlib-metadata"
  Invoke-Pip "--no-deps" "diffusers==0.31.0" "transformers==4.46.3" "accelerate==1.1.1" "tokenizers==0.20.3" "huggingface_hub==0.26.5"
}

Write-Host "校验 Python 绘图依赖..." -ForegroundColor Cyan
& $py -c "import torch, diffusers, transformers, accelerate, PIL; print('torch', torch.__version__, 'cuda', torch.cuda.is_available(), 'diffusers', diffusers.__version__, 'transformers', transformers.__version__)"
if ($LASTEXITCODE -ne 0) { throw "Python 绘图依赖校验失败" }

if (-not $SkipAssets) {
  $fetchArgs = @("scripts/fetch-image-assets.mjs")
  if ($ModelDir) { $fetchArgs += @("--model-dir", $ModelDir) }
  node @fetchArgs
  if ($LASTEXITCODE -ne 0) { throw "下载/校验绘图模型权重失败" }
}

if (-not $ModelDir -and $env:IMAGE_MODEL_DIR) { $ModelDir = $env:IMAGE_MODEL_DIR }
if (-not $ModelDir) { $ModelDir = "runtime\image-models\noobai-xl-vpred" }

Write-Host ""
Write-Host "完成。请确认 .env 中画图配置（如模型不在默认目录需设置 IMAGE_MODEL_DIR）：" -ForegroundColor Green
Write-Host "  IMAGE_ENABLED=true"
Write-Host "  IMAGE_MODEL_PRESET=noobai-xl-vpred"
Write-Host ("  IMAGE_MODEL_DIR={0}" -f $ModelDir)
Write-Host "  IMAGE_PYTHON=runtime\image-venv\Scripts\python.exe（若复用 voice-venv 则填 runtime\voice-venv\Scripts\python.exe）"
Write-Host "  IMAGE_GPU_MODE=auto   # 显存紧张可设 sequential（后台慢速渲染）"
Write-Host "重启机器人后发送 /画图 芙宁娜 海边泳装 即可测试；先用 node scripts/doctor.js 查看画图状态。"
