import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVITY_LEVELS,
  ACTIVITY_SCHEMA_VERSION,
  CHIME_WINDOWS,
  countChimesInWindow,
  formatChimeLimits,
  getChimeSettings,
  isActivityResetInput,
  isChimeCapped,
  migrateActivityLevel,
  parseActivityLevel,
} from '../src/activity.js';

test('活跃度六档预设参数齐全且逐档递增；极低档为 1小时1次/6小时4次/24小时12次', () => {
  assert.equal(ACTIVITY_LEVELS.length, 6);
  assert.deepEqual(
    ACTIVITY_LEVELS.map((l) => l.level),
    [1, 2, 3, 4, 5, 6],
  );
  assert.deepEqual(
    ACTIVITY_LEVELS.map((l) => l.name),
    ['安静', '极低', '低', '中', '高', '拉满'],
  );
  assert.equal(ACTIVITY_LEVELS[0].chimeMode, 'off');
  assert.deepEqual(
    CHIME_WINDOWS.map((w) => [w.key, w.label, w.ms]),
    [
      ['maxPerHour', '1 小时', 3600_000],
      ['maxPer6Hours', '6 小时', 6 * 3600_000],
      ['maxPer24Hours', '24 小时', 24 * 3600_000],
    ],
  );
  for (let i = 1; i < ACTIVITY_LEVELS.length; i += 1) {
    assert.equal(ACTIVITY_LEVELS[i].chimeMode, 'llm');
    assert.ok(ACTIVITY_LEVELS[i].cooldownSec < ACTIVITY_LEVELS[i - 1].cooldownSec);
    assert.ok(ACTIVITY_LEVELS[i].maxPerHour > ACTIVITY_LEVELS[i - 1].maxPerHour);
    assert.ok(ACTIVITY_LEVELS[i].maxPer6Hours > ACTIVITY_LEVELS[i - 1].maxPer6Hours);
    assert.ok(ACTIVITY_LEVELS[i].maxPer24Hours > ACTIVITY_LEVELS[i - 1].maxPer24Hours);
    assert.ok(ACTIVITY_LEVELS[i].judgeIntervalSec < ACTIVITY_LEVELS[i - 1].judgeIntervalSec);
  }
  assert.equal(new Set(ACTIVITY_LEVELS.map((l) => l.name)).size, 6);

  const minimal = ACTIVITY_LEVELS.find((l) => l.name === '极低');
  const low = ACTIVITY_LEVELS.find((l) => l.name === '低');
  assert.equal(minimal.level, 2);
  assert.equal(minimal.cooldownSec, 300);
  assert.equal(minimal.cooldownSec, low.cooldownSec * 2); // 300s / 150s
  assert.equal(low.cooldownSec, 150);
  assert.equal(ACTIVITY_LEVELS.find((l) => l.name === '中').cooldownSec, 90);
  assert.equal(ACTIVITY_LEVELS.find((l) => l.name === '高').cooldownSec, 50);
  assert.equal(ACTIVITY_LEVELS.find((l) => l.name === '拉满').cooldownSec, 20);
  assert.equal(minimal.maxPerHour, 1);
  assert.equal(minimal.maxPer6Hours, 4);
  assert.equal(minimal.maxPer24Hours, 12);
  assert.equal(minimal.maxPerHour, low.maxPerHour / 2);
  assert.equal(minimal.maxPer6Hours, low.maxPer6Hours / 2);
  assert.equal(minimal.maxPer24Hours, low.maxPer24Hours / 2);
  assert.equal(minimal.judgeIntervalSec, low.judgeIntervalSec * 2); // 40s
  assert.equal(minimal.minChars, low.minChars);
  assert.deepEqual(
    ['低', '中', '高', '拉满'].map((name) => {
      const l = ACTIVITY_LEVELS.find((x) => x.name === name);
      return [l.maxPerHour, l.maxPer6Hours, l.maxPer24Hours];
    }),
    [
      [2, 8, 24],
      [4, 16, 48],
      [6, 24, 72],
      [10, 40, 120],
    ],
  );
});

test('三重自动接话上限同时生效：1小时 / 6小时 / 24小时任一达到都封顶', () => {
  const now = 1_000_000_000;
  const settings = { maxPerHour: 1, maxPer6Hours: 2, maxPer24Hours: 3 };
  assert.equal(isChimeCapped([], settings, now), false);
  assert.equal(isChimeCapped([now - 10 * 60_000], settings, now), true); // 1 小时上限 1
  assert.equal(isChimeCapped([now - 2 * 3600_000], settings, now), false); // 1 小时窗口外、6/24 小时未满
  assert.equal(isChimeCapped([now - 2 * 3600_000, now - 3 * 3600_000], settings, now), true); // 6 小时上限 2
  assert.equal(isChimeCapped([now - 8 * 3600_000, now - 9 * 3600_000], settings, now), false);
  assert.equal(
    isChimeCapped([now - 8 * 3600_000, now - 9 * 3600_000, now - 10 * 3600_000], settings, now),
    true,
  ); // 24 小时上限 3
  assert.equal(countChimesInWindow([now - 1000, now - 3600_001], now, 3600_000), 1);
  assert.equal(
    formatChimeLimits(settings),
    '1 小时最多 1 次、6 小时最多 2 次、24 小时最多 3 次',
  );
});

