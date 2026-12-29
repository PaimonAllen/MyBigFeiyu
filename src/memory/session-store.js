import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ACTIVITY_SCHEMA_VERSION, migrateActivityLevel } from '../activity.js';
import { createEmptyEmojiProfile, normalizeEmojiProfile } from '../emoji-learning.js';

function nowIso() {
  return new Date().toISOString();
}

function freshSession(scope, targetId) {
  const now = nowIso();
  return {
    version: 1,
    scope,
    targetId,
    createdAt: now,
    updatedAt: now,
    summary: '',
    summaryUpdatedAt: null,
    lessons: [],
    speechStyle: '',
    speechStyleUpdatedAt: null,
    personaId: null,
    voiceId: null,
    ttsVoiceId: null,
    emojiProfile: createEmptyEmojiProfile(),
    recentStickers: [],
    activityLevel: null,
    activityVersion: ACTIVITY_SCHEMA_VERSION,
    messages: [],
    lastBotAt: 0,
    lastJudgeAt: 0,
    chimeTimes: [],
    stats: {},
  };
}

function normalizeMessageImages(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const file = typeof item.file === 'string' ? item.file.replace(/\\/g, '/').trim() : '';
    if (!file || file.includes('..') || file.startsWith('/') || !file.startsWith('media/images/')) continue;
    const image = {
      id: typeof item.id === 'string' ? item.id.slice(0, 64) : '',
      file,
      mime: typeof item.mime === 'string' && /^image\//i.test(item.mime) ? item.mime.slice(0, 64) : 'image/jpeg',
      width: Number.isFinite(Number(item.width)) ? Math.max(0, Math.trunc(Number(item.width))) : 0,
      height: Number.isFinite(Number(item.height)) ? Math.max(0, Math.trunc(Number(item.height))) : 0,
      size: Number.isFinite(Number(item.size)) ? Math.max(0, Math.trunc(Number(item.size))) : 0,
    };
    if (!out.some((existing) => existing.file === image.file)) out.push(image);
    if (out.length >= 12) break;
  }
  return out;
}

function normalizeSession(raw, scope, targetId) {
  const base = freshSession(scope, targetId);
  if (!raw || typeof raw !== 'object') return base;
  return {
    ...base,
    ...raw,
    version: 1,
    scope,
    targetId,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : base.createdAt,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    summaryUpdatedAt: typeof raw.summaryUpdatedAt === 'string' ? raw.summaryUpdatedAt : null,
    lessons: Array.isArray(raw.lessons)
      ? raw.lessons
          .filter((item) => typeof item === 'string' && item.trim())
          .map((item) => item.trim())
          .slice(0, 50)
      : [],
    speechStyle: typeof raw.speechStyle === 'string' ? raw.speechStyle : '',
    speechStyleUpdatedAt:
      typeof raw.speechStyleUpdatedAt === 'string' ? raw.speechStyleUpdatedAt : null,
    personaId: typeof raw.personaId === 'string' && raw.personaId.trim() ? raw.personaId.trim() : null,
    voiceId: typeof raw.voiceId === 'string' && raw.voiceId.trim() ? raw.voiceId.trim() : null,
    ttsVoiceId:
      typeof raw.ttsVoiceId === 'string' && raw.ttsVoiceId.trim() ? raw.ttsVoiceId.trim() : null,
    emojiProfile: normalizeEmojiProfile(raw.emojiProfile),
    recentStickers: Array.isArray(raw.recentStickers)
      ? raw.recentStickers.filter((item) => typeof item === 'string' && item.trim()).map((item) => item.trim()).slice(-50)
      : [],
    activityLevel: migrateActivityLevel(raw.activityLevel, raw.activityVersion),
    activityVersion: ACTIVITY_SCHEMA_VERSION,
    messages: Array.isArray(raw.messages)
      ? raw.messages
          .filter(
            (m) =>
              m &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.content === 'string',
          )
          .map((m) => {
            const images = normalizeMessageImages(m.images);
            return {
              role: m.role,
              content: m.content,
              ts: Number.isFinite(m.ts) ? m.ts : 0,
              ...(typeof m.name === 'string' ? { name: m.name } : {}),
              ...(images.length > 0 ? { images } : {}),
            };
          })
      : [],
    lastBotAt: Number.isFinite(raw.lastBotAt) ? raw.lastBotAt : 0,
    lastJudgeAt: Number.isFinite(raw.lastJudgeAt) ? raw.lastJudgeAt : 0,
    chimeTimes: Array.isArray(raw.chimeTimes) ? raw.chimeTimes.filter(Number.isFinite) : [],
    stats: raw.stats && typeof raw.stats === 'object' && !Array.isArray(raw.stats) ? raw.stats : {},
  };
}

/**
 * 会话记忆存储：每个私聊对象 / 每个群各一份 JSON 文件，保存在 data/sessions/ 下。
 * 写入采用「临时文件 + 重命名」的原子替换，避免进程意外中断写坏文件。
 */
export class SessionStore {
  constructor({ dataDir, logger = null } = {}) {
    if (!dataDir) throw new Error('SessionStore 需要 dataDir');
    this.dataDir = dataDir;
    this.dir = path.join(dataDir, 'sessions');
    this.logger = logger;
    this.cache = new Map();
  }

  cacheKey(scope, targetId) {
    return `${scope}:${targetId}`;
  }

  filePath(scope, targetId) {
    const hash = crypto.createHash('sha256').update(String(targetId)).digest('hex').slice(0, 20);
    const safeScope = String(scope).replace(/[^a-z0-9_-]/gi, '_');
    return path.join(this.dir, `${safeScope}_${hash}.json`);
  }

  async load(scope, targetId) {
    const key = this.cacheKey(scope, targetId);
    if (this.cache.has(key)) return this.cache.get(key);
    const file = this.filePath(scope, targetId);
    let session;
    try {
      const text = await fs.promises.readFile(file, 'utf8');
      session = normalizeSession(JSON.parse(text), scope, targetId);
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        this.logger?.warn?.(`[session] 读取会话文件失败，将使用新会话：${path.basename(file)} (${err?.message || err})`);
      }
      session = freshSession(scope, targetId);
    }
    this.cache.set(key, session);
    return session;
  }

  async save(session) {
    if (!session || !session.scope || !session.targetId) throw new Error('无效的会话对象');
    session.updatedAt = nowIso();
    const file = this.filePath(session.scope, session.targetId);
    const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
    await fs.promises.mkdir(this.dir, { recursive: true });
    try {
      await fs.promises.writeFile(tmp, JSON.stringify(session, null, 2), 'utf8');
      await fs.promises.rename(tmp, file);
    } catch (err) {
      await fs.promises.unlink(tmp).catch(() => {});
      throw err;
    }
  }

  // 注意：/reset 只清空对话上下文、摘要、接话节流与统计；lessons（相处经验）、speechStyle（群友口吻画像）、personaId（本群人设覆盖）、voiceId（本群唱歌音色覆盖）、ttsVoiceId（本群 TTS 说话声线覆盖）、emojiProfile（群友 emoji/小黄脸学习记录）与 activityLevel（群活跃度）刻意保留
  async reset(session) {
    session.messages = [];
    session.summary = '';
    session.summaryUpdatedAt = null;
    session.chimeTimes = [];
    session.lastJudgeAt = 0;
    session.recentStickers = [];
    session.stats = {};
    await this.save(session);
    return session;
  }

  /** 仅测试/诊断用：清空内存缓存 */
  clearCache() {
    this.cache.clear();
  }
}
