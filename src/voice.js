import { createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline';
import { encode as encodeSilk } from 'silk-wasm';
import { KeyedLock } from './util/keyed-lock.js';
import { redactSensitiveText } from './util/user-error.js';
import { discoverVoiceProfiles, matchVoiceProfile, normalizeVoiceId, voiceProfileCacheKey } from './voice-profiles.js';

const BILIBILI_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

export const BILIBILI_HEADERS = Object.freeze({
  'User-Agent': BILIBILI_UA,
  Referer: 'https://www.bilibili.com/',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'zh-CN,zh;q=0.9',
});

const NETEASE_HEADERS = Object.freeze({
  'User-Agent': BILIBILI_UA,
  Referer: 'https://music.163.com/',
  Origin: 'https://music.163.com',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'zh-CN,zh;q=0.9',
});
const NETEASE_SEARCH_URL = 'https://music.163.com/api/search/get/web';
const NETEASE_AUDIO_URL = 'https://music.163.com/song/media/outer/url';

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

// 硬屏蔽：无论用户点名什么版本都不适合当翻唱源（伴奏/教学/片段/谱子/乐器演奏/纯音乐等）
const HARD_BLOCKED_TITLE_RE =
  /(伴奏|纯音乐|instrumental|karaoke|\bktv\b|消音|去人声|教学|教程|简谱|五线谱|乐谱|吉他谱|钢琴谱|琴谱|鼓谱|叠谱|指弹|弹唱|铃声|片段|试听|短版|倍速|变速|0\.8x|1\.2x|\d\.\d+x|串烧|合集|循环|一小时|1小时|助眠|白噪音|reaction|解说|分析|乐评|鉴赏|编舞|翻跳|翻奏|演奏|synthesizer|vocaloid|utau|八音盒|music box|直播|录播)/i;

// 版本/翻唱类标题：普通点歌时默认降级；用户点名版本（如「司凤版 / 大鲸鱼版 / AI翻唱 / 翻唱」）且命中时放行并优先
const VERSION_BLOCKED_TITLE_RE =
  /(翻唱|翻自|cover|鬼畜|恶搞|音mad|音MAD|加速版|减速版|降调|升调|remix|dj版|\bdj\b|ai翻唱|ai cover|ai singing|大鲸鱼|大肥鱼版|司凤|虚拟歌手|男声版|女声版|男版|女版|男生版|女生版|现场版|live版|\blive\b|演唱会|音乐节|清唱|哼唱)/i;

// 用户在歌名里显式点名“版本/翻唱/具体梗版本”的标记（司风/司凤等同音错字都算版本意图）
const VERSION_QUERY_MARKER_RE =
  /(版|翻唱|翻自|cover|ai翻唱|ai cover|ai singing|大鲸鱼|大肥鱼|司凤|司风|活凤|live|现场|清唱|dj|remix|鬼畜|恶搞|音mad)/i;

const VERSION_TITLE_MARKER_RE =
  /(版|翻唱|翻自|cover|ai翻唱|aicover|aisinging|大鲸鱼|大肥鱼|司凤|司风|活凤|live|现场|清唱|dj|remix|鬼畜|恶搞|音mad)/i;

// B 站分区：音乐相关分区可提高候选可信度；非音乐分区（游戏/日常/影视杂谈/reaction 等）降权且不作为首选音源
const MUSIC_TYPE_IDS = new Set([3, 24, 28, 29, 30, 31, 59, 130, 193, 243, 266, 267]);
const MUSIC_TYPE_NAME_RE = /(音乐|翻唱|演奏|MV|MAD|AMV|VOCALOID|UTAU|电台|乐评盘点|原创音乐|音乐现场|粉丝饭拍)/i;

function compactMatchText(value) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function splitQueryTokens(query) {
  return normalizeVoiceQuery(query)
    .split(/[\s,，、/|()（）【】\[\]《》「」"'“”‘’]+/)
    .map(compactMatchText)
    .filter(Boolean);
}

function uniqueChars(text) {
  return [...new Set([...text])];
}

/** B 站热门版本常带空格/括号/同音错字（司风版 vs 司凤版）：按字符+相邻二元组覆盖度做模糊匹配 */
function fuzzyTokenCoverage(token, haystack) {
  if (!token || !haystack) return 0;
  if (haystack.includes(token)) return 1;
  if (token.length < 2) return 0;
  const chars = uniqueChars(token);
  const matchedChars = chars.filter((ch) => haystack.includes(ch)).length;
  const charCoverage = chars.length > 0 ? matchedChars / chars.length : 0;
  const bigrams = [];
  for (let i = 0; i < token.length - 1; i += 1) bigrams.push(token.slice(i, i + 2));
  const matchedBigrams = bigrams.filter((gram) => haystack.includes(gram)).length;
  const bigramCoverage = bigrams.length > 0 ? matchedBigrams / bigrams.length : 0;
  return charCoverage * 0.6 + bigramCoverage * 0.4;
}

function extractVersionHints(tokens, query) {
  const hints = [];
  for (const token of tokens) {
    if (token.length < 2) continue;
    if (!VERSION_QUERY_MARKER_RE.test(token)) continue;
    if (token === '版本') continue;
    hints.push(token);
  }
  if (hints.length === 0) {
    const compactQuery = compactMatchText(query);
    if (compactQuery.length >= 2 && /版$/.test(compactQuery)) hints.push(compactQuery);
  }
  return [...new Set(hints)];
}

function titleVersionMatch(titleCompact, hints) {
  if (hints.length === 0) return 0;
  if (!VERSION_TITLE_MARKER_RE.test(titleCompact)) return 0;
  let total = 0;
  for (const hint of hints) {
    if (titleCompact.includes(hint)) {
      total += 1;
      continue;
    }
    const chars = uniqueChars(hint);
    const matched = chars.filter((ch) => titleCompact.includes(ch)).length;
    total += chars.length > 0 ? matched / chars.length : 0;
  }
  return total / hints.length;
}

function basicScoreCandidate(item, queryInfo, index) {
  const title = cleanBilibiliTitle(item.title);
  const author = String(item.author || '').trim();
  const titleCompact = compactMatchText(title);
  const authorCompact = compactMatchText(author);
  const haystack = `${titleCompact}|${authorCompact}`;
  const { tokens = [], compact: compactQuery = '', hints = [] } = queryInfo || {};
  const duration = parseBilibiliDuration(item.duration);
  const play = Number(item.play) || 0;
  let score = 0;
  let exactHits = 0;
  let partialHits = 0;
  let authorHits = 0;
  for (const token of tokens) {
    if (titleCompact.includes(token)) {
      exactHits += 1;
      score += 28;
      continue;
    }
    if (authorCompact.includes(token)) {
      exactHits += 1;
      authorHits += 1;
      score += 28;
      continue;
    }
    const coverage = fuzzyTokenCoverage(token, haystack);
    if (coverage >= 0.35) {
      partialHits += coverage;
      score += Math.round(coverage * 26);
    }
  }
  if (tokens.length > 0) {
    if (exactHits === 0 && partialHits < 0.35) score -= 300;
    if (exactHits === tokens.length) score += 45;
    if (authorHits > 0) score += Math.min(20, authorHits * 10);
  }
  if (compactQuery && haystack.includes(compactQuery)) score += 70;

  const hasTypeInfo =
    Boolean(String(item.typename || '').trim()) ||
    (item.typeid !== undefined &&
      item.typeid !== null &&
      String(item.typeid).trim() !== '' &&
      Number.isFinite(Number(item.typeid)));
  const typeid = Number(item.typeid);
  const typename = String(item.typename || '').trim();
  const musicType = !hasTypeInfo || MUSIC_TYPE_NAME_RE.test(typename) || MUSIC_TYPE_IDS.has(typeid);
  if (hasTypeInfo) score += musicType ? 20 : -80;

  const hardBlocked = HARD_BLOCKED_TITLE_RE.test(title);
  const versionBlocked = VERSION_BLOCKED_TITLE_RE.test(title);
  const versionMatch = titleVersionMatch(titleCompact, hints);
  // 用户点名版本且标题命中（含司风→司凤这种同音近似）；或上传者本身就是点名的歌手/UP（如 hanser 原唱自己的「中文翻唱」）
  const allowVersion =
    versionBlocked &&
    !hardBlocked &&
    (versionMatch >= 0.5 || (authorHits > 0 && /(翻唱|翻自|cover)/i.test(title)));
  const blocked = hardBlocked || (versionBlocked && !allowVersion);
  if (versionMatch > 0) score += Math.round(versionMatch * 70);
  const confident = !blocked && musicType && (exactHits > 0 || partialHits >= 0.5 || authorHits > 0);

  if (duration >= 120 && duration <= 330) score += 35;
  else if (duration >= 70 && duration <= 420) score += 18;
  if (duration < 45) score -= 160;
  if (duration > 600) score -= 100;
  score += Math.min(75, Math.log10(play + 1) * 10);
  if (/无损|hi-?res|高音质|高保真|官方|动态歌词|lyrics|纯享/i.test(title)) score += 15;
  else if (hints.length === 0 && /原版|完整版|mv/i.test(title)) score += 15;
  if (/直播|录播/i.test(title)) score -= 80;
  if (blocked) score -= 600;
  score -= index * 0.05;
  return { score, duration, title, blocked, confident, musicType };
}

/**
 * 对 B 站视频搜索结果排序：
 * - 普通点歌（如「雨爱 杨丞琳」）优先原曲/高音质/完整版，排掉伴奏、翻唱、切片等；
 * - 点名版本（如「雨爱司风版 / 雨爱 司凤版 / 大鲸鱼版 / AI翻唱」）时放行并优先命中的热门版本（支持同音错字/无空格/括号）；
 * - 把 UP 主名字也纳入匹配（如「室内系的TrackMaker hanser」命中 hanser 原唱视频）。
 */
export function rankBilibiliCandidates(results, query, limit = 6) {
  if (!Array.isArray(results)) return [];
  const tokens = splitQueryTokens(query);
  const compact = compactMatchText(query);
  const hints = extractVersionHints(tokens, query);
  const queryInfo = { tokens, compact, hints };
  const seen = new Set();
  const scored = [];
  results.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    if (item.type && item.type !== 'video') return;
    const bvid = String(item.bvid || '').trim();
    if (!/^BV[0-9A-Za-z]+$/.test(bvid) || seen.has(bvid)) return;
    const meta = basicScoreCandidate(item, queryInfo, index);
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
      source: 'bilibili',
      blocked: meta.blocked,
      confident: meta.confident,
      musicType: meta.musicType,
      score: meta.score,
    });
  });
  if (scored.length === 0) return [];
  const byScore = (a, b) => b.score - a.score;
  const preferred = scored
    .filter((item) => !item.blocked)
    .sort((a, b) => Number(b.confident) - Number(a.confident) || byScore(a, b));
  const fallback = scored.filter((item) => item.blocked).sort(byScore);
  return [...preferred, ...fallback].slice(0, limit);
}

