#!/usr/bin/env node
// 下载 /唱歌 所需的 RVC（大肥鱼 / hanser）与 So-VITS-SVC 4.1（泠鸢yousa）声线模型、
// So-VITS-SVC 4.1-Stable 源码与 RVC 基础模型/基频模型（HTDemucs 权重由 demucs 在首次推理时自动缓存）。
// 所需下载资源约 1.6GB：87MB（大肥鱼模型+索引）+ 129MB（hanser 压缩包）+ 约 560MB（yousa 声线）
// + 约 370MB（RVC HuBERT/RMVPE）+ 约 325MB（So-VITS RMVPE 压缩包）+ 约 0.8MB（So-VITS 源码）
// + 84MB（HTDemucs 首次缓存），均写入 gitignored 目录，不随仓库分发。
// 用法：node scripts/fetch-voice-assets.mjs [--base-model-dir <dir>]
// 注意：所有声线仅允许个人本地非商业使用；hanser / yousa 声线均为第三方粉丝二创模型，
// 未取得本人或相关权利人授权，仅限本地自用，禁止公开分发/商用/冒充。详见 bot/assets/voice/ATTRIBUTION.md。

import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
function argValue(name, fallback) {
  const idx = argv.indexOf(name);
  if (idx === -1) return fallback;
  return argv[idx + 1] ?? fallback;
}
const defaultBaseDir = path.join(ROOT, 'runtime', 'voice-venv', 'Lib', 'site-packages', 'rvc_python', 'base_model');
const baseModelDir = path.resolve(ROOT, argValue('--base-model-dir', defaultBaseDir));
const modelDir = path.join(ROOT, 'bot', 'assets', 'voice', 'models', 'feiyu');
const hanserDir = path.join(ROOT, 'bot', 'assets', 'voice', 'models', 'hanser');
const yousaDir = path.join(ROOT, 'bot', 'assets', 'voice', 'models', 'yousa');
const sovitsDir = path.join(ROOT, 'runtime', 'voice-sovits', 'so-vits-svc-4.1-Stable');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MyBigFeiyu/0.1';

const HF_FE = 'https://huggingface.co/Esmerubphire/FeiyuVoice-RVC/resolve/main';
const HF_RVC_BASE = 'https://huggingface.co/Daswer123/RVC_Base/resolve/main';
const HF_HANSER_ZIP = 'https://huggingface.co/Ranzee/SilverWolf/resolve/main/SilverWolf.zip';
const HF_YOUSA_SOVITS = 'https://huggingface.co/yousaforever/yousa_so-vits-svc4.1_v1/resolve/main';

// 泠鸢yousa 声线（So-VITS-SVC 4.1 粉丝二创歌声转换模型，G_25000.pth = iteration 569；个人本地非商用）。
const yousaAssets = [
  {
    url: `${HF_YOUSA_SOVITS}/G_25000.pth`,
    dest: path.join(yousaDir, 'yousa.pth'),
    size: 542_789_405,
    sha256: '4bd2ebf081dbf11c5ae9b6f9b3f3029bc2133d44f7b9d8a35af2cc7a654c2cb1',
    label: 'yousa.pth（泠鸢yousa So-VITS-SVC 4.1 声线权重）',
    parallel: true,
  },
  {
    url: `${HF_YOUSA_SOVITS}/config.json`,
    dest: path.join(yousaDir, 'config.json'),
    size: 1_575,
    sha256: 'cd99b95671695cc7bc26e37ecb8acacb1b555fc7b5caf11b95dc8b32052b99ad',
    label: 'config.json（yousa So-VITS 声线配置）',
  },
  {
    url: `${HF_YOUSA_SOVITS}/kmeans_10000.pt`,
    dest: path.join(yousaDir, 'kmeans_10000.pt'),
    size: 15_422_521,
    sha256: '51851476dc93038a6c77031b562e5bc65a73800a09cd4a5c5d21e98290f1c221',
    label: 'kmeans_10000.pt（yousa 声线聚类检索模型）',
    parallel: true,
  },
];

