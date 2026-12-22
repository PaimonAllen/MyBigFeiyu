import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const WALLHAVEN_API_URL = 'https://wallhaven.cc/api/v1/search';
const BING_IMAGES_URL = 'https://www.bing.com/images/search';
const BAIDU_IMAGES_URL = 'https://image.baidu.com/search/acjson';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function decodeHtmlEntities(input) {
  return String(input ?? '')
    .replace(/&quot;/gi, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

function normalizeKeyword(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

/** Wallhaven 标签多为英文/简短词，把「4K」「高清」「壁纸」等修饰词去掉后再试一次 */
function normalizeWallhavenQuery(keyword) {
  return keyword
    .replace(/\b(4k|8k|2k|1080p|1440p|2160p|uhd|hd)\b/gi, ' ')
    .replace(/(超高清|超清|高清|桌面壁纸|壁纸|wallpaper)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isSafeHttpUrl(raw) {
  try {
    const url = new URL(String(raw));
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '::1' || host.endsWith('.local')) return false;
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(host)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

/** 从图片二进制头部解析格式与分辨率（PNG / JPEG / GIF / WebP / BMP），不依赖第三方库 */
export function detectImageInfo(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) return null;
  // PNG
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { format: 'png', width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  // GIF
  if (buffer.length >= 10) {
    const head = buffer.subarray(0, 6).toString('ascii');
    if (head === 'GIF87a' || head === 'GIF89a') {
      return { format: 'gif', width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
    }
  }
  // WebP
  if (
    buffer.length >= 30 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    const fourcc = buffer.subarray(12, 16).toString('ascii');
    if (fourcc === 'VP8 ') {
      return {
        format: 'webp',
        width: buffer.readUInt16LE(26) & 0x3fff,
        height: buffer.readUInt16LE(28) & 0x3fff,
      };
    }
    if (fourcc === 'VP8L') {
      const bits = buffer.readUInt32LE(21);
      return {
        format: 'webp',
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    if (fourcc === 'VP8X') {
      return {
        format: 'webp',
        width: buffer.readUIntLE(24, 3) + 1,
        height: buffer.readUIntLE(27, 3) + 1,
      };
    }
  }
  // JPEG
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buffer.length) {
      if (buffer[i] !== 0xff) {
        i += 1;
        continue;
      }
      let marker = buffer[i + 1];
      while (marker === 0xff && i + 2 < buffer.length) {
        i += 1;
        marker = buffer[i + 1];
      }
      i += 2;
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (i + 2 > buffer.length) break;
      const len = buffer.readUInt16BE(i);
      if (len < 2) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof) {
        if (i + 7 > buffer.length) break;
        return {
          format: 'jpg',
          height: buffer.readUInt16BE(i + 3),
          width: buffer.readUInt16BE(i + 5),
        };
      }
      i += len;
    }
    return null;
  }
  // BMP
  if (buffer.length >= 26 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return {
      format: 'bmp',
      width: Math.abs(buffer.readInt32LE(18)),
      height: Math.abs(buffer.readInt32LE(22)),
    };
  }
  return null;
}

async function pruneOldImages(outDir, maxAgeMs = 24 * 3600_000, maxFiles = 60) {
  try {
    const names = await fs.promises.readdir(outDir);
    const files = [];
    for (const name of names) {
      if (!/^tutu-.*\.(jpg|jpeg|png|gif|webp|bmp)$/i.test(name)) continue;
      const full = path.join(outDir, name);
      const st = await fs.promises.stat(full).catch(() => null);
      if (st?.isFile()) files.push({ full, mtimeMs: st.mtimeMs });
    }
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const now = Date.now();
    for (let i = 0; i < files.length; i += 1) {
      if (i >= maxFiles || now - files[i].mtimeMs > maxAgeMs) {
        await fs.promises.unlink(files[i].full).catch(() => {});
      }
    }
  } catch {
    // 清理失败不影响当前图片使用
  }
}

/**
 * /图图：联网搜索高清壁纸级图片（默认优先 Wallhaven 壁纸库，失败/无结果回退必应图片搜索），
 * 下载后校验真实分辨率（至少 1920×1080 / 1080×1920 级别）再返回本地文件供 QQ 富媒体发送。
 */
export class WallpaperFetcher {
  constructor({
    fetchImpl = globalThis.fetch,
    logger = null,
    outDir = null,
    random = Math.random,
    now = () => Date.now(),
    timeoutMs = 20_000,
    searchTimeoutMs = 12_000,
    cacheTtlMs = 5 * 60_000,
    cacheMaxEntries = 50,
    minWidth = 1920,
    minHeight = 1080,
    maxBytes = 15 * 1024 * 1024,
    maxAttempts = 5,
    wallhavenApiUrl = WALLHAVEN_API_URL,
    bingImagesUrl = BING_IMAGES_URL,
    baiduImagesUrl = BAIDU_IMAGES_URL,
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.logger = logger;
    this.outDir = outDir ? path.resolve(outDir) : path.resolve('data', 'image-search');
    this.random = random;
    this.now = now;
    this.timeoutMs = timeoutMs;
    this.searchTimeoutMs = searchTimeoutMs;
    this.cacheTtlMs = cacheTtlMs;
    this.cacheMaxEntries = cacheMaxEntries;
    this.minWidth = minWidth;
    this.minHeight = minHeight;
    this.maxBytes = maxBytes;
    this.maxAttempts = maxAttempts;
    this.wallhavenApiUrl = wallhavenApiUrl;
    this.bingImagesUrl = bingImagesUrl;
    this.baiduImagesUrl = baiduImagesUrl;
    this.cache = new Map();
  }

  meetsResolution(width, height) {
    const w = Number(width);
    const h = Number(height);
    if (!Number.isFinite(w) || !Number.isFinite(h)) return false;
    const minSide = Math.min(w, h);
    const maxSide = Math.max(w, h);
    return maxSide >= Math.max(this.minWidth, this.minHeight) && minSide >= Math.min(this.minWidth, this.minHeight);
  }

  async request(url, { headers = {}, timeoutMs = this.timeoutMs, label = '图图' } = {}) {
    if (typeof this.fetchImpl !== 'function') throw new Error('当前环境不支持 fetch，无法搜索图片');
    let res;
    try {
      res = await this.fetchImpl(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'User-Agent': DEFAULT_UA, ...headers },
      });
    } catch (err) {
      if (err?.name === 'TimeoutError') throw new Error(`${label}请求超时`);
      throw new Error(`${label}请求失败：${err?.message || err}`, { cause: err });
    }
    if (!res?.ok) throw new Error(`${label}返回 HTTP ${res?.status ?? '?'}`);
    return res;
  }

  cacheGet(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (this.now() - entry.at >= this.cacheTtlMs) {
      this.cache.delete(key);
      return null;
    }
    return entry.value;
  }

  cacheSet(key, value) {
    if (this.cache.size >= this.cacheMaxEntries) {
      const oldest = this.cache.keys().next().value;
      this.cache.delete(oldest);
    }
    this.cache.set(key, { at: this.now(), value });
  }

  async searchWallhaven(keyword) {
    const cacheKey = `wallhaven:${keyword.toLowerCase()}`;
    const cached = this.cacheGet(cacheKey);
    if (cached) return cached;
    const queries = [...new Set([keyword, normalizeWallhavenQuery(keyword)].filter(Boolean))];
    let candidates = [];
    let lastError = null;
    for (const q of queries) {
      try {
        const params = new URLSearchParams({
          q,
          categories: '111',
          purity: '100',
          sorting: 'relevance',
          order: 'desc',
          atleast: `${this.minWidth}x${this.minHeight}`,
          page: '1',
        });
        const res = await this.request(`${this.wallhavenApiUrl}?${params.toString()}`, {
          headers: { Accept: 'application/json' },
          timeoutMs: this.searchTimeoutMs,
          label: 'Wallhaven 搜索',
        });
        const data = await res.json();
        const list = Array.isArray(data?.data) ? data.data : [];
        for (const item of list) {
          if (!item || typeof item.path !== 'string' || !isSafeHttpUrl(item.path)) continue;
          if (item.purity && item.purity !== 'sfw') continue;
          const w = Number(item.dimension_x);
          const h = Number(item.dimension_y);
          if (!this.meetsResolution(w, h)) continue;
          if (Number(item.file_size) > this.maxBytes) continue;
          candidates.push({
            source: 'wallhaven',
            sourceLabel: 'Wallhaven',
            id: String(item.id || ''),
            title: `Wallhaven ${item.id || keyword}`,
            imageUrl: item.path,
            pageUrl: typeof item.url === 'string' ? item.url : '',
            width: w,
            height: h,
            fileSize: Number(item.file_size) || null,
            referer: 'https://wallhaven.cc/',
          });
        }
        if (candidates.length > 0) break;
      } catch (err) {
        lastError = err;
        this.logger?.warn?.(`[图图] Wallhaven 查询「${q}」失败：${err?.message || err}`);
      }
    }
    if (candidates.length === 0 && lastError) throw lastError;
    this.cacheSet(cacheKey, candidates);
    return candidates;
  }

  async searchBaiduImages(keyword) {
    const cacheKey = `baidu:${keyword.toLowerCase()}`;
    const cached = this.cacheGet(cacheKey);
    if (cached) return cached;
    const q = /壁纸|高清|4k|8k/i.test(keyword) ? keyword : `${keyword} 高清 壁纸`;
    const params = new URLSearchParams({
      tn: 'resultjson_com',
      ipn: 'rj',
      word: q,
      pn: '0',
      rn: '30',
      ie: 'utf-8',
      oe: 'utf-8',
    });
    const res = await this.request(`${this.baiduImagesUrl}?${params.toString()}`, {
      headers: { Accept: 'application/json,text/plain,*/*', Referer: 'https://image.baidu.com/' },
      timeoutMs: this.searchTimeoutMs,
      label: '百度图片搜索',
    });
    const data = await res.json();
    const list = Array.isArray(data?.data) ? data.data : [];
    const candidates = [];
    for (const item of list) {
      if (!item || !Array.isArray(item.replaceUrl) || item.replaceUrl.length === 0) continue;
      const raw = item.replaceUrl[0] || {};
      const imageUrl = raw.ObjURL || raw.ObjUrl || '';
      if (!imageUrl || !isSafeHttpUrl(imageUrl)) continue;
      const w = Number(item.width);
      const h = Number(item.height);
      if (Number.isFinite(w) && Number.isFinite(h) && !this.meetsResolution(w, h)) continue;
      const pageUrl = raw.FromURL || raw.FromUrl || '';
      candidates.push({
        source: 'baidu',
        sourceLabel: '百度图片',
        id: '',
        title: decodeHtmlEntities(item.fromPageTitleEnc || keyword),
        imageUrl,
        pageUrl: pageUrl && isSafeHttpUrl(pageUrl) ? pageUrl : '',
        width: w,
        height: h,
        fileSize: null,
        referer: 'https://image.baidu.com/',
      });
      if (candidates.length >= 20) break;
    }
    this.cacheSet(cacheKey, candidates);
    return candidates;
  }

  async searchBingImages(keyword) {
    const cacheKey = `bing:${keyword.toLowerCase()}`;
    const cached = this.cacheGet(cacheKey);
    if (cached) return cached;
    const q = /壁纸|wallpaper/i.test(keyword) ? keyword : `${keyword} 高清 壁纸`;
    const urls = [
      `${this.bingImagesUrl}?q=${encodeURIComponent(q)}&adlt=strict&qft=${encodeURIComponent('+filterui:imagesize-wallpaper')}&form=IRFLTR&first=1`,
      `${this.bingImagesUrl}?q=${encodeURIComponent(q)}&adlt=strict&form=HDRSC2&first=1`,
    ];
    let lastError = null;
    let html = '';
    for (const url of urls) {
      try {
        const res = await this.request(url, {
          headers: { Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
          timeoutMs: this.searchTimeoutMs,
          label: '必应图片搜索',
        });
        html = await res.text();
        if (html.includes('murl')) break;
      } catch (err) {
        lastError = err;
      }
    }
    if (!html) {
      if (lastError) throw lastError;
      return [];
    }
    const candidates = [];
    const seen = new Set();
    const addCandidate = (imageUrl, pageUrl, title) => {
      if (!imageUrl || seen.has(imageUrl) || !isSafeHttpUrl(imageUrl)) return;
      seen.add(imageUrl);
      candidates.push({
        source: 'bing',
        sourceLabel: '必应图片搜索',
        id: '',
        title: title || keyword,
        imageUrl,
        pageUrl: pageUrl && isSafeHttpUrl(pageUrl) ? pageUrl : '',
        width: 0,
        height: 0,
        fileSize: null,
        referer: '',
      });
    };
    for (const match of html.matchAll(/class="iusc"[^>]*?\bm="([^"]+)"/g)) {
      try {
        const meta = JSON.parse(decodeHtmlEntities(match[1]));
        if (meta?.murl) addCandidate(meta.murl, meta.purl || '', meta.t || keyword);
      } catch {
        // 跳过无法解析的条目
      }
      if (candidates.length >= 20) break;
    }
    if (candidates.length === 0) {
      for (const match of html.matchAll(/murl(?:&quot;|")\s*:\s*(?:&quot;|")(.*?)(?:&quot;|")/g)) {
        addCandidate(decodeHtmlEntities(match[1]), '', keyword);
        if (candidates.length >= 20) break;
      }
    }
    this.cacheSet(cacheKey, candidates);
    return candidates;
  }

  async downloadCandidate(candidate) {
    const res = await this.request(candidate.imageUrl, {
      headers: {
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        ...(candidate.referer ? { Referer: candidate.referer } : {}),
      },
      timeoutMs: this.timeoutMs,
      label: '图片下载',
    });
    const contentLength = Number(res.headers?.get?.('content-length'));
    if (Number.isFinite(contentLength) && contentLength > this.maxBytes) {
      throw new Error(`图片过大（${Math.round(contentLength / 1048576)}MB）`);
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length <= 0) throw new Error('图片内容为空');
    if (buffer.length > this.maxBytes) throw new Error('图片超过大小限制');
    const info = detectImageInfo(buffer);
    if (!info) throw new Error('下载内容不是可识别的图片');
    if (!this.meetsResolution(info.width, info.height)) {
      throw new Error(`分辨率不足（${info.width}x${info.height}）`);
    }
    return { ...candidate, buffer, ...info, bytes: buffer.length };
  }

  async saveImage(buffer, format) {
    await fs.promises.mkdir(this.outDir, { recursive: true });
    const token = `${this.now()}-${randomBytes(3).toString('hex')}`;
    const ext = format === 'jpeg' ? 'jpg' : format;
    const filePath = path.join(this.outDir, `tutu-${token}.${ext}`);
    await fs.promises.writeFile(filePath, buffer);
    await pruneOldImages(this.outDir);
    return filePath;
  }

  async findImage(rawKeyword) {
    const keyword = normalizeKeyword(rawKeyword);
    if (!keyword) return { found: false, keyword: '', reason: 'empty' };
    const failures = [];
    const tryCandidatePool = async (candidates) => {
      if (!candidates.length) return null;
      const pool = candidates.slice(0, 10);
      const start = Math.floor(this.random() * Math.min(5, pool.length));
      const attempts = Math.min(this.maxAttempts, pool.length);
      for (let i = 0; i < attempts; i += 1) {
        const candidate = pool[(start + i) % pool.length];
        try {
          const image = await this.downloadCandidate(candidate);
          const savedPath = await this.saveImage(image.buffer, image.format);
          return {
            found: true,
            keyword,
            path: savedPath,
            format: image.format,
            width: image.width,
            height: image.height,
            bytes: image.bytes,
            source: image.source,
            sourceLabel: image.sourceLabel,
            title: image.title,
            pageUrl: image.pageUrl,
            imageUrl: image.imageUrl,
          };
        } catch (err) {
          failures.push(`${candidate.source}:${err?.message || err}`);
          this.logger?.warn?.(`[图图] 候选图片不可用 ${candidate.imageUrl}：${err?.message || err}`);
        }
      }
      return null;
    };

    let wallCandidates = [];
    let wallError = null;
    try {
      wallCandidates = await this.searchWallhaven(keyword);
    } catch (err) {
      wallError = err;
      this.logger?.warn?.(`[图图] Wallhaven 搜索失败：${err?.message || err}`);
    }
    const wallResult = await tryCandidatePool(wallCandidates);
    if (wallResult) {
      this.logger?.info?.(
        `[图图] 命中 source=wallhaven keyword=${keyword} size=${wallResult.width}x${wallResult.height} bytes=${wallResult.bytes}`,
      );
      return wallResult;
    }

    let bingCandidates = [];
    let bingError = null;
    const searchErrors = wallError ? [wallError] : [];
    let baiduError = null;
    let baiduCandidates = [];
    try {
      baiduCandidates = await this.searchBaiduImages(keyword);
    } catch (err) {
      baiduError = err;
      searchErrors.push(err);
      this.logger?.warn?.(`[图图] 百度图片搜索失败：${err?.message || err}`);
    }
    const baiduResult = await tryCandidatePool(baiduCandidates);
    if (baiduResult) {
      this.logger?.info?.(
        `[图图] 命中 source=baidu keyword=${keyword} size=${baiduResult.width}x${baiduResult.height} bytes=${baiduResult.bytes}`,
      );
      return baiduResult;
    }

    try {
      bingCandidates = await this.searchBingImages(keyword);
    } catch (err) {
      bingError = err;
      searchErrors.push(err);
      this.logger?.warn?.(`[图图] 必应图片搜索失败：${err?.message || err}`);
    }
    const bingResult = await tryCandidatePool(bingCandidates);
    if (bingResult) {
      this.logger?.info?.(
        `[图图] 命中 source=bing keyword=${keyword} size=${bingResult.width}x${bingResult.height} bytes=${bingResult.bytes}`,
      );
      return bingResult;
    }

    if (searchErrors.length >= 3 && failures.length === 0) throw searchErrors[searchErrors.length - 1];
    return {
      found: false,
      keyword,
      reason: 'not_found',
      failures,
    };
  }
}
