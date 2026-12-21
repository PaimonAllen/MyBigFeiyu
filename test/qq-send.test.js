import test from 'node:test';
import assert from 'node:assert/strict';
import { sendReplySticker, sendReplyText } from '../src/platform/qq-runtime.js';
import { ReplyLimiter } from '../src/platform/reply-limiter.js';

function fakeBot(handler) {
  const calls = [];
  return {
    calls,
    async sendText(target, content) {
      calls.push({ target: { ...target }, content });
      if (handler) return handler(calls[calls.length - 1], calls.length);
      return { id: `sent-${calls.length}` };
    },
  };
}

test('sendReplyText 优先被动回复并记录限额，切分后每段不超限', async () => {
  const bot = fakeBot();
  const limiter = new ReplyLimiter({ limit: 4 });
  const config = { qq: { replyChunkLimit: 80, replyMaxChunks: 4 } };
  const text = ['第一段' + '甲'.repeat(40), '第二段' + '乙'.repeat(40), '第三段' + '丙'.repeat(40)].join('\n');
  const sent = await sendReplyText(
    bot,
    { scope: 'group', targetId: 'G1', msgId: 'M1' },
    text,
    { config, replyLimiter: limiter },
  );
  assert.ok(sent.length >= 3);
  assert.equal(bot.calls.length, sent.length);
  for (const call of bot.calls) {
    assert.equal(call.target.scope, 'group');
    assert.equal(call.target.targetId, 'G1');
    assert.equal(call.target.msgId, 'M1');
    assert.equal(call.target.eventId, undefined);
    assert.ok(call.content.length <= 80, `chunk too long: ${call.content.length}`);
  }
  assert.equal(limiter.checkLimit('M1').remaining, 4 - sent.length);
  assert.equal(bot.calls.map((c) => c.content).join('\n').replace(/\s/g, ''), text.replace(/\s/g, ''));
});

test('sendReplyText 空文本不发送', async () => {
  const bot = fakeBot();
  assert.deepEqual(await sendReplyText(bot, { scope: 'c2c', targetId: 'U1', msgId: 'M1' }, '   ', {}), []);
  assert.equal(bot.calls.length, 0);
});

test('sendReplyText 被动回复失效时自动去掉 msgId 改发主动消息', async () => {
  const bot = fakeBot((_call, index) => {
    if (index === 1) {
      const err = new Error('被动回复超限');
      err.bizCode = 40034128;
      throw err;
    }
    return { id: 'ok' };
  });
  const limiter = new ReplyLimiter({ limit: 4 });
  const sent = await sendReplyText(bot, { scope: 'group', targetId: 'G1', msgId: 'M1' }, '你好', {
    config: { qq: { replyChunkLimit: 80, replyMaxChunks: 4 } },
    replyLimiter: limiter,
    logger: { info() {}, warn() {}, error() {} },
  });
  assert.equal(sent.length, 1);
  assert.equal(bot.calls.length, 2);
  assert.equal(bot.calls[0].target.msgId, 'M1');
  assert.equal('msgId' in bot.calls[1].target, false);
  assert.equal(limiter.checkLimit('M1').remaining, 4); // 失败的被动回复不计数
});

test('sendReplyText 非被动失效错误直接抛出；重试也失败则抛出', async () => {
  const bot = fakeBot(() => {
    const err = new Error('主动消息无权限');
    err.bizCode = 40034105;
    throw err;
  });
  await assert.rejects(
    () =>
      sendReplyText(bot, { scope: 'group', targetId: 'G1', msgId: 'M1' }, '你好', {
        logger: { info() {}, warn() {}, error() {} },
      }),
    /主动消息无权限/,
  );
  assert.equal(bot.calls.length, 1);

  const bot2 = fakeBot((_call, index) => {
    const err = new Error(index === 1 ? 'msg_id 已过期' : '主动消息无权限');
    err.bizCode = index === 1 ? 40034005 : 40034105;
    throw err;
  });
  await assert.rejects(
    () =>
      sendReplyText(bot2, { scope: 'group', targetId: 'G1', msgId: 'M1' }, '你好', {
        logger: { info() {}, warn() {}, error() {} },
      }),
    /主动消息无权限/,
  );
  assert.equal(bot2.calls.length, 2);
  assert.equal('msgId' in bot2.calls[1].target, false);
});