// So-VITS-SVC 4.1-Stable 源码（AGPL-3.0；固定 commit 730930d3...，仅下载到 gitignored runtime/ 目录）。
const SOVITS_ZIP_URL =
  'https://github.com/svc-develop-team/so-vits-svc/archive/730930d337d171479eadf305f96cbed4bb393e77.zip';
const SOVITS_ZIP_SIZE = 840_868;
const SOVITS_ZIP_SHA256 = '491a15935d5f72965cee51768a2d0a7ab91fc7a868ab619dbc6bebce16025b05';

// RMVPE 基频模型（So-VITS 4.1 推荐版，非 RVC 版 rmvpe.pt；解压后 model.pt -> pretrain/rmvpe.pt）。
const RMVPE_ZIP_URL = 'https://github.com/yxlllc/RMVPE/releases/download/230917/rmvpe.zip';
const RMVPE_ZIP_SIZE = 340_638_958;
const RMVPE_ZIP_SHA256 = '54ae40d9c066d998b94574f6ef0deea19ed1565bd655b3f0d9b1ad612fb5309c';
const RMVPE_MODEL = {
  dest: path.join(sovitsDir, 'pretrain', 'rmvpe.pt'),
  size: 368_492_925,
  sha256: '19dc1809cf4cdb0a18db93441816bc327e14e5644b72eeaae5220560c6736fe2',
  label: 'rmvpe.pt（So-VITS 4.1 RMVPE 基频模型）',
};

// hanser 声线（Silver Wolf / Honkai Star Rail，CV hanser）RVC v2 275 epochs；个人本地非商用。
const hanserAssets = [
  {
    name: 'hanser.pth',
    dest: path.join(hanserDir, 'hanser.pth'),
    zipEntry: 'SW_e275_s6050.pth',
    size: 55_226_033,
    sha256: 'd2f8769e4a77f379d43b26a2aa239389db7f4b49f48f42cb9e87e04df03a53c0',
    label: 'hanser.pth（hanser RVC v2 声线权重）',
  },
  {
    name: 'hanser.index',
    dest: path.join(hanserDir, 'hanser.index'),
    zipEntry: 'added_IVF1016_Flat_nprobe_1_SW_v2.index',
    size: 125_279_139,
    sha256: '6419a49d854d228ca9073644fd81149f584f91e769b690f2dcc309e276a5e197',
    label: 'hanser.index（hanser 声线检索索引）',
  },
];
const hanserZip = {
  url: HF_HANSER_ZIP,
  size: 129_458_908,
  sha256: 'be4cb1d9b049620cc882aed1363c878854708c096c442db14c3ba3f6d0a1c007',
};

const assets = [
  {
    url: `${HF_FE}/FeiyuVoice-RVC-v2.pth`,
    dest: path.join(modelDir, 'FeiyuVoice-RVC-v2.pth'),
    size: 55_172_901,
    sha256: '53a0b3aa0482a327e01281a91566a3ffc04ca8dd8c9b1d2d82b4927cfb981445',
    label: 'FeiyuVoice-RVC-v2.pth（大肥鱼 RVC 声库）',
    parallel: true,
  },
  {
    url: `${HF_FE}/FeiyuVoice-RVC-v1.index`,
    dest: path.join(modelDir, 'FeiyuVoice-RVC-v1.index'),
    size: 32_004_419,
    sha256: '3821de84cf7ad3e2be40475ee06c261da03be25b0583e571f568da2658a0732a',
    label: 'FeiyuVoice-RVC-v1.index（检索索引）',
    parallel: true,
  },
  {
    url: `${HF_FE}/manifest-v2.json`,
    dest: path.join(modelDir, 'manifest-v2.json'),
    label: 'manifest-v2.json',
  },
  {
    url: `${HF_FE}/NOTICE.md`,
    dest: path.join(modelDir, 'NOTICE.md'),
    label: 'NOTICE.md',
  },
  {
    url: `${HF_FE}/COPYRIGHT.md`,
    dest: path.join(modelDir, 'COPYRIGHT.md'),
    label: 'COPYRIGHT.md',
  },
  {
    url: `${HF_RVC_BASE}/hubert_base.pt`,
    dest: path.join(baseModelDir, 'hubert_base.pt'),
    label: 'hubert_base.pt（ContentVec/HuBERT 基础模型）',
    parallel: true,
  },
  {
    url: `${HF_RVC_BASE}/rmvpe.pt`,
    dest: path.join(baseModelDir, 'rmvpe.pt'),
    label: 'rmvpe.pt（RVC 音高提取模型）',
    parallel: true,
  },
  ...yousaAssets,
];

