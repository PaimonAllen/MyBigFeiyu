import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { LLMError } from '../src/llm/opencode-client.js';
import { FakeLLM, c2cEvent, cliEvent, groupEvent, makeBrain, makeTempDir } from './helpers.js';
import { ChatArchive } from '../src/memory/chat-archive.js';
import { MemoryAnalyzer } from '../src/memory/memory-analyzer.js';
import { StickerStore } from '../src/stickers/sticker-store.js';
import { parseCommand, parseStickerCountRequest } from '../src/brain.js';

test('私聊主人：人设与运行环境注入、回复、上下文持久化', async () => {
  const llm = new FakeLLM('哼，我在呢。');
  const { brain, sessions, llm: fake } = makeBrain({ llm });

  const result = await brain.handle(c2cEvent('在吗'));
  assert.equal(result.reply, '哼，我在呢。');
  assert.equal(result.meta.trigger, 'direct');

  const firstCall = fake.chatCalls()[0];
  assert.match(firstCall.options.sessionId, /^mybigfeiyu-[0-9a-f]{32}$/);
  const system = firstCall.messages[0];
  assert.equal(system.role, 'system');
  assert.match(system.content, /测试用的大肥鱼/);
  assert.match(system.content, /当前时间：/);
  assert.match(system.content, /QQ 私聊/);
  assert.match(system.content, /程序已确认当前说话者是主人/);
  assert.match(system.content, /本轮触发：对方直接发来私聊消息/);
  assert.match(system.content, /没有语音、.*QQ 空间/);
  assert.match(system.content, /消息前缀说明/);
  assert.match(system.content, /\[引用的消息：…\]/);
  assert.deepEqual(firstCall.messages.at(-1), { role: 'user', content: '[主人] 在吗' });

  const session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.messages.length, 2);
  assert.equal(session.messages[0].content, '[主人] 在吗');
  assert.equal(session.messages[1].role, 'assistant');
  assert.equal(session.messages[1].content, '哼，我在呢。');
  assert.equal(session.stats.replies, 1);

  const second = await brain.handle(c2cEvent('今天好累'));
  assert.equal(second.reply, '哼，我在呢。');
  const secondMessages = fake.chatCalls()[1].messages;
  assert.equal(secondMessages.length, 4); // system + 上一轮 user/assistant + 本轮 user
  assert.equal(fake.chatCalls()[1].options.sessionId, firstCall.options.sessionId); // 同一会话稳定
  assert.deepEqual(secondMessages[1], { role: 'user', content: '[主人] 在吗' });
  assert.deepEqual(secondMessages[2], { role: 'assistant', content: '哼，我在呢。' });
  assert.deepEqual(secondMessages[3], { role: 'user', content: '[主人] 今天好累' });
});

test('联网搜索模式：@/直接对话含搜索关键词时工具调用+联网结果回传+Thinking回答，无关键词保持普通对话', async () => {
  const searched = [];
  const fakeSearch = {
    async search(query) {
      searched.push(query);
      return {
        query,
        provider: 'opencode',
        results: [
          {
            title: 'DeepSeek V4.1 Flash 1214 更新',
            url: 'https://example.com/news',
            snippet: 'DeepSeek 发布 V4.1 Flash 1214，强化长程任务与 Agent 能力。',
            publishedAt: '2026-12-14T00:00:00.000Z',
          },
        ],
      };
    },
  };
  const llm = new FakeLLM((messages, options) => {
    if (options.purpose === 'chat-search') {
      if (!messages.some((m) => m.role === 'tool')) {
        return {
          text: '',
          model: 'm',
          usage: null,
          toolCalls: [
            {
              id: 'call_ws_1',
              type: 'function',
              function: {
                name: 'web_search',
                arguments: JSON.stringify({ query: 'DeepSeek V4.1 Flash 1214 最新消息' }),
              },
            },
          ],
        };
      }
      return {
        text: '查到啦～DeepSeek V4.1 Flash 1214 强化了长程任务和 Agent 能力，来源：https://example.com/news',
        model: 'm',
        usage: null,
      };
    }
    return { text: '普通回复', model: 'm', usage: null };
  });
  const { brain, sessions } = makeBrain({ llm, webSearch: fakeSearch });

  const res = await brain.handle(
    groupEvent('帮我联网搜索 DeepSeek V4.1 Flash 1214 最新消息', { mentioned: true }),
  );
  assert.match(res.reply, /查到啦.*example\.com\/news/);
  assert.deepEqual(res.meta.webSearch, { enabled: true, calls: 1 });
  assert.deepEqual(searched, ['DeepSeek V4.1 Flash 1214 最新消息']);

  const searchCalls = llm.calls.filter((c) => c.options.purpose === 'chat-search');
  assert.equal(searchCalls.length, 2);
  const first = searchCalls[0];
  assert.equal(first.options.tools[0].function.name, 'web_search');
  assert.equal(first.options.toolChoice, 'auto');
  assert.ok(first.options.maxTokens >= 4096);
  assert.match(first.messages[0].content, /联网搜索/);
  assert.match(first.messages[0].content, /web_search/);
  assert.doesNotMatch(first.messages[0].content, /不能自己直接调用联网搜索/);

  const second = searchCalls[1];
  assert.equal(second.options.tools[0].function.name, 'web_search');
  const assistantToolMsg = second.messages.find((m) => m.role === 'assistant' && m.tool_calls);
  assert.ok(assistantToolMsg);
  const toolMsg = second.messages.find((m) => m.role === 'tool');
  assert.equal(toolMsg.tool_call_id, 'call_ws_1');
  assert.equal(toolMsg.name, 'web_search');
  const payload = JSON.parse(toolMsg.content);
  assert.equal(payload.query, 'DeepSeek V4.1 Flash 1214 最新消息');
  assert.equal(payload.results[0].url, 'https://example.com/news');
  assert.match(payload.results[0].snippet, /强化长程任务/);

  // 会话历史只保存最终回复，不保存工具中间消息
  const session = await sessions.load('group', 'group-1');
  assert.equal(session.messages.some((m) => m.role === 'tool'), false);
  assert.ok(session.messages.some((m) => m.role === 'assistant' && /DeepSeek V4\.1 Flash 1214/.test(m.content)));

  // 未命中关键词的消息仍走单次普通对话、不调用搜索
  const normal = await brain.handle(groupEvent('大肥鱼 今天吃什么'));
  assert.equal(normal.reply, '普通回复');
  const lastCall = llm.chatCalls().at(-1);
  assert.equal(lastCall.options.purpose, 'chat');
  assert.equal(lastCall.options.tools, undefined);
  assert.equal(searched.length, 1);
  assert.equal(normal.meta.webSearch, undefined);
});

test('联网搜索边界：自动接话不触发搜索；搜索失败时把错误传给模型继续回答', async () => {
  // 自动接话（非 @/非叫名字）即使文本里出现搜索关键词，也不额外触发联网搜索
  const autoToken = { calls: 0 };
  const autoSearch = {
    async search(q) {
      autoToken.calls += 1;
      return { query: q, provider: 'test', results: [] };
    },
  };
  const autoLlm = new FakeLLM((_messages, options) => {
    if (options.purpose === 'chime-judge') return { text: 'YES', model: 'm', usage: null };
    return { text: '自动接话回复', model: 'm', usage: null };
  });
  const autoBrain = makeBrain({
    llm: autoLlm,
    webSearch: autoSearch,
    env: { QQ_GROUP_CHIME_MODE: 'llm' },
  });
  const auto = await autoBrain.brain.handle(groupEvent('帮我联网搜索一下最新消息'));
  assert.equal(auto.reply, '自动接话回复');
  assert.equal(autoToken.calls, 0);
  assert.equal(autoLlm.chatCalls().at(-1).options.purpose, 'chat');
  assert.equal(autoLlm.chatCalls().at(-1).options.tools, undefined);

  // 搜索服务失败：作为 tool error 返回给模型，模型仍给出最终回答，不把异常抛给用户
  const failLlm = new FakeLLM((messages, options) => {
    if (options.purpose === 'chat-search') {
      if (!messages.some((m) => m.role === 'tool')) {
        return {
          text: '',
          toolCalls: [
            {
              id: 'call_fail',
              type: 'function',
              function: { name: 'web_search', arguments: '{"query":"今日科技新闻"}' },
            },
          ],
          model: 'm',
          usage: null,
        };
      }
      const toolMsg = messages.find((m) => m.role === 'tool');
      assert.match(toolMsg.content, /搜索失败/);
      return { text: '刚刚联网没查到结果，晚点再试试～', model: 'm', usage: null };
    }
    return { text: '普通', model: 'm', usage: null };
  });
  const failBrain = makeBrain({
    llm: failLlm,
    webSearch: {
      async search() {
        throw new Error('network down');
      },
    },
  });
  const failed = await failBrain.brain.handle(c2cEvent('帮我搜索今天科技新闻'));
  assert.match(failed.reply, /没查到结果/);
  assert.deepEqual(failed.meta.webSearch, { enabled: true, calls: 1 });
});

test('联网搜索达到次数上限时改用干净上下文强制总结，并清理模型误输出的 DSML 标记', async () => {
  const finalCalls = [];
  const llm = new FakeLLM((messages, options) => {
    if (options.purpose === 'chat-search') {
      return {
        text: '',
        toolCalls: [
          {
            id: 'call_once',
            type: 'function',
            function: { name: 'web_search', arguments: '{"query":"测试查询"}' },
          },
        ],
        model: 'm',
        usage: null,
      };
    }
    if (options.purpose === 'chat-search-final') {
      finalCalls.push({ messages, options });
      assert.equal(messages.some((m) => m.role === 'tool'), false);
      assert.equal(messages.some((m) => Array.isArray(m.tool_calls)), false);
      assert.match(messages[0].content, /联网检索已完成/);
      assert.match(messages[0].content, /测试结果/);
      assert.match(messages[0].content, /https:\/\/example\.com\/r/);
      return {
        text: '<｜DSML｜function_calls><｜DSML｜invoke name="web_search"></｜DSML｜invoke></｜DSML｜function_calls>最终答案：[来源](https://example.com/r)',
        model: 'm',
        usage: null,
      };
    }
    return { text: '普通回复', model: 'm', usage: null };
  });
  const { brain } = makeBrain({
    llm,
    env: { WEB_SEARCH_MAX_CALLS: '1' },
    webSearch: {
      async search(query) {
        return {
          query,
          provider: 'bing-rss',
          results: [{ title: '测试结果', url: 'https://example.com/r', snippet: '测试摘要' }],
        };
      },
    },
  });
  const res = await brain.handle(c2cEvent('帮我搜索一下这个'));
  assert.equal(res.reply, '最终答案：[来源](https://example.com/r)');
  assert.equal(finalCalls.length, 1);
  assert.deepEqual(res.meta.webSearch, { enabled: true, calls: 1 });
});

test('自然语言找图：搜索大肥鱼圣诞相关图片自动走 /图图 发图，不调用模型或文本联网', async () => {
  const keywords = [];
  const wallpaper = {
    async findImage(keyword) {
      keywords.push(keyword);
      return {
        found: true,
        keyword,
        path: 'C:/tmp/tutu-christmas.png',
        width: 1920,
        height: 1080,
        format: 'png',
        source: 'wallhaven',
        pageUrl: 'https://example.com/christmas',
        sourceLabel: 'Wallhaven',
      };
    },
  };
  const llm = new FakeLLM(() => {
    throw new Error('自然语言找图成功时不应调用模型');
  });
  const webSearch = {
    calls: 0,
    async search(q) {
      this.calls += 1;
      return { query: q, provider: 'test', results: [] };
    },
  };
  const { brain, sessions } = makeBrain({ llm, wallpaper, webSearch });
  const res = await brain.handle(
    groupEvent('@大肥鱼 搜索大肥鱼圣诞相关图片', {
      senderId: 'owner-1',
      senderName: '十一月的嚣张',
      senderRole: 'admin',
    }),
  );
  assert.equal(res.meta.command, 'tutu');
  assert.equal(res.meta.natural, true);
  assert.equal(res.meta.keyword, '大肥鱼圣诞');
  assert.equal(res.image.path, 'C:/tmp/tutu-christmas.png');
  assert.match(res.reply, /图图来啦～「大肥鱼圣诞」高清壁纸（1920×1080）/);
  assert.deepEqual(keywords, ['大肥鱼圣诞']);
  assert.equal(webSearch.calls, 0);
  assert.equal(llm.calls.length, 0);
  const session = await sessions.load('group', 'group-1');
  assert.ok(session.messages.some((m) => m.role === 'assistant' && /图图来啦/.test(m.content)));
});

test('群友 emoji/小黄脸学习记录：所有群消息都记录、只学习不自动发，/status 可查看且 /reset 保留', async () => {
  const faceExt = Buffer.from(JSON.stringify({ text: '憨笑' })).toString('base64');
  const faceTag = `<faceType=1,faceId="28",ext="${faceExt}">`;
  const llm = new FakeLLM('好呀。');
  const { brain, sessions } = makeBrain({ llm });

  // 未触发回复的普通群消息也会被记录（chime off：返回 null）
  const skipped = await brain.handle(
    groupEvent(`笑死我了 😂😂 ${faceTag}`, { senderId: 'member-a', senderName: '小明' }),
  );
  assert.equal(skipped, null);
  let session = await sessions.load('group', 'group-1');
  assert.equal(session.emojiProfile.messages, 1);
  assert.equal(session.emojiProfile.messagesWithEmoji, 1);
  assert.equal(session.emojiProfile.totalUnicode, 2);
  assert.equal(session.emojiProfile.totalFaces, 1);
  assert.equal(session.emojiProfile.unicode['😂'], 2);
  assert.equal(Object.values(session.emojiProfile.faces)[0].name, '憨笑');
  assert.equal(session.emojiProfile.members['member-a'].name, '小明');

  // 被叫名字触发回复的消息也会记录；机器人回复本身不增加 emoji 统计，也不会自动贴表情
  const res = await brain.handle(
    groupEvent('大肥鱼 今天好累 🔥', { senderId: 'member-b', senderName: '小红' }),
  );
  assert.equal(res.reply, '好呀。');
  assert.equal(res.sticker, undefined);
  session = await sessions.load('group', 'group-1');
  assert.equal(session.emojiProfile.messages, 2);
  assert.equal(session.emojiProfile.messagesWithEmoji, 2);
  assert.equal(session.emojiProfile.totalUnicode, 3);
  assert.equal(session.emojiProfile.totalFaces, 1);
  assert.equal(session.emojiProfile.members['member-b'].name, '小红');
  assert.equal(session.emojiProfile.members['member-b'].totalEmoji, 1);
  assert.equal(session.messages.at(-1).role, 'assistant');

  // /status 展示学习摘要
  const status = await brain.handle(
    groupEvent('/status', { senderId: 'owner-1', senderName: '主人' }),
  );
  assert.match(status.reply, /群友 emoji\/小黄脸学习记录：已观察 2 条群消息，2 条含 emoji，共 4 次/);
  assert.match(status.reply, /😂×2/);
  assert.match(status.reply, /QQ小黄脸「憨笑」×1/);
  assert.match(status.reply, /小明\(3次\)/);

  // /reset 清空上下文但保留学习记录
  await brain.handle(groupEvent('/reset', { senderId: 'owner-1', senderName: '主人' }));
  session = await sessions.load('group', 'group-1');
  assert.equal(session.messages.length, 0);
  assert.equal(session.emojiProfile.messages, 2);
  assert.equal(session.emojiProfile.unicode['😂'], 2);
});

test('x-opencode-session 按会话隔离且不暴露 openid', async () => {
  const llm = new FakeLLM('嗯。');
  const { brain, llm: fake } = makeBrain({ llm, env: { QQ_C2C_MODE: 'open' } });
  await brain.handle(c2cEvent('你好', { conversationId: 'U-openid-AAA', senderId: 'U-openid-AAA' }));
  const a1 = fake.chatCalls()[0].options.sessionId;
  await brain.handle(c2cEvent('还在吗', { conversationId: 'U-openid-AAA', senderId: 'U-openid-AAA' }));
  const a2 = fake.chatCalls()[1].options.sessionId;
  assert.equal(a1, a2);
  assert.equal(a1.includes('U-openid-AAA'), false);
  assert.equal(a1, brain.llmSessionId('c2c', 'U-openid-AAA'));

  await brain.handle(c2cEvent('你好', { conversationId: 'U-openid-BBB', senderId: 'U-openid-BBB' }));
  const b = fake.chatCalls()[2].options.sessionId;
  assert.notEqual(a1, b);
  assert.match(b, /^mybigfeiyu-[0-9a-f]{32}$/);
});

