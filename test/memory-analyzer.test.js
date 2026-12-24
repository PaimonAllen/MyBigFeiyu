import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChatArchive } from '../src/memory/chat-archive.js';
import { SessionStore } from '../src/memory/session-store.js';
import {
  MemoryAnalyzer,
  cleanLessonList,
  parseAnalysisPayload,
} from '../src/memory/memory-analyzer.js';
import { FakeLLM, makeTestConfig } from './helpers.js';

function setup({ env = {}, handler } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-mem-'));
  const { config } = makeTestConfig(env, root);
  const archive = new ChatArchive({ dir: config.chatArchiveDir });
  const sessions = new SessionStore({ dataDir: config.dataDir });
  const llm = new FakeLLM(handler);
  let now = Date.parse('2026-12-21T10:00:00Z');
  const analyzer = new MemoryAnalyzer({
    config,
    llm,
    archive,
    sessions,
    logger: null,
    now: () => now,
  });
  return {
    root,
    config,
    archive,
    sessions,
    llm,
    analyzer,
    get now() {
      return now;
    },
    setNow(v) {
      now = v;
    },
  };
}

function rec(ts, role, conversationId, content, extra = {}) {
  return {
    ts,
    role,
    platform: 'qq',
    scope: 'group',
    conversationId,
    senderId: role === 'assistant' ? 'bot' : 'M1',
    senderName: role === 'assistant' ? '鱼鱼' : '小明',
    senderRole: role === 'assistant' ? null : 'member',
    senderLabel: role === 'assistant' ? '[鱼鱼]' : '[群友 小明]',
    isOwner: false,
    content,
    ...extra,
  };
}

test('cleanLessonList 去重、去列表符号并限制条数与长度', () => {
  const out = cleanLessonList(
    ['- 回复简短一点', '• 回复简短一点', '  喜欢被叫鱼鱼  ', '', 123, 'a'.repeat(120)],
    { maxItems: 2, maxChars: 20 },
  );
  assert.equal(out.length, 2);
  assert.equal(out[0], '回复简短一点');
  assert.equal(out[1], '喜欢被叫鱼鱼');
  assert.equal(cleanLessonList(['1. 第一条', '2) 第二条'], { maxItems: 5, maxChars: 20 })[0], '第一条');
});

test('parseAnalysisPayload 解析 JSON、代码块与文本兜底', () => {
  const ok = parseAnalysisPayload('{"summary":"摘要内容","lessons":["- 经验一","经验一","经验二"]}', {
    maxSummaryChars: 100,
    maxItems: 5,
    maxLessonChars: 20,
  });
  assert.equal(ok.parsed, true);
  assert.equal(ok.summary, '摘要内容');
  assert.deepEqual(ok.lessons, ['经验一', '经验二']);

  const fenced = parseAnalysisPayload('说明\n```json\n{"summary":"  fenced  ","lessons":[]}\n```', {
    maxSummaryChars: 100,
  });
  assert.equal(fenced.parsed, true);
  assert.equal(fenced.summary, 'fenced');
  assert.deepEqual(fenced.lessons, []);
  assert.equal(fenced.speechStyle, null);

  const styled = parseAnalysisPayload(
    JSON.stringify({ summary: '摘要', lessons: [], speechStyle: '  群友爱用短句「绷不住了」  ' }),
    { maxSpeechStyleChars: 30 },
  );
  assert.equal(styled.speechStyle, '群友爱用短句「绷不住了」');
  const trimmedStyle = parseAnalysisPayload(
    JSON.stringify({ summary: '摘要', speechStyle: 'a'.repeat(40) }),
    { maxSpeechStyleChars: 10 },
  );
  assert.ok(trimmedStyle.speechStyle.length <= 10);

  const fallback = parseAnalysisPayload('普通文本摘要', { maxSummaryChars: 4 });
  assert.equal(fallback.parsed, false);
  assert.equal(fallback.summary, '普通文…');
  assert.equal(fallback.lessons, null);
  assert.equal(fallback.speechStyle, null);
  assert.equal(parseAnalysisPayload('   ').summary, '');
});

