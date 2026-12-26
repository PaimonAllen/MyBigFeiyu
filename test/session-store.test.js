import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SessionStore } from '../src/memory/session-store.js';
import { recordEmojiUsage } from '../src/emoji-learning.js';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-sessions-'));
}

test('SessionStore 持久化并跨实例恢复会话', async () => {
  const dir = tmpDir();
  const store = new SessionStore({ dataDir: dir });
  const session = await store.load('c2c', 'user-A');
  session.messages.push({ role: 'user', content: '[主人] 你好', ts: 1 });
  session.messages.push({ role: 'assistant', content: '在呢。', ts: 2 });
  session.summary = '主人喜欢草莓。';
  session.summaryUpdatedAt = '2026-12-21T00:00:00.000Z';
  session.lastBotAt = 123;
  session.chimeTimes = [100, 200];
  session.speechStyle = '群友爱用短句和反问';
  session.speechStyleUpdatedAt = '2026-12-24T00:00:00.000Z';
  session.personaId = 'niren';
  session.voiceId = 'hanser';
  session.emojiProfile = recordEmojiUsage(session.emojiProfile, {
    content: '笑死 😂',
    senderId: 'user-emoji',
    senderName: '小明',
    now: 1_700_000_000_000,
  });
  await store.save(session);

  const file = store.filePath('c2c', 'user-A');
  assert.equal(fs.existsSync(file), true);
  assert.equal(fs.readdirSync(path.dirname(file)).some((f) => f.endsWith('.tmp')), false);

  const store2 = new SessionStore({ dataDir: dir });
  const loaded = await store2.load('c2c', 'user-A');
  assert.equal(loaded.summary, '主人喜欢草莓。');
  assert.equal(loaded.messages.length, 2);
  assert.equal(loaded.messages[0].content, '[主人] 你好');
  assert.deepEqual(loaded.chimeTimes, [100, 200]);
  assert.equal(loaded.lastBotAt, 123);
  assert.equal(loaded.speechStyle, '群友爱用短句和反问');
  assert.equal(loaded.speechStyleUpdatedAt, '2026-12-24T00:00:00.000Z');
  assert.equal(loaded.personaId, 'niren');
  assert.equal(loaded.voiceId, 'hanser');
  assert.equal(loaded.emojiProfile.messages, 1);
  assert.equal(loaded.emojiProfile.unicode['😂'], 1);
  assert.equal(loaded.emojiProfile.members['user-emoji'].name, '小明');
});

test('SessionStore 按 scope + targetId 隔离会话', async () => {
  const dir = tmpDir();
  const store = new SessionStore({ dataDir: dir });
  const a = await store.load('c2c', 'same-id');
  a.messages.push({ role: 'user', content: 'from c2c', ts: 1 });
  await store.save(a);
  const b = await store.load('group', 'same-id');
  assert.equal(b.messages.length, 0);
  assert.notEqual(store.filePath('c2c', 'same-id'), store.filePath('group', 'same-id'));
  assert.equal(store.filePath('c2c', '../../evil').includes('..'), false);
  assert.equal(path.dirname(store.filePath('c2c', 'x')), path.join(dir, 'sessions'));
});