test('访问控制：非白名单私聊静默，/id 与 /help 始终可用', async () => {
  const llm = new FakeLLM('不该被调用');
  const { brain, llm: fake } = makeBrain({ llm });

  const blocked = await brain.handle(
    c2cEvent('你好', { conversationId: 'stranger-1', senderId: 'stranger-1', senderName: '路人' }),
  );
  assert.equal(blocked, null);
  assert.equal(fake.calls.length, 0);

  const id = await brain.handle(c2cEvent('/id', { conversationId: 'stranger-1', senderId: 'stranger-1' }));
  assert.match(id.reply, /你的 openid（senderId）：stranger-1/);
  assert.match(id.reply, /OWNER_OPENID 追加 stranger-1/);
  assert.match(id.reply, /QQ_C2C_ALLOWLIST 追加 stranger-1/);
  assert.equal(fake.calls.length, 0);

  const help = await brain.handle(c2cEvent('/help', { conversationId: 'stranger-1', senderId: 'stranger-1' }));
  assert.match(help.reply, /\/reset/);
  assert.match(help.reply, /\/id/);
});

test('白名单朋友私聊打上朋友标签，未放行群聊静默，群 /id 给出群 openid', async () => {
  const llm = new FakeLLM('你好呀。');
  const { brain, llm: fake } = makeBrain({
    llm,
    env: { QQ_C2C_ALLOWLIST: 'friend-1', QQ_GROUP_ALLOWLIST: 'group-1' },
  });

  const friend = await brain.handle(c2cEvent('嗨', { conversationId: 'friend-1', senderId: 'friend-1', senderName: '朋友' }));
  assert.equal(friend.reply, '你好呀。');
  const call = fake.chatCalls()[0];
  assert.match(call.messages[0].content, /当前说话者是朋友\/群友，不是已确认的主人/);
  assert.deepEqual(call.messages.at(-1), { role: 'user', content: '[朋友] 嗨' });

  const blockedGroup = await brain.handle(groupEvent('有人吗', { conversationId: 'group-999', senderId: 'member-9', mentioned: true }));
  assert.equal(blockedGroup, null);
  assert.equal(fake.calls.length, 1);

  const groupId = await brain.handle(
    groupEvent('/id', { conversationId: 'group-999', senderId: 'member-9', mentioned: true }),
  );
  assert.match(groupId.reply, /你的 openid（senderId）：member-9/);
  assert.match(groupId.reply, /会话 openid（conversationId）：group-999/);
  assert.match(groupId.reply, /QQ_GROUP_ALLOWLIST 追加 group-999/);
});

test('群聊：未触发消息只记上下文，叫名字或 @ 时带上完整群上下文回复', async () => {
  const llm = new FakeLLM('我觉得吃面不错。');
  const { brain, sessions, llm: fake } = makeBrain({ llm });

  const quiet = await brain.handle(groupEvent('今天中午吃什么', { mentioned: false }));
  assert.equal(quiet, null);
  assert.equal(fake.calls.length, 0);

  const alias = await brain.handle(
    groupEvent('大肥鱼你觉得呢', {
      mentioned: false,
      senderId: 'member-2',
      senderName: '小红',
      rawEventType: 'GROUP_MESSAGE_CREATE',
    }),
  );
  assert.equal(alias.reply, '我觉得吃面不错。');
  assert.equal(alias.meta.trigger, 'alias');

  const call = fake.chatCalls()[0];
  assert.match(call.messages[0].content, /本轮触发：在群里叫了你的名字/);
  const userMessages = call.messages.filter((m) => m.role === 'user').map((m) => m.content);
  assert.deepEqual(userMessages, ['[群友 小明] 今天中午吃什么', '[群友 小红] 大肥鱼你觉得呢']);

  const mention = await brain.handle(
    groupEvent('你们好', {
      mentioned: true,
      rawEventType: 'GROUP_AT_MESSAGE_CREATE',
      senderId: 'owner-1',
      senderName: '群主',
    }),
  );
  assert.equal(mention.meta.trigger, 'mention');
  const secondCall = fake.chatCalls()[1];
  assert.match(secondCall.messages[0].content, /本轮触发：在群里 @ 了你/);
  assert.deepEqual(secondCall.messages.at(-1), { role: 'user', content: '[主人 群主] 你们好' });
  assert.deepEqual(secondCall.messages[0].content.includes('[主人 群主]') === false, true);

  const session = await sessions.load('group', 'group-1');
  assert.equal(session.messages.length, 5);
  assert.equal(session.stats.replies, 2);
});

test('群聊透传群主/管理员/主人身份与引用消息，提示词说明符号含义', async () => {
  const llm = new FakeLLM('来啦来啦。');
  const { brain, llm: fake } = makeBrain({ llm });

  await brain.handle(
    groupEvent('我来啦', { senderId: 'admin-9', senderName: '小红', senderRole: 'admin', mentioned: true }),
  );
  assert.deepEqual(fake.chatCalls()[0].messages.at(-1), { role: 'user', content: '[管理员 小红] 我来啦' });

  await brain.handle(
    groupEvent('早呀', { senderId: 'owner-1', senderName: '阿主', senderRole: 'owner', mentioned: true }),
  );
  assert.equal(fake.chatCalls()[1].messages.at(-1).content, '[主人·群主 阿主] 早呀');

  await brain.handle(
    groupEvent('大家好', { senderId: 'owner-2', senderName: '群主大人', senderRole: 'owner', mentioned: true }),
  );
  assert.equal(fake.chatCalls()[2].messages.at(-1).content, '[群主 群主大人] 大家好');

  await brain.handle(
    groupEvent('同意\n[引用的消息：明天吃火锅]', {
      senderId: 'member-2',
      senderName: '小明',
      senderRole: 'member',
      mentioned: true,
    }),
  );
  const lastCall = fake.chatCalls()[3];
  assert.equal(lastCall.messages.at(-1).content, '[群友 小明] 同意\n[引用的消息：明天吃火锅]');
  assert.match(lastCall.messages[0].content, /\[引用的消息：…\]/);
  assert.match(lastCall.messages[0].content, /\[管理员 昵称\]/);
});

test('群聊自动接话 random：概率、冷却、1h/6h/24h 三重上限与最短长度', async () => {
  let now = 1_000_000;
  let roll = 0;
  const llm = new FakeLLM('是挺热闹的。');
  const { brain, sessions, llm: fake } = makeBrain({
    llm,
    clock: () => now,
    random: () => roll,
    env: {
      QQ_GROUP_CHIME_MODE: 'random',
      QQ_GROUP_CHIME_PROBABILITY: '0.5',
      QQ_GROUP_CHIME_COOLDOWN_SEC: '60',
      QQ_GROUP_CHIME_MAX_PER_HOUR: '1',
      QQ_GROUP_CHIME_MAX_PER_6H: '2',
      QQ_GROUP_CHIME_MAX_PER_24H: '3',
      QQ_GROUP_CHIME_MIN_CHARS: '4',
    },
  });

  const first = await brain.handle(groupEvent('今天天气真不错啊'));
  assert.equal(first?.meta?.trigger, 'auto');
  assert.match(fake.chatCalls()[0].messages[0].content, /自动接话/);
  assert.match(fake.chatCalls()[0].messages[0].content, /\[NO_REPLY\]/);

  now += 10_000;
  roll = 0;
  assert.equal(await brain.handle(groupEvent('确实挺暖和的')), null); // 冷却中
  assert.equal(fake.chatCalls().length, 1);

  now += 55_000; // 距上次发言 65 秒
  roll = 0.9;
  assert.equal(await brain.handle(groupEvent('大家周末去哪玩')), null); // 概率未命中
  assert.equal(fake.chatCalls().length, 1);

  now += 10_000;
  roll = 0;
  assert.equal(await brain.handle(groupEvent('那有没有人一起去看电影')), null); // 1 小时上限 1
  assert.equal(fake.chatCalls().length, 1);

  now = 1_000_000 + 3600_000 + 1; // 超过 1 小时窗口后 1 小时额度恢复
  roll = 0;
  const second = await brain.handle(groupEvent('现在额度应该恢复了吧'));
  assert.equal(second?.meta?.trigger, 'auto');
  assert.equal(fake.chatCalls().length, 2);

  now += 61_000; // 1 小时额度已用，且 6 小时窗口已 2 次
  roll = 0;
  assert.equal(await brain.handle(groupEvent('那家新开的店好吃吗')), null);
  assert.equal(fake.chatCalls().length, 2);

  now = 1_000_000 + 6 * 3600_000 + 1; // 6 小时窗口内只剩 1 次，1 小时窗口为空
  roll = 0;
  const third = await brain.handle(groupEvent('那我们晚上去吃火锅吧'));
  assert.equal(third?.meta?.trigger, 'auto');
  assert.equal(fake.chatCalls().length, 3);

  now = 1_000_000 + 7 * 3600_000 + 2_000; // 1h/6h 都未满，但 24 小时已经 3 次
  roll = 0;
  assert.equal(await brain.handle(groupEvent('再来一条看看二十四小时上限')), null);
  assert.equal(fake.chatCalls().length, 3);

  now = 1_000_000 + 24 * 3600_000 + 1; // 超过 24 小时后恢复
  roll = 0;
  const fourth = await brain.handle(groupEvent('第二天继续聊天'));
  assert.equal(fourth?.meta?.trigger, 'auto');
  assert.equal(fake.chatCalls().length, 4);

  now += 10_000;
  roll = 0;
  assert.equal(await brain.handle(groupEvent('好')), null); // 消息太短
  assert.equal(fake.chatCalls().length, 4);

  const session = await sessions.load('group', 'group-1');
  assert.equal(session.stats.judgeCalls, undefined);
  assert.equal(session.chimeTimes.length, 3); // 24 小时窗口内保留最近 3 次自动接话
});

test('群聊自动接话 llm：用 judge 模型判断，遵守判断间隔，统计判断结果', async () => {
  let now = 1_000_000;
  let judgeText = 'YES';
  const llm = new FakeLLM((_messages, options) => {
    if (options.purpose === 'chime-judge') return { text: judgeText, model: 'judge', usage: null };
    return { text: '是挺热闹的。', model: 'main', usage: null };
  });
  const { brain, sessions, llm: fake } = makeBrain({
    llm,
    clock: () => now,
    env: {
      QQ_GROUP_CHIME_MODE: 'llm',
      QQ_GROUP_CHIME_COOLDOWN_SEC: '0',
      QQ_GROUP_CHIME_MAX_PER_HOUR: '10',
      QQ_GROUP_CHIME_MAX_PER_6H: '10',
      QQ_GROUP_CHIME_MAX_PER_24H: '10',
      QQ_GROUP_CHIME_JUDGE_INTERVAL_SEC: '10',
      OPENCODE_JUDGE_MODEL: 'judge-x',
      QQ_GROUP_CHIME_MIN_CHARS: '2',
    },
  });

  const yes = await brain.handle(groupEvent('周末有人去爬山吗'));
  assert.equal(yes?.meta?.trigger, 'auto');
  const judgeCalls = fake.callsFor('chime-judge');
  assert.equal(judgeCalls.length, 1);
  assert.equal(judgeCalls[0].options.model, 'judge-x');
  assert.equal(judgeCalls[0].options.temperature, 0);
  assert.match(judgeCalls[0].messages[0].content, /当前人设是一位活泼合群/);
  assert.match(judgeCalls[0].messages[0].content, /倾向 YES/);
  assert.match(judgeCalls[0].messages[0].content, /只输出 YES 或 NO/);
  assert.match(judgeCalls[0].messages[1].content, /周末有人去爬山吗/);
  assert.equal(fake.chatCalls().length, 1);

  now += 5_000;
  judgeText = 'YES';
  assert.equal(await brain.handle(groupEvent('我想去香山看看')), null); // 判断间隔内不重复请求
  assert.equal(fake.callsFor('chime-judge').length, 1);

  now += 15_000;
  judgeText = 'NO';
  assert.equal(await brain.handle(groupEvent('不过听说人特别多')), null);
  assert.equal(fake.callsFor('chime-judge').length, 2);
  assert.equal(fake.chatCalls().length, 1);

  now += 15_000;
  judgeText = 'YES';
  const again = await brain.handle(groupEvent('你们谁要一起呀'));
  assert.equal(again?.meta?.trigger, 'auto');
  assert.equal(fake.callsFor('chime-judge').length, 3);
  assert.equal(fake.chatCalls().length, 2);

  const session = await sessions.load('group', 'group-1');
  assert.equal(session.stats.judgeCalls, 3);
  assert.equal(session.stats.judgeYes, 2);
});

test('极低档三重上限与只统计自动接话：@/叫名字不占额度，1小时只自动接1次', async () => {
  const t0 = Date.parse('2027-01-01T00:00:00Z');
  let now = t0;
  const llm = new FakeLLM((_messages, options) => {
    if (options.purpose === 'chime-judge') return { text: 'YES', model: 'judge', usage: null };
    return { text: '鱼鱼来啦～', model: 'main', usage: null };
  });
  const { brain, sessions, llm: fake } = makeBrain({
    llm,
    clock: () => now,
    env: { QQ_GROUP_CHIME_MODE: 'off' },
  });

  // 群友切换到 2 档极低
  const set = await brain.handle(groupEvent('/频率 极低', { senderId: 'member-2', senderName: '小红' }));
  assert.equal(set.meta.level, 2);

  // 先让 @ 回复出现一次：不应占用自动接话额度
  now += 1_000;
  const mention = await brain.handle(
    groupEvent('大肥鱼在吗', { senderId: 'member-2', senderName: '小红', mentioned: true }),
  );
  assert.equal(mention?.reply, '鱼鱼来啦～');
  let session = await sessions.load('group', 'group-1');
  assert.equal(session.chimeTimes.length, 0);

  // 300 秒冷却内即使满足其他条件也不会自动接话
  now += 200_000; // 距上次发言 201 秒 < 300 秒
  assert.equal(await brain.handle(groupEvent('今晚有人一起吃火锅吗', { senderId: 'member-2' })), null);
  assert.equal(fake.callsFor('chime-judge').length, 0);

  // 等冷却/最短长度满足后，第一次自动接话成功
  now += 101_000; // 距上次发言 302 秒 > 300 秒
  const firstAuto = await brain.handle(groupEvent('今晚有人一起吃火锅吗', { senderId: 'member-2' }));
  assert.equal(firstAuto?.meta?.trigger, 'auto');
  session = await sessions.load('group', 'group-1');
  assert.equal(session.chimeTimes.length, 1);
  const firstAutoAt = now;

  // 冷却和判断间隔都满足后，仍被 1 小时上限拦住（不再调用 judge）
  now += 301_000;
  const judgesBefore = fake.callsFor('chime-judge').length;
  assert.equal(await brain.handle(groupEvent('那家新开的火锅店好吃吗', { senderId: 'member-2' })), null);
  assert.equal(fake.callsFor('chime-judge').length, judgesBefore);

  // 超过 1 小时窗口后重新允许 1 次自动接话
  now = firstAutoAt + 3_600_000 + 1_000;
  const secondAuto = await brain.handle(groupEvent('周末大家有空一起去吃火锅吗', { senderId: 'member-2' }));
  assert.equal(secondAuto?.meta?.trigger, 'auto');
  session = await sessions.load('group', 'group-1');
  assert.equal(session.chimeTimes.length, 2);

  // @ 与叫名字（主动 @ 不变）不写入 chimeTimes，不占用自动接话的 6h/24h 额度
  now += 100_000;
  await brain.handle(groupEvent('大肥鱼在不在', { senderId: 'member-2', mentioned: true }));
  session = await sessions.load('group', 'group-1');
  assert.equal(session.chimeTimes.length, 2);
});