test('runOnce 按会话分析聊天归档，更新摘要与经验笔记并保存状态', async () => {
  const summaryFor = (conv) => `新摘要-${conv}`;
  const ctx = setup({
    env: { OPENCODE_SUMMARY_MODEL: 'summary-model', LESSONS_MAX_ITEMS: '3' },
    handler: (messages, options) => {
      assert.equal(options.purpose, 'hourly-memory');
      assert.equal(options.model, 'summary-model');
      assert.ok(options.maxTokens >= 4000, '推理模型需为 reasoning + JSON 输出留足 maxTokens');
      assert.match(options.sessionId, /^mybigfeiyu-mem-[0-9a-f]{32}$/);
      const content = messages[1].content;
      if (content.includes('新聊天记录') && content.includes('今天吃火锅')) {
        return {
          text: JSON.stringify({
            summary: summaryFor('A'),
            lessons: ['- 主人喜欢简短回复', '群聊氛围轻松时可主动接话', '主人喜欢简短回复'],
          }),
          model: 'summary-model',
          usage: null,
        };
      }
      return {
        text: JSON.stringify({ summary: summaryFor('B'), lessons: ['B群喜欢聊美食'] }),
        model: 'summary-model',
        usage: null,
      };
    },
  });

  // 预置 group-A 旧记忆
  const oldA = await ctx.sessions.load('group', 'group-A');
  oldA.summary = '旧摘要A';
  oldA.lessons = ['旧经验'];
  await ctx.sessions.save(oldA);
  const oldC = await ctx.sessions.load('group', 'group-C');
  oldC.summary = '旧摘要C';
  await ctx.sessions.save(oldC);

  const t = ctx.now;
  await ctx.archive.append(rec(t - 50_000, 'user', 'group-A', '以后回复简短一点', { isOwner: true, senderRole: 'owner', senderName: '阿主' }));
  await ctx.archive.append(rec(t - 40_000, 'assistant', 'group-A', '好呀～'));
  await ctx.archive.append(rec(t - 30_000, 'user', 'group-A', '今天吃火锅'));
  await ctx.archive.append(rec(t - 20_000, 'user', 'group-B', '这家店好好吃'));
  await ctx.archive.append(rec(t - 10_000, 'assistant', 'group-B', '哇鱼鱼也想吃！'));
  await ctx.archive.append(rec(t - 5_000, 'user', 'group-C', '只有一条'));

  const stats = await ctx.analyzer.runOnce({ sinceMs: t - 60_000, untilMs: t });
  assert.deepEqual(stats, { enabled: true, records: 6, conversations: 3, updated: 2, skipped: 1, failed: 0 });
  assert.equal(ctx.llm.callsFor('hourly-memory').length, 2);

  const callA = ctx.llm.callsFor('hourly-memory').find((c) => c.messages[1].content.includes('今天吃火锅'));
  assert.ok(callA, 'group-A 应被分析');
  assert.match(callA.messages[1].content, /【已有摘要】\n旧摘要A/);
  assert.match(callA.messages[1].content, /- 旧经验/);
  assert.match(callA.messages[1].content, /\[主人·群主 阿主\]：以后回复简短一点/);
  assert.match(callA.messages[1].content, /鱼鱼：好呀～/);
  assert.match(callA.messages[0].content, /JSON/);
  assert.match(callA.messages[0].content, /不写入密码、密钥/);

  const store2 = new SessionStore({ dataDir: ctx.config.dataDir });
  const a = await store2.load('group', 'group-A');
  assert.equal(a.summary, '新摘要-A');
  assert.ok(a.summaryUpdatedAt);
  assert.deepEqual(a.lessons, ['主人喜欢简短回复', '群聊氛围轻松时可主动接话']);
  assert.equal(a.stats.hourlyAnalyses, 1);
  const b = await store2.load('group', 'group-B');
  assert.equal(b.summary, '新摘要-B');
  assert.deepEqual(b.lessons, ['B群喜欢聊美食']);
  const c = await store2.load('group', 'group-C');
  assert.equal(c.summary, '旧摘要C'); // 少于 minMessages 被跳过

  const state = JSON.parse(fs.readFileSync(path.join(ctx.config.dataDir, 'memory', 'analysis-state.json'), 'utf8'));
  assert.equal(state.lastRunAt, t);
});

