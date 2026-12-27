import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  LLM_PROVIDER_PRESETS,
  buildProviderEnv,
  getProviderPreset,
  parseExtraHeadersText,
} from '../src/llm/provider-presets.js';
import {
  formatEnvValue,
  switchLlmProviderConfig,
  testLlmFeasibility,
  upsertEnvText,
} from '../src/llm/provider-switch.js';
import { LLMError } from '../src/llm/opencode-client.js';
import { loadConfig, parseEnvText } from '../src/config.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

test('服务商预设与请求头适配：OpenAI/OpenCode/OpenRouter/Azure/自定义', () => {
  assert.ok(LLM_PROVIDER_PRESETS.length >= 10);
  assert.equal(getProviderPreset('chatgpt')?.id, 'openai');
  assert.equal(getProviderPreset('通义')?.id, 'dashscope');
  assert.equal(getProviderPreset('azure')?.id, 'azure-openai');
  assert.equal(getProviderPreset('no-such-provider'), null);

  const openai = buildProviderEnv({
    providerId: 'openai',
    apiKey: 'sk-openai',
    model: 'gpt-4o-mini',
  });
  assert.deepEqual(openai, {
    OPENCODE_PROVIDER: 'openai',
    OPENCODE_API_KEY: 'sk-openai',
    OPENCODE_BASE_URL: 'https://api.openai.com/v1',
    OPENCODE_MODEL: 'gpt-4o-mini',
    OPENCODE_AUTH_HEADER: 'Authorization',
    OPENCODE_AUTH_SCHEME: 'Bearer',
    OPENCODE_EXTRA_HEADERS: '',
    OPENCODE_SESSION_HEADER: '',
  });

  const opencode = buildProviderEnv({ providerId: 'opencode', apiKey: 'oc-key', model: 'deepseek-v4.1-flash' });
  assert.equal(opencode.OPENCODE_BASE_URL, 'https://opencode.ai/zen/v1');
  assert.equal(opencode.OPENCODE_SESSION_HEADER, 'x-opencode-session');

  const openrouter = buildProviderEnv({ providerId: 'openrouter', apiKey: 'sk-or', model: 'openai/gpt-4o-mini' });
  assert.equal(openrouter.OPENCODE_SESSION_HEADER, '');
  assert.deepEqual(JSON.parse(openrouter.OPENCODE_EXTRA_HEADERS), {
    'HTTP-Referer': 'https://github.com/PaimonAllen/MyBigFeiyu',
    'X-Title': 'MyBigFeiyu',
  });

  const azure = buildProviderEnv({
    providerId: 'azure-openai',
    apiKey: 'az-key',
    baseUrl: 'https://res.openai.azure.com/openai/deployments/dep/?api-version=2024-10-21',
    model: 'gpt-4o-mini',
  });
  assert.equal(azure.OPENCODE_BASE_URL, 'https://res.openai.azure.com/openai/deployments/dep?api-version=2024-10-21');
  assert.equal(azure.OPENCODE_AUTH_HEADER, 'api-key');
  assert.equal(azure.OPENCODE_AUTH_SCHEME, '');
  assert.equal(azure.OPENCODE_SESSION_HEADER, '');

  const custom = buildProviderEnv({
    providerId: 'custom',
    apiKey: 'custom-key',
    baseUrl: 'https://gateway.test/v1/',
    model: 'my-model',
    authHeader: 'X-API-Key',
    authScheme: 'raw',
    extraHeaders: { 'X-Title': 'MyBigFeiyu', 'X-Empty': '' },
    sessionHeader: 'none',
  });
  assert.equal(custom.OPENCODE_BASE_URL, 'https://gateway.test/v1');
  assert.equal(custom.OPENCODE_AUTH_HEADER, 'X-API-Key');
  assert.equal(custom.OPENCODE_AUTH_SCHEME, '');
  assert.deepEqual(JSON.parse(custom.OPENCODE_EXTRA_HEADERS), { 'X-Title': 'MyBigFeiyu' });
  assert.equal(custom.OPENCODE_SESSION_HEADER, '');

  const parsed = parseExtraHeadersText('X-Title: MyBigFeiyu; X-Ref=https://example.test; bad-line');
  assert.deepEqual(parsed.headers, { 'X-Title': 'MyBigFeiyu', 'X-Ref': 'https://example.test' });
  assert.deepEqual(parsed.invalid, ['bad-line']);
  assert.deepEqual(parseExtraHeadersText('').headers, {});
});