test('模型输出 [NO_REPLY] 时保持安静且不写入 assistant 历史', async () => {
  const llm = new FakeLLM('[NO_REPLY]');
  const { brain, sessions } = makeBrain({ llm });
  const result = await brain.handle(c2cEvent('嗯'));
  assert.equal(result, null);
  const session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.messages.length, 1);
  assert.equal(session.messages[0].role, 'user');

  // 群自动接话时模型也可以选择不插话
  const groupLlm = new FakeLLM('[NO_REPLY]');
  const group = makeBrain({
    llm: groupLlm,
    env: {
      QQ_GROUP_CHIME_MODE: 'llm',
      QQ_GROUP_CHIME_COOLDOWN_SEC: '0',
      QQ_GROUP_CHIME_MIN_CHARS: '2',
    },
  });
  groupLlm.handler = (_m, options) =>
    options.purpose === 'chime-judge'
      ? { text: 'YES', model: 'j', usage: null }
      : { text: '[NO_REPLY]', model: 'main', usage: null };
  const silent = await group.brain.handle(groupEvent('嗯嗯'));
  assert.equal(silent, null);
  const gs = await group.sessions.load('group', 'group-1');
  assert.equal(gs.messages.every((m) => m.role === 'user'), true);
});

test('超过上下文上限时压缩旧消息为摘要，摘要进入后续 system prompt', async () => {
  const llm = new FakeLLM((messages, options) => {
    if (options.purpose === 'memory-summary') {
      assert.match(messages[1].content, /【已有摘要】/);
      assert.match(messages[1].content, /我喜欢草莓/);
      return { text: '主人喜欢草莓，最近在修 bug。', model: 'sum', usage: null };
    }
    return { text: '记住啦。', model: 'main', usage: null };
  });
  const { brain, sessions, llm: fake } = makeBrain({
    llm,
    env: { HISTORY_MAX_MESSAGES: '4', HISTORY_KEEP_RECENT: '2', SUMMARY_MAX_CHARS: '500' },
  });

  await brain.handle(c2cEvent('我喜欢草莓'));
  await brain.handle(c2cEvent('今天修了一个 bug'));
  assert.equal(fake.callsFor('memory-summary').length, 0);

  const third = await brain.handle(c2cEvent('你还记得我喜欢什么吗'));
  assert.equal(third.reply, '记住啦。');
  assert.equal(fake.callsFor('memory-summary').length, 1);
  const summaryCall = fake.callsFor('memory-summary')[0];
  assert.match(summaryCall.messages[0].content, /只记录对话中真实出现的信息/);

  const session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.summary, '主人喜欢草莓，最近在修 bug。');
  assert.ok(session.summaryUpdatedAt);
  assert.equal(session.messages.length, 3); // 最近 2 条 + 本轮回复
  assert.equal(session.stats.compactions, 1);
  assert.equal(session.stats.summarized, 1);

  const chatCall = fake.chatCalls()[2];
  assert.match(chatCall.messages[0].content, /主人喜欢草莓，最近在修 bug。/);
  assert.match(chatCall.messages[0].content, /长期记忆摘要/);
  assert.equal(chatCall.messages.some((m) => m.content.includes('我喜欢草莓')), false);
});

test('摘要调用失败时仍正常回复并只保留最近消息', async () => {
  const llm = new FakeLLM((_messages, options) => {
    if (options.purpose === 'memory-summary') {
      throw new LLMError('summary failed', { code: 'UPSTREAM', status: 500, retryable: true });
    }
    return { text: '嗯。', model: 'main', usage: null };
  });
  const { brain, sessions } = makeBrain({
    llm,
    env: { HISTORY_MAX_MESSAGES: '4', HISTORY_KEEP_RECENT: '2' },
  });
  await brain.handle(c2cEvent('一'));
  await brain.handle(c2cEvent('二'));
  const third = await brain.handle(c2cEvent('三'));
  assert.equal(third.reply, '嗯。');
  const session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.summary, '');
  assert.equal(session.messages.length, 3);
  assert.equal(session.stats.summarized, undefined);
});

test('SUMMARY_ENABLED=false 时只截断不调用摘要模型', async () => {
  const llm = new FakeLLM('好。');
  const { brain, sessions, llm: fake } = makeBrain({
    llm,
    env: { HISTORY_MAX_MESSAGES: '4', HISTORY_KEEP_RECENT: '2', SUMMARY_ENABLED: 'false' },
  });
  await brain.handle(c2cEvent('一'));
  await brain.handle(c2cEvent('二'));
  await brain.handle(c2cEvent('三'));
  assert.equal(fake.callsFor('memory-summary').length, 0);
  const session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.summary, '');
  assert.equal(session.messages.length, 3);
});

test('指令：/ping /status /reset 不调用模型；群里只有主人能 /reset', async () => {
  const llm = new FakeLLM('好的。');
  const { brain, sessions, llm: fake } = makeBrain({ llm });

  assert.deepEqual((await brain.handle(c2cEvent('/ping'))).reply, 'pong 🐟');
  const status = await brain.handle(c2cEvent('/status'));
  assert.match(status.reply, /主模型：test-model/);
  assert.match(status.reply, /QQ 私聊/);
  assert.match(status.reply, /当前身份：主人/);
  assert.equal(fake.calls.length, 0);

  await brain.handle(c2cEvent('记住我喜欢草莓'));
  let session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.messages.length, 2);
  const reset = await brain.handle(c2cEvent('/reset'));
  assert.match(reset.reply, /放一边/);
  session = await sessions.load('c2c', 'owner-1');
  assert.deepEqual(session.messages, []);
  assert.equal(fake.chatCalls().length, 1);

  // 群里普通成员不能重置
  await brain.handle(groupEvent('大肥鱼你好', { senderId: 'member-2', senderName: '小红' }));
  const denied = await brain.handle(groupEvent('/reset', { senderId: 'member-2', senderName: '小红' }));
  assert.match(denied.reply, /只有主人/);
  assert.equal((await sessions.load('group', 'group-1')).messages.length, 2);

  // 群主人可以
  const ownerReset = await brain.handle(groupEvent('/reset', { senderId: 'owner-1', senderName: '群主' }));
  assert.match(ownerReset.reply, /放一边/);
  assert.deepEqual((await sessions.load('group', 'group-1')).messages, []);

  // 未知斜杠内容当普通消息交给模型
  const unknown = await brain.handle(c2cEvent('/开心'));
  assert.equal(unknown.reply, '好的。');
  assert.deepEqual(fake.chatCalls().at(-1).messages.at(-1), { role: 'user', content: '[主人] /开心' });
});

test('模型错误：不向 QQ 暴露机主/配置/路径信息，统一提示联系主人并限频', async () => {
  let now = 1_000_000;
  const llm = new FakeLLM(() => {
    throw new LLMError('OpenCode API 认证失败（HTTP 401），C:\\Users\\Zhuoran Tian\\.env 请检查 OPENCODE_API_KEY', {
      status: 401,
      code: 'AUTH',
    });
  });
  const { brain, sessions, llm: fake } = makeBrain({
    llm,
    clock: () => now,
    env: { QQ_C2C_ALLOWLIST: 'friend-1' },
  });

  const first = await brain.handle(c2cEvent('在吗'));
  assert.match(first.reply, /卡了一下/);
  assert.match(first.reply, /联系主人处理/);
  assert.equal(first.reply.includes('OPENCODE_API_KEY'), false);
  assert.equal(first.reply.includes('Zhuoran'), false);
  assert.equal(first.reply.includes('Users'), false);
  assert.equal(first.meta.error, true);
  assert.equal(first.meta.code, 'AUTH');
  assert.equal(first.meta.status, 401);

  const second = await brain.handle(c2cEvent('还在吗'));
  assert.equal(second, null); // 60 秒内不重复提示
  assert.equal(fake.chatCalls().length, 2);

  now += 60_001;
  const third = await brain.handle(c2cEvent('现在呢'));
  assert.match(third.reply, /联系主人处理/);
  assert.equal(third.reply.includes('OPENCODE_API_KEY'), false);

  const session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.messages.every((m) => m.role === 'user'), true);

  // 对朋友同样只给通用提示，不暴露任何配置或机主信息
  const friend = await brain.handle(c2cEvent('嗨', { conversationId: 'friend-1', senderId: 'friend-1' }));
  assert.match(friend.reply, /卡了一下/);
  assert.match(friend.reply, /联系主人处理/);
  assert.equal(friend.reply.includes('OPENCODE_API_KEY'), false);

  // 404 也不再公开 OPENCODE_BASE_URL / OPENCODE_MODEL
  const llm404 = new FakeLLM(() => {
    throw new LLMError('not found', { status: 404, code: 'NOT_FOUND' });
  });
  const b404 = makeBrain({ llm: llm404 });
  const reply404 = await b404.brain.handle(c2cEvent('在吗'));
  assert.match(reply404.reply, /卡了一下/);
  assert.match(reply404.reply, /联系主人处理/);
  assert.equal(reply404.reply.includes('OPENCODE_BASE_URL'), false);
  assert.equal(reply404.reply.includes('OPENCODE_MODEL'), false);
});

test('本地 CLI 事件免访问限制、始终按主人处理，错误直接返回详情', async () => {
  const llm = new FakeLLM('在呢在呢。');
  const { brain, llm: fake } = makeBrain({ llm });
  const result = await brain.handle(cliEvent('在吗'));
  assert.equal(result.reply, '在呢在呢。');
  const call = fake.chatCalls()[0];
  assert.match(call.messages[0].content, /本地终端调试/);
  assert.deepEqual(call.messages.at(-1), { role: 'user', content: '[主人] 在吗' });
  assert.equal((await brain.handle(cliEvent('/status'))).reply.includes('本地终端'), true);

  const failing = makeBrain({
    llm: new FakeLLM(() => {
      throw new LLMError('boom', { code: 'UPSTREAM', status: 500 });
    }),
  });
  const err = await failing.brain.handle(cliEvent('你好'));
  assert.match(err.reply, /^（模型调用失败：boom）/);
});

test('同一会话并发消息被串行处理，第二个请求能看到第一个的回复', async () => {
  let releaseFirst;
  const starts = [];
  const llm = {
    calls: [],
    async chat(messages, options) {
      this.calls.push({ messages, options });
      starts.push(Date.now());
      if (this.calls.length === 1) {
        return new Promise((resolve) => {
          releaseFirst = () => resolve({ text: '第一条回复', model: 'm', usage: null });
        });
      }
      return { text: '第二条回复', model: 'm', usage: null };
    },
  };
  const { brain, sessions } = makeBrain({ llm });
  const p1 = brain.handle(c2cEvent('第一句'));
  await new Promise((resolve) => setTimeout(resolve, 10));
  const p2 = brain.handle(c2cEvent('第二句'));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(llm.calls.length, 1);
  assert.ok(releaseFirst);
  releaseFirst();
  assert.equal((await p1).reply, '第一条回复');
  assert.equal((await p2).reply, '第二条回复');
  assert.equal(llm.calls.length, 2);
  const secondMessages = llm.calls[1].messages;
  const texts = secondMessages.map((m) => m.content);
  assert.ok(texts.includes('[主人] 第一句'));
  assert.ok(texts.includes('[主人] 第二句'));
  assert.ok(secondMessages.some((m) => m.role === 'assistant' && m.content === '第一条回复'));
  const session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.messages.length, 4);
});

test('聊天归档：记录私聊/群聊入站消息与鱼鱼回复，包括未触发的群消息', async () => {
  let now = Date.parse('2026-12-21T08:00:00Z');
  const dir = makeTempDir();
  const archive = new ChatArchive({ dir });
  const llm = new FakeLLM('鱼鱼收到啦～');
  const { brain } = makeBrain({
    llm,
    archive,
    clock: () => now,
    env: { QQ_GROUP_CHIME_MODE: 'off' },
  });

  // 私聊一问一答
  await brain.handle(c2cEvent('今天好累', { messageId: 'm-1' }));
  // 群里没有 @ / 叫名字的消息：仍应归档，但不回复
  const quiet = await brain.handle(
    groupEvent('今天晚上吃什么', {
      messageId: 'm-2',
      senderName: '小明',
      senderRole: 'admin',
    }),
  );
  assert.equal(quiet, null);
  now += 5000;
  // 群里 @ 鱼鱼：入站 + 回复都归档
  const replied = await brain.handle(
    groupEvent('鱼鱼在吗', { messageId: 'm-3', mentioned: true, senderName: '小红', senderRole: 'owner' }),
  );
  assert.equal(replied.meta.trigger, 'mention');
  // CLI 调试对话不进入 QQ 归档
  await brain.handle(cliEvent('本地测试'));

  const rows = await archive.readRange(now - 3600_000, now + 1000);
  assert.equal(rows.length, 5);
  assert.deepEqual(
    rows.map((r) => [r.role, r.scope, r.content]),
    [
      ['user', 'c2c', '今天好累'],
      ['assistant', 'c2c', '鱼鱼收到啦～'],
      ['user', 'group', '今天晚上吃什么'],
      ['user', 'group', '鱼鱼在吗'],
      ['assistant', 'group', '鱼鱼收到啦～'],
    ],
  );
  const quietRow = rows[2];
  assert.equal(quietRow.conversationId, 'group-1');
  assert.equal(quietRow.senderName, '小明');
  assert.equal(quietRow.senderRole, 'admin');
  assert.equal(quietRow.senderLabel, '[管理员 小明]');
  assert.equal(quietRow.messageId, 'm-2');
  const replyRow = rows[4];
  assert.equal(replyRow.trigger, 'mention');
  assert.equal(replyRow.inReplyTo, 'm-3');
  assert.equal(rows[0].isOwner, true);
});

test('经验笔记：/learn 仅主人可用并注入 system prompt；/lessons 查看；/reset 保留', async () => {
  const llm = new FakeLLM('好的。');
  const { brain, sessions, llm: fake } = makeBrain({
    llm,
    env: { LESSONS_MAX_ITEMS: '2', LESSONS_MAX_CHARS: '20' },
  });

  // 群里普通成员不能教
  const denied = await brain.handle(
    groupEvent('/learn 回复简短一点', { senderId: 'member-2', senderName: '小红' }),
  );
  assert.match(denied.reply, /只有主人/);
  const deniedList = await brain.handle(groupEvent('/lessons', { senderId: 'member-2', senderName: '小红' }));
  assert.match(deniedList.reply, /只有主人/);
  assert.deepEqual((await sessions.load('group', 'group-1')).lessons, []);

  // 主人私聊 /learn
  const empty = await brain.handle(c2cEvent('/learn'));
  assert.match(empty.reply, /用法/);
  const learned = await brain.handle(c2cEvent('/learn 在群里回复简短一点，少用波浪线'));
  assert.match(learned.reply, /记在小本本上/);
  assert.match(learned.reply, /在群里回复简短一点/);
  const dup = await brain.handle(c2cEvent('/learn 在群里回复简短一点，少用波浪线'));
  assert.match(dup.reply, /已经记住/);
  assert.equal(fake.calls.length, 0);

  const list = await brain.handle(c2cEvent('/lessons'));
  assert.match(list.reply, /经验笔记（1 条）/);
  assert.match(list.reply, /在群里回复简短一点/);

  // 后续对话 system prompt 带上经验笔记
  await brain.handle(c2cEvent('你好'));
  assert.match(fake.chatCalls()[0].messages[0].content, /本会话经验笔记/);
  assert.match(fake.chatCalls()[0].messages[0].content, /在群里回复简短一点/);

  // 最多保留 2 条，新的挤掉最旧的；每条不超过配置长度
  await brain.handle(c2cEvent('/learn 第二条经验'));
  await brain.handle(c2cEvent('/learn 第三条经验'));
  let session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.lessons.length, 2);
  assert.equal(session.lessons[0], '第二条经验');
  assert.equal(session.lessons[1], '第三条经验');

  // /reset 清空对话但保留经验笔记
  await brain.handle(c2cEvent('/reset'));
  session = await sessions.load('c2c', 'owner-1');
  assert.deepEqual(session.messages, []);
  assert.equal(session.lessons.length, 2);

  // 群里主人（群主）也可以用
  const groupLearned = await brain.handle(
    groupEvent('/learn 群里回复别超过两句', { senderId: 'owner-1', senderName: '群主' }),
  );
  assert.match(groupLearned.reply, /记在小本本上/);
  const groupSession = await sessions.load('group', 'group-1');
  assert.deepEqual(groupSession.lessons, ['群里回复别超过两句']);

  // 关闭学习式自我改进：/learn 拒绝且已有经验不再注入
  const off = makeBrain({
    llm: new FakeLLM('好的。'),
    env: { SELF_IMPROVEMENT_ENABLED: 'false' },
  });
  const seeded = await off.sessions.load('c2c', 'owner-1');
  seeded.lessons = ['旧经验'];
  await off.sessions.save(seeded);
  const closed = await off.brain.handle(c2cEvent('/learn 不应写入'));
  assert.match(closed.reply, /关闭/);
  await off.brain.handle(c2cEvent('在吗'));
  assert.doesNotMatch(off.llm.chatCalls()[0].messages[0].content, /本会话经验笔记/);
  assert.deepEqual((await off.sessions.load('c2c', 'owner-1')).lessons, ['旧经验']);

  // /status 显示归档/分析/经验状态
  const status = await brain.handle(c2cEvent('/status'));
  assert.match(status.reply, /聊天本地归档=开/);
  assert.match(status.reply, /每小时分析=开/);
  assert.match(status.reply, /经验笔记：2 条/);
});

