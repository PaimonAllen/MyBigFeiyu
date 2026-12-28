import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LLMError,
  OpenCodeClient,
  parseChatCompletion,
  resolveChatCompletionsUrl,
  resolveModelsUrl,
} from '../src/llm/opencode-client.js';

const jsonResponse = (body, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

test('resolve*Url 处理 base、尾斜杠与完整路径', () => {
  assert.equal(resolveChatCompletionsUrl('https://opencode.ai/zen/v1'), 'https://opencode.ai/zen/v1/chat/completions');
  assert.equal(resolveChatCompletionsUrl('https://opencode.ai/zen/v1/'), 'https://opencode.ai/zen/v1/chat/completions');
  assert.equal(
    resolveChatCompletionsUrl('https://opencode.ai/inference/openai/v1/chat/completions'),
    'https://opencode.ai/inference/openai/v1/chat/completions',
  );
  assert.equal(resolveModelsUrl('https://opencode.ai/zen/v1'), 'https://opencode.ai/zen/v1/models');
  assert.equal(
    resolveModelsUrl('https://opencode.ai/inference/go/openai/v1'),
    'https://opencode.ai/inference/go/v1/models',
  );
  assert.equal(resolveModelsUrl('https://x.test/v1/chat/completions'), 'https://x.test/v1/models');
  assert.equal(
    resolveChatCompletionsUrl('https://res.openai.azure.com/openai/deployments/dep?api-version=2024-10-21'),
    'https://res.openai.azure.com/openai/deployments/dep/chat/completions?api-version=2024-10-21',
  );
  assert.equal(
    resolveChatCompletionsUrl('https://res.openai.azure.com/openai/deployments/dep/chat/completions?api-version=2024-10-21'),
    'https://res.openai.azure.com/openai/deployments/dep/chat/completions?api-version=2024-10-21',
  );
  assert.equal(
    resolveModelsUrl('https://res.openai.azure.com/openai/deployments/dep?api-version=2024-10-21'),
    'https://res.openai.azure.com/openai/deployments/dep/models?api-version=2024-10-21',
  );
  assert.throws(() => resolveChatCompletionsUrl(''));
});

test('请求头适配：OpenAI Bearer / Azure api-key 原始 Key / 自定义附加头与会话头', async () => {
  const seen = [];
  const makeClient = (options) =>
    new OpenCodeClient({
      baseUrl: 'https://api.test/v1',
      model: 'm',
      maxRetries: 0,
      fetchImpl: async (url, init) => {
        seen.push({ url, headers: init.headers, body: JSON.parse(init.body) });
        return jsonResponse({ choices: [{ message: { content: 'OK' }, finish_reason: 'stop' }] });
      },
      ...options,
    });

  const openai = makeClient({
    apiKey: 'sk-openai',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: { 'X-Title': 'MyBigFeiyu', authorization: 'should-not-win' },
    sessionHeader: '',
  });
  await openai.chat([{ role: 'user', content: 'hi' }], { sessionId: 'sess-1' });
  assert.equal(seen[0].headers.Authorization, 'Bearer sk-openai');
  assert.equal(seen[0].headers.authorization, undefined);
  assert.equal(seen[0].headers['X-Title'], 'MyBigFeiyu');
  assert.equal(seen[0].headers['x-opencode-session'], undefined);

  const azure = makeClient({
    apiKey: 'az-key',
    authHeader: 'api-key',
    authScheme: '',
    extraHeaders: { 'X-Custom': '1' },
    sessionHeader: '',
  });
  await azure.chat([{ role: 'user', content: 'hi' }], { sessionId: 'sess-2' });
  assert.equal(seen[1].headers['api-key'], 'az-key');
  assert.equal(seen[1].headers.Authorization, undefined);
  assert.equal(seen[1].headers['X-Custom'], '1');
  assert.equal(seen[1].headers['x-opencode-session'], undefined);

  const custom = makeClient({
    apiKey: 'custom-key',
    authHeader: 'X-API-Key',
    authScheme: 'Token',
    sessionHeader: 'X-Session',
  });
  await custom.chat([{ role: 'user', content: 'hi' }], { sessionId: 'sess-3' });
  assert.equal(seen[2].headers['X-API-Key'], 'Token custom-key');
  assert.equal(seen[2].headers['X-Session'], 'sess-3');
  assert.equal(seen[2].headers.Authorization, undefined);
});

test('parseChatCompletion 兼容字符串与内容数组', () => {
  assert.deepEqual(
    parseChatCompletion({
      model: 'm1',
      choices: [{ message: { content: '  你好  ' }, finish_reason: 'stop' }],
      usage: { total_tokens: 3 },
    }),
    { text: '你好', model: 'm1', usage: { total_tokens: 3 }, finishReason: 'stop' },
  );
  const parts = parseChatCompletion({
    choices: [{ message: { content: [{ type: 'text', text: 'a' }, { text: 'b' }, 'c'] } }],
  });
  assert.equal(parts.text, 'abc');
  assert.equal(parts.model, '');
  assert.equal(parseChatCompletion({ choices: [{ message: { content: null }, text: 'fallback' }] }).text, 'fallback');
  assert.equal(parseChatCompletion({}).text, '');
});

test('parseChatCompletion 与 chat 支持函数工具调用（tools / tool_calls / tool 消息）', async () => {
  const parsed = parseChatCompletion({
    model: 'm1',
    choices: [
      {
        message: {
          content: null,
          tool_calls: [
            { id: 'call_1', type: 'function', function: { name: 'web_search', arguments: '{"query":"x"}' } },
          ],
        },
        finish_reason: 'tool_calls',
      },
    ],
  });
  assert.equal(parsed.text, '');
  assert.equal(parsed.finishReason, 'tool_calls');
  assert.deepEqual(parsed.toolCalls, [
    { id: 'call_1', type: 'function', function: { name: 'web_search', arguments: '{"query":"x"}' } },
  ]);

  const requests = [];
  const client = new OpenCodeClient({
    apiKey: 'sk-secret-key',
    baseUrl: 'https://api.test/v1',
    model: 'model-a',
    fetchImpl: async (url, init) => {
      requests.push({ url, init, body: JSON.parse(init.body) });
      return jsonResponse({
        choices: [{ message: { content: '查到了' }, finish_reason: 'stop' }],
      });
    },
  });
  const tool = {
    type: 'function',
    function: {
      name: 'web_search',
      description: 'Search the web',
      parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    },
  };
  const result = await client.chat(
    [
      { role: 'system', content: 'sys' },
      { role: 'user', content: '帮我搜一下' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'web_search', arguments: '{"query":"x"}' } }],
      },
      { role: 'tool', tool_call_id: 'call_1', name: 'web_search', content: '{"results":[]}' },
    ],
    { tools: [tool], toolChoice: 'auto', maxTokens: 4096, purpose: 'chat-search' },
  );
  assert.equal(result.text, '查到了');
  assert.equal(bodyToolName(requests[0].body), 'web_search');
  assert.equal(requests[0].body.tool_choice, 'auto');
  assert.equal(requests[0].body.max_tokens, 4096);
  assert.deepEqual(requests[0].body.tools, [tool]);
  assert.deepEqual(requests[0].body.messages[2], {
    role: 'assistant',
    content: null,
    tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'web_search', arguments: '{"query":"x"}' } }],
  });
  assert.deepEqual(requests[0].body.messages[3], {
    role: 'tool',
    content: '{"results":[]}',
    tool_call_id: 'call_1',
    name: 'web_search',
  });
});

