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

test('loadConfig 模型服务商与请求头适配（OpenCode/OpenAI/Azure/自定义）', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-config-'));
  const defaults = loadConfig({ env: {}, rootDir: root });
  assert.equal(defaults.llm.provider, 'opencode');
  assert.equal(defaults.llm.authHeader, 'Authorization');
  assert.equal(defaults.llm.authScheme, 'Bearer');
  assert.deepEqual(defaults.llm.extraHeaders, {});
  assert.equal(defaults.llm.sessionHeader, 'x-opencode-session');

  const openai = loadConfig({
    env: {
      OPENCODE_PROVIDER: 'openai',
      OPENCODE_API_KEY: 'sk-openai',
      OPENCODE_SESSION_HEADER: '',
      OPENCODE_EXTRA_HEADERS: '',
    },
    rootDir: root,
  });
  assert.equal(openai.llm.provider, 'openai');
  assert.equal(openai.llm.baseUrl, 'https://api.openai.com/v1');
  assert.equal(openai.llm.model, 'gpt-4o-mini');
  assert.equal(openai.llm.authHeader, 'Authorization');
  assert.equal(openai.llm.authScheme, 'Bearer');
  assert.deepEqual(openai.llm.extraHeaders, {});
  assert.equal(openai.llm.sessionHeader, '');
  assert.equal(openai.webSearch.apiKey, '');

  const openrouter = loadConfig({
    env: {
      OPENCODE_PROVIDER: 'openrouter',
      OPENCODE_API_KEY: 'sk-or',
      OPENCODE_BASE_URL: 'https://openrouter.ai/api/v1',
      OPENCODE_MODEL: 'openai/gpt-4o-mini',
    },
    rootDir: root,
  });
  assert.equal(openrouter.llm.extraHeaders['X-Title'], 'MyBigFeiyu');
  assert.match(openrouter.llm.extraHeaders['HTTP-Referer'], /github\.com\/PaimonAllen/);
  assert.equal(openrouter.llm.sessionHeader, '');

  const azure = loadConfig({
    env: {
      OPENCODE_PROVIDER: 'azure-openai',
      OPENCODE_API_KEY: 'az-key',
      OPENCODE_BASE_URL: 'https://res.openai.azure.com/openai/deployments/dep?api-version=2024-10-21',
      OPENCODE_MODEL: 'gpt-4o-mini',
    },
    rootDir: root,
  });
  assert.equal(azure.llm.authHeader, 'api-key');
  assert.equal(azure.llm.authScheme, '');
  assert.equal(azure.llm.sessionHeader, '');

  const custom = loadConfig({
    env: {
      OPENCODE_PROVIDER: 'custom',
      OPENCODE_API_KEY: 'custom-key',
      OPENCODE_BASE_URL: 'https://gateway.test/v1',
      OPENCODE_MODEL: 'my-model',
      OPENCODE_AUTH_HEADER: 'X-API-Key',
      OPENCODE_AUTH_SCHEME: 'raw',
      OPENCODE_EXTRA_HEADERS: '{"X-Title":"MyBigFeiyu"}',
      OPENCODE_SESSION_HEADER: 'X-Session',
    },
    rootDir: root,
  });
  assert.equal(custom.llm.authHeader, 'X-API-Key');
  assert.equal(custom.llm.authScheme, '');
  assert.deepEqual(custom.llm.extraHeaders, { 'X-Title': 'MyBigFeiyu' });
  assert.equal(custom.llm.sessionHeader, 'X-Session');
  assert.equal(custom.webSearch.apiKey, '');

  const fallback = loadConfig({
    env: {
      OPENCODE_PROVIDER: 'not-a-provider',
      OPENCODE_API_KEY: 'key',
      OPENCODE_BASE_URL: 'https://example.test/v1',
      OPENCODE_MODEL: 'm',
      OPENCODE_EXTRA_HEADERS: 'not-json',
      OPENCODE_SESSION_HEADER: 'bad header',
    },
    rootDir: root,
  });
  assert.equal(fallback.llm.provider, 'opencode');
  assert.deepEqual(fallback.llm.extraHeaders, {});
  assert.equal(fallback.llm.sessionHeader, '');
  assert.ok(fallback.warnings.some((w) => w.includes('OPENCODE_PROVIDER')));
  assert.ok(fallback.warnings.some((w) => w.includes('OPENCODE_EXTRA_HEADERS')));
  assert.ok(fallback.warnings.some((w) => w.includes('OPENCODE_SESSION_HEADER')));

  const azureMissing = loadConfig({
    env: { OPENCODE_PROVIDER: 'azure-openai', OPENCODE_API_KEY: 'az-key' },
    rootDir: root,
  });
  assert.equal(azureMissing.llm.baseUrl, '');
  assert.equal(azureMissing.llm.model, '');
  assert.deepEqual(validateLlmConfig(azureMissing), ['OPENCODE_BASE_URL', 'OPENCODE_MODEL']);

  const opencodeSearch = loadConfig({
    env: {
      OPENCODE_API_KEY: 'opencode-key',
      OPENCODE_BASE_URL: 'https://example.test/v1',
      OPENCODE_MODEL: 'm',
    },
    rootDir: root,
  });
  assert.equal(opencodeSearch.webSearch.apiKey, 'opencode-key');
});

