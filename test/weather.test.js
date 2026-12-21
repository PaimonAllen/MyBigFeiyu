import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WeatherFetcher,
  describeWeatherCode,
  describeWindDirection,
  formatDateLabel,
  formatWeather,
  formatWebSearchReply,
  splitCityDistrict,
} from '../src/weather.js';

const GEO_BEIJING = {
  results: [
    {
      name: '北京',
      latitude: 39.9075,
      longitude: 116.39723,
      country: '中国',
      admin1: '北京市',
      timezone: 'Asia/Shanghai',
      feature_code: 'PPLC',
      population: 18960744,
    },
  ],
};

const FORECAST = {
  current: {
    time: '2026-12-21T22:00',
    temperature_2m: -3.9,
    apparent_temperature: -7.5,
    relative_humidity_2m: 51,
    precipitation: 0,
    weather_code: 1,
    wind_speed_10m: 0.4,
    wind_direction_10m: 277,
  },
  daily: {
    time: ['2026-12-21', '2026-12-22', '2026-12-23'],
    weather_code: [1, 0, 3],
    temperature_2m_max: [2.3, 4.4, 5.5],
    temperature_2m_min: [-6.1, -4.0, -1.2],
    precipitation_probability_max: [5, 0, 20],
  },
};

function jsonResponse(body, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    async json() {
      return body;
    },
    async text() {
      return typeof body === 'string' ? body : JSON.stringify(body);
    },
  };
}

function textResponse(text, { ok = true, status = 200 } = {}) {
  return {
    ok,
    status,
    async text() {
      return text;
    },
    async json() {
      return JSON.parse(text);
    },
  };
}

function urlOf(input) {
  return String(input);
}

function paramOf(url, key) {
  return new URL(url).searchParams.get(key);
}

const EMPTY_OM = { results: [] };

test('WeatherFetcher：北京主流程（Open-Meteo 地理编码+预报）、日期与三天预报、缓存', async () => {
  const calls = [];
  let now = 1_000_000;
  const fetchImpl = async (url) => {
    const u = urlOf(url);
    calls.push(u);
    if (u.includes('geocoding-api')) return jsonResponse(GEO_BEIJING);
    if (u.includes('api.open-meteo.com/v1/forecast')) return jsonResponse(FORECAST);
    throw new Error(`unexpected ${u}`);
  };
  const weather = new WeatherFetcher({ fetchImpl, now: () => now, cacheTtlMs: 1000 });

  const data = await weather.getByCity(' 北京 ');
  assert.equal(calls.length, 2);
  assert.match(calls[0], /geocoding-api\.open-meteo\.com/);
  assert.equal(paramOf(calls[0], 'name'), '北京');
  assert.equal(paramOf(calls[0], 'count'), '5');
  assert.match(calls[1], /api\.open-meteo\.com\/v1\/forecast/);
  assert.equal(paramOf(calls[1], 'latitude'), '39.9075');
  assert.equal(paramOf(calls[1], 'longitude'), '116.39723');
  assert.equal(paramOf(calls[1], 'forecast_days'), '3');
  assert.equal(paramOf(calls[1], 'timezone'), 'auto');
  assert.equal(paramOf(calls[1], 'wind_speed_unit'), 'ms');

  assert.equal(data.city, '北京');
  assert.equal(data.place.name, '北京');
  assert.equal(data.matchedName, '北京');
  assert.equal(data.matchHint, null);
  assert.equal(data.locationVia, 'open-meteo');
  assert.equal(data.current.date, '2026-12-21');
  assert.equal(data.days.length, 3);
  assert.equal(data.tomorrow.date, '2026-12-22');
  assert.equal(data.dayAfterTomorrow.date, '2026-12-23');

  const text = formatWeather(data);
  assert.match(text, /北京 12月21日（周一） 当前天气 🌤️ 晴间多云，气温 -4°C（体感 -7°C）/);
  assert.match(text, /湿度 51% · 西风 0\.4 m\/s · 当前降水 0 mm/);
  assert.match(text, /今天 12月21日（周一） 🌤️ 晴间多云，-6~2°C，降水概率 5%/);
  assert.match(text, /明天 12月22日（周二） ☀️ 晴，-4~4°C，降水概率 0%/);
  assert.match(text, /后天 12月23日（周三） ☁️ 阴，-1~6°C，降水概率 20%/);
  assert.doesNotMatch(text, /小提示/);
  assert.match(text, /（数据来源：Open-Meteo）/);

  // 缓存命中不重复请求
  await weather.getByCity('北京');
  assert.equal(calls.length, 2);
  // 过期后刷新
  now += 1001;
  await weather.getByCity('北京');
  assert.equal(calls.length, 4);
});

