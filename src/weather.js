const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const WIKIPEDIA_API_URL = 'https://zh.wikipedia.org/w/api.php';
const BING_SEARCH_URL = 'https://www.bing.com/search';
const DEFAULT_UA = 'MyBigFeiyu/0.1 (QQ bot weather; https://github.com/PaimonAllen/MyBigFeiyu)';

// Open-Meteo 的地理编码对部分中文外国城市名支持不佳（如「东京」会命中江苏小镇、「纽约」查不到），
// 这里把常见外国城市中文名映射为英文再查，结果仍用中文展示。
const CITY_QUERY_ALIASES = new Map([
  ['东京', 'Tokyo'],
  ['東京', 'Tokyo'],
  ['大阪', 'Osaka'],
  ['京都', 'Kyoto'],
  ['札幌', 'Sapporo'],
  ['福冈', 'Fukuoka'],
  ['名古屋', 'Nagoya'],
  ['横滨', 'Yokohama'],
  ['冲绳', 'Okinawa'],
  ['首尔', 'Seoul'],
  ['首爾', 'Seoul'],
  ['釜山', 'Busan'],
  ['纽约', 'New York'],
  ['紐約', 'New York'],
  ['洛杉矶', 'Los Angeles'],
  ['旧金山', 'San Francisco'],
  ['芝加哥', 'Chicago'],
  ['西雅图', 'Seattle'],
  ['波士顿', 'Boston'],
  ['华盛顿', 'Washington'],
  ['拉斯维加斯', 'Las Vegas'],
  ['夏威夷', 'Honolulu'],
  ['伦敦', 'London'],
  ['倫敦', 'London'],
  ['巴黎', 'Paris'],
  ['柏林', 'Berlin'],
  ['罗马', 'Rome'],
  ['马德里', 'Madrid'],
  ['巴塞罗那', 'Barcelona'],
  ['阿姆斯特丹', 'Amsterdam'],
  ['维也纳', 'Vienna'],
  ['苏黎世', 'Zurich'],
  ['日内瓦', 'Geneva'],
  ['莫斯科', 'Moscow'],
  ['伊斯坦布尔', 'Istanbul'],
  ['新加坡', 'Singapore'],
  ['曼谷', 'Bangkok'],
  ['吉隆坡', 'Kuala Lumpur'],
  ['雅加达', 'Jakarta'],
  ['马尼拉', 'Manila'],
  ['河内', 'Hanoi'],
  ['金边', 'Phnom Penh'],
  ['悉尼', 'Sydney'],
  ['墨尔本', 'Melbourne'],
  ['奥克兰', 'Auckland'],
  ['温哥华', 'Vancouver'],
  ['多伦多', 'Toronto'],
  ['迪拜', 'Dubai'],
  ['多哈', 'Doha'],
  ['孟买', 'Mumbai'],
  ['新德里', 'New Delhi'],
  ['开罗', 'Cairo'],
  ['圣保罗', 'Sao Paulo'],
  ['里约热内卢', 'Rio de Janeiro'],
  ['墨西哥城', 'Mexico City'],
]);

