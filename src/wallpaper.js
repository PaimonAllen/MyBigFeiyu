import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createHash } from 'node:crypto';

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

// 已知反盗链/外链 403 的常见图源，提前过滤避免浪费每次检索的下载尝试
const BLOCKED_IMAGE_HOST_SUFFIXES = ['douyinpic.com', 'ciyuandao.com'];

function isLikelyBlockedImageHost(raw) {
  try {
    const host = new URL(String(raw)).hostname.toLowerCase();
    return BLOCKED_IMAGE_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
  } catch {
    return true;
  }
}

const GENERIC_MODIFIER_RE =
  /\b(4k|8k|2k|1080p|1440p|2160p|uhd|hd|wallpaper|wallpapers|desktop|phone|background)\b|超高清|超清|高清|壁纸级|电脑壁纸|手机壁纸|桌面壁纸|壁纸|桌面|背景图|图片|竖屏|横屏|全屏/gi;

// Wallhaven 标签以英文为主；中文关键词直接搜索会标签错配（例如「星空」可能命中动漫人物图）。
// 这里把常见中文壁纸标签映射成准确英文标签，未收录的中文词则跳过 Wallhaven，改用百度/必应图片搜索。
const KEYWORD_TAG_MAP = new Map([
  ['星空', 'starry sky'],
  ['银河', 'galaxy'],
  ['宇宙', 'space'],
  ['太空', 'space'],
  ['星球', 'planet'],
  ['月球', 'moon'],
  ['太阳', 'sun'],
  ['天空', 'sky'],
  ['云', 'clouds'],
  ['极光', 'aurora'],
  ['赛博朋克', 'cyberpunk'],
  ['蒸汽波', 'vaporwave'],
  ['像素', 'pixel art'],
  ['极简', 'minimalism'],
  ['抽象', 'abstract'],
  ['复古', 'retro'],
  ['猫娘', 'catgirl'],
  ['猫耳', 'catgirl'],
  ['猫猫', 'cat'],
  ['猫咪', 'cat'],
  ['猫', 'cat'],
  ['狗', 'dog'],
  ['狐狸', 'fox'],
  ['狼', 'wolf'],
  ['龙', 'dragon'],
  ['兔子', 'rabbit'],
  ['二次元', 'anime'],
  ['动漫', 'anime'],
  ['动画', 'anime'],
  ['漫画', 'manga'],
  ['美少女', 'anime girl'],
  ['少女', 'anime girl'],
  ['女孩', 'anime girl'],
  ['帅哥', 'boy'],
  ['男生', 'boy'],
  ['风景', 'landscape'],
  ['自然', 'nature'],
  ['山水', 'landscape'],
  ['森林', 'forest'],
  ['树木', 'tree'],
  ['樱花', 'cherry blossoms'],
  ['花朵', 'flowers'],
  ['花', 'flowers'],
  ['枫叶', 'autumn'],
  ['秋天', 'autumn'],
  ['春天', 'spring'],
  ['夏天', 'summer'],
  ['冬天', 'winter'],
  ['雪景', 'snow'],
  ['雪', 'snow'],
  ['雨天', 'rain'],
  ['雨', 'rain'],
  ['大海', 'ocean'],
  ['海洋', 'ocean'],
  ['海', 'ocean'],
  ['海滩', 'beach'],
  ['沙滩', 'beach'],
  ['山脉', 'mountain'],
  ['山', 'mountain'],
  ['日落', 'sunset'],
  ['夕阳', 'sunset'],
  ['日出', 'sunrise'],
  ['城市', 'city'],
  ['夜景', 'night city'],
  ['夜晚', 'night'],
  ['街道', 'street'],
  ['建筑', 'architecture'],
  ['初音未来', 'hatsune miku'],
  ['初音', 'hatsune miku'],
  ['原神', 'genshin impact'],
  ['星穹铁道', 'honkai star rail'],
  ['崩坏3', 'honkai impact'],
  ['崩坏', 'honkai'],
  ['明日方舟', 'arknights'],
  ['蔚蓝档案', 'blue archive'],
  ['孤独摇滚', 'bocchi the rock'],
  ['芙莉莲', 'frieren'],
  ['火影', 'naruto'],
  ['海贼王', 'one piece'],
  ['进击的巨人', 'attack on titan'],
  ['鬼灭之刃', 'demon slayer'],
  ['咒术回战', 'jujutsu kaisen'],
  ['间谍过家家', 'spy x family'],
  ['电锯人', 'chainsaw man'],
  ['排球少年', 'haikyuu'],
  ['灌篮高手', 'slam dunk'],
  ['名侦探柯南', 'detective conan'],
  ['龙珠', 'dragon ball'],
  ['宝可梦', 'pokemon'],
  ['皮卡丘', 'pikachu'],
  ['马里奥', 'mario'],
  ['塞尔达', 'zelda'],
  ['我的世界', 'minecraft'],
  ['英雄联盟', 'league of legends'],
  ['艾尔登法环', 'elden ring'],
  ['黑神话', 'black myth wukong'],
  ['高达', 'gundam'],
  ['机甲', 'mecha'],
  ['机器人', 'robot'],
  ['汽车', 'car'],
  ['跑车', 'sports car'],
  ['摩托', 'motorcycle'],
  ['火车', 'train'],
  ['飞机', 'airplane'],
  ['美食', 'food'],
  ['咖啡', 'coffee'],
  ['拉面', 'ramen'],
  ['宇航员', 'astronaut'],
  ['科幻', 'sci-fi'],
]);
const KEYWORD_TAG_KEYS = [...KEYWORD_TAG_MAP.keys()].sort((a, b) => b.length - a.length);