async function sha256File(filePath) {
  return await new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function alreadyValid(asset) {
  try {
    const stat = await fsp.stat(asset.dest);
    if (!stat.isFile() || stat.size < 64) return false;
    if (asset.size && stat.size !== asset.size) return false;
    if (asset.sha256) {
      const hash = await sha256File(asset.dest);
      if (hash !== asset.sha256) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function downloadSimple(asset) {
  const res = await fetch(asset.url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0) throw new Error('下载结果为空');
  await fsp.mkdir(path.dirname(asset.dest), { recursive: true });
  await fsp.writeFile(asset.dest, buf);
  return buf.length;
}

async function downloadParallel(asset, { workers = 6, chunkSize = 4 * 1024 * 1024 } = {}) {
  await fsp.mkdir(path.dirname(asset.dest), { recursive: true });
  const probe = await fetch(asset.url, {
    headers: { 'User-Agent': UA, Range: 'bytes=0-0' },
    redirect: 'follow',
  });
  if (!probe.ok) throw new Error(`HTTP ${probe.status}`);
  const contentRange = probe.headers.get('content-range') || '';
  const match = /bytes\s+0-0\/(\d+)/i.exec(contentRange);
  const total = match ? Number(match[1]) : asset.size;
  if (!total || total <= 0) throw new Error('无法获取文件大小');
  const firstByte = await probe.arrayBuffer();
  const tmp = `${asset.dest}.download`;
  const handle = await fsp.open(tmp, 'w+');
  try {
    await handle.truncate(total);
    await handle.write(Buffer.from(firstByte), 0, firstByte.byteLength, 0);
    const ranges = [];
    for (let start = chunkSize; start < total; start += chunkSize) {
      ranges.push({ start, end: Math.min(total - 1, start + chunkSize - 1) });
    }
    let done = firstByte.byteLength;
    let next = 0;
    let lastPrint = Date.now();
    const startedAt = Date.now();
    async function worker() {
      while (next < ranges.length) {
        const idx = next++;
        const { start, end } = ranges[idx];
        let lastErr = null;
        for (let attempt = 0; attempt < 4; attempt += 1) {
          try {
            const res = await fetch(asset.url, {
              headers: { 'User-Agent': UA, Range: `bytes=${start}-${end}` },
              redirect: 'follow',
            });
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.length !== end - start + 1) throw new Error(`分块长度异常 ${buf.length}`);
            await handle.write(buf, 0, buf.length, start);
            done += buf.length;
            if (Date.now() - lastPrint > 2000) {
              lastPrint = Date.now();
              const speed = done / 1024 / Math.max(0.1, (Date.now() - startedAt) / 1000);
              console.log(
                `  ${asset.label}: ${(done / 1048576).toFixed(1)}/${(total / 1048576).toFixed(1)}MB (${speed.toFixed(0)} KB/s)`,
              );
            }
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err;
            await new Promise((r) => setTimeout(r, 1200));
          }
        }
        if (lastErr) throw lastErr;
      }
    }
    await Promise.all(Array.from({ length: Math.min(workers, ranges.length) }, () => worker()));
  } catch (err) {
    await handle.close();
    await fsp.rm(tmp, { force: true });
    throw err;
  }
  await handle.close();
  await fsp.rename(tmp, asset.dest);
  return total;
}

function extractZip(zipPath, destDir, label = '压缩包') {
  const psQuote = (value) => `'${String(value).replace(/'/g, "''")}'`;
  const attempts =
    process.platform === 'win32'
      ? [
          ['tar', ['-xf', zipPath, '-C', destDir]],
          [
            'powershell.exe',
            [
              '-NoProfile',
              '-NonInteractive',
              '-Command',
              `Expand-Archive -LiteralPath ${psQuote(zipPath)} -DestinationPath ${psQuote(destDir)} -Force`,
            ],
          ],
        ]
      : [
          ['unzip', ['-o', zipPath, '-d', destDir]],
          ['tar', ['-xf', zipPath, '-C', destDir]],
        ];
  let lastError = null;
  for (const [command, args] of attempts) {
    try {
      execFileSync(command, args, { stdio: 'ignore', windowsHide: true });
      return;
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`解压 ${label} 失败：${lastError?.message || lastError || 'unknown'}`);
}

async function findFileByName(dir, name) {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name === name) return full;
    if (entry.isDirectory()) {
      const nested = await findFileByName(full, name);
      if (nested) return nested;
    }
  }
  return null;
}

const HANSER_NOTICE = `# hanser 声线（本地自用）

- 模型来源：Hugging Face \`Ranzee/SilverWolf\`（Silver Wolf CN / Honkai Star Rail，CV hanser），RVC v2 · 40k · 275 epochs。
- 镜像：\`jsnsbsbjwj/SilverWolf\`；模型文件经本脚本下载到本地 gitignored 目录 \`bot/assets/voice/models/hanser/\`，不随 Git 分发。
- 仅限个人本地非商业使用（个人翻唱/娱乐）；未取得 hanser 本人或米哈游/相关权利人的授权。
- 禁止公开分发模型/商用/冒充他人/制作违法或侵权内容；如权利人要求请删除本地文件。
- 如需替换为其它自备 hanser 声线，请保持同名文件：\`hanser.pth\` + \`hanser.index\`。
`;

const HANSER_VOICE_JSON = `${JSON.stringify(
  {
    rvc: {
      f0Method: 'crepe',
      indexRate: 0.1,
      filterRadius: 3,
      rmsMixRate: 1.0,
      protect: 0.33,
      f0UpKey: 0,
    },
  },
  null,
  2,
)}\n`;

async function writeHanserMetaFiles() {
  await fsp.mkdir(hanserDir, { recursive: true });
  await fsp.writeFile(path.join(hanserDir, 'NOTICE.md'), HANSER_NOTICE, 'utf8');
  const voiceJsonPath = path.join(hanserDir, 'voice.json');
  if (!fs.existsSync(voiceJsonPath)) {
    await fsp.writeFile(voiceJsonPath, HANSER_VOICE_JSON, 'utf8');
  }
}

async function ensureHanserVoice() {
  const missing = [];
  for (const asset of hanserAssets) {
    if (await alreadyValid(asset)) {
      console.log(`✓ 已存在 ${asset.label}`);
    } else {
      missing.push(asset);
    }
  }
  if (missing.length === 0) {
    await writeHanserMetaFiles();
    return;
  }

  await fsp.mkdir(hanserDir, { recursive: true });
  const zipPath = path.join(hanserDir, 'SilverWolf.zip.download');
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'mbf-hanser-'));
  try {
    console.log('↓ 下载 hanser 声线压缩包（Silver Wolf / RVC v2，129MB）...');
    const res = await fetch(hanserZip.url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length !== hanserZip.size) throw new Error(`压缩包大小不符：${buf.length} != ${hanserZip.size}`);
    const zipHash = crypto.createHash('sha256').update(buf).digest('hex');
    if (zipHash !== hanserZip.sha256) throw new Error(`压缩包 SHA-256 校验失败：${zipHash}`);
    await fsp.writeFile(zipPath, buf);
    extractZip(zipPath, tmpDir, 'hanser 声线压缩包');
    for (const asset of missing) {
      const extracted = await findFileByName(tmpDir, asset.zipEntry);
      if (!extracted) throw new Error(`压缩包里找不到 ${asset.zipEntry}`);
      await fsp.copyFile(extracted, asset.dest);
      if (!(await alreadyValid(asset))) {
        await fsp.rm(asset.dest, { force: true });
        throw new Error(`${asset.name} 写入后校验失败`);
      }
      console.log(`✓ 完成 ${asset.label} (${(asset.size / 1048576).toFixed(2)}MB)`);
    }
    await writeHanserMetaFiles();
    await fsp.writeFile(
      path.join(hanserDir, 'metadata.json'),
      JSON.stringify({ source: hanserZip.url, assets: hanserAssets.map(({ name, size, sha256 }) => ({ name, size, sha256 })) }, null, 2),
      'utf8',
    );
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    await fsp.rm(zipPath, { force: true }).catch(() => {});
  }
}

