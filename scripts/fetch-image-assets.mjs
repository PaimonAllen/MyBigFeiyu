#!/usr/bin/env node
// 下载 /画图 使用的开源二次元权重（默认 NoobAI-XL V-Pred 1.0 diffusers 组件，约 6.5GB）
// 权重写入 gitignored 目录（默认 runtime/image-models/noobai-xl-vpred，可用 --model-dir 或 IMAGE_MODEL_DIR 指定）
// 仅用于个人非商业用途；模型许可：Fair AI Public License 1.0-SD + NoobAI 附加条款（禁止商用），详见 README/CREDITS。
// 支持 HuggingFace 官方 / ModelScope 镜像（自动优先 ModelScope，失败回退 HF）、分块多线程、断点续传、SHA-256 校验。
// 用法：node scripts/fetch-image-assets.mjs [--model-dir <dir>] [--source auto|modelscope|huggingface] [--connections 4] [--check]

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = 'Laxhar/noobai-XL-Vpred-1.0';
const MODELSCOPE_REPO = 'ModelE/noobai-XL-Vpred-1.0';
const HF_BASE_URL = `https://huggingface.co/${REPO}/resolve/main`;
const MODELSCOPE_BASE_URL = `https://www.modelscope.cn/api/v1/models/${MODELSCOPE_REPO}/repo`;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MyBigFeiyu/0.1';

const ASSETS = [
  ['model_index.json', 671, '20cb6cc370f720c90bfdaae5e2a43e1d0545857b4a27e2e67af51576f5177538'],
  ['scheduler/scheduler_config.json', 676, '227b78f3ce3ed1c49b526e274289b3273a4be8b0c19583ae30bd077105bb8e8e'],
  ['text_encoder/config.json', 560, 'cc95865c50a635590c937276065a7edf7f1b7c8a5dac3e89a35a8baf3d89752f'],
  ['text_encoder/model.safetensors', 246144152, '0580de479d979c217e6bc07399e9311e8d681b3a7dc6548b6a41e2ee673bbe40'],
  ['text_encoder_2/config.json', 570, '72d5a791b9aa28183d81660a22b66a4634dc25796d395c59a9ff02ba31187dff'],
  ['text_encoder_2/model.safetensors', 1389382176, '6d594c7736feb8ca106cc0cd85e4ca5c5bc56170c5942a0e30903754142ec6c4'],
  ['tokenizer/merges.txt', 524619, '9fd691f7c8039210e0fced15865466c65820d09b63988b0174bfe25de299051a'],
  ['tokenizer/special_tokens_map.json', 472, 'c4864a9376a8401918425bed71fc14fc0e81f9b59ec45c1cf96cccb2df508eac'],
  ['tokenizer/tokenizer_config.json', 704, '7eb36a76a02551ce8583dbee08d062e672997a5fe1db82ebc642d88c7e79cc96'],
  ['tokenizer/vocab.json', 1059962, 'e089ad92ba36837a0d31433e555c8f45fe601ab5c221d4f607ded32d9f7a4349'],
  ['tokenizer_2/merges.txt', 524619, '9fd691f7c8039210e0fced15865466c65820d09b63988b0174bfe25de299051a'],
  ['tokenizer_2/special_tokens_map.json', 460, 'f118ab3a983206e4f32583448de6bd6aae4ee21869135cef1f5848a753cdaab6'],
  ['tokenizer_2/tokenizer_config.json', 855, '516314ccab66918d7cb647480ac27abd3520d14e1e5825aac99f50c851c16071'],
  ['tokenizer_2/vocab.json', 1059962, 'e089ad92ba36837a0d31433e555c8f45fe601ab5c221d4f607ded32d9f7a4349'],
  ['unet/config.json', 1772, 'cf875d23d4179c413c0878d146c5b8a22cec07522199cc36a2d5c1969791e2f6'],
  ['unet/diffusion_pytorch_model.safetensors', 5135149760, 'd4d0ff7282ad600456ba0d920221af844fda4c5d1f188b59239f0b8187ff190e'],
  ['vae/config.json', 800, '8006dc1b81f5649b872b5ac71305d41d36fc5103fdca8705d279b74189444069'],
  ['vae/diffusion_pytorch_model.safetensors', 167335342, '9d3aca1a278ed7262b9c5d13fa232c088b039a05abbce27c45b5d2c8cc60df1d'],
].map(([relPath, size, sha256]) => ({ relPath, size, sha256 }));