function stripGenericModifiers(keyword) {
  return String(keyword ?? '')
    .replace(GENERIC_MODIFIER_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 中文关键词转成 Wallhaven 准确英文标签；含未收录中文词时返回 null（避免标签错配） */
export function translateKeywordForWallhaven(keyword) {
  const stripped = stripGenericModifiers(keyword);
  if (!stripped) return null;
  if (!/[\u4e00-\u9fa5]/.test(stripped)) return stripped;
  let translated = stripped;
  for (const key of KEYWORD_TAG_KEYS) {
    if (!translated.includes(key)) continue;
    translated = translated.split(key).join(` ${KEYWORD_TAG_MAP.get(key)} `);
  }
  translated = translated.replace(/\s+/g, ' ').trim();
  if (!translated || /[\u4e00-\u9fa5]/.test(translated)) return null;
  return translated.toLowerCase();
}

function keywordCoreTokens(keyword) {
  return stripGenericModifiers(keyword)
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2 || /[\u4e00-\u9fa5]/.test(t));
}

/** 从图片二进制头部解析格式与分辨率（PNG / JPEG / GIF / WebP / BMP），不依赖第三方库 */
export function detectImageInfo(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) return null;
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
  if (buffer.length >= 10) {
    const head = buffer.subarray(0, 6).toString('ascii');
    if (head === 'GIF87a' || head === 'GIF89a') {
      return { format: 'gif', width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
    }
  }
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
  if (buffer.length >= 26 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return {
      format: 'bmp',
      width: Math.abs(buffer.readInt32LE(18)),
      height: Math.abs(buffer.readInt32LE(22)),
    };
  }
  return null;
}

/** 百度图片 acjson 偶尔含非法反斜杠转义，宽松解析一次 */
function parseLooseJson(text) {
  const cleaned = String(text ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/[\u0000-\u001f]+/g, ' ');
  try {
    return JSON.parse(cleaned);
  } catch {
    const fixed = cleaned
      .replace(/\\'/g, "'")
      .replace(/\\(?!["\\/bfnrt]|u[0-9a-fA-F]{4})/g, '\\\\');
    return JSON.parse(fixed);
  }
}

function prepareHighResFirst(candidates, meetsPreferred) {
  const seen = new Set();
  const unique = [];
  for (const c of candidates) {
    if (!c?.imageUrl || seen.has(c.imageUrl)) continue;
    seen.add(c.imageUrl);
    unique.push(c);
  }
  const preferred = [];
  const fallback = [];
  for (const c of unique) {
    if (c.width && c.height && meetsPreferred(c.width, c.height)) preferred.push(c);
    else fallback.push(c);
  }
  return [...preferred, ...fallback];
}

async function pruneOldImages(outDir, maxAgeMs = 7 * 24 * 3600_000, maxFiles = 100) {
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
 * /图图：联网搜索清晰壁纸（优先 1080P+，找不到时接受 720P 清晰图），
 * 多源检索：Wallhaven（中文标签映射为准确英文 tag）→ 百度图片 → 必应图片；
 * 每次成功检索都会把图片保存到 data/image-search/ 并写入 history.json，后续优先避开已发过的图。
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
    cacheMaxEntries = 80,
    preferredWidth = 1920,
    preferredHeight = 1080,
    minWidth = 1280,
    minHeight = 720,
    maxBytes = 15 * 1024 * 1024,
    maxAttempts = 12,
    historyMaxEntries = 500,
    wallhavenApiUrl = WALLHAVEN_API_URL,
    bingImagesUrl = BING_IMAGES_URL,
    baiduImagesUrl = BAIDU_IMAGES_URL,
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.logger = logger;
    this.outDir = outDir ? path.resolve(outDir) : path.resolve('data', 'image-search');
    this.historyFile = path.join(this.outDir, 'history.json');
    this.random = random;
    this.now = now;
    this.timeoutMs = timeoutMs;
    this.searchTimeoutMs = searchTimeoutMs;
    this.cacheTtlMs = cacheTtlMs;
    this.cacheMaxEntries = cacheMaxEntries;
    this.preferredWidth = preferredWidth;
    this.preferredHeight = preferredHeight;
    this.minWidth = minWidth;
    this.minHeight = minHeight;
    this.maxBytes = maxBytes;
    this.maxAttempts = maxAttempts;
    this.historyMaxEntries = historyMaxEntries;
    this.wallhavenApiUrl = wallhavenApiUrl;
    this.bingImagesUrl = bingImagesUrl;
    this.baiduImagesUrl = baiduImagesUrl;
    this.cache = new Map();
    this.history = null;
    this.historyLoaded = false;
  }

  meetsResolution(width, height, minW = this.minWidth, minH = this.minHeight) {
    const w = Number(width);
    const h = Number(height);
    if (!Number.isFinite(w) || !Number.isFinite(h)) return false;
    return Math.max(w, h) >= Math.max(minW, minH) && Math.min(w, h) >= Math.min(minW, minH);
  }

  meetsPreferred(width, height) {
    return this.meetsResolution(width, height, this.preferredWidth, this.preferredHeight);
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

  // ---------- 检索记录持久化：每检索一次保存一次，后续避开重复图 ----------

  async loadHistory() {
    if (this.historyLoaded) return this.history;
    this.historyLoaded = true;
    this.history = { version: 1, used: [] };
    try {
      const data = JSON.parse(await fs.promises.readFile(this.historyFile, 'utf8'));
      if (Array.isArray(data?.used)) {
        this.history = {
          version: 1,
          used: data.used.filter((e) => e && typeof e === 'object' && (e.imageUrl || e.hash)),
        };
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        this.logger?.warn?.(`[图图] 读取检索记录失败，将重新记录：${err?.message || err}`);
      }
    }
    return this.history;
  }

  async saveHistory() {
    try {
      await fs.promises.mkdir(this.outDir, { recursive: true });
      const tmp = `${this.historyFile}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify(this.history, null, 2), 'utf8');
      await fs.promises.rename(tmp, this.historyFile);
    } catch (err) {
      this.logger?.warn?.(`[图图] 保存检索记录失败：${err?.message || err}`);
    }
  }

  async recordUsed(entry) {
    await this.loadHistory();
    this.history.used.push({ ...entry, at: new Date(this.now()).toISOString() });
    if (this.history.used.length > this.historyMaxEntries) {
      this.history.used = this.history.used.slice(-this.historyMaxEntries);
    }
    await this.saveHistory();
  }

  // ---------- 多源检索 ----------

  async searchWallhaven(tagQuery, keyword) {
    const cacheKey = `wallhaven:${tagQuery.toLowerCase()}`;
    const cached = this.cacheGet(cacheKey);
    if (cached) return cached;
    const thresholds = [
      { atleast: `${this.preferredWidth}x${this.preferredHeight}`, preferred: true },
      { atleast: `${this.minWidth}x${this.minHeight}`, preferred: false },
    ];
    const candidates = [];
    const seen = new Set();
    let lastError = null;
    let succeeded = false;
    for (const threshold of thresholds) {
      try {
        const params = new URLSearchParams({
          q: tagQuery,
          categories: '111',
          purity: '100',
          sorting: 'relevance',
          order: 'desc',
          atleast: threshold.atleast,
          page: '1',
        });
        const res = await this.request(`${this.wallhavenApiUrl}?${params.toString()}`, {
          headers: { Accept: 'application/json' },
          timeoutMs: this.searchTimeoutMs,
          label: 'Wallhaven 搜索',
        });
        const data = await res.json();
        succeeded = true;
        const list = Array.isArray(data?.data) ? data.data : [];
        for (const item of list) {
          if (!item || typeof item.path !== 'string' || !isSafeHttpUrl(item.path) || seen.has(item.path)) continue;
          if (item.purity && item.purity !== 'sfw') continue;
          const w = Number(item.dimension_x);
          const h = Number(item.dimension_y);
          if (!this.meetsResolution(w, h)) continue;
          if (threshold.preferred && !this.meetsPreferred(w, h)) continue;
          if (Number(item.file_size) > this.maxBytes) continue;
          seen.add(item.path);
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
        this.logger?.warn?.(`[图图] Wallhaven 查询「${tagQuery}」(${threshold.atleast}) 失败：${err?.message || err}`);
        if (!succeeded) break;
      }
    }
    if (candidates.length === 0 && !succeeded && lastError) throw lastError;
    this.cacheSet(cacheKey, candidates);
    return candidates;
  }

  async searchBaiduImages(keyword) {
    const cacheKey = `baidu:${keyword.toLowerCase()}`;
    const cached = this.cacheGet(cacheKey);
    if (cached) return cached;
    const variants = [];
    const addVariant = (v) => {
      const s = v.trim();
      if (s && !variants.includes(s)) variants.push(s);
    };
    addVariant(keyword);
    if (!/壁纸|wallpaper/i.test(keyword)) addVariant(`${keyword} 壁纸`);
    if (!/高清|超清|4k|8k/i.test(keyword)) addVariant(`${keyword} 高清`);
    const tokens = keywordCoreTokens(keyword);
    const hasChinese = tokens.some((t) => /[\u4e00-\u9fa5]/.test(t));
    const candidates = [];
    const seen = new Set();
    let lastError = null;
    let succeeded = false;
    outer: for (const variant of variants) {
      for (const pn of [0, 30]) {
        try {
          const params = new URLSearchParams({
            tn: 'resultjson_com',
            ipn: 'rj',
            word: variant,
            pn: String(pn),
            rn: '30',
            ie: 'utf-8',
            oe: 'utf-8',
          });
          const res = await this.request(`${this.baiduImagesUrl}?${params.toString()}`, {
            headers: { Accept: 'application/json,text/plain,*/*', Referer: 'https://image.baidu.com/' },
            timeoutMs: this.searchTimeoutMs,
            label: '百度图片搜索',
          });
          const text = await res.text();
          let data;
          try {
            data = parseLooseJson(text);
          } catch (err) {
            throw new Error(`百度图片返回数据无法解析：${err?.message || err}`);
          }
          succeeded = true;
          const list = Array.isArray(data?.data) ? data.data : [];
          for (const item of list) {
            if (!item || !Array.isArray(item.replaceUrl) || item.replaceUrl.length === 0) continue;
            const raw = item.replaceUrl[0] || {};
            const imageUrl = raw.ObjURL || raw.ObjUrl || '';
            if (!imageUrl || seen.has(imageUrl) || !isSafeHttpUrl(imageUrl) || isLikelyBlockedImageHost(imageUrl)) {
              continue;
            }
            const w = Number(item.width);
            const h = Number(item.height);
            if (Number.isFinite(w) && Number.isFinite(h) && !this.meetsResolution(w, h)) continue;
            const title = decodeHtmlEntities(item.fromPageTitleEnc || '');
            if (hasChinese && title && tokens.length > 0) {
              const lower = title.toLowerCase();
              if (!tokens.some((t) => lower.includes(t))) continue; // 标签/配字不相关的图不要
            }
            const pageUrl = raw.FromURL || raw.FromUrl || '';
            seen.add(imageUrl);
            candidates.push({
              source: 'baidu',
              sourceLabel: '百度图片',
              id: '',
              title: title || keyword,
              imageUrl,
              pageUrl: pageUrl && isSafeHttpUrl(pageUrl) ? pageUrl : '',
              width: w,
              height: h,
              fileSize: null,
              referer: 'https://image.baidu.com/',
            });
          }
          if (candidates.length >= 15) break outer;
          if (candidates.length >= 8) break; // 结果足够时不再翻页；不足则继续翻下一页补充可用候选
        } catch (err) {
          lastError = err;
          this.logger?.warn?.(`[图图] 百度图片搜索「${variant}」失败：${err?.message || err}`);
        }
      }
    }
    if (candidates.length === 0 && !succeeded && lastError) throw lastError;
    const ordered = prepareHighResFirst(candidates, (w, h) => this.meetsPreferred(w, h));
    this.cacheSet(cacheKey, ordered);
    return ordered;
  }

  async searchBingImages(keyword) {
    const cacheKey = `bing:${keyword.toLowerCase()}`;
    const cached = this.cacheGet(cacheKey);
    if (cached) return cached;
    const variants = [];
    const addVariant = (v) => {
      const s = v.trim();
      if (s && !variants.includes(s)) variants.push(s);
    };
    addVariant(keyword);
    if (!/高清|超清|4k|8k/i.test(keyword)) addVariant(`${keyword} 高清`);
    if (!/壁纸|wallpaper/i.test(keyword)) addVariant(`${keyword} 壁纸`);
    const candidates = [];
    const seen = new Set();
    let lastError = null;
    let succeeded = false;
    outer: for (const q of variants) {
      const urls = [
        `${this.bingImagesUrl}?q=${encodeURIComponent(q)}&adlt=strict&qft=${encodeURIComponent('+filterui:imagesize-wallpaper')}&form=IRFLTR&first=1`,
        `${this.bingImagesUrl}?q=${encodeURIComponent(q)}&form=HDRSC2&first=1`,
      ];
      for (const url of urls) {
        try {
          const res = await this.request(url, {
            headers: { Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
            timeoutMs: this.searchTimeoutMs,
            label: '必应图片搜索',
          });
          const html = await res.text();
          succeeded = true;
          if (!html.includes('murl') && !html.includes('iusc')) continue;
          for (const match of html.matchAll(/class="iusc"[^>]*?\bm="([^"]+)"/g)) {
            try {
              const meta = JSON.parse(decodeHtmlEntities(match[1]));
              const imageUrl = meta?.murl || '';
              if (!imageUrl || seen.has(imageUrl) || !isSafeHttpUrl(imageUrl) || isLikelyBlockedImageHost(imageUrl)) {
                continue;
              }
              const pageUrl = meta.purl || '';
              seen.add(imageUrl);
              candidates.push({
                source: 'bing',
                sourceLabel: '必应图片搜索',
                id: '',
                title: meta.t || keyword,
                imageUrl,
                pageUrl: pageUrl && isSafeHttpUrl(pageUrl) ? pageUrl : '',
                width: 0,
                height: 0,
                fileSize: null,
                referer: '',
              });
            } catch {
              // 跳过无法解析的条目
            }
            if (candidates.length >= 25) break;
          }
          if (candidates.length === 0) {
            for (const match of html.matchAll(/murl(?:&quot;|")\s*:\s*(?:&quot;|")(.*?)(?:&quot;|")/g)) {
              const imageUrl = decodeHtmlEntities(match[1]);
              if (!imageUrl || seen.has(imageUrl) || !isSafeHttpUrl(imageUrl) || isLikelyBlockedImageHost(imageUrl)) {
                continue;
              }
              seen.add(imageUrl);
              candidates.push({
                source: 'bing',
                sourceLabel: '必应图片搜索',
                id: '',
                title: keyword,
                imageUrl,
                pageUrl: '',
                width: 0,
                height: 0,
                fileSize: null,
                referer: '',
              });
              if (candidates.length >= 25) break;
            }
          }
          if (candidates.length > 0) break outer;
        } catch (err) {
          lastError = err;
          this.logger?.warn?.(`[图图] 必应图片搜索「${q}」失败：${err?.message || err}`);
        }
      }
    }
    if (candidates.length === 0 && !succeeded && lastError) throw lastError;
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
    const history = await this.loadHistory();
    const usedUrls = new Set(history.used.map((e) => e.imageUrl).filter(Boolean));
    const usedHashes = new Set(history.used.map((e) => e.hash).filter(Boolean));
    const failures = [];
    const searchErrors = [];
    let searchSuccess = false;

    const tryCandidatePool = async (candidates, { allowUsed = false } = {}) => {
      if (!candidates.length) return null;
      let attempts = 0;
      for (const candidate of candidates) {
        if (attempts >= this.maxAttempts) break;
        if (isLikelyBlockedImageHost(candidate.imageUrl)) continue;
        if (!allowUsed && usedUrls.has(candidate.imageUrl)) continue;
        attempts += 1;
        try {
          const image = await this.downloadCandidate(candidate);
          const hash = createHash('sha256').update(image.buffer).digest('hex');
          if (!allowUsed && usedHashes.has(hash)) {
            failures.push(`${candidate.source}:重复图片已跳过`);
            continue;
          }
          const savedPath = await this.saveImage(image.buffer, image.format);
          await this.recordUsed({
            keyword,
            imageUrl: image.imageUrl,
            pageUrl: image.pageUrl,
            hash,
            source: image.source,
            width: image.width,
            height: image.height,
            bytes: image.bytes,
            path: path.basename(savedPath),
          });
          usedUrls.add(image.imageUrl);
          usedHashes.add(hash);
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

    const sources = [];
    const wallQuery = translateKeywordForWallhaven(keyword);
    if (wallQuery) {
      sources.push({ name: 'wallhaven', search: () => this.searchWallhaven(wallQuery, keyword) });
    }
    sources.push({ name: 'baidu', search: () => this.searchBaiduImages(keyword) });
    sources.push({ name: 'bing', search: () => this.searchBingImages(keyword) });

    const fallbackPool = [];
    for (const source of sources) {
      let candidates = [];
      try {
        candidates = await source.search();
        searchSuccess = true;
      } catch (err) {
        searchErrors.push(err);
        this.logger?.warn?.(`[图图] ${source.name} 搜索失败：${err?.message || err}`);
        continue;
      }
      if (!candidates.length) continue;
      const unseen = candidates.filter((c) => !usedUrls.has(c.imageUrl));
      const result = await tryCandidatePool(unseen);
      if (result) {
        this.logger?.info?.(
          `[图图] 命中 source=${result.source} keyword=${keyword} size=${result.width}x${result.height} bytes=${result.bytes}`,
        );
        return result;
      }
      fallbackPool.push(...candidates);
    }

    // 所有来源都没有新图时，允许复用旧图：
    // 优先已成功使用过的图（已知可下载，避免又去撞 403 外链），同类中按最久未用优先，保证尽量有图且不连续重复
    if (fallbackPool.length > 0) {
      const usedAtByUrl = new Map(history.used.map((e) => [e.imageUrl, e.at || '']));
      const uniqueFallback = new Map();
      for (const candidate of fallbackPool) {
        if (!uniqueFallback.has(candidate.imageUrl)) uniqueFallback.set(candidate.imageUrl, candidate);
      }
      const sorted = [...uniqueFallback.values()]
        .map((candidate, index) => ({ candidate, index, usedAt: usedAtByUrl.get(candidate.imageUrl) || '' }))
        .sort((a, b) => {
          if (a.usedAt && b.usedAt) return a.usedAt.localeCompare(b.usedAt) || a.index - b.index;
          if (a.usedAt) return -1;
          if (b.usedAt) return 1;
          return a.index - b.index;
        })
        .map((item) => item.candidate);
      const reused = await tryCandidatePool(sorted, { allowUsed: true });
      if (reused) {
        this.logger?.info?.(
          `[图图] 复用旧图 source=${reused.source} keyword=${keyword} size=${reused.width}x${reused.height}`,
        );
        return reused;
      }
    }

    if (!searchSuccess && searchErrors.length > 0) throw searchErrors[searchErrors.length - 1];
    return { found: false, keyword, reason: 'not_found', failures };
  }
}
