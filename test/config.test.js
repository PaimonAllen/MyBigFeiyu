import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_OPENCODE_BASE_URL,
  DEFAULT_OPENCODE_MODEL,
  isPlaceholder,
  loadConfig,
  loadDotEnv,
  maskSecret,
  parseEnvText,
  validateLlmConfig,
  validateQqConfig,
} from '../src/config.js';

test('parseEnvText 支持注释、export、引号与行内注释', () => {
  const parsed = parseEnvText(
    [
      '# comment',
      'A=1',
      'export B=hello world  # trailing',
      'C="line1\\nline2"',
      "D='quoted # not comment'",
      'EMPTY=',
      'INVALID KEY=x',
      'no_equal',
    ].join('\r\n'),
  );
  assert.deepEqual(parsed, { A: '1', B: 'hello world', C: 'line1\nline2', D: 'quoted # not comment', EMPTY: '' });
});

test('loadDotEnv 默认不覆盖已有环境变量，override 时覆盖', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-env-'));
  const file = path.join(dir, '.env');
  fs.writeFileSync(file, 'FOO=from_file\nBAR=bar\n', 'utf8');
  const env = { FOO: 'from_process' };
  assert.equal(loadDotEnv(file, { env }), true);
  assert.equal(env.FOO, 'from_process');
  assert.equal(env.BAR, 'bar');
  loadDotEnv(file, { env, override: true });
  assert.equal(env.FOO, 'from_file');
  assert.equal(loadDotEnv(path.join(dir, 'missing.env'), { env }), false);
});

test('loadConfig 默认值合理且路径相对 rootDir 解析', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-config-'));
  const config = loadConfig({ env: {}, rootDir: root });
  assert.equal(config.llm.baseUrl, DEFAULT_OPENCODE_BASE_URL);
  assert.equal(config.llm.model, DEFAULT_OPENCODE_MODEL);
  assert.equal(config.qq.transport, 'websocket');
  assert.equal(config.qq.c2cMode, 'allowlist');
  assert.equal(config.qq.apiBaseUrl, 'https://api.bot.qq.com');
  assert.deepEqual(config.qq.groupAliases, ['大肥鱼', '肥鱼']);
  assert.equal(config.personaFile, path.join(root, 'bot/persona/dafeiyu.md'));
  assert.equal(config.dataDir, path.join(root, 'data'));
  assert.equal(config.qq.chimeMode, 'off');
  assert.deepEqual(config.warnings, []);
});

test('loadConfig 解析列表、数值裁剪与非法配置回退', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-config-'));
  const config = loadConfig({
    env: {
      OWNER_OPENID: 'a, b，c\n d ',
      QQ_GROUP_CHIME_MODE: 'weird',
      QQ_GROUP_CHIME_PROBABILITY: '5',
      QQ_GROUP_CHIME_COOLDOWN_SEC: '-3',
      HISTORY_MAX_MESSAGES: '6',
      HISTORY_KEEP_RECENT: '99',
      QQ_TRANSPORT: 'carrier-pigeon',
      OPENCODE_EXTRA_BODY: 'not-json',
      LOG_LEVEL: 'loud',
      REPLY_CHUNK_LIMIT: '99999',
      QQ_GROUP_ALIASES: '',
    },
    rootDir: root,
  });
  assert.deepEqual(config.qq.ownerOpenIds, ['a', 'b', 'c', 'd']);
  assert.equal(config.qq.chimeMode, 'off');
  assert.equal(config.qq.chimeProbability, 1);
  assert.equal(config.qq.chimeCooldownSec, 0);
  assert.equal(config.historyMaxMessages, 6);
  assert.equal(config.historyKeepRecent, 5);
  assert.equal(config.qq.transport, 'websocket');
  assert.equal(config.llm.extraBody, null);
  assert.equal(config.logLevel, 'info');
  assert.equal(config.qq.replyChunkLimit, 4500);
  assert.deepEqual(config.qq.groupAliases, []);
  assert.ok(config.warnings.length >= 4);
});

test('validate* 识别空值与占位符', () => {
  const placeholder = makeConfig({});
  assert.deepEqual(validateLlmConfig(placeholder), ['OPENCODE_API_KEY']);
  assert.deepEqual(validateQqConfig(placeholder).sort(), ['QQ_APP_ID', 'QQ_APP_SECRET'].sort());
  const good = makeConfig({
    QQ_APP_ID: '123456',
    QQ_APP_SECRET: 'secret-value',
    OPENCODE_API_KEY: 'sk-real-key',
    OPENCODE_MODEL: 'deepseek-v4.1-flash',
  });
  assert.deepEqual(validateLlmConfig(good), []);
  assert.deepEqual(validateQqConfig(good), []);
  assert.equal(isPlaceholder('<sk-你的密钥>'), true);
  assert.equal(isPlaceholder('  '), true);
  assert.equal(isPlaceholder('abc'), false);
});

test('maskSecret 不泄露完整密钥', () => {
  assert.equal(maskSecret(''), '(未设置)');
  assert.equal(maskSecret('abcdef'), '***');
  const masked = maskSecret('sk-1234567890abcdef');
  assert.match(masked, /^sk-…ef/);
  assert.equal(masked.includes('1234567890'), false);
});

function makeConfig(env) {
  return loadConfig({
    env: {
      OPENCODE_BASE_URL: 'https://example.test/v1',
      ...env,
    },
    rootDir: fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-config-')),
  });
}
