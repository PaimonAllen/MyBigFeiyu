import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WebSearchService,
  WebSearchError,
  detectWebSearchIntent,
  parseNaturalImageSearch,
} from '../src/websearch.js';

const jsonResponse = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('detectWebSearchIntent 识别搜索/联网/查最新等关键词，普通闲聊不触发', () => {
  for (const text of [
    '帮我搜索一下 DeepSeek 最新消息',
    '联网查一下今天科技新闻',
    '大肥鱼帮我查一下这个版本',
    '谷歌一下这个报错',
    '看看最新进展',
    '今天热搜是什么',
  ]) {
    assert.equal(detectWebSearchIntent(text), true, text);
  }
  for (const text of ['今天吃什么', '大肥鱼在吗', '你好可爱', '查一下我的钱包（没有）'.replace('查一下', '看看')]) {
    assert.equal(detectWebSearchIntent(text), false, text);
  }
  assert.equal(detectWebSearchIntent(''), false);
});

test('parseNaturalImageSearch 解析自然语言找图请求（关键词、数量与别名剥离）', () => {
  assert.deepEqual(
    parseNaturalImageSearch('@大肥鱼 搜索大肥鱼圣诞相关图片', { aliases: ['大肥鱼', '肥鱼'] }),
    { keyword: '大肥鱼圣诞', count: 1 },
  );
  assert.deepEqual(parseNaturalImageSearch('大肥鱼 帮我找3张初音未来壁纸', { aliases: ['大肥鱼'] }), {
    keyword: '初音未来',
    count: 3,
  });
  assert.deepEqual(parseNaturalImageSearch('来两张猫娘图片'), { keyword: '猫娘', count: 2 });
  assert.deepEqual(parseNaturalImageSearch('帮我联网搜索鬼针草 猫娘插画'), {
    keyword: '鬼针草 猫娘',
    count: 1,
  });
  assert.equal(parseNaturalImageSearch('今天吃什么'), null);
  assert.equal(parseNaturalImageSearch('来看看这张图片'), null);
  assert.equal(parseNaturalImageSearch('搜索图片'), null);
});

test('WebSearchService 优先使用 OpenCode 托管搜索并缓存结果', async () => {
  const requests = [];
  const service = new WebSearchService({
    opencodeEndpoint: 'https://opencode.ai/console/api/websearch',
    opencodeApiKey: 'sk-test',
    fetchImpl: async (url, init) => {
      requests.push({ url, init, body: init.body ? JSON.parse(init.body) : null });
      return jsonResponse({
        providerID: 'opencode',
        results: [
          {
            title: 'OpenCode 新闻',
            url: 'https://example.com/news',
            content: '<p>DeepSeek V4.1 <b>Flash</b> 已更新</p>',
            time: { published: 1700000000000 },
          },
        ],
      });
    },
  });
  const first = await service.search('DeepSeek V4.1 Flash');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://opencode.ai/console/api/websearch');
  assert.equal(requests[0].init.method, 'POST');
  assert.equal(requests[0].init.headers.Authorization, 'Bearer sk-test');
  assert.deepEqual(requests[0].body, { query: 'DeepSeek V4.1 Flash' });
  assert.equal(first.provider, 'opencode');
  assert.equal(first.results.length, 1);
  assert.equal(first.results[0].title, 'OpenCode 新闻');
  assert.match(first.results[0].snippet, /DeepSeek V4\.1 Flash 已更新/);
  assert.equal(first.results[0].publishedAt, '2023-11-14T22:13:20.000Z');

  const second = await service.search('  DeepSeek   V4.1   Flash ');
  assert.equal(requests.length, 1, '相同查询应命中缓存');
  assert.equal(second.results[0].url, 'https://example.com/news');
});

test('WebSearchService 托管搜索不可用时回退 Bing RSS，并记住回退状态', async () => {
  const calls = [];
  const rss = `<?xml version="1.0"?><rss><channel>
    <item><title>DeepSeek V4.1 Flash 发布</title><link>https://example.com/a</link><description>DeepSeek 发布 V4.1 Flash &amp; 1214 更新</description><pubDate>Mon, 14 Dec 2026 08:00:00 GMT</pubDate></item>
    <item><title>重复链接</title><link>https://example.com/a</link><description>dup</description></item>
    <item><title>第二条</title><link>https://example.com/b</link><description>其它结果</description></item>
  </channel></rss>`;
  const service = new WebSearchService({
    opencodeEndpoint: 'https://opencode.ai/console/api/websearch',
    opencodeApiKey: 'sk-test',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      if (String(url).includes('/console/api/websearch')) {
        return jsonResponse({ _tag: 'NotFound' }, 404);
      }
      return new Response(rss, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
    },
  });
  const first = await service.search('DeepSeek V4.1 Flash');
  assert.equal(first.provider, 'bing-rss');
  assert.equal(first.results.length, 2);
  assert.equal(first.results[0].url, 'https://example.com/a');
  assert.match(first.results[0].snippet, /DeepSeek 发布 V4\.1 Flash & 1214 更新/);
  assert.ok(first.results[0].publishedAt);
  const bingCall = calls.find((c) => c.url.includes('bing.com/search'));
  assert.ok(bingCall);
  assert.equal(new URL(bingCall.url).searchParams.get('format'), 'rss');
  assert.equal(new URL(bingCall.url).searchParams.get('q'), 'DeepSeek V4.1 Flash');

  // 新查询不再反复请求已不可用的 OpenCode 托管搜索
  const before = calls.length;
  await service.search('OpenCode 最新消息');
  const newCalls = calls.slice(before);
  assert.equal(newCalls.length, 1);
  assert.ok(newCalls[0].url.includes('bing.com/search'));
});

test('WebSearchService 空查询报错，网络错误向上抛出', async () => {
  const service = new WebSearchService({
    opencodeEndpoint: '',
    fetchImpl: async () => {
      throw new Error('network down');
    },
  });
  await assert.rejects(() => service.search('   '), (err) => err instanceof WebSearchError && err.code === 'BAD_QUERY');
  await assert.rejects(
    () => service.search('test'),
    (err) => err instanceof WebSearchError && err.code === 'NETWORK',
  );
});