const YOUSA_NOTICE = `# 泠鸢yousa 声线（本地自用）

- 声线模型来源：Hugging Face \`yousaforever/yousa_so-vits-svc4.1_v1\`（So-VITS-SVC 4.1；\`G_25000.pth\` = iteration 569；\`config.json\`；\`kmeans_10000.pt\`）。
- 训练数据：Hugging Face dataset \`yousaforever/yousa_data_0\`（约 138 分钟 / 约 50 首 2016–2022 年泠鸢yousa 歌曲切片，796 个 4–15s WAV；数据集/模型仓库标注 GPL-3.0）。
- 推理引擎：So-VITS-SVC 4.1-Stable（https://github.com/svc-develop-team/so-vits-svc ，AGPL-3.0），源码由脚本下载到 gitignored 目录 \`runtime/voice-sovits/so-vits-svc-4.1-Stable/\`，不随仓库分发；另使用 RMVPE 基频模型（yxlllc/RMVPE）与 ContentVec/HuBERT 编码器。
- 模型文件经本脚本下载到本地 gitignored 目录 \`bot/assets/voice/models/yousa/\`，不随 Git 分发。
- 仅限个人本地非商业使用（个人翻唱/娱乐）；本模型为第三方粉丝二创，未取得泠鸢yousa 本人、泠鸢yousa 创作组或相关权利人的授权/背书。
- 禁止公开分发权重、商用、冒充本人/官方或制作违法/侵权内容；如权利人要求请删除本地文件。
- 关于官方声库：泠鸢yousa 官方 DiffSinger 声库（官方发布文档当前版本 V1.7，CC BY-NC-SA 4.0）面向 MIDI+歌词的歌声合成，不能直接对任意歌曲音频换声；本项目的 \`/音色 yousa\` 使用上述可对歌曲人声做换声的 So-VITS-SVC 4.1 粉丝模型。
- 如需替换为其它自备/已授权声线，保持目录内 \`yousa.pth\` + \`config.json\`（+ 可选 \`kmeans_*.pt\`）即可；\`voice.json\` 可覆盖推理参数。
`;