test('SessionStore 丢失/损坏文件时回退为空会话', async () => {
  const dir = tmpDir();
  const store = new SessionStore({ dataDir: dir });
  const file = store.filePath('c2c', 'bad-user');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{not json', 'utf8');
  const loaded = await store.load('c2c', 'bad-user');
  assert.deepEqual(loaded.messages, []);
  assert.equal(loaded.summary, '');
  assert.equal(loaded.scope, 'c2c');
  assert.equal(loaded.targetId, 'bad-user');
});

test('SessionStore reset 清空上下文并保留档案', async () => {
  const dir = tmpDir();
  const store = new SessionStore({ dataDir: dir });
  const session = await store.load('group', 'g1');
  session.messages.push({ role: 'user', content: 'x', ts: 1 });
  session.summary = '摘要';
  session.chimeTimes = [1, 2];
  session.stats = { replies: 3 };
  session.lessons = ['保留经验'];
  session.speechStyle = '保留风格';
  session.personaId = 'niren';
  session.voiceId = 'hanser';
  session.emojiProfile = recordEmojiUsage(session.emojiProfile, {
    content: '🔥',
    senderId: 'u1',
    senderName: '小红',
    now: 1,
  });
  await store.save(session);
  await store.reset(session);
  assert.deepEqual(session.messages, []);
  assert.equal(session.summary, '');
  assert.deepEqual(session.chimeTimes, []);
  assert.deepEqual(session.stats, {});
  assert.deepEqual(session.lessons, ['保留经验']);
  assert.equal(session.speechStyle, '保留风格');
  assert.equal(session.personaId, 'niren');
  assert.equal(session.voiceId, 'hanser');
  assert.equal(session.emojiProfile.messages, 1);
  const reloaded = await new SessionStore({ dataDir: dir }).load('group', 'g1');
  assert.deepEqual(reloaded.messages, []);
  assert.equal(reloaded.summary, '');
  assert.equal(reloaded.speechStyle, '保留风格');
  assert.equal(reloaded.personaId, 'niren');
  assert.equal(reloaded.voiceId, 'hanser');
  assert.equal(reloaded.emojiProfile.unicode['🔥'], 1);
});

test('SessionStore load 会过滤非法消息并规范化字段', async () => {
  const dir = tmpDir();
  const store = new SessionStore({ dataDir: dir });
  const file = store.filePath('c2c', 'u1');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    JSON.stringify({
      messages: [
        { role: 'user', content: 'ok', ts: 5 },
        { role: 'assistant', content: 123 },
        { role: 'system', content: 'x' },
        null,
      ],
      chimeTimes: [1, 'x', null, 2],
      lastBotAt: 'oops',
      stats: ['not-object'],
      speechStyle: 123,
      speechStyleUpdatedAt: 5,
      personaId: 42,
      voiceId: 99,
      emojiProfile: 'corrupted',
    }),
    'utf8',
  );
  const loaded = await store.load('c2c', 'u1');
  assert.equal(loaded.messages.length, 1);
  assert.equal(loaded.messages[0].content, 'ok');
  assert.deepEqual(loaded.chimeTimes, [1, 2]);
  assert.equal(loaded.lastBotAt, 0);
  assert.deepEqual(loaded.stats, {});
  assert.equal(loaded.speechStyle, '');
  assert.equal(loaded.speechStyleUpdatedAt, null);
  assert.equal(loaded.personaId, null);
  assert.equal(loaded.voiceId, null);
  assert.equal(loaded.emojiProfile.messages, 0);
  assert.deepEqual(loaded.emojiProfile.unicode, {});
});

test('SessionStore 旧版 5 档 activityLevel 自动迁移到 6 档且不重复迁移', async () => {
  const dir = tmpDir();
  const store = new SessionStore({ dataDir: dir });
  const file = store.filePath('group', 'legacy-g');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ scope: 'group', targetId: 'legacy-g', activityLevel: 2 }), 'utf8');
  const migrated = await store.load('group', 'legacy-g');
  assert.equal(migrated.activityLevel, 3); // 旧 2 档「低」→ 新 3 档「低」
  assert.equal(migrated.activityVersion, 2);
  await store.save(migrated);
  const reloaded = await new SessionStore({ dataDir: dir }).load('group', 'legacy-g');
  assert.equal(reloaded.activityLevel, 3); // 已保存新版本，不再 +1
  assert.equal(reloaded.activityVersion, 2);

  // 旧 5 档「拉满」→ 新 6 档；新版本 2 档保持「极低」
  const fileMax = store.filePath('group', 'legacy-max');
  fs.writeFileSync(fileMax, JSON.stringify({ scope: 'group', targetId: 'legacy-max', activityLevel: 5 }), 'utf8');
  assert.equal((await new SessionStore({ dataDir: dir }).load('group', 'legacy-max')).activityLevel, 6);
  const fileNew = store.filePath('group', 'new-min');
  fs.writeFileSync(
    fileNew,
    JSON.stringify({ scope: 'group', targetId: 'new-min', activityLevel: 2, activityVersion: 2 }),
    'utf8',
  );
  assert.equal((await new SessionStore({ dataDir: dir }).load('group', 'new-min')).activityLevel, 2);
});