function normalizeNetEaseSong(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = raw.id ?? raw.songId;
  if (id === undefined || id === null || String(id).trim() === '') return null;
  const title = cleanBilibiliTitle(raw.name || raw.title || '');
  if (!title) return null;
  const rawArtists = Array.isArray(raw.artists) ? raw.artists : Array.isArray(raw.ar) ? raw.ar : [];
  const artists = rawArtists.map((item) => String(item?.name || item || '').trim()).filter(Boolean);
  const artist = artists.join(' / ');
  const album = cleanBilibiliTitle(raw.album?.name || raw.al?.name || raw.album || '');
  const durationMs = Number(raw.duration ?? raw.dt ?? 0);
  const durationSec = durationMs > 0 ? Math.round(durationMs / 1000) : 0;
  const feeRaw = raw.fee ?? raw.privilege?.fee;
  const fee = feeRaw === undefined || feeRaw === null ? 0 : Number(feeRaw);
  const stRaw = raw.privilege?.st ?? raw.st;
  const st = stRaw === undefined || stRaw === null ? null : Number(stRaw);
  return {
    source: 'netease',
    id: String(id),
    title,
    artist,
    artists,
    album,
    durationSec,
    duration: durationSec,
    fee,
    st,
  };
}

/**
 * 网易云曲库搜索排序：
 * - 保持网易云 API 自身的相关度顺序（API 对中文/日文译名/角色专辑通常比本地字面匹配更准）；
 * - 过滤 VIP/付费不可直出、伴奏/纯音乐/片段等不适合翻唱的条目，以及未点名却带翻唱/鬼畜标签的版本；
 * - 优先时长完整、歌名/歌手/专辑命中查询词的条目。
 */
