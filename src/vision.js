import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

async function loadSharp() {
  const mod = await import('sharp');
  return mod.default || mod;
}

/**
 * 多模态图片服务：
 * - 下载 QQ 消息附件图片（当前消息/引用消息/群聊上下文），压缩为适合模型输入的 JPEG 缓存到 data/media/images
 * - 去重、限制大小/尺寸/数量，并定期清理旧图
 * - 把本地缓存图转为 OpenAI 兼容的 image_url（base64 data URL）内容块
 */
export class VisionService {
  constructor({
    dataDir,
    cacheDir = '',
    fetchImpl = globalThis.fetch,
    logger = null,
    enabled = true,
    timeoutMs = 15000,
    maxImageBytes = 10 * 1024 * 1024,
    maxDimension = 1280,
    maxImagesPerMessage = 4,
    maxContextImages = 4,
    cacheMaxAgeDays = 7,
    cacheMaxFiles = 300,
    now = () => Date.now(),
  } = {}) {
    if (!dataDir) throw new Error('VisionService 需要 dataDir');
    if (typeof fetchImpl !== 'function') throw new Error('VisionService 需要 fetch');
    this.dataDir = path.resolve(dataDir);
    this.dir = path.resolve(cacheDir || path.join(this.dataDir, 'media', 'images'));
    this.fetchImpl = fetchImpl;
    this.logger = logger;
    this.enabled = enabled !== false;
    this.timeoutMs = Math.max(1000, Number(timeoutMs) || 15000);
    this.maxImageBytes = Math.max(64 * 1024, Number(maxImageBytes) || 10 * 1024 * 1024);
    this.maxDimension = Math.max(256, Math.min(4096, Number(maxDimension) || 1280));
    this.maxImagesPerMessage = Math.max(1, Math.min(16, Number(maxImagesPerMessage) || 4));
    this.maxContextImages = Math.max(0, Math.min(16, Number(maxContextImages) || 4));
    this.cacheMaxAgeDays = Math.max(1, Number(cacheMaxAgeDays) || 7);
    this.cacheMaxFiles = Math.max(10, Number(cacheMaxFiles) || 300);
    this.now = now;
    this.lastCleanupAt = 0;
    this.dataUrlCache = new Map();
    this.metaCache = new Map();
  }

  resolveFilePath(file) {
    const raw = String(file ?? '').replace(/\\/g, '/').trim();
    if (!raw || raw.includes('..') || raw.startsWith('/')) return null;
    const abs = path.resolve(this.dataDir, raw);
    const base = this.dir + path.sep;
    return abs.startsWith(base) ? abs : null;
  }

  async cacheIncomingImages(images, { signal } = {}) {
    if (!this.enabled || !Array.isArray(images) || images.length === 0) return [];
    const list = images.slice(0, this.maxImagesPerMessage);
    const refs = [];
    const seenIds = new Set();
    for (const image of list) {
      if (signal?.aborted) break;
      try {
        const ref = await this.cacheOne(image, { signal });
        if (ref && !seenIds.has(ref.id)) {
          seenIds.add(ref.id);
          refs.push(ref);
        }
      } catch (err) {
        if (signal?.aborted) break;
        const name = image?.filename ? ` ${String(image.filename).slice(0, 60)}` : '';
        this.logger?.warn?.(`[vision] 读取图片失败${name}：${err?.message || err}`);
      }
    }
    if (refs.length > 0) this.maybeCleanup();
    return refs;
  }

