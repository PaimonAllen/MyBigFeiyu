import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ChatArchive, localDateString } from '../src/memory/chat-archive.js';

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-archive-'));
}

test('localDateString 使用北京时间日期', () => {
  assert.equal(localDateString(Date.parse('2026-12-21T15:59:00Z')), '2026-12-21');
  assert.equal(localDateString(Date.parse('2026-12-21T16:01:00Z')), '2026-12-22');
});

test('ChatArchive 按天追加 JSONL 并按时间范围读取', async () => {
  const dir = tmpDir();
  const archive = new ChatArchive({ dir });
  const t1 = Date.parse('2026-12-21T02:00:00Z'); // 北京 10:00
  const t2 = Date.parse('2026-12-21T03:00:00Z');
  const t3 = Date.parse('2026-12-21T16:30:00Z'); // 北京次日 00:30
  await archive.append({ ts: t1, role: 'user', conversationId: 'g1', scope: 'group', content: '第一条' });
  await archive.append({ ts: t2, role: 'assistant', conversationId: 'g1', scope: 'group', content: '第二条' });
  await archive.append({ ts: t3, role: 'user', conversationId: 'g1', scope: 'group', content: '跨天' });

  const file1 = path.join(dir, 'chat-2026-12-21.jsonl');
  const file2 = path.join(dir, 'chat-2026-12-22.jsonl');
  assert.equal(fs.existsSync(file1), true);
  assert.equal(fs.existsSync(file2), true);
  assert.equal(fs.readFileSync(file1, 'utf8').trim().split('\n').length, 2);

  const range = await archive.readRange(t1, t2);
  assert.deepEqual(range.map((r) => r.content), ['第一条', '第二条']);
  assert.equal(range[0].role, 'user');
  const all = await archive.readRange(t1, t3);
  assert.deepEqual(all.map((r) => r.content), ['第一条', '第二条', '跨天']);
  const later = await archive.readRange(t3, t3);
  assert.deepEqual(later.map((r) => r.content), ['跨天']);
});

test('ChatArchive 并发追加全部落盘，禁用时不写文件', async () => {
  const dir = tmpDir();
  const archive = new ChatArchive({ dir });
  const ts = Date.parse('2026-12-21T04:00:00Z');
  await Promise.all(
    Array.from({ length: 25 }, (_, i) =>
      archive.append({ ts: ts + i, role: 'user', conversationId: 'g2', scope: 'group', content: `msg-${i}` }),
    ),
  );
  const rows = await archive.readRange(ts, ts + 100);
  assert.equal(rows.length, 25);
  assert.equal(new Set(rows.map((r) => r.content)).size, 25);

  const offDir = tmpDir();
  const off = new ChatArchive({ dir: offDir, enabled: false });
  await off.append({ ts, role: 'user', content: 'x' });
  assert.deepEqual(await off.readRange(0, Date.now() + 1e9), []);
  assert.deepEqual(fs.readdirSync(offDir), []);
});

test('ChatArchive 读取时容忍损坏行与不存在的日期文件', async () => {
  const dir = tmpDir();
  const archive = new ChatArchive({ dir });
  const ts = Date.parse('2026-12-21T05:00:00Z');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'chat-2026-12-21.jsonl'),
    ['{"ts":' + ts + ',"content":"ok"}', 'not-json', '{"ts":', '{"ts":' + (ts + 5) + ',"content":"ok2"}'].join('\n'),
    'utf8',
  );
  const rows = await archive.readRange(ts - 1000, ts + 1000);
  assert.deepEqual(rows.map((r) => r.content), ['ok', 'ok2']);
});
