import { createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { encode as encodeSilk } from 'silk-wasm';
import { KeyedLock } from './util/keyed-lock.js';
import { discoverVoiceProfiles, matchVoiceProfile, normalizeVoiceId } from './voice-profiles.js';

const BILIBILI_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

export const BILIBILI_HEADERS = Object.freeze({
  'User-Agent': BILIBILI_UA,
  Referer: 'https://www.bilibili.com/',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'zh-CN,zh;q=0.9',
});

const BILIBILI_MIXIN_KEY_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12,
  38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11,
  36, 20, 34, 44, 52,
];

const MAX_SOURCE_BYTES = 60 * 1024 * 1024;
const SEARCH_TIMEOUT_MS = 20_000;
const DOWNLOAD_TIMEOUT_MS = 60_000;

export class VoiceError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.name = 'VoiceError';
    this.code = code;
    Object.assign(this, extra);
  }
}

export function normalizeVoiceQuery(input) {
  return String(input ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function voiceCacheKey(query, maxSeconds = 45, cacheVersion = 'v1', voiceId = '') {
  const normalized = normalizeVoiceQuery(query).toLowerCase();
  const voiceKey = normalizeVoiceId(voiceId);
  const digest = createHash('sha256')
    .update(`${cacheVersion}|${maxSeconds}|${normalized}${voiceKey ? `|voice=${voiceKey}` : ''}`)
    .digest('hex')
    .slice(0, 32);
  return digest;
}

/** 解析 B 站搜索/视频信息里的时长：数字秒或 "4:23" / "1:02:03"。 */
export function parseBilibiliDuration(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.max(0, Math.floor(value));
  const text = String(value ?? '').trim();
  if (!text) return 0;
  if (/^\d+(?:\.\d+)?$/.test(text)) return Math.max(0, Math.floor(Number(text)));
  const parts = text.split(':').map((part) => Number(part.trim()));
  if (parts.length < 2 || parts.some((part) => !Number.isFinite(part) || part < 0)) return 0;
  return Math.floor(parts.reduce((total, part) => total * 60 + part, 0));
}

/** 去掉 B 站搜索结果标题里的 <em class="keyword"> 等 HTML 标签与常见实体。 */
export function cleanBilibiliTitle(raw) {
  return String(raw ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => {
      const num = Number(code);
      return Number.isFinite(num) && num > 0 && num <= 0x10ffff ? String.fromCodePoint(num) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

// 不合适的音频源：伴奏/教程/片段/鬼畜/翻唱/其他 AI 声库等
const BLOCKED_TITLE_RE =
  /(伴奏|纯音乐|instrumental|karaoke|\bktv\b|消音|去人声|翻唱|翻自|cover|鬼畜|恶搞|音mad|音MAD|教学|教程|简谱|五线谱|乐谱|吉他谱|钢琴谱|指弹|弹唱|铃声|片段|试听|短版|倍速|变速|0\.8x|1\.2x|\d\.\d+x|加速版|减速版|降调|升调|remix|dj版|\bdj\b|串烧|合集|循环|一小时|1小时|助眠|白噪音|reaction|解说|分析|乐评|鉴赏|ai翻唱|ai cover|ai singing|大鲸鱼|大肥鱼版|司凤|虚拟歌手|synthesizer|vocaloid|utau|男声版|女声版|男版|女版|男生版|女生版|现场版|live版|演唱会|音乐节|清唱|哼唱|八音盒|music box)/i;

function basicScoreCandidate(item, query, index) {
  const title = cleanBilibiliTitle(item.title);
  const lower = title.toLowerCase();
  const compactTitle = lower.replace(/\s+/g, '');
  const compactQuery = normalizeVoiceQuery(query).toLowerCase().replace(/\s+/g, '');
  const tokens = normalizeVoiceQuery(query)
    .split(/\s+/)
    .map((token) => token.toLowerCase())
    .filter(Boolean);
  const duration = parseBilibiliDuration(item.duration);
  const play = Number(item.play) || 0;
  let score = 0;
  if (tokens.length > 0) {
    const hits = tokens.filter((token) => lower.includes(token)).length;
    if (hits === 0) score -= 300;
    score += hits * 28;
    if (hits === tokens.length) score += 45;
  }
  if (compactQuery && compactTitle.includes(compactQuery)) score += 70;
  if (duration >= 120 && duration <= 330) score += 35;
  else if (duration >= 70 && duration <= 420) score += 18;
  if (duration < 45) score -= 160;
  if (duration > 600) score -= 100;
  score += Math.min(60, Math.log10(play + 1) * 10);
  if (/无损|hi-?res|高音质|高保真|官方|原版|完整版|mv|动态歌词|lyrics|纯享/i.test(title)) score += 15;
  if (/直播|录播/i.test(title)) score -= 80;
  if (BLOCKED_TITLE_RE.test(title)) score -= 600;
  score -= index * 0.05;
  return { score, duration, title, blocked: BLOCKED_TITLE_RE.test(title) };
}

/**
 * 对 B 站视频搜索结果排序，优先原曲/高音质/完整版，排掉伴奏、翻唱、切片等。
 * 返回按优先级排列的候选数组；无合适候选时返回空数组。
 */
export function rankBilibiliCandidates(results, query, limit = 6) {
  if (!Array.isArray(results)) return [];
  const seen = new Set();
  const scored = [];
  results.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    if (item.type && item.type !== 'video') return;
    const bvid = String(item.bvid || '').trim();
    if (!/^BV[0-9A-Za-z]+$/.test(bvid) || seen.has(bvid)) return;
    const meta = basicScoreCandidate(item, query, index);
    if (meta.duration > 0 && meta.duration < 30) return;
    if (meta.duration > 1200) return;
    seen.add(bvid);
    scored.push({
      bvid,
      aid: item.aid,
      title: meta.title,
      author: String(item.author || '').trim(),
      duration: meta.duration,
      play: Number(item.play) || 0,
      pic: typeof item.pic === 'string' ? item.pic : '',
      blocked: meta.blocked,
      score: meta.score,
    });
  });
  if (scored.length === 0) return [];
  const preferred = scored.filter((item) => !item.blocked).sort((a, b) => b.score - a.score);
  const fallback = scored.filter((item) => item.blocked).sort((a, b) => b.score - a.score);
  return [...preferred, ...fallback].slice(0, limit);
}

/** 从整首歌里截取候选窗口：约 20% 处开始，通常能覆盖主歌后段/副歌。 */
export function chooseClipStart(durationSec, windowSec) {
  const duration = Number(durationSec) || 0;
  const window = Math.max(1, Number(windowSec) || 0);
  if (!duration || duration <= window) return 0;
  const maxStart = Math.max(0, duration - window);
  return Math.round(Math.min(maxStart, Math.max(0, duration * 0.2)));
}

function withTimeoutSignal(signal, timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs);
  if (!signal) return timeout;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, timeout]);
  return timeout;
}

