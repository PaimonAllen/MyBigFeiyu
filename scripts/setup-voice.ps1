# 大肥鱼 /唱歌 本地推理环境安装脚本（Windows PowerShell）
# 含 RVC（feiyu/hanser）与 So-VITS-SVC 4.1（yousa）声线；声库/运行时写入 gitignored 的 bot/assets/voice/models 与 runtime/voice-sovits
# 前置：Python 3.10（建议已有 CUDA 版 torch + torchaudio，例如 conda/Anaconda ML 环境）+ ffmpeg + Node.js >= 20
# 用法：powershell -ExecutionPolicy Bypass -File scripts\setup-voice.ps1 -BasePython "C:\Path\To\python.exe"
# 说明：模型/素材仅限个人非商业使用，详见 CREDITS.md 与模型 NOTICE/COPYRIGHT。
param(
  [string]$BasePython = "python",
  [switch]$SkipPackages,
  [switch]$SkipAssets
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$venv = Join-Path $root "runtime\voice-venv"
$py = Join-Path $venv "Scripts\python.exe"
$uv = Get-Command uv -ErrorAction SilentlyContinue

if (-not (Test-Path $py)) {
  Write-Host "创建隔离虚拟环境：$venv（复用基础 Python 的 site-packages）" -ForegroundColor Cyan
  if ($uv) {
    uv venv --python $BasePython --system-site-packages $venv
  } else {
    & $BasePython -m venv --system-site-packages $venv
  }
  if ($LASTEXITCODE -ne 0) { throw "创建虚拟环境失败" }
}

if (-not $SkipPackages) {
  Write-Host "安装 HTDemucs / RVC 推理依赖（首次可能较久，fairseq 需要 C++ 编译环境）..." -ForegroundColor Cyan
  if ($uv) {
    uv pip install --python $py demucs
    uv pip install --python $py --no-deps rvc-python==0.1.5
    uv pip install --python $py av faiss-cpu==1.7.3 librosa omegaconf==2.0.6 praat-parselmouth pyworld soundfile torchcrepe loguru ffmpeg-python requests tqdm fastapi pydantic uvicorn python-multipart fairseq==0.12.2 scikit-learn
    # 复用基础环境中的 CUDA torch；若基础环境没有，则装官方 cu121 wheel
    uv pip uninstall --python $py torch torchaudio torchvision
    & $py -c "import torch" 2>$null
    if ($LASTEXITCODE -ne 0) {
      uv pip install --python $py torch==2.3.1 torchaudio==2.3.1 --index-url https://download.pytorch.org/whl/cu121
    }
    uv pip install --python $py numpy==1.26.4
  } else {
    & $py -m pip install demucs
    & $py -m pip install --no-deps rvc-python==0.1.5
    & $py -m pip install av faiss-cpu==1.7.3 librosa omegaconf==2.0.6 praat-parselmouth pyworld soundfile torchcrepe loguru ffmpeg-python requests tqdm fastapi pydantic uvicorn python-multipart fairseq==0.12.2 scikit-learn
    & $py -m pip uninstall -y torch torchaudio torchvision
    & $py -c "import torch" 2>$null
    if ($LASTEXITCODE -ne 0) {
      & $py -m pip install torch==2.3.1 torchaudio==2.3.1 --index-url https://download.pytorch.org/whl/cu121
    }
    & $py -m pip install numpy==1.26.4
  }
}

Write-Host "检查 Python 推理环境..." -ForegroundColor Cyan
& $py -c "import torch, torchaudio, numpy, scipy, librosa, soundfile, soxr, faiss, fairseq, sklearn, rvc_python; print('torch', torch.__version__, 'cuda', torch.cuda.is_available(), 'numpy', numpy.__version__, 'sklearn', sklearn.__version__)"
if ($LASTEXITCODE -ne 0) {
  Write-Warning "推理环境 import 检查失败；可查看上方错误，必要时设 VOICE_DEVICE=cpu 或重跑并检查 C++ 编译环境"
}

if (-not $SkipAssets) {
  $baseModelDir = Join-Path $venv "Lib\site-packages\rvc_python\base_model"
  node scripts/fetch-voice-assets.mjs --base-model-dir $baseModelDir
  if ($LASTEXITCODE -ne 0) { throw "下载翻唱模型/基础模型失败" }
}

Write-Host "完成。启动/重启机器人后发送 /唱歌 雨爱 测试；如遇 ffmpeg 缺失请安装并加入 PATH（或设 VOICE_FFMPEG）。" -ForegroundColor Green
