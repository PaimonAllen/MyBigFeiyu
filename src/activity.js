/**
 * 大肥鱼群聊活跃度六档预设（通过 /频率 指令按群设置，保存在群会话的 activityLevel 字段）。
 * 未设置（activityLevel=null）时跟随 .env 的 QQ_GROUP_CHIME_* 全局配置。
 *
 * 注意：活跃度档位只影响「不 @ 时的自动接话」（maybeChime）；@、叫名字、斜线指令始终不受限制，
 * 也不影响聊天归档（ChatArchive）和每小时记忆分析（MemoryAnalyzer）。
 */
export const ACTIVITY_SCHEMA_VERSION = 2;
/**
 * 自动接话的三重滚动上限：1 小时 / 6 小时 / 24 小时全部同时生效，任意一个达到上限都会暂停自动接话。
 * 例如极低档“1 小时最多 1 次、6 小时最多 4 次、24 小时最多 12 次”：即使每小时只触发 1 次，
 * 6 小时内最多也只会触发 4 次，24 小时内最多 12 次。
 */
export const CHIME_WINDOWS = Object.freeze([
  { key: 'maxPerHour', label: '1 小时', ms: 1 * 3600_000 },
  { key: 'maxPer6Hours', label: '6 小时', ms: 6 * 3600_000 },
  { key: 'maxPer24Hours', label: '24 小时', ms: 24 * 3600_000 },
]);
/** 兼容旧引用：chimeTimes 保留 24 小时窗口内的时间戳 */
export const CHIME_WINDOW_HOURS = 24;
export const CHIME_WINDOW_MS = CHIME_WINDOW_HOURS * 3600_000;

export function countChimesInWindow(times, now, windowMs) {
  if (!Array.isArray(times)) return 0;
  const start = now - windowMs;
  return times.filter((t) => Number.isFinite(t) && t > start && t <= now).length;
}

/** 是否触发任一自动接话上限（1 小时 / 6 小时 / 24 小时同时判断） */
export function isChimeCapped(times, settings, now) {
  if (!settings) return false;
  return CHIME_WINDOWS.some(
    (window) => countChimesInWindow(times, now, window.ms) >= Math.max(0, Number(settings[window.key]) || 0),
  );
}

/** 例如：1 小时最多 1 次、6 小时最多 4 次、24 小时最多 12 次 */
export function formatChimeLimits(settings) {
  return CHIME_WINDOWS.map(
    (window) => `${window.label}最多 ${Math.max(0, Number(settings?.[window.key]) || 0)} 次`,
  ).join('、');
}

export const ACTIVITY_LEVELS = [
  {
    level: 1,
    id: 'quiet',
    name: '安静',
    aliases: ['安静', '静音', '闭嘴', '不接话', '潜行', 'off', 'quiet', 'silent'],
    desc: '只回 @ / 叫名字，不自动接话',
    chimeMode: 'off',
    cooldownSec: 600,
    maxPerHour: 0,
    maxPer6Hours: 0,
    maxPer24Hours: 0,
    judgeIntervalSec: 60,
    minChars: 10,
  },
  {
    level: 2,
    id: 'minimal',
    name: '极低',
    aliases: ['极低', '超低', '更低', '极偶尔', '很少', '最少', '几乎不接话', 'verylow', 'very-low', 'minimal', 'min'],
    desc: '极偶尔接话，几乎隐身（频率约为低档的一半）',
    chimeMode: 'llm',
    cooldownSec: 300,
    maxPerHour: 1,
    maxPer6Hours: 4,
    maxPer24Hours: 12,
    judgeIntervalSec: 40,
    minChars: 4,
  },
  {
    level: 3,
    id: 'low',
    name: '低',
    aliases: ['低', '少', '偶尔', '低调', '安静点', 'low'],
    desc: '偶尔接话，存在感低一点',
    chimeMode: 'llm',
    cooldownSec: 150,
    maxPerHour: 2,
    maxPer6Hours: 8,
    maxPer24Hours: 24,
    judgeIntervalSec: 20,
    minChars: 4,
  },
  {
    level: 4,
    id: 'medium',
    name: '中',
    aliases: ['中', '正常', '普通', '中等', '适中', 'medium', 'normal'],
    desc: '正常活跃，适合日常群聊',
    chimeMode: 'llm',
    cooldownSec: 90,
    maxPerHour: 4,
    maxPer6Hours: 16,
    maxPer24Hours: 48,
    judgeIntervalSec: 12,
    minChars: 3,
  },
  {
    level: 5,
    id: 'high',
    name: '高',
    aliases: ['高', '活跃', '积极', '爱说话', 'high'],
    desc: '经常自然接话，气氛组',
    chimeMode: 'llm',
    cooldownSec: 50,
    maxPerHour: 6,
    maxPer6Hours: 24,
    maxPer24Hours: 72,
    judgeIntervalSec: 6,
    minChars: 2,
  },
  {
    level: 6,
    id: 'max',
    name: '拉满',
    aliases: ['拉满', '最高', '最高档', '满', '话痨', '狂暴', '全开', 'max', 'loud'],
    desc: '话痨模式，频繁接话（注意刷屏）',
    chimeMode: 'llm',
    cooldownSec: 20,
    maxPerHour: 10,
    maxPer6Hours: 40,
    maxPer24Hours: 120,
    judgeIntervalSec: 3,
    minChars: 1,
  },
];