test('loadConfig 多模态图片配置默认值与边界裁剪', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-config-'));
  const defaults = loadConfig({ env: {}, rootDir: root });
  assert.equal(defaults.vision.enabled, true);
  assert.equal(defaults.vision.model, '');
  assert.equal(defaults.vision.maxContextImages, 4);
  assert.equal(defaults.vision.maxDimension, 1280);
  assert.equal(defaults.vision.cacheDir, path.join(root, 'data', 'media', 'images'));

  const custom = loadConfig({
    env: {
      DATA_DIR: 'mydata',
      VISION_ENABLED: 'false',
      OPENCODE_VISION_MODEL: 'vision-model-a',
      VISION_MAX_CONTEXT_IMAGES: '99',
      VISION_MAX_IMAGE_BYTES: '999999999',
      VISION_MAX_DIMENSION: '5',
      VISION_DOWNLOAD_TIMEOUT_MS: '50',
      VISION_CACHE_MAX_AGE_DAYS: '0',
      VISION_CACHE_MAX_FILES: '2',
    },
    rootDir: root,
  });
  assert.equal(custom.vision.enabled, false);
  assert.equal(custom.vision.model, 'vision-model-a');
  assert.equal(custom.vision.maxContextImages, 16);
  assert.equal(custom.vision.maxImageBytes, 50 * 1024 * 1024);
  assert.equal(custom.vision.maxDimension, 256);
  assert.equal(custom.vision.downloadTimeoutMs, 1000);
  assert.equal(custom.vision.cacheMaxAgeDays, 1);
  assert.equal(custom.vision.cacheMaxFiles, 10);
  assert.equal(custom.vision.cacheDir, path.join(root, 'mydata', 'media', 'images'));

  const alias = loadConfig({ env: { VISION_MODEL: 'vision-model-b' }, rootDir: root });
  assert.equal(alias.vision.model, 'vision-model-b');
});