test('formatEnvValue / upsertEnvText 保留注释与换行风格并安全写入特殊字符', () => {
  assert.equal(formatEnvValue(''), '');
  assert.equal(formatEnvValue('https://api.openai.com/v1'), 'https://api.openai.com/v1');
  assert.equal(formatEnvValue('a b'), '"a b"');
  assert.equal(formatEnvValue('a#b'), '"a#b"');

  const raw = [
    '# 顶部注释',
    'QQ_APP_ID=123456',
    'OPENCODE_PROVIDER=opencode',
    'OPENCODE_API_KEY=sk-old',
    'OPENCODE_BASE_URL=https://opencode.ai/zen/v1',
    'OPENCODE_PROVIDER=opencode',
    'export QQ_CUSTOM_KEEP=hello',
    '',
  ].join('\r\n');
  const updates = {
    OPENCODE_PROVIDER: 'custom',
    OPENCODE_API_KEY: 'sk-new "quoted" \\ slash#hash',
    OPENCODE_EXTRA_HEADERS: JSON.stringify({ 'X-Title': 'MyBigFeiyu', 'X-Note': 'a b' }),
    OPENCODE_AUTH_SCHEME: '',
    NEW_KEY: 'line1\nline2',
  };
  const next = upsertEnvText(raw, updates);
  assert.equal(next.includes('\r\n'), true);
  assert.equal(/[^\r]\n/.test(next), false);
  assert.match(next, /# 顶部注释/);
  assert.match(next, /QQ_APP_ID=123456/);
  assert.match(next, /export QQ_CUSTOM_KEEP=hello/);
  assert.equal(next.includes('sk-old'), false);
  assert.equal(next.split('OPENCODE_PROVIDER=').length - 1, 2);

  const parsed = parseEnvText(next);
  assert.equal(parsed.QQ_APP_ID, '123456');
  assert.equal(parsed.QQ_CUSTOM_KEEP, 'hello');
  assert.equal(parsed.OPENCODE_PROVIDER, 'custom');
  assert.equal(parsed.OPENCODE_API_KEY, 'sk-new "quoted" \\ slash#hash');
  assert.deepEqual(JSON.parse(parsed.OPENCODE_EXTRA_HEADERS), { 'X-Title': 'MyBigFeiyu', 'X-Note': 'a b' });
  assert.equal(parsed.OPENCODE_AUTH_SCHEME, '');
  assert.equal(parsed.NEW_KEY, 'line1\nline2');

  const fresh = upsertEnvText('', { A: '1', B: 'x y' });
  assert.equal(fresh, 'A=1\nB="x y"\n');
  assert.equal(upsertEnvText('A=1', { A: '2' }), 'A=2');
});

test('testLlmFeasibility 用适配后的请求头真实调用并拒绝空响应', async () => {
  const requests = [];
  const result = await testLlmFeasibility({
    llm: {
      apiKey: 'sk-openai',
      baseUrl: 'https://api.test/v1',
      model: 'gpt-4o-mini',
      authHeader: 'Authorization',
      authScheme: 'Bearer',
      extraHeaders: { 'X-Title': 'MyBigFeiyu' },
      sessionHeader: '',
      extraBody: { top_p: 0.9 },
      maxRetries: 2,
    },
    fetchImpl: async (url, init) => {
      requests.push({ url, headers: init.headers, body: JSON.parse(init.body) });
      return jsonResponse({
        model: 'gpt-4o-mini',
        choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
      });
    },
  });
  assert.equal(result.text, 'OK');
  assert.equal(typeof result.latencyMs, 'number');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.test/v1/chat/completions');
  assert.equal(requests[0].headers.Authorization, 'Bearer sk-openai');
  assert.equal(requests[0].headers['X-Title'], 'MyBigFeiyu');
  assert.equal(requests[0].headers['x-opencode-session'], undefined);
  assert.equal(requests[0].body.model, 'gpt-4o-mini');
  assert.equal(requests[0].body.temperature, 0);
  assert.equal(requests[0].body.max_tokens, 64);
  assert.equal(requests[0].body.top_p, 0.9);
  assert.equal(requests[0].body.messages[0].content, '只回复：OK');

  const azureRequests = [];
  await testLlmFeasibility({
    llm: {
      apiKey: 'az-key',
      baseUrl: 'https://res.openai.azure.com/openai/deployments/dep?api-version=2024-10-21',
      model: 'gpt-4o-mini',
      authHeader: 'api-key',
      authScheme: '',
      extraHeaders: {},
      sessionHeader: '',
    },
    fetchImpl: async (url, init) => {
      azureRequests.push({ url, headers: init.headers });
      return jsonResponse({ choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] });
    },
  });
  assert.equal(
    azureRequests[0].url,
    'https://res.openai.azure.com/openai/deployments/dep/chat/completions?api-version=2024-10-21',
  );
  assert.equal(azureRequests[0].headers['api-key'], 'az-key');
  assert.equal(azureRequests[0].headers.Authorization, undefined);

  await assert.rejects(
    () =>
      testLlmFeasibility({
        llm: {
          apiKey: 'sk-openai',
          baseUrl: 'https://api.test/v1',
          model: 'm',
          authHeader: 'Authorization',
          authScheme: 'Bearer',
          extraHeaders: {},
          sessionHeader: '',
        },
        fetchImpl: async () =>
          jsonResponse({ choices: [{ message: { content: '' }, finish_reason: 'stop' }] }),
      }),
    (err) => err instanceof LLMError && err.code === 'EMPTY_RESPONSE',
  );
});

