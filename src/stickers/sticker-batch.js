import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const BACKGROUND = { r: 245, g: 247, b: 250 };

let sharpPromise = null;

async function loadSharp() {
  if (!sharpPromise) {
    sharpPromise = import('sharp')
      .then((mod) => mod.default || mod)
      .catch((err) => {
        sharpPromise = null;
        throw new Error(`批量表情拼图需要 sharp 依赖，请先运行 npm install（${err?.message || err}）`, {
          cause: err,
        });
      });
  }
  return sharpPromise;
}

function defaultColumns(n) {
  if (n <= 4) return n;
  if (n <= 6) return 3;
  if (n <= 8) return 4;
  if (n === 9) return 3;
  if (n === 10) return 5;
  if (n <= 16) return 4;
  if (n <= 25) return 5;
  return 6;
}

function sizeFor(count, animated) {
  if (animated) {
    if (count <= 4) return 200;
    if (count <= 12) return 170;
    if (count <= 20) return 145;
    return 125;
  }
  if (count <= 4) return 240;
  if (count <= 12) return 200;
  if (count <= 20) return 170;
  return 150;
}

function fillCanvas(canvas, width, height) {
  for (let i = 0; i < width * height; i += 1) {
    const o = i * 3;
    canvas[o] = BACKGROUND.r;
    canvas[o + 1] = BACKGROUND.g;
    canvas[o + 2] = BACKGROUND.b;
  }
}

function pasteTile(canvas, canvasWidth, tile, tileSize, x, y, channels) {
  for (let row = 0; row < tileSize; row += 1) {
    const dstStart = ((y + row) * canvasWidth + x) * 3;
    if (channels === 3) {
      const srcStart = row * tileSize * 3;
      tile.copy(canvas, dstStart, srcStart, srcStart + tileSize * 3);
    } else {
      for (let col = 0; col < tileSize; col += 1) {
        const s = (row * tileSize + col) * channels;
        const d = dstStart + col * 3;
        const alpha = channels === 4 ? tile[s + 3] / 255 : 1;
        const r = channels === 4 ? Math.round(tile[s] * alpha + 255 * (1 - alpha)) : tile[s];
        const g = channels === 4 ? Math.round(tile[s + 1] * alpha + 255 * (1 - alpha)) : tile[s + 1];
        const b = channels === 4 ? Math.round(tile[s + 2] * alpha + 255 * (1 - alpha)) : tile[s + 2];
        canvas[d] = r;
        canvas[d + 1] = g;
        canvas[d + 2] = b;
      }
    }
  }
}

/**
 * 读取一张表情并缩放为正方形白底瓦片；动态图按 gridFrames 均匀抽帧（避免超长 GIF 占满内存）。
 * 返回 { frames: Buffer[], animated: boolean }，每个 Buffer 为 tileSize*tileSize*3 RGB。
 */
async function decodeTile(sharp, filePath, tileSize, gridFrames, isAnimated) {
  const source = sharp(filePath, {
    animated: isAnimated,
    limitInputPixels: false,
  }).rotate();
  const { data, info } = await source
    .resize(tileSize, tileSize, {
      fit: 'contain',
      background: { r: 255, g: 255, b: 255, alpha: 1 },
    })
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const channels = info.channels;
  const frameBytes = tileSize * tileSize * channels;
  const pages = Math.max(1, Math.round(info.height / tileSize));
  if (pages <= 1) {
    return {
      animated: false,
      frames: [Buffer.from(data.subarray(0, frameBytes))],
      channels,
    };
  }
  const sampleCount = Math.min(pages, gridFrames);
  const frames = [];
  for (let i = 0; i < sampleCount; i += 1) {
    const idx = sampleCount === 1 ? 0 : Math.round((i * (pages - 1)) / (sampleCount - 1));
    const start = idx * frameBytes;
    frames.push(Buffer.from(data.subarray(start, start + frameBytes)));
  }
  return { animated: true, frames, channels };
}

async function pruneOldBatches(outDir, maxAgeMs = 24 * 3600_000, maxFiles = 80) {
  try {
    const names = await fs.promises.readdir(outDir);
    const files = [];
    for (const name of names) {
      if (!/^sticker-batch-.*\.(png|gif)$/i.test(name)) continue;
      const full = path.join(outDir, name);
      const st = await fs.promises.stat(full).catch(() => null);
      if (st?.isFile()) files.push({ full, mtimeMs: st.mtimeMs });
    }
    const now = Date.now();
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    for (let i = 0; i < files.length; i += 1) {
      if (i >= maxFiles || now - files[i].mtimeMs > maxAgeMs) {
        await fs.promises.unlink(files[i].full).catch(() => {});
      }
    }
  } catch {
    // 清理失败不影响发送
  }
}