  async cacheOne(image, { signal } = {}) {
    const url = String(image?.url ?? '').trim();
    if (!/^https?:\/\//i.test(url)) throw new Error('图片附件地址无效');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const response = await this.fetchImpl(url, {
        method: 'GET',
        redirect: 'follow',
        headers: {
          'User-Agent': DEFAULT_UA,
          Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        },
        signal: controller.signal,
      });
      if (!response || !response.ok) {
        throw new Error(`下载图片返回 HTTP ${response?.status ?? '?'}`);
      }
      const declaredSize = Number(response.headers?.get?.('content-length') ?? 0);
      if (Number.isFinite(declaredSize) && declaredSize > this.maxImageBytes) {
        throw new Error('图片超过大小上限');
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length === 0) throw new Error('图片内容为空');
      if (buffer.length > this.maxImageBytes) throw new Error('图片超过大小上限');
      return await this.processImage(buffer);
    } catch (err) {
      if (signal?.aborted) throw new Error('已取消');
      if (err?.name === 'AbortError' || controller.signal.aborted) throw new Error('下载超时');
      throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
    }
  }

  async processImage(buffer) {
    const id = createHash('sha256').update(buffer).digest('hex').slice(0, 32);
    const fileName = `${id}.jpg`;
    const filePath = path.join(this.dir, fileName);
    let width = 0;
    let height = 0;
    let size = 0;
    if (fs.existsSync(filePath)) {
      const cachedMeta = this.metaCache.get(filePath);
      if (cachedMeta) {
        ({ width, height, size } = cachedMeta);
      } else {
        const stat = fs.statSync(filePath);
        size = stat.size;
        const sharp = await loadSharp();
        const meta = await sharp(filePath).metadata();
        width = Number(meta.width) || 0;
        height = Number(meta.height) || 0;
        this.metaCache.set(filePath, { width, height, size });
      }
    } else {
      const sharp = await loadSharp();
      const { data, info } = await sharp(buffer, { failOn: 'none', animated: false })
        .rotate()
        .resize({
          width: this.maxDimension,
          height: this.maxDimension,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .flatten({ background: '#ffffff' })
        .jpeg({ quality: 85, mozjpeg: true })
        .toBuffer({ resolveWithObject: true });
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`;
      try {
        fs.writeFileSync(tmp, data);
        fs.renameSync(tmp, filePath);
      } catch (err) {
        try {
          fs.rmSync(tmp, { force: true });
        } catch {
          // ignore
        }
        throw err;
      }
      width = Number(info.width) || 0;
      height = Number(info.height) || 0;
      size = data.length;
      this.metaCache.set(filePath, { width, height, size });
    }
    const fileRel = path.relative(this.dataDir, filePath).split(path.sep).join('/');
    return { id, file: fileRel, mime: 'image/jpeg', width, height, size };
  }

  maybeCleanup() {
    const now = this.now();
    if (this.lastCleanupAt && now - this.lastCleanupAt < 3600_000) return;
    this.lastCleanupAt = now;
    try {
      if (!fs.existsSync(this.dir)) return;
      const entries = fs
        .readdirSync(this.dir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && /\.(?:jpe?g|png|webp|gif)$/i.test(entry.name))
        .map((entry) => {
          const filePath = path.join(this.dir, entry.name);
          let mtimeMs = 0;
          try {
            mtimeMs = fs.statSync(filePath).mtimeMs;
          } catch {
            mtimeMs = 0;
          }
          return { filePath, mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
      const maxAgeMs = this.cacheMaxAgeDays * 86400_000;
      for (let i = 0; i < entries.length; i += 1) {
        const entry = entries[i];
        if (i >= this.cacheMaxFiles || now - entry.mtimeMs > maxAgeMs) {
          try {
            fs.rmSync(entry.filePath, { force: true });
          } catch {
            // ignore cleanup failure
          }
          this.dataUrlCache.delete(entry.filePath);
          this.metaCache.delete(entry.filePath);
        }
      }
    } catch (err) {
      this.logger?.warn?.(`[vision] 清理图片缓存失败：${err?.message || err}`);
    }
  }

  /** 把会话中的图片引用转为 OpenAI 兼容的 image_url 内容块（文件丢失时返回 null） */
  toImagePart(ref) {
    if (!ref || typeof ref.file !== 'string') return null;
    const filePath = this.resolveFilePath(ref.file);
    if (!filePath) return null;
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) return null;
      const cacheKey = `${filePath}:${stat.mtimeMs}:${stat.size}`;
      let dataUrl = this.dataUrlCache.get(cacheKey);
      if (!dataUrl) {
        const mime = /^image\/[a-z0-9.+-]+$/i.test(String(ref.mime || '')) ? ref.mime : 'image/jpeg';
        dataUrl = `data:${mime};base64,${fs.readFileSync(filePath).toString('base64')}`;
        if (this.dataUrlCache.size >= 64) {
          const oldest = this.dataUrlCache.keys().next().value;
          this.dataUrlCache.delete(oldest);
        }
        this.dataUrlCache.set(cacheKey, dataUrl);
      }
      return { type: 'image_url', image_url: { url: dataUrl } };
    } catch {
      return null;
    }
  }
}