let yousaVoiceJsonTemplate = null;
function yousaVoiceJson() {
  if (!yousaVoiceJsonTemplate) {
    const params = {
      f0Predictor: 'rmvpe',
      clusterInferRatio: 0.3,
      noiceScale: 0.4,
      f0UpKey: 0,
      autoPredictF0: false,
      padSeconds: 0.5,
      sliceDb: -40,
      clipSeconds: 20,
    };
    yousaVoiceJsonTemplate = `${JSON.stringify({ sovits: params }, null, 2)}\n`;
  }
  return yousaVoiceJsonTemplate;
}

async function linkOrCopy(src, dest) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  try {
    await fsp.link(src, dest);
  } catch {
    await fsp.copyFile(src, dest);
  }
}

async function writeYousaMetaFiles() {
  await fsp.mkdir(yousaDir, { recursive: true });
  await fsp.writeFile(path.join(yousaDir, 'NOTICE.md'), YOUSA_NOTICE, 'utf8');
  const voiceJsonPath = path.join(yousaDir, 'voice.json');
  if (!fs.existsSync(voiceJsonPath)) {
    await fsp.writeFile(voiceJsonPath, yousaVoiceJson(), 'utf8');
  }
  await fsp.writeFile(
    path.join(yousaDir, 'metadata.json'),
    JSON.stringify(
      {
        source: `${HF_YOUSA_SOVITS}/G_25000.pth`,
        engine: 'So-VITS-SVC 4.1-Stable',
        assets: yousaAssets.map(({ url, dest, size, sha256 }) => ({
          url,
          file: path.basename(dest),
          size,
          sha256,
        })),
      },
      null,
      2,
    ),
    'utf8',
  );
}

