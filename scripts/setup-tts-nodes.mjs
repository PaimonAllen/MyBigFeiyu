#!/usr/bin/env node
// 初始化 TTS 说话语音远端节点（Qwen3-TTS + 肥鱼娘/鲸鱼娘参考音）：
// - 检查/创建专用 venv（复用远端已有 CUDA torch + torchaudio），安装 qwen-tts/transformers/accelerate 等
// - 同步 worker 脚本与参考音（mynya/jingjing-voice）
// - 下载/校验 Qwen3-TTS-12Hz-1.7B-Base 权重（约 4.5GB，ModelScope 镜像）
// 用法：node scripts/setup-tts-nodes.mjs [--host 1110-1-tzr] [--skip-deps] [--skip-models] [--check-only]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadAppEnv } from '../src/app.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const hasFlag = (name) => argv.includes(name);
const argValue = (name) => {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : '';
};
const TTS_PACKAGES = [
  'qwen-tts==0.1.1',
  'transformers==4.57.3',
  'accelerate==1.12.0',
  'librosa',
  'soundfile',
  'sox',
  'onnxruntime',
  'einops',
];

function quoteArg(value) {
  return `'${String(value ?? '').replace(/'/g, `'\\''`)}'`;
}

function run(command, args, { input, capture = false, timeout = 0 } = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: 'utf8',
    input,
    stdio: capture
      ? ['pipe', 'pipe', 'pipe']
      : [input !== undefined ? 'pipe' : 'inherit', 'inherit', 'inherit'],
    timeout: timeout > 0 ? timeout : undefined,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const detail = capture ? (result.stderr || result.stdout || '').trim() : '';
    throw new Error(`${command} ${args.join(' ')} 失败（exit ${result.status}）${detail ? `：${detail}` : ''}`);
  }
  return capture ? String(result.stdout || '') : '';
}

function sshBaseArgs(host) {
  const args = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10'];
  let target = host;
  const match = /^(.*):(\d+)$/.exec(host);
  if (match) {
    args.push('-p', match[2]);
    target = match[1];
  }
  args.push(target);
  return args;
}

function dirnamePosix(value) {
  const normalized = String(value || '').replace(/\/+$/, '');
  const index = normalized.lastIndexOf('/');
  return index <= 0 ? '/' : normalized.slice(0, index);
}

function remotePath(remoteHome, value) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (text.startsWith('~/')) return `${remoteHome}/${text.slice(2)}`;
  if (text.startsWith('/')) return text;
  return `${remoteHome}/${text}`;
}

const { config } = loadAppEnv();
const tts = config.tts || {};
let hosts = Array.isArray(tts.remoteHosts) ? tts.remoteHosts.filter(Boolean) : [];
if (hosts.length === 0) {
  hosts = (config.gpu?.nodes || []).filter((node) => node.transport === 'ssh' && node.host).map((node) => node.host);
}
const onlyHost = argValue('--host');
if (onlyHost) hosts = hosts.filter((host) => host === onlyHost);
if (hosts.length === 0) {
  console.error('没有配置 TTS 远端节点：请在 .env 设置 TTS_REMOTE_HOSTS（例如 1110-1-tzr,1110-2-tzr），或本地部署时设 TTS_REMOTE_HOSTS 为空并使用本地路径');
  process.exit(1);
}
const localRefsDir = path.resolve(
  ROOT,
  String(tts.refsDir || '').startsWith('/') || String(tts.refsDir || '').startsWith('~/')
    ? 'bot/assets/voice/models/feiyuniang/refs'
    : tts.refsDir || 'bot/assets/voice/models/feiyuniang/refs',
);
if (!hasFlag('--skip-refs') && !fs.existsSync(localRefsDir)) {
  console.error(`本机参考音目录不存在：${localRefsDir}\n请先运行：node scripts/fetch-tts-assets.mjs --skip-model`);
  process.exit(1);
}
const localDafeiyuRefsDir = path.resolve(
  ROOT,
  String(tts.dafeiyuRefsDir || '').startsWith('/') || String(tts.dafeiyuRefsDir || '').startsWith('~/')
    ? 'bot/assets/voice/models/dafeiyu/refs'
    : tts.dafeiyuRefsDir || 'bot/assets/voice/models/dafeiyu/refs',
);

for (const host of hosts) {
  console.log(`\n=== 配置 TTS 节点 ${host}`);
  const remoteHome = run('ssh', [...sshBaseArgs(host), 'printf %s "$HOME"'], { capture: true, timeout: 15000 }).trim();
  if (!remoteHome) throw new Error(`无法获取 ${host} 的 HOME 目录`);
  const pythonPath = remotePath(remoteHome, tts.pythonPath || '~/mybigfeiyu-gpu/tts-venv/bin/python');
  const workerScript = remotePath(remoteHome, tts.workerScript || '~/mybigfeiyu-gpu/scripts/tts/qwen_tts_worker.py');
  const modelDir = remotePath(remoteHome, tts.modelDir || '~/mybigfeiyu-gpu/models/Qwen3-TTS-12Hz-1.7B-Base');
  const refsDir = remotePath(remoteHome, tts.refsDir || '~/mybigfeiyu-gpu/tts/feiyuniang/refs');
  const dafeiyuRefsDir = remotePath(remoteHome, tts.dafeiyuRefsDir || '~/mybigfeiyu-gpu/tts/dafeiyu/refs');
  const venvDir = dirnamePosix(dirnamePosix(pythonPath));
  const remoteRoot = dirnamePosix(dirnamePosix(modelDir));
  const fetchScript = `${remoteRoot}/scripts/fetch-tts-assets.mjs`;
  const localWorker = path.join(ROOT, 'scripts', 'tts', 'qwen_tts_worker.py');
  const localFetch = path.join(ROOT, 'scripts', 'fetch-tts-assets.mjs');

  console.log('[1/4] 同步 worker 脚本/资源下载脚本/参考音…');
  run('ssh', [...sshBaseArgs(host), `mkdir -p ${quoteArg(dirnamePosix(workerScript))} ${quoteArg(dirnamePosix(fetchScript))} ${quoteArg(modelDir)} ${quoteArg(refsDir)} ${quoteArg(dafeiyuRefsDir)}`]);
  run('scp', ['-q', localWorker, `${host}:${workerScript}`]);
  run('scp', ['-q', localFetch, `${host}:${fetchScript}`]);
  if (!hasFlag('--skip-refs')) {
    const refFiles = fs.readdirSync(localRefsDir).filter((name) => fs.statSync(path.join(localRefsDir, name)).isFile());
    if (refFiles.length > 0) {
      run('scp', ['-q', ...refFiles.map((name) => path.join(localRefsDir, name)), `${host}:${refsDir}/`]);
    }
    if (fs.existsSync(localDafeiyuRefsDir)) {
      const dafeiyuFiles = fs
        .readdirSync(localDafeiyuRefsDir)
        .filter((name) => fs.statSync(path.join(localDafeiyuRefsDir, name)).isFile());
      if (dafeiyuFiles.length > 0) {
        run('scp', [
          '-q',
          ...dafeiyuFiles.map((name) => path.join(localDafeiyuRefsDir, name)),
          `${host}:${dafeiyuRefsDir}/`,
        ]);
      }
    } else {
      console.warn(`本机未找到大肥鱼参考音目录 ${localDafeiyuRefsDir}，跳过同步（/切换声线 大肥鱼 将不可用）`);
    }
  }

  if (!hasFlag('--skip-deps') && !hasFlag('--check-only')) {
    console.log('[2/4] 检查/安装说话语音 Python 依赖…');
    const depsScript = [
      'set -e',
      `VENV=${quoteArg(venvDir)}`,
      `PY=${quoteArg(pythonPath)}`,
      'if [ ! -x "$PY" ]; then',
      '  BASE=""',
      '  for p in "$HOME/miniconda3/envs/cudadev/bin/python" "$(command -v python3 || true)" "$(command -v python || true)"; do',
      '    [ -n "$p" ] && [ -x "$p" ] || continue',
      '    if "$p" -c "import torch, torchaudio" >/dev/null 2>&1; then BASE="$p"; break; fi',
      '    [ -z "$BASE" ] && BASE="$p"',
      '  done',
      '  [ -n "$BASE" ] || { echo "未找到可用 Python（需要含 torch/torchaudio 的 CUDA 环境）" >&2; exit 1; }',
      '  "$BASE" -m venv --system-site-packages "$VENV"',
      'fi',
      `if ! "$PY" -c "import torch, torchaudio, qwen_tts, transformers, soundfile" >/dev/null 2>&1; then`,
      `  "$PY" -m pip install --disable-pip-version-check -q ${TTS_PACKAGES.map(quoteArg).join(' ')}`,
      'fi',
      '"$PY" -c "import torch, torchaudio, qwen_tts, transformers, soundfile; print(\'tts deps ok:\', torch.__version__, \'cuda\', torch.cuda.is_available(), \'transformers\', transformers.__version__)"',
    ].join('\n');
    run('ssh', [...sshBaseArgs(host), 'bash -s'], { input: depsScript });
  }

  if (!hasFlag('--skip-models')) {
    console.log('[3/4] 下载/校验 Qwen3-TTS-12Hz-1.7B-Base 权重（约 4.5GB，支持断点续传）…');
    const modelScript = `set -e\ncd ${quoteArg(remoteRoot)}\nnode ${quoteArg(fetchScript)} --model-dir ${quoteArg(modelDir)} --skip-voice --connections 4 ${hasFlag('--check-only') ? '--check' : ''}`;
    run('ssh', [...sshBaseArgs(host), 'bash -s'], { input: modelScript });
  } else {
    console.log('[3/4] --skip-models：跳过权重下载');
  }
  console.log('[4/4] 检查远端 TTS 运行条件…');
  const verifyScript = [
    'set -e',
    `test -x ${quoteArg(pythonPath)}`,
    `test -f ${quoteArg(workerScript)}`,
    `test -f ${quoteArg(refsDir)}/B01_669.wav`,
    `test -f ${quoteArg(dafeiyuRefsDir)}/dafeiyu_ref.wav && echo '大肥鱼声线参考音：已就绪' || echo '提示：未找到 大肥鱼 参考音（dafeiyu_ref.wav），仅 肥鱼娘 可用'`,
    `test -f ${quoteArg(modelDir)}/model.safetensors`,
    `test -f ${quoteArg(modelDir)}/speech_tokenizer/model.safetensors`,
    `${quoteArg(pythonPath)} -c "import torch, torchaudio, qwen_tts, transformers, soundfile; print('tts node ok:', torch.__version__, torch.cuda.is_available())"`,
  ].join('\n');
  run('ssh', [...sshBaseArgs(host), 'bash -s'], { input: verifyScript });
  console.log(`=== TTS 节点 ${host} 完成 ✓`);
}