const argv = process.argv.slice(2);
function argValue(name, fallback) {
  const idx = argv.indexOf(name);
  if (idx === -1) return fallback;
  return argv[idx + 1] ?? fallback;
}
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(`用法：node scripts/fetch-image-assets.mjs [选项]
默认模型：${REPO}（NoobAI-XL V-Pred 1.0 diffusers 组件，约 6.5GB）
选项：
  --model-dir <目录>     权重保存目录（默认 runtime/image-models/noobai-xl-vpred，或 IMAGE_MODEL_DIR）
  --source <auto|modelscope|huggingface>  下载源（默认 auto：优先 ModelScope 镜像，失败回退 HuggingFace）
  --connections <N>      大文件并行连接数（默认 4，范围 1~8）
  --check                只校验已下载文件，不下载`);
  process.exit(0);
}
const modelDir = path.resolve(
  ROOT,
  argValue('--model-dir', process.env.IMAGE_MODEL_DIR || path.join('runtime', 'image-models', 'noobai-xl-vpred')),
);
const sourceArg = String(argValue('--source', 'auto')).toLowerCase();
if (!['auto', 'modelscope', 'huggingface'].includes(sourceArg)) {
  console.error(`未知 --source：${sourceArg}（可选 auto/modelscope/huggingface）`);
  process.exit(1);
}
const connections = Math.max(1, Math.min(8, Number(argValue('--connections', '4')) || 4));
const checkOnly = argv.includes('--check');
const sourceOrder =
  sourceArg === 'auto'
    ? ['modelscope', 'huggingface']
    : sourceArg === 'modelscope'
      ? ['modelscope', 'huggingface']
      : ['huggingface'];