async function verifyDownloadedAsset(asset) {
  const bytes = await (asset.parallel ? downloadParallel(asset) : downloadSimple(asset));
  if (asset.size && bytes !== asset.size) throw new Error(`大小不符：${bytes} != ${asset.size}`);
  if (asset.sha256) {
    const hash = await sha256File(asset.dest);
    if (hash !== asset.sha256) {
      await fsp.rm(asset.dest, { force: true });
      throw new Error(`SHA-256 校验失败：${hash}`);
    }
  }
  return bytes;
}

async function ensureSoVitsRuntime() {
  // 1) So-VITS-SVC 4.1-Stable 源码（gitignored runtime/ 目录）
  const sourceMarker = path.join(sovitsDir, '.source.json');
  const sourceReady = fs.existsSync(path.join(sovitsDir, 'inference', 'infer_tool.py'));
  if (sourceReady) {
    console.log('✓ So-VITS-SVC 4.1-Stable 源码已存在');
  } else {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'mbf-sovits-src-'));
    const zipPath = path.join(tmpDir, 'sovits.zip');
    try {
      console.log('↓ 下载 So-VITS-SVC 4.1-Stable 源码（约 0.8MB，AGPL-3.0）...');
      const bytes = await verifyDownloadedAsset({
        url: SOVITS_ZIP_URL,
        dest: zipPath,
        size: SOVITS_ZIP_SIZE,
        sha256: SOVITS_ZIP_SHA256,
      });
      const extractDir = path.join(tmpDir, 'extract');
      await fsp.mkdir(extractDir, { recursive: true });
      extractZip(zipPath, extractDir, 'So-VITS-SVC 源码压缩包');
      const inferTool = await findFileByName(extractDir, 'infer_tool.py');
      if (!inferTool) throw new Error('So-VITS-SVC 源码包中找不到 inference/infer_tool.py');
      const root = path.resolve(path.dirname(inferTool), '..', '..');
      // 重新解压源码时保留已下载的 pretrain（ContentVec / RMVPE），避免重复下载 300MB+ 模型
      const oldPretrain = path.join(sovitsDir, 'pretrain');
      const tmpPretrain = path.join(tmpDir, 'pretrain-old');
      const hadPretrain = fs.existsSync(oldPretrain);
      if (hadPretrain) await fsp.rename(oldPretrain, tmpPretrain);
      await fsp.rm(sovitsDir, { recursive: true, force: true });
      await fsp.mkdir(path.dirname(sovitsDir), { recursive: true });
      await fsp.cp(root, sovitsDir, { recursive: true });
      if (hadPretrain) {
        await fsp.rm(path.join(sovitsDir, 'pretrain'), { recursive: true, force: true });
        await fsp.rename(tmpPretrain, path.join(sovitsDir, 'pretrain'));
      }
      await fsp.writeFile(
        sourceMarker,
        JSON.stringify({ source: SOVITS_ZIP_URL, size: SOVITS_ZIP_SIZE, sha256: SOVITS_ZIP_SHA256 }, null, 2),
        'utf8',
      );
      console.log(`✓ So-VITS-SVC 4.1-Stable 源码已就绪 (${(bytes / 1024).toFixed(0)}KB)`);
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  // 2) ContentVec/HuBERT：复用 RVC 基础模型 hubert_base.pt（硬链接，失败则复制）
  const srcHubert = path.join(baseModelDir, 'hubert_base.pt');
  const dstHubert = path.join(sovitsDir, 'pretrain', 'checkpoint_best_legacy_500.pt');
  if (!fs.existsSync(dstHubert)) {
    if (!fs.existsSync(srcHubert)) throw new Error(`找不到 ${srcHubert}，无法准备 So-VITS 的 ContentVec 编码器`);
    await linkOrCopy(srcHubert, dstHubert);
    console.log('✓ 已准备 So-VITS ContentVec（checkpoint_best_legacy_500.pt）');
  } else {
    console.log('✓ So-VITS ContentVec 已存在');
  }

  // 3) So-VITS 版 RMVPE 基频模型
  if (await alreadyValid(RMVPE_MODEL)) {
    console.log(`✓ 已存在 ${RMVPE_MODEL.label}`);
  } else {
    const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'mbf-rmvpe-'));
    const zipPath = path.join(sovitsDir, 'pretrain', 'rmvpe.zip.download');
    try {
      console.log('↓ 下载 RMVPE 基频模型压缩包（约 325MB）...');
      await verifyDownloadedAsset({
        url: RMVPE_ZIP_URL,
        dest: zipPath,
        size: RMVPE_ZIP_SIZE,
        sha256: RMVPE_ZIP_SHA256,
        parallel: true,
        label: 'RMVPE 基频模型压缩包',
      });
      extractZip(zipPath, tmpDir, 'RMVPE 基频模型压缩包');
      const modelFile = await findFileByName(tmpDir, 'model.pt');
      if (!modelFile) throw new Error('RMVPE 压缩包中找不到 model.pt');
      await fsp.copyFile(modelFile, RMVPE_MODEL.dest);
      if (!(await alreadyValid(RMVPE_MODEL))) {
        await fsp.rm(RMVPE_MODEL.dest, { force: true });
        throw new Error('rmvpe.pt 写入后校验失败');
      }
      console.log(`✓ 完成 ${RMVPE_MODEL.label} (${(RMVPE_MODEL.size / 1048576).toFixed(1)}MB)`);
    } finally {
      await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      await fsp.rm(zipPath, { force: true }).catch(() => {});
    }
  }

  await writeYousaMetaFiles();
}