function makeTestStickers() {
  const dir = makeTempDir();
  const items = [
    {
      id: '大肥鱼/101_吃瓜',
      pack: '大肥鱼',
      name: '吃瓜',
      file: 'gif/1.gif',
      emotion: '搞怪',
      tags: ['吃瓜', '围观', '看戏'],
      use: '围观热闹时',
      desc: '大肥鱼捧着西瓜看戏',
    },
    {
      id: '大肥鱼/102_开心',
      pack: '大肥鱼',
      name: '开心',
      file: 'gif/2.gif',
      emotion: '开心',
      tags: ['开心', '庆祝', '好耶'],
      use: '开心庆祝时',
      desc: '大肥鱼开心地蹦跳',
    },
    {
      id: '大肥鱼/103_晚安',
      pack: '大肥鱼',
      name: '晚安',
      file: 'gif/3.gif',
      emotion: '疲惫',
      tags: ['晚安', '睡觉', '休息'],
      use: '准备睡觉时',
      desc: '大肥鱼盖着被子睡觉',
    },
    {
      id: '电棍/急眼',
      pack: '电棍',
      name: '急眼',
      file: 'gif/7.gif',
      emotion: '生气',
      tags: ['急眼', '红温', '破防', '生气'],
      use: '急眼红温时',
      desc: '电棍急眼抓狂',
    },
    {
      id: '电棍/可爱滴捏',
      pack: '电棍',
      name: '可爱滴捏',
      file: 'gif/8.gif',
      emotion: '卖萌',
      tags: ['可爱', '卖萌', '滴捏'],
      use: '夸可爱时',
      desc: '电棍配字可爱滴捏',
    },
    {
      id: '超时空辉夜姬/辉夜姬-0001',
      pack: '超时空辉夜姬',
      name: '辉夜姬-0001',
      file: 'gif/9.gif',
      emotion: '其他',
      tags: ['超时空辉夜姬', '辉夜姬', '超かぐや姫', 'かぐや', '可爱', '贴贴', '日常'],
      use: '聊到超时空辉夜姬时',
      desc: '超时空辉夜姬表情包',
    },
    {
      id: '哈基米/png-love',
      pack: '哈基米',
      name: '比心',
      file: 'gif/10.gif',
      emotion: '喜欢',
      tags: ['哈基米', 'Gemini娘', 'Gemini猫猫', 'Gemini', '猫娘', '猫猫', '紫猫', '比心', '贴贴', '可爱', '喜欢'],
      use: '比心贴贴时',
      desc: '哈基米猫猫比心',
    },
    {
      id: '奶龙/抽象大笑',
      pack: '奶龙',
      name: '抽象大笑',
      file: 'gif/11.gif',
      emotion: '大笑',
      tags: ['奶龙', '奶蛙', '小奶龙', 'Nailong', 'Naiwa', '大笑', '捧腹', '抽象', '搞怪'],
      use: '奶龙捧腹大笑时',
      desc: '奶龙抽象捧腹大笑',
    },
    {
      id: '奶龙/无语',
      pack: '奶龙',
      name: '无语',
      file: 'gif/12.gif',
      emotion: '无语',
      tags: ['奶龙', '奶蛙', '无语', '沉默', '服了', '抽象'],
      use: '奶龙无语时',
      desc: '奶龙无语凝噎',
    },
    {
      id: '维维/自信',
      pack: '维维',
      name: '我觉得这就是一种自信',
      file: 'gif/13.gif',
      emotion: '自信',
      tags: ['维维', 'VV', '张维为', '张维维', '自信', '我觉得这就是一种自信'],
      text: '我觉得这就是一种自信',
      use: '维维自信表情',
      desc: '维维自信语录表情包',
    },
    {
      id: '维维/迎头痛击',
      pack: '维维',
      name: '要给他迎头痛击',
      file: 'gif/14.gif',
      emotion: '生气',
      tags: ['维维', 'VV', '张维为', '迎头痛击', '生气'],
      text: '要给他迎头痛击',
      use: '维维生气表情',
      desc: '维维迎头痛击表情包',
    },
    {
      id: '瑞了么/rlm-001',
      pack: '瑞了么',
      name: '瑞了么-001',
      file: 'gif/15.gif',
      emotion: '卖萌',
      tags: ['瑞了么', '瑞了吗', '瑞幸', '原神', '卖萌', '可爱', 'ruileme'],
      use: '瑞了吗？请你喝！瑞幸联动表情包合集',
      desc: '瑞了么大眼凝视表情 1',
    },
    {
      id: '瑞了么/rlm-002',
      pack: '瑞了么',
      name: '瑞了么-002',
      file: 'gif/16.gif',
      emotion: '卖萌',
      tags: ['瑞了么', '瑞了吗', '瑞幸', '原神', '卖萌', '可爱', 'ruileme'],
      use: '瑞了吗？请你喝！瑞幸联动表情包合集',
      desc: '瑞了么大眼凝视表情 2',
    },
  ];
  const tinyGif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
  for (const item of items) {
    const file = path.join(dir, ...item.file.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, tinyGif);
  }
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ source: 'test', stickers: items }));
  return new StickerStore({ dir });
}

test('表情包：模型带 [表情:关键词] 时挑本地表情，正文/历史/归档正确记录', async () => {
  const stickers = makeTestStickers();
  const archive = new ChatArchive({ dir: makeTempDir() });
  let now = Date.parse('2026-12-21T08:00:00Z');
  let nextReply = '好耶，鱼鱼也来围观～[表情:吃瓜]';
  const llm = new FakeLLM(() => ({ text: nextReply, model: 'm', usage: null }));
  const { brain, sessions, llm: fake } = makeBrain({
    llm,
    stickers,
    archive,
    clock: () => now,
  });

  const result = await brain.handle(c2cEvent('快来看热闹'));
  assert.equal(result.reply, '好耶，鱼鱼也来围观～');
  assert.equal(result.sticker.name, '吃瓜');
  assert.match(result.sticker.path, /1\.gif$/);
  assert.match(result.meta.sticker, /吃瓜/);
  const systemPrompt = fake.chatCalls()[0].messages[0].content;
  assert.match(systemPrompt, /GIF 表情包/);
  assert.match(systemPrompt, /\[表情:关键词\]/);
  assert.match(systemPrompt, /不要每句都加/);
  assert.match(systemPrompt, /GPT娘/);
  assert.match(systemPrompt, /电棍/);
  assert.match(systemPrompt, /超时空辉夜姬/);
  assert.match(systemPrompt, /奶龙/);

  let session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.messages[1].content, '好耶，鱼鱼也来围观～\n[表情:吃瓜]');
  assert.deepEqual(session.recentStickers, ['大肥鱼/101_吃瓜']);
  assert.equal(session.stats.stickersUsed, 1);
  const rows = await archive.readRange(now - 1000, now + 1000);
  const botRow = rows.find((r) => r.role === 'assistant');
  assert.equal(botRow.stickerId, '大肥鱼/101_吃瓜');
  assert.equal(botRow.stickerName, '吃瓜');
  assert.equal(botRow.content, '好耶，鱼鱼也来围观～\n[表情:吃瓜]');

  // 只发表情、没有文字也可以
  now += 1000;
  nextReply = '[表情:开心]';
  const stickerOnly = await brain.handle(c2cEvent('好开心呀'));
  assert.equal(stickerOnly.reply, '');
  assert.equal(stickerOnly.sticker.name, '开心');
  session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.messages.at(-1).content, '[表情:开心]');
  assert.deepEqual(session.recentStickers, ['大肥鱼/101_吃瓜', '大肥鱼/102_开心']);
  assert.equal(session.stats.stickersUsed, 2);

  // 只有 [NO_REPLY] 时仍然保持安静
  nextReply = '[NO_REPLY]';
  const silent = await brain.handle(c2cEvent('不用回'));
  assert.equal(silent, null);
  session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.messages.length, 5); // 只入了 user 消息，无 assistant
});

test('表情包指令：/表情 或 /sticker 直接发图且不调用模型，避免连续重复', async () => {
  const stickers = makeTestStickers();
  const llm = new FakeLLM('聊天回复');
  const { brain, sessions, llm: fake } = makeBrain({ llm, stickers });

  const first = await brain.handle(c2cEvent('/表情 吃瓜'));
  assert.equal(first.reply, '');
  assert.equal(first.sticker.name, '吃瓜');
  assert.equal(first.meta.command, 'sticker');
  assert.equal(fake.calls.length, 0);

  const second = await brain.handle(c2cEvent('/sticker 吃瓜'));
  assert.equal(second.reply, '');
  assert.ok(second.sticker);
  assert.notEqual(second.sticker.id, '大肥鱼/101_吃瓜');

  const any = await brain.handle(c2cEvent('/表情'));
  assert.ok(any.sticker);
  assert.equal(fake.calls.length, 0);
  const session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.recentStickers.length, 3);

  // 群里普通放行成员也能要表情
  const groupSticker = await brain.handle(groupEvent('/表情 晚安', { senderId: 'member-2', senderName: '小红' }));
  assert.equal(groupSticker.sticker.name, '晚安');

  const help = await brain.handle(c2cEvent('/help'));
  assert.match(help.reply, /\/表情 \[关键词\]/);
  assert.match(help.reply, /\/频率 \[档位\]/);
  const status = await brain.handle(c2cEvent('/status'));
  assert.match(status.reply, /表情包：开（已加载 13 张）/);
});

test('表情包：/表情 电棍 xxx（及 Otto 别名/语境）从电棍套组挑图', async () => {
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('/表情 电棍 急眼'));
    assert.equal(r.reply, '');
    assert.equal(r.meta.command, 'sticker');
    assert.equal(r.sticker.pack, '电棍');
    assert.equal(r.sticker.name, '急眼');
  }
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('/表情 Otto 可爱'));
    assert.equal(r.sticker.pack, '电棍');
    assert.equal(r.sticker.name, '可爱滴捏');
  }
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('/表情 急眼'));
    assert.notEqual(r.sticker.pack, '电棍'); // 没带电棍/Otto 时不会混入电棍套组
  }
  {
    const llm = new FakeLLM('急眼什么呀[表情:电棍 急眼]');
    const { brain, llm: fake } = makeBrain({ llm, stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('电棍又急了'));
    assert.equal(r.reply, '急眼什么呀');
    assert.equal(r.sticker.pack, '电棍');
    assert.equal(r.sticker.name, '急眼');
    assert.match(fake.chatCalls()[0].messages[0].content, /\[表情:电棍/);
  }
});

test('活跃度 /频率：查看六档、全员可调、按群持久化并真正影响自动接话', async () => {
  let now = 1_000_000;
  const calls = [];
  const llm = new FakeLLM((messages, options) => {
    calls.push({ messages, options });
    if (options.purpose === 'chime-judge') return { text: 'YES', model: 'm', usage: null };
    return { text: '鱼鱼来啦～', model: 'm', usage: null };
  });
  const { brain, sessions, config } = makeBrain({
    llm,
    clock: () => now,
    env: { QQ_GROUP_CHIME_MODE: 'off' }, // 全局默认关闭自动接话
  });

  // 查看：显示六档（含新增 2 档极低）与当前跟随全局配置
  const info = await brain.handle(groupEvent('/频率'));
  assert.match(info.reply, /当前（本群）：跟随全局配置/);
  assert.match(info.reply, /1\. 安静/);
  assert.match(
    info.reply,
    /2\. 极低 — .*冷却 300 秒，1 小时最多 1 次、6 小时最多 4 次、24 小时最多 12 次，判断间隔 40 秒，最短 4 字/,
  );
  assert.match(info.reply, /3\. 低/);
  assert.match(info.reply, /6\. 拉满/);
  assert.match(info.reply, /\/频率 <1-6 或 档位名>/);
  assert.match(info.reply, /\/频率 默认/);
  assert.match(info.reply, /所有成员都可以用 \/频率/);
  assert.equal(llm.calls.length, 0);

  // 普通群友也可以直接改
  const memberSet = await brain.handle(groupEvent('/频率 高', { senderId: 'member-2', senderName: '小红' }));
  assert.match(memberSet.reply, /5 档「高」/);
  assert.equal(memberSet.meta.level, 5);
  assert.equal((await sessions.load('group', 'group-1')).activityLevel, 5);

  // 群主/管理员可以改
  const adminSet = await brain.handle(
    groupEvent('/频率 低', { senderId: 'member-2', senderName: '小红', senderRole: 'admin' }),
  );
  assert.match(adminSet.reply, /3 档「低」/);
  assert.equal(adminSet.meta.level, 3);
  assert.equal((await sessions.load('group', 'group-1')).activityLevel, 3);

  // 2 档「极低」：1小时最多1次、6小时最多4次、24小时最多12次
  const minimalSet = await brain.handle(
    groupEvent('/频率 极低', { senderId: 'member-2', senderName: '小红', senderRole: 'admin' }),
  );
  assert.match(minimalSet.reply, /2 档「极低」/);
  assert.match(
    minimalSet.reply,
    /冷却 300 秒、1 小时最多 1 次、6 小时最多 4 次、24 小时最多 12 次、判断间隔 40 秒、最短 4 字/,
  );
  assert.equal(minimalSet.meta.level, 2);
  assert.equal((await sessions.load('group', 'group-1')).activityLevel, 2);

  // 主人私聊不能改群档位
  const dmSet = await brain.handle(c2cEvent('/频率 高'));
  assert.match(dmSet.reply, /请在群里发送 \/频率/);

  // 无效档位提示
  const bad = await brain.handle(
    groupEvent('/频率 超级活跃', { senderId: 'owner-1', senderName: '主人', senderRole: 'member' }),
  );
  assert.match(bad.reply, /没有「超级活跃」这个档位/);

  // 主人设置 5 档「高」：即使全局 chimeMode=off，也会开启 llm 自动接话
  const setHigh = await brain.handle(
    groupEvent('/频率 高', { senderId: 'owner-1', senderName: '主人', senderRole: 'member' }),
  );
  assert.match(setHigh.reply, /5 档「高」/);
  let session = await sessions.load('group', 'group-1');
  assert.equal(session.activityLevel, 5);

  // 持久化到磁盘：新 SessionStore 也能读到
  const reloaded = await new (await import('../src/memory/session-store.js')).SessionStore({
    dataDir: config.dataDir,
  }).load('group', 'group-1');
  assert.equal(reloaded.activityLevel, 5);

  // 普通群聊消息现在会触发自动接话
  now += 1000;
  const chime = await brain.handle(groupEvent('今天吃火锅好开心'));
  assert.equal(chime?.reply, '鱼鱼来啦～');
  assert.equal(chime.meta.trigger, 'auto');
  assert.equal(calls.filter((c) => c.options.purpose === 'chime-judge').length, 1);

  // 切到 1 档「安静」：只回 @，不再自动接话
  now += 1000;
  const setQuiet = await brain.handle(
    groupEvent('/频率 1', { senderId: 'owner-1', senderName: '主人', senderRole: 'owner' }),
  );
  assert.match(setQuiet.reply, /1 档「安静」/);
  const beforeJudges = calls.filter((c) => c.options.purpose === 'chime-judge').length;
  now += 1000;
  const silent = await brain.handle(groupEvent('今天吃火锅好开心呀'));
  assert.equal(silent, null);
  assert.equal(calls.filter((c) => c.options.purpose === 'chime-judge').length, beforeJudges);
  // @ 依然必回
  const mention = await brain.handle(groupEvent('大肥鱼在吗', { mentioned: true }));
  assert.equal(mention?.reply, '鱼鱼来啦～');

  // /status 显示当前档位
  const status = await brain.handle(groupEvent('/status', { senderId: 'owner-1', senderName: '主人' }));
  assert.match(status.reply, /群聊自动接话：1 档「安静」/);

  // /频率 默认 恢复跟随全局配置（全局 off）
  const reset = await brain.handle(
    groupEvent('/频率 默认', { senderId: 'owner-1', senderName: '主人', senderRole: 'member' }),
  );
  assert.match(reset.reply, /恢复为跟随全局配置/);
  session = await sessions.load('group', 'group-1');
  assert.equal(session.activityLevel, null);

  // /reset 不会清掉活跃度档位
  await brain.handle(groupEvent('/频率 拉满', { senderId: 'owner-1', senderName: '主人', senderRole: 'member' }));
  assert.equal((await sessions.load('group', 'group-1')).activityLevel, 6);
  await brain.handle(groupEvent('/reset', { senderId: 'owner-1', senderName: '主人', senderRole: 'member' }));
  assert.equal((await sessions.load('group', 'group-1')).activityLevel, 6);
});