test('parseActivityLevel 支持数字、中文数字、档位名与别名', () => {
  assert.equal(parseActivityLevel('1').level, 1);
  assert.equal(parseActivityLevel('2档').level, 2);
  assert.equal(parseActivityLevel('2档').name, '极低');
  assert.equal(parseActivityLevel('第三档').level, 3);
  assert.equal(parseActivityLevel('第三档').name, '低');
  assert.equal(parseActivityLevel('四').level, 4);
  assert.equal(parseActivityLevel('六').level, 6);
  assert.equal(parseActivityLevel('6').level, 6);
  assert.equal(parseActivityLevel('安静').level, 1);
  assert.equal(parseActivityLevel('静音').level, 1);
  assert.equal(parseActivityLevel('极低').level, 2);
  assert.equal(parseActivityLevel('超低').level, 2);
  assert.equal(parseActivityLevel('verylow').level, 2);
  assert.equal(parseActivityLevel('偶尔').level, 3);
  assert.equal(parseActivityLevel('低').level, 3);
  assert.equal(parseActivityLevel('正常').level, 4);
  assert.equal(parseActivityLevel('中').level, 4);
  assert.equal(parseActivityLevel('活跃').level, 5);
  assert.equal(parseActivityLevel('high').level, 5);
  assert.equal(parseActivityLevel('拉满').level, 6);
  assert.equal(parseActivityLevel('话痨').level, 6);
  assert.equal(parseActivityLevel('MAX').level, 6);
  assert.equal(parseActivityLevel('不存在'), null);
  assert.equal(parseActivityLevel(''), null);
  assert.equal(isActivityResetInput('默认'), true);
  assert.equal(isActivityResetInput('跟随全局'), true);
  assert.equal(isActivityResetInput('reset'), true);
  assert.equal(isActivityResetInput('高'), false);
});

test('getChimeSettings 未设置时跟随全局，设置后由档位覆盖', () => {
  const config = {
    qq: {
      chimeMode: 'random',
      chimeProbability: 0.25,
      chimeCooldownSec: 33,
      chimeMaxPerHour: 7,
      chimeMaxPer6Hours: 13,
      chimeMaxPer24Hours: 37,
      chimeMinChars: 5,
      chimeJudgeIntervalSec: 9,
    },
  };
  const base = getChimeSettings(config, {});
  assert.equal(base.mode, 'random');
  assert.equal(base.level, null);
  assert.equal(base.cooldownSec, 33);
  assert.equal(base.maxPerHour, 7);
  assert.equal(base.maxPer6Hours, 13);
  assert.equal(base.maxPer24Hours, 37);
  assert.equal(base.minChars, 5);

  // 未传全局上限配置时使用默认三重上限 3 / 12 / 36
  const defaults = getChimeSettings({ qq: { chimeMode: 'llm' } }, {});
  assert.equal(defaults.maxPerHour, 3);
  assert.equal(defaults.maxPer6Hours, 12);
  assert.equal(defaults.maxPer24Hours, 36);

  const quiet = getChimeSettings(config, { activityLevel: 1 });
  assert.equal(quiet.mode, 'off');
  assert.equal(quiet.level, 1);
  assert.equal(quiet.name, '安静');
  assert.equal(quiet.maxPerHour, 0);
  assert.equal(quiet.maxPer6Hours, 0);
  assert.equal(quiet.maxPer24Hours, 0);

  const minimal = getChimeSettings(config, { activityLevel: 2 });
  assert.equal(minimal.mode, 'llm');
  assert.equal(minimal.level, 2);
  assert.equal(minimal.name, '极低');
  assert.equal(minimal.cooldownSec, 300);
  assert.equal(minimal.maxPerHour, 1);
  assert.equal(minimal.maxPer6Hours, 4);
  assert.equal(minimal.maxPer24Hours, 12);
  assert.equal(minimal.judgeIntervalSec, 40);
  assert.equal(minimal.minChars, 4);

  const max = getChimeSettings(config, { activityLevel: 6 });
  assert.equal(max.mode, 'llm');
  assert.equal(max.level, 6);
  assert.equal(max.name, '拉满');
  assert.equal(max.cooldownSec, 20);
  assert.equal(max.maxPerHour, 10);
  assert.equal(max.maxPer6Hours, 40);
  assert.equal(max.maxPer24Hours, 120);
  assert.equal(max.judgeIntervalSec, 3);
  assert.equal(max.minChars, 1);
  assert.equal(max.probability, 0.25); // 保留全局 random 概率配置
  assert.equal(getChimeSettings(config, { activityLevel: 99 }).level, null);
});

test('旧版 5 档会话活跃度迁移到 6 档，保留原实际档位不变', () => {
  assert.equal(ACTIVITY_SCHEMA_VERSION, 2);
  assert.equal(migrateActivityLevel(1, undefined), 1);
  assert.equal(migrateActivityLevel(2, undefined), 3); // 旧低 → 新低
  assert.equal(migrateActivityLevel(3, undefined), 4); // 旧中 → 新中
  assert.equal(migrateActivityLevel(4, undefined), 5); // 旧高 → 新高
  assert.equal(migrateActivityLevel(5, undefined), 6); // 旧拉满 → 新拉满
  assert.equal(migrateActivityLevel(2, 2), 2); // 新版本不迁移
  assert.equal(migrateActivityLevel(6, 2), 6);
  assert.equal(migrateActivityLevel(0, undefined), null);
  assert.equal(migrateActivityLevel(7, 2), null);
  assert.equal(migrateActivityLevel(null, undefined), null);
});