async function main() {
  console.log(`大肥鱼翻唱资源目标目录：\n  大肥鱼模型：${modelDir}\n  hanser 声线：${hanserDir}\n  yousa 声线：${yousaDir}\n  So-VITS 运行时：${sovitsDir}\n  基础模型：${baseModelDir}`);
  await ensureHanserVoice();
  for (const asset of assets) {
    if (await alreadyValid(asset)) {
      console.log(`✓ 已存在 ${asset.label}`);
      continue;
    }
    process.stdout.write(`↓ 下载 ${asset.label} ...\n`);
    try {
      const bytes = await verifyDownloadedAsset(asset);
      console.log(`✓ 完成 ${asset.label} (${(bytes / 1048576).toFixed(2)}MB)`);
    } catch (err) {
      console.error(`✗ 下载失败 ${asset.label}：${err?.message || err}`);
      console.error('  可重试本脚本（会自动续用已完成的其它文件），或手动从模型页下载。');
      process.exitCode = 1;
      return;
    }
  }
  try {
    await ensureSoVitsRuntime();
  } catch (err) {
    console.error(`✗ 准备 So-VITS 运行环境失败：${err?.message || err}`);
    console.error('  可重试本脚本，或手动按 scripts/voice/sovits_engine.py 与 ATTRIBUTION.md 说明准备 runtime/voice-sovits。');
    process.exitCode = 1;
    return;
  }
  console.log('\n资源就绪。模型/素材仅限个人非商业使用，详见 CREDITS.md 与模型 NOTICE.md/COPYRIGHT.md。');
}

main().catch((err) => {
  console.error(err?.stack || err);
  process.exitCode = 1;
});