// 用于把「城市+区/地标」拆成结构化查询（如 杭州西湖区 → 西湖区, 杭州），也用于识别常见城市前缀
const CHINESE_CITIES = [
  '北京', '上海', '天津', '重庆', '广州', '深圳', '杭州', '南京', '苏州', '成都', '武汉', '西安',
  '郑州', '长沙', '青岛', '大连', '沈阳', '哈尔滨', '长春', '济南', '合肥', '福州', '厦门', '南昌',
  '昆明', '贵阳', '南宁', '海口', '三亚', '太原', '石家庄', '呼和浩特', '兰州', '西宁', '银川',
  '乌鲁木齐', '拉萨', '香港', '澳门', '台北', '高雄', '台中', '台南', '新北', '桃园', '东莞', '佛山',
  '珠海', '中山', '惠州', '宁波', '温州', '无锡', '常州', '徐州', '南通', '扬州', '绍兴', '嘉兴',
  '金华', '台州', '泉州', '烟台', '潍坊', '临沂', '洛阳', '开封', '唐山', '保定', '秦皇岛', '包头',
  '鄂尔多斯', '绵阳', '乐山', '大理', '丽江', '桂林', '柳州', '湛江', '汕头', '揭阳', '潮州', '清远',
  '肇庆', '江门', '茂名', '韶关', '梅州', '汕尾', '阳江', '河源', '云浮', '张家界', '宜昌', '襄阳',
  '荆州', '黄石', '十堰', '孝感', '株洲', '湘潭', '衡阳', '岳阳', '常德', '郴州', '九江', '赣州',
  '景德镇', '上饶', '宜春', '吉安', '芜湖', '蚌埠', '安庆', '马鞍山', '阜阳', '莆田', '漳州',
  '龙岩', '三明', '南平', '宁德', '北海', '玉林', '儋州', '泰州', '镇江', '淮安', '盐城', '连云港',
  '宿迁', '丽水', '衢州', '舟山', '湖州', '义乌', '昆山', '姜堰', '溧阳', '常熟', '张家港', '太仓',
  '江阴', '宜兴', '丹阳', '靖江', '泰兴', '兴化', '如皋', '海安', '启东', '海门', '东台', '高邮',
  '仪征', '诸暨', '余姚', '慈溪', '瑞安', '乐清', '温岭', '临海', '晋江', '石狮', '福清', '南安',
  '惠安', '安溪', '漳浦', '龙海', '武夷山', '建瓯', '邵武', '建阳',
];

const KNOWN_CITY_PREFIXES = [...new Set([...CITY_QUERY_ALIASES.keys(), ...CHINESE_CITIES])].sort(
  (a, b) => b.length - a.length,
);

const WMO_CODES = {
  0: ['晴', '☀️'],
  1: ['晴间多云', '🌤️'],
  2: ['多云', '⛅'],
  3: ['阴', '☁️'],
  45: ['雾', '🌫️'],
  48: ['雾凇', '🌫️'],
  51: ['小毛毛雨', '🌦️'],
  53: ['毛毛雨', '🌦️'],
  55: ['大毛毛雨', '🌧️'],
  56: ['冻毛毛雨', '🌧️'],
  57: ['强冻毛毛雨', '🌧️'],
  61: ['小雨', '🌧️'],
  63: ['中雨', '🌧️'],
  65: ['大雨', '🌧️'],
  66: ['冻雨', '🌧️'],
  67: ['强冻雨', '🌧️'],
  71: ['小雪', '🌨️'],
  73: ['中雪', '🌨️'],
  75: ['大雪', '❄️'],
  77: ['米雪', '🌨️'],
  80: ['阵雨', '🌦️'],
  81: ['中阵雨', '🌧️'],
  82: ['强阵雨', '⛈️'],
  85: ['阵雪', '🌨️'],
  86: ['强阵雪', '❄️'],
  95: ['雷阵雨', '⛈️'],
  96: ['雷阵雨伴冰雹', '⛈️'],
  99: ['强雷阵雨伴冰雹', '⛈️'],
};

const WIND_DIRECTIONS = ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'];
const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const DAY_LABELS = ['今天', '明天', '后天'];
const DISTRICTLIKE_RE = /(新区|区|县|镇|街道|旗)$/;
const OPEN_METEO_MIN_SCORE = 55;
const NOMINATIM_MIN_SCORE = 50;

export function describeWeatherCode(code) {
  const item = WMO_CODES[Number(code)];
  return item ? { text: item[0], emoji: item[1] } : { text: '未知天气', emoji: '🌡️' };
}

export function describeWindDirection(degrees) {
  const deg = Number(degrees);
  if (!Number.isFinite(deg)) return '风向不定';
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return WIND_DIRECTIONS[idx];
}

