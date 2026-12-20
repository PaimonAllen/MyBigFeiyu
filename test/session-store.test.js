import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SessionStore } from '../src/memory/session-store.js';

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
  await store.save(session);
  await store.reset(session);
  assert.deepEqual(session.messages, []);
  assert.equal(session.summary, '');
  assert.deepEqual(session.chimeTimes, []);
  assert.deepEqual(session.stats, {});
  const reloaded = await new SessionStore({ dataDir: dir }).load('group', 'g1');
  assert.deepEqual(reloaded.messages, []);
  assert.equal(reloaded.summary, '');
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
    }),
    'utf8',
  );
  const loaded = await store.load('c2c', 'u1');
  assert.equal(loaded.messages.length, 1);
  assert.equal(loaded.messages[0].content, 'ok');
  assert.deepEqual(loaded.chimeTimes, [1, 2]);
  assert.equal(loaded.lastBotAt, 0);
  assert.deepEqual(loaded.stats, {});
});