function bodyToolName(body) {
  return body?.tools?.[0]?.function?.name;
}

test('chat 组装请求并通过 Bearer 鉴权，支持覆盖参数与 extraBody', async () => {
  const requests = [];
  const client = new OpenCodeClient({
    apiKey: 'sk-secret-key',
    baseUrl: 'https://api.test/v1',
    model: 'model-a',
    temperature: 0.7,
    maxTokens: 256,
    extraBody: { top_p: 0.9 },
    fetchImpl: async (url, init) => {
      requests.push({ url, init, body: JSON.parse(init.body) });
      return jsonResponse({
        model: 'model-b',
        choices: [{ message: { content: ' 好的呀 ' }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 2 },
      });
    },
  });
  const result = await client.chat(
    [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
    ],
    { model: 'model-b', temperature: 0.2, maxTokens: 64, sessionId: 'sess-alpha' },
  );
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://api.test/v1/chat/completions');
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[0].init.headers.Authorization, 'Bearer sk-secret-key');
  assert.equal(requests[0].init.headers['Content-Type'], 'application/json');
  assert.equal(requests[0].init.headers['x-opencode-session'], 'sess-alpha');
  assert.equal(requests[0].init.headers['User-Agent'], 'MyBigFeiyu/0.1.0');
  assert.deepEqual(requests[0].body, {
    model: 'model-b',
    messages: [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
    ],
    temperature: 0.2,
    max_tokens: 64,
    stream: false,
    top_p: 0.9,
  });
  assert.equal(result.text, '好的呀');
  assert.equal(result.model, 'model-b');
  assert.equal(result.finishReason, 'stop');
  assert.equal(result.usage.total_tokens, undefined);
  assert.equal(result.usage.prompt_tokens, 10);
});

