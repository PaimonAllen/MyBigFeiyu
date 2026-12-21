const GEOCODING_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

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

/**
 * 天气查询：Open-Meteo 免费免密钥接口（地理编码 + 当前天气 + 今日预报），带内存缓存。
 */
export class WeatherFetcher {
  constructor({
    fetchImpl = globalThis.fetch,
    geocodingBaseUrl = GEOCODING_URL,
    forecastBaseUrl = FORECAST_URL,
    timeoutMs = 12_000,
    cacheTtlMs = 10 * 60_000,
    cacheMaxEntries = 100,
    now = () => Date.now(),
    logger = null,
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.geocodingBaseUrl = geocodingBaseUrl;
    this.forecastBaseUrl = forecastBaseUrl;
    this.timeoutMs = timeoutMs;
    this.cacheTtlMs = cacheTtlMs;
    this.cacheMaxEntries = cacheMaxEntries;
    this.now = now;
    this.logger = logger;
    this.cache = new Map();
  }

  async requestJson(url) {
    if (typeof this.fetchImpl !== 'function') throw new Error('当前环境不支持 fetch，无法查询天气');
    let res;
    try {
      res = await this.fetchImpl(url, {
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: { 'User-Agent': 'MyBigFeiyu/0.1 (QQ bot weather command)' },
      });
    } catch (err) {
      if (err?.name === 'TimeoutError') throw new Error('天气接口请求超时');
      throw new Error(`天气接口请求失败：${err?.message || err}`, { cause: err });
    }
    if (!res?.ok) throw new Error(`天气接口返回 HTTP ${res?.status ?? '?'}`);
    try {
      return await res.json();
    } catch (err) {
      throw new Error('天气接口返回了无法解析的数据', { cause: err });
    }
  }

  async geocode(city) {
    const alias = CITY_QUERY_ALIASES.get(city) || city;
    const params = new URLSearchParams({
      name: alias,
      count: '1',
      language: 'zh',
      format: 'json',
    });
    const data = await this.requestJson(`${this.geocodingBaseUrl}?${params.toString()}`);
    const hit = Array.isArray(data?.results) ? data.results[0] : null;
    if (!hit || !Number.isFinite(Number(hit.latitude)) || !Number.isFinite(Number(hit.longitude))) {
      return null;
    }
    return {
      name: hit.name || city,
      latitude: Number(hit.latitude),
      longitude: Number(hit.longitude),
      country: hit.country || '',
      admin1: hit.admin1 || '',
      timezone: hit.timezone || '',
    };
  }

  async fetchForecast(place) {
    const params = new URLSearchParams({
      latitude: String(place.latitude),
      longitude: String(place.longitude),
      current:
        'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      timezone: 'auto',
      forecast_days: '1',
      wind_speed_unit: 'ms',
    });
    const data = await this.requestJson(`${this.forecastBaseUrl}?${params.toString()}`);
    const current = data?.current;
    const daily = data?.daily;
    if (!current || !daily) throw new Error('天气接口返回数据不完整');
    const currentCode = describeWeatherCode(current.weather_code);
    const dailyCode = describeWeatherCode(Array.isArray(daily.weather_code) ? daily.weather_code[0] : daily.weather_code);
    return {
      place,
      current: {
        time: current.time || '',
        temperature: Number(current.temperature_2m),
        apparent: Number(current.apparent_temperature),
        humidity: Number(current.relative_humidity_2m),
        precipitation: Number(current.precipitation ?? 0),
        windSpeed: Number(current.wind_speed_10m),
        windDirection: Number(current.wind_direction_10m),
        weatherCode: Number(current.weather_code),
        ...currentCode,
      },
      today: {
        weatherCode: Number(Array.isArray(daily.weather_code) ? daily.weather_code[0] : daily.weather_code),
        max: Number(Array.isArray(daily.temperature_2m_max) ? daily.temperature_2m_max[0] : daily.temperature_2m_max),
        min: Number(Array.isArray(daily.temperature_2m_min) ? daily.temperature_2m_min[0] : daily.temperature_2m_min),
        precipitationProbability: Array.isArray(daily.precipitation_probability_max)
          ? Number(daily.precipitation_probability_max[0])
          : Number(daily.precipitation_probability_max),
        ...dailyCode,
      },
    };
  }

  async getByCity(rawCity) {
    const city = String(rawCity ?? '').trim().replace(/\s+/g, ' ');
    if (!city) return null;
    const cacheKey = city.toLowerCase();
    const cached = this.cache.get(cacheKey);
    if (cached && this.now() - cached.ts < this.cacheTtlMs) return cached.data;
    const place = await this.geocode(city);
    if (!place) return null;
    const data = await this.fetchForecast(place);
    data.city = city;
    if (this.cache.size >= this.cacheMaxEntries) {
      const oldestKey = this.cache.keys().next().value;
      this.cache.delete(oldestKey);
    }
    this.cache.set(cacheKey, { ts: this.now(), data });
    this.logger?.info?.(`[weather] 查询成功 city=${city} place=${place.name} temp=${data.current.temperature}°C`);
    return data;
  }
}

function isSameRegion(admin1, city) {
  const a = String(admin1 || '').trim();
  const c = String(city || '').trim();
  if (!a) return true;
  if (!c) return false;
  return a === c || a.startsWith(c) || c.startsWith(a.replace(/[省市自治区特别行政区]$/, ''));
}

export function formatWeather(data) {
  if (!data?.current || !data?.today || !data?.place) return '暂时没有查到天气数据呢。';
  const city = data.city || data.place.name || '当地';
  const region = [];
  if (data.place.country && data.place.country !== '中国') {
    region.push(data.place.country);
  } else if (!isSameRegion(data.place.admin1, city)) {
    region.push(data.place.admin1);
  }
  const label = region.length > 0 ? `${city}（${region.join(' · ')}）` : city;
  const cur = data.current;
  const today = data.today;
  const temp = roundTemp(cur.temperature);
  const feels = roundTemp(cur.apparent);
  const humidity = Number.isFinite(cur.humidity) ? Math.round(cur.humidity) : null;
  const wind = formatNumber(cur.windSpeed, 1);
  const precip = formatNumber(cur.precipitation, 1);
  const lines = [
    `${label} 当前天气 ${cur.emoji} ${cur.text}，气温 ${temp ?? '?'}°C（体感 ${feels ?? '?'}°C）`,
    `湿度 ${humidity ?? '?'}% · ${describeWindDirection(cur.windDirection)} ${wind ?? '?'} m/s · 当前降水 ${precip ?? '0'} mm`,
  ];
  const min = roundTemp(today.min);
  const max = roundTemp(today.max);
  const prob = Number.isFinite(today.precipitationProbability)
    ? `，降水概率 ${Math.round(today.precipitationProbability)}%`
    : '';
  lines.push(`今天 ${today.emoji} ${today.text}，${min ?? '?'}~${max ?? '?'}°C${prob}`);
  lines.push('（数据来源：Open-Meteo）');
  return lines.join('\n');
}