test('runHourly 按状态只分析增量；force 时也会按 lastRunAt 增量分析', async () => {
  let call = 0;
  const ctx = setup({
    handler: () => {
      call += 1;
      return {
        text: JSON.stringify({ summary: `摘要-${call}`, lessons: [`经验-${call}`] }),
        model: 'm',
        usage: null,
      };
    },
  });
  const t0 = ctx.now;
  await ctx.archive.append(rec(t0 - 30_000, 'user', 'g1', '第一小时消息'));
  await ctx.archive.append(rec(t0 - 20_000, 'assistant', 'g1', '第一小时回复'));
  const s1 = await ctx.analyzer.runHourly({ force: false });
  assert.equal(s1.updated, 1);
  assert.equal(ctx.llm.callsFor('hourly-memory').length, 1);

  // 未到间隔：普通调用跳过；定时器 force 也会因为 lastRunAt 没有新消息而只读不到记录
  ctx.setNow(t0 + 10 * 60_000);
  assert.equal(await ctx.analyzer.runHourly({ force: false }), null);
  const sNoNew = await ctx.analyzer.runHourly({ force: true });
  assert.equal(sNoNew.records, 0);
  assert.equal(ctx.llm.callsFor('hourly-memory').length, 1);

  // 距上次分析满一小时后有新消息：增量分析（t0+10min 的 force 已把游标推进到该时刻）
  ctx.setNow(t0 + 70 * 60_000);
  await ctx.archive.append(rec(ctx.now - 20_000, 'user', 'g1', '第二小时消息'));
  await ctx.archive.append(rec(ctx.now - 10_000, 'assistant', 'g1', '第二小时回复'));
  const s2 = await ctx.analyzer.runHourly({ force: false });
  assert.equal(s2.updated, 1);
  const calls = ctx.llm.callsFor('hourly-memory');
  assert.equal(calls.length, 2);
  assert.match(calls[1].messages[1].content, /第二小时消息/);
  assert.doesNotMatch(calls[1].messages[1].content, /第一小时消息/);
  assert.match(calls[1].messages[1].content, /摘要-1/);
});

test('分析失败保留旧摘要；非 JSON 响应退化为文本摘要；关闭自我改进时不更新 lessons', async () => {
  const ctx = setup({
    handler: (_m, options) => {
      const content = _m[1].content;
      if (content.includes('触发失败')) throw new Error('boom');
      if (content.includes('普通文本')) return { text: '纯文本摘要', model: 'm', usage: null };
      return { text: JSON.stringify({ summary: 'ok', lessons: ['新经验'] }), model: 'm', usage: null };
    },
  });
  const old = await ctx.sessions.load('group', 'fail-conv');
  old.summary = '旧摘要';
  await ctx.sessions.save(old);
  const t = ctx.now;
  await ctx.archive.append(rec(t - 5000, 'user', 'fail-conv', '触发失败'));
  await ctx.archive.append(rec(t - 4000, 'user', 'fail-conv', '第二条'));
  await ctx.archive.append(rec(t - 3000, 'user', 'plain-conv', '普通文本'));
  await ctx.archive.append(rec(t - 2000, 'user', 'plain-conv', '第二条'));
  const stats = await ctx.analyzer.runOnce({ sinceMs: t - 10_000, untilMs: t });
  assert.equal(stats.failed, 1);
  assert.equal(stats.updated, 1);
  // 有会话失败时不推进分析游标，便于下一轮重试
  assert.equal(fs.existsSync(path.join(ctx.config.dataDir, 'memory', 'analysis-state.json')), false);
  const store2 = new SessionStore({ dataDir: ctx.config.dataDir });
  assert.equal((await store2.load('group', 'fail-conv')).summary, '旧摘要');
  const plain = await store2.load('group', 'plain-conv');
  assert.equal(plain.summary, '纯文本摘要');
  assert.deepEqual(plain.lessons, []);

  // 关闭自我改进：即便模型返回 lessons 也不写入
  const ctx2 = setup({
    env: { SELF_IMPROVEMENT_ENABLED: 'false' },
    handler: () => ({ text: JSON.stringify({ summary: '摘要X', lessons: ['不应写入'] }), model: 'm', usage: null }),
  });
  const before = await ctx2.sessions.load('group', 'gx');
  before.lessons = ['旧经验'];
  await ctx2.sessions.save(before);
  const t2 = ctx2.now;
  await ctx2.archive.append(rec(t2 - 3000, 'user', 'gx', '消息1'));
  await ctx2.archive.append(rec(t2 - 2000, 'user', 'gx', '消息2'));
  const stats2 = await ctx2.analyzer.runOnce({ sinceMs: t2 - 10_000, untilMs: t2 });
  assert.equal(stats2.updated, 1);
  const after = await new SessionStore({ dataDir: ctx2.config.dataDir }).load('group', 'gx');
  assert.equal(after.summary, '摘要X');
  assert.deepEqual(after.lessons, ['旧经验']);
  assert.match(ctx2.llm.callsFor('hourly-memory')[0].messages[0].content, /lessons 固定返回空数组/);
});