export function rankNetEaseCandidates(rawSongs, query, limit = 5) {
  if (!Array.isArray(rawSongs)) return [];
  const tokens = splitQueryTokens(query);
  const compactQueryText = compactMatchText(query);
  const hints = extractVersionHints(tokens, query);
  const seen = new Set();
  const scored = [];
  rawSongs.forEach((raw, index) => {
    const song = normalizeNetEaseSong(raw);
    if (!song || seen.has(song.id)) return;
    if (song.durationSec > 0 && (song.durationSec < 30 || song.durationSec > 1200)) return;
    // 网易云 fee: 0/8 通常可匿名播放；1（VIP）/4（付费专辑）及 st<0 会跳到 404
    if (song.fee === 1 || song.fee === 4 || (song.st !== null && song.st < 0)) return;
    const titleWithAlbum = `${song.title} ${song.album}`;
    if (HARD_BLOCKED_TITLE_RE.test(titleWithAlbum)) return;
    const titleCompact = compactMatchText(song.title);
    const artistCompact = compactMatchText(song.artist);
    const albumCompact = compactMatchText(song.album);
    const haystack = `${titleCompact}|${artistCompact}|${albumCompact}`;
    const versionBlocked = VERSION_BLOCKED_TITLE_RE.test(titleWithAlbum);
    const versionMatch = titleVersionMatch(titleCompact, hints);
    if (versionBlocked && !(hints.length > 0 && versionMatch >= 0.5)) return;
    let score = Math.max(10, 120 - index * 6);
    let matchScore = 0;
    for (const token of tokens) {
      if (haystack.includes(token)) {
        matchScore += 18;
      } else {
        const coverage = fuzzyTokenCoverage(token, haystack);
        if (coverage >= 0.4) matchScore += Math.round(coverage * 14);
      }
    }
    score += matchScore;
    if (compactQueryText && haystack.includes(compactQueryText)) score += 30;
    if (versionMatch > 0) score += Math.round(versionMatch * 50);
    if (song.durationSec >= 70 && song.durationSec <= 420) score += 15;
    else if (song.durationSec < 45) score -= 20;
    if (song.fee === 0) score += 3;
    seen.add(song.id);
    scored.push({ ...song, score, index });
  });
  return scored
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, limit)
    .map(({ index: _index, ...song }) => song);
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
  return redactSensitiveText(String(err?.message || err || 'unknown error')).slice(0, 300);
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
    sovitsRoot = null,
    defaultVoice = 'hanser',
    device = 'cuda:0',
    modelVersion = 'v2',
    maxSeconds = 45,
    timeoutMs = 240_000,
    fullTimeoutMs = 420_000,
    ffmpegPath = 'ffmpeg',
    fetchImpl = globalThis.fetch,
    cacheVersion = 'v2',
    scheduler = null,
    now = () => Date.now(),
  } = {}) {
    this.logger = logger;
    this.scheduler = scheduler;
    this.outDir = outDir;
    this.cacheDir = path.join(outDir, 'cache');
    this.workRoot = path.join(outDir, 'work');
    this.pythonPath = pythonPath;
    this.workerScript = workerScript;
    this.modelPath = modelPath;
    this.indexPath = indexPath;
    this.modelsDir = modelsDir ? path.resolve(modelsDir) : null;
    this.sovitsRoot = sovitsRoot ? path.resolve(sovitsRoot) : null;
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
    this.retryDelayMs = 1200;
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
    if (resolved?.backend === 'sovits') {
      if (!resolved.configPath || !fs.existsSync(resolved.configPath)) missing.push('So-VITS 配置(config.json)');
      if (
        Number(resolved.sovits?.clusterInferRatio ?? 0) > 0 &&
        (!resolved.clusterPath || !fs.existsSync(resolved.clusterPath))
      ) {
        missing.push('So-VITS 聚类模型(kmeans*.pt)');
      }
      if (!this.sovitsRoot || !fs.existsSync(path.join(this.sovitsRoot, 'inference', 'infer_tool.py'))) {
        missing.push('So-VITS 运行环境');
      }
    }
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
        source: typeof info.source === 'string' ? info.source : 'bilibili',
        neteaseId: typeof info.neteaseId === 'string' ? info.neteaseId : '',
        album: typeof info.album === 'string' ? info.album : '',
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

  /** 网易云曲库搜索（第二优先级音源）：只返回原始歌曲条目，过滤/排序由 rankNetEaseCandidates 处理 */
  async searchNetEase(query, { signal } = {}) {
    const params = new URLSearchParams({ s: query, type: '1', limit: '10', offset: '0' });
    let response;
    try {
      response = await this.fetchImpl(NETEASE_SEARCH_URL, {
        method: 'POST',
        headers: {
          ...NETEASE_HEADERS,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
        signal: withTimeoutSignal(signal, SEARCH_TIMEOUT_MS),
      });
    } catch (err) {
      if (signal?.aborted) throw new VoiceError('ABORT', '已取消');
      throw new VoiceError('NETEASE_SEARCH', `网易云搜索失败：${errorSnippet(err)}`);
    }
    if (!response?.ok) throw new VoiceError('NETEASE_SEARCH', `网易云搜索返回 HTTP ${response?.status ?? '?'}`);
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new VoiceError('NETEASE_SEARCH', '网易云搜索返回非 JSON');
    }
    if (payload?.code !== 200) {
      throw new VoiceError('NETEASE_SEARCH', `网易云搜索失败 code=${payload?.code ?? '?'}`);
    }
    return Array.isArray(payload?.result?.songs) ? payload.result.songs : [];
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

  /** 下载网易云外链音频到本地（匿名可播的 0/8 fee 曲目；VIP 会跳到 404 页面，校验后抛错换下一首） */
  async downloadNetEaseSong(song, destPath, { signal } = {}) {
    const url = `${NETEASE_AUDIO_URL}?id=${encodeURIComponent(song.id)}.mp3`;
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await this.fetchImpl(url, {
          redirect: 'follow',
          headers: { ...NETEASE_HEADERS, Accept: '*/*' },
          signal: withTimeoutSignal(signal, DOWNLOAD_TIMEOUT_MS),
        });
        if (!response?.ok) throw new Error(`HTTP ${response?.status ?? '?'}`);
        const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase();
        const declared = Number(response.headers?.get?.('content-length') || 0);
        if (declared > MAX_SOURCE_BYTES) {
          throw new VoiceError('NETEASE_DOWNLOAD', `网易云音频文件过大（${Math.round(declared / 1048576)}MB）`);
        }
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length === 0) throw new Error('下载到的音频为空');
        if (buffer.length > MAX_SOURCE_BYTES) {
          throw new VoiceError('NETEASE_DOWNLOAD', `网易云音频文件过大（${Math.round(buffer.length / 1048576)}MB）`);
        }
        const headText = buffer.subarray(0, 128).toString('utf8').toLowerCase();
        if (/text\/html/i.test(contentType) || headText.includes('<!doctype html') || headText.includes('<html')) {
          throw new Error('网易云返回了不可播放页面（可能需要 VIP 或无版权）');
        }
        const looksMp3 =
          (buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) ||
          (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) ||
          /audio\/|application\/octet-stream|mpeg/i.test(contentType);
        if (!looksMp3) throw new Error(`返回内容不是音频（content-type=${contentType || '?'}）`);
        await fsp.writeFile(destPath, buffer);
        return buffer.length;
      } catch (err) {
        if (err instanceof VoiceError && err.code === 'NETEASE_DOWNLOAD') throw err;
        lastError = err;
        if (signal?.aborted) throw new VoiceError('ABORT', '已取消');
        if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 400 * (attempt + 1)));
      }
    }
    throw new VoiceError('NETEASE_DOWNLOAD', `下载网易云音频失败：${errorSnippet(lastError)}`);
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

  buildWorkerArgs(profile) {
    const rvc = profile.rvc || {};
    const sovits = profile.sovits || {};
    const isSovits = profile.backend === 'sovits';
    const args = [
      '-u',
      this.workerScript,
      '--backend',
      isSovits ? 'sovits' : 'rvc',
      '--model-path',
      profile.modelPath,
      '--index-path',
      profile.indexPath || '',
      '--device',
      this.device,
      '--version',
      this.modelVersion,
    ];
    if (isSovits) {
      args.push(
        '--config-path',
        profile.configPath || '',
        '--cluster-path',
        profile.clusterPath || '',
        '--sovits-root',
        this.sovitsRoot || '',
        '--f0-predictor',
        String(sovits.f0Predictor || 'rmvpe'),
        '--cluster-infer-ratio',
        String(sovits.clusterInferRatio ?? 0.3),
        '--noice-scale',
        String(sovits.noiceScale ?? 0.4),
        '--f0-up-key',
        String(sovits.f0UpKey ?? 0),
        '--pad-seconds',
        String(sovits.padSeconds ?? 0.5),
        '--slice-db',
        String(sovits.sliceDb ?? -40),
        '--clip-seconds',
        String(sovits.clipSeconds ?? 20),
      );
      if (sovits.autoPredictF0) args.push('--auto-predict-f0');
    } else {
      args.push(
        '--f0-method',
        String(rvc.f0Method || 'rmvpe'),
        '--index-rate',
        String(rvc.indexRate ?? 0.3),
        '--filter-radius',
        String(rvc.filterRadius ?? 3),
        '--rms-mix-rate',
        String(rvc.rmsMixRate ?? 1.0),
        '--protect',
        String(rvc.protect ?? 0.33),
        '--f0-up-key',
        String(rvc.f0UpKey ?? 0),
      );
    }
    return args;
  }

  spawnWorker(profile) {
    const child = spawn(
      this.pythonPath,
      this.buildWorkerArgs(profile),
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
        const safeError = redactSensitiveText(message.error || 'unknown');
        const err = new VoiceError('WORKER_FAILED', `歌声合成进程启动失败：${safeError}`);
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
        const safeError = redactSensitiveText(message.error || 'unknown');
        job.reject(
          new VoiceError('WORKER_FAILED', `歌声合成失败：${safeError}`, {
            workerTraceback: redactSensitiveText(message.traceback || ''),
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
      return [...new Set(lines)]
        .slice(-2)
        .map((line) => redactSensitiveText(line).slice(0, 240))
        .join(' | ');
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

  /**
   * 歌声合成工作进程异常时重启 worker 并重试一次；覆盖偶发 RVC 换声失败/WORKER 崩溃。
   * 其它错误（超时、取消、环境缺失）不重试。
   */
  async runSynthJobWithRetry(job, { signal = null, profile = null } = {}) {
    const activeProfile = profile || this.getDefaultProfile();
    const runOnce = () => this.runPythonJob(job, { signal, profile: activeProfile });
    try {
      return await runOnce();
    } catch (err) {
      const message = String(err?.message || '');
      const retryable =
        err?.code === 'WORKER_FAILED' &&
        !signal?.aborted &&
        /歌声合成失败|工作进程已退出|进程已退出|RVC 换声失败|Unable to allocate|out of memory|bad allocation|access violation/i.test(
          message,
        );
      if (!retryable) throw err;
      this.logger?.warn?.(
        `[voice] 演唱工作进程异常（${errorSnippet(err)}），重启后重试一次 voice=${activeProfile.id}`,
      );
      this.killWorker();
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, Number(this.retryDelayMs) || 0)));
      if (signal?.aborted) throw new VoiceError('ABORT', '已取消');
      return await runOnce();
    }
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
    const workerResult = await this.runSynthJobWithRetry(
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
      source: 'bilibili',
      neteaseId: '',
      album: '',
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
      source: 'bilibili',
      neteaseId: '',
      album: '',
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

  async generateFromNetEase(song, query, key, { workDir, signal, full = false, profile = null } = {}) {
    const activeProfile = profile || this.getDefaultProfile();
    const title = song.title || query;
    const artist = song.artist || '';
    const duration = Number(song.durationSec) || 0;
    this.logger?.info?.(
      `[voice] 选中网易云曲库 id=${song.id} duration=${duration}s mode=${full ? 'full' : 'clip'} voice=${activeProfile.id} title=${title.slice(0, 60)} artist=${artist.slice(0, 40)}`,
    );
    const sourcePath = path.join(workDir, `netease-${song.id}.mp3`);
    const bytes = await this.downloadNetEaseSong(song, sourcePath, { signal });
    this.logger?.info?.(`[voice] 已下载网易云音频 ${(bytes / 1024 / 1024).toFixed(2)}MB id=${song.id}`);

    const windowSec = full
      ? 0
      : Math.max(this.maxSeconds, Math.min(this.maxSeconds + 10, duration > 0 ? duration : this.maxSeconds + 10));
    const clipStart = full ? 0 : chooseClipStart(duration, windowSec);
    const candidateWav = path.join(workDir, 'candidate.wav');
    await this.prepareAudio(sourcePath, candidateWav, clipStart, windowSec, { signal });

    const mixWav = path.join(workDir, 'mix.wav');
    const workerResult = await this.runSynthJobWithRetry(
      { inputPath: candidateWav, outputPath: mixWav, maxSeconds: this.maxSeconds, full: Boolean(full) },
      { signal, profile: activeProfile },
    );
    if (!workerResult?.ok) throw new VoiceError('WORKER_FAILED', '歌声合成工作进程未返回成功结果');
    this.logger?.info?.(
      `[voice] 换声混音完成 mode=${full ? 'full' : 'clip'} voice=${activeProfile.id} duration=${workerResult.durationSec || '?'}s timings=${JSON.stringify(workerResult.timings || {})}`,
    );

    const { silk: silkPath } = this.cachePaths(key);
    const encoded = await this.encodeSilkFromWav(mixWav, silkPath, { signal });
    const sourceUrl = `https://music.163.com/song?id=${song.id}`;
    const meta = {
      query,
      title,
      requestedTitle: query,
      artist,
      source: 'netease',
      neteaseId: song.id,
      album: song.album || '',
      bvid: '',
      cid: 0,
      sourceUrl,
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
      source: 'netease',
      neteaseId: song.id,
      album: song.album || '',
      sourceUrl,
      bvid: '',
      cid: 0,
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
    const workDir = path.join(this.workRoot, `${key}-${this.now()}-${process.pid}`);
    await fsp.mkdir(workDir, { recursive: true });
    const envFailureCodes = ['VOICE_UNAVAILABLE', 'WORKER_FAILED', 'FFMPEG_FAILED', 'ENCODE_FAILED'];
    let lastError = null;
    try {
      // 1) B 站优先：流行曲/二创版本（如「雨爱司风版」）只看可信的音乐分区候选
      let biliCandidates = [];
      try {
        const results = await this.searchBilibili(query, { signal });
        const ranked = rankBilibiliCandidates(results, query, 6);
        biliCandidates = ranked.filter((candidate) => candidate.confident && !candidate.blocked).slice(0, 3);
        if (ranked.length > 0 && biliCandidates.length === 0) {
          this.logger?.info?.('[voice] B 站结果里没有可信的音乐候选（可能只是影视/杂谈/无关视频），改查网易云曲库');
        }
      } catch (err) {
        if (err?.code === 'ABORT' || signal?.aborted) throw err || new VoiceError('ABORT', '已取消');
        lastError = err;
        this.logger?.warn?.(`[voice] B 站搜索失败，改查网易云曲库：${errorSnippet(err)}`);
      }
      for (const candidate of biliCandidates) {
        try {
          return await this.generateFromCandidate(candidate, query, key, { workDir, signal, full, profile: activeProfile });
        } catch (err) {
          lastError = err;
          if (err?.code === 'ABORT' || err?.code === 'TIMEOUT') throw err;
          this.logger?.warn?.(
            `[voice] B 站候选 bvid=${candidate.bvid} 生成失败 code=${err?.code || '?'}：${errorSnippet(err)}`,
          );
          if (envFailureCodes.includes(err?.code)) throw err;
        }
      }

      // 2) 网易云曲库兜底：B 站没有可信候选或全部失败时，用官方/翻唱曲库搜歌
      let neteaseCandidates = [];
      try {
        const rawSongs = await this.searchNetEase(query, { signal });
        neteaseCandidates = rankNetEaseCandidates(rawSongs, query, 4);
        if (neteaseCandidates.length > 0) {
          this.logger?.info?.(
            `[voice] 网易云曲库命中 ${neteaseCandidates.length} 首候选，优先 id=${neteaseCandidates[0].id} title=${neteaseCandidates[0].title.slice(0, 40)} artist=${(neteaseCandidates[0].artist || '').slice(0, 30)}`,
          );
        }
      } catch (err) {
        if (err?.code === 'ABORT' || signal?.aborted) throw err || new VoiceError('ABORT', '已取消');
        this.logger?.warn?.(`[voice] 网易云搜索失败：${errorSnippet(err)}`);
        if (!lastError) lastError = err;
      }
      for (const song of neteaseCandidates.slice(0, 3)) {
        try {
          return await this.generateFromNetEase(song, query, key, { workDir, signal, full, profile: activeProfile });
        } catch (err) {
          lastError = err;
          if (err?.code === 'ABORT' || err?.code === 'TIMEOUT') throw err;
          this.logger?.warn?.(
            `[voice] 网易云候选 id=${song.id} 生成失败 code=${err?.code || '?'}：${errorSnippet(err)}`,
          );
          if (envFailureCodes.includes(err?.code)) throw err;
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
    const key = voiceCacheKey(query, isFull ? 'full' : this.maxSeconds, this.cacheVersion, voiceProfileCacheKey(profile));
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
      const runGenerate = () => this.generate(query, key, { signal, full: isFull, profile });
      const useScheduler =
        this.scheduler &&
        typeof this.scheduler.submit === 'function' &&
        (typeof this.scheduler.hasCapability !== 'function' || this.scheduler.hasCapability('voice'));
      const result = useScheduler
        ? await this.scheduler.submit('voice', () => runGenerate(), {
            label: `voice:${query}`,
            priority: 1,
          })
        : await runGenerate();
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
