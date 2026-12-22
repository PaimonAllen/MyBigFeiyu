import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVITY_LEVELS,
  ACTIVITY_SCHEMA_VERSION,
  getChimeSettings,
  isActivityResetInput,
  migrateActivityLevel,
  parseActivityLevel,
} from '../src/activity.js';

test('活跃度六档预设参数齐全且逐档递增；新增极低档为低档频率一半', () => {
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
  for (let i = 1; i < ACTIVITY_LEVELS.length; i += 1) {
    assert.equal(ACTIVITY_LEVELS[i].chimeMode, 'llm');
    assert.ok(ACTIVITY_LEVELS[i].cooldownSec < ACTIVITY_LEVELS[i - 1].cooldownSec);
    assert.ok(ACTIVITY_LEVELS[i].maxPer3Hours > ACTIVITY_LEVELS[i - 1].maxPer3Hours);
    assert.ok(ACTIVITY_LEVELS[i].judgeIntervalSec < ACTIVITY_LEVELS[i - 1].judgeIntervalSec);
  }
  assert.equal(new Set(ACTIVITY_LEVELS.map((l) => l.name)).size, 6);

  const minimal = ACTIVITY_LEVELS.find((l) => l.name === '极低');
  const low = ACTIVITY_LEVELS.find((l) => l.name === '低');
  assert.equal(minimal.level, 2);
  assert.equal(minimal.cooldownSec, low.cooldownSec * 2); // 90s
  assert.equal(minimal.maxPer3Hours, low.maxPer3Hours / 2); // 4 次/3小时
  assert.equal(minimal.judgeIntervalSec, low.judgeIntervalSec * 2); // 40s
  assert.equal(minimal.minChars, low.minChars);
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
      chimeMaxPer3Hours: 11,
      chimeMinChars: 5,
      chimeJudgeIntervalSec: 9,
    },
  };
  const base = getChimeSettings(config, {});
  assert.equal(base.mode, 'random');
  assert.equal(base.level, null);
  assert.equal(base.cooldownSec, 33);
  assert.equal(base.maxPer3Hours, 11);
  assert.equal(base.minChars, 5);

  const quiet = getChimeSettings(config, { activityLevel: 1 });
  assert.equal(quiet.mode, 'off');
  assert.equal(quiet.level, 1);
  assert.equal(quiet.name, '安静');

  const minimal = getChimeSettings(config, { activityLevel: 2 });
  assert.equal(minimal.mode, 'llm');
  assert.equal(minimal.level, 2);
  assert.equal(minimal.name, '极低');
  assert.equal(minimal.cooldownSec, 90);
  assert.equal(minimal.maxPer3Hours, 4);
  assert.equal(minimal.judgeIntervalSec, 40);
  assert.equal(minimal.minChars, 4);

  const max = getChimeSettings(config, { activityLevel: 6 });
  assert.equal(max.mode, 'llm');
  assert.equal(max.level, 6);
  assert.equal(max.name, '拉满');
  assert.equal(max.cooldownSec, 6);
  assert.equal(max.maxPer3Hours, 50);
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