test('loadConfig 本地画图配置默认值与边界裁剪', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-config-'));
  const defaults = loadConfig({ env: {}, rootDir: root });
  assert.equal(defaults.image.enabled, true);
  assert.equal(defaults.image.preset, 'noobai-xl-vpred');
  assert.equal(defaults.image.modelDir, path.join(root, 'runtime', 'image-models', 'noobai-xl-vpred'));
  assert.equal(defaults.image.pythonPath, path.join(root, 'runtime', 'image-venv', 'Scripts', 'python.exe'));
  assert.equal(defaults.image.outDir, path.join(root, 'data', 'image-gen'));
  assert.equal(defaults.image.width, 832);
  assert.equal(defaults.image.height, 1216);
  assert.equal(defaults.image.steps, 30);
  assert.equal(defaults.image.cfgScale, 4.5);
  assert.equal(defaults.image.timeoutMs, 1800000);
  assert.equal(defaults.image.maxQueue, 8);
  assert.equal(defaults.image.cooldownSec, 15);
  assert.equal(defaults.image.gpuMode, 'auto');
  assert.equal(defaults.image.useLlmPrompt, true);
  assert.equal(defaults.image.seed, -1);

  const custom = loadConfig({
    env: {
      IMAGE_ENABLED: 'false',
      IMAGE_MODEL_PRESET: 'animagine-xl-4.0',
      IMAGE_MODEL_DIR: 'models/my-model',
      IMAGE_PYTHON: 'runtime/custom-python/python.exe',
      IMAGE_GPU_MODE: 'weird',
      IMAGE_WIDTH: '99999',
      IMAGE_HEIGHT: '1',
      IMAGE_STEPS: '999',
      IMAGE_CFG_SCALE: '99',
      IMAGE_TIMEOUT_MS: '5',
      IMAGE_MAX_QUEUE: '100',
      IMAGE_COOLDOWN_SEC: '-1',
      IMAGE_LLM_PROMPT: 'false',
      IMAGE_SEED: '123',
    },
    rootDir: root,
  });
  assert.equal(custom.image.enabled, false);
  assert.equal(custom.image.preset, 'animagine-xl-4.0');
  assert.equal(custom.image.modelDir, path.join(root, 'models', 'my-model'));
  assert.equal(custom.image.pythonPath, path.join(root, 'runtime', 'custom-python', 'python.exe'));
  assert.equal(custom.image.gpuMode, 'auto');
  assert.equal(custom.image.width, 1536);
  assert.equal(custom.image.height, 512);
  assert.equal(custom.image.steps, 80);
  assert.equal(custom.image.cfgScale, 15);
  assert.equal(custom.image.timeoutMs, 60000);
  assert.equal(custom.image.maxQueue, 50);
  assert.equal(custom.image.cooldownSec, 0);
  assert.equal(custom.image.useLlmPrompt, false);
  assert.equal(custom.image.seed, 123);
  assert.ok(custom.warnings.some((w) => w.includes('IMAGE_GPU_MODE')));

  const unknown = loadConfig({ env: { IMAGE_MODEL_PRESET: 'nope' }, rootDir: root });
  assert.equal(unknown.image.preset, 'noobai-xl-vpred');
  assert.ok(unknown.warnings.some((w) => w.includes('IMAGE_MODEL_PRESET')));
});

test('loadConfig GPU 调度器配置：本地 + 两台 SSH 服务器节点与目录默认值', () => {
  const config = makeConfig({
    GPU_SCHEDULER_ENABLED: 'true',
    GPU_IDLE_UTIL_PCT: '12',
    GPU_REQUIRE_IDLE: 'true',
    GPU_IMAGE_MIN_FREE_MB: '3000',
    GPU_SERVER1_HOST: '1110-1-tzr',
    GPU_SERVER1_LABEL: 'V100',
    GPU_SERVER1_MODEL_DIR: '/data/noobai-xl-vpred',
    GPU_SERVER2_HOST: '1110-2-tzr',
    GPU_SERVER2_ENABLED: 'false',
    GPU_LOCAL_ENABLED: 'false',
    GPU_REMOTE_DIR: '/opt/mbf-gpu/',
  });
  assert.equal(config.gpu.schedulerEnabled, true);
  assert.equal(config.gpu.idleUtilPct, 12);
  assert.equal(config.gpu.requireIdle, true);
  assert.equal(config.gpu.minFreeMb.image, 3000);
  assert.equal(config.gpu.nodes.length, 1);
  assert.equal(config.gpu.nodes[0].id, 'server1');
  assert.equal(config.gpu.nodes[0].host, '1110-1-tzr');
  assert.equal(config.gpu.nodes[0].label, 'V100');
  assert.equal(config.gpu.nodes[0].pythonPath, '/opt/mbf-gpu/venv/bin/python');
  assert.equal(config.gpu.nodes[0].workerScript, '/opt/mbf-gpu/scripts/image/generate.py');
  assert.equal(config.gpu.nodes[0].modelDir, '/data/noobai-xl-vpred');
  assert.deepEqual(config.gpu.nodes[0].capabilities, ['image']);

  const base = makeConfig({});
  assert.equal(base.gpu.schedulerEnabled, true);
  assert.equal(base.gpu.nodes.length, 1);
  assert.equal(base.gpu.nodes[0].id, 'local');
  assert.equal(base.gpu.nodes[0].transport, 'local');
  assert.deepEqual(base.gpu.nodes[0].capabilities, ['image', 'voice']);
  assert.equal(base.gpu.sshCommand, 'ssh');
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
