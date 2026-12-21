import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NewsFetcher,
  buildAiKeywordFeedUrl,
  buildAiNukeMessages,
  buildHotNewsMessages,
  cleanNewsText,
  isAiProgressNews,
  isHeavyNews,
  keywordMatchScore,
  parseRssItems,
} from '../src/news.js';

function rss(items) {
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel>${items
    .map(
      (it) =>
        `<item><title>${it.title}</title><link>${it.link}</link><description><![CDATA[${it.desc || ''}]]></description><pubDate>${it.pub || ''}</pubDate>${
          it.source ? `<source>${it.source}</source>` : ''
        }</item>`,
    )
    .join('')}</channel></rss>`;
}

function fakeFetch(routes) {
  const calls = [];
  const impl = async (url) => {
    calls.push(url);
    const found = Object.keys(routes).find((key) => url.includes(key));
    if (!found) return { ok: false, status: 404, text: async () => '' };
    const value = routes[found];
    if (value instanceof Error) throw value;
    return { ok: true, status: 200, text: async () => value };
  };
  impl.calls = calls;
  return impl;
}

test('cleanNewsText / parseRssItems 解析 CDATA、HTML 标签与实体', () => {
  assert.equal(cleanNewsText('<![CDATA[<p>你好 &amp; 世界&#39;s</p>]]>'), "你好 & 世界's");
  const xml = rss([
    {
      title: '<![CDATA[华为盘古<strong>重写</strong>三大算子 &amp; 全开源]]>',
      link: 'https://example.test/a',
      desc: '<![CDATA[<p>昇腾上最高加速 3.5 倍</p>]]>',
      pub: 'Sun, 20 Dec 2026 13:10:09 +0000',
      source: '量子位',
    },
    { title: '没有链接的条目', link: '', desc: 'skip' },
  ]);
  const items = parseRssItems(xml, { feedName: '测试源' });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, '华为盘古 重写 三大算子 & 全开源');
  assert.equal(items[0].link, 'https://example.test/a');
  assert.equal(items[0].desc, '昇腾上最高加速 3.5 倍');
  assert.equal(items[0].source, '量子位');
  assert.equal(items[0].ts, Date.parse('Sun, 20 Dec 2026 13:10:09 +0000'));
});

test('新闻过滤：沉重内容跳过，AI 进展保留，广告/政策排除', () => {
  assert.equal(isHeavyNews({ title: '甘肃会宁地震次生地质灾害排查完成', desc: '' }), true);
  assert.equal(isHeavyNews({ title: '习近平听取李家超述职报告', desc: '' }), true);
  assert.equal(isHeavyNews({ title: '“蛟龙”号迭代升级后7000米级海试成功', desc: '' }), false);

  assert.equal(
    isAiProgressNews({ title: '华为盘古重写三大核心算子！昇腾上最高加速3.5倍，全开源了！', desc: '' }),
    true,
  );
  assert.equal(
    isAiProgressNews({ title: '端侧AI撞线前夜已至 | 面壁姚远@MEET2027', desc: '会议推广' }),
    false,
  );
  assert.equal(
    isAiProgressNews({ title: '参议院通过新法案，限制向中国出口先进人工智能芯片', desc: '' }),
    false,
  );
});

test('NewsFetcher.pickHotNews：过滤沉重头条并随机选一条；主源无可用时回退备用源', async () => {
  const topXml = rss([
    { title: '地震救援最新进展', link: 'https://n.test/1', pub: 'Mon, 21 Dec 2026 10:00:00 GMT' },
    { title: '今日油价调整窗口开启', link: 'https://n.test/2', pub: 'Mon, 21 Dec 2026 09:00:00 GMT' },
    { title: '“蛟龙”号完成7000米级海试', link: 'https://n.test/3', pub: 'Mon, 21 Dec 2026 08:00:00 GMT' },
  ]);
  const fallbackXml = rss([
    { title: '某地举办冬季美食节', link: 'https://f.test/1', pub: 'Mon, 21 Dec 2026 08:00:00 GMT' },
  ]);
  let fetchImpl = fakeFetch({ 'top.test': topXml, 'fallback.test': fallbackXml });
  const fetcher = new NewsFetcher({
    fetchImpl,
    random: () => 0,
    hotFeeds: [
      { name: '头条源', url: 'https://top.test/rss', max: 10, priority: 1 },
      { name: '备用源', url: 'https://fallback.test/rss', max: 10, priority: 2 },
    ],
  });
  const hot = await fetcher.pickHotNews();
  assert.equal(hot.title, '今日油价调整窗口开启');
  assert.equal(hot.link, 'https://n.test/2');
  assert.equal(fetchImpl.calls.some((u) => u.includes('fallback.test')), false);

  // 主源全部是沉重内容 → 回退备用源
  const heavyTop = rss([{ title: '某地发生地震', link: 'https://n.test/1' }]);
  fetchImpl = fakeFetch({ 'top.test': heavyTop, 'fallback.test': fallbackXml });
  const fetcher2 = new NewsFetcher({
    fetchImpl,
    random: () => 0,
    hotFeeds: [
      { name: '头条源', url: 'https://top.test/rss', max: 10, priority: 1 },
      { name: '备用源', url: 'https://fallback.test/rss', max: 10, priority: 2 },
    ],
  });
  const fallback = await fetcher2.pickHotNews();
  assert.equal(fallback.title, '某地举办冬季美食节');
  assert.equal(fallback.source, '备用源');
});

test('NewsFetcher.pickAiNews：多源合并去重、过滤广告/政策、按时间取最新并缓存', async () => {
  const qbitai = rss([
    {
      title: '端侧AI撞线前夜已至 | 面壁姚远@MEET2027',
      link: 'https://q.test/ad',
      desc: '会议推广报名',
      pub: 'Sun, 20 Dec 2026 13:21:15 +0000',
    },
    {
      title: '华为盘古重写三大核心算子！昇腾上最高加速3.5倍，全开源了！',
      link: 'https://q.test/1',
      desc: '从算得更少转向硬件代价最小',
      pub: 'Sun, 20 Dec 2026 13:10:09 +0000',
    },
    {
      title: '参议院通过新法案，限制向中国出口先进人工智能芯片',
      link: 'https://q.test/policy',
      desc: 'AI 芯片政策',
      pub: 'Mon, 21 Dec 2026 10:00:00 +0000',
    },
  ]);
  const ithome = rss([
    {
      title: '谷歌确认：AI 编程平台 Antigravity 将推出手机版',
      link: 'https://i.test/1',
      desc: 'AI 编程工具上线移动端',
      pub: 'Mon, 21 Dec 2026 11:26:46 GMT',
    },
    {
      title: '华为盘古重写三大核心算子！昇腾上最高加速3.5倍，全开源了！',
      link: 'https://dup.test/1',
      desc: '重复条目',
      pub: 'Sun, 20 Dec 2026 13:10:09 +0000',
    },
  ]);
  const fetchImpl = fakeFetch({ 'qbitai.test': qbitai, 'ithome.test': ithome });
  const fetcher = new NewsFetcher({
    fetchImpl,
    random: () => 0.9, // 取排序池最后一条，验证按时间排序
    now: () => Date.parse('2026-12-21T12:00:00Z'),
    aiFeeds: [
      { name: '量子位', url: 'https://qbitai.test/feed', max: 10 },
      { name: 'IT之家', url: 'https://ithome.test/rss', max: 10 },
    ],
  });
  const ai = await fetcher.pickAiNews();
  // 两条有效进展：Antigravity（12-21）与盘古（12-20，已去重），按时间倒序后 pool 最后一条是盘古
  assert.equal(ai.title, '华为盘古重写三大核心算子！昇腾上最高加速3.5倍，全开源了！');
  assert.equal(ai.link, 'https://q.test/1');
  const callsBefore = fetchImpl.calls.length;
  await fetcher.pickAiNews();
  assert.equal(fetchImpl.calls.length, callsBefore); // 5 分钟内使用缓存
});

test('NewsFetcher.pickAiNews(keyword)：按关键词检索 AI 新闻、相关度优先、无匹配返回 null', async () => {
  const keywordXml = rss([
    {
      title: 'OpenAI 发布新视频模型，支持长镜头生成',
      link: 'https://g.test/1',
      desc: 'AI 视频生成能力升级',
      pub: 'Mon, 21 Dec 2026 11:00:00 GMT',
    },
    {
      title: 'OpenAI 宣布与云厂商扩大合作',
      link: 'https://g.test/2',
      desc: '企业级 AI 服务',
      pub: 'Mon, 21 Dec 2026 10:00:00 GMT',
    },
    {
      title: '某公司发布 AI 助手',
      link: 'https://g.test/3',
      desc: '功能与 OpenAI 类似',
      pub: 'Mon, 21 Dec 2026 09:00:00 GMT',
    },
    {
      title: '英伟达发布新一代芯片',
      link: 'https://g.test/4',
      desc: '算力继续提升',
      pub: 'Mon, 21 Dec 2026 08:00:00 GMT',
    },
  ]);
  const qbitai = rss([
    {
      title: 'OpenAI 投资新机器人公司',
      link: 'https://q.test/kw',
      desc: '布局具身智能',
      pub: 'Mon, 21 Dec 2026 12:00:00 GMT',
    },
  ]);
  const fetchImpl = fakeFetch({ 'news.google.com': keywordXml, 'qbitai.test': qbitai });
  const fetcher = new NewsFetcher({
    fetchImpl,
    random: () => 0,
    now: () => Date.parse('2026-12-21T13:00:00Z'),
    aiFeeds: [{ name: '量子位', url: 'https://qbitai.test/feed', max: 10 }],
  });

  // 关键词 feed 的 Google 新闻检索 URL
  const url = buildAiKeywordFeedUrl('OpenAI');
  assert.match(url, /news\.google\.com\/rss\/search\?q=/);
  assert.match(decodeURIComponent(url), /OpenAI AI OR 人工智能 OR 大模型/);

  const item = await fetcher.pickAiNews('OpenAI');
  assert.match(item.title, /OpenAI/);
  assert.equal(item.title, 'OpenAI 投资新机器人公司'); // 同为标题命中时选最新
  assert.ok(
    fetchImpl.calls.some(
      (u) => u.includes('news.google.com/rss/search') && decodeURIComponent(u).includes('OpenAI'),
    ),
  );

  // 多词关键词：全部命中标题的优先于只命中部分词的
  const multi = new NewsFetcher({
    fetchImpl: fakeFetch({ 'news.google.com': keywordXml, 'qbitai.test': qbitai }),
    random: () => 0,
    now: () => Date.parse('2026-12-21T13:00:00Z'),
    aiFeeds: [{ name: '量子位', url: 'https://qbitai.test/feed', max: 10 }],
  });
  const video = await multi.pickAiNews('OpenAI 视频');
  assert.equal(video.title, 'OpenAI 发布新视频模型，支持长镜头生成');

  // 完全没有关键词匹配 → null（不返回无关新闻）
  assert.equal(await fetcher.pickAiNews('量子纠缠火星殖民'), null);
  // 空关键词保持原有行为（不请求关键词 feed）
  const callsBefore = fetchImpl.calls.length;
  const generic = await fetcher.pickAiNews();
  assert.ok(generic);
  assert.equal(fetchImpl.calls.length, callsBefore);

  assert.equal(keywordMatchScore({ title: 'OpenAI 发布视频模型', desc: '' }, 'OpenAI 视频'), 3);
  assert.equal(keywordMatchScore({ title: 'OpenAI 新消息', desc: '支持视频' }, 'OpenAI 视频'), 2);
  assert.equal(keywordMatchScore({ title: 'OpenAI 新消息', desc: '' }, 'OpenAI 视频') > 0, true);
  assert.equal(keywordMatchScore({ title: '普通芯片新闻', desc: '' }, 'OpenAI'), 0);
});

test('NewsFetcher 抓取失败/无可用结果时返回 null；提示词包含来源与风格约束', async () => {
  const fetcher = new NewsFetcher({
    fetchImpl: fakeFetch({}),
    hotFeeds: [{ name: '坏源', url: 'https://bad.test/rss', max: 5, priority: 1 }],
    aiFeeds: [{ name: '坏源', url: 'https://bad.test/ai', max: 5 }],
  });
  assert.equal(await fetcher.pickHotNews(), null);
  assert.equal(await fetcher.pickAiNews(), null);

  const item = {
    title: '某大模型发布新版本',
    desc: '推理速度提升 2 倍',
    source: '量子位',
    link: 'https://example.test/news',
    pubDate: 'Mon, 21 Dec 2026 10:00:00 GMT',
  };
  const hotMessages = buildHotNewsMessages(item);
  assert.match(hotMessages[0].content, /大肥鱼（鱼鱼）/);
  assert.match(hotMessages[0].content, /不要编造/);
  assert.match(hotMessages[1].content, /某大模型发布新版本/);
  assert.match(hotMessages[1].content, /量子位/);

  const nukeMessages = buildAiNukeMessages(item);
  assert.match(nukeMessages[0].content, /新智元/);
  assert.match(nukeMessages[0].content, /核弹瘫坐/);
  assert.match(nukeMessages[0].content, /不得编造/);
  assert.match(nukeMessages[1].content, /某大模型发布新版本/);
});
