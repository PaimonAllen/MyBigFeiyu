import test from 'node:test';
import assert from 'node:assert/strict';
import { ReplyLimiter, isPassiveFallbackError } from '../src/platform/reply-limiter.js';

test('ReplyLimiter 按每条消息计数，超限后拒绝并给出原因', () => {
  let now = 1_000_000;
  const limiter = new ReplyLimiter({ limit: 4, ttlMs: 3600_000, now: () => now });
  assert.deepEqual(limiter.checkLimit('m1'), { allowed: true, remaining: 4 });
  for (let i = 0; i < 4; i += 1) {
    limiter.record('m1');
    assert.equal(limiter.checkLimit('m1').allowed, i < 3);
  }
  assert.deepEqual(limiter.checkLimit('m1'), { allowed: false, remaining: 0, fallbackReason: 'limit_exceeded' });
  assert.equal(limiter.checkLimit('m2').allowed, true);
  assert.equal(limiter.checkLimit('').allowed, false);
});

test('ReplyLimiter 过期后释放并返回 expired', () => {
  let now = 1_000;
  const limiter = new ReplyLimiter({ limit: 2, ttlMs: 500, now: () => now });
  limiter.record('m1');
  limiter.record('m1');
  assert.equal(limiter.checkLimit('m1').allowed, false);
  now += 501;
  assert.deepEqual(limiter.checkLimit('m1'), { allowed: false, remaining: 0, fallbackReason: 'expired' });
  // 删除后重新记录从头计数
  limiter.record('m1');
  assert.equal(limiter.checkLimit('m1').allowed, true);
  assert.equal(limiter.checkLimit('m1').remaining, 1);
});

test('ReplyLimiter 淘汰最旧记录避免无限增长', () => {
  const limiter = new ReplyLimiter({ limit: 4, maxTrackedMessages: 2, now: () => 100 });
  limiter.record('a');
  limiter.record('b');
  limiter.record('c');
  assert.equal(limiter.messages.size, 2);
  assert.equal(limiter.messages.has('a'), false);
});

test('isPassiveFallbackError 识别被动回复窗口/次数错误', () => {
  assert.equal(isPassiveFallbackError({ bizCode: 40034005 }), true);
  assert.equal(isPassiveFallbackError({ bizCode: 40034128 }), true);
  assert.equal(isPassiveFallbackError({ code: '40034024' }), true);
  assert.equal(isPassiveFallbackError({ bizCode: 304103 }), true);
  assert.equal(isPassiveFallbackError({ message: '回复消息msg_id已过期' }), true);
  assert.equal(isPassiveFallbackError({ bizCode: 40054005, message: '消息被去重' }), false);
  assert.equal(isPassiveFallbackError({ bizCode: 40034105, message: '主动消息无权限' }), false);
  assert.equal(isPassiveFallbackError(new Error('network down')), false);
  assert.equal(isPassiveFallbackError(null), false);
});
