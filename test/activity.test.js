import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVITY_LEVELS,
  getChimeSettings,
  isActivityResetInput,
  parseActivityLevel,
} from '../src/activity.js';

test('活跃度五档预设参数齐全且逐档递增', () => {
  assert.equal(ACTIVITY_LEVELS.length, 5);
  assert.deepEqual(
    ACTIVITY_LEVELS.map((l) => l.level),
    [1, 2, 3, 4, 5],
  );
  assert.equal(ACTIVITY_LEVELS[0].chimeMode, 'off');
  for (let i = 1; i < ACTIVITY_LEVELS.length; i += 1) {
    assert.equal(ACTIVITY_LEVELS[i].chimeMode, 'llm');
    assert.ok(ACTIVITY_LEVELS[i].cooldownSec < ACTIVITY_LEVELS[i - 1].cooldownSec);
    assert.ok(ACTIVITY_LEVELS[i].maxPerHour > ACTIVITY_LEVELS[i - 1].maxPerHour);
    assert.ok(ACTIVITY_LEVELS[i].judgeIntervalSec < ACTIVITY_LEVELS[i - 1].judgeIntervalSec);
  }
  assert.equal(new Set(ACTIVITY_LEVELS.map((l) => l.name)).size, 5);
});

test('parseActivityLevel 支持数字、中文数字、档位名与别名', () => {
  assert.equal(parseActivityLevel('1').level, 1);
  assert.equal(parseActivityLevel('2档').level, 2);
  assert.equal(parseActivityLevel('第三档').level, 3);
  assert.equal(parseActivityLevel('四').level, 4);
  assert.equal(parseActivityLevel('安静').level, 1);
  assert.equal(parseActivityLevel('静音').level, 1);
  assert.equal(parseActivityLevel('偶尔').level, 2);
  assert.equal(parseActivityLevel('正常').level, 3);
  assert.equal(parseActivityLevel('活跃').level, 4);
  assert.equal(parseActivityLevel('high').level, 4);
  assert.equal(parseActivityLevel('拉满').level, 5);
  assert.equal(parseActivityLevel('话痨').level, 5);
  assert.equal(parseActivityLevel('MAX').level, 5);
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
      chimeMaxPerHour: 11,
      chimeMinChars: 5,
      chimeJudgeIntervalSec: 9,
    },
  };
  const base = getChimeSettings(config, {});
  assert.equal(base.mode, 'random');
  assert.equal(base.level, null);
  assert.equal(base.cooldownSec, 33);
  assert.equal(base.maxPerHour, 11);
  assert.equal(base.minChars, 5);

  const quiet = getChimeSettings(config, { activityLevel: 1 });
  assert.equal(quiet.mode, 'off');
  assert.equal(quiet.level, 1);
  assert.equal(quiet.name, '安静');

  const max = getChimeSettings(config, { activityLevel: 5 });
  assert.equal(max.mode, 'llm');
  assert.equal(max.level, 5);
  assert.equal(max.name, '拉满');
  assert.equal(max.cooldownSec, 6);
  assert.equal(max.maxPerHour, 50);
  assert.equal(max.judgeIntervalSec, 3);
  assert.equal(max.minChars, 1);
  assert.equal(max.probability, 0.25); // 保留全局 random 概率配置
  assert.equal(getChimeSettings(config, { activityLevel: 99 }).level, null);
});
