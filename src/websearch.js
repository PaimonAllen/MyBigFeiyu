import { parseRssItems } from './news.js';
import { truncateText } from './util/text.js';

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const DEFAULT_BING_URL = 'https://www.bing.com/search';
const DEFAULT_OPENCODE_ENDPOINT = 'https://opencode.ai/console/api/websearch';

/**
 * 判断一条普通聊天消息是否明确要求联网搜索/查询最新信息。
 * 仅用于触发“联网搜索模式”；没有命中的普通闲聊保持原来的单次快速回复。
 */
export function detectWebSearchIntent(text) {
  const s = String(text ?? '').trim();
  if (!s) return false;
  const patterns = [
    /搜索/,
    /搜一下|搜一搜|搜搜|搜下|搜个/,
    /帮我搜|帮忙搜/,
    /联网/,
    /上网查|上网搜|在线查|在线搜|网上查|网上搜/,
    /查一下|查一查|查查|帮我查|帮忙查|查询一下|查询下/,
    /谷歌一下|google\s*(?:一下|搜索|搜)|用\s*google/i,
    /百度一下|必应一下|bing\s*一下|web\s*search|search\s+(?:the\s+)?web/i,
    /最新(?:消息|进展|动态|新闻|情况|版本|价格|发布)/,
    /实时(?:新闻|信息|消息|动态|数据|行情)/,
    /热搜|今日新闻|今天(?:有什么|有啥)?新闻/,
  ];
  return patterns.some((re) => re.test(s));
}

const CN_COUNT = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
};

/**
 * 解析自然语言找图请求（如「搜索大肥鱼圣诞相关图片」「帮我找3张初音未来壁纸」）。
 * 命中时返回 { keyword, count }；普通聊天返回 null。斜杠 /图图 指令不会走到这里。
 */