test('chat 遇到 401 不重试且给出可排查错误', async () => {
  let calls = 0;
  const client = new OpenCodeClient({
    apiKey: 'sk-bad-key',
    baseUrl: 'https://api.test/v1',
    model: 'm',
    maxRetries: 3,
    sleep: async () => assert.fail('401 不应重试'),
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({ error: { message: 'invalid api key' } }, 401);
    },
  });
  await assert.rejects(
    () => client.chat([{ role: 'user', content: 'hi' }]),
    (err) => {
      assert.ok(err instanceof LLMError);
      assert.equal(err.status, 401);
      assert.equal(err.code, 'AUTH');
      assert.equal(err.retryable, false);
      assert.match(err.message, /OPENCODE_API_KEY/);
      assert.equal(err.message.includes('sk-bad-key'), false);
      return true;
    },
  );
  assert.equal(calls, 1);
});

test('chat 遇到 404 提示检查接口与模型名', async () => {
  const client = new OpenCodeClient({
    apiKey: 'sk-key',
    baseUrl: 'https://api.test/v1',
    model: 'bad-model',
    maxRetries: 0,
    fetchImpl: async () => jsonResponse({ error: { message: 'model not found' } }, 404),
  });
  await assert.rejects(
    () => client.chat([{ role: 'user', content: 'hi' }]),
    (err) => {
      assert.equal(err.status, 404);
      assert.equal(err.code, 'NOT_FOUND');
      assert.match(err.message, /OPENCODE_BASE_URL/);
      assert.match(err.message, /OPENCODE_MODEL/);
      assert.match(err.message, /model not found/);
      return true;
    },
  );
});

test('chat 对 429 自动退避重试后成功', async () => {
  let calls = 0;
  const sleeps = [];
  const client = new OpenCodeClient({
    apiKey: 'sk-key',
    baseUrl: 'https://api.test/v1',
    model: 'm',
    maxRetries: 2,
    retryBaseMs: 1,
    sleep: async (ms) => sleeps.push(ms),
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) return jsonResponse({ error: { message: 'slow down' } }, 429, { 'retry-after': '0' });
      return jsonResponse({ choices: [{ message: { content: 'OK' } }] });
    },
  });
  const result = await client.chat([{ role: 'user', content: 'hi' }]);
  assert.equal(result.text, 'OK');
  assert.equal(calls, 2);
  assert.equal(sleeps.length, 1);
});

test('chat 对 500 重试耗尽后抛出 UPSTREAM 错误', async () => {
  let calls = 0;
  const sleeps = [];
  const client = new OpenCodeClient({
    apiKey: 'sk-key',
    baseUrl: 'https://api.test/v1',
    model: 'm',
    maxRetries: 2,
    retryBaseMs: 1,
    sleep: async (ms) => sleeps.push(ms),
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({ error: { message: 'upstream exploded' } }, 500);
    },
  });
  await assert.rejects(
    () => client.chat([{ role: 'user', content: 'hi' }]),
    (err) => err instanceof LLMError && err.status === 500 && err.code === 'UPSTREAM' && err.retryable === true,
  );
  assert.equal(calls, 3);
  assert.equal(sleeps.length, 2);
});

