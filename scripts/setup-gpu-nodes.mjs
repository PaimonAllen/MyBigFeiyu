#!/usr/bin/env node
// 初始化 GPU 远端节点（SSH 服务器）：同步绘图 worker/fetch 脚本、创建 venv 安装 diffusers、下载 NoobAI 权重
// 用法：node scripts/setup-gpu-nodes.mjs [--node server1|server2] [--skip-deps] [--skip-models] [--check-only]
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
const DIFFUSERS_PACKAGES = ['diffusers==0.31.0', 'transformers==4.46.3', 'accelerate==1.1.1'];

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

function sshBaseArgs(node) {
  const args = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10'];
  if (node.port && Number(node.port) !== 22) args.push('-p', String(node.port));
  if (Array.isArray(node.sshArgs)) args.push(...node.sshArgs.map(String));
  args.push(String(node.host));
  return args;
}

function remotePath(remoteHome, value) {
  const text = String(value || '').trim();
  if (!text) return '';
  if (text.startsWith('~/')) return `${remoteHome}/${text.slice(2)}`;
  if (text.startsWith('/')) return text;
  return `${remoteHome}/${text}`;
}

function dirnamePosix(value) {
  const normalized = String(value || '').replace(/\/+$/, '');
  const index = normalized.lastIndexOf('/');
  return index <= 0 ? '/' : normalized.slice(0, index);
}

function ensureRemoteScript(node, remoteHome) {
  const workerScript = remotePath(remoteHome, node.workerScript || '~/mybigfeiyu-gpu/scripts/image/generate.py');
  const modelDir = remotePath(remoteHome, node.modelDir || '~/mybigfeiyu-gpu/models/noobai-xl-vpred');
  const scriptsDir = dirnamePosix(dirnamePosix(workerScript));
  const remoteDir = dirnamePosix(scriptsDir);
  const fetchScript = `${remoteDir}/scripts/fetch-image-assets.mjs`;
  const localWorker = path.join(ROOT, 'scripts', 'image', 'generate.py');
  const localFetch = path.join(ROOT, 'scripts', 'fetch-image-assets.mjs');
  run('ssh', [...sshBaseArgs(node), `mkdir -p ${quoteArg(dirnamePosix(workerScript))} ${quoteArg(dirnamePosix(fetchScript))} ${quoteArg(modelDir)}`]);
  run('scp', ['-q', ...(node.port && Number(node.port) !== 22 ? ['-P', String(node.port)] : []), localWorker, `${node.host}:${workerScript}`]);
  run('scp', ['-q', ...(node.port && Number(node.port) !== 22 ? ['-P', String(node.port)] : []), localFetch, `${node.host}:${fetchScript}`]);
  return { workerScript, modelDir, fetchScript, remoteDir };
}

function ensureRemoteDeps(node, remoteHome) {
  const pythonPath = remotePath(remoteHome, node.pythonPath || '~/mybigfeiyu-gpu/venv/bin/python');
  const venvDir = dirnamePosix(dirnamePosix(pythonPath));
  const script = [
    'set -e',
    `VENV=${quoteArg(venvDir)}`,
    `PY=${quoteArg(pythonPath)}`,
    'if [ ! -x "$PY" ]; then',
    '  BASE=""',
    '  for p in "$HOME/miniconda3/envs/cudadev/bin/python" "$(command -v python3 || true)" "$(command -v python || true)"; do',
    '    [ -n "$p" ] && [ -x "$p" ] || continue',
    '    if "$p" -c "import torch" >/dev/null 2>&1; then BASE="$p"; break; fi',
    '    [ -z "$BASE" ] && BASE="$p"',
    '  done',
    '  [ -n "$BASE" ] || { echo "未找到可用 Python（建议 conda 环境含 CUDA torch）" >&2; exit 1; }',
    '  "$BASE" -m venv --system-site-packages "$VENV"',
    'fi',
    `if ! "$PY" -c "import torch, diffusers, transformers, accelerate" >/dev/null 2>&1; then`,
    `  "$PY" -m pip install --disable-pip-version-check -q ${DIFFUSERS_PACKAGES.map(quoteArg).join(' ')}`,
    'fi',
    '"$PY" -c "import torch, diffusers, transformers, accelerate; print(\'python deps ok:\', torch.__version__, \'cuda\', torch.cuda.is_available(), \'diffusers\', diffusers.__version__)"',
  ].join('\n');
  run('ssh', [...sshBaseArgs(node), 'bash -s'], { input: script });
  return pythonPath;
}

function ensureRemoteModels(node, remoteHome, { skipModels, checkOnly }) {
  const paths = ensureRemoteScript(node, remoteHome);
  if (skipModels) return paths;
  const args = [
    'node',
    quoteArg(paths.fetchScript),
    '--model-dir',
    quoteArg(paths.modelDir),
    '--source',
    'auto',
    '--connections',
    '4',
    ...(checkOnly ? ['--check'] : []),
  ].join(' ');
  const script = `set -e\ncd ${quoteArg(paths.remoteDir)}\n${args}`;
  run('ssh', [...sshBaseArgs(node), 'bash -s'], { input: script });
  return paths;
}

const { config } = loadAppEnv();
const remoteNodes = (config.gpu?.nodes || []).filter((node) => node.transport === 'ssh');
if (remoteNodes.length === 0) {
  console.error('没有配置远端 GPU 节点：请在 .env 设置 GPU_SERVER1_HOST / GPU_SERVER2_HOST（或先运行 GPU_SCHEDULER_ENABLED=false）');
  process.exit(1);
}
const filterNode = argValue('--node');
const targets = filterNode ? remoteNodes.filter((node) => node.id === filterNode) : remoteNodes;
if (targets.length === 0) {
  console.error(`找不到远端节点：${filterNode}（可用：${remoteNodes.map((node) => node.id).join(', ')}）`);
  process.exit(1);
}

for (const node of targets) {
  console.log(`\n=== 配置 GPU 节点 ${node.id}（${node.label || node.host} → ${node.host}）`);
  const remoteHome = run('ssh', [...sshBaseArgs(node), 'printf %s "$HOME"'], { capture: true, timeout: 15000 }).trim();
  if (!remoteHome) throw new Error(`无法获取 ${node.host} 的 HOME 目录`);
  if (!hasFlag('--skip-deps') && !hasFlag('--check-only')) {
    console.log('[1/3] 检查/安装 Python 依赖…');
    ensureRemoteDeps(node, remoteHome);
  }
  if (!hasFlag('--skip-models')) {
    console.log('[2/3] 同步绘图脚本并检查/下载模型权重（约 6.5GB，支持断点续传）…');
    ensureRemoteModels(node, remoteHome, { skipModels: false, checkOnly: hasFlag('--check-only') });
  } else {
    console.log('[2/3] 同步绘图脚本（--skip-models 跳过权重检查）…');
    ensureRemoteScript(node, remoteHome);
  }
  console.log('[3/3] 检查完成 ✓');
}
