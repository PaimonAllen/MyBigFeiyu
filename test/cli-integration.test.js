import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('scripts/chat-cli.js --once 端到端：经本地 mock OpenCode 返回人设回复并持久化会话', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-cli-'));
  let received = null;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      received = {
        method: req.method,
        url: req.url,
        authorization: req.headers.authorization,
        body: JSON.parse(raw),
      };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          model: 'mock-chat-model',
          choices: [{ message: { role: 'assistant', content: '哼，我在呢。' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
      );
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  try {
    const child = spawn(process.execPath, ['scripts/chat-cli.js', '--once', '在吗'], {
      cwd: ROOT,
      env: {
        ...process.env,
        OPENCODE_API_KEY: 'sk-integration-test-key',
        OPENCODE_BASE_URL: `http://127.0.0.1:${port}/v1`,
        OPENCODE_MODEL: 'mock-chat-model',
        OPENCODE_MAX_RETRIES: '0',
        PERSONA_FILE: path.join(ROOT, 'bot', 'persona', 'dafeiyu.md'),
        DATA_DIR: dir,
        LOG_LEVEL: 'error',
        LOG_TO_FILE: 'false',
        QQ_APP_ID: '',
        QQ_APP_SECRET: '',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    const code = await new Promise((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });
    assert.equal(code, 0, `stderr: ${stderr}`);
    assert.equal(stdout.trim(), '哼，我在呢。');

    assert.ok(received, 'mock server 应收到请求');
    assert.equal(received.method, 'POST');
    assert.equal(received.url, '/v1/chat/completions');
    assert.equal(received.authorization, 'Bearer sk-integration-test-key');
    assert.equal(received.body.model, 'mock-chat-model');
    assert.equal(received.body.stream, false);
    assert.equal(received.body.messages[0].role, 'system');
    assert.match(received.body.messages[0].content, /你是「蓝色大肥鱼」/);
    assert.deepEqual(received.body.messages.at(-1), { role: 'user', content: '[主人] 在吗' });

    const files = fs.readdirSync(path.join(dir, 'sessions'));
    assert.equal(files.length, 1);
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'sessions', files[0]), 'utf8'));
    assert.equal(saved.messages.length, 2);
    assert.equal(saved.messages[0].content, '[主人] 在吗');
    assert.equal(saved.messages[1].content, '哼，我在呢。');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
