#!/usr/bin/env node
/**
 * 下载「大肥鱼」表情包（Loping151/dsh-nekowhale-stickers 整理、可以叫我云大人/雾雪 制作）
 * 到本地 bot/assets/stickers/nekowhale/gif/，并生成/刷新 catalog.json。
 *
 * 用法：
 *   node scripts/fetch-nekowhale-stickers.mjs                  # 缺什么下什么（校验 SHA-1 前缀与字节数）
 *   node scripts/fetch-nekowhale-stickers.mjs --refresh-meta   # 先从上游刷新 catalog.json 再下载
 *   node scripts/fetch-nekowhale-stickers.mjs --pack 大肥鱼     # 只下载某个套组（大肥鱼 / 大肥鱼和GPT娘）
 *   node scripts/fetch-nekowhale-stickers.mjs --force          # 重新下载全部
 *   node scripts/fetch-nekowhale-stickers.mjs --list           # 只列出清单，不下载
 *
 * 许可提醒：表情 GIF 与知识数据来自 kiriyuki.com / Loping151/dsh-nekowhale-stickers，
 * 仅供非商业分享并保留作者署名与链接；详见 bot/assets/stickers/nekowhale/ATTRIBUTION.md。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'bot', 'assets', 'stickers', 'nekowhale');
const CATALOG_FILE = path.join(OUT_DIR, 'catalog.json');
const MANIFEST_URL = 'https://kiriyuki.com/api/kit/nekowhale';
const META_URL = 'https://raw.githubusercontent.com/Loping151/dsh-nekowhale-stickers/HEAD/meta/nekowhale.json';
const GIF_BASE = 'https://kiriyuki.com/media/gif';

function parseArgs(argv) {
  const opts = { refreshMeta: false, force: false, list: false, pack: null, concurrency: 6 };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--refresh-meta') opts.refreshMeta = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--list') opts.list = true;
    else if (a === '--pack') opts.pack = argv[++i] || null;
    else if (a === '--concurrency') {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 1 && n <= 16) opts.concurrency = Math.floor(n);
    } else if (a === '--help' || a === '-h') {
      console.log('用法：node scripts/fetch-nekowhale-stickers.mjs [--refresh-meta] [--pack 套组] [--force] [--concurrency 1-16] [--list]');
      process.exit(0);
    }
  }
  return opts;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchBuffer(url, { tries = 5, timeoutMs = 60_000 } = {}) {
  let wait = 1000;
  let lastErr;
  for (let i = 0; i < tries; i += 1) {
    try {
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(), timeoutMs);
      try {
        const res = await fetch(url, {
          signal: ac.signal,
          headers: { 'User-Agent': 'MyBigFeiyu/0.1.0 (sticker fetch)', Referer: 'https://kiriyuki.com/' },
        });
        if (res.status === 429 || res.status === 570 || res.status >= 500) {
          lastErr = new Error(`HTTP ${res.status}`);
          // 消耗响应体以便连接复用
          await res.arrayBuffer().catch(() => {});
        } else if (!res.ok) {
          throw Object.assign(new Error(`HTTP ${res.status} ${url}`), { fatal: true });
        } else {
          return Buffer.from(await res.arrayBuffer());
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (err) {
      if (err?.fatal) throw err;
      lastErr = err;
    }
    if (i < tries - 1) {
      await sleep(wait + Math.floor(Math.random() * 400));
      wait *= 2;
    }
  }
  throw lastErr || new Error(`下载失败：${url}`);
}

function sha1Prefix(buf) {
  return crypto.createHash('sha1').update(buf).digest('hex').slice(0, 12);
}

async function buildCatalog() {
  console.log('[stickers] 从上游刷新 catalog.json …');
  const [manifest, meta] = await Promise.all([
    fetchBuffer(MANIFEST_URL).then((b) => JSON.parse(b.toString('utf8'))),
    fetchBuffer(META_URL).then((b) => JSON.parse(b.toString('utf8'))),
  ]);
  const metaById = new Map((meta.stickers || []).map((s) => [s.id, s]));
  const stickers = [];
  for (const item of manifest.items || []) {
    const m = metaById.get(item.id) || {};
    stickers.push({
      id: item.id,
      pack: item.pack,
      name: item.name || item.stem,
      file: path.posix.join('gif', item.pack, item.file),
      emotion: m.emotion || '其他',
      tags: Array.isArray(m.tags) ? m.tags : [],
      text: m.text || '',
      use: m.use || '',
      desc: m.desc || '',
      meme: m.meme || '',
      en: m.en || '',
      dir: m.dir || '',
      hash: item.hash || m.hash || '',
      bytes: Number.isFinite(item.bytes) ? item.bytes : 0,
      w: item.w || 0,
      h: item.h || 0,
      frames: item.frames || 0,
      seconds: item.seconds || 0,
    });
  }
  const catalog = {
    source: 'Loping151/dsh-nekowhale-stickers',
    site: 'https://kiriyuki.com',
    author: '可以叫我云大人 / 雾雪',
    authorLinks: meta.attribution?.links || [
      { label: 'Bilibili', url: 'https://space.bilibili.com/103739' },
      { label: 'kiriyuki.com', url: 'https://kiriyuki.com' },
    ],
    attribution: meta.attribution?.text || '表情包作者：可以叫我云大人（https://space.bilibili.com/103739），kiriyuki.com 制作。',
    license:
      '知识数据（标签/描述等）CC BY-NC 4.0；表情 GIF 非商业分享并保留作者署名与链接；大肥鱼形象基于 ZipZipPipe 与上善无形。详见 ATTRIBUTION.md。',
    manifestVersion: manifest.version ?? null,
    updated: manifest.updated ?? meta.version ?? null,
    generatedAt: new Date().toISOString(),
    stickers,
  };
  await fs.promises.mkdir(OUT_DIR, { recursive: true });
  const tmp = `${CATALOG_FILE}.${process.pid}.tmp`;
  await fs.promises.writeFile(tmp, `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');
  await fs.promises.rename(tmp, CATALOG_FILE);
  console.log(`[stickers] catalog.json 已生成：${stickers.length} 张（${Object.entries(groupByPack(stickers)).map(([p, n]) => `${p} ${n}`).join('，')}）`);
  return catalog;
}

function groupByPack(stickers) {
  const out = {};
  for (const s of stickers) out[s.pack] = (out[s.pack] || 0) + 1;
  return out;
}

async function loadCatalog() {
  if (!fs.existsSync(CATALOG_FILE)) return null;
  try {
    return JSON.parse(await fs.promises.readFile(CATALOG_FILE, 'utf8'));
  } catch (err) {
    console.warn(`[stickers] 读取 catalog.json 失败：${err?.message || err}`);
    return null;
  }
}

function gifUrl(sticker) {
  return `${GIF_BASE}/${encodeURIComponent(sticker.pack)}/${encodeURIComponent(path.posix.basename(sticker.file))}?h=${sticker.hash}`;
}

async function downloadOne(sticker, { force }) {
  const dest = path.join(OUT_DIR, ...sticker.file.split('/'));
  if (!force && fs.existsSync(dest)) {
    const stat = await fs.promises.stat(dest);
    if ((!sticker.bytes || stat.size === sticker.bytes) && sticker.hash && sha1Prefix(await fs.promises.readFile(dest)) === sticker.hash) {
      return 'skipped';
    }
  }
  const buf = await fetchBuffer(gifUrl(sticker));
  if (sticker.bytes && buf.length !== sticker.bytes) {
    throw new Error(`字节数不符（期望 ${sticker.bytes}，实际 ${buf.length}）`);
  }
  if (sticker.hash && sha1Prefix(buf) !== sticker.hash) {
    throw new Error(`SHA-1 前缀不符（期望 ${sticker.hash}，实际 ${sha1Prefix(buf)}）`);
  }
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.${Math.random().toString(36).slice(2)}.part`;
  await fs.promises.writeFile(tmp, buf);
  await fs.promises.rename(tmp, dest);
  return 'downloaded';
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  let catalog = await loadCatalog();
  if (opts.refreshMeta || !catalog) {
    catalog = await buildCatalog();
  }
  const stickers = (catalog.stickers || []).filter((s) => !opts.pack || s.pack === opts.pack);
  if (stickers.length === 0) {
    console.error(`没有匹配的表情（${opts.pack ? `pack=${opts.pack}` : 'catalog 为空'}）`);
    process.exitCode = 1;
    return;
  }
  const totalBytes = stickers.reduce((sum, s) => sum + (s.bytes || 0), 0);
  console.log(`[stickers] 共 ${stickers.length} 张，约 ${(totalBytes / 1048576).toFixed(1)} MB → ${OUT_DIR}`);
  if (opts.list) {
    for (const s of stickers) console.log(`${s.id}  [${s.emotion}] ${s.use || s.desc.slice(0, 40)}`);
    return;
  }

  let cursor = 0;
  let done = 0;
  let downloaded = 0;
  let skipped = 0;
  const failed = [];
  const startedAt = Date.now();
  async function worker() {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= stickers.length) return;
      const sticker = stickers[index];
      try {
        const res = await downloadOne(sticker, opts);
        done += 1;
        if (res === 'downloaded') downloaded += 1;
        else skipped += 1;
        if (done % 20 === 0 || done === stickers.length) {
          const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
          console.log(`[stickers] 进度 ${done}/${stickers.length}（下载 ${downloaded}，已有 ${skipped}，失败 ${failed.length}，${elapsed}s）`);
        }
      } catch (err) {
        done += 1;
        failed.push({ id: sticker.id, error: err?.message || String(err) });
        console.warn(`[stickers] 下载失败 ${sticker.id}：${err?.message || err}`);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(opts.concurrency, stickers.length) }, () => worker()));
  console.log(`[stickers] 完成：下载 ${downloaded}，已有 ${skipped}，失败 ${failed.length}，共 ${stickers.length} 张`);
  if (failed.length > 0) {
    console.log('[stickers] 失败列表（可重新运行脚本续传重试）：');
    for (const f of failed) console.log(`  - ${f.id}: ${f.error}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err?.stack || err);
  process.exitCode = 1;
});