test('switchLlmProviderConfig 成功保留无关配置；失败自动回滚并支持原本无 .env', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-switch-'));
  const envPath = path.join(dir, '.env');
  const original = [
    '# MyBigFeiyu',
    'QQ_APP_ID=123456',
    'OPENCODE_PROVIDER=opencode',
    'OPENCODE_API_KEY=sk-old-key',
    'OPENCODE_BASE_URL=https://opencode.ai/inference/go/openai/v1',
    'OPENCODE_MODEL=deepseek-v4.1-flash',
    'OPENCODE_JUDGE_MODEL=old-judge',
    '',
  ].join('\n');
  fs.writeFileSync(envPath, original, 'utf8');

  const updates = {
    ...buildProviderEnv({ providerId: 'openai', apiKey: 'sk-new-key', model: 'gpt-4o-mini' }),
    OPENCODE_JUDGE_MODEL: '',
  };
  const result = await switchLlmProviderConfig({
    envPath,
    updates,
    rootDir: dir,
    test: async (config) => {
      assert.equal(config.llm.provider, 'openai');
      assert.equal(config.llm.apiKey, 'sk-new-key');
      assert.equal(config.llm.baseUrl, 'https://api.openai.com/v1');
      assert.equal(config.llm.model, 'gpt-4o-mini');
      assert.equal(config.llm.sessionHeader, '');
      assert.equal(config.llm.judgeModel, '');
      return { text: 'OK' };
    },
  });
  assert.equal(result.testResult.text, 'OK');
  const switched = fs.readFileSync(envPath, 'utf8');
  const parsedSwitched = parseEnvText(switched);
  assert.equal(parsedSwitched.QQ_APP_ID, '123456');
  assert.equal(parsedSwitched.OPENCODE_PROVIDER, 'openai');
  assert.equal(parsedSwitched.OPENCODE_API_KEY, 'sk-new-key');
  assert.equal(parsedSwitched.OPENCODE_BASE_URL, 'https://api.openai.com/v1');
  assert.equal(parsedSwitched.OPENCODE_MODEL, 'gpt-4o-mini');
  assert.equal(parsedSwitched.OPENCODE_JUDGE_MODEL, '');
  assert.match(switched, /# MyBigFeiyu/);
  assert.equal(
    fs.readdirSync(dir).some((name) => name.includes('.tmp-')),
    false,
  );

  // 失败：401 认证错误应触发字节级回滚
  await assert.rejects(
    () =>
      switchLlmProviderConfig({
        envPath,
        updates: buildProviderEnv({ providerId: 'openai', apiKey: 'sk-bad-key', model: 'gpt-4o-mini' }),
        rootDir: dir,
        test: async () => {
          throw new LLMError('模型 API 认证失败（HTTP 401）', { status: 401, code: 'AUTH' });
        },
      }),
    (err) => {
      assert.equal(err.name, 'SwitchLlmError');
      assert.equal(err.status, 401);
      assert.equal(err.code, 'AUTH');
      assert.equal(err.rolledBack, true);
      assert.match(err.message, /认证失败/);
      return true;
    },
  );
  assert.equal(fs.readFileSync(envPath, 'utf8'), switched);
  assert.equal(
    fs.readdirSync(dir).some((name) => name.includes('.tmp-')),
    false,
  );

  // 原本没有 .env：测试失败时应删除新建文件
  const missingEnvPath = path.join(dir, 'missing.env');
  await assert.rejects(
    () =>
      switchLlmProviderConfig({
        envPath: missingEnvPath,
        updates: buildProviderEnv({ providerId: 'openai', apiKey: 'sk-bad-key', model: 'gpt-4o-mini' }),
        rootDir: dir,
        test: async () => {
          throw new Error('boom');
        },
      }),
    (err) => err.rolledBack === true,
  );
  assert.equal(fs.existsSync(missingEnvPath), false);
});