const NUMERIC = {
  1: 1,
  2: 2,
  3: 3,
  4: 4,
  5: 5,
  6: 6,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

/** 解析 /频率 参数：支持 1-6、一-六、档位名与常见别名（如“2档”“极低”“高”“拉满”“话痨”） */
export function parseActivityLevel(input) {
  const raw = String(input ?? '')
    .trim()
    .toLowerCase()
    .replace(/^第\s*/, '')
    .replace(/\s*[档级]$/, '')
    .trim();
  if (!raw) return null;
  if (NUMERIC[raw]) {
    return ACTIVITY_LEVELS.find((item) => item.level === NUMERIC[raw]) || null;
  }
  return (
    ACTIVITY_LEVELS.find(
      (item) =>
        item.id === raw ||
        item.name === raw ||
        item.aliases.some((alias) => String(alias).toLowerCase() === raw),
    ) || null
  );
}

/** 解析“恢复默认/跟随全局”的写法 */
export function isActivityResetInput(input) {
  const raw = String(input ?? '').trim().toLowerCase();
  return ['默认', '恢复', '恢复默认', '全局', '跟随', '跟随全局', '重置', 'default', 'auto', 'reset'].includes(raw);
}

/**
 * 旧版会话（5 档时代，无 activityVersion 字段）迁移到 6 档：
 * 1 安静保持 1；旧 2 低→新 3 低、旧 3 中→新 4 中、旧 4 高→新 5 高、旧 5 拉满→新 6 拉满，保持原来的实际活跃度不变。
 */
export function migrateActivityLevel(level, version) {
  if (!Number.isInteger(level)) return null;
  if (version === ACTIVITY_SCHEMA_VERSION) {
    return level >= 1 && level <= ACTIVITY_LEVELS.length ? level : null;
  }
  if (level === 1) return 1;
  if (level >= 2 && level <= 5) return level + 1;
  return null;
}

/** 计算当前会话实际生效的自动接话参数（会话活跃度覆盖全局 .env 配置） */
export function getChimeSettings(config, session) {
  const base = config?.qq || {};
  const level =
    session && Number.isInteger(session.activityLevel)
      ? ACTIVITY_LEVELS.find((item) => item.level === session.activityLevel)
      : null;
  if (!level) {
    return {
      mode: base.chimeMode || 'off',
      probability: base.chimeProbability ?? 0.12,
      cooldownSec: base.chimeCooldownSec ?? 50,
      maxPerHour: base.chimeMaxPerHour ?? 3,
      maxPer6Hours: base.chimeMaxPer6Hours ?? 12,
      maxPer24Hours: base.chimeMaxPer24Hours ?? 36,
      minChars: base.chimeMinChars ?? 2,
      judgeIntervalSec: base.chimeJudgeIntervalSec ?? 8,
      level: null,
      name: '',
    };
  }
  return {
    mode: level.chimeMode,
    probability: base.chimeProbability ?? 0.12,
    cooldownSec: level.cooldownSec,
    maxPerHour: level.maxPerHour,
    maxPer6Hours: level.maxPer6Hours,
    maxPer24Hours: level.maxPer24Hours,
    minChars: level.minChars,
    judgeIntervalSec: level.judgeIntervalSec,
    level: level.level,
    name: level.name,
  };
}