export function parseNaturalImageSearch(text, { aliases = [] } = {}) {
  let s = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return null;
  // 去掉开头的 @提及（真实 QQ @ 可能已由上游转为昵称/空白，这里兼容文本 @大肥鱼）
  s = s.replace(/^(?:@\S+\s*)+/, '').trim();
  const sortedAliases = [...aliases]
    .map((item) => String(item ?? '').trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const alias of sortedAliases) {
    if (s.toLowerCase().startsWith(alias.toLowerCase())) {
      s = s.slice(alias.length).replace(/^[\s,，:：]+/, '').trim();
      break;
    }
  }
  const re =
    /^(?:(?:帮我|帮忙|请|麻烦|给我)\s*)?(?:(?:联网|上网|在线|网上)\s*)?(?:搜索一下|搜索下|搜索|搜一搜|搜一下|搜搜|搜下|搜|找一下|找一找|找找|找几张|找张|找点|找|来几张|来一张|来张|来点|来|发几张|发一张|发张|发点|发|整几张|整点|整|想看)\s*(?:(\d+|[一二两三四五六七八九十]+)\s*[张个]?)?\s*([\s\S]*?)\s*(?:相关|有关)?的?\s*(图片|壁纸|照片|插画|立绘|头像|美图|图集|配图|海报)(?:[吧呀啊呢吗～~!！。.?？]*)$/;
  const match = re.exec(s);
  if (!match) return null;
  const rawKeyword = match[2]?.trim() || '';
  if (!rawKeyword || /^(?:这|那|看|了|过|到|给)/.test(rawKeyword)) return null;
  let count = 1;
  if (match[1]) {
    count = /^\d+$/.test(match[1]) ? Number(match[1]) : CN_COUNT[match[1]] || 1;
  }
  count = Math.min(10, Math.max(1, Number.isFinite(count) ? count : 1));
  const keyword = rawKeyword
    .replace(/^[「」“”"'《》【】]+|[「」“”"'《》【】]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!keyword) return null;
  return { keyword: truncateText(keyword, 60).trim(), count };
}

/**
 * 解析自然语言画图请求（如「帮我画一张芙宁娜 海边泳装」「画个 saber 海边」「大肥鱼画一张初音未来」）。
 * 只认明确的「画/绘制」动词，避免把“生成代码/生成表格”等普通请求误判成画图；
 * 命中返回 { topic }（横竖方图/seed 仍由 parseDrawRequest 统一处理）；普通聊天或疑问句返回 null。
 */
export function parseNaturalDrawRequest(text, { aliases = [] } = {}) {
  let s = String(text ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s || /^[/／]/.test(s)) return null;
  s = s.replace(/^(?:@\S+\s*)+/, '').trim();
  const sortedAliases = [...aliases]
    .map((item) => String(item ?? '').trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  for (const alias of sortedAliases) {
    if (s.toLowerCase().startsWith(alias.toLowerCase())) {
      s = s.slice(alias.length).replace(/^[\s,，:：]+/, '').trim();
      break;
    }
  }
  const re =
    /^(?:(?:请|請|麻烦|麻煩|拜托|拜託|帮我|幫我|帮忙|幫忙|给我|給我|能不能|可不可以|可以|能|想请你|想請你|你能|你可以|你能不能)\s*)*(?:画|畫|绘制|繪製)\s*(一下|一张|一張|一幅|一个|一個|个|张|張|幅)?\s*([\s\S]+)$/;
  const match = re.exec(s);
  if (!match) return null;
  const classifier = match[1] || '';
  let topic = String(match[2] || '')
    .trim()
    .replace(/^[「」『』“”"'《》【】\[\]()（）]+|[「」『』“”"'《》【】\[\]()（）]+$/g, '')
    .replace(/(?:[。.!！?？~～…]+|(?:\s*(?:吧|呀|啊|呢|嘛|呗|好不好|可以吗|行吗|谢谢|拜託|拜托))+)$/g, '')
    .trim();
  if (!topic) return null;
  if (/^(?:风|風|饼|餅|大饼|大餅|重点|重點|圈|押|蛇|龙|龍|等号|等號|线|線|法|图|圖|画|畫)$/.test(topic)) {
    return null;
  }
  if (
    !classifier &&
    /^(?:风|風|饼|餅|大饼|大餅|面|重点|重點|圈|押|线|線|法|图|圖|画|畫|家|室|廊|报|報|展|册|冊|笔|筆|纸|紙|板|架|具|师|師)/.test(
      topic,
    )
  ) {
    return null;
  }
  if (!classifier && topic.length < 2) return null;
  if (/^(?:怎么|如何|为什么|為什麼|能不能|是不是)/.test(topic)) return null;
  return { topic: truncateText(topic, 200).trim() };
}

export class WebSearchError extends Error {
  constructor(message, { status = 0, code = 'WEB_SEARCH_ERROR', detail = '' } = {}) {
    super(message);
    this.name = 'WebSearchError';
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

function cleanInline(value, max = 300) {
  return String(value ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function normalizeQuery(raw) {
  return String(raw ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
}

function normalizeResult(item, maxSnippetChars) {
  const url = String(item?.url ?? '').trim();
  if (!/^https?:\/\//i.test(url)) return null;
  const title = cleanInline(item?.title, 240) || url;
  const snippet = truncateText(cleanInline(item?.snippet, Math.max(maxSnippetChars * 2, 1000)), maxSnippetChars);
  const result = { title, url, snippet };
  if (item?.publishedAt) result.publishedAt = String(item.publishedAt);
  return result;
}

/**
 * 联网搜索服务：
 * 1) 若 OpenCode Console 托管搜索可用，优先调用它（POST /console/api/websearch，Key 同 OPENCODE_API_KEY）；
 * 2) 若托管搜索未开启/不可用，自动回退到 Bing RSS（不需要额外 Key，返回标题/链接/摘要）。
 * 每次工具调用独立执行，带内存缓存避免重复搜索。
 */
export class WebSearchService {
  constructor({
    logger = null,
    fetchImpl = globalThis.fetch,
    now = () => Date.now(),
    opencodeEndpoint = DEFAULT_OPENCODE_ENDPOINT,
    opencodeApiKey = '',
    bingSearchUrl = DEFAULT_BING_URL,
    timeoutMs = 15000,
    cacheTtlMs = 300000,
    maxResults = 5,
    maxSnippetChars = 800,
    userAgent = DEFAULT_USER_AGENT,
  } = {}) {
    this.logger = logger;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.opencodeEndpoint = String(opencodeEndpoint || '').trim();
    this.opencodeApiKey = String(opencodeApiKey || '').trim();
    this.bingSearchUrl = bingSearchUrl || DEFAULT_BING_URL;
    this.timeoutMs = Math.max(1000, timeoutMs || 15000);
    this.cacheTtlMs = Math.max(0, cacheTtlMs ?? 300000);
    this.maxResults = Math.min(8, Math.max(1, maxResults || 5));
    this.maxSnippetChars = Math.min(4000, Math.max(100, maxSnippetChars || 800));
    this.userAgent = userAgent;
    this.cache = new Map();
    this.opencodeUnavailable = false;
  }

  async request(url, { method = 'GET', headers = {}, body, timeoutMs = this.timeoutMs, signal } = {}) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.max(1, timeoutMs));
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      return await this.fetchImpl(url, {
        method,
        headers: {
          'User-Agent': this.userAgent,
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      if (timedOut) {
        throw new WebSearchError(`联网搜索超时（${timeoutMs}ms）`, { code: 'TIMEOUT' });
      }
      if (signal?.aborted) {
        throw new WebSearchError('联网搜索已取消', { code: 'ABORTED' });
      }
      throw new WebSearchError(`无法连接联网搜索服务：${err?.message || err}`, { code: 'NETWORK' });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
    }
  }

  async searchOpencode(query, { signal } = {}) {
    if (!this.opencodeEndpoint || !this.opencodeApiKey) {
      throw new WebSearchError('未配置 OpenCode 托管搜索', { code: 'DISABLED' });
    }
    const response = await this.request(this.opencodeEndpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.opencodeApiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: { query },
      signal,
    });
    if (!response.ok) {
      let detail = '';
      try {
        detail = (await response.text()).slice(0, 300);
      } catch {
        // ignore
      }
      throw new WebSearchError(
        `OpenCode 托管搜索返回 HTTP ${response.status}${detail ? `：${detail}` : ''}`,
        { status: response.status, code: response.status === 404 ? 'NOT_FOUND' : 'HTTP_ERROR', detail },
      );
    }
    const data = await response.json();
    const rawItems = Array.isArray(data?.results) ? data.results : [];
    const results = [];
    const seen = new Set();
    for (const item of rawItems) {
      const publishedMs = Number(item?.time?.published);
      const final = normalizeResult(
        {
          title: item?.title,
          url: item?.url,
          snippet: item?.content || item?.snippet || '',
          ...(Number.isFinite(publishedMs) && publishedMs > 0
            ? { publishedAt: new Date(publishedMs).toISOString() }
            : {}),
        },
        this.maxSnippetChars,
      );
      if (!final || seen.has(final.url)) continue;
      seen.add(final.url);
      results.push(final);
      if (results.length >= this.maxResults) break;
    }
    return { query, provider: 'opencode', results };
  }

  async searchBingRss(query, { signal } = {}) {
    const params = new URLSearchParams({
      format: 'rss',
      q: query,
      setlang: 'zh-hans',
    });
    const url = `${this.bingSearchUrl}?${params.toString()}`;
    const response = await this.request(url, {
      headers: {
        Accept: 'application/rss+xml, application/xml, text/xml, */*',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
      signal,
    });
    if (!response.ok) {
      throw new WebSearchError(`Bing RSS 搜索返回 HTTP ${response.status}`, {
        status: response.status,
        code: 'HTTP_ERROR',
      });
    }
    const xml = await response.text();
    const items = parseRssItems(xml, { feedName: 'Bing', max: Math.max(this.maxResults * 2, 10) });
    const results = [];
    const seen = new Set();
    for (const item of items) {
      const final = normalizeResult(
        {
          title: item.title,
          url: item.link,
          snippet: item.desc || item.title,
          ...(item.ts ? { publishedAt: new Date(item.ts).toISOString() } : {}),
        },
        this.maxSnippetChars,
      );
      if (!final || seen.has(final.url)) continue;
      seen.add(final.url);
      results.push(final);
      if (results.length >= this.maxResults) break;
    }
    return { query, provider: 'bing-rss', results };
  }

  rememberCache(key, result) {
    if (this.cache.size >= 100) {
      const oldest = this.cache.keys().next().value;
      this.cache.delete(oldest);
    }
    this.cache.set(key, { ts: this.now(), result });
  }

  async search(query, { signal } = {}) {
    const q = normalizeQuery(query);
    if (!q) throw new WebSearchError('搜索关键词不能为空', { code: 'BAD_QUERY' });
    const cacheKey = q.toLowerCase();
    const cached = this.cache.get(cacheKey);
    if (cached && this.cacheTtlMs > 0 && this.now() - cached.ts < this.cacheTtlMs) {
      return cached.result;
    }
    if (cached) this.cache.delete(cacheKey);

    if (this.opencodeEndpoint && this.opencodeApiKey && !this.opencodeUnavailable) {
      try {
        const result = await this.searchOpencode(q, { signal });
        if (result.results.length > 0) {
          this.rememberCache(cacheKey, result);
          return result;
        }
      } catch (err) {
        if (signal?.aborted || err?.code === 'ABORTED') throw err;
        const status = Number(err?.status || 0);
        if ([401, 402, 403, 404, 405].includes(status) || err?.code === 'DISABLED') {
          this.opencodeUnavailable = true;
          this.logger?.info?.(
            `[websearch] OpenCode 托管搜索不可用（${err?.status ? `HTTP ${err.status}` : err?.code || '未启用'}），自动改用 Bing RSS 备用搜索`,
          );
        } else {
          this.logger?.warn?.(`[websearch] OpenCode 托管搜索失败，改用 Bing RSS：${err?.message || err}`);
        }
      }
    }

    const result = await this.searchBingRss(q, { signal });
    if (result.results.length > 0) this.rememberCache(cacheKey, result);
    return result;
  }
}