function isAbortError(err) {
  return err?.name === 'AbortError' || err?.name === 'TimeoutError' || /aborted|timeout/i.test(String(err?.message || ''));
}

function errorSnippet(err) {
  return String(err?.message || err || 'unknown error').slice(0, 300);
}

function execFileBuffer(file, args, { timeoutMs = 60_000, signal } = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        encoding: 'buffer',
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        timeout: timeoutMs,
        ...(signal ? { signal } : {}),
      },
      (err, stdout, stderr) => {
        if (err) {
          const detail = Buffer.isBuffer(stderr) ? stderr.toString('utf8', 0, Math.min(stderr.length, 500)) : '';
          const message = `ffmpeg 处理失败：${err.code === 'ENOENT' ? `找不到 ${file}` : err.message}${detail ? `（${detail.trim()}）` : ''}`;
          reject(new VoiceError('FFMPEG_FAILED', message));
          return;
        }
        resolve(stdout);
      },
    );
  });
}

/**
 * 大肥鱼翻唱服务：搜索 B 站歌曲音频 -> 裁剪候选窗口 -> Python 工作进程分离人声并做 RVC
 * 换声混音 -> 转成 QQ 语音 SILK 并缓存到 data/voice/cache/。
 */
export class VoiceService {
  constructor({
    logger = null,
    outDir,
    pythonPath,
    workerScript,
    modelPath,
    indexPath,
    modelsDir = null,
    defaultVoice = 'hanser',
    device = 'cuda:0',
    modelVersion = 'v2',
    maxSeconds = 45,
    timeoutMs = 240_000,
    fullTimeoutMs = 420_000,
    ffmpegPath = 'ffmpeg',
    fetchImpl = globalThis.fetch,
    cacheVersion = 'v1',
    now = () => Date.now(),
  } = {}) {
    this.logger = logger;
    this.outDir = outDir;
    this.cacheDir = path.join(outDir, 'cache');
    this.workRoot = path.join(outDir, 'work');
    this.pythonPath = pythonPath;
    this.workerScript = workerScript;
    this.modelPath = modelPath;
    this.indexPath = indexPath;
    this.modelsDir = modelsDir ? path.resolve(modelsDir) : null;
    this.configuredDefaultVoice = normalizeVoiceId(defaultVoice) || 'feiyu';
    this.stateFile = outDir ? path.join(outDir, 'state.json') : null;
    this.stateLoaded = false;
    this.defaultVoiceOverride = null;
    this.device = device;
    this.modelVersion = modelVersion;
    this.maxSeconds = Math.min(60, Math.max(10, Math.trunc(Number(maxSeconds) || 45)));
    this.timeoutMs = Math.max(10_000, Math.trunc(Number(timeoutMs) || 240_000));
    this.fullTimeoutMs = Math.max(this.timeoutMs, Math.trunc(Number(fullTimeoutMs) || 420_000));
    this.ffmpegPath = ffmpegPath || 'ffmpeg';
    this.fetchImpl = fetchImpl;
    this.biliSession = null;
    this.cacheVersion = cacheVersion;
    this.now = now;
    this.lock = new KeyedLock();
    this.worker = null;
    this.jobSeq = 0;
    this.stopping = false;
  }

  ensureStateLoaded() {
    if (this.stateLoaded) return;
    this.stateLoaded = true;
    if (!this.stateFile) return;
    try {
      const data = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      if (typeof data?.defaultVoice === 'string' && data.defaultVoice.trim()) {
        this.defaultVoiceOverride = normalizeVoiceId(data.defaultVoice);
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        this.logger?.warn?.(`[voice] 读取音色设置失败，使用默认音色：${err?.message || err}`);
      }
    }
  }