/**
 * 把多张本地表情合成为「一张图」以便通过 QQ 官方富媒体单条消息发送：
 * - 全是静态图 → 输出 PNG 拼图网格；
 * - 含动态 GIF/WebP → 输出循环动画 GIF 网格（每格均匀采样自己的帧）。
 * 注意：QQ 官方 API 一条富媒体消息只能携带一个 file_info，无法在一条消息里塞多个独立图片，
 * 因此批量发送采用单张拼图/动画拼图。
 */
export async function composeStickerBatch(stickers, options = {}) {
  const list = Array.isArray(stickers) ? stickers.filter((s) => s?.path) : [];
  if (list.length === 0) throw new Error('没有可合成的表情');
  if (list.length === 1) {
    const ext = path.extname(list[0].path).toLowerCase() || '.png';
    return {
      path: list[0].path,
      format: ext.slice(1),
      count: 1,
      frames: 1,
      animated: ext === '.gif' || ext === '.webp',
      composite: false,
    };
  }
  const sharp = await loadSharp();
  const n = list.length;
  const columns = options.columns || defaultColumns(n);
  const rows = Math.ceil(n / columns);
  const gap = options.gap ?? (n > 20 ? 6 : 8);
  const padding = options.padding ?? gap;

  // 先读元数据判断是否有动态图
  const metas = [];
  for (const s of list) {
    let meta = null;
    try {
      meta = await sharp(s.path, { animated: true, limitInputPixels: false }).metadata();
    } catch {
      meta = null;
    }
    metas.push({ pages: Math.max(1, Number(meta?.pages) || 1) });
  }
  const animated = metas.some((m) => m.pages > 1);
  const tileSize = options.tileSize || sizeFor(n, animated);
  const gridFrames = animated ? options.frames || (n <= 8 ? 18 : n <= 16 ? 14 : 12) : 1;
  const frameDelay = options.frameDelay || 110;

  const width = padding * 2 + columns * tileSize + (columns - 1) * gap;
  const height = padding * 2 + rows * tileSize + (rows - 1) * gap;

  const tiles = [];
  for (let i = 0; i < n; i += 1) {
    const isAnimated = metas[i].pages > 1;
    const decoded = await decodeTile(sharp, list[i].path, tileSize, gridFrames, isAnimated);
    tiles.push(decoded);
  }

  const outDir = options.outDir;
  if (!outDir) throw new Error('composeStickerBatch 需要 outDir');
  await fs.promises.mkdir(outDir, { recursive: true });
  const token = `${Date.now()}-${randomBytes(3).toString('hex')}`;
  const outFile = path.join(outDir, `sticker-batch-${token}.${animated ? 'gif' : 'png'}`);

  if (animated) {
    const frameBytes = width * height * 3;
    const all = Buffer.alloc(frameBytes * gridFrames);
    for (let f = 0; f < gridFrames; f += 1) {
      const frame = all.subarray(f * frameBytes, (f + 1) * frameBytes);
      fillCanvas(frame, width, height);
      for (let i = 0; i < n; i += 1) {
        const col = i % columns;
        const row = Math.floor(i / columns);
        const x = padding + col * (tileSize + gap);
        const y = padding + row * (tileSize + gap);
        const frames = tiles[i].frames;
        const idx = Math.min(frames.length - 1, Math.floor((f / gridFrames) * frames.length));
        pasteTile(frame, width, frames[idx], tileSize, x, y, tiles[i].channels);
      }
    }
    await sharp(all, {
      raw: { width, height: height * gridFrames, channels: 3, pageHeight: height },
    })
      .gif({
        loop: 0,
        delay: Array(gridFrames).fill(frameDelay),
        colours: 128,
        effort: 3,
      })
      .toFile(outFile);
  } else {
    const canvas = Buffer.alloc(width * height * 3);
    fillCanvas(canvas, width, height);
    for (let i = 0; i < n; i += 1) {
      const col = i % columns;
      const row = Math.floor(i / columns);
      const x = padding + col * (tileSize + gap);
      const y = padding + row * (tileSize + gap);
      pasteTile(canvas, width, tiles[i].frames[0], tileSize, x, y, tiles[i].channels);
    }
    await sharp(canvas, { raw: { width, height, channels: 3 } })
      .png({ compressionLevel: 6 })
      .toFile(outFile);
  }

  const stat = await fs.promises.stat(outFile);
  await pruneOldBatches(outDir);
  return {
    path: outFile,
    format: animated ? 'gif' : 'png',
    count: n,
    width,
    height,
    columns,
    rows,
    frames: gridFrames,
    animated,
    composite: true,
    bytes: stat.size,
  };
}