test('区县级与全球地名：城市+区拆分 + Nominatim 结构化查询，模糊匹配给小提示', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    const u = urlOf(url);
    calls.push(u);
    if (u.includes('nominatim.openstreetmap.org')) {
      return jsonResponse([
        {
          name: '西湖区',
          lat: '30.2616',
          lon: '120.1255',
          category: 'boundary',
          type: 'administrative',
          addresstype: 'city',
          place_rank: 12,
          importance: 0.5,
          address: { country: '中国', state: '浙江省', city: '西湖区' },
          display_name: '西湖区, 杭州市, 浙江省, 中国',
        },
      ]);
    }
    if (u.includes('api.open-meteo.com/v1/forecast')) return jsonResponse(FORECAST);
    throw new Error(`unexpected ${u}`);
  };
  const weather = new WeatherFetcher({ fetchImpl });
  const result = await weather.lookup('杭州西湖区');
  assert.equal(result.found, true);
  // 区县级直接走 Nominatim，且把「杭州西湖区」拆成结构化查询「西湖区, 杭州」
  const nomiCall = calls.find((u) => u.includes('nominatim.openstreetmap.org'));
  assert.ok(nomiCall);
  assert.equal(paramOf(nomiCall, 'q'), '西湖区, 杭州');
  assert.equal(paramOf(nomiCall, 'addressdetails'), '1');
  assert.ok(!calls.some((u) => u.includes('geocoding-api')));

  const data = result.data;
  assert.equal(data.city, '杭州西湖区');
  assert.equal(data.matchedName, '西湖区');
  assert.equal(data.matchHint, '已按「西湖区」自动匹配');
  assert.equal(data.locationVia, 'nominatim');
  const text = formatWeather(data);
  assert.match(text, /杭州西湖区（浙江省） 12月21日（周一） 当前天气/);
  assert.match(text, /（小提示：已按「西湖区」自动匹配）/);

  // 拆分函数：中国城市+区、带「市」写法、外国城市+区/地标
  assert.deepEqual(splitCityDistrict('杭州西湖区'), {
    city: '杭州',
    rest: '西湖区',
    nominatimQuery: '西湖区, 杭州',
  });
  assert.deepEqual(splitCityDistrict('北京市朝阳区'), {
    city: '北京',
    rest: '朝阳区',
    nominatimQuery: '朝阳区, 北京',
  });
  assert.equal(splitCityDistrict('东京涩谷区').nominatimQuery, '涩谷区, 东京');
  assert.equal(splitCityDistrict('巴黎第五区').nominatimQuery, '第五区, 巴黎');
  assert.equal(splitCityDistrict('纽约曼哈顿').nominatimQuery, '曼哈顿, 纽约');
  assert.equal(splitCityDistrict('苏州姑苏区').nominatimQuery, '姑苏区, 苏州');
  assert.equal(splitCityDistrict('姜堰'), null);
});

