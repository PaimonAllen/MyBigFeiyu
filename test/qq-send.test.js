import test from 'node:test';
import assert from 'node:assert/strict';
import { sendReplySticker, sendReplyStickers, sendReplyText, sendReplyVoice } from '../src/platform/qq-runtime.js';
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

test('sendReplyStickers 逐张发送多张原图（原路径不加工），前几张被动、超限自动主动', async () => {
  const bot = fakeMediaBot();
  const limiter = new ReplyLimiter({ limit: 4 });
  const delays = [];
  const result = await sendReplyStickers(
    bot,
    { scope: 'group', targetId: 'G1', msgId: 'M1' },
    ['C:/stickers/a.gif', 'C:/stickers/b.png', 'C:/stickers/c.webp'],
    {
      replyLimiter: limiter,
      intervalMs: 100,
      delay: async (ms) => { delays.push(ms); },
    },
  );
  assert.equal(result.sent.length, 3);
  assert.equal(result.failed.length, 0);
  assert.equal(result.total, 3);
  assert.deepEqual(
    bot.calls.map((c) => c.source.localPath),
    ['C:/stickers/a.gif', 'C:/stickers/b.png', 'C:/stickers/c.webp'],
  );
  assert.ok(bot.calls.every((c) => c.target.msgId === 'M1'));
  assert.deepEqual(delays, [100, 100]);
  assert.equal(limiter.checkLimit('M1').remaining, 1);

  // 上限为 1：第 2 张起自动去掉 msgId 改发主动消息
  const bot2 = fakeMediaBot();
  const limiter2 = new ReplyLimiter({ limit: 1 });
  const result2 = await sendReplyStickers(
    bot2,
    { scope: 'c2c', targetId: 'U1', msgId: 'M9' },
    ['C:/stickers/1.gif', 'C:/stickers/2.gif'],
    { replyLimiter: limiter2, intervalMs: 0, logger: { info() {}, warn() {}, error() {} } },
  );
  assert.equal(result2.sent.length, 2);
  assert.equal(bot2.calls.length, 2);
  assert.equal(bot2.calls[0].target.msgId, 'M9');
  assert.equal('msgId' in bot2.calls[1].target, false);
  assert.deepEqual(bot2.calls.map((c) => c.source.localPath), ['C:/stickers/1.gif', 'C:/stickers/2.gif']);
});

test('sendReplyStickers 单张失败继续发剩余；无主动消息权限时提前停止', async () => {
  const logs = [];
  const logger = { info: (m) => logs.push(m), warn: (m) => logs.push(m), error: (m) => logs.push(m) };
  const bot = fakeMediaBot((call, index) => {
    if (index === 2) {
      const err = new Error('媒体上传失败');
      err.httpStatus = 500;
      throw err;
    }
    return { upload: {}, message: { id: `ok-${index}` } };
  });
  const res = await sendReplyStickers(
    bot,
    { scope: 'c2c', targetId: 'U1', msgId: 'M1' },
    ['C:/1.gif', 'C:/2.gif', 'C:/3.gif'],
    { intervalMs: 0, logger },
  );
  assert.equal(res.sent.length, 2);
  assert.equal(res.failed.length, 1);
  assert.equal(res.failed[0].index, 1);
  assert.ok(logs.some((m) => /第 2\/3 张发送失败/.test(m)));

  // 遇到主动消息无权限（40034105）停止后续发送并记录为失败
  const bot2 = fakeMediaBot((_call, index) => {
    if (index === 2) {
      const err = new Error('主动消息无权限');
      err.bizCode = 40034105;
      throw err;
    }
    return { upload: {}, message: { id: `ok-${index}` } };
  });
  const limiter = new ReplyLimiter({ limit: 1 });
  const res2 = await sendReplyStickers(
    bot2,
    { scope: 'group', targetId: 'G1', msgId: 'M1' },
    ['C:/1.gif', 'C:/2.gif', 'C:/3.gif', 'C:/4.gif'],
    { intervalMs: 0, replyLimiter: limiter, logger },
  );
  assert.equal(res2.sent.length, 1);
  assert.equal(res2.failed.length, 3);
  assert.equal(bot2.calls.length, 2); // 第 2 张被动失效后尝试主动失败即停止，不再请求第 3/4 张
});