function roundTemp(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function formatNumber(value, digits = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return n.toFixed(digits).replace(/\.0+$/, '');
}

export function formatDateLabel(dateStr) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr ?? '').trim());
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(date.getTime())) return '';
  return `${month}月${day}日（${WEEKDAYS[date.getUTCDay()]}）`;
}

function cleanName(value) {
  return String(value ?? '').split(/[;；]/)[0].trim();
}

function normalizeInputCity(raw) {
  return String(raw ?? '').trim().replace(/\s+/g, ' ');
}

/** 比较地名是否只是省略/补全了「市」后缀：这种情况属于正常行政后缀，不提示模糊匹配 */
function normalizeName(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s·•,，.。;；、\-—_()（）[\]【】]/g, '')
    .replace(/市$/, '');
}

function buildMatchHint(query, matchedName) {
  const q = normalizeName(query);
  const m = normalizeName(matchedName);
  if (!m || q === m) return null;
  const matchedRaw = String(matchedName ?? '').trim();
  if (!matchedRaw || matchedRaw === String(query ?? '').trim()) return null;
  return `已按「${matchedRaw}」自动匹配`;
}

function truncateLocal(text, max = 90) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function cleanHtmlText(html) {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;|&ensp;|&emsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\s+/g, ' ')
    .trim();
}

/** 把「杭州西湖区」「东京涩谷区」「北京朝阳区」拆成 city+rest；同时兼容「北京市朝阳区」 */
export function splitCityDistrict(city) {
  const trimmed = normalizeInputCity(city);
  if (trimmed.length < 3) return null;
  for (const prefix of KNOWN_CITY_PREFIXES) {
    if (!trimmed.startsWith(prefix)) continue;
    let rest = trimmed.slice(prefix.length).trim();
    if (!rest) continue;
    if (rest.startsWith('市')) rest = rest.slice(1).trim();
    if (rest.length < 2 || rest === prefix) continue;
    return { city: prefix, rest, nominatimQuery: `${rest}, ${prefix}` };
  }
  const match = /^(.+?市)([\u4e00-\u9fa5]{2,8}?(?:新区|区|县|镇|街道))$/.exec(trimmed);
  if (match) {
    return { city: match[1], rest: match[2], nominatimQuery: `${match[2]}, ${match[1]}` };
  }
  return null;
}

function isDistrictStyle(city) {
  return DISTRICTLIKE_RE.test(city) || Boolean(splitCityDistrict(city));
}

function buildOpenMeteoVariants(city) {
  const base = city.trim();
  const list = [base];
  if (/(新区|区|县|市|州|盟|旗|镇|街道)$/.test(base) && base.length >= 3) {
    const stripped = base.replace(/(新区|区|县|市|州|盟|旗|镇|街道)$/, '');
    if (stripped.length >= 2) list.push(stripped);
  } else if (/^[\u4e00-\u9fa5]{2,8}$/.test(base)) {
    for (const suffix of ['市', '区', '县', '州', '盟', '旗', '镇', '街道']) list.push(base + suffix);
  }
  return [...new Set(list)];
}

function scoreOpenMeteoResult(result, queryCity, variant, aliasUsed) {
  const name = normalizeName(result.name);
  const qName = normalizeName(queryCity);
  const vName = normalizeName(variant);
  let score = 0;
  if (name && name === vName) score += 35;
  if (name && name === qName) score += 20;
  if (aliasUsed) score += 35;
  const country = String(result.country || '');
  if (country === '中国' || country === 'China') score += 5;
  const population = Number(result.population) || 0;
  if (population > 0) score += Math.min(45, Math.log10(population + 1) * 9);
  const code = String(result.feature_code || '');
  if (code === 'PPLC' || code === 'PPLA') score += 22;
  else if (code === 'PPLA2' || code === 'PPLA3' || code === 'PPLA4') score += 14;
  else if (code === 'PPL') score += population > 0 ? 5 : -30;
  return score;
}