test('频率只限制自动接话：@/叫名字/斜线指令不受限，聊天归档与每小时记忆分析照常', async () => {
  const archiveDir = makeTempDir();
  const archive = new ChatArchive({ dir: archiveDir });
  let now = Date.parse('2026-12-21T08:00:00Z');
  const llm = new FakeLLM((_messages, options) => {
    if (options.purpose === 'chime-judge') return { text: 'YES', model: 'm', usage: null };
    return { text: '鱼鱼来啦～', model: 'm', usage: null };
  });
  const { brain, sessions, config } = makeBrain({
    llm,
    archive,
    clock: () => now,
    env: { QQ_GROUP_CHIME_MODE: 'llm' },
  });

  // 切到最低档安静：自动接话完全关闭
  const quiet = await brain.handle(
    groupEvent('/频率 安静', { senderId: 'owner-1', senderName: '主人', senderRole: 'owner' }),
  );
  assert.match(quiet.reply, /1 档「安静」/);

  // 普通消息不自动接话，但仍写入归档与会话上下文
  const skipped = await brain.handle(
    groupEvent('今天吃了火锅', { senderId: 'member-2', senderName: '小红', messageId: 'm-skip' }),
  );
  assert.equal(skipped, null);

  // @ 与叫名字不受频率限制
  const mention = await brain.handle(
    groupEvent('大肥鱼在吗', { senderId: 'member-2', senderName: '小红', mentioned: true, messageId: 'm-mention' }),
  );
  assert.equal(mention?.reply, '鱼鱼来啦～');
  const alias = await brain.handle(
    groupEvent('肥鱼今天吃什么', { senderId: 'member-2', senderName: '小红', messageId: 'm-alias' }),
  );
  assert.equal(alias?.reply, '鱼鱼来啦～');

  // 斜线指令不受频率限制（普通过滤/安静模式下照常执行）
  assert.equal((await brain.handle(groupEvent('/ping', { senderId: 'member-2' }))).reply, 'pong 🐟');
  assert.match((await brain.handle(groupEvent('/菜单', { senderId: 'member-2' }))).reply, /大肥鱼指令菜单/);
  assert.match((await brain.handle(groupEvent('/频率', { senderId: 'member-2' }))).reply, /当前（本群）：1 档「安静」/);
  assert.match((await brain.handle(groupEvent('/表情 吃瓜', { senderId: 'member-2' }))).reply, /表情包还没准备好/);

  // 未触发自动接话的群消息也照常归档
  const rows = await archive.readRange(now - 10_000, now + 10_000);
  assert.ok(rows.some((r) => r.role === 'user' && r.content === '今天吃了火锅'));
  assert.ok(rows.some((r) => r.role === 'user' && r.content === '大肥鱼在吗'));
  assert.ok(rows.some((r) => r.role === 'assistant' && r.content === '鱼鱼来啦～'));

  // 每小时记忆分析照常读取归档并更新记忆，且保留活跃度档位
  const analyzeLlm = new FakeLLM(() => ({
    text: JSON.stringify({ summary: '群里聊了火锅和鱼鱼', lessons: ['群友喜欢聊吃的'] }),
    model: 'm',
    usage: null,
  }));
  const analyzer = new MemoryAnalyzer({ config, llm: analyzeLlm, archive, sessions, logger: null });
  const stats = await analyzer.runOnce({ sinceMs: now - 10_000, untilMs: now + 10_000 });
  assert.equal(stats.failed, 0);
  assert.ok(stats.updated >= 1);
  const session = await sessions.load('group', 'group-1');
  assert.equal(session.summary, '群里聊了火锅和鱼鱼');
  assert.deepEqual(session.lessons, ['群友喜欢聊吃的']);
  assert.equal(session.activityLevel, 1);
});

test('指令：/菜单（/menu）列出所有 /xxx 指令简介，未放行会话也能用且不调用模型', async () => {
  const llm = new FakeLLM('好的。');
  const { brain, llm: fake } = makeBrain({ llm });
  const menu = await brain.handle(c2cEvent('/菜单'));
  assert.equal(menu.meta.command, 'menu');
  assert.match(menu.reply, /大肥鱼指令菜单/);
  for (const cmd of [
    '/id',
    '/help',
    '/菜单',
    '/ping',
    '/status',
    '/reset',
    '/learn',
    '/lessons',
    '/表情',
    '/贴吧笑话',
    '/今日新闻',
    '/今日核爆',
    '/修改人设',
    '/频率',
  ]) {
    assert.ok(menu.reply.includes(cmd), `菜单缺少 ${cmd}`);
  }
  assert.match(menu.reply, /安静/);
  assert.match(menu.reply, /极低/);
  assert.match(menu.reply, /拉满/);
  assert.equal(fake.calls.length, 0);

  const viaAlias = await brain.handle(c2cEvent('/menu'));
  assert.match(viaAlias.reply, /大肥鱼指令菜单/);
  const help = await brain.handle(c2cEvent('/help'));
  assert.match(help.reply, /大肥鱼指令菜单/);

  // 不在白名单里的陌生会话也能查看菜单
  const stranger = await brain.handle(
    c2cEvent('/菜单', { conversationId: 'stranger-menu', senderId: 'stranger-menu' }),
  );
  assert.match(stranger.reply, /\/频率/);
  assert.equal(fake.calls.length, 0);
});

test('指令：/贴吧笑话 用贴吧抽象风格生成笑话，支持主题且清理代码块', async () => {
  let seen = null;
  const llm = new FakeLLM((messages, options) => {
    seen = { messages, options };
    return {
      text: '```\n家人们谁懂啊，今天上班摸鱼被老板抓了，老板问我鱼呢，我说我就是，老板当场给我办了入职。\n```',
      model: 'joke-model',
      usage: null,
    };
  });
  const { brain, llm: fake } = makeBrain({ llm });
  const r = await brain.handle(c2cEvent('/贴吧笑话 加班'));
  assert.equal(r.meta.command, 'tieba');
  assert.equal(r.meta.model, 'joke-model');
  assert.match(r.reply, /家人们谁懂啊/);
  assert.equal(r.reply.includes('```'), false);
  assert.equal(seen.options.purpose, 'tieba-joke');
  assert.equal(seen.options.temperature, 0.95);
  assert.match(seen.messages[0].content, /百度贴吧/);
  assert.match(seen.messages[0].content, /抽象/);
  assert.match(seen.messages[0].content, /40~180 字/);
  assert.match(seen.messages[1].content, /主题：加班/);
  assert.equal(fake.callsFor('tieba-joke').length, 1);

  // 不带主题也可以，使用 /tieba 别名
  const noTopic = await brain.handle(c2cEvent('/tieba'));
  assert.equal(noTopic.meta.command, 'tieba');
  assert.match(seen.messages[1].content, /没有指定主题/);
  assert.equal(fake.callsFor('tieba-joke').length, 2);

  // 模型出错时给出友好降级
  const failing = makeBrain({
    llm: new FakeLLM(() => {
      throw new LLMError('boom', { status: 500, code: 'UPSTREAM' });
    }),
  });
  const err = await failing.brain.handle(c2cEvent('/贴吧笑话'));
  assert.equal(err.meta.error, true);
  assert.match(err.reply, /卡了一下/);

  // 菜单里有 /贴吧笑话 介绍
  const menu = await brain.handle(c2cEvent('/菜单'));
  assert.match(menu.reply, /\/贴吧笑话 \[主题\]/);
});

test('指令：/修改人设 所有放行用户可切换（哈基米/默认），持久化且不影响会话记忆', async () => {
  const root = makeTempDir();
  fs.writeFileSync(
    path.join(root, 'hachimi.md'),
    '---\nname: 哈基米（Gemini 拟人态）\nversion: test\n---\n\n# Role: 哈基米\n\n你是 Gemini 拟人化的星辰猫耳少女“哈基米”，自称“本哈基米”，软萌黏人又傲娇。\n',
    'utf8',
  );
  const llm = new FakeLLM('好的。');
  const { brain, sessions, llm: fake, config } = makeBrain({ llm, rootDir: root });
  const { PersonaStore } = await import('../src/persona.js');

  // 先聊一句积累上下文/记忆
  await brain.handle(c2cEvent('记住我最喜欢草莓'));
  const beforeMessages = (await sessions.load('c2c', 'owner-1')).messages.length;

  // 普通群友也可以切换本群人设（只影响本群）
  const memberSet = await brain.handle(
    groupEvent('/修改人设 哈基米', { senderId: 'member-2', senderName: '小红' }),
  );
  assert.equal(memberSet.meta.command, 'persona');
  assert.equal(memberSet.meta.persona, 'hachimi');
  assert.equal(memberSet.meta.groupOverride, true);
  assert.match(memberSet.reply, /本群人设已切换为「哈基米（Gemini 拟人态）」/);

  // 查看当前与列表
  const list = await brain.handle(c2cEvent('/修改人设'));
  assert.match(list.reply, /当前：测试鱼/);
  assert.match(list.reply, /哈基米（Gemini 拟人态）/);

  // 主人切换到哈基米
  const set = await brain.handle(c2cEvent('/修改人设 哈基米'));
  assert.equal(set.meta.command, 'persona');
  assert.equal(set.meta.persona, 'hachimi');
  assert.match(set.reply, /已切换为「哈基米（Gemini 拟人态）」/);

  // 下一条消息使用哈基米人设；上下文记忆仍然保留
  await brain.handle(c2cEvent('在吗'));
  const system = fake.chatCalls().at(-1).messages[0].content;
  assert.match(system, /星辰猫耳少女/);
  assert.match(system, /本哈基米/);
  assert.equal((await sessions.load('c2c', 'owner-1')).messages.length, beforeMessages + 2);

  // /status 显示当前人设
  const status = await brain.handle(c2cEvent('/status'));
  assert.match(status.reply, /人设：哈基米（Gemini 拟人态）/);

  // 持久化到磁盘：新的 PersonaStore 仍读到哈基米
  const reloaded = await new PersonaStore(config.personaFile, null, {
    stateFile: path.join(config.dataDir, 'persona-state.json'),
  }).get();
  assert.equal(reloaded.presetId, 'hachimi');

  // 未知人设提示
  const unknown = await brain.handle(c2cEvent('/修改人设 不存在的猫'));
  assert.match(unknown.reply, /没有找到「不存在的猫」这个人设/);
  assert.equal((await new PersonaStore(config.personaFile, null, { stateFile: path.join(config.dataDir, 'persona-state.json') }).get()).presetId, 'hachimi');

  // 还原默认：之后不再注入哈基米正文，但记忆仍在
  const reset = await brain.handle(c2cEvent('/修改人设 默认'));
  assert.match(reset.reply, /还原为默认人设「测试鱼」/);
  await brain.handle(c2cEvent('再来一句'));
  const defaultSystem = fake.chatCalls().at(-1).messages[0].content;
  assert.match(defaultSystem, /测试用的大肥鱼/);
  assert.doesNotMatch(defaultSystem, /星辰猫耳少女/);
  assert.ok((await sessions.load('c2c', 'owner-1')).messages.length > beforeMessages);
});

test('人设联动：切换哈基米时默认表情包与本地头像一起切换，还原后恢复大肥鱼', async () => {
  const root = makeTempDir();
  fs.writeFileSync(
    path.join(root, 'persona.md'),
    '---\nname: 测试鱼\nversion: t1\ndefault_stickers: 大肥鱼\navatar: default-avatar.png\n---\n\n你是测试用的大肥鱼，用自然、口语化的方式回答用户。\n',
    'utf8',
  );
  fs.writeFileSync(path.join(root, 'default-avatar.png'), Buffer.from('default-avatar'));
  fs.writeFileSync(path.join(root, 'hachimi-avatar.png'), Buffer.from('hachimi-avatar'));
  fs.writeFileSync(
    path.join(root, 'hachimi.md'),
    '---\nname: 哈基米（Gemini 拟人态）\nversion: test\nself_name: 本哈基米\naliases: 哈基米,hachimi\ndefault_stickers: 哈基米\navatar: hachimi-avatar.png\n---\n\n# Role: 哈基米\n\n你是 Gemini 拟人化的星辰猫耳少女“哈基米”，有蓝紫渐变长发、毛茸茸的猫耳和尾巴，自称“本哈基米”，软萌黏人又傲娇。\n',
    'utf8',
  );
  let nextReply = '好的。';
  const llm = new FakeLLM(() => ({ text: nextReply, model: 'm', usage: null }));
  const stickers = makeTestStickers();
  const { brain, llm: fake, config } = makeBrain({ llm, rootDir: root, stickers });

  // 默认大肥鱼人设：普通关键词默认用大肥鱼套组
  const before = await brain.handle(c2cEvent('/表情 可爱'));
  assert.equal(before.sticker.pack, '大肥鱼');

  // 切换到哈基米：默认表情包与本地形象头像一起切换
  const set = await brain.handle(c2cEvent('/修改人设 哈基米'));
  assert.equal(set.meta.defaultStickers, '哈基米');
  assert.equal(set.meta.avatar, 'hachimi-avatar.png');
  assert.equal(
    set.reply,
    '好哒～人设已切换为「哈基米（Gemini 拟人态）」，接下来聊天生效（不会清空记忆和聊天记录）。',
  );
  assert.doesNotMatch(set.reply, /默认表情包|本地形象|active-avatar|开放平台|官方 API/);
  assert.equal(
    fs.readFileSync(path.join(config.dataDir, 'active-avatar.png'), 'utf8'),
    'hachimi-avatar',
  );

  // /表情 普通关键词默认从哈基米套组挑
  const after = await brain.handle(c2cEvent('/表情 可爱'));
  assert.equal(after.sticker.pack, '哈基米');
  assert.equal(after.sticker.name, '比心');
  // 显式“大肥鱼”仍可切回大肥鱼套组
  const explicitFish = await brain.handle(c2cEvent('/表情 大肥鱼 摸鱼'));
  assert.equal(explicitFish.sticker.pack, '大肥鱼');

  // 模型标记 [表情:关键词] 也走当前默认套组，且系统提示词说明默认套组
  nextReply = '好耶[表情:可爱]';
  const chat = await brain.handle(c2cEvent('主人说要吃大肥鱼，夸夸我'));
  assert.equal(chat.reply, '好耶');
  assert.equal(chat.sticker.pack, '哈基米');
  assert.equal(chat.sticker.name, '比心');
  const system = fake.chatCalls().at(-1).messages[0].content;
  assert.match(system, /默认表情包套组是「哈基米」/);
  assert.match(system, /猫耳和尾巴/);
  assert.match(system, /当前人设锁定：你是「哈基米（Gemini 拟人态）」，自称「本哈基米」/);
  assert.match(system, /普通情绪\/场景关键词只会在当前默认套组「哈基米」里挑/);

  // /status 显示默认表情包（不暴露本地文件路径）
  const st = await brain.handle(c2cEvent('/status'));
  assert.match(st.reply, /- 默认表情包：哈基米\n/);
  assert.doesNotMatch(st.reply, /hachimi-avatar\.png|active-avatar/);

  // 还原默认：默认表情包与头像一起切回大肥鱼
  const reset = await brain.handle(c2cEvent('/修改人设 默认'));
  assert.match(reset.reply, /还原为默认人设「测试鱼」/);
  assert.equal(reset.meta.defaultStickers, '大肥鱼');
  assert.equal(
    fs.readFileSync(path.join(config.dataDir, 'active-avatar.png'), 'utf8'),
    'default-avatar',
  );
  const restored = await brain.handle(c2cEvent('/表情 可爱'));
  assert.equal(restored.sticker.pack, '大肥鱼');
});

