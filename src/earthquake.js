import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const USGS_ALL_DAY_URL = 'https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/all_day.geojson';
const DEFAULT_UA = 'MyBigFeiyu/0.1 (QQ bot earthquake report; https://github.com/PaimonAllen/MyBigFeiyu)';
const CHART_WIDTH = 1200;
const CHART_HEIGHT = 760;
const DAY_MS = 24 * 3600_000;

const MAP = { x: 32, y: 102, w: 860, h: 350, latMax: 84, latMin: -60 };
const HIST = { x: 32, y: 470, w: 860, h: 138 };
const PANEL = { x: 912, y: 102, w: 256, h: 638 };

let sharpPromise = null;

async function loadSharp() {
  if (!sharpPromise) {
    sharpPromise = import('sharp')
      .then((mod) => mod.default || mod)
      .catch((err) => {
        sharpPromise = null;
        throw new Error(`地震绘图需要 sharp 依赖，请先运行 npm install（${err?.message || err}）`, {
          cause: err,
        });
      });
  }
  return sharpPromise;
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncateText(value, max) {
  const s = String(value ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

function beijingParts(ms) {
  try {
    const fmt = new Intl.DateTimeFormat('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
    return {
      year: parts.year,
      month: parts.month,
      day: parts.day,
      hour: parts.hour === '24' ? '00' : parts.hour,
      minute: parts.minute,
    };
  } catch {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    return {
      year: String(d.getUTCFullYear()),
      month: pad(d.getUTCMonth() + 1),
      day: pad(d.getUTCDate()),
      hour: pad(d.getUTCHours()),
      minute: pad(d.getUTCMinutes()),
    };
  }
}

export function formatBeijingTime(ms, { withDate = true, withYear = false } = {}) {
  const p = beijingParts(ms);
  const date = withDate ? `${withYear ? `${p.year}-` : ''}${p.month}-${p.day} ` : '';
  return `${date}${p.hour}:${p.minute}`;
}

export function normalizeQuakeFeature(feature, now) {
  const p = feature?.properties || {};
  const coords = Array.isArray(feature?.geometry?.coordinates) ? feature.geometry.coordinates : [];
  const time = Number(p.time);
  const mag = Number(p.mag);
  const lon = Number(coords[0]);
  const lat = Number(coords[1]);
  const depth = Number(coords[2] ?? 0);
  if (!Number.isFinite(time) || !Number.isFinite(mag) || !Number.isFinite(lon) || !Number.isFinite(lat)) {
    return null;
  }
  if (time < now - DAY_MS - 60_000 || time > now + 5 * 60_000) return null;
  return {
    id: String(feature?.id || `${time}-${lat}-${lon}`),
    mag,
    place: String(p.place || p.title || '未知区域').trim(),
    time,
    depth: Number.isFinite(depth) ? depth : 0,
    lat,
    lon,
    url: typeof p.url === 'string' ? p.url : '',
    tsunami: p.tsunami === 1 || p.tsunami === true,
    sig: Number(p.sig) || 0,
    felt: Number(p.felt) || 0,
    alert: p.alert || null,
  };
}

export function summarizeQuakes(quakes) {
  const sortedByMag = [...quakes].sort((a, b) => b.mag - a.mag || b.time - a.time);
  const m25 = quakes.filter((q) => q.mag >= 2.5);
  const m45 = quakes.filter((q) => q.mag >= 4.5);
  const m6 = quakes.filter((q) => q.mag >= 6);
  const plotted = m25.length > 0 ? m25 : quakes;
  const maxQuake = sortedByMag[0] || null;
  return {
    total: quakes.length,
    m25: m25.length,
    m45: m45.length,
    m6: m6.length,
    plotted: plotted.length,
    tsunamiCount: quakes.filter((q) => q.tsunami).length,
    maxMag: maxQuake ? maxQuake.mag : null,
    maxQuake,
    top: sortedByMag.slice(0, 5),
  };
}

function quakeColor(mag) {
  if (mag >= 6) return '#ef4444';
  if (mag >= 5) return '#fb7185';
  if (mag >= 4) return '#fb923c';
  if (mag >= 3) return '#facc15';
  return '#38bdf8';
}

function quakeRadius(mag) {
  return Math.max(2.6, Math.min(14, 2.4 + Math.max(0, mag - 2.5) * 1.7));
}

function project(lon, lat) {
  const clampedLat = Math.max(MAP.latMin, Math.min(MAP.latMax, lat));
  return {
    x: MAP.x + ((lon + 180) / 360) * MAP.w,
    y: MAP.y + ((MAP.latMax - clampedLat) / (MAP.latMax - MAP.latMin)) * MAP.h,
  };
}

function landPathFromGeoJson(geo) {
  const parts = [];
  const features = Array.isArray(geo?.features) ? geo.features : [];
  for (const feature of features) {
    const geom = feature?.geometry;
    if (!geom) continue;
    const polygons =
      geom.type === 'Polygon' ? [geom.coordinates] : geom.type === 'MultiPolygon' ? geom.coordinates : [];
    for (const polygon of polygons) {
      for (const ring of polygon) {
        if (!Array.isArray(ring) || ring.length < 3) continue;
        const coords = [];
        for (const point of ring) {
          const lon = Number(point?.[0]);
          const lat = Number(point?.[1]);
          if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
          const { x, y } = project(lon, lat);
          coords.push(`${x.toFixed(1)},${y.toFixed(1)}`);
        }
        if (coords.length >= 3) parts.push(`M${coords[0]}L${coords.slice(1).join('L')}Z`);
      }
    }
  }
  return parts.join('');
}

export function buildEarthquakeSvg(report, landGeoJson = null) {
  const { stats, generatedAt, windowStart, quakes, plotted } = report;
  const landPath = landGeoJson ? landPathFromGeoJson(landGeoJson) : '';
  const W = CHART_WIDTH;
  const H = CHART_HEIGHT;
  const gridLines = [];
  for (let lon = -150; lon <= 150; lon += 30) {
    const { x } = project(lon, 0);
    gridLines.push(
      `<line x1="${x.toFixed(1)}" y1="${MAP.y}" x2="${x.toFixed(1)}" y2="${MAP.y + MAP.h}" stroke="#1c2c42" stroke-width="1"/>`,
    );
  }
  for (let lat = 60; lat >= -60; lat -= 30) {
    const { y } = project(0, lat);
    gridLines.push(
      `<line x1="${MAP.x}" y1="${y.toFixed(1)}" x2="${MAP.x + MAP.w}" y2="${y.toFixed(1)}" stroke="${lat === 0 ? '#2c4563' : '#1c2c42'}" stroke-width="${lat === 0 ? 1.2 : 1}"/>`,
    );
  }

  const dots = [];
  const labelCandidates = [];
  const ordered = [...plotted].sort((a, b) => a.mag - b.mag);
  for (const q of ordered) {
    const { x, y } = project(q.lon, q.lat);
    if (x < MAP.x - 4 || x > MAP.x + MAP.w + 4 || y < MAP.y - 4 || y > MAP.y + MAP.h + 4) continue;
    const r = quakeRadius(q.mag);
    const color = quakeColor(q.mag);
    if (q.mag >= 5) {
      dots.push(
        `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(r + 5).toFixed(1)}" fill="none" stroke="${color}" stroke-opacity="0.35" stroke-width="1.5"/>`,
      );
    }
    dots.push(
      `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${color}" fill-opacity="0.86" stroke="#ffffff" stroke-opacity="0.4" stroke-width="0.8"/>`,
    );
    if (q.mag >= 5) labelCandidates.push({ q, x, y });
  }
  const mapLabels = [];
  for (const item of labelCandidates.sort((a, b) => b.q.mag - a.q.mag).slice(0, 4)) {
    const tx = Math.min(MAP.x + MAP.w - 54, Math.max(MAP.x + 8, item.x + 9));
    const ty = Math.min(MAP.y + MAP.h - 8, Math.max(MAP.y + 18, item.y - 8));
    mapLabels.push(
      `<text x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" fill="#f8fafc" font-size="12" font-weight="700" stroke="#0b1220" stroke-width="3" paint-order="stroke">M${item.q.mag.toFixed(1)}</text>`,
    );
  }

  // 逐小时柱状图（北京时间）
  const bins = Array.from({ length: 24 }, () => 0);
  for (const q of quakes) {
    const idx = Math.floor((q.time - windowStart) / 3600_000);
    if (idx >= 0 && idx < 24) bins[idx] += 1;
  }
  const maxBin = Math.max(1, ...bins);
  const histBarArea = { x: HIST.x + 16, y: HIST.y + 38, w: HIST.w - 32, h: 68 };
  const barSlot = histBarArea.w / 24;
  const bars = [];
  for (let i = 0; i < 24; i += 1) {
    const h = bins[i] === 0 ? 0 : Math.max(2, (bins[i] / maxBin) * histBarArea.h);
    const bx = histBarArea.x + i * barSlot + 2;
    const by = histBarArea.y + histBarArea.h - h;
    if (h > 0) {
      bars.push(
        `<rect x="${bx.toFixed(1)}" y="${by.toFixed(1)}" width="${(barSlot - 4).toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="#38bdf8" fill-opacity="0.78"/>`,
      );
    }
    if (i % 6 === 0 || i === 23) {
      const labelTime = windowStart + i * 3600_000;
      bars.push(
        `<text x="${(bx + (barSlot - 4) / 2).toFixed(1)}" y="${(histBarArea.y + histBarArea.h + 16).toFixed(1)}" text-anchor="middle" fill="#64748b" font-size="11">${escapeXml(formatBeijingTime(labelTime, { withDate: false }))}</text>`,
      );
    }
  }
  bars.push(
    `<line x1="${histBarArea.x}" y1="${histBarArea.y + histBarArea.h}" x2="${histBarArea.x + histBarArea.w}" y2="${histBarArea.y + histBarArea.h}" stroke="#334155" stroke-width="1"/>`,
  );

  const topRows = [];
  stats.top.forEach((q, idx) => {
    const y = 462 + idx * 56;
    const color = quakeColor(q.mag);
    topRows.push(
      `<rect x="${PANEL.x + 12}" y="${y - 17}" width="54" height="24" rx="6" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-opacity="0.55" stroke-width="1"/>` +
        `<text x="${PANEL.x + 39}" y="${y}" text-anchor="middle" fill="${color}" font-size="13" font-weight="700">M${q.mag.toFixed(1)}</text>` +
        `<text x="${PANEL.x + 74}" y="${y}" fill="#e2e8f0" font-size="12.5">${escapeXml(truncateText(q.place, 16))}</text>` +
        `<text x="${PANEL.x + 14}" y="${y + 20}" fill="#7c8ea6" font-size="11">${escapeXml(formatBeijingTime(q.time, { withDate: false }))} 北京时间 · 深度 ${Math.round(q.depth)} km</text>`,
    );
    if (idx < stats.top.length - 1) {
      topRows.push(
        `<line x1="${PANEL.x + 12}" y1="${y + 33}" x2="${PANEL.x + PANEL.w - 12}" y2="${y + 33}" stroke="#1e2d42" stroke-width="1"/>`,
      );
    }
  });
  if (stats.top.length === 0) {
    topRows.push(
      `<text x="${PANEL.x + 14}" y="466" fill="#94a3b8" font-size="13">过去 24 小时暂无地震记录</text>`,
    );
  }

  const maxQuake = stats.maxQuake;
  const maxMagText = stats.maxMag === null ? '—' : `M${stats.maxMag.toFixed(1)}`;
  const maxPlaceText = maxQuake ? truncateText(maxQuake.place, 18) : '—';
  const plottedNote =
    stats.plotted < stats.total
      ? `图中绘制 M2.5+ 共 ${stats.plotted} 次`
      : `图中绘制全部 ${stats.plotted} 次`;
  const tsunamiText = stats.tsunamiCount > 0 ? ` · 海啸提示 ${stats.tsunamiCount} 次` : '';
  const generatedText = formatBeijingTime(generatedAt, { withDate: true, withYear: true });
  const rangeText = `${formatBeijingTime(windowStart, { withDate: true })} ~ ${formatBeijingTime(generatedAt, { withDate: true })}`;

  const legend = [
    { color: '#38bdf8', label: 'M2.5-3' },
    { color: '#facc15', label: 'M3-4' },
    { color: '#fb923c', label: 'M4-5' },
    { color: '#fb7185', label: 'M5-6' },
    { color: '#ef4444', label: 'M6+' },
  ]
    .map(
      (item, i) =>
        `<circle cx="${46 + i * 102}" cy="636" r="6" fill="${item.color}"/>` +
        `<text x="${58 + i * 102}" y="640" fill="#cbd5e1" font-size="12">${item.label}</text>`,
    )
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <style>
    text { font-family: 'Microsoft YaHei', 'Microsoft YaHei UI', 'SimHei', 'PingFang SC', 'Noto Sans CJK SC', 'WenQuanYi Micro Hei', Arial, sans-serif; }
  </style>
  <clipPath id="mapClip"><rect x="${MAP.x}" y="${MAP.y}" width="${MAP.w}" height="${MAP.h}" rx="10"/></clipPath>
</defs>
<rect width="${W}" height="${H}" fill="#0b1220"/>
<text x="36" y="50" fill="#f8fafc" font-size="32" font-weight="700">过去 24 小时地震速报</text>
<text x="38" y="80" fill="#94a3b8" font-size="15">全球震中分布 · 数据来源：USGS · 北京时间 ${escapeXml(rangeText)}</text>

<rect x="${MAP.x}" y="${MAP.y}" width="${MAP.w}" height="${MAP.h}" rx="10" fill="#0e1a2b" stroke="#223247" stroke-width="1.2"/>
<g clip-path="url(#mapClip)">
  ${gridLines.join('')}
  <path d="${landPath}" fill="#23364c" stroke="#37526f" stroke-width="0.6" fill-rule="evenodd"/>
  ${dots.join('')}
  ${mapLabels.join('')}
</g>

<rect x="${HIST.x}" y="${HIST.y}" width="${HIST.w}" height="${HIST.h}" rx="10" fill="#0f1a2b" stroke="#223247" stroke-width="1"/>
<text x="${HIST.x + 16}" y="${HIST.y + 24}" fill="#cbd5e1" font-size="13" font-weight="600">过去 24 小时逐小时地震次数（北京时间）</text>
${bars.join('')}

<rect x="${PANEL.x}" y="${PANEL.y}" width="${PANEL.w}" height="96" rx="10" fill="#0f1a2b" stroke="#223247" stroke-width="1"/>
<text x="${PANEL.x + 14}" y="${PANEL.y + 24}" fill="#94a3b8" font-size="12">过去 24 小时地震总数</text>
<text x="${PANEL.x + 14}" y="${PANEL.y + 64}" fill="#f8fafc" font-size="34" font-weight="700">${stats.total}</text>
<text x="${PANEL.x + 14}" y="${PANEL.y + 84}" fill="#7c8ea6" font-size="11">${escapeXml(`M2.5+ ${stats.m25} 次 · ${plottedNote}`)}</text>

<rect x="${PANEL.x}" y="${PANEL.y + 108}" width="${PANEL.w}" height="96" rx="10" fill="#0f1a2b" stroke="#223247" stroke-width="1"/>
<text x="${PANEL.x + 14}" y="${PANEL.y + 132}" fill="#94a3b8" font-size="12">最大震级</text>
<text x="${PANEL.x + 14}" y="${PANEL.y + 170}" fill="#fb7185" font-size="30" font-weight="700">${escapeXml(maxMagText)}</text>
<text x="${PANEL.x + 14}" y="${PANEL.y + 191}" fill="#cbd5e1" font-size="11.5">${escapeXml(maxPlaceText)}</text>

<rect x="${PANEL.x}" y="${PANEL.y + 216}" width="${PANEL.w}" height="64" rx="10" fill="#0f1a2b" stroke="#223247" stroke-width="1"/>
<text x="${PANEL.x + 14}" y="${PANEL.y + 241}" fill="#94a3b8" font-size="11.5">M4.5+ / M6+</text>
<text x="${PANEL.x + 14}" y="${PANEL.y + 265}" fill="#fb923c" font-size="20" font-weight="700">${stats.m45}</text>
<text x="${PANEL.x + 48}" y="${PANEL.y + 265}" fill="#7c8ea6" font-size="13">次</text>
<text x="${PANEL.x + 118}" y="${PANEL.y + 265}" fill="#ef4444" font-size="20" font-weight="700">${stats.m6}</text>
<text x="${PANEL.x + 142}" y="${PANEL.y + 265}" fill="#7c8ea6" font-size="13">次${escapeXml(tsunamiText)}</text>

<rect x="${PANEL.x}" y="${PANEL.y + 292}" width="${PANEL.w}" height="346" rx="10" fill="#0f1a2b" stroke="#223247" stroke-width="1"/>
<text x="${PANEL.x + 14}" y="${PANEL.y + 318}" fill="#cbd5e1" font-size="13" font-weight="600">主要地震 TOP 5（按震级）</text>
<line x1="${PANEL.x + 12}" y1="${PANEL.y + 330}" x2="${PANEL.x + PANEL.w - 12}" y2="${PANEL.y + 330}" stroke="#1e2d42" stroke-width="1"/>
${topRows.join('')}

${legend}
<text x="36" y="686" fill="#7c8ea6" font-size="12">USGS 自动测定，最终结果以各国官方地震机构发布为准；仅统计标注震级的地震事件。</text>
<text x="36" y="710" fill="#64748b" font-size="11.5">数据来源：USGS Earthquake Hazards Program · 生成时间：${escapeXml(generatedText)}（北京时间）</text>
<text x="${W - 36}" y="736" text-anchor="end" fill="#64748b" font-size="11">MyBigFeiyu · /地震速报</text>
</svg>`;
}

export function formatEarthquakeSummary(report) {
  const { stats, windowStart, generatedAt } = report;
  const range = `${formatBeijingTime(windowStart, { withDate: true })} ~ ${formatBeijingTime(generatedAt, { withDate: true })}`;
  if (stats.total === 0) {
    return `过去 24 小时全球地震速报（USGS，北京时间 ${range}）\n暂无地震记录。`;
  }
  const lines = [
    `过去 24 小时全球地震速报（USGS，北京时间 ${range}）`,
    `共 ${stats.total} 次地震：M2.5+ ${stats.m25} 次 · M4.5+ ${stats.m45} 次 · M6+ ${stats.m6} 次${stats.tsunamiCount > 0 ? ` · 海啸提示 ${stats.tsunamiCount} 次` : ''}`,
  ];
  if (stats.maxQuake) {
    const q = stats.maxQuake;
    lines.push(
      `最强：M${q.mag.toFixed(1)} ${q.place}（${formatBeijingTime(q.time, { withDate: false })} 北京时间，深度 ${Math.round(q.depth)} km）`,
    );
  }
  const others = (stats.top || []).filter((q) => q.id !== stats.maxQuake?.id && q.mag >= 4.5).slice(0, 2);
  for (const q of others) {
    lines.push(`其他：M${q.mag.toFixed(1)} ${q.place}（${formatBeijingTime(q.time, { withDate: false })}，深 ${Math.round(q.depth)} km）`);
  }
  lines.push('详细震中分布与逐小时统计见下方速报图。');
  return lines.join('\n');
}

async function pruneOldCharts(outDir, maxFiles = 30, maxAgeMs = 24 * 3600_000) {
  try {
    const names = await fs.promises.readdir(outDir);
    const files = [];
    for (const name of names) {
      if (!/^earthquake-.*\.png$/i.test(name)) continue;
      const full = path.join(outDir, name);
      const st = await fs.promises.stat(full).catch(() => null);
      if (st?.isFile()) files.push({ full, mtimeMs: st.mtimeMs });
    }
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const now = Date.now();
    for (let i = 0; i < files.length; i += 1) {
      if (i >= maxFiles || now - files[i].mtimeMs > maxAgeMs) {
        await fs.promises.unlink(files[i].full).catch(() => {});
      }
    }
  } catch {
    // 清理失败不影响本次绘图
  }
}

export class EarthquakeReporter {
  constructor({
    fetchImpl = globalThis.fetch,
    logger = null,
    outDir = null,
    landGeoJsonPath = null,
    feedUrl = USGS_ALL_DAY_URL,
    timeoutMs = 15_000,
    cacheTtlMs = 2 * 60_000,
    now = () => Date.now(),
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.logger = logger;
    this.outDir = outDir ? path.resolve(outDir) : path.resolve('data', 'earthquake');
    this.landGeoJsonPath = landGeoJsonPath ? path.resolve(landGeoJsonPath) : null;
    this.feedUrl = feedUrl;
    this.timeoutMs = timeoutMs;
    this.cacheTtlMs = cacheTtlMs;
    this.now = now;
    this.cache = null;
    this.landGeoJson = undefined;
  }

  async loadLandGeoJson() {
    if (this.landGeoJson !== undefined) return this.landGeoJson;
    this.landGeoJson = null;
    if (!this.landGeoJsonPath) return null;
    try {
      this.landGeoJson = JSON.parse(await fs.promises.readFile(this.landGeoJsonPath, 'utf8'));
    } catch (err) {
      this.logger?.warn?.(`[earthquake] 读取世界地图轮廓失败（将只画经纬网）：${err?.message || err}`);
    }
    return this.landGeoJson;
  }

  async fetchUsgs() {
    if (typeof this.fetchImpl !== 'function') throw new Error('当前环境不支持 fetch，无法获取地震数据');
    let res;
    try {
      res = await this.fetchImpl(this.feedUrl, {
        signal: AbortSignal.timeout(this.timeoutMs),
        headers: { 'User-Agent': DEFAULT_UA, Accept: 'application/geo+json,application/json,*/*' },
      });
    } catch (err) {
      if (err?.name === 'TimeoutError') throw new Error('USGS 地震接口请求超时');
      throw new Error(`USGS 地震接口请求失败：${err?.message || err}`, { cause: err });
    }
    if (!res?.ok) throw new Error(`USGS 地震接口返回 HTTP ${res?.status ?? '?'}`);
    let data;
    try {
      data = await res.json();
    } catch (err) {
      throw new Error('USGS 地震接口返回了无法解析的数据', { cause: err });
    }
    if (!Array.isArray(data?.features)) throw new Error('USGS 地震数据格式异常');
    return data;
  }

  async getData({ force = false } = {}) {
    const now = this.now();
    if (!force && this.cache && now - this.cache.at < this.cacheTtlMs) return this.cache.data;
    const raw = await this.fetchUsgs();
    const quakes = [];
    for (const feature of raw.features) {
      const q = normalizeQuakeFeature(feature, now);
      if (q) quakes.push(q);
    }
    const stats = summarizeQuakes(quakes);
    const windowStart = now - DAY_MS;
    const plotted = stats.plotted === stats.total ? quakes : quakes.filter((q) => q.mag >= 2.5);
    const data = { generatedAt: now, windowStart, quakes, plotted, stats };
    this.cache = { at: now, data };
    this.logger?.info?.(
      `[earthquake] 已获取过去24小时地震数据：共 ${stats.total} 次，M2.5+ ${stats.m25}，最大 ${stats.maxMag ?? '-'}`,
    );
    return data;
  }

  async renderChart(data) {
    const sharp = await loadSharp();
    const land = await this.loadLandGeoJson();
    const svg = buildEarthquakeSvg(data, land);
    await fs.promises.mkdir(this.outDir, { recursive: true });
    const token = `${this.now()}-${randomBytes(3).toString('hex')}`;
    const filePath = path.join(this.outDir, `earthquake-${token}.png`);
    await sharp(Buffer.from(svg)).png({ compressionLevel: 6 }).toFile(filePath);
    await pruneOldCharts(this.outDir);
    return filePath;
  }

  async generateReport(options = {}) {
    const data = await this.getData(options);
    const chartPath = await this.renderChart(data);
    return { ...data, chartPath, chartWidth: CHART_WIDTH, chartHeight: CHART_HEIGHT };
  }
}