test('MemoryAnalyzer 按群持续学习群友说话风格画像，私聊不学习且关闭自我改进时保留旧画像', async () => {
  const ctx = setup({
    env: { SPEECH_STYLE_MAX_CHARS: '120' },
    handler: (messages) => {
      const userContent = messages[1].content;
      if (userContent.includes('【会话类型】QQ 群聊')) {
        return {
          text: JSON.stringify({
            summary: '群摘要',
            lessons: ['群经验'],
            speechStyle: '  群友爱用短句、反问和「绷不住了」，吐槽后常接狗头。  ',
          }),
          model: 'm',
          usage: null,
        };
      }
      return {
        text: JSON.stringify({ summary: '私聊摘要', lessons: ['私聊经验'], speechStyle: '私聊不该写入' }),
        model: 'm',
        usage: null,
      };
    },
  });
  const old = await ctx.sessions.load('group', 'g-style');
  old.speechStyle = '旧群风格：大家说话偏长。';
  await ctx.sessions.save(old);
  const t = ctx.now;
  await ctx.archive.append(rec(t - 9000, 'user', 'g-style', '这操作真绷不住了[狗头]'));
  await ctx.archive.append(rec(t - 8000, 'user', 'g-style', '我也觉得离谱'));
  const dmExtra = { scope: 'c2c', senderName: '主人', senderRole: null, isOwner: true, senderLabel: '[主人]' };
  await ctx.archive.append(rec(t - 7000, 'user', 'dm-style', '私聊你好', dmExtra));
  await ctx.archive.append(rec(t - 6000, 'user', 'dm-style', '在吗', dmExtra));

  const stats = await ctx.analyzer.runOnce({ sinceMs: t - 20_000, untilMs: t });
  assert.equal(stats.updated, 2);
  const calls = ctx.llm.callsFor('hourly-memory');
  const groupCall = calls.find((c) => c.messages[1].content.includes('这操作真绷不住了'));
  assert.ok(groupCall, '群聊应被分析');
  assert.match(groupCall.messages[0].content, /群友说话风格画像/);
  assert.match(groupCall.messages[0].content, /speechStyle/);
  assert.match(groupCall.messages[1].content, /【已有群友说话风格画像】\n旧群风格：大家说话偏长。/);
  const privateCall = calls.find((c) => c.messages[1].content.includes('私聊你好'));
  assert.ok(privateCall, '私聊也应更新摘要');
  assert.match(privateCall.messages[0].content, /私聊不需要群友口吻画像/);

  const store2 = new SessionStore({ dataDir: ctx.config.dataDir });
  const groupSession = await store2.load('group', 'g-style');
  assert.equal(groupSession.speechStyle, '群友爱用短句、反问和「绷不住了」，吐槽后常接狗头。');
  assert.ok(groupSession.speechStyleUpdatedAt);
  const privateSession = await store2.load('c2c', 'dm-style');
  assert.equal(privateSession.speechStyle, '');

  const ctxOff = setup({
    env: { SELF_IMPROVEMENT_ENABLED: 'false' },
    handler: () => ({
      text: JSON.stringify({ summary: '摘要Y', lessons: ['不应写入'], speechStyle: '不应覆盖旧画像' }),
      model: 'm',
      usage: null,
    }),
  });
  const offOld = await ctxOff.sessions.load('group', 'g-off');
  offOld.speechStyle = '保留旧画像';
  await ctxOff.sessions.save(offOld);
  const t2 = ctxOff.now;
  await ctxOff.archive.append(rec(t2 - 3000, 'user', 'g-off', '消息1'));
  await ctxOff.archive.append(rec(t2 - 2000, 'user', 'g-off', '消息2'));
  await ctxOff.analyzer.runOnce({ sinceMs: t2 - 10_000, untilMs: t2 });
  const offAfter = await new SessionStore({ dataDir: ctxOff.config.dataDir }).load('group', 'g-off');
  assert.equal(offAfter.speechStyle, '保留旧画像');
  assert.equal(offAfter.speechStyleUpdatedAt, null);
  assert.match(ctxOff.llm.callsFor('hourly-memory')[0].messages[0].content, /speechStyle 固定返回空字符串/);
});
