import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { composeStickerBatch } from '../src/stickers/sticker-batch.js';

async function makePng(dir, name, color) {
  const file = path.join(dir, name);
  await sharp({
    create: { width: 80, height: 80, channels: 4, background: color },
  })
    .png()
    .toFile(file);
  return { path: file, name };
}

async function makeGif(dir, name, frames = 3) {
  const file = path.join(dir, name);
  const size = 80;
  const colors = [
    [255, 0, 0],
    [0, 200, 0],
    [0, 80, 255],
    [240, 200, 0],
  ];
  const buf = Buffer.alloc(size * size * frames * 3);
  for (let f = 0; f < frames; f++) {
    const c = colors[f % colors.length];
    for (let i = 0; i < size * size; i++) {
      const o = (f * size * size + i) * 3;
      buf[o] = c[0];
      buf[o + 1] = c[1];
      buf[o + 2] = c[2];
    }
  }
  await sharp(buf, { raw: { width: size, height: size * frames, channels: 3, pageHeight: size } })
    .gif({ loop: 0, delay: 100 })
    .toFile(file);
  return { path: file, name };
}

test('composeStickerBatch：静态表情合成一张 PNG 网格', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-batch-'));
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-batch-src-'));
  const stickers = [];
  for (let i = 0; i < 5; i++) {
    stickers.push(await makePng(src, `p${i}.png`, { r: i * 40, g: 100, b: 200, alpha: 1 }));
  }
  const result = await composeStickerBatch(stickers, { outDir: tmp });
  assert.equal(result.composite, true);
  assert.equal(result.animated, false);
  assert.equal(result.format, 'png');
  assert.equal(result.count, 5);
  assert.equal(result.columns, 3);
  assert.equal(result.rows, 2);
  assert.ok(fs.existsSync(result.path));
  const meta = await sharp(result.path).metadata();
  assert.equal(meta.format, 'png');
  assert.equal(meta.width, result.width);
  assert.equal(meta.height, result.height);
  assert.ok(meta.width > 500 && meta.height > 300);
});

test('composeStickerBatch：含 GIF 时合成一张循环动画 GIF 网格', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-batch-gif-'));
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-batch-gif-src-'));
  const stickers = [
    await makePng(src, 'a.png', { r: 255, g: 255, b: 255, alpha: 0 }),
    await makeGif(src, 'b.gif', 4),
    await makePng(src, 'c.png', { r: 10, g: 20, b: 30, alpha: 1 }),
    await makeGif(src, 'd.gif', 2),
  ];
  const result = await composeStickerBatch(stickers, { outDir: tmp });
  assert.equal(result.composite, true);
  assert.equal(result.animated, true);
  assert.equal(result.format, 'gif');
  assert.equal(result.count, 4);
  assert.equal(result.columns, 4);
  assert.ok(result.frames >= 2);
  const meta = await sharp(result.path, { animated: true }).metadata();
  assert.equal(meta.format, 'gif');
  // sharp/cgif 会合并连续重复帧，所以实际帧数可能少于请求的网格帧数，但必须仍是多帧动画
  assert.ok(meta.pages >= 2 && meta.pages <= result.frames);
  assert.equal(meta.pageHeight, result.height);
  assert.equal(meta.width, result.width);
  assert.equal(meta.loop, 0);
  assert.ok(result.bytes < 8 * 1024 * 1024);
});

test('composeStickerBatch：单张表情直接返回原文件', async () => {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-batch-one-'));
  const one = await makePng(src, 'one.png', { r: 1, g: 2, b: 3, alpha: 1 });
  const result = await composeStickerBatch([one], { outDir: path.join(src, 'out') });
  assert.equal(result.composite, false);
  assert.equal(result.count, 1);
  assert.equal(result.path, one.path);
  assert.equal(result.format, 'png');
});