function scoreNominatimResult(result, queryCity) {
  const category = String(result.category || '');
  const type = String(result.type || '');
  const addrType = String(result.addresstype || '');
  let score = 0;
  if (category === 'boundary' && type === 'administrative') score += 38;
  else if (category === 'place') score += 24;
  else if (category === 'boundary') score += 12;
  else if (
    ['amenity', 'railway', 'shop', 'building', 'natural', 'tourism', 'leisure', 'highway', 'waterway', 'landuse', 'historic', 'office'].includes(
      category,
    )
  ) {
    score -= 24;
  } else {
    score += 4;
  }
  if (
    [
      'city',
      'town',
      'municipality',
      'county',
      'state',
      'province',
      'region',
      'district',
      'borough',
      'suburb',
      'quarter',
      'neighbourhood',
      'village',
      'hamlet',
    ].includes(addrType)
  ) {
    score += 16;
  }
  const importance = Number(result.importance);
  if (Number.isFinite(importance)) score += Math.min(18, importance * 25);
  const rank = Number(result.place_rank);
  if (Number.isFinite(rank) && rank >= 10 && rank <= 18) score += 6;
  const name = normalizeName(result.name);
  const qName = normalizeName(queryCity);
  const qRaw = String(queryCity || '').toLowerCase();
  const nRaw = String(result.name || '').toLowerCase();
  if (
    (name && qName && (qName.includes(name) || name.includes(qName))) ||
    (nRaw && qRaw && (qRaw.includes(nRaw) || nRaw.includes(qRaw)))
  ) {
    score += 22;
  }
  return score;
}

/**
 * 天气查询：Open-Meteo 当前/三天预报 + 全球/区县级地理编码（Open-Meteo + Nominatim），
 * 找不到时自动联网搜索（维基百科坐标 / 必应结果），并支持「姜堰 → 姜堰市」等模糊匹配。
 */
