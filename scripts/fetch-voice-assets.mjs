#!/usr/bin/env node
// 下载 /唱歌 所需的大肥鱼 / hanser RVC 演唱声库与 RVC 基础模型（HTDemucs 权重由 demucs 在首次推理时自动缓存）。
// 权重约 87MB（大肥鱼模型+索引）+ 约 180MB（hanser 声线 pth+index）+ 370MB（HuBERT/RMVPE），
// 均写入 gitignored 目录，不随仓库分发。
// 用法：node scripts/fetch-voice-assets.mjs [--base-model-dir <dir>]
// 注意：FeiyuVoice-RVC 与 hanser 声线均仅允许个人非商业使用；hanser 声线为第三方粉丝二创模型，
// 未取得 hanser 本人授权，仅限本地自用，禁止公开分发/商用/冒充。详见 bot/assets/voice/ATTRIBUTION.md。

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
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MyBigFeiyu/0.1';

const HF_FE = 'https://huggingface.co/Esmerubphire/FeiyuVoice-RVC/resolve/main';
const HF_RVC_BASE = 'https://huggingface.co/Daswer123/RVC_Base/resolve/main';
const HF_HANSER_ZIP = 'https://huggingface.co/Ranzee/SilverWolf/resolve/main/SilverWolf.zip';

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
    label: 'rmvpe.pt（音高提取模型）',
    parallel: true,
  },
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

function extractZip(zipPath, destDir) {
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
  throw new Error(`解压 hanser 声线压缩包失败：${lastError?.message || lastError || 'unknown'}`);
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
    extractZip(zipPath, tmpDir);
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

async function main() {
  console.log(`大肥鱼翻唱资源目标目录：\n  大肥鱼模型：${modelDir}\n  hanser 声线：${hanserDir}\n  基础模型：${baseModelDir}`);
  await ensureHanserVoice();
  for (const asset of assets) {
    if (await alreadyValid(asset)) {
      console.log(`✓ 已存在 ${asset.label}`);
      continue;
    }
    process.stdout.write(`↓ 下载 ${asset.label} ...\n`);
    try {
      const bytes = asset.parallel ? await downloadParallel(asset) : await downloadSimple(asset);
      if (asset.size && bytes !== asset.size) throw new Error(`大小不符：${bytes} != ${asset.size}`);
      if (asset.sha256) {
        const hash = await sha256File(asset.dest);
        if (hash !== asset.sha256) {
          await fsp.rm(asset.dest, { force: true });
          throw new Error(`SHA-256 校验失败：${hash}`);
        }
      }
      console.log(`✓ 完成 ${asset.label} (${(bytes / 1048576).toFixed(2)}MB)`);
    } catch (err) {
      console.error(`✗ 下载失败 ${asset.label}：${err?.message || err}`);
      console.error('  可重试本脚本（会自动续用已完成的其它文件），或手动从模型页下载。');
      process.exitCode = 1;
      return;
    }
  }
  console.log('\n资源就绪。模型/素材仅限个人非商业使用，详见 CREDITS.md 与模型 NOTICE.md/COPYRIGHT.md。');
}

main().catch((err) => {
  console.error(err?.stack || err);
  process.exitCode = 1;
});