test('人设按群切换与拟人模式：本群模仿口吻、其他群/私聊隔离、跟随全局可恢复', async () => {
  const { PersonaStore } = await import('../src/persona.js');
  const root = makeTempDir();
  fs.writeFileSync(
    path.join(root, 'hachimi.md'),
    '---\nname: 哈基米（Gemini 拟人态）\nversion: test\nself_name: 本哈基米\naliases: 哈基米,hachimi\ndefault_stickers: 哈基米\n---\n\n# Role: 哈基米\n\n你是 Gemini 拟人化的星辰猫耳少女“哈基米”，软萌黏人又傲娇。\n',
    'utf8',
  );
  fs.writeFileSync(
    path.join(root, 'niren.md'),
    '---\nname: 拟人（群友口吻）\nversion: test\nself_name: 我\naliases: 拟人,拟人化,niren\nstyle_mode: mimic_group\ndefault_stickers: 大肥鱼\n---\n\n# Role: 拟人（群友口吻）\n\n你是当前群里的拟人模式，按本群群友的集体口吻自然回复，不冒充具体群友。\n',
    'utf8',
  );
  const fake = new FakeLLM('好的。');
  const { brain, sessions, config } = makeBrain({
    llm: fake,
    rootDir: root,
    env: { QQ_GROUP_ALLOWLIST: 'group-1,group-2' },
  });

  // 未单独设置时，群跟随全局默认人设
  await brain.handle(groupEvent('大肥鱼 在吗', { conversationId: 'group-2' }));
  assert.match(fake.chatCalls().at(-1).messages[0].content, /测试用的大肥鱼/);

  // 普通群友也可以在 group-1 切到拟人：只写本群 session.personaId
  const setG1 = await brain.handle(
    groupEvent('/切换人设 拟人', {
      conversationId: 'group-1',
      senderId: 'member-2',
      senderName: '小红',
      senderRole: 'member',
    }),
  );
  assert.equal(setG1.meta.command, 'persona');
  assert.equal(setG1.meta.persona, 'niren');
  assert.equal(setG1.meta.groupOverride, true);
  assert.match(setG1.reply, /本群人设已切换为「拟人（群友口吻）」/);
  assert.equal((await sessions.load('group', 'group-1')).personaId, 'niren');
  assert.equal((await sessions.load('group', 'group-2')).personaId, null);

  // 预置本群风格画像，拟人模式下注入 prompt；其他群不带
  const g1Session = await sessions.load('group', 'group-1');
  g1Session.speechStyle = '群友爱用短句反问、接梗「绷不住了」，吐槽后常带狗头。';
  g1Session.speechStyleUpdatedAt = '2026-12-24T00:00:00.000Z';
  await sessions.save(g1Session);
  await brain.handle(groupEvent('大肥鱼 今天真离谱', { conversationId: 'group-1' }));
  const nirenSystem = fake.chatCalls().at(-1).messages[0].content;
  assert.match(nirenSystem, /拟人模式，按本群群友的集体口吻/);
  assert.match(nirenSystem, /拟人 · 群友口吻/);
  assert.match(nirenSystem, /群友爱用短句反问/);
  assert.match(nirenSystem, /不冒充具体群友/);
  await brain.handle(groupEvent('大肥鱼 今天吃什么', { conversationId: 'group-2' }));
  const g2System = fake.chatCalls().at(-1).messages[0].content;
  assert.match(g2System, /测试用的大肥鱼/);
  assert.doesNotMatch(g2System, /拟人模式，按本群群友/);
  assert.doesNotMatch(g2System, /群友爱用短句反问/);

  // 私聊切换全局默认后：显式设置的 group-1 保持拟人；group-2 跟随全局
  const dmSet = await brain.handle(c2cEvent('/修改人设 哈基米'));
  assert.match(dmSet.reply, /已切换为「哈基米（Gemini 拟人态）」/);
  await brain.handle(groupEvent('大肥鱼 你好', { conversationId: 'group-1' }));
  assert.match(fake.chatCalls().at(-1).messages[0].content, /拟人模式，按本群群友/);
  await brain.handle(groupEvent('大肥鱼 你好', { conversationId: 'group-2' }));
  assert.match(fake.chatCalls().at(-1).messages[0].content, /星辰猫耳少女/);

  // 群内查看：显示本群、全局默认与拟人说明；状态显示风格画像
  const listG1 = await brain.handle(
    groupEvent('/切换人设', { conversationId: 'group-1', senderId: 'owner-1', senderName: '主人' }),
  );
  assert.match(listG1.reply, /本群当前：拟人（群友口吻）/);
  assert.match(listG1.reply, /本群单独设置/);
  assert.match(listG1.reply, /全局默认人设：哈基米（Gemini 拟人态）/);
  assert.match(listG1.reply, /\/切换人设 跟随全局/);
  const statusG1 = await brain.handle(
    groupEvent('/status', { conversationId: 'group-1', senderId: 'owner-1', senderName: '主人' }),
  );
  assert.match(statusG1.reply, /人设：拟人（群友口吻）/);
  assert.match(statusG1.reply, /本群单独设置/);
  assert.match(statusG1.reply, /本群说话风格画像：\d+ 字/);

  // 拟人模式下私聊不注入群聊风格，只给私聊自然口语提示
  await brain.handle(c2cEvent('在吗'));
  const dmSystem = fake.chatCalls().at(-1).messages[0].content;
  assert.doesNotMatch(dmSystem, /群友爱用短句反问/);
  assert.doesNotMatch(dmSystem, /群友说话风格画像（程序/);

  // 清除本群覆盖，恢复跟随全局默认（此时全局是哈基米）
  const inherit = await brain.handle(
    groupEvent('/切换人设 跟随全局', {
      conversationId: 'group-1',
      senderId: 'owner-1',
      senderName: '主人',
    }),
  );
  assert.match(inherit.reply, /恢复跟随全局默认人设「哈基米（Gemini 拟人态）」/);
  assert.equal(inherit.meta.inherited, true);
  assert.equal((await sessions.load('group', 'group-1')).personaId, null);
  await brain.handle(groupEvent('大肥鱼 还在吗', { conversationId: 'group-1' }));
  assert.match(fake.chatCalls().at(-1).messages[0].content, /星辰猫耳少女/);

  // 群里显式切回大肥鱼也可以（只影响本群，不改全局）
  const explicitDefault = await brain.handle(
    groupEvent('/切换人设 大肥鱼', {
      conversationId: 'group-2',
      senderId: 'owner-1',
      senderName: '主人',
    }),
  );
  assert.equal(explicitDefault.meta.persona, 'persona');
  assert.equal((await sessions.load('group', 'group-2')).personaId, 'persona');
  assert.equal((await new PersonaStore(config.personaFile, null, {
    stateFile: path.join(config.dataDir, 'persona-state.json'),
  }).get()).presetId, 'hachimi');
});

test('指令：/瑞了么 从瑞了么套组随机发图，支持别名、关键词与批量原图', async () => {
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('/瑞了么'));
    assert.equal(r.reply, '');
    assert.equal(r.meta.command, 'sticker');
    assert.equal(r.sticker.pack, '瑞了么');
  }
  for (const cmd of ['/瑞了吗', '/瑞幸', '/ruileme', '/表情 瑞了么']) {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent(cmd));
    assert.equal(r.sticker?.pack, '瑞了么', cmd);
  }
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('/瑞了么 2张'));
    assert.equal(r.meta.batch, true);
    assert.equal(r.meta.batchCount, 2);
    assert.equal(r.stickers.length, 2);
    assert.equal(new Set(r.stickers.map((s) => s.id)).size, 2);
    assert.ok(r.stickers.every((s) => s.pack === '瑞了么'));
  }
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('/瑞了么2张 原神'));
    assert.equal(r.meta.batchCount, 2);
    assert.ok(r.stickers.every((s) => s.pack === '瑞了么'));
  }
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('/瑞了么 未知角色词'));
    assert.equal(r.sticker?.pack, '瑞了么'); // 普通关键词没命中时也只在瑞了么套组里随机
  }
});

test('指令：/天气 城市名 查询当前与今日天气，支持别名/用法/容错', async () => {
  const calls = [];
  const days = [
    {
      date: '2026-12-21',
      emoji: '🌤️',
      text: '晴间多云',
      min: -6.1,
      max: 2.3,
      precipitationProbability: 5,
    },
    {
      date: '2026-12-22',
      emoji: '☀️',
      text: '晴',
      min: -4,
      max: 4.4,
      precipitationProbability: 0,
    },
    {
      date: '2026-12-23',
      emoji: '☁️',
      text: '阴',
      min: -1.2,
      max: 5.5,
      precipitationProbability: 20,
    },
  ];
  const sample = {
    city: '北京',
    place: { name: '北京', admin1: '北京市', country: '中国' },
    current: {
      date: '2026-12-21',
      emoji: '🌤️',
      text: '晴间多云',
      temperature: -3.9,
      apparent: -7.5,
      humidity: 51,
      precipitation: 0,
      windSpeed: 0.4,
      windDirection: 277,
    },
    days,
    today: days[0],
    tomorrow: days[1],
    dayAfterTomorrow: days[2],
  };
  const weather = {
    async lookup(city) {
      calls.push(city);
      if (city === '不存在') return { found: false, city, searched: true, webResults: [] };
      if (city === '火星基地') {
        return {
          found: false,
          city,
          searched: true,
          webResults: [{ title: '火星基地_百度百科', snippet: '火星基地是设想中的火星居住设施。' }],
        };
      }
      if (city === '故障') throw new Error('timeout');
      if (city === '姜堰') {
        return {
          found: true,
          data: {
            ...sample,
            city: '姜堰',
            matchedName: '姜堰区',
            matchHint: '已按「姜堰区」自动匹配',
            locationVia: 'nominatim',
          },
        };
      }
      return { found: true, data: { ...sample, city, matchedName: city, matchHint: null, locationVia: 'open-meteo' } };
    },
  };
  const { brain, llm } = makeBrain({ llm: new FakeLLM('不应调用模型'), weather });

  const r = await brain.handle(c2cEvent('/天气 北京'));
  assert.equal(r.meta.command, 'weather');
  assert.equal(r.meta.city, '北京');
  assert.match(r.reply, /北京 12月21日（周一） 当前天气 🌤️ 晴间多云，气温 -4°C（体感 -7°C）/);
  assert.match(r.reply, /今天 12月21日（周一） 🌤️ 晴间多云，-6~2°C，降水概率 5%/);
  assert.match(r.reply, /明天 12月22日（周二） ☀️ 晴，-4~4°C，降水概率 0%/);
  assert.match(r.reply, /后天 12月23日（周三） ☁️ 阴，-1~6°C，降水概率 20%/);
  assert.match(r.reply, /Open-Meteo/);
  assert.equal(llm.chatCalls().length, 0);

  // 同义词 /weather、/查天气，以及末尾带“天气”
  const r2 = await brain.handle(c2cEvent('/weather 上海'));
  assert.equal(r2.meta.city, '上海');
  const r3 = await brain.handle(c2cEvent('/查天气 北京天气'));
  assert.equal(r3.meta.city, '北京');
  assert.deepEqual(calls, ['北京', '上海', '北京']);

  // 群聊普通成员也可用
  const grp = await brain.handle(groupEvent('/天气 北京'));
  assert.equal(grp.meta.command, 'weather');
  assert.match(grp.reply, /北京 12月21日（周一） 当前天气/);

  // 模糊匹配小提示（如 姜堰 → 姜堰区）
  const fuzzy = await brain.handle(c2cEvent('/天气 姜堰'));
  assert.match(fuzzy.reply, /（小提示：已按「姜堰区」自动匹配）/);
  assert.equal(fuzzy.meta.fuzzyHint, '已按「姜堰区」自动匹配');
  assert.equal(fuzzy.meta.locationVia, 'nominatim');

  // 缺城市名 / 找不到城市（联网搜索无结果）/ 联网搜索有结果 / 接口失败
  const usage = await brain.handle(c2cEvent('/天气'));
  assert.match(usage.reply, /用法：\/天气 城市名/);
  const missing = await brain.handle(c2cEvent('/天气 不存在'));
  assert.match(missing.reply, /没有找到城市「不存在」/);
  assert.match(missing.reply, /联网搜索也没有找到可靠结果/);
  assert.equal(missing.meta.found, false);
  assert.equal(missing.meta.searched, true);
  const searched = await brain.handle(c2cEvent('/天气 火星基地'));
  assert.match(searched.reply, /没有找到城市「火星基地」的天气信息，已立即联网搜索/);
  assert.match(searched.reply, /火星基地_百度百科：火星基地是设想中的火星居住设施/);
  assert.equal(searched.meta.searched, true);
  const failed = await brain.handle(c2cEvent('/天气 故障'));
  assert.match(failed.reply, /天气查询失败了/);
  assert.equal(failed.meta.error, true);

  // 菜单包含天气指令
  const menu = await brain.handle(c2cEvent('/菜单'));
  assert.match(menu.reply, /\/天气 城市名/);
});

test('指令：/今日核爆 [关键词] 关键词检索 AI 新闻', async () => {
  const calls = [];
  const news = {
    async pickAiNews(keyword) {
      calls.push(keyword);
      if (keyword === '不存在词') return null;
      return {
        title: `${keyword || 'AI'} 重大进展`,
        desc: '真实新闻摘要',
        source: '量子位',
        link: 'https://example.test/ai-keyword',
      };
    },
    async pickHotNews() {
      return null;
    },
  };
  const llm = new FakeLLM('核弹瘫坐快讯');
  const { brain } = makeBrain({ llm, news });

  const r = await brain.handle(c2cEvent('/今日核爆 OpenAI'));
  assert.equal(calls[0], 'OpenAI');
  assert.equal(r.meta.keyword, 'OpenAI');
  assert.match(r.reply, /核弹瘫坐快讯/);
  assert.match(r.reply, /事实来源：量子位/);
  assert.match(llm.callsFor('ai-nuke-news')[0].messages[1].content, /OpenAI 重大进展/);

  const r2 = await brain.handle(c2cEvent('/核爆 机器人 视频'));
  assert.equal(calls[1], '机器人 视频');
  assert.equal(r2.meta.keyword, '机器人 视频');
  assert.match(r2.reply, /事实来源：量子位/);

  // 关键词无结果时明确提示，不拿无关新闻凑数
  const r3 = await brain.handle(c2cEvent('/今日核爆 不存在词'));
  assert.equal(calls[2], '不存在词');
  assert.match(r3.reply, /没有扒到和「不存在词」相关的 AI 新闻/);
  assert.equal(r3.meta.error, true);
  assert.equal(r3.meta.keyword, '不存在词');

  // 不带关键词时保持原行为
  const r4 = await brain.handle(c2cEvent('/今日核爆 '));
  assert.equal(calls[3], undefined);
  assert.equal('keyword' in r4.meta, false);
  assert.match(r4.reply, /核弹瘫坐快讯/);

  const menu = await brain.handle(c2cEvent('/菜单'));
  assert.match(menu.reply, /\/今日核爆 \[关键词\]/);
});

