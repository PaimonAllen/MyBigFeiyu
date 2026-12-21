import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WeatherFetcher,
  describeWeatherCode,
  describeWindDirection,
  formatDateLabel,
  formatWeather,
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
    },
  ],
};

const FORECAST_BEIJING = {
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
  return { ok, status, async json() { return body; } };
}

test('WeatherFetcher：地理编码 + 当前/今日天气解析，命中缓存并在过期后刷新', async () => {
  const calls = [];
  let now = 1_000_000;
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes('geocoding-api')) return jsonResponse(GEO_BEIJING);
    return jsonResponse(FORECAST_BEIJING);
  };
  const weather = new WeatherFetcher({ fetchImpl, now: () => now, cacheTtlMs: 1000 });

  const data = await weather.getByCity(' 北京 ');
  assert.equal(calls.length, 2);
  assert.match(calls[0], /geocoding-api\.open-meteo\.com/);
  assert.match(calls[0], /name=%E5%8C%97%E4%BA%AC/);
  assert.match(calls[1], /api\.open-meteo\.com\/v1\/forecast/);
  assert.match(calls[1], /latitude=39\.9075/);
  assert.match(calls[1], /longitude=116\.39723/);
  assert.match(calls[1], /timezone=auto/);
  assert.match(calls[1], /forecast_days=3/);
  assert.match(calls[1], /wind_speed_unit=ms/);

  assert.equal(data.city, '北京');
  assert.equal(data.place.name, '北京');
  assert.equal(data.current.weatherCode, 1);
  assert.equal(data.current.text, '晴间多云');
  assert.equal(data.current.emoji, '🌤️');
  assert.equal(data.current.date, '2026-12-21');
  assert.equal(data.current.temperature, -3.9);
  assert.equal(data.days.length, 3);
  assert.equal(data.today.date, '2026-12-21');
  assert.equal(data.today.max, 2.3);
  assert.equal(data.today.min, -6.1);
  assert.equal(data.today.precipitationProbability, 5);
  assert.equal(data.tomorrow.date, '2026-12-22');
  assert.equal(data.tomorrow.text, '晴');
  assert.equal(data.dayAfterTomorrow.date, '2026-12-23');
  assert.equal(data.dayAfterTomorrow.text, '阴');
  assert.equal(data.dayAfterTomorrow.precipitationProbability, 20);

  const text = formatWeather(data);
  assert.match(text, /北京 12月21日（周一） 当前天气 🌤️ 晴间多云，气温 -4°C（体感 -7°C）/);
  assert.match(text, /湿度 51% · 西风 0\.4 m\/s · 当前降水 0 mm/);
  assert.match(text, /今天 12月21日（周一） 🌤️ 晴间多云，-6~2°C，降水概率 5%/);
  assert.match(text, /明天 12月22日（周二） ☀️ 晴，-4~4°C，降水概率 0%/);
  assert.match(text, /后天 12月23日（周三） ☁️ 阴，-1~6°C，降水概率 20%/);
  assert.match(text, /数据来源：Open-Meteo/);

  // 缓存命中：不重复请求
  const again = await weather.getByCity('北京');
  assert.equal(again.current.temperature, -3.9);
  assert.equal(calls.length, 2);

  // 过期后重新请求
  now += 1001;
  await weather.getByCity('北京');
  assert.equal(calls.length, 4);
});

test('WeatherFetcher：常见外国城市中文名别名、找不到城市与错误处理', async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    const u = String(url);
    if (u.includes('geocoding-api')) {
      if (u.includes('name=New+York') || u.includes('name=New%20York')) {
        return jsonResponse({
          results: [
            {
              name: '紐約市',
              latitude: 40.7128,
              longitude: -74.006,
              country: '美国',
              admin1: '纽约州',
            },
          ],
        });
      }
      return jsonResponse({ results: [] });
    }
    return jsonResponse({
      current: {
        temperature_2m: 12.6,
        apparent_temperature: 11.2,
        relative_humidity_2m: 66,
        precipitation: 1.2,
        weather_code: 95,
        wind_speed_10m: 5.5,
        wind_direction_10m: 0,
      },
      daily: {
        time: ['2026-12-21', '2026-12-22', '2026-12-23'],
        weather_code: [95, 61, 0],
        temperature_2m_max: [15, 10, 12],
        temperature_2m_min: [8, 5, 4],
        precipitation_probability_max: [80, 60, 0],
      },
    });
  };
  const weather = new WeatherFetcher({ fetchImpl });

  const ny = await weather.getByCity('纽约');
  assert.match(calls[0], /name=New\+York|name=New%20York/);
  assert.equal(ny.city, '纽约');
  const text = formatWeather(ny);
  assert.match(text, /纽约（美国） 12月21日（周一） 当前天气 ⛈️ 雷阵雨，气温 13°C/);
  assert.match(text, /北风 5\.5 m\/s/);
  assert.match(text, /今天 12月21日（周一） ⛈️ 雷阵雨，8~15°C，降水概率 80%/);
  assert.match(text, /明天 12月22日（周二） 🌧️ 小雨，5~10°C，降水概率 60%/);
  assert.match(text, /后天 12月23日（周三） ☀️ 晴，4~12°C，降水概率 0%/);

  const missing = await weather.getByCity('不存在的城市名xyz');
  assert.equal(missing, null);
  assert.equal(await weather.getByCity('   '), null);

  // HTTP 错误
  const bad = new WeatherFetcher({
    fetchImpl: async () => jsonResponse({}, { ok: false, status: 503 }),
  });
  await assert.rejects(() => bad.getByCity('北京'), /HTTP 503/);

  // 超时转换
  const timeout = new WeatherFetcher({
    fetchImpl: async () => {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    },
  });
  await assert.rejects(() => timeout.getByCity('北京'), /请求超时/);
});

test('天气 WMO 代码与风向换算', () => {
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