export class WeatherFetcher {
  constructor({
    fetchImpl = globalThis.fetch,
    geocodingBaseUrl = GEOCODING_URL,
    forecastBaseUrl = FORECAST_URL,
    nominatimBaseUrl = NOMINATIM_URL,
    wikipediaApiUrl = WIKIPEDIA_API_URL,
    bingSearchUrl = BING_SEARCH_URL,
    timeoutMs = 12_000,
    geocodeTimeoutMs = 8_000,
    cacheTtlMs = 10 * 60_000,
    cacheMaxEntries = 100,
    now = () => Date.now(),
    logger = null,
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.geocodingBaseUrl = geocodingBaseUrl;
    this.forecastBaseUrl = forecastBaseUrl;
    this.nominatimBaseUrl = nominatimBaseUrl;
    this.wikipediaApiUrl = wikipediaApiUrl;
    this.bingSearchUrl = bingSearchUrl;
    this.timeoutMs = timeoutMs;
    this.geocodeTimeoutMs = geocodeTimeoutMs;
    this.cacheTtlMs = cacheTtlMs;
    this.cacheMaxEntries = cacheMaxEntries;
    this.now = now;
    this.logger = logger;
    this.cache = new Map();
  }

  async request(url, { headers = {}, timeoutMs = this.timeoutMs, label = '天气接口' } = {}) {
    if (typeof this.fetchImpl !== 'function') throw new Error('当前环境不支持 fetch，无法查询天气');
    let res;
    try {
      res = await this.fetchImpl(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'User-Agent': DEFAULT_UA, ...headers },
      });
    } catch (err) {
      if (err?.name === 'TimeoutError') throw new Error(`${label}请求超时`);
      throw new Error(`${label}请求失败：${err?.message || err}`, { cause: err });
    }
    if (!res?.ok) throw new Error(`${label}返回 HTTP ${res?.status ?? '?'}`);
    return res;
  }

  async requestJson(url, options = {}) {
    const res = await this.request(url, options);
    try {
      return await res.json();
    } catch (err) {
      throw new Error('天气接口返回了无法解析的数据', { cause: err });
    }
  }

  async requestText(url, options = {}) {
    const res = await this.request(url, options);
    return res.text();
  }

  // ---------- Open-Meteo 地理编码（含模糊后缀匹配） ----------

  async openMeteoForQuery(variant, queryCity, { aliasUsed = false } = {}) {
    const params = new URLSearchParams({
      name: variant,
      count: '5',
      language: 'zh',
      format: 'json',
    });
    const data = await this.requestJson(`${this.geocodingBaseUrl}?${params.toString()}`, {
      timeoutMs: this.geocodeTimeoutMs,
      label: 'Open-Meteo 地理编码',
    });
    const results = Array.isArray(data?.results) ? data.results : [];
    let best = null;
    for (const r of results) {
      const lat = Number(r?.latitude);
      const lon = Number(r?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const score = scoreOpenMeteoResult(r, queryCity, variant, aliasUsed);
      if (!best || score > best.score) best = { result: r, score, variant };
    }
    if (!best || best.score < OPEN_METEO_MIN_SCORE) return null;
    return best;
  }

  toOpenMeteoResolution(match, city, { aliasUsed = false } = {}) {
    const r = match.result;
    const name = cleanName(r.name) || match.variant;
    const place = {
      name,
      latitude: Number(r.latitude),
      longitude: Number(r.longitude),
      country: cleanName(r.country),
      admin1: cleanName(r.admin1),
      admin2: cleanName(r.admin2),
      timezone: r.timezone || '',
    };
    return {
      place,
      matchedName: name,
      via: 'open-meteo',
      hint: aliasUsed ? null : buildMatchHint(city, name),
    };
  }

  async resolveOpenMeteo(city) {
    const alias = CITY_QUERY_ALIASES.get(city);
    if (alias) {
      const match = await this.openMeteoForQuery(alias, city, { aliasUsed: true });
      if (match) return this.toOpenMeteoResolution(match, city, { aliasUsed: true });
    }
    if (!alias) {
      const primary = await this.openMeteoForQuery(city, city);
      if (primary) return this.toOpenMeteoResolution(primary, city);
    }
    const variants = buildOpenMeteoVariants(city).slice(1);
    if (variants.length === 0) return null;
    const settled = await Promise.allSettled(variants.map((variant) => this.openMeteoForQuery(variant, city)));
    let firstError = null;
    for (let i = 0; i < settled.length; i += 1) {
      const item = settled[i];
      if (item.status === 'fulfilled') {
        if (item.value) return this.toOpenMeteoResolution(item.value, city);
      } else if (!firstError) {
        firstError = item.reason;
      }
    }
    if (firstError) throw firstError;
    return null;
  }

  // ---------- Nominatim（OpenStreetMap）：全球城市 + 区县级 ----------

  async resolveNominatim(city) {
    const split = splitCityDistrict(city);
    const query = split ? split.nominatimQuery : city;
    const params = new URLSearchParams({
      q: query,
      format: 'jsonv2',
      limit: '5',
      addressdetails: '1',
      'accept-language': 'zh-CN',
    });
    const data = await this.requestJson(`${this.nominatimBaseUrl}?${params.toString()}`, {
      headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' },
      timeoutMs: this.geocodeTimeoutMs,
      label: 'OpenStreetMap 地理编码',
    });
    const results = Array.isArray(data) ? data : [];
    let best = null;
    for (const r of results) {
      const lat = Number(r?.lat);
      const lon = Number(r?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const score = scoreNominatimResult(r, city);
      if (!best || score > best.score) best = { result: r, score };
    }
    if (!best || best.score < NOMINATIM_MIN_SCORE) return null;
    const r = best.result;
    const addr = r.address || {};
    const name = cleanName(r.name) || cleanName(String(r.display_name || '').split(',')[0]) || city;
    const place = {
      name,
      latitude: Number(r.lat),
      longitude: Number(r.lon),
      country: cleanName(addr.country),
      admin1: cleanName(addr.state || addr.province || addr.region),
      admin2: cleanName(addr.city || addr.county || addr.municipality),
      timezone: '',
    };
    return {
      place,
      matchedName: name,
      via: 'nominatim',
      hint: buildMatchHint(city, name),
    };
  }

  // ---------- 联网搜索：维基百科（可拿到坐标） ----------

  async resolveWikipedia(city) {
    const searchParams = new URLSearchParams({
      action: 'query',
      list: 'search',
      srsearch: city,
      srlimit: '3',
      format: 'json',
      utf8: '1',
      formatversion: '2',
    });
    const searchData = await this.requestJson(`${this.wikipediaApiUrl}?${searchParams.toString()}`, {
      headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' },
      timeoutMs: this.geocodeTimeoutMs,
      label: '维基百科搜索',
    });
    const titles = (Array.isArray(searchData?.query?.search) ? searchData.query.search : [])
      .map((item) => String(item?.title || '').trim())
      .filter(Boolean);
    if (titles.length === 0) return null;
    const coordParams = new URLSearchParams({
      action: 'query',
      titles: titles.join('|'),
      prop: 'coordinates',
      colimit: 'max',
      format: 'json',
      utf8: '1',
      formatversion: '2',
    });
    const coordData = await this.requestJson(`${this.wikipediaApiUrl}?${coordParams.toString()}`, {
      headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' },
      timeoutMs: this.geocodeTimeoutMs,
      label: '维基百科坐标查询',
    });
    const pages = Array.isArray(coordData?.query?.pages)
      ? coordData.query.pages
      : Object.values(coordData?.query?.pages || {});
    const byTitle = new Map(pages.map((p) => [String(p?.title || ''), p]));
    for (const title of titles) {
      const page = byTitle.get(title);
      const coord = Array.isArray(page?.coordinates) ? page.coordinates[0] : page?.coordinates;
      const lat = Number(coord?.lat);
      const lon = Number(coord?.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      return {
        place: {
          name: title,
          latitude: lat,
          longitude: lon,
          country: '',
          admin1: '',
          admin2: '',
          timezone: '',
        },
        matchedName: title,
        via: '联网搜索（维基百科）',
        hint: `未收录该地名，已联网搜索维基百科定位为「${title}」`,
        onlineSearch: true,
      };
    }
    return null;
  }

  // ---------- 联网搜索：必应（最后兜底，把搜索结果摘要回给用户） ----------

  async searchBing(city) {
    const params = new URLSearchParams({
      q: `${city} 天气`,
      setlang: 'zh-Hans',
      cc: 'CN',
    });
    const html = await this.requestText(`${this.bingSearchUrl}?${params.toString()}`, {
      headers: { 'Accept-Language': 'zh-CN,zh;q=0.9' },
      timeoutMs: this.timeoutMs,
      label: '必应联网搜索',
    });
    const results = [];
    const re = /<li class="b_algo"[\s\S]*?<h2[^>]*>([\s\S]*?)<\/h2>[\s\S]*?<p[^>]*>([\s\S]*?)<\/p>/g;
    let match;
    while ((match = re.exec(html)) && results.length < 3) {
      const title = cleanHtmlText(match[1]);
      const snippet = cleanHtmlText(match[2]);
      if (title && snippet) results.push({ title, snippet });
    }
    return results;
  }

  // ---------- 预报获取 ----------

  async fetchForecast(place) {
    const params = new URLSearchParams({
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      current:
        'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      timezone: 'auto',
      forecast_days: '3',
      wind_speed_unit: 'ms',
    });
    const data = await this.requestJson(`${this.forecastBaseUrl}?${params.toString()}`, {
      label: 'Open-Meteo 天气',
    });
    const current = data?.current;
    const daily = data?.daily;
    if (!current || !daily) throw new Error('天气接口返回数据不完整');
    const currentCode = describeWeatherCode(current.weather_code);
    const at = (value, index) => (Array.isArray(value) ? value[index] : index === 0 ? value : undefined);
    const dayCount = Array.isArray(daily.time) ? Math.min(3, Math.max(1, daily.time.length)) : 1;
    const days = [];
    for (let i = 0; i < dayCount; i += 1) {
      const code = Number(at(daily.weather_code, i));
      const codeInfo = describeWeatherCode(code);
      days.push({
        date: typeof at(daily.time, i) === 'string' ? at(daily.time, i) : '',
        weatherCode: code,
        max: Number(at(daily.temperature_2m_max, i)),
        min: Number(at(daily.temperature_2m_min, i)),
        precipitationProbability: Number(at(daily.precipitation_probability_max, i)),
        ...codeInfo,
      });
    }
    return {
      place,
      current: {
        time: current.time || '',
        date: String(current.time || '').slice(0, 10) || days[0]?.date || '',
        temperature: Number(current.temperature_2m),
        apparent: Number(current.apparent_temperature),
        humidity: Number(current.relative_humidity_2m),
        precipitation: Number(current.precipitation ?? 0),
        windSpeed: Number(current.wind_speed_10m),
        windDirection: Number(current.wind_direction_10m),
        weatherCode: Number(current.weather_code),
        ...currentCode,
      },
      days,
      today: days[0],
      tomorrow: days[1] || null,
      dayAfterTomorrow: days[2] || null,
    };
  }

  rememberCache(key, value) {
    if (this.cache.size >= this.cacheMaxEntries) {
      const oldestKey = this.cache.keys().next().value;
      this.cache.delete(oldestKey);
    }
    this.cache.set(key, { ts: this.now(), value });
  }

  async lookup(rawCity) {
    const city = normalizeInputCity(rawCity);
    if (!city) return { found: false, city: '', searched: false, webResults: [] };
    const cacheKey = city.toLowerCase();
    const cached = this.cache.get(cacheKey);
    if (cached) {
      const ttl = cached.value?.found ? this.cacheTtlMs : Math.min(this.cacheTtlMs, 3 * 60_000);
      if (this.now() - cached.ts < ttl) return cached.value;
    }

    let resolution = null;
    let lastError = null;
    const attempt = async (fn, label) => {
      try {
        return await fn();
      } catch (err) {
        lastError = err;
        this.logger?.warn?.(`[weather] ${label}失败 city=${city}：${err?.message || err}`);
        return null;
      }
    };

    if (isDistrictStyle(city)) {
      resolution = await attempt(() => this.resolveNominatim(city), 'OpenStreetMap 地理编码');
      if (!resolution) resolution = await attempt(() => this.resolveOpenMeteo(city), 'Open-Meteo 地理编码');
    } else {
      resolution = await attempt(() => this.resolveOpenMeteo(city), 'Open-Meteo 地理编码');
      if (!resolution) resolution = await attempt(() => this.resolveNominatim(city), 'OpenStreetMap 地理编码');
    }
    if (!resolution) resolution = await attempt(() => this.resolveWikipedia(city), '维基百科联网搜索');
    if (!resolution) {
      let webResults = [];
      let searched = false;
      try {
        searched = true;
        webResults = await this.searchBing(city);
      } catch (err) {
        lastError = lastError || err;
        this.logger?.warn?.(`[weather] 必应联网搜索失败 city=${city}：${err?.message || err}`);
      }
      if (webResults.length > 0) {
        const result = { found: false, city, searched: true, webResults };
        this.rememberCache(cacheKey, result);
        return result;
      }
      if (lastError) throw lastError;
      const result = { found: false, city, searched, webResults: [] };
      this.rememberCache(cacheKey, result);
      return result;
    }

    const data = await this.fetchForecast(resolution.place);
    data.city = city;
    data.matchedName = resolution.matchedName || resolution.place.name || city;
    data.matchHint = resolution.hint || null;
    data.locationVia = resolution.via;
    data.onlineSearch = Boolean(resolution.onlineSearch);
    const result = { found: true, data };
    this.rememberCache(cacheKey, result);
    this.logger?.info?.(
      `[weather] 查询成功 city=${city} place=${data.place.name} via=${data.locationVia}${data.matchHint ? ` hint=${data.matchHint}` : ''}`,
    );
    return result;
  }

  async getByCity(rawCity) {
    const result = await this.lookup(rawCity);
    return result.found ? result.data : null;
  }
}

function isSameRegion(admin1, city) {
  const a = String(admin1 || '').trim();
  const c = String(city || '').trim();
  if (!a) return true;
  if (!c) return false;
  return a === c || a.startsWith(c) || c.startsWith(a.replace(/[省市自治区特别行政区]$/, '')) || c.includes(a.replace(/[省市自治区特别行政区]$/, ''));
}

export function formatWeather(data) {
  if (!data?.current || !data?.place) return '暂时没有查到天气数据呢。';
  const days = Array.isArray(data.days) && data.days.length > 0 ? data.days : data.today ? [data.today] : [];
  if (days.length === 0) return '暂时没有查到天气数据呢。';
  const city = data.city || data.place.name || '当地';
  const region = [];
  if (data.place.country && data.place.country !== '中国') {
    region.push(data.place.country);
  } else if (!isSameRegion(data.place.admin1, city)) {
    region.push(data.place.admin1);
  }
  const label = region.length > 0 ? `${city}（${region.join(' · ')}）` : city;
  const cur = data.current;
  const temp = roundTemp(cur.temperature);
  const feels = roundTemp(cur.apparent);
  const humidity = Number.isFinite(cur.humidity) ? Math.round(cur.humidity) : null;
  const wind = formatNumber(cur.windSpeed, 1);
  const precip = formatNumber(cur.precipitation, 1);
  const currentDate = formatDateLabel(cur.date || cur.time || days[0].date);
  const lines = [
    `${label} ${currentDate ? `${currentDate} ` : ''}当前天气 ${cur.emoji} ${cur.text}，气温 ${temp ?? '?'}°C（体感 ${feels ?? '?'}°C）`,
    `湿度 ${humidity ?? '?'}% · ${describeWindDirection(cur.windDirection)} ${wind ?? '?'} m/s · 当前降水 ${precip ?? '0'} mm`,
  ];
  for (let i = 0; i < Math.min(3, days.length); i += 1) {
    const day = days[i];
    const dateLabel = formatDateLabel(day.date);
    const min = roundTemp(day.min);
    const max = roundTemp(day.max);
    const prob = Number.isFinite(day.precipitationProbability)
      ? `，降水概率 ${Math.round(day.precipitationProbability)}%`
      : '';
    lines.push(
      `${DAY_LABELS[i]} ${dateLabel ? `${dateLabel} ` : ''}${day.emoji} ${day.text}，${min ?? '?'}~${max ?? '?'}°C${prob}`,
    );
  }
  if (data.matchHint) lines.push(`（小提示：${data.matchHint}）`);
  lines.push('（数据来源：Open-Meteo）');
  return lines.join('\n');
}

export function formatWebSearchReply(city, webResults = []) {
  const list = Array.isArray(webResults) ? webResults.filter((item) => item?.title || item?.snippet) : [];
  if (list.length === 0) {
    return `没有找到城市「${city}」，联网搜索也没有找到可靠结果呢…可以试试加上省份/国家或换个写法（例如 /天气 杭州西湖区）。`;
  }
  const lines = [`没有找到城市「${city}」的天气信息，已立即联网搜索：`];
  for (let i = 0; i < Math.min(3, list.length); i += 1) {
    const title = truncateLocal(list[i].title, 42);
    const snippet = truncateLocal(list[i].snippet, 100);
    lines.push(`${i + 1}. ${title}${snippet ? `：${snippet}` : ''}`);
  }
  lines.push('（可以加上省份/国家或换个写法再试试，例如 /天气 杭州西湖区）');
  return lines.join('\n');
}