test('指令：/图图 关键词 联网搜索高清壁纸并推送图片，支持用法/未找到/失败容错', async () => {
  const calls = [];
  const wallpaper = {
    async findImage(keyword) {
      calls.push(keyword);
      if (keyword === '不存在') return { found: false, keyword, reason: 'not_found' };
      if (keyword === '故障') throw new Error('timeout');
      return {
        found: true,
        keyword,
        path: `C:/tmp/tutu-${keyword}.png`,
        format: 'png',
        width: 3840,
        height: 2160,
        bytes: 123456,
        source: 'wallhaven',
        sourceLabel: 'Wallhaven',
        title: 'Wallhaven abc',
        pageUrl: 'https://wallhaven.cc/w/abc',
        imageUrl: 'https://w.wallhaven.cc/full/ab/wallhaven-abc.png',
      };
    },
    async findImages(keyword, count) {
      calls.push(`batch:${keyword}:${count}`);
      if (keyword === '不存在') return { found: false, keyword, results: [], requested: count, reason: 'not_found' };
      const results = Array.from({ length: count }, (_, index) => ({
        found: true,
        keyword,
        path: `C:/tmp/tutu-${keyword}-${index + 1}.png`,
        format: 'jpg',
        width: 2508,
        height: 3541,
        bytes: 100000 + index,
        source: index === 0 ? 'pixiv' : 'wallhaven',
        sourceLabel: index === 0 ? 'Pixiv 画师' : 'Wallhaven',
        title: `作品 ${index + 1}`,
        pageUrl: `https://www.pixiv.net/artworks/${9000 + index}`,
        imageUrl: `https://i.pximg.test/${9000 + index}.jpg`,
      }));
      return { found: true, keyword, results, requested: count };
    },
  };
  const { brain, llm } = makeBrain({ llm: new FakeLLM('不应调用模型'), wallpaper });

  const r = await brain.handle(c2cEvent('/图图 星空 4K'));
  assert.equal(calls[0], '星空 4K');
  assert.equal(r.meta.command, 'tutu');
  assert.equal(r.meta.source, 'wallhaven');
  assert.equal(r.meta.width, 3840);
  assert.equal(r.meta.height, 2160);
  assert.match(r.reply, /图图来啦～「星空 4K」高清壁纸（3840×2160）/);
  assert.match(r.reply, /来源：Wallhaven https:\/\/wallhaven\.cc\/w\/abc/);
  assert.equal(r.image.path, 'C:/tmp/tutu-星空 4K.png');
  assert.equal(r.image.width, 3840);
  assert.equal(r.image.height, 2160);
  assert.equal(r.image.source, 'wallhaven');

  // 别名 /tutu、/找图、/壁纸
  const alias = await brain.handle(c2cEvent('/tutu 猫娘'));
  assert.equal(alias.meta.command, 'tutu');
  assert.match(alias.reply, /「猫娘」高清壁纸/);
  assert.equal((await brain.handle(c2cEvent('/找图 风景'))).meta.keyword, '风景');
  assert.equal((await brain.handle(c2cEvent('/壁纸 原神'))).meta.keyword, '原神');
  assert.deepEqual(calls.slice(0, 4), ['星空 4K', '猫娘', '风景', '原神']);

  const usage = await brain.handle(c2cEvent('/图图'));
  assert.match(usage.reply, /用法：\/图图 关键词/);
  const missing = await brain.handle(c2cEvent('/图图 不存在'));
  assert.match(missing.reply, /没有找到「不存在」合适的高清壁纸/);
  assert.equal(missing.meta.found, false);
  const failed = await brain.handle(c2cEvent('/图图 故障'));
  assert.match(failed.reply, /图图搜索失败了/);
  assert.equal(failed.meta.error, true);

  const menu = await brain.handle(c2cEvent('/菜单'));
  assert.match(menu.reply, /\/图图 <关键词>/);
  assert.equal(llm.chatCalls().length, 0);

  // /图图N张 [关键词]：批量找多张不同图片
  const batch = await brain.handle(c2cEvent('/图图3张 鬼针草'));
  assert.equal(batch.meta.command, 'tutu');
  assert.equal(batch.meta.batch, true);
  assert.equal(batch.meta.batchCount, 3);
  assert.equal(batch.meta.requested, 3);
  assert.equal(batch.images.length, 3);
  assert.equal(batch.image, undefined);
  assert.ok(batch.images.every((img, i) => img.path === `C:/tmp/tutu-鬼针草-${i + 1}.png`));
  assert.match(batch.reply, /图图找到 3\/3 张「鬼针草」/);
  assert.match(batch.reply, /1\. 2508×3541 · Pixiv 画师 https:\/\/www\.pixiv\.net\/artworks\/9000/);
  assert.match(batch.reply, /2\. 2508×3541 · Wallhaven https:\/\/www\.pixiv\.net\/artworks\/9001/);
  const batch2 = await brain.handle(c2cEvent('/图图 2张 鬼针草 猫娘'));
  assert.equal(batch2.meta.batchCount, 2);
  assert.equal(batch2.meta.keyword, '鬼针草 猫娘');
  assert.ok(calls.includes('batch:鬼针草:3'));
  assert.ok(calls.includes('batch:鬼针草 猫娘:2'));
  const invalidCount = await brain.handle(c2cEvent('/图图11张 鬼针草'));
  assert.match(invalidCount.reply, /一次最多发 10 张图图/);
  assert.equal(invalidCount.meta.invalidCount, true);
  const batchUsage = await brain.handle(c2cEvent('/图图3张'));
  assert.match(batchUsage.reply, /用法：\/图图 关键词，或 \/图图3张 关键词/);
  const batchMissing = await brain.handle(c2cEvent('/图图3张 不存在'));
  assert.equal(batchMissing.meta.found, false);
  assert.match(batchMissing.reply, /没有找到「不存在」/);
});

test('指令：/地震速报 获取过去24小时地震并推送速报图与摘要，支持别名/失败容错', async () => {
  const quake = {
    id: 'q4',
    mag: 6.2,
    place: 'Taiwan region',
    time: Date.parse('2026-12-22T05:00:00Z'),
    depth: 12,
  };
  const report = {
    generatedAt: Date.parse('2026-12-22T10:00:00Z'),
    windowStart: Date.parse('2026-12-21T10:00:00Z'),
    chartPath: 'C:/tmp/earthquake-chart.png',
    chartWidth: 1200,
    chartHeight: 760,
    stats: {
      total: 215,
      m25: 29,
      m45: 10,
      m6: 1,
      tsunamiCount: 2,
      maxMag: 6.2,
      maxQuake: quake,
      top: [quake],
    },
  };
  let shouldFail = false;
  const calls = [];
  const earthquake = {
    async generateReport() {
      calls.push('generateReport');
      if (shouldFail) throw new Error('USGS down');
      return report;
    },
  };
  const { brain, llm } = makeBrain({ llm: new FakeLLM('不应调用模型'), earthquake });
  const r = await brain.handle(c2cEvent('/地震速报'));
  assert.equal(calls.length, 1);
  assert.equal(r.meta.command, 'earthquake');
  assert.equal(r.meta.source, 'USGS');
  assert.equal(r.meta.total, 215);
  assert.equal(r.meta.maxMag, 6.2);
  assert.match(r.reply, /过去 24 小时全球地震速报（USGS/);
  assert.match(r.reply, /共 215 次地震：M2\.5\+ 29 次 · M4\.5\+ 10 次 · M6\+ 1 次 · 海啸提示 2 次/);
  assert.match(r.reply, /最强：M6\.2 Taiwan region/);
  assert.equal(r.image.path, 'C:/tmp/earthquake-chart.png');
  assert.equal(r.image.width, 1200);
  assert.equal(r.image.height, 760);
  assert.equal(r.image.name, '过去24小时地震速报图');

  // 别名 /地震、/quake
  const alias = await brain.handle(c2cEvent('/地震'));
  assert.equal(alias.meta.command, 'earthquake');
  const alias2 = await brain.handle(c2cEvent('/quake'));
  assert.equal(alias2.meta.command, 'earthquake');
  assert.equal(calls.length, 3);

  shouldFail = true;
  const failed = await brain.handle(c2cEvent('/地震速报'));
  assert.match(failed.reply, /地震速报获取失败了/);
  assert.equal(failed.meta.error, true);

  const menu = await brain.handle(c2cEvent('/菜单'));
  assert.match(menu.reply, /\/地震速报/);
  assert.equal(llm.chatCalls().length, 0);
});

test('指令：/今日新闻 与 /今日核爆 抓取新闻并改写，附来源，失败时降级', async () => {
  const hotItem = {
    title: '“蛟龙”号迭代升级后7000米级海试成功',
    desc: '相关海试任务顺利完成。',
    source: '财联社',
    link: 'https://example.test/hot-1',
    pubDate: 'Mon, 21 Dec 2026 06:57:29 GMT',
  };
  const aiItem = {
    title: '华为盘古重写三大核心算子！昇腾上最高加速3.5倍，全开源了！',
    desc: '从算得更少转向硬件代价最小。',
    source: '量子位',
    link: 'https://example.test/ai-1',
    pubDate: 'Sun, 20 Dec 2026 13:10:09 +0000',
  };
  const news = {
    pickHotNews: async () => hotItem,
    pickAiNews: async () => aiItem,
  };
  const calls = [];
  const llm = new FakeLLM((messages, options) => {
    calls.push({ messages, options });
    if (options.purpose === 'ai-nuke-news') {
      return {
        text: '```\n刚刚，盘古核弹级发布！AI圈一夜变天，全网核弹瘫坐！\n```',
        model: 'news-model',
        usage: null,
      };
    }
    return {
      text: '鱼鱼刚刷到一条消息：蛟龙号升级后完成 7000 米级海试啦！',
      model: 'news-model',
      usage: null,
    };
  });
  const { brain } = makeBrain({ llm, news });

  const hot = await brain.handle(c2cEvent('/今日新闻'));
  assert.equal(hot.meta.command, 'hotnews');
  assert.equal(hot.meta.model, 'news-model');
  assert.match(hot.reply, /蛟龙号/);
  assert.match(hot.reply, /来源：财联社 https:\/\/example\.test\/hot-1/);
  assert.equal(hot.reply.includes('```'), false);
  assert.equal(calls[0].options.purpose, 'hot-news');
  assert.match(calls[0].messages[0].content, /大肥鱼（鱼鱼）/);
  assert.match(calls[0].messages[1].content, /【新闻标题】“蛟龙”号/);

  const nuke = await brain.handle(c2cEvent('/今日核爆'));
  assert.equal(nuke.meta.command, 'ainuke');
  assert.match(nuke.reply, /核弹瘫坐/);
  assert.match(nuke.reply, /核弹瘫坐风格整活演绎/);
  assert.match(nuke.reply, /事实来源：量子位 https:\/\/example\.test\/ai-1/);
  assert.equal(calls[1].options.purpose, 'ai-nuke-news');
  assert.match(calls[1].messages[0].content, /新智元/);
  assert.match(calls[1].messages[0].content, /核弹瘫坐/);

  // 别名可用
  assert.equal((await brain.handle(c2cEvent('/news'))).meta.command, 'hotnews');
  assert.equal((await brain.handle(c2cEvent('/ainews'))).meta.command, 'ainuke');

  // 新闻源无结果 → 友好提示
  const emptyNews = makeBrain({
    llm,
    news: { pickHotNews: async () => null, pickAiNews: async () => null },
  });
  assert.match((await emptyNews.brain.handle(c2cEvent('/今日新闻'))).reply, /新闻源集体摸了/);
  assert.match((await emptyNews.brain.handle(c2cEvent('/今日核爆'))).reply, /暂时没炸/);

  // 模型改写失败 → 回退原文但保留来源
  const failLlm = new FakeLLM(() => {
    throw new LLMError('boom', { status: 500, code: 'UPSTREAM' });
  });
  const fallbackBrain = makeBrain({ llm: failLlm, news });
  const fallbackHot = await fallbackBrain.brain.handle(c2cEvent('/今日新闻'));
  assert.match(fallbackHot.reply, /蛟龙/);
  assert.match(fallbackHot.reply, /来源：财联社/);
  assert.equal(fallbackHot.meta.fallback, true);
  const fallbackNuke = await fallbackBrain.brain.handle(c2cEvent('/今日核爆'));
  assert.match(fallbackNuke.reply, /盘古/);
  assert.match(fallbackNuke.reply, /事实来源：量子位/);
  assert.equal(fallbackNuke.meta.fallback, true);
});

test('表情包：超时空辉夜姬套组（/表情 辉夜姬 xxx 与上下文触发）', async () => {
  for (const cmd of ['/表情 超时空辉夜姬 可爱', '/表情 辉夜姬 贴贴', '/表情 超かぐや姫', '/sticker kaguya']) {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent(cmd));
    assert.equal(r.reply, '', cmd);
    assert.equal(r.sticker.pack, '超时空辉夜姬', cmd);
    assert.equal(r.sticker.name, '辉夜姬-0001', cmd);
  }
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('/表情 可爱'));
    assert.notEqual(r.sticker.pack, '超时空辉夜姬'); // 普通关键词默认不混入辉夜姬套组
  }
  {
    const llm = new FakeLLM('辉夜姬超可爱[表情:可爱]');
    const { brain } = makeBrain({ llm, stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('超时空辉夜姬里的辉夜姬好可爱'));
    assert.equal(r.reply, '辉夜姬超可爱');
    assert.equal(r.sticker.pack, '大肥鱼'); // 语境提到其它套组也不会抢走当前默认套组
  }
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const help = await brain.handle(c2cEvent('/help'));
    assert.match(help.reply, /超时空辉夜姬/);
  }
});

test('表情包：维维（张维为 / VV）套组（/表情 维维 xxx、别名、批量与模型标记）', async () => {
  for (const cmd of ['/表情 维维 自信', '/表情 VV 自信', '/表情 vv 迎头痛击', '/表情 张维为 迎头痛击', '/表情 张维维 自信', '/表情 维为 自信']) {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent(cmd));
    assert.equal(r.reply, '', cmd);
    assert.equal(r.sticker.pack, '维维', cmd);
  }
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('/表情 维维 自信'));
    assert.equal(r.sticker.name, '我觉得这就是一种自信');
    // 普通关键词不会混入维维套组
    const other = await brain.handle(c2cEvent('/表情 可爱'));
    assert.notEqual(other.sticker.pack, '维维');
  }
  {
    // 批量发送维维原图
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('/表情2张 维维'));
    assert.equal(r.meta.batchCount, 2);
    assert.equal(r.stickers.length, 2);
    assert.ok(r.stickers.every((s) => s.pack === '维维'));
  }
  {
    // 模型标记 [表情:维维 关键词]
    const llm = new FakeLLM('自信！[表情:维维 迎头痛击]');
    const { brain } = makeBrain({ llm, stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('来张维维'));
    assert.equal(r.reply, '自信！');
    assert.equal(r.sticker.pack, '维维');
    assert.equal(r.sticker.name, '要给他迎头痛击');
  }
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const help = await brain.handle(c2cEvent('/菜单'));
    assert.match(help.reply, /维维\(张维为\/VV\)/);
  }
});

test('表情包：奶龙/奶蛙套组（/表情 奶龙 xxx、别名与帮助提示）', async () => {
  for (const cmd of ['/表情 奶龙 大笑', '/表情 乃龙', '/表情 奶蛙 无语', '/表情 小奶龙 捧腹', '/sticker nailong', '/sticker naiwa 抽象']) {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent(cmd));
    assert.equal(r.reply, '', cmd);
    assert.equal(r.sticker.pack, '奶龙', cmd);
  }
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('/表情 奶龙 大笑'));
    assert.equal(r.sticker.name, '抽象大笑');
    const r2 = await brain.handle(c2cEvent('/表情 奶蛙 无语'));
    assert.equal(r2.sticker.name, '无语');
  }
  {
    // 普通关键词不会混入奶龙套组
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('/表情 可爱'));
    assert.notEqual(r.sticker.pack, '奶龙');
  }
  {
    // 模型标记 [表情:奶龙 关键词] 也能发奶龙表情
    const llm = new FakeLLM('奶龙来咯[表情:奶龙 大笑]');
    const { brain } = makeBrain({ llm, stickers: makeTestStickers() });
    const r = await brain.handle(c2cEvent('发个奶龙看看'));
    assert.equal(r.reply, '奶龙来咯');
    assert.equal(r.sticker.pack, '奶龙');
    assert.equal(r.sticker.name, '抽象大笑');
  }
  {
    const { brain } = makeBrain({ llm: new FakeLLM('x'), stickers: makeTestStickers() });
    const help = await brain.handle(c2cEvent('/help'));
    assert.match(help.reply, /奶龙/);
  }
});