test('模糊匹配：姜堰→姜堰市 不提示（市后缀），姜堰→姜堰区 给提示；昆山→昆山市 不提示', async () => {
  // 姜堰 → 尝试 +市 命中姜堰市（Open-Meteo），不出小提示
  {
    const fetchImpl = async (url) => {
      const u = urlOf(url);
      if (u.includes('geocoding-api')) {
        const name = paramOf(u, 'name');
        if (name === '姜堰市') {
          return jsonResponse({
            results: [
              {
                name: '姜堰市',
                latitude: 32.51,
                longitude: 120.14,
                country: '中国',
                admin1: '江苏',
                admin2: '泰州市',
                feature_code: 'PPLA3',
                population: 70375,
              },
            ],
          });
        }
        return jsonResponse(EMPTY_OM);
      }
      if (u.includes('api.open-meteo.com/v1/forecast')) return jsonResponse(FORECAST);
      throw new Error(`unexpected ${u}`);
    };
    const weather = new WeatherFetcher({ fetchImpl });
    const data = await weather.getByCity('姜堰');
    assert.equal(data.matchedName, '姜堰市');
    assert.equal(data.matchHint, null);
    const text = formatWeather(data);
    assert.match(text, /姜堰（江苏）/);
    assert.doesNotMatch(text, /小提示/);
  }

  // 姜堰 → 只有姜堰区 命中时给「已按姜堰区自动匹配」提示
  {
    const fetchImpl = async (url) => {
      const u = urlOf(url);
      if (u.includes('geocoding-api')) {
        const name = paramOf(u, 'name');
        if (name === '姜堰区') {
          return jsonResponse({
            results: [
              {
                name: '姜堰区',
                latitude: 32.51,
                longitude: 120.12,
                country: '中国',
                admin1: '江苏',
                feature_code: 'PPLA3',
                population: 70375,
              },
            ],
          });
        }
        return jsonResponse(EMPTY_OM);
      }
      if (u.includes('api.open-meteo.com/v1/forecast')) return jsonResponse(FORECAST);
      throw new Error(`unexpected ${u}`);
    };
    const weather = new WeatherFetcher({ fetchImpl });
    const data = await weather.getByCity('姜堰');
    assert.equal(data.matchedName, '姜堰区');
    assert.equal(data.matchHint, '已按「姜堰区」自动匹配');
    assert.match(formatWeather(data), /小提示：已按「姜堰区」自动匹配/);
  }

  // 昆山：Open-Meteo 只返回无人口的小村庄（低置信度），改用 Nominatim 命中昆山市；市后缀不提示
  {
    const calls = [];
    const fetchImpl = async (url) => {
      const u = urlOf(url);
      calls.push(u);
      if (u.includes('geocoding-api')) {
        if (paramOf(u, 'name') === '昆山') {
          return jsonResponse({
            results: [
              {
                name: '昆山',
                latitude: 25.74,
                longitude: 117.94,
                country: '中国',
                admin1: '福建省',
                feature_code: 'PPL',
                population: 0,
              },
            ],
          });
        }
        return jsonResponse(EMPTY_OM);
      }
      if (u.includes('nominatim.openstreetmap.org')) {
        return jsonResponse([
          {
            name: '昆山市',
            lat: '31.39',
            lon: '120.98',
            category: 'boundary',
            type: 'administrative',
            addresstype: 'city',
            place_rank: 12,
            importance: 0.526,
            address: { country: '中国', state: '江苏省', city: '昆山市' },
          },
        ]);
      }
      if (u.includes('api.open-meteo.com/v1/forecast')) return jsonResponse(FORECAST);
      throw new Error(`unexpected ${u}`);
    };
    const weather = new WeatherFetcher({ fetchImpl });
    const data = await weather.getByCity('昆山');
    assert.equal(data.place.name, '昆山市');
    assert.equal(data.matchedName, '昆山市');
    assert.equal(data.matchHint, null);
    assert.equal(data.locationVia, 'nominatim');
    assert.ok(calls.some((u) => u.includes('nominatim.openstreetmap.org')));
    assert.equal(paramOf(calls.find((u) => u.includes('nominatim')), 'q'), '昆山');
  }
});

test('找不到城市时立即联网搜索：维基百科坐标定位后继续查天气', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    const u = urlOf(url);
    calls.push(u);
    if (u.includes('nominatim.openstreetmap.org')) {
      // 模拟 Nominatim 只返回低置信度火车站结果（应被拒绝）
      return jsonResponse([
        {
          name: '帕拉马塔',
          lat: '13.74',
          lon: '100.49',
          category: 'railway',
          type: 'station',
          addresstype: 'railway',
          place_rank: 30,
          importance: 0.1,
          address: { country: '泰国' },
        },
      ]);
    }
    if (u.includes('geocoding-api')) return jsonResponse(EMPTY_OM);
    if (u.includes('zh.wikipedia.org') && paramOf(u, 'list') === 'search') {
      return jsonResponse({
        query: {
          search: [{ title: '西悉尼流浪者足球俱乐部' }, { title: '巴拉馬打 (新南威爾斯州)' }],
        },
      });
    }
    if (u.includes('zh.wikipedia.org') && paramOf(u, 'prop') === 'coordinates') {
      return jsonResponse({
        query: {
          pages: [
            { title: '西悉尼流浪者足球俱乐部', pageid: 1 },
            { title: '巴拉馬打 (新南威爾斯州)', pageid: 2, coordinates: [{ lat: -33.815, lon: 151.0011 }] },
          ],
        },
      });
    }
    if (u.includes('api.open-meteo.com/v1/forecast')) return jsonResponse(FORECAST);
    throw new Error(`unexpected ${u}`);
  };
  const weather = new WeatherFetcher({ fetchImpl });
  const result = await weather.lookup('悉尼帕拉马塔');
  assert.equal(result.found, true);
  assert.ok(calls.some((u) => u.includes('zh.wikipedia.org')));
  const data = result.data;
  assert.equal(data.place.name, '巴拉馬打 (新南威爾斯州)');
  assert.equal(data.locationVia, '联网搜索（维基百科）');
  assert.equal(data.onlineSearch, true);
  assert.match(data.matchHint, /已联网搜索维基百科定位为「巴拉馬打 \(新南威爾斯州\)」/);
  const text = formatWeather(data);
  assert.match(text, /悉尼帕拉马塔 12月21日（周一） 当前天气/);
  assert.match(text, /（小提示：未收录该地名，已联网搜索维基百科定位为「巴拉馬打 \(新南威爾斯州\)」）/);
});

