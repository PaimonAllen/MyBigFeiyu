import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  EarthquakeReporter,
  buildEarthquakeSvg,
  formatBeijingTime,
  formatEarthquakeSummary,
  normalizeQuakeFeature,
  summarizeQuakes,
} from '../src/earthquake.js';

const FIXED_NOW = Date.parse('2026-12-22T10:00:00Z');

function feature({ id, mag, place, time, lon, lat, depth, tsunami = 0 }) {
  return {
    id,
    type: 'Feature',
    properties: {
      mag,
      place,
      time,
      tsunami,
      url: `https://earthquake.usgs.gov/earthquakes/eventpage/${id}`,
      title: `M ${mag} - ${place}`,
    },
    geometry: { type: 'Point', coordinates: [lon, lat, depth] },
  };
}

function sampleFeed(now = FIXED_NOW) {
  return {
    type: 'FeatureCollection',
    features: [
      feature({ id: 'q1', mag: 2.4, place: 'Hawaii', time: now - 2 * 3600_000, lon: -155.5, lat: 19.4, depth: 5 }),
      feature({
        id: 'q2',
        mag: 5.6,
        place: 'Near east coast of Honshu, Japan',
        time: now - 3 * 3600_000,
        lon: 142.3,
        lat: 38.2,
        depth: 30,
        tsunami: 1,
      }),
      feature({
        id: 'q3',
        mag: 4.8,
        place: 'Chile',
        time: now - 10 * 3600_000,
        lon: -73.5,
        lat: -30.2,
        depth: 15,
      }),
      feature({
        id: 'q4',
        mag: 6.2,
        place: 'Taiwan region',
        time: now - 5 * 3600_000,
        lon: 120.5,
        lat: 23.5,
        depth: 12,
        tsunami: 1,
      }),
      // 超过 24 小时，应被过滤
      feature({ id: 'old', mag: 7.1, place: 'Old event', time: now - 25 * 3600_000, lon: 0, lat: 0, depth: 10 }),
      // 缺震级，应被过滤
      {
        id: 'bad',
        properties: { place: 'No magnitude', time: now - 1000 },
        geometry: { coordinates: [10, 10, 10] },
      },
    ],
  };
}

test('normalizeQuakeFeature / summarizeQuakes：过滤24小时外与非法事件，统计震级分布与 TOP5', () => {
  const feed = sampleFeed();
  const quakes = feed.features.map((f) => normalizeQuakeFeature(f, FIXED_NOW)).filter(Boolean);
  assert.equal(quakes.length, 4);
  assert.equal(quakes[1].tsunami, true);
  assert.equal(quakes[1].depth, 30);

  const stats = summarizeQuakes(quakes);
  assert.equal(stats.total, 4);
  assert.equal(stats.m25, 3);
  assert.equal(stats.m45, 3);
  assert.equal(stats.m6, 1);
  assert.equal(stats.plotted, 3);
  assert.equal(stats.tsunamiCount, 2);
  assert.equal(stats.maxMag, 6.2);
  assert.deepEqual(
    stats.top.map((q) => q.id),
    ['q4', 'q2', 'q3', 'q1'],
  );
});

test('EarthquakeReporter：拉取 USGS、缓存、生成摘要与 PNG 地震速报图', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-eq-'));
  const calls = [];
  let now = FIXED_NOW;
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return {
      ok: true,
      status: 200,
      async json() {
        return sampleFeed(FIXED_NOW);
      },
    };
  };
  const landPath = path.resolve('bot/assets/geo/ne_110m_land.geojson');
  assert.ok(fs.existsSync(landPath), '应包含 Natural Earth 世界陆地轮廓');
  const reporter = new EarthquakeReporter({
    fetchImpl,
    outDir,
    landGeoJsonPath: landPath,
    now: () => now,
    cacheTtlMs: 2 * 60_000,
  });

  const data = await reporter.getData();
  assert.equal(calls.length, 1);
  assert.match(calls[0], /earthquake\.usgs\.gov\/earthquakes\/feed\/v1\.0\/summary\/all_day\.geojson/);
  assert.equal(data.stats.total, 4);
  assert.equal(data.stats.m6, 1);
  assert.equal(data.windowStart, FIXED_NOW - 24 * 3600_000);

  // 2 分钟内走缓存
  now += 30_000;
  await reporter.getData();
  assert.equal(calls.length, 1);
  // 超过缓存时间重新拉取
  now += 2 * 60_000;
  await reporter.getData();
  assert.equal(calls.length, 2);

  const report = await reporter.generateReport({ force: true });
  assert.ok(report.chartPath.startsWith(outDir));
  assert.ok(fs.existsSync(report.chartPath));
  const png = fs.readFileSync(report.chartPath);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 760);
  assert.ok(png.length > 15_000);

  const summary = formatEarthquakeSummary(report);
  assert.match(summary, /过去 24 小时全球地震速报（USGS，北京时间 12-21 \d\d:\d\d ~ 12-22 \d\d:\d\d）/);
  assert.match(summary, /共 4 次地震：M2\.5\+ 3 次 · M4\.5\+ 3 次 · M6\+ 1 次 · 海啸提示 2 次/);
  assert.match(summary, /最强：M6\.2 Taiwan region/);
  assert.match(summary, /其他：M5\.6 Near east coast of Honshu, Japan/);
  assert.match(summary, /其他：M4\.8 Chile/);
  assert.match(summary, /详细震中分布与逐小时统计见下方速报图/);
});

test('buildEarthquakeSvg：空数据与有数据都能生成包含统计/图例的 SVG；时间格式为北京时间', () => {
  assert.equal(formatBeijingTime(Date.parse('2026-12-22T10:05:00Z'), { withDate: true }), '12-22 18:05');
  const emptyData = {
    generatedAt: FIXED_NOW,
    windowStart: FIXED_NOW - 24 * 3600_000,
    quakes: [],
    plotted: [],
    stats: summarizeQuakes([]),
  };
  const emptySvg = buildEarthquakeSvg(emptyData, null);
  assert.match(emptySvg, /过去 24 小时地震速报/);
  assert.match(emptySvg, /过去 24 小时暂无地震记录/);
  assert.match(emptySvg, /USGS Earthquake Hazards Program/);

  const data = {
    generatedAt: FIXED_NOW,
    windowStart: FIXED_NOW - 24 * 3600_000,
    quakes: sampleFeed().features.map((f) => normalizeQuakeFeature(f, FIXED_NOW)).filter(Boolean),
  };
  data.stats = summarizeQuakes(data.quakes);
  data.plotted = data.quakes.filter((q) => q.mag >= 2.5);
  const geo = JSON.parse(fs.readFileSync(path.resolve('bot/assets/geo/ne_110m_land.geojson'), 'utf8'));
  const svg = buildEarthquakeSvg(data, geo);
  assert.match(svg, /width="1200" height="760"/);
  assert.match(svg, /M6\.2/);
  assert.match(svg, /M2\.5-3/);
  assert.match(svg, /M6\+/);
  assert.ok(svg.includes('<path d="M'), '应绘制世界陆地轮廓');
});

test('EarthquakeReporter：USGS 接口失败时抛出错误', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-eq-err-'));
  const reporter = new EarthquakeReporter({
    fetchImpl: async () => ({ ok: false, status: 500 }),
    outDir,
    now: () => FIXED_NOW,
  });
  await assert.rejects(() => reporter.generateReport(), /HTTP 500/);
});
