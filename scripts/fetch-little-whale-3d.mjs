#!/usr/bin/env node
// 下载社区现成的大肥鱼 Blender 3D 模型 Little Whale V39（AconHol / CC BY-NC-SA 4.0）
// 用法：node scripts/fetch-little-whale-3d.mjs [--force]
// 默认保存到 bot/assets/big-blue-fish/3d/LittleWhale_V39.blend（该大文件已被 .gitignore 忽略）。
// 模型需要 Blender 5.2 LTS 打开；作者、许可与来源见 bot/assets/big-blue-fish/3d/README.md。

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEST_DIR = path.join(ROOT_DIR, 'bot', 'assets', 'big-blue-fish', '3d');
const DEST_FILE = path.join(DEST_DIR, 'LittleWhale_V39.blend');
const BACKUP_FILE = path.join(DEST_DIR, 'LittleWhale_V39.original.blend');
const URL = 'https://github.com/AconHol/little-whale-3d/releases/download/v39/LittleWhale_V39.blend';
const SHA256 = 'a28b6900ddce67633c5da3a48ac4922895766d4f30fbc86c3fe1885faa5a4f44';
const EXPECTED_BYTES = 83_300_541;

const force = process.argv.includes('--force');

async function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(filePath), hash);
  return hash.digest('hex');
}

async function fileLooksGood(filePath) {
  try {
    const stat = await fsp.stat(filePath);
    if (!stat.isFile() || stat.size !== EXPECTED_BYTES) return false;
    return (await sha256File(filePath)) === SHA256;
  } catch {
    return false;
  }
}

async function download() {
  await fsp.mkdir(DEST_DIR, { recursive: true });
  if (!force && (await fileLooksGood(DEST_FILE))) {
    console.log(`✓ 已存在官方原始版且校验通过：${DEST_FILE}`);
    return;
  }
  if (!force && (await fileLooksGood(BACKUP_FILE))) {
    console.log(`✓ 官方原始文件备份已存在且校验通过，保留当前本地展示预设：${BACKUP_FILE}`);
    console.log('  如需重新下载官方原始版并覆盖当前 .blend，请加 --force；');
    console.log('  下载官方版后可用 Blender 5.2 运行 scripts\\apply-little-whale-3d-preset.py 恢复原画对照预设。');
    return;
  }
  const tmp = `${DEST_FILE}.${process.pid}.download`;
  console.log(`↓ 下载 Little Whale V39（约 79.4MB）\n  ${URL}`);
  const response = await fetch(URL, {
    headers: { 'User-Agent': 'MyBigFeiyu/0.1.0' },
    redirect: 'follow',
  });
  if (!response.ok || !response.body) {
    throw new Error(`下载失败：HTTP ${response.status} ${response.statusText}`);
  }
  const total = Number(response.headers.get('content-length') || 0) || EXPECTED_BYTES;
  let done = 0;
  let lastPrint = Date.now();
  const started = Date.now();
  const source = Readable.fromWeb(response.body);
  source.on('data', (chunk) => {
    done += chunk.length;
    if (Date.now() - lastPrint >= 1500 || done === total) {
      lastPrint = Date.now();
      const pct = ((done / total) * 100).toFixed(1);
      const speed = done / 1024 / Math.max(0.1, (Date.now() - started) / 1000);
      console.log(`  ${pct}%  ${(done / 1048576).toFixed(1)}/${(total / 1048576).toFixed(1)}MB  ${speed.toFixed(0)} KB/s`);
    }
  });
  try {
    await pipeline(source, fs.createWriteStream(tmp));
    const stat = await fsp.stat(tmp);
    if (stat.size !== EXPECTED_BYTES) {
      throw new Error(`文件大小不符：${stat.size} != ${EXPECTED_BYTES}`);
    }
    const hash = await sha256File(tmp);
    if (hash !== SHA256) throw new Error(`SHA-256 校验失败：${hash}`);
    await fsp.rename(tmp, DEST_FILE);
    console.log(`✓ 下载并校验完成（官方原始版）：${DEST_FILE}`);
    console.log('  如要恢复原画对照展示预设，用 Blender 5.2.3 运行：');
    console.log('  runtime\\blender-5.2.3-windows-x64\\blender.exe -b --factory-startup --python scripts\\apply-little-whale-3d-preset.py');
    console.log('  查看时请使用 Rendered（Cycles）视口或双击 3d\\Open_LittleWhale_3D_Blender52.cmd。');
  } catch (err) {
    await fsp.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

download().catch((err) => {
  console.error(`✗ ${err?.message || err}`);
  process.exitCode = 1;
});