test('chat 对网络错误重试后成功；耗尽时报 NETWORK', async () => {
  let calls = 0;
  const client = new OpenCodeClient({
    apiKey: 'sk-key',
    baseUrl: 'https://api.test/v1',
    model: 'm',
    maxRetries: 1,
    retryBaseMs: 1,
    sleep: async () => {},
    fetchImpl: async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('fetch failed');
      return jsonResponse({ choices: [{ message: { content: 'OK' } }] });
    },
  });
  assert.equal((await client.chat([{ role: 'user', content: 'hi' }])).text, 'OK');
  assert.equal(calls, 2);

  const failing = new OpenCodeClient({
    apiKey: 'sk-key',
    baseUrl: 'https://api.test/v1',
    model: 'm',
    maxRetries: 1,
    retryBaseMs: 1,
    sleep: async () => {},
    fetchImpl: async () => {
      throw new TypeError('fetch failed');
    },
  });
  await assert.rejects(
    () => failing.chat([{ role: 'user', content: 'hi' }]),
    (err) => err instanceof LLMError && err.code === 'NETWORK' && err.retryable === true,
  );
});

test('chat 请求超时与外部取消', async () => {
  const hangingFetch = async (_url, init) =>
    new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      });
    });

  const timeoutClient = new OpenCodeClient({
    apiKey: 'sk-key',
    baseUrl: 'https://api.test/v1',
    model: 'm',
    timeoutMs: 15,
    maxRetries: 0,
    fetchImpl: hangingFetch,
  });
  await assert.rejects(
    () => timeoutClient.chat([{ role: 'user', content: 'hi' }]),
    (err) => err instanceof LLMError && err.code === 'TIMEOUT' && err.retryable === true,
  );

  const abortClient = new OpenCodeClient({
    apiKey: 'sk-key',
    baseUrl: 'https://api.test/v1',
    model: 'm',
    timeoutMs: 5000,
    maxRetries: 2,
    sleep: async () => assert.fail('外部取消不应重试'),
    fetchImpl: hangingFetch,
  });
  const ac = new AbortController();
  const p = abortClient.chat([{ role: 'user', content: 'hi' }], { signal: ac.signal });
  setTimeout(() => ac.abort(), 10);
  await assert.rejects(
    () => p,
    (err) => err instanceof LLMError && err.code === 'ABORTED' && err.retryable === false,
  );
});

test('chat 请求参数校验与无法解析响应', async () => {
  const client = new OpenCodeClient({
    apiKey: 'sk-key',
    baseUrl: 'https://api.test/v1',
    model: 'm',
    maxRetries: 0,
    fetchImpl: async () => new Response('<html>not json</html>', { status: 200 }),
  });
  await assert.rejects(() => client.chat([]), (err) => err instanceof LLMError && err.code === 'BAD_REQUEST');
  await assert.rejects(
    () => client.chat([{ role: 'user', content: 'hi' }]),
    (err) => err instanceof LLMError && err.code === 'BAD_JSON',
  );
});

test('chat 序列化多模态 content 数组（text + image_url + 忽略非法块）', async () => {
  let requestBody = null;
  const client = new OpenCodeClient({
    apiKey: 'sk-key',
    baseUrl: 'https://api.test/v1',
    model: 'vision-model',
    maxRetries: 0,
    fetchImpl: async (_url, init) => {
      requestBody = JSON.parse(init.body);
      return jsonResponse({ choices: [{ message: { content: '看到了' }, finish_reason: 'stop' }] });
    },
  });
  const result = await client.chat([
    { role: 'system', content: 'sys' },
    {
      role: 'user',
      content: [
        { type: 'text', text: '看看这张图' },
        { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
        { type: 'input_text', text: '补充' },
        { type: 'unknown', x: 1 },
        { type: 'image_url', image_url: { url: 'https://img.test/a.png', detail: 'high' } },
      ],
    },
  ]);
  assert.equal(result.text, '看到了');
  assert.deepEqual(requestBody.messages[1], {
    role: 'user',
    content: [
      { type: 'text', text: '看看这张图' },
      { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } },
      { type: 'text', text: '补充' },
      { type: 'image_url', image_url: { url: 'https://img.test/a.png', detail: 'high' } },
    ],
  });
});

test('listModels 发起 GET 并返回模型 ID 列表', async () => {
  let seen;
  const client = new OpenCodeClient({
    apiKey: 'sk-key',
    baseUrl: 'https://api.test/v1',
    model: 'm',
    fetchImpl: async (url, init) => {
      seen = { url, method: init.method, auth: init.headers.Authorization };
      return jsonResponse({ data: [{ id: 'm1' }, { id: 'm2' }] });
    },
  });
  const models = await client.listModels();
  assert.deepEqual(models, ['m1', 'm2']);
  assert.deepEqual(seen, { url: 'https://api.test/v1/models', method: 'GET', auth: 'Bearer sk-key' });
});