test('彻底找不到：必应联网搜索返回摘要或空结果；HTTP/超时错误', async () => {
  // 有必应结果
  {
    const calls = [];
    const fetchImpl = async (url) => {
      const u = urlOf(url);
      calls.push(u);
      if (u.includes('geocoding-api')) return jsonResponse(EMPTY_OM);
      if (u.includes('nominatim.openstreetmap.org')) return jsonResponse([]);
      if (u.includes('zh.wikipedia.org')) {
        if (paramOf(u, 'list') === 'search') return jsonResponse({ query: { search: [] } });
        return jsonResponse({ query: { pages: [] } });
      }
      if (u.includes('bing.com')) {
        return textResponse(
          '<html><body><ol><li class="b_algo"><h2><a href="https://example.test/a">火星基地是什么</a></h2><p>关于火星基地的介绍 &amp; 说明</p></li></ol></body></html>',
        );
      }
      throw new Error(`unexpected ${u}`);
    };
    const weather = new WeatherFetcher({ fetchImpl });
    const result = await weather.lookup('火星基地');
    assert.equal(result.found, false);
    assert.equal(result.searched, true);
    assert.equal(result.webResults.length, 1);
    assert.equal(result.webResults[0].title, '火星基地是什么');
    assert.match(result.webResults[0].snippet, /关于火星基地的介绍 & 说明/);
    assert.ok(calls.some((u) => u.includes('bing.com')));
    assert.equal(await weather.getByCity('火星基地'), null);
    const reply = formatWebSearchReply('火星基地', result.webResults);
    assert.match(reply, /没有找到城市「火星基地」的天气信息，已立即联网搜索/);
    assert.match(reply, /1\. 火星基地是什么：关于火星基地的介绍 & 说明/);
  }

  // 必应也无结果
  {
    const fetchImpl = async (url) => {
      const u = urlOf(url);
      if (u.includes('geocoding-api')) return jsonResponse(EMPTY_OM);
      if (u.includes('nominatim.openstreetmap.org')) return jsonResponse([]);
      if (u.includes('zh.wikipedia.org')) {
        return jsonResponse(paramOf(u, 'list') === 'search' ? { query: { search: [] } } : { query: { pages: [] } });
      }
      if (u.includes('bing.com')) return textResponse('<html><body>no results</body></html>');
      throw new Error(`unexpected ${u}`);
    };
    const weather = new WeatherFetcher({ fetchImpl });
    const result = await weather.lookup('完全不存在的地方zzz');
    assert.equal(result.found, false);
    assert.equal(result.searched, true);
    assert.deepEqual(result.webResults, []);
    assert.match(formatWebSearchReply('完全不存在的地方zzz', []), /联网搜索也没有找到可靠结果/);
  }

  // HTTP 错误一路失败 → 抛出最后一个错误（包含 HTTP 503）
  {
    const bad = new WeatherFetcher({
      fetchImpl: async () => jsonResponse({}, { ok: false, status: 503 }),
    });
    await assert.rejects(() => bad.lookup('北京'), /HTTP 503/);
  }

  // 超时转换
  {
    const timeout = new WeatherFetcher({
      fetchImpl: async () => {
        const err = new Error('The operation was aborted due to timeout');
        err.name = 'TimeoutError';
        throw err;
      },
    });
    await assert.rejects(() => timeout.lookup('北京'), /请求超时/);
  }
});

test('天气 WMO 代码、风向换算与格式化辅助', () => {
  assert.deepEqual(describeWeatherCode(0), { text: '晴', emoji: '☀️' });
  assert.deepEqual(describeWeatherCode(75), { text: '大雪', emoji: '❄️' });
  assert.deepEqual(describeWeatherCode(999), { text: '未知天气', emoji: '🌡️' });
  assert.equal(describeWindDirection(0), '北风');
  assert.equal(describeWindDirection(90), '东风');
  assert.equal(describeWindDirection(225), '西南风');
  assert.equal(describeWindDirection(359), '北风');
  assert.equal(describeWindDirection('abc'), '风向不定');
  assert.equal(formatDateLabel('2026-12-21'), '12月21日（周一）');
  assert.equal(formatDateLabel('2027-01-01T08:00'), '1月1日（周五）');
  assert.equal(formatDateLabel(''), '');
  assert.equal(formatDateLabel('not-a-date'), '');
  assert.equal(formatWeather(null), '暂时没有查到天气数据呢。');
});