test('指令解析：/表情10张 等批量数量前缀与普通关键词兼容', () => {
  assert.deepEqual(parseCommand('/表情10张'), { name: 'sticker', rest: '10张' });
  assert.deepEqual(parseCommand('／表情10张 奶龙 大笑'), { name: 'sticker', rest: '10张 奶龙 大笑' });
  assert.deepEqual(parseCommand('/表情 10张 奶龙'), { name: 'sticker', rest: '10张 奶龙' });
  assert.deepEqual(parseCommand('/表情包3个 奶龙'), { name: 'sticker', rest: '3个 奶龙' });
  assert.deepEqual(parseCommand('/sticker5 奶龙'), { name: 'sticker', rest: '5 奶龙' });
  assert.deepEqual(parseCommand('/表情 奶龙 大笑'), { name: 'sticker', rest: '奶龙 大笑' });
  assert.deepEqual(parseCommand('/图图3张 鬼针草'), { name: 'tutu', rest: '3张 鬼针草' });
  assert.deepEqual(parseCommand('/图图 3张 鬼针草'), { name: 'tutu', rest: '3张 鬼针草' });
  assert.deepEqual(parseCommand('/找图2张 鬼针草 猫娘'), { name: 'tutu', rest: '2张 鬼针草 猫娘' });
  assert.deepEqual(parseCommand('/图图 星空 4K'), { name: 'tutu', rest: '星空 4K' });

  assert.deepEqual(parseStickerCountRequest('10张 奶龙 大笑'), {
    count: 10,
    keyword: '奶龙 大笑',
    explicit: true,
  });
  assert.deepEqual(parseStickerCountRequest('3个'), { count: 3, keyword: '', explicit: true });
  assert.deepEqual(parseStickerCountRequest('5 奶龙'), { count: 5, keyword: '奶龙', explicit: true });
  assert.deepEqual(parseStickerCountRequest('奶龙 大笑'), {
    count: 1,
    keyword: '奶龙 大笑',
    explicit: false,
  });
  assert.equal(parseStickerCountRequest('').count, 1);
});

test('表情包：/表情N张 批量发送多张原图（不拼图），最多 30 张', async () => {
  const stickers = makeTestStickers();
  const { brain, sessions } = makeBrain({ llm: new FakeLLM('x'), stickers });

  // 默认套装 /表情2张：挑 2 张原图（各自独立路径，不做拼图）
  const batch = await brain.handle(c2cEvent('/表情2张'));
  assert.equal(batch.reply, '');
  assert.equal(batch.sticker, undefined);
  assert.equal(batch.meta.command, 'sticker');
  assert.equal(batch.meta.batch, true);
  assert.equal(batch.meta.batchCount, 2);
  assert.equal(batch.stickers.length, 2);
  assert.equal(new Set(batch.stickers.map((s) => s.id)).size, 2);
  assert.ok(batch.stickers.every((s) => fs.existsSync(s.path)));
  assert.ok(batch.stickers.every((s) => /gif[\\/]\d+\.gif$/.test(s.path)));
  const session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.stats.stickersUsed, 2);
  assert.equal(session.recentStickers.length, 2);
  assert.notEqual(session.recentStickers[0], session.recentStickers[1]);

  // 指定套组 + 无空格写法 /表情2张 奶龙：挑中奶龙套组 2 张原图
  const nl = await brain.handle(c2cEvent('/表情2张 奶龙'));
  assert.equal(nl.meta.batchCount, 2);
  assert.equal(nl.stickers.length, 2);
  assert.ok(nl.stickers.every((s) => s.pack === '奶龙'));
  assert.deepEqual(
    nl.stickers.map((s) => s.id).sort(),
    ['奶龙/无语', '奶龙/抽象大笑'].sort(),
  );

  // 带具体关键词时只挑匹配项：测试集里「奶龙 大笑」只有 1 张 → 直接发单张原图
  {
    const fresh = makeBrain({ llm: new FakeLLM('x'), stickers });
    const single = await fresh.brain.handle(c2cEvent('/表情10张 奶龙 大笑'));
    assert.equal(single.reply, '');
    assert.equal(single.meta.batchCount, 1);
    assert.equal(single.meta.batch, false);
    assert.equal(single.stickers, undefined);
    assert.equal(single.sticker.name, '抽象大笑');
    assert.match(single.sticker.path, /11\.gif$/);

    // /表情1张 与单张行为一致
    const one = await fresh.brain.handle(c2cEvent('/表情1张 奶龙 无语'));
    assert.equal(one.meta.batchCount, 1);
    assert.equal(one.sticker.name, '无语');
  }

  // 超过上限 / 非法数量
  const tooMany = await brain.handle(c2cEvent('/表情31张 奶龙'));
  assert.match(tooMany.reply, /一次最多发 30 张/);
  assert.equal(tooMany.meta.invalidCount, true);
  const zero = await brain.handle(c2cEvent('/表情0张'));
  assert.match(zero.reply, /1~30/);
  assert.equal(zero.meta.invalidCount, true);

  // 30 张上限命令可解析（新会话避开最近使用后，测试集默认套组 3 张 → 发 3 张原图）
  {
    const freshMax = makeBrain({ llm: new FakeLLM('x'), stickers });
    const max = await freshMax.brain.handle(c2cEvent('/表情30张'));
    assert.equal(max.meta.batchCount, 3);
    assert.equal(max.meta.requested, 30);
    assert.equal(max.stickers.length, 3);
    assert.ok(max.stickers.every((s) => fs.existsSync(s.path)));
  }
});

test('关闭表情包时：提示词不提供标记能力，模型误写标记也会被剥离', async () => {
  const llm = new FakeLLM('好的～[表情:吃瓜]');
  const { brain, llm: fake } = makeBrain({
    llm,
    stickers: makeTestStickers(),
    env: { STICKER_ENABLED: 'false' },
  });
  const result = await brain.handle(c2cEvent('嗨'));
  assert.equal(result.reply, '好的～');
  assert.equal(result.sticker, undefined);
  const systemPrompt = fake.chatCalls()[0].messages[0].content;
  assert.doesNotMatch(systemPrompt, /\[表情:关键词\]/);
  const cmd = await brain.handle(c2cEvent('/表情'));
  assert.match(cmd.reply, /表情包还没准备好/);
});

test('指令：/唱歌 与别名 /点歌 解析', () => {
  assert.deepEqual(parseCommand('/唱歌 雨爱 杨丞琳'), { name: 'sing', rest: '雨爱 杨丞琳' });
  assert.deepEqual(parseCommand('/点歌 晴天'), { name: 'sing', rest: '晴天' });
  assert.deepEqual(parseCommand('/sing 后来'), { name: 'sing', rest: '后来' });
});

test('指令：/唱歌 无歌名给出用法，不调用语音服务', async () => {
  let calls = 0;
  const voice = {
    async sing() {
      calls += 1;
      return { path: '/tmp/x.silk' };
    },
  };
  const { brain } = makeBrain({ voice });
  const usage = await brain.handle(c2cEvent('/唱歌'));
  assert.equal(usage.meta.command, 'sing');
  assert.equal(usage.meta.usage, true);
  assert.match(usage.reply, /用法：\/唱歌 歌名/);
  assert.equal(usage.voice, undefined);
  assert.equal(calls, 0);
});

test('指令：/唱歌 调用语音服务并返回文本+语音路径，缓存命中提示', async () => {
  const requests = [];
  const voice = {
    async sing(song, options) {
      requests.push({ song, hasSignal: Boolean(options?.signal) });
      return {
        path: 'C:/data/voice/cache/abc.silk',
        title: '雨爱 杨丞琳 无损',
        artist: '音乐小铁匠',
        bvid: 'BV1test',
        durationSec: 44.98,
        cached: false,
      };
    },
  };
  const { brain, llm: fake, sessions } = makeBrain({ voice });
  const result = await brain.handle(c2cEvent('/唱歌   雨爱    杨丞琳 '));
  assert.equal(fake.chatCalls().length, 0);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].song, '雨爱 杨丞琳');
  assert.equal(result.meta.command, 'sing');
  assert.equal(result.meta.song, '雨爱 杨丞琳');
  assert.equal(result.meta.cached, false);
  assert.equal(result.meta.bvid, 'BV1test');
  assert.match(result.reply, /大肥鱼翻唱《雨爱 杨丞琳》/);
  assert.match(result.reply, /约 45 秒/);
  assert.equal(result.voice.path, 'C:/data/voice/cache/abc.silk');
  assert.equal(result.voice.durationSec, 45);
  assert.equal(result.voice.cached, false);
  assert.equal(result.voice.bvid, 'BV1test');
  assert.equal(result.voice.name, '大肥鱼翻唱-雨爱 杨丞琳');

  const session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.messages.length, 0); // 指令不写入聊天上下文

  const cachedVoice = {
    async sing() {
      return {
        path: 'C:/data/voice/cache/abc.silk',
        title: '雨爱',
        artist: '杨丞琳',
        bvid: 'BV1test',
        durationSec: 45,
        cached: true,
      };
    },
  };
  const cachedBrain = makeBrain({ voice: cachedVoice }).brain;
  const cached = await cachedBrain.handle(groupEvent('/唱歌 雨爱'));
  assert.equal(cached.meta.cached, true);
  assert.equal(cached.voice.cached, true);
  assert.match(cached.reply, /缓存版/);
});

test('指令：/唱歌 关闭时友好提示；找不到/未就绪/超时/其他错误分别回复', async () => {
  const disabled = makeBrain({
    env: { VOICE_ENABLED: 'false' },
    voice: { async sing() { throw new Error('should not call'); } },
  }).brain;
  const disabledResult = await disabled.handle(c2cEvent('/唱歌 雨爱'));
  assert.equal(disabledResult.meta.command, 'sing');
  assert.equal(disabledResult.meta.disabled, true);
  assert.match(disabledResult.reply, /唱歌功能现在没开/);

  const makeErrorBrain = (code) =>
    makeBrain({
      voice: {
        async sing() {
          const err = new Error(`simulated ${code}`);
          err.code = code;
          throw err;
        },
      },
    }).brain;

  const notFound = await makeErrorBrain('NOT_FOUND').handle(c2cEvent('/唱歌 不存在的歌'));
  assert.equal(notFound.meta.found, false);
  assert.match(notFound.reply, /没找到《不存在的歌》/);

  const unavailable = await makeErrorBrain('VOICE_UNAVAILABLE').handle(c2cEvent('/唱歌 雨爱'));
  assert.equal(unavailable.meta.error, true);
  assert.match(unavailable.reply, /声卡还没装好/);

  const timeout = await makeErrorBrain('TIMEOUT').handle(c2cEvent('/唱歌 雨爱'));
  assert.equal(timeout.meta.error, true);
  assert.match(timeout.reply, /唱得有点久/);

  const other = await makeErrorBrain('WORKER_FAILED').handle(c2cEvent('/唱歌 雨爱'));
  assert.equal(other.meta.error, true);
  assert.match(other.reply, /这次没唱好/);

  // 任何底层报错（含本机路径/用户名/密钥）都不得透出发到 QQ 的提示
  const leaky = makeBrain({
    voice: {
      async sing() {
        const err = new Error(
          'RVC 换声失败：C:\\Users\\Zhuoran Tian\\.cache\\model.pth E:\\GitHub_SYNC\\MyBigFeiyu\\x.log secret-key-123456',
        );
        err.code = 'WORKER_FAILED';
        throw err;
      },
    },
  }).brain;
  const leakyReply = await leaky.handle(c2cEvent('/唱歌 雨爱'));
  assert.match(leakyReply.reply, /这次没唱好/);
  assert.equal(
    /Zhuoran|Users|\.cache|GitHub_SYNC|MyBigFeiyu|model\.pth|secret-key-123456/i.test(leakyReply.reply),
    false,
  );
});

test('指令菜单与状态展示 /唱歌 与翻唱语音', async () => {
  const voice = {
    async sing() {
      return { path: '/tmp/a.silk', durationSec: 45, cached: true };
    },
  };
  const { brain } = makeBrain({ voice });
  const menu = await brain.handle(c2cEvent('/菜单'));
  assert.match(menu.reply, /\/唱歌 <歌名>/);
  assert.match(menu.reply, /用当前唱歌音色翻唱/);
  assert.match(menu.reply, /yousa/);
  const status = await brain.handle(c2cEvent('/status'));
  assert.match(status.reply, /翻唱语音：开/);
});

test('指令：/唱歌全曲 解析与别名（含无空格、/唱歌 全曲 写法）', () => {
  assert.deepEqual(parseCommand('/唱歌全曲 雨爱 杨丞琳'), { name: 'singfull', rest: '雨爱 杨丞琳' });
  assert.deepEqual(parseCommand('/唱歌全曲雨爱'), { name: 'singfull', rest: '雨爱' });
  assert.deepEqual(parseCommand('/唱歌全曲：雨爱'), { name: 'singfull', rest: '雨爱' });
  assert.deepEqual(parseCommand('/唱歌完整版 晴天'), { name: 'singfull', rest: '晴天' });
  assert.deepEqual(parseCommand('/singfull 后来'), { name: 'singfull', rest: '后来' });
  assert.deepEqual(parseCommand('/唱歌 全曲 雨爱'), { name: 'sing', rest: '全曲 雨爱' });
  assert.deepEqual(parseCommand('/唱歌'), { name: 'sing', rest: '' });
});

test('指令：/唱歌全曲 无歌名给完整版用法，不调用语音服务', async () => {
  let calls = 0;
  const voice = {
    async sing() {
      calls += 1;
      return { path: '/tmp/x.silk' };
    },
  };
  const { brain } = makeBrain({ voice });
  const usage = await brain.handle(groupEvent('/唱歌全曲'));
  assert.equal(usage.meta.command, 'singfull');
  assert.equal(usage.meta.full, true);
  assert.equal(usage.meta.usage, true);
  assert.match(usage.reply, /用法：\/唱歌全曲 歌名/);
  assert.match(usage.reply, /整首完整版/);
  assert.equal(usage.voice, undefined);
  assert.equal(calls, 0);
});

test('指令：/唱歌全曲 调用语音服务 full=true，返回完整版文案与时长', async () => {
  const requests = [];
  const voice = {
    async sing(song, options) {
      requests.push({ song, full: options?.full, hasSignal: Boolean(options?.signal) });
      return {
        path: 'C:/data/voice/cache/full.silk',
        title: '雨爱 完整版',
        artist: '音乐小铁匠',
        bvid: 'BV1full',
        durationSec: 261.98,
        full: true,
        cached: true,
      };
    },
  };
  const { brain } = makeBrain({ voice });
  const result = await brain.handle(c2cEvent('/唱歌全曲  雨爱   杨丞琳 '));
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0], { song: '雨爱 杨丞琳', full: true, hasSignal: false });
  assert.equal(result.meta.command, 'singfull');
  assert.equal(result.meta.full, true);
  assert.equal(result.meta.cached, true);
  assert.equal(result.meta.durationSec, 262);
  assert.match(result.reply, /全曲唱好啦/);
  assert.match(result.reply, /《雨爱 杨丞琳》完整版/);
  assert.match(result.reply, /约 4 分 22 秒/);
  assert.match(result.reply, /直接发缓存版/);
  assert.equal(result.voice.path, 'C:/data/voice/cache/full.silk');
  assert.equal(result.voice.full, true);
  assert.equal(result.voice.durationSec, 262);
  assert.equal(result.voice.name, '大肥鱼全曲翻唱-雨爱 杨丞琳');

  // /唱歌 全曲 歌名 等价走完整版
  const inlineRequests = [];
  const inlineBrain = makeBrain({
    voice: {
      async sing(song, options) {
        inlineRequests.push({ song, full: options?.full });
        return {
          path: 'C:/data/voice/cache/full2.silk',
          bvid: 'BV1full',
          durationSec: 261.98,
          cached: false,
        };
      },
    },
  }).brain;
  const inline = await inlineBrain.handle(c2cEvent('/唱歌 全曲 雨爱'));
  assert.deepEqual(inlineRequests, [{ song: '雨爱', full: true }]);
  assert.equal(inline.meta.command, 'singfull');
  assert.equal(inline.voice.full, true);
  assert.match(inline.reply, /完整版/);
  // 原 `/唱歌` 仍保持片段模式
  const clipBrain = makeBrain({
    voice: {
      async sing(song, options) {
        assert.equal(options.full, false);
        return { path: 'C:/data/voice/cache/clip.silk', bvid: 'BV1clip', durationSec: 45, cached: false };
      },
    },
  }).brain;
  const clip = await clipBrain.handle(c2cEvent('/唱歌 雨爱'));
  assert.equal(clip.meta.command, 'sing');
  assert.equal(clip.meta.full, false);
  assert.equal(clip.voice.full, false);
  assert.match(clip.reply, /唱好啦/);
});

test('指令菜单与状态展示 /唱歌全曲 完整版', async () => {
  const { brain } = makeBrain({ voice: { async sing() { return {}; } } });
  const menu = await brain.handle(c2cEvent('/菜单'));
  assert.match(menu.reply, /\/唱歌全曲 <歌名>/);
  assert.match(menu.reply, /整首完整版/);
  const status = await brain.handle(c2cEvent('/status'));
  assert.match(status.reply, /\/唱歌全曲 整首完整版/);
});