test('sendReplyText 被动回复达到上限后自动改发主动消息', async () => {
  const bot = fakeBot();
  const limiter = new ReplyLimiter({ limit: 1 });
  const target = { scope: 'c2c', targetId: 'U1', msgId: 'M9' };
  await sendReplyText(bot, target, '第一条', { replyLimiter: limiter });
  await sendReplyText(bot, target, '第二条', { replyLimiter: limiter, logger: { info() {} } });
  assert.equal(bot.calls.length, 2);
  assert.equal(bot.calls[0].target.msgId, 'M9');
  assert.equal('msgId' in bot.calls[1].target, false);
});

test('sendReplyText 超过最大分段数会截断并标注未完', async () => {
  const bot = fakeBot();
  const warnings = [];
  const config = { qq: { replyChunkLimit: 80, replyMaxChunks: 2 } };
  const text = Array.from({ length: 6 }, (_, i) => `第${i}段` + '字'.repeat(70)).join('\n');
  const logs = { info() {}, warn: (m) => warnings.push(m), error() {} };
  const sent = await sendReplyText(bot, { scope: 'c2c', targetId: 'U1', msgId: 'M1' }, text, {
    config,
    logger: logs,
  });
  assert.equal(sent.length, 2);
  assert.equal(bot.calls.length, 2);
  assert.ok(bot.calls.every((c) => c.content.length <= 80));
  assert.match(bot.calls[1].content, /…（未完）$/);
  assert.equal(warnings.length, 1);
});

function fakeMediaBot(handler) {
  const calls = [];
  return {
    calls,
    async sendImage(target, source, opts) {
      calls.push({ target: { ...target }, source: { ...source }, opts });
      if (handler) return handler(calls[calls.length - 1], calls.length);
      return { upload: { file_info: 'fi' }, message: { id: `img-${calls.length}` } };
    },
  };
}

test('sendReplySticker 优先被动回复并计入 ReplyLimiter', async () => {
  const bot = fakeMediaBot();
  const limiter = new ReplyLimiter({ limit: 4 });
  const result = await sendReplySticker(
    bot,
    { scope: 'group', targetId: 'G1', msgId: 'M1' },
    'C:/stickers/1.gif',
    { replyLimiter: limiter },
  );
  assert.ok(result.message);
  assert.equal(bot.calls.length, 1);
  assert.deepEqual(bot.calls[0].target, { scope: 'group', targetId: 'G1', msgId: 'M1' });
  assert.deepEqual(bot.calls[0].source, { localPath: 'C:/stickers/1.gif' });
  assert.equal(limiter.checkLimit('M1').remaining, 3);
});

test('sendReplySticker 被动回复失效自动改发主动消息；达到上限直接主动', async () => {
  const bot = fakeMediaBot((_call, index) => {
    if (index === 1) {
      const err = new Error('msg_id 已过期');
      err.bizCode = 40034005;
      throw err;
    }
    return { upload: {}, message: { id: 'ok' } };
  });
  const limiter = new ReplyLimiter({ limit: 1 });
  const target = { scope: 'c2c', targetId: 'U1', msgId: 'M9' };
  const logs = [];
  await sendReplySticker(bot, target, 'C:/stickers/1.gif', {
    replyLimiter: limiter,
    logger: { info: (m) => logs.push(m) },
  });
  assert.equal(bot.calls.length, 2);
  assert.equal(bot.calls[0].target.msgId, 'M9');
  assert.equal('msgId' in bot.calls[1].target, false);
  assert.equal(limiter.checkLimit('M9').remaining, 1); // 失败的被动不计数

  // 上限已用满：直接主动消息
  await sendReplyText(
    { async sendText() { return { id: 't' }; } },
    { scope: 'c2c', targetId: 'U1', msgId: 'M9' },
    '文字',
    { replyLimiter: limiter },
  );
  const bot2 = fakeMediaBot();
  await sendReplySticker(bot2, target, 'C:/stickers/1.gif', {
    replyLimiter: limiter,
    logger: { info: (m) => logs.push(m) },
  });
  assert.equal(bot2.calls.length, 1);
  assert.equal('msgId' in bot2.calls[0].target, false);
  assert.ok(logs.some((m) => /无法被动回复表情/.test(m)));
});

test('sendReplySticker 非被动失效错误直接抛出', async () => {
  const bot = fakeMediaBot(() => {
    const err = new Error('主动消息无权限');
    err.bizCode = 40034105;
    throw err;
  });
  await assert.rejects(
    () => sendReplySticker(bot, { scope: 'group', targetId: 'G1', msgId: 'M1' }, 'C:/stickers/1.gif'),
    /主动消息无权限/,
  );
  assert.equal(bot.calls.length, 1);
});