function formatBytes(n) {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)}GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)}MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${n}B`;
}

function sourceUrl(source, relPath) {
  if (source === 'modelscope') {
    return `${MODELSCOPE_BASE_URL}?Revision=master&FilePath=${encodeURIComponent(relPath)}`;
  }
  return `${HF_BASE_URL}/${relPath}`;
}

async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function verifyAsset(dest, asset) {
  try {
    const stat = await fsp.stat(dest);
    if (!stat.isFile() || stat.size !== asset.size) return false;
    return (await sha256File(dest)) === asset.sha256;
  } catch {
    return false;
  }
}

function fileSizeOrZero(filePath) {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

/** 下载单个 Range 分块（可断点续传；自动在 ModelScope/HuggingFace 之间回退） */
async function downloadChunk({ asset, start, end, chunkPath, progress }) {
  const expected = end - start + 1;
  let have = Math.min(fileSizeOrZero(chunkPath), expected);
  if (have === expected) return;

  let lastError = null;
  for (let round = 0; round < 3; round += 1) {
    for (const source of sourceOrder) {
      if (have >= expected) return;
      const controller = new AbortController();
      let stalled = false;
      let gotHeaders = false;
      let lastProgressAt = Date.now();
      let stream = null;
      const timer = setInterval(() => {
        if (gotHeaders && Date.now() - lastProgressAt > 60_000) {
          stalled = true;
          controller.abort();
        }
      }, 10_000);
      const headerTimeout = setTimeout(() => {
        if (!gotHeaders) controller.abort();
      }, 30_000);
      try {
        const from = start + have;
        const res = await fetch(sourceUrl(source, asset.relPath), {
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'User-Agent': UA,
            Range: `bytes=${from}-${end}`,
          },
        });
        gotHeaders = true;
        lastProgressAt = Date.now();
        clearTimeout(headerTimeout);
        if (res.status === 416 && have >= expected) return;
        // 部分镜像/CDN 对小文件忽略 Range 直接返回 200 + 完整文件；单文件请求时按全量接收即可
        const fullFileIgnoringRange =
          res.status === 200 && start === 0 && have === 0 && expected === asset.size;
        if (res.status !== 206 && !fullFileIgnoringRange) {
          throw new Error(`HTTP ${res.status}（期望 206 Range）`);
        }
        if (!res.body) throw new Error('响应没有数据流');
        stream = fs.createWriteStream(chunkPath, have > 0 ? { flags: 'a' } : { flags: 'w' });
        let streamError = null;
        const onStreamError = (err) => {
          streamError = err;
        };
        stream.on('error', onStreamError);
        for await (const raw of res.body) {
          if (streamError) throw streamError;
          const buf = Buffer.from(raw);
          if (!stream.write(buf)) {
            await new Promise((resolve) => {
              const onDrain = () => {
                stream.removeListener('close', onClose);
                resolve();
              };
              const onClose = () => {
                stream.removeListener('drain', onDrain);
                resolve();
              };
              stream.once('drain', onDrain);
              stream.once('close', onClose);
            });
          }
          have += buf.length;
          lastProgressAt = Date.now();
          progress.add(buf.length);
        }
        await new Promise((resolve, reject) => {
          if (streamError) {
            reject(streamError);
            return;
          }
          stream.once('error', reject);
          stream.end((err) => (err ? reject(err) : resolve()));
        });
        stream.removeListener('error', onStreamError);
        stream = null;
        if (have !== expected) throw new Error(`分块大小不完整（${have}/${expected}）`);
        return;
      } catch (err) {
        lastError = err;
        if (stream) {
          try {
            stream.destroy();
          } catch {
            // ignore
          }
          stream = null;
        }
        if (have >= expected) return;
        if (stalled) lastError = new Error('下载停滞超时');
      } finally {
        clearTimeout(headerTimeout);
        clearInterval(timer);
      }
    }
    if (round < 2) await new Promise((resolve) => setTimeout(resolve, 1500 * (round + 1)));
  }
  throw new Error(lastError?.message || lastError || '下载失败');
}

async function concatenateChunks(chunkPaths, outPath) {
  await fsp.rm(outPath, { force: true });
  const out = fs.createWriteStream(outPath, { flags: 'w' });
  const outDone = new Promise((resolve, reject) => {
    out.on('error', reject);
    out.on('finish', resolve);
  });
  for (const chunkPath of chunkPaths) {
    await new Promise((resolve, reject) => {
      const input = fs.createReadStream(chunkPath);
      input.on('error', reject);
      input.on('end', resolve);
      input.pipe(out, { end: false });
    });
  }
  out.end();
  await outDone;
}

async function downloadAsset(asset) {
  const dest = path.join(modelDir, asset.relPath);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  if (await verifyAsset(dest, asset)) {
    console.log(`[跳过] ${asset.relPath}（已存在且校验通过）`);
    return;
  }
  if (checkOnly) throw new Error(`缺少或校验失败：${asset.relPath}`);

  // 清理旧版单文件分片残留
  await fsp.rm(`${dest}.part`, { force: true });

  const chunkCount =
    asset.size <= 64 * 1024 * 1024
      ? 1
      : Math.min(8, Math.max(2, Math.ceil(asset.size / (512 * 1024 * 1024))));
  const chunkPaths = [];
  const chunks = [];
  for (let i = 0; i < chunkCount; i += 1) {
    const start = Math.floor((asset.size * i) / chunkCount);
    const end = Math.floor((asset.size * (i + 1)) / chunkCount) - 1;
    const chunkPath = `${dest}.chunk-${i}`;
    chunkPaths.push(chunkPath);
    chunks.push({ start, end, chunkPath, expected: end - start + 1 });
  }
  let completedBefore = 0;
  for (const chunk of chunks) {
    const have = Math.min(fileSizeOrZero(chunk.chunkPath), chunk.expected);
    chunk.done = have === chunk.expected;
    completedBefore += have;
  }
  console.log(
    `[下载] ${asset.relPath}（${formatBytes(asset.size)}${chunkCount > 1 ? `，${chunkCount} 分块 × ${connections} 连接` : ''}${completedBefore ? `，续传 ${formatBytes(completedBefore)}` : ''}，源 ${sourceOrder.join('→')}）`,
  );

  let received = completedBefore;
  let lastReported = received;
  const reportEvery = Math.max(8 * 1024 * 1024, asset.size * 0.05);
  const progress = {
    add(bytes) {
      received += bytes;
      if (received - lastReported >= reportEvery || received >= asset.size) {
        lastReported = received;
        const pct = Math.min(100, (received / asset.size) * 100).toFixed(1);
        console.log(`       ${asset.relPath}: ${pct}%（${formatBytes(received)} / ${formatBytes(asset.size)}）`);
      }
    },
  };

  let nextIndex = 0;
  const pending = chunks.filter((chunk) => !chunk.done);
  async function worker() {
    for (;;) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= pending.length) return;
      const chunk = pending[index];
      await downloadChunk({
        asset,
        start: chunk.start,
        end: chunk.end,
        chunkPath: chunk.chunkPath,
        progress,
      });
    }
  }
  await Promise.all(Array.from({ length: Math.min(connections, pending.length || 1) }, () => worker()));

  const combinedPath = `${dest}.combining`;
  await concatenateChunks(
    chunks.map((chunk) => chunk.chunkPath),
    combinedPath,
  );
  const digest = await sha256File(combinedPath);
  if (digest !== asset.sha256) {
    await fsp.rm(combinedPath, { force: true });
    for (const chunkPath of chunkPaths) await fsp.rm(chunkPath, { force: true });
    throw new Error(`SHA-256 校验失败（期望 ${asset.sha256}，实际 ${digest}）`);
  }
  await fsp.rename(combinedPath, dest);
  for (const chunkPath of chunkPaths) await fsp.rm(chunkPath, { force: true });
  console.log(`[完成] ${asset.relPath}`);
}

async function main() {
  console.log(`模型：${REPO}`);
  console.log(`目标目录：${modelDir}`);
  console.log(`文件数：${ASSETS.length}，总计：${formatBytes(ASSETS.reduce((sum, item) => sum + item.size, 0))}`);
  let failed = 0;
  for (const asset of ASSETS) {
    let lastErr = null;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await downloadAsset(asset);
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        console.warn(`[重试 ${attempt}/3] ${asset.relPath}：${err?.message || err}`);
        if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
      }
    }
    if (lastErr) {
      failed += 1;
      console.error(`[失败] ${asset.relPath}：${lastErr?.message || lastErr}`);
    }
  }
  if (failed > 0) {
    console.error(`完成但有 ${failed} 个文件失败，请重新运行本脚本续传/重试。`);
    process.exitCode = 1;
    return;
  }
  console.log(`全部完成：${modelDir}`);
  if (!checkOnly) {
    console.log('接下来确认 Python 环境（scripts/setup-image.ps1）并把 IMAGE_MODEL_DIR 指到上面目录（如不在默认位置）。');
  }
}

await main();