function fakeVoiceBot(handler) {
  const calls = [];
  return {
    calls,
    async sendVoice(target, source, opts) {
      calls.push({ target: { ...target }, source: { ...source }, opts });
      if (handler) return handler(calls[calls.length - 1], calls.length);
      return { upload: { file_info: 'voice-fi' }, message: { id: `voice-${calls.length}` } };
    },
  };
}

test('sendReplyVoice 优先被动回复并计入 ReplyLimiter，语音路径原样传入', async () => {
  const bot = fakeVoiceBot();
  const limiter = new ReplyLimiter({ limit: 4 });
  const result = await sendReplyVoice(bot, { scope: 'group', targetId: 'G1', msgId: 'M1' }, 'C:/voice/song.silk', {
    replyLimiter: limiter,
  });
  assert.equal(result.message.id, 'voice-1');
  assert.equal(bot.calls.length, 1);
  assert.deepEqual(bot.calls[0].target, { scope: 'group', targetId: 'G1', msgId: 'M1' });
  assert.deepEqual(bot.calls[0].source, { localPath: 'C:/voice/song.silk' });
  assert.equal(limiter.checkLimit('M1').remaining, 3);
});

test('sendReplyVoice 被动回复失效自动改发主动消息；达到上限直接主动', async () => {
  const bot = fakeVoiceBot((_call, index) => {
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
  await sendReplyVoice(bot, target, 'C:/voice/a.silk', {
    replyLimiter: limiter,
    logger: { info: (m) => logs.push(m) },
  });
  assert.equal(bot.calls.length, 2);
  assert.equal(bot.calls[0].target.msgId, 'M9');
  assert.equal('msgId' in bot.calls[1].target, false);
  assert.equal(limiter.checkLimit('M9').remaining, 1); // 失败的被动不计数

  // 上限已用满：直接主动消息
  limiter.record('M9');
  const bot2 = fakeVoiceBot();
  const result = await sendReplyVoice(
    bot2,
    { scope: 'group', targetId: 'G1', msgId: 'M9' },
    'C:/voice/b.silk',
    { replyLimiter: limiter, logger: { info: (m) => logs.push(m) } },
  );
  assert.equal(result.message.id, 'voice-1');
  assert.equal(bot2.calls.length, 1);
  assert.equal('msgId' in bot2.calls[0].target, false);
  assert.ok(logs.some((m) => /无法被动回复语音/.test(m)));
});

test('sendReplyVoice 非被动失效错误与主动重发失败都会抛出', async () => {
  const bot = fakeVoiceBot(() => {
    const err = new Error('主动消息无权限');
    err.bizCode = 40034105;
    throw err;
  });
  await assert.rejects(
    () => sendReplyVoice(bot, { scope: 'group', targetId: 'G1', msgId: 'M1' }, 'C:/voice/a.silk'),
    /主动消息无权限/,
  );
  assert.equal(bot.calls.length, 1);

  const bot2 = fakeVoiceBot((_call, index) => {
    const err = new Error(index === 1 ? 'msg_id 已过期' : '主动消息无权限');
    err.bizCode = index === 1 ? 40034005 : 40034105;
    throw err;
  });
  await assert.rejects(
    () =>
      sendReplyVoice(bot2, { scope: 'group', targetId: 'G1', msgId: 'M1' }, 'C:/voice/a.silk', {
        logger: { info() {} },
      }),
    /主动消息无权限/,
  );
  assert.equal(bot2.calls.length, 2);
  assert.equal('msgId' in bot2.calls[1].target, false);
});
