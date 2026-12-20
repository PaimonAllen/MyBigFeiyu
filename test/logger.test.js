import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createLogger, redactSecrets } from '../src/logger.js';

test('redactSecrets 抹掉密钥、Bearer 令牌与查询参数', () => {
  const secret = 'sk-super-secret-key';
  const text = `Authorization: Bearer abc.def-123 key=${secret} url?access_token=xyz&x=1`;
  const out = redactSecrets(text, [secret]);
  assert.equal(out.includes(secret), false);
  assert.equal(out.includes('abc.def-123'), false);
  assert.equal(out.includes('access_token=xyz'), false);
  assert.match(out, /Bearer \[REDACTED\]/);
  assert.match(out, /\[REDACTED\]/);
});

test('createLogger 按级别过滤并写入脱敏后的文件', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-log-'));
  const file = path.join(dir, 'logs', 'test.log');
  const logs = [];
  const errors = [];
  const origLog = console.log;
  const origError = console.error;
  console.log = (...args) => logs.push(args.join(' '));
  console.error = (...args) => errors.push(args.join(' '));
  try {
    const logger = createLogger({ level: 'info', filePath: file, secrets: ['sk-secret-abcdef'] });
    logger.debug('hidden');
    logger.info('hello', { key: 'sk-secret-abcdef' });
    logger.warn('warn bearer Bearer tok123');
    logger.error('boom');
    const child = logger.child('qq');
    child.info('child message');
    logger.close();
  } finally {
    console.log = origLog;
    console.error = origError;
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(logs.some((l) => l.includes('hidden')), false);
  assert.equal(logs.some((l) => l.includes('hello')), true);
  assert.equal(errors.length, 2);
  const content = fs.readFileSync(file, 'utf8');
  assert.equal(content.includes('sk-secret-abcdef'), false);
  assert.equal(content.includes('tok123'), false);
  assert.match(content, /\[REDACTED\]/);
  assert.match(content, /\[qq\] child message/);
  assert.equal(content.includes('hidden'), false);
});