test('scripts/switch-my-dafeiyu-api.mjs 端到端：切换 OpenAI 兼容接口并在失败时自动回滚', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-switch-cli-'));
  const envPath = path.join(dir, '.env');
  const original = [
    '# 原配置',
    'QQ_APP_ID=123456',
    'OPENCODE_PROVIDER=opencode',
    'OPENCODE_API_KEY=sk-old-key',
    'OPENCODE_BASE_URL=https://opencode.ai/inference/go/openai/v1',
    'OPENCODE_MODEL=deepseek-v4.1-flash',
    'OPENCODE_JUDGE_MODEL=old-judge',
    '',
  ].join('\n');
  fs.writeFileSync(envPath, original, 'utf8');

  let mode = 'ok';
  let lastRequest = null;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      lastRequest = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: JSON.parse(raw || '{}'),
      };
      const auth = req.headers.authorization;
      if (mode === 'ok' && req.method === 'POST' && req.url === '/v1/chat/completions' && auth === 'Bearer sk-openai-smoke') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            model: 'gpt-4o-mini',
            choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
          }),
        );
      } else {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'invalid api key' } }));
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const runCli = (args, input) =>
    new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['scripts/switch-my-dafeiyu-api.mjs', ...args], {
        cwd: ROOT,
        env: { ...process.env },
        stdio: ['pipe', 'pipe', 'pipe'],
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
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stdout, stderr }));
      child.stdin.end(input);
    });

  try {
    const args = [
      '--dotenv',
      envPath,
      '--provider',
      'openai',
      '--base-url',
      `http://127.0.0.1:${port}/v1`,
      '--model',
      'gpt-4o-mini',
    ];
    const okRun = await runCli(args, 'sk-openai-smoke\n');
    assert.equal(okRun.code, 0, `stdout:\n${okRun.stdout}\nstderr:\n${okRun.stderr}`);
    assert.match(okRun.stdout, /可行性测试通过/);
    assert.match(okRun.stdout, /已切换 MyBigFeiyu 到「OpenAI 官方」/);
    assert.equal(`${okRun.stdout}${okRun.stderr}`.includes('sk-openai-smoke'), false);
    assert.equal(`${okRun.stdout}${okRun.stderr}`.includes('sk-old-key'), false);

    assert.equal(lastRequest.method, 'POST');
    assert.equal(lastRequest.url, '/v1/chat/completions');
    assert.equal(lastRequest.headers.authorization, 'Bearer sk-openai-smoke');
    assert.equal(lastRequest.headers['x-opencode-session'], undefined);
    assert.equal(lastRequest.body.model, 'gpt-4o-mini');
    assert.equal(lastRequest.body.messages[0].content, '只回复：OK');
    assert.equal(lastRequest.body.max_tokens, 64);
    assert.equal(lastRequest.body.temperature, 0);

    const switchedRaw = fs.readFileSync(envPath, 'utf8');
    const switched = parseEnvText(switchedRaw);
    assert.equal(switched.QQ_APP_ID, '123456');
    assert.equal(switched.OPENCODE_PROVIDER, 'openai');
    assert.equal(switched.OPENCODE_API_KEY, 'sk-openai-smoke');
    assert.equal(switched.OPENCODE_BASE_URL, `http://127.0.0.1:${port}/v1`);
    assert.equal(switched.OPENCODE_MODEL, 'gpt-4o-mini');
    assert.equal(switched.OPENCODE_AUTH_HEADER, 'Authorization');
    assert.equal(switched.OPENCODE_AUTH_SCHEME, 'Bearer');
    assert.equal(switched.OPENCODE_EXTRA_HEADERS, '');
    assert.equal(switched.OPENCODE_SESSION_HEADER, '');
    assert.equal(switched.OPENCODE_JUDGE_MODEL, '');
    assert.match(switchedRaw, /# 原配置/);
    assert.equal(
      loadConfig({ env: switched, rootDir: dir }).llm.sessionHeader,
      '',
    );

    mode = 'fail';
    const failRun = await runCli(args, 'sk-wrong-key\n');
    assert.equal(failRun.code, 1, `stdout:\n${failRun.stdout}\nstderr:\n${failRun.stderr}`);
    const failOutput = `${failRun.stdout}\n${failRun.stderr}`;
    assert.match(failOutput, /已自动回滚/);
    assert.match(failOutput, /认证失败/);
    assert.equal(failOutput.includes('sk-wrong-key'), false);
    assert.equal(failOutput.includes('sk-openai-smoke'), false);
    assert.equal(lastRequest.headers.authorization, 'Bearer sk-wrong-key');
    assert.equal(fs.readFileSync(envPath, 'utf8'), switchedRaw);
    assert.equal(
      fs.readdirSync(dir).some((name) => name.includes('.tmp-')),
      false,
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('scripts/switch-my-dafeiyu-api.mjs 自定义网关交互：自定义认证头/原始 Key/附加头/不发送会话头', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-switch-custom-'));
  const envPath = path.join(dir, '.env');
  let received = null;
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      received = { url: req.url, headers: req.headers, body: JSON.parse(raw || '{}') };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          model: 'my-model',
          choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
        }),
      );
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const input = [
    'custom',
    `http://127.0.0.1:${port}/v1`,
    'my-model',
    'X-API-Key',
    'raw',
    'X-Custom: hello',
    '',
    'sk-custom-secret',
    '',
  ].join('\n');
  try {
    const result = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, ['scripts/switch-my-dafeiyu-api.mjs', '--dotenv', envPath], {
        cwd: ROOT,
        env: { ...process.env },
        stdio: ['pipe', 'pipe', 'pipe'],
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
      child.on('error', reject);
      child.on('close', (code) => resolve({ code, stdout, stderr }));
      child.stdin.end(input);
    });
    assert.equal(result.code, 0, `stdout:\n${result.stdout}\nstderr:\n${result.stderr}`);
    assert.match(result.stdout, /可行性测试通过/);
    assert.equal(`${result.stdout}${result.stderr}`.includes('sk-custom-secret'), false);

    assert.equal(received.url, '/v1/chat/completions');
    assert.equal(received.headers['x-api-key'], 'sk-custom-secret');
    assert.equal(received.headers.authorization, undefined);
    assert.equal(received.headers['x-custom'], 'hello');
    assert.equal(received.headers['x-opencode-session'], undefined);
    assert.equal(received.body.model, 'my-model');

    const parsed = parseEnvText(fs.readFileSync(envPath, 'utf8'));
    assert.equal(parsed.OPENCODE_PROVIDER, 'custom');
    assert.equal(parsed.OPENCODE_API_KEY, 'sk-custom-secret');
    assert.equal(parsed.OPENCODE_BASE_URL, `http://127.0.0.1:${port}/v1`);
    assert.equal(parsed.OPENCODE_MODEL, 'my-model');
    assert.equal(parsed.OPENCODE_AUTH_HEADER, 'X-API-Key');
    assert.equal(parsed.OPENCODE_AUTH_SCHEME, '');
    assert.deepEqual(JSON.parse(parsed.OPENCODE_EXTRA_HEADERS), { 'X-Custom': 'hello' });
    assert.equal(parsed.OPENCODE_SESSION_HEADER, '');
    assert.equal(loadConfig({ env: parsed, rootDir: dir }).llm.authScheme, '');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
