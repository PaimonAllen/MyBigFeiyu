/**
 * 大肥鱼群聊活跃度五档预设（通过 /频率 指令按群设置，保存在群会话的 activityLevel 字段）。
 * 未设置（activityLevel=null）时跟随 .env 的 QQ_GROUP_CHIME_* 全局配置。
 *
 * 注意：活跃度档位只影响「不 @ 时的自动接话」（maybeChime）；@、叫名字、斜线指令始终不受限制，
 * 也不影响聊天归档（ChatArchive）和每小时记忆分析（MemoryAnalyzer）。
 */
export const ACTIVITY_LEVELS = [
  {
    level: 1,
    id: 'quiet',
    name: '安静',
    aliases: ['安静', '静音', '闭嘴', '不接话', '潜行', 'off', 'quiet', 'silent'],
    desc: '只回 @ / 叫名字，不自动接话',
    chimeMode: 'off',
    cooldownSec: 60,
    maxPerHour: 0,
    judgeIntervalSec: 60,
    minChars: 10,
  },
  {
    level: 2,
    id: 'low',
    name: '低',
    aliases: ['低', '少', '偶尔', '低调', '安静点', 'low'],
    desc: '偶尔接话，存在感低一点',
    chimeMode: 'llm',
    cooldownSec: 45,
    maxPerHour: 8,
    judgeIntervalSec: 20,
    minChars: 4,
  },
  {
    level: 3,
    id: 'medium',
    name: '中',
    aliases: ['中', '正常', '普通', '中等', '适中', 'medium', 'normal'],
    desc: '正常活跃，适合日常群聊',
    chimeMode: 'llm',
    cooldownSec: 25,
    maxPerHour: 15,
    judgeIntervalSec: 12,
    minChars: 3,
  },
  {
    level: 4,
    id: 'high',
    name: '高',
    aliases: ['高', '活跃', '积极', '爱说话', 'high'],
    desc: '经常自然接话，气氛组',
    chimeMode: 'llm',
    cooldownSec: 15,
    maxPerHour: 25,
    judgeIntervalSec: 6,
    minChars: 2,
  },
  {
    level: 5,
    id: 'max',
    name: '拉满',
    aliases: ['拉满', '最高', '最高档', '满', '话痨', '狂暴', '全开', 'max', 'loud'],
    desc: '话痨模式，频繁接话（注意刷屏）',
    chimeMode: 'llm',
    cooldownSec: 6,
    maxPerHour: 50,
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
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
};

/** 解析 /频率 参数：支持 1-5、一-五、档位名与常见别名（如“4档”“高”“拉满”“话痨”） */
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
      cooldownSec: base.chimeCooldownSec ?? 30,
      maxPerHour: base.chimeMaxPerHour ?? 12,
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
    minChars: level.minChars,
    judgeIntervalSec: level.judgeIntervalSec,
    level: level.level,
    name: level.name,
  };
}