  async saveState() {
    if (!this.stateFile) return;
    await fsp.mkdir(path.dirname(this.stateFile), { recursive: true });
    const tmp = `${this.stateFile}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(
      tmp,
      JSON.stringify(
        {
          defaultVoice: this.defaultVoiceOverride,
          updatedAt: new Date(this.now()).toISOString(),
        },
        null,
        2,
      ),
      'utf8',
    );
    await fsp.rename(tmp, this.stateFile);
  }

  /** 扫描当前已安装的唱歌音色（legacy feiyu + modelsDir 子目录） */
  listProfiles() {
    return discoverVoiceProfiles({
      modelsDir: this.modelsDir,
      legacyModelPath: this.modelPath,
      legacyIndexPath: this.indexPath,
    });
  }

  resolveProfile(query) {
    return matchVoiceProfile(this.listProfiles(), query);
  }

  /** 当前生效的全局默认音色：已保存覆盖 > 配置默认（hanser）> feiyu > 第一个可用音色 */
  getDefaultProfile() {
    const profiles = this.listProfiles();
    if (profiles.length === 0) {
      throw new VoiceError('VOICE_UNAVAILABLE', '歌声合成环境未就绪（缺少音色模型）');
    }
    this.ensureStateLoaded();
    const preferred = [this.defaultVoiceOverride, this.configuredDefaultVoice, 'feiyu'].filter(Boolean);
    for (const id of preferred) {
      const found = profiles.find((profile) => profile.id === id);
      if (found) return found;
    }
    return profiles[0];
  }

  async setDefaultVoice(query) {
    const profile = this.resolveProfile(query);
    if (!profile) return null;
    this.ensureStateLoaded();
    this.defaultVoiceOverride = profile.id;
    await this.saveState();
    return profile;
  }

  async resetDefaultVoice() {
    this.ensureStateLoaded();
    this.defaultVoiceOverride = null;
    await this.saveState();
    return this.getDefaultProfile();
  }

  assertAvailable(profile = null) {
    const resolved = profile || this.getDefaultProfile();
    const missing = [];
    if (!this.pythonPath || !fs.existsSync(this.pythonPath)) missing.push('voice-python');
    if (!this.workerScript || !fs.existsSync(this.workerScript)) missing.push('sing_worker.py');
    if (!resolved?.modelPath || !fs.existsSync(resolved.modelPath)) missing.push('音色模型');
    if (!this.outDir) missing.push('voice-out-dir');
    if (missing.length > 0) {
      throw new VoiceError('VOICE_UNAVAILABLE', `歌声合成环境未就绪（缺少 ${missing.join(' / ')}）`);
    }
    return resolved;
  }

  cachePaths(key) {
    return {
      silk: path.join(this.cacheDir, `${key}.silk`),
      meta: path.join(this.cacheDir, `${key}.json`),
    };
  }

  async readCache(key) {
    const { silk, meta } = this.cachePaths(key);
    try {
      const stat = await fsp.stat(silk);
      if (!stat.isFile() || stat.size < 256) return null;
      const info = JSON.parse(await fsp.readFile(meta, 'utf8'));
      return {
        path: silk,
        title: info.title || '',
        requestedTitle: info.requestedTitle || info.title || '',
        artist: info.artist || '',
        bvid: info.bvid || '',
        cid: info.cid || 0,
        sourceUrl: info.sourceUrl || (info.bvid ? `https://www.bilibili.com/video/${info.bvid}/` : ''),
        durationSec: Number(info.durationSec) || 0,
        clipStartSec: Number(info.clipStartSec) || 0,
        full: Boolean(info.full),
        createdAt: info.createdAt || null,
        voiceId: typeof info.voiceId === 'string' ? info.voiceId : '',
        voiceName: typeof info.voiceName === 'string' ? info.voiceName : '',
        voiceLabel: typeof info.voiceLabel === 'string' ? info.voiceLabel : '',
        cached: true,
      };
    } catch {
      return null;
    }
  }

  async writeCache(key, meta) {
    await fsp.mkdir(this.cacheDir, { recursive: true });
    const { meta: metaPath } = this.cachePaths(key);
    const tmp = `${metaPath}.${process.pid}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(meta, null, 2), 'utf8');
    await fsp.rename(tmp, metaPath);
  }

  async ensureBilibiliSession({ signal, force = false } = {}) {
    const now = Date.now();
    if (!force && this.biliSession && this.biliSession.expiresAt > now) return this.biliSession;
    const timeoutSignal = withTimeoutSignal(signal, SEARCH_TIMEOUT_MS);
    let spi = null;
    try {
      const spiRes = await this.fetchImpl('https://api.bilibili.com/x/frontend/finger/spi', {
        headers: BILIBILI_HEADERS,
        signal: timeoutSignal,
      });
      if (spiRes?.ok) {
        const json = await spiRes.json();
        if (json?.code === 0 && json.data?.b_3) spi = json.data;
      }
    } catch {
      // 拿不到指纹 cookie 也继续尝试，WBI 签名仍可能可用
    }
    const cookieMap = new Map();
    if (spi?.b_3) cookieMap.set('buvid3', spi.b_3);
    if (spi?.b_4) cookieMap.set('buvid4', spi.b_4);
    try {
      const home = await this.fetchImpl('https://www.bilibili.com/', {
        headers: { ...BILIBILI_HEADERS, Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
        signal: timeoutSignal,
      });
      if (home?.ok) {
        const rawCookies =
          typeof home.headers?.getSetCookie === 'function'
            ? home.headers.getSetCookie()
            : home.headers?.get?.('set-cookie')
              ? [home.headers.get('set-cookie')]
              : [];
        for (const raw of rawCookies) {
          const pair = String(raw).split(';')[0];
          const eq = pair.indexOf('=');
          if (eq > 0) {
            const name = pair.slice(0, eq).trim();
            const value = pair.slice(eq + 1).trim();
            if (name && value) cookieMap.set(name, value);
          }
        }
      }
    } catch {
      // ignore
    }
    const cookie = [...cookieMap.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
    const navRes = await this.fetchImpl('https://api.bilibili.com/x/web-interface/nav', {
      headers: { ...BILIBILI_HEADERS, ...(cookie ? { Cookie: cookie } : {}) },
      signal: timeoutSignal,
    });
    if (!navRes?.ok) throw new VoiceError('BILI_SEARCH', `获取 B 站 WBI 配置失败（HTTP ${navRes?.status ?? '?'}）`);
    const nav = await navRes.json();
    const imgUrl = String(nav?.data?.wbi_img?.img_url || '');
    const subUrl = String(nav?.data?.wbi_img?.sub_url || '');
    const imgKey = imgUrl.split('/').pop()?.split('.')[0] || '';
    const subKey = subUrl.split('/').pop()?.split('.')[0] || '';
    if (!imgKey || !subKey) throw new VoiceError('BILI_SEARCH', 'B 站 WBI 配置缺失');
    const rawKey = `${imgKey}${subKey}`;
    const mixinKey = BILIBILI_MIXIN_KEY_TAB.map((index) => rawKey[index] || '').join('').slice(0, 32);
    this.biliSession = { cookie, mixinKey, expiresAt: now + 30 * 60_000 };
    return this.biliSession;
  }

  bilibiliWbiQuery(params, mixinKey) {
    const sorted = Object.keys(params)
      .sort()
      .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(String(params[key]))}`)
      .join('&');
    const wRid = createHash('md5').update(`${sorted}${mixinKey}`).digest('hex');
    return `${sorted}&w_rid=${wRid}`;
  }

  async searchBilibili(query, { signal } = {}) {
    if (this.searchImpl) return this.searchImpl(query, { signal });
    let session = await this.ensureBilibiliSession({ signal });
    const runSearch = async (current) => {
      const queryString = this.bilibiliWbiQuery(
        {
          search_type: 'video',
          keyword: query,
          page: '1',
          wts: Math.floor(Date.now() / 1000),
        },
        current.mixinKey,
      );
      const url = `https://api.bilibili.com/x/web-interface/wbi/search/type?${queryString}`;
      const response = await this.fetchImpl(url, {
        headers: {
          ...BILIBILI_HEADERS,
          Referer: `https://search.bilibili.com/all?keyword=${encodeURIComponent(query)}`,
          ...(current.cookie ? { Cookie: current.cookie } : {}),
        },
        signal: withTimeoutSignal(signal, SEARCH_TIMEOUT_MS),
      });
      if (!response?.ok) {
        return { error: new VoiceError('BILI_SEARCH', `B 站搜索返回 HTTP ${response?.status ?? '?'}`) };
      }
      let payload;
      try {
        payload = await response.json();
      } catch {
        return { error: new VoiceError('BILI_SEARCH', 'B 站搜索返回非 JSON') };
      }
      if (payload?.code !== 0) {
        return {
          error: new VoiceError(
            'BILI_SEARCH',
            `B 站搜索失败 code=${payload?.code ?? '?'} ${payload?.message || ''}`.trim(),
          ),
        };
      }
      return { results: Array.isArray(payload?.data?.result) ? payload.data.result : [] };
    };
    let outcome;
    try {
      outcome = await runSearch(session);
      if (outcome.error && /-412|banned/i.test(outcome.error.message)) {
        session = await this.ensureBilibiliSession({ signal, force: true });
        outcome = await runSearch(session);
      }
    } catch (err) {
      if (signal?.aborted) throw new VoiceError('ABORT', '已取消');
      if (err instanceof VoiceError) throw err;
      throw new VoiceError('BILI_SEARCH', `B 站搜索失败：${errorSnippet(err)}`);
    }
    if (outcome.error) throw outcome.error;
    return outcome.results;
  }

  async getVideoInfo(bvid, { signal } = {}) {
    const params = new URLSearchParams({ bvid });
    const url = `https://api.bilibili.com/x/web-interface/view?${params.toString()}`;
    let response;
    try {
      response = await this.fetchImpl(url, {
        headers: { ...BILIBILI_HEADERS, Referer: `https://www.bilibili.com/video/${bvid}/` },
        signal: withTimeoutSignal(signal, SEARCH_TIMEOUT_MS),
      });
    } catch (err) {
      if (signal?.aborted) throw new VoiceError('ABORT', '已取消');
      throw new VoiceError('BILI_VIEW', `获取视频信息失败：${errorSnippet(err)}`);
    }
    if (!response?.ok) throw new VoiceError('BILI_VIEW', `获取视频信息返回 HTTP ${response?.status ?? '?'}`);
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new VoiceError('BILI_VIEW', '视频信息返回非 JSON');
    }
    if (payload?.code !== 0 || !payload?.data?.cid) {
      throw new VoiceError('BILI_VIEW', `获取视频信息失败 code=${payload?.code ?? '?'}`);
    }
    return {
      bvid,
      cid: Number(payload.data.cid),
      title: cleanBilibiliTitle(payload.data.title),
      duration: Number(payload.data.duration) || 0,
      owner: String(payload.data.owner?.name || '').trim(),
      sourceUrl: `https://www.bilibili.com/video/${bvid}/`,
    };
  }

  async resolveAudioUrl(bvid, cid, { signal } = {}) {
    const params = new URLSearchParams({
      bvid,
      cid: String(cid),
      qn: '80',
      fnval: '16',
      fourk: '1',
    });
    const url = `https://api.bilibili.com/x/player/playurl?${params.toString()}`;
    const referer = `https://www.bilibili.com/video/${bvid}/`;
    let response;
    try {
      response = await this.fetchImpl(url, {
        headers: { ...BILIBILI_HEADERS, Referer: referer },
        signal: withTimeoutSignal(signal, SEARCH_TIMEOUT_MS),
      });
    } catch (err) {
      if (signal?.aborted) throw new VoiceError('ABORT', '已取消');
      throw new VoiceError('BILI_PLAYURL', `获取音频地址失败：${errorSnippet(err)}`);
    }
    if (!response?.ok) throw new VoiceError('BILI_PLAYURL', `获取音频地址返回 HTTP ${response?.status ?? '?'}`);
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new VoiceError('BILI_PLAYURL', '音频地址返回非 JSON');
    }
    if (payload?.code !== 0 || !payload?.data) {
      throw new VoiceError('BILI_PLAYURL', `获取音频地址失败 code=${payload?.code ?? '?'}`);
    }
    const dashed = Array.isArray(payload.data.dash?.audio) ? payload.data.dash.audio : [];
    if (dashed.length > 0) {
      const sorted = dashed
        .filter((item) => item && (item.baseUrl || item.base_url))
        .sort((a, b) => (Number(b.bandwidth) || 0) - (Number(a.bandwidth) || 0));
      if (sorted.length > 0) return sorted[0].baseUrl || sorted[0].base_url;
    }
    const durl = Array.isArray(payload.data.durl) ? payload.data.durl : [];
    if (durl[0]?.url) return durl[0].url;
    throw new VoiceError('BILI_PLAYURL', '该视频没有可用的音频流');
  }

  async downloadSource(audioUrl, destPath, { bvid, signal } = {}) {
    let response;
    try {
      response = await this.fetchImpl(audioUrl, {
        headers: {
          ...BILIBILI_HEADERS,
          Accept: '*/*',
          Referer: bvid ? `https://www.bilibili.com/video/${bvid}/` : 'https://www.bilibili.com/',
        },
        signal: withTimeoutSignal(signal, DOWNLOAD_TIMEOUT_MS),
      });
    } catch (err) {
      if (signal?.aborted) throw new VoiceError('ABORT', '已取消');
      throw new VoiceError('BILI_DOWNLOAD', `下载音频失败：${errorSnippet(err)}`);
    }
    if (!response?.ok) throw new VoiceError('BILI_DOWNLOAD', `下载音频返回 HTTP ${response?.status ?? '?'}`);
    const declared = Number(response.headers?.get?.('content-length') || 0);
    if (declared > MAX_SOURCE_BYTES) {
      throw new VoiceError('BILI_DOWNLOAD', `音频文件过大（${Math.round(declared / 1048576)}MB）`);
    }
    let buffer;
    try {
      buffer = Buffer.from(await response.arrayBuffer());
    } catch (err) {
      if (signal?.aborted) throw new VoiceError('ABORT', '已取消');
      throw new VoiceError('BILI_DOWNLOAD', `读取音频失败：${errorSnippet(err)}`);
    }
    if (buffer.length === 0) throw new VoiceError('BILI_DOWNLOAD', '下载到的音频为空');
    if (buffer.length > MAX_SOURCE_BYTES) {
      throw new VoiceError('BILI_DOWNLOAD', `音频文件过大（${Math.round(buffer.length / 1048576)}MB）`);
    }
    await fsp.writeFile(destPath, buffer);
    return buffer.length;
  }

  /** 用 ffmpeg 从源音频截取候选窗口（windowSec=0 表示整首不截断）并转成 44.1kHz 双声道 WAV。 */
  async prepareAudio(sourcePath, outputWav, startSec, windowSec, { signal } = {}) {
    const args = ['-hide_banner', '-loglevel', 'error', '-y'];
    if (startSec > 0) args.push('-ss', String(startSec));
    if (Number(windowSec) > 0) args.push('-t', String(windowSec));
    args.push('-i', sourcePath, '-vn', '-ac', '2', '-ar', '44100', '-c:a', 'pcm_s16le', outputWav);
    await execFileBuffer(this.ffmpegPath, args, { timeoutMs: 90_000, signal });
    let stat;
    try {
      stat = await fsp.stat(outputWav);
    } catch {
      stat = null;
    }
    if (!stat || stat.size < 1000) throw new VoiceError('AUDIO_EMPTY', '音频裁剪结果为空');
  }

  /** 把混音 WAV 转成 24kHz 单声道 PCM，再编码为 QQ 语音 SILK。 */
  async encodeSilkFromWav(wavPath, silkPath, { signal } = {}) {
    const pcm = await execFileBuffer(
      this.ffmpegPath,
      ['-hide_banner', '-loglevel', 'error', '-y', '-i', wavPath, '-f', 's16le', '-ar', '24000', '-ac', '1', 'pipe:1'],
      { timeoutMs: 60_000, signal },
    );
    if (!pcm || pcm.length < 2400) throw new VoiceError('ENCODE_FAILED', '语音转码结果为空');
    let encoded;
    try {
      encoded = await encodeSilk(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), 24000);
    } catch (err) {
      throw new VoiceError('ENCODE_FAILED', `SILK 编码失败：${errorSnippet(err)}`);
    }
    const data = Buffer.from(encoded.data.buffer, encoded.data.byteOffset, encoded.data.byteLength);
    if (data.length < 256) throw new VoiceError('ENCODE_FAILED', 'SILK 编码结果过小');
    await fsp.mkdir(path.dirname(silkPath), { recursive: true });
    const tmp = `${silkPath}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(tmp, data);
    await fsp.rename(tmp, silkPath);
    return { bytes: data.length, durationSec: Math.round((Number(encoded.duration) || 0) / 10) / 100 };
  }

  spawnWorker(profile) {
    const child = spawn(
      this.pythonPath,
      [
        '-u',
        this.workerScript,
        '--model-path',
        profile.modelPath,
        '--index-path',
        profile.indexPath || '',
        '--device',
        this.device,
        '--version',
        this.modelVersion,
      ],
      {
        env: {
          ...process.env,
          OMP_NUM_THREADS: '1',
          MKL_NUM_THREADS: '1',
          OPENBLAS_NUM_THREADS: '1',
          KMP_DUPLICATE_LIB_OK: process.env.KMP_DUPLICATE_LIB_OK || 'TRUE',
          PYTHONUNBUFFERED: '1',
          PYTHONIOENCODING: 'utf-8',
        },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );
    const worker = {
      child,
      profileId: profile.id,
      voiceName: profile.name,
      pending: new Map(),
      stderrTail: '',
      ready: false,
      exited: false,
      resolveReady: null,
      rejectReady: null,
    };
    worker.readyPromise = new Promise((resolve, reject) => {
      worker.resolveReady = resolve;
      worker.rejectReady = reject;
    });
    // 避免未处理的 rejection 警告；实际等待在 runPythonJob 里 catch。
    worker.readyPromise.catch(() => {});

    const stdoutRl = readline.createInterface({ input: child.stdout });
    stdoutRl.on('line', (line) => {
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        this.logger?.debug?.(`[voice] worker 非协议输出：${line.slice(0, 200)}`);
        return;
      }
      if (message?.event === 'ready') {
        worker.ready = true;
        this.logger?.info?.(`[voice] 歌声合成工作进程已就绪（音色 ${profile.id}）`);
        worker.resolveReady();
        return;
      }
      if (message?.event === 'fatal') {
        const err = new VoiceError('WORKER_FAILED', `歌声合成进程启动失败：${message.error || 'unknown'}`);
        worker.rejectReady(err);
        this.killWorker(worker);
        return;
      }
      if (!message?.id) return;
      const job = worker.pending.get(message.id);
      if (!job) return;
      worker.pending.delete(message.id);
      job.cleanup();
      if (message.ok) job.resolve(message);
      else {
        job.reject(
          new VoiceError('WORKER_FAILED', `歌声合成失败：${message.error || 'unknown'}`, {
            workerTraceback: message.traceback || '',
          }),
        );
      }
    });

    let stderrBuffer = '';
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk) => {
      worker.stderrTail = `${worker.stderrTail}${chunk}`.slice(-8000);
      stderrBuffer += chunk;
      let newline = stderrBuffer.indexOf('\n');
      while (newline !== -1) {
        const line = stderrBuffer.slice(0, newline).trim();
        stderrBuffer = stderrBuffer.slice(newline + 1);
        if (line.startsWith('[voice-worker]')) {
          this.logger?.info?.(`[voice] ${line.replace(/^\[voice-worker\]\s*/, '')}`);
        } else if (/(error|traceback|exception|failed)/i.test(line) && line.length < 600) {
          this.logger?.debug?.(`[voice-worker] ${line}`);
        }
        newline = stderrBuffer.indexOf('\n');
      }
    });

    const fail = (err) => {
      if (!worker.exited) return;
      if (!worker.ready) worker.rejectReady(err);
      for (const job of worker.pending.values()) {
        job.cleanup();
        job.reject(err);
      }
      worker.pending.clear();
      stdoutRl.close();
    };
    const describeTail = () => {
      const lines = worker.stderrTail
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => /\[voice-worker\]|error|traceback|exception|failed/i.test(line));
      return [...new Set(lines)].slice(-2).map((line) => line.slice(0, 240)).join(' | ');
    };
    child.on('error', (err) => {
      worker.exited = true;
      if (this.worker === worker) this.worker = null;
      fail(new VoiceError('WORKER_FAILED', `歌声合成进程启动失败：${errorSnippet(err)}`));
    });
    child.on('exit', (code, signal) => {
      worker.exited = true;
      if (this.worker === worker) this.worker = null;
      const tail = describeTail();
      const detail = `工作进程已退出 code=${code ?? '?'}${signal ? ` signal=${signal}` : ''}${tail ? `：${tail}` : ''}`;
      if (!worker.ready) worker.rejectReady(new VoiceError('WORKER_FAILED', detail));
      for (const job of worker.pending.values()) {
        job.cleanup();
        job.reject(new VoiceError('WORKER_FAILED', detail));
      }
      worker.pending.clear();
      stdoutRl.close();
      if (worker.ready && !worker.stopping && !this.stopping) this.logger?.warn?.(`[voice] ${detail}`);
    });

    return worker;
  }

  ensureWorker(profile) {
    if (this.stopping) throw new VoiceError('ABORT', '服务正在停止');
    if (this.worker && !this.worker.exited && this.worker.profileId === profile.id) return this.worker;
    if (this.worker) this.killWorker(this.worker);
    const worker = this.spawnWorker(profile);
    this.worker = worker;
    return worker;
  }

  killWorker(worker = this.worker) {
    if (!worker) return;
    if (this.worker === worker) this.worker = null;
    worker.stopping = true;
    const child = worker.child;
    if (!child || worker.exited) return;
    worker.exited = true;
    try {
      if (process.platform === 'win32' && child.pid) {
        // venv 的 python.exe 会再起一个子进程，使用 taskkill 结束整个进程树
        spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on(
          'error',
          () => {
            try {
              child.kill();
            } catch {
              // ignore
            }
          },
        );
      } else {
        child.kill('SIGKILL');
      }
    } catch {
      try {
        child.kill();
      } catch {
        // ignore
      }
    }
    for (const job of worker.pending.values()) {
      job.cleanup();
      job.reject(new VoiceError('WORKER_FAILED', '歌声合成进程已被终止'));
    }
    worker.pending.clear();
  }

  runPythonJob(job, { signal, profile = null } = {}) {
    if (signal?.aborted) return Promise.reject(new VoiceError('ABORT', '已取消'));
    const activeProfile = profile || this.getDefaultProfile();
    const worker = this.ensureWorker(activeProfile);
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;
      const id = `job-${++this.jobSeq}`;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        if (signal) signal.removeEventListener('abort', onAbort);
      };
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        cleanup();
        fn(value);
      };
      const failAndKill = (err) => {
        if (settled) return;
        finish(reject, err);
        this.killWorker(worker);
      };
      const onAbort = () => failAndKill(new VoiceError('ABORT', '已取消'));
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      const timeoutMs = job?.full ? this.fullTimeoutMs : this.timeoutMs;
      timer = setTimeout(
        () =>
          failAndKill(
            new VoiceError(
              'TIMEOUT',
              `${job?.full ? '全曲翻唱' : '歌声合成'}超时（超过 ${Math.round(timeoutMs / 1000)} 秒）`,
            ),
          ),
        timeoutMs,
      );
      worker.readyPromise
        .then(() => {
          if (settled) return;
          if (worker.exited) {
            finish(reject, new VoiceError('WORKER_FAILED', '歌声合成进程已退出'));
            return;
          }
          worker.pending.set(id, {
            cleanup,
            resolve: (value) => finish(resolve, value),
            reject: (err) => finish(reject, err),
          });
          worker.child.stdin.write(`${JSON.stringify({ id, ...job })}\n`, (err) => {
            if (err && !settled) {
              worker.pending.delete(id);
              failAndKill(new VoiceError('WORKER_FAILED', `向歌声合成进程发送任务失败：${errorSnippet(err)}`));
            }
          });
        })
        .catch((err) => finish(reject, err));
    });
  }

  async generateFromCandidate(candidate, query, key, { workDir, signal, full = false, profile = null } = {}) {
    const activeProfile = profile || this.getDefaultProfile();
    const info = await this.getVideoInfo(candidate.bvid, { signal });
    const title = info.title || candidate.title;
    const artist = info.owner || candidate.author || '';
    const duration = info.duration || candidate.duration || 0;
    this.logger?.info?.(
      `[voice] 选中音频来源 bvid=${candidate.bvid} cid=${info.cid} duration=${duration}s mode=${full ? 'full' : 'clip'} voice=${activeProfile.id} title=${title.slice(0, 60)}`,
    );
    const audioUrl = await this.resolveAudioUrl(candidate.bvid, info.cid, { signal });
    const sourcePath = path.join(workDir, 'source.m4a');
    const bytes = await this.downloadSource(audioUrl, sourcePath, { bvid: candidate.bvid, signal });
    this.logger?.info?.(`[voice] 已下载源音频 ${(bytes / 1024 / 1024).toFixed(2)}MB bvid=${candidate.bvid}`);

    const windowSec = full
      ? 0
      : Math.max(this.maxSeconds, Math.min(this.maxSeconds + 10, duration > 0 ? duration : this.maxSeconds + 10));
    const clipStart = full ? 0 : chooseClipStart(duration, windowSec);
    const candidateWav = path.join(workDir, 'candidate.wav');
    await this.prepareAudio(sourcePath, candidateWav, clipStart, windowSec, { signal });

    const mixWav = path.join(workDir, 'mix.wav');
    const workerResult = await this.runPythonJob(
      { inputPath: candidateWav, outputPath: mixWav, maxSeconds: this.maxSeconds, full: Boolean(full) },
      { signal, profile: activeProfile },
    );
    if (!workerResult?.ok) throw new VoiceError('WORKER_FAILED', '歌声合成工作进程未返回成功结果');
    this.logger?.info?.(
      `[voice] 换声混音完成 mode=${full ? 'full' : 'clip'} voice=${activeProfile.id} duration=${workerResult.durationSec || '?'}s timings=${JSON.stringify(workerResult.timings || {})}`,
    );

    const { silk: silkPath } = this.cachePaths(key);
    const encoded = await this.encodeSilkFromWav(mixWav, silkPath, { signal });
    const meta = {
      query,
      title,
      requestedTitle: query,
      artist,
      bvid: candidate.bvid,
      cid: info.cid,
      sourceUrl: info.sourceUrl,
      full: Boolean(full),
      durationSec: Number(workerResult.durationSec) || encoded.durationSec || 0,
      clipStartSec: clipStart,
      clipWindowSec: windowSec,
      vocalStartSec: Number(workerResult.vocalStartSec) || 0,
      silkBytes: encoded.bytes,
      createdAt: new Date(this.now()).toISOString(),
      cacheVersion: this.cacheVersion,
      voiceId: activeProfile.id,
      voiceName: activeProfile.name,
      voiceLabel: activeProfile.label,
      model: activeProfile.modelFile,
    };
    await this.writeCache(key, meta);
    return {
      path: silkPath,
      title,
      requestedTitle: query,
      artist,
      bvid: candidate.bvid,
      cid: info.cid,
      sourceUrl: info.sourceUrl,
      full: Boolean(full),
      durationSec: meta.durationSec,
      clipStartSec: clipStart,
      createdAt: meta.createdAt,
      cached: false,
      voiceId: activeProfile.id,
      voiceName: activeProfile.name,
      voiceLabel: activeProfile.label,
    };
  }

  async generate(query, key, { signal, full = false, profile = null } = {}) {
    const activeProfile = profile || this.getDefaultProfile();
    const results = await this.searchBilibili(query, { signal });
    const candidates = rankBilibiliCandidates(results, query, 5);
    if (candidates.length === 0) {
      throw new VoiceError('NOT_FOUND', `没有找到「${query}」可用的歌曲视频`);
    }
    const workDir = path.join(this.workRoot, `${key}-${this.now()}-${process.pid}`);
    await fsp.mkdir(workDir, { recursive: true });
    let lastError = null;
    try {
      for (const candidate of candidates.slice(0, 3)) {
        try {
          return await this.generateFromCandidate(candidate, query, key, { workDir, signal, full, profile: activeProfile });
        } catch (err) {
          lastError = err;
          if (err?.code === 'ABORT' || err?.code === 'TIMEOUT') throw err;
          const envFailure = ['VOICE_UNAVAILABLE', 'WORKER_FAILED', 'FFMPEG_FAILED', 'ENCODE_FAILED'].includes(err?.code);
          this.logger?.warn?.(
            `[voice] 候选 bvid=${candidate.bvid} 生成失败 code=${err?.code || '?'}：${errorSnippet(err)}`,
          );
          if (envFailure) throw err;
        }
      }
    } finally {
      fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
    }
    if (lastError) throw lastError;
    throw new VoiceError('NOT_FOUND', `没有成功生成「${query}」的歌声`);
  }

  async sing(songQuery, { signal, full = false, voice = null, voiceId = null } = {}) {
    const query = normalizeVoiceQuery(songQuery);
    if (!query) throw new VoiceError('EMPTY', '没有提供歌名');
    const requested = normalizeVoiceId(voice ?? voiceId);
    let profile;
    if (requested) {
      profile = this.resolveProfile(requested);
      if (!profile) {
        throw new VoiceError('VOICE_UNAVAILABLE', `音色「${String(voice ?? voiceId).slice(0, 30)}」还没有安装`);
      }
    } else {
      profile = this.getDefaultProfile();
    }
    this.assertAvailable(profile);
    if (!this.outDir) throw new VoiceError('VOICE_UNAVAILABLE', '没有配置语音缓存目录');
    const isFull = Boolean(full);
    const key = voiceCacheKey(query, isFull ? 'full' : this.maxSeconds, this.cacheVersion, profile.id);
    const withVoice = (result) => ({
      ...result,
      full: isFull,
      voiceId: result.voiceId || profile.id,
      voiceName: result.voiceName || profile.name,
      voiceLabel: result.voiceLabel || profile.label,
    });
    const cached = await this.readCache(key);
    if (cached) {
      this.logger?.info?.(`[voice] 命中缓存 query=${query} mode=${isFull ? 'full' : 'clip'} voice=${profile.id} key=${key}`);
      return withVoice(cached);
    }
    return this.lock.run('voice-generation', async () => {
      const again = await this.readCache(key);
      if (again) return withVoice(again);
      this.logger?.info?.(`[voice] 开始生成翻唱 query=${query} mode=${isFull ? 'full' : 'clip'} voice=${profile.id} key=${key}`);
      const result = await this.generate(query, key, { signal, full: isFull, profile });
      this.logger?.info?.(
        `[voice] 翻唱已生成 query=${query} mode=${isFull ? 'full' : 'clip'} voice=${profile.id} bvid=${result.bvid} duration=${result.durationSec}s cached=${result.cached}`,
      );
      return result;
    });
  }

  stop() {
    this.stopping = true;
    const worker = this.worker;
    if (!worker) return;
    try {
      worker.child.stdin.write(`${JSON.stringify({ action: 'exit', id: 'exit' })}\n`);
    } catch {
      // ignore
    }
    this.killWorker(worker);
  }
}
