import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  WallpaperFetcher,
  detectImageInfo,
  translateKeywordForWallhaven,
} from '../src/wallpaper.js';

function pngBuffer(width, height, extra = 0) {
  const b = Buffer.alloc(28);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  b.writeUInt32BE(extra, 24);
  return b;
}

function jpegBuffer(width, height, extra = 0) {
  const b = Buffer.alloc(28);
  b[0] = 0xff;
  b[1] = 0xd8;
  b[2] = 0xff;
  b[3] = 0xc0;
  b.writeUInt16BE(17, 4);
  b[6] = 8;
  b.writeUInt16BE(height, 7);
  b.writeUInt16BE(width, 9);
  b.writeUInt32BE(extra, 24);
  return b;
}

function makeRes({ ok = true, status = 200, jsonBody = null, textBody = '', buffer = Buffer.alloc(0) } = {}) {
  return {
    ok,
    status,
    headers: {
      get(name) {
        if (String(name).toLowerCase() === 'content-length') return String(buffer.length);
        return null;
      },
    },
    async json() {
      return jsonBody;
    },
    async text() {
      return textBody;
    },
    async arrayBuffer() {
      return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
    },
  };
}

function makeWallJson(items) {
  return { data: items };
}

test('detectImageInfo 解析 PNG/JPEG/GIF/WebP 头部尺寸并拒绝非图片', () => {
  assert.deepEqual(detectImageInfo(pngBuffer(3840, 2160)), { format: 'png', width: 3840, height: 2160 });
  assert.deepEqual(detectImageInfo(jpegBuffer(4096, 2304)), { format: 'jpg', width: 4096, height: 2304 });

  const gif = Buffer.alloc(16);
  gif.write('GIF89a', 0, 'ascii');
  gif.writeUInt16LE(1920, 6);
  gif.writeUInt16LE(1080, 8);
  assert.deepEqual(detectImageInfo(gif), { format: 'gif', width: 1920, height: 1080 });

  const webp = Buffer.alloc(32);
  webp.write('RIFF', 0, 'ascii');
  webp.write('WEBP', 8, 'ascii');
  webp.write('VP8X', 12, 'ascii');
  webp.writeUIntLE(2559, 24, 3);
  webp.writeUIntLE(1439, 27, 3);
  assert.deepEqual(detectImageInfo(webp), { format: 'webp', width: 2560, height: 1440 });

  assert.equal(detectImageInfo(Buffer.from('<html>not an image</html>')), null);
  assert.equal(detectImageInfo(Buffer.alloc(0)), null);
  assert.equal(detectImageInfo('not buffer'), null);
});

test('中文关键词转 Wallhaven 英文标签；未收录中文词返回 null 避免标签错配', () => {
  assert.equal(translateKeywordForWallhaven('星空 4K'), 'starry sky');
  assert.equal(translateKeywordForWallhaven('猫娘 壁纸'), 'catgirl');
  assert.equal(translateKeywordForWallhaven('赛博朋克 壁纸'), 'cyberpunk');
  assert.equal(translateKeywordForWallhaven('原神 高清'), 'genshin impact');
  assert.equal(translateKeywordForWallhaven('cyberpunk wallpaper'), 'cyberpunk');
  assert.equal(translateKeywordForWallhaven('超时空辉夜姬 壁纸'), null); // 未映射中文词不走 Wallhaven
});

test('WallpaperFetcher：中文标签准确映射 Wallhaven，过滤低清/NSFW，保存图片与检索记录并避免重复', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-'));
  const calls = [];
  const wallJson = makeWallJson([
    {
      id: 'small1',
      url: 'https://wallhaven.cc/w/small1',
      purity: 'sfw',
      dimension_x: 1280,
      dimension_y: 720,
      file_size: 100000,
      path: 'https://img.test/small.png',
    },
    {
      id: 'nsfw1',
      url: 'https://wallhaven.cc/w/nsfw1',
      purity: 'nsfw',
      dimension_x: 3840,
      dimension_y: 2160,
      file_size: 100000,
      path: 'https://img.test/nsfw.png',
    },
    {
      id: 'big1',
      url: 'https://wallhaven.cc/w/big1',
      purity: 'sfw',
      dimension_x: 3840,
      dimension_y: 2160,
      file_size: 1000000,
      path: 'https://img.test/a.png',
    },
    {
      id: 'big2',
      url: 'https://wallhaven.cc/w/big2',
      purity: 'sfw',
      dimension_x: 2560,
      dimension_y: 1440,
      file_size: 1000000,
      path: 'https://img.test/b.png',
    },
  ]);
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://wallhaven.test/api')) {
      if (new URL(u).searchParams.get('atleast') === '1920x1080') return makeRes({ jsonBody: wallJson });
      return makeRes({ jsonBody: { data: [] } });
    }
    if (u === 'https://img.test/a.png') return makeRes({ buffer: pngBuffer(3840, 2160, 1) });
    if (u === 'https://img.test/b.png') return makeRes({ buffer: pngBuffer(2560, 1440, 2) });
    if (u.includes('baidu.test')) return makeRes({ textBody: '{"data":[]}' });
    if (u.includes('bing.test')) return makeRes({ textBody: '<html></html>' });
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
  });

  const first = await fetcher.findImage('星空 4K');
  assert.equal(first.found, true);
  assert.equal(first.source, 'wallhaven');
  assert.equal(first.width, 3840);
  assert.equal(first.height, 2160);
  assert.equal(first.pageUrl, 'https://wallhaven.cc/w/big1');
  assert.ok(first.path.startsWith(outDir));
  assert.ok(fs.existsSync(first.path));
  assert.deepEqual(detectImageInfo(fs.readFileSync(first.path)), { format: 'png', width: 3840, height: 2160 });

  // 中文标签映射为 starry sky，只请求 1080P+ 门槛，过滤 1280x720 与 NSFW
  const wallUrls = calls.filter((u) => u.startsWith('https://wallhaven.test/api')).map((u) => new URL(u));
  assert.equal(wallUrls[0].searchParams.get('q'), 'starry sky');
  assert.equal(wallUrls[0].searchParams.get('purity'), '100');
  assert.equal(wallUrls[0].searchParams.get('atleast'), '1920x1080');
  assert.equal(calls.includes('https://img.test/small.png'), false);
  assert.equal(calls.includes('https://img.test/nsfw.png'), false);

  // 每次检索成功都会保存 history.json（记录 URL/hash/关键词/本地路径）
  const history = JSON.parse(fs.readFileSync(path.join(outDir, 'history.json'), 'utf8'));
  assert.equal(history.used.length, 1);
  assert.equal(history.used[0].keyword, '星空 4K');
  assert.equal(history.used[0].imageUrl, 'https://img.test/a.png');
  assert.match(history.used[0].hash, /^[0-9a-f]{64}$/);
  assert.ok(fs.existsSync(path.join(outDir, history.used[0].path)));

  // 再搜同一关键词不会重复上一张，而是保存下一张未用过的图
  const second = await fetcher.findImage('星空 4K');
  assert.equal(second.found, true);
  assert.equal(second.imageUrl, 'https://img.test/b.png');
  assert.equal(second.width, 2560);
  assert.notEqual(second.path, first.path);
  const history2 = JSON.parse(fs.readFileSync(path.join(outDir, 'history.json'), 'utf8'));
  assert.equal(history2.used.length, 2);
  assert.notEqual(history2.used[0].imageUrl, history2.used[1].imageUrl);

  // 新实例（模拟重启）读取 history.json：候选都用过时优先复用最久未用的，保证有图
  const fetcher2 = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
  });
  const third = await fetcher2.findImage('星空 4K');
  assert.equal(third.found, true);
  assert.equal(third.imageUrl, 'https://img.test/a.png');
});

test('清晰度分级：优先 1080P+，没有高分辨率时接受 720P 清晰图（1280×720）', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-clear-'));
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://wallhaven.test/api')) {
      const atleast = new URL(u).searchParams.get('atleast');
      if (atleast === '1920x1080') return makeRes({ jsonBody: { data: [] } });
      return makeRes({
        jsonBody: makeWallJson([
          {
            id: 'clear720',
            url: 'https://wallhaven.cc/w/clear720',
            purity: 'sfw',
            dimension_x: 1280,
            dimension_y: 720,
            file_size: 200000,
            path: 'https://img.test/clear720.png',
          },
          {
            id: 'blur480',
            url: 'https://wallhaven.cc/w/blur480',
            purity: 'sfw',
            dimension_x: 854,
            dimension_y: 480,
            file_size: 50000,
            path: 'https://img.test/blur480.png',
          },
        ]),
      });
    }
    if (u === 'https://img.test/clear720.png') return makeRes({ buffer: pngBuffer(1280, 720, 3) });
    if (u.includes('baidu.test')) return makeRes({ textBody: '{"data":[]}' });
    if (u.includes('bing.test')) return makeRes({ textBody: '<html></html>' });
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
  });
  const result = await fetcher.findImage('日落');
  assert.equal(result.found, true);
  assert.equal(result.width, 1280);
  assert.equal(result.height, 720);
  const wallUrls = calls.filter((u) => u.startsWith('https://wallhaven.test/api')).map((u) => new URL(u));
  assert.equal(wallUrls[0].searchParams.get('q'), 'sunset');
  assert.deepEqual(
    wallUrls.map((u) => u.searchParams.get('atleast')),
    ['1920x1080', '1280x720'],
  );
  assert.equal(calls.includes('https://img.test/blur480.png'), false);
});

test('回退百度图片：宽松解析 JSON、按配字过滤不相关图、元数据预筛并下载原图', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-baidu-'));
  const calls = [];
  // 故意包含非标准 JSON 转义 \' ，验证宽松解析
  const baiduText =
    '{"data":[' +
    '{"width":1280,"height":720,"fromPageTitleEnc":"低清 赛博朋克","replaceUrl":[{"ObjURL":"https://img.test/baidu-small.jpg","FromURL":"https://page.test/bs"}]},' +
    '{},' +
    '{"width":2560,"height":1440,"fromPageTitleEnc":"超帅赛博朋克壁纸 shinin\\\' on love","replaceUrl":[{"ObjURL":"https://img.test/baidu-big.png","FromURL":"https://page.test/bb"}]},' +
    '{"width":3840,"height":2160,"fromPageTitleEnc":"完全无关的图","replaceUrl":[{"ObjURL":"https://img.test/unrelated.png","FromURL":"https://page.test/unrel"}]}' +
    ']}';
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://wallhaven.test/api')) return makeRes({ jsonBody: { data: [] } });
    if (u.startsWith('https://baidu.test/acjson')) return makeRes({ textBody: baiduText });
    if (u === 'https://img.test/baidu-big.png') return makeRes({ buffer: pngBuffer(2560, 1440, 5) });
    if (u.includes('bing.test')) throw new Error('不应回退到必应');
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    wallhavenApiUrl: 'https://wallhaven.test/api',
    bingImagesUrl: 'https://bing.test/images',
    baiduImagesUrl: 'https://baidu.test/acjson',
  });
  const result = await fetcher.findImage('赛博朋克 壁纸');
  assert.equal(result.found, true);
  assert.equal(result.source, 'baidu');
  assert.equal(result.sourceLabel, '百度图片');
  assert.equal(result.width, 2560);
  assert.equal(result.height, 1440);
  assert.equal(result.pageUrl, 'https://page.test/bb');
  assert.equal(result.title, "超帅赛博朋克壁纸 shinin' on love");
  assert.equal(result.format, 'png');
  // Wallhaven 用准确标签 cyberpunk
  assert.ok(calls.some((u) => u.startsWith('https://wallhaven.test/api') && new URL(u).searchParams.get('q') === 'cyberpunk'));
  assert.ok(calls.includes('https://img.test/baidu-big.png'));
  assert.equal(calls.includes('https://img.test/baidu-small.jpg'), false); // 低清元数据预筛
  assert.equal(calls.includes('https://img.test/unrelated.png'), false); // 配字不相关被过滤
  const baiduCall = calls.find((u) => u.startsWith('https://baidu.test/acjson'));
  assert.match(new URL(baiduCall).searchParams.get('word'), /赛博朋克/);
});

test('超时空辉夜姬：未映射中文词跳过 Wallhaven，回退百度/必应并优先保证找到清晰图', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-kaguya-'));
  const calls = [];
  const baiduText =
    '{"data":[{"width":2000,"height":1611,"fromPageTitleEnc":"分享几张超时空辉夜姬壁纸","replaceUrl":[{"ObjURL":"https://img.test/kaguya.png","FromURL":"https://page.test/kaguya"}]}]}';
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://wallhaven.test/api')) throw new Error('未收录中文词不应查询 Wallhaven');
    if (u.startsWith('https://baidu.test/acjson')) return makeRes({ textBody: baiduText });
    if (u === 'https://img.test/kaguya.png') return makeRes({ buffer: pngBuffer(2000, 1611, 9) });
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
  });
  const result = await fetcher.findImage('超时空辉夜姬');
  assert.equal(result.found, true);
  assert.equal(result.source, 'baidu');
  assert.equal(result.width, 2000);
  assert.equal(result.height, 1611);
  assert.match(result.title, /超时空辉夜姬/);
  assert.equal(calls.some((u) => u.startsWith('https://wallhaven.test/api')), false);
});

test('回退必应图片搜索：无 adlt 兜底、跳过低分辨率候选；无结果与全部失败', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-bing-'));
  const calls = [];
  const html =
    '<html><body>' +
    '<a class="iusc" m="{&quot;murl&quot;:&quot;https://img.test/small.jpg&quot;,&quot;purl&quot;:&quot;https://page.test/small&quot;,&quot;t&quot;:&quot;小图&quot;}"></a>' +
    '<a class="iusc" m="{&quot;murl&quot;:&quot;https://img.test/big.jpg&quot;,&quot;purl&quot;:&quot;https://page.test/big&quot;,&quot;t&quot;:&quot;高清大图&quot;}"></a>' +
    '</body></html>';
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://baidu.test/acjson')) return makeRes({ textBody: '{"data":[]}' });
    if (u.startsWith('https://bing.test/images')) return makeRes({ textBody: html });
    if (u === 'https://img.test/small.jpg') return makeRes({ buffer: jpegBuffer(960, 540) });
    if (u === 'https://img.test/big.jpg') return makeRes({ buffer: jpegBuffer(2560, 1440, 7) });
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    wallhavenApiUrl: 'https://wallhaven.test/api',
    bingImagesUrl: 'https://bing.test/images',
    baiduImagesUrl: 'https://baidu.test/acjson',
  });
  const result = await fetcher.findImage('冷门关键词 壁纸');
  assert.equal(result.found, true);
  assert.equal(result.source, 'bing');
  assert.equal(result.width, 2560);
  assert.equal(result.height, 1440);
  assert.ok(calls.includes('https://img.test/small.jpg'));
  assert.ok(calls.includes('https://img.test/big.jpg'));
  // 未映射中文词跳过 Wallhaven
  assert.equal(calls.some((u) => u.startsWith('https://wallhaven.test/api')), false);

  // 无结果
  const emptyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-none-'));
  const emptyFetch = async (url) => {
    const u = String(url);
    if (u.includes('baidu')) return makeRes({ textBody: '{"data":[]}' });
    if (u.includes('bing')) return makeRes({ textBody: '<html>no results</html>' });
    throw new Error(`unexpected ${u}`);
  };
  const emptyFetcher = new WallpaperFetcher({
    fetchImpl: emptyFetch,
    outDir: emptyDir,
    wallhavenApiUrl: 'https://wallhaven.test/api',
    bingImagesUrl: 'https://bing.test/images',
    baiduImagesUrl: 'https://baidu.test/acjson',
  });
  const none = await emptyFetcher.findImage('完全没有图的词zzz');
  assert.equal(none.found, false);
  assert.equal(none.reason, 'not_found');
  assert.equal((await emptyFetcher.findImage('   ')).reason, 'empty');

  // 全部搜索失败
  const bad = new WallpaperFetcher({
    fetchImpl: async () => makeRes({ ok: false, status: 503 }),
    outDir,
    wallhavenApiUrl: 'https://wallhaven.test/api',
    bingImagesUrl: 'https://bing.test/images',
    baiduImagesUrl: 'https://baidu.test/acjson',
  });
  await assert.rejects(() => bad.findImage('星空'), /HTTP 503/);
});

test('百度结果混入已知 403 图源时自动过滤，候选不足会翻页补足（跨群重复查询回归）', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-blocked-'));
  const calls = [];
  // 模拟另一个群之前已成功发过的一张图：记录在共享 history 里，后续查询会跳过它
  fs.writeFileSync(
    path.join(outDir, 'history.json'),
    JSON.stringify({
      version: 1,
      used: [
        {
          keyword: '芙宁娜 coser',
          imageUrl: 'https://img.test/furina-used.png',
          hash: 'used-hash',
          source: 'baidu',
          at: '2026-12-22T10:39:55.000Z',
        },
      ],
    }),
  );
  const blockedItems = [
    'https://p3-pc-sign.douyinpic.com/a.webp',
    'https://p9-pc-sign.douyinpic.com/b.webp',
    'https://p3-pc-sign.douyinpic.com/c.webp',
    'https://p1-pc-sign.douyinpic.com/d.webp',
    'https://img.ciyuandao.com/e.jpg',
    'https://img.ciyuandao.com/f.jpg',
  ].map((url) => ({
    width: 2000,
    height: 3000,
    fromPageTitleEnc: '芙宁娜 coser',
    replaceUrl: [{ ObjURL: url, FromURL: 'https://page.test/blocked' }],
  }));
  const usedItem = {
    width: 1148,
    height: 2040,
    fromPageTitleEnc: '芙宁娜 coser 已发过',
    replaceUrl: [{ ObjURL: 'https://img.test/furina-used.png', FromURL: 'https://page.test/used' }],
  };
  const freshItem = {
    width: 2560,
    height: 1440,
    fromPageTitleEnc: '芙宁娜 coser 新图',
    replaceUrl: [{ ObjURL: 'https://img.test/furina-fresh.png', FromURL: 'https://page.test/fresh' }],
  };
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://wallhaven.test/api')) throw new Error('未收录中文词不应查询 Wallhaven');
    if (u.startsWith('https://baidu.test/acjson')) {
      const parsed = new URL(u);
      const word = parsed.searchParams.get('word');
      const pn = parsed.searchParams.get('pn');
      if (word === '芙宁娜 coser' && pn === '0') {
        return makeRes({ textBody: JSON.stringify({ data: [...blockedItems, usedItem] }) });
      }
      if (word === '芙宁娜 coser' && pn === '30') {
        return makeRes({ textBody: JSON.stringify({ data: [...blockedItems.slice(0, 2), freshItem] }) });
      }
      return makeRes({ textBody: '{"data":[]}' });
    }
    if (u.startsWith('https://bing.test/images')) return makeRes({ textBody: '<html></html>' });
    if (u === 'https://img.test/furina-fresh.png') return makeRes({ buffer: pngBuffer(2560, 1440, 11) });
    if (u === 'https://img.test/furina-used.png') throw new Error('已用过的图不应再次下载');
    if (/douyinpic\.com|ciyuandao\.com/.test(u)) throw new Error('已知 403 图源不应被下载');
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0.9,
    wallhavenApiUrl: 'https://wallhaven.test/api',
    bingImagesUrl: 'https://bing.test/images',
    baiduImagesUrl: 'https://baidu.test/acjson',
  });
  const result = await fetcher.findImage('芙宁娜 coser');
  assert.equal(result.found, true);
  assert.equal(result.source, 'baidu');
  assert.equal(result.imageUrl, 'https://img.test/furina-fresh.png');
  assert.equal(result.width, 2560);
  assert.equal(result.height, 1440);
  assert.equal(calls.some((u) => /douyinpic\.com|ciyuandao\.com/.test(u)), false);
  assert.equal(calls.includes('https://img.test/furina-used.png'), false);
  assert.ok(
    calls.some((u) => {
      if (!u.startsWith('https://baidu.test/acjson')) return false;
      const parsed = new URL(u);
      return parsed.searchParams.get('word') === '芙宁娜 coser' && parsed.searchParams.get('pn') === '30';
    }),
  );
});

test('所有候选无新图时，复用旧图优先已成功下载过的图，不反复撞无效外链', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-reuse-'));
  const calls = [];
  const knownGoodUrl = 'https://img.test/known-good.png';
  fs.writeFileSync(
    path.join(outDir, 'history.json'),
    JSON.stringify({
      version: 1,
      used: [
        {
          keyword: '芙宁娜 coser',
          imageUrl: knownGoodUrl,
          hash: 'known-good-hash',
          source: 'baidu',
          at: '2026-12-22T10:00:00.000Z',
        },
      ],
    }),
  );
  const brokenItems = Array.from({ length: 13 }, (_, i) => ({
    width: 2000,
    height: 3000,
    fromPageTitleEnc: '芙宁娜 coser',
    replaceUrl: [{ ObjURL: `https://bad.test/broken-${i}.jpg`, FromURL: 'https://page.test/broken' }],
  }));
  const knownItem = {
    width: 1148,
    height: 2040,
    fromPageTitleEnc: '芙宁娜 coser',
    replaceUrl: [{ ObjURL: knownGoodUrl, FromURL: 'https://page.test/good' }],
  };
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://wallhaven.test/api')) throw new Error('未收录中文词不应查询 Wallhaven');
    if (u.startsWith('https://baidu.test/acjson')) {
      const parsed = new URL(u);
      const word = parsed.searchParams.get('word');
      if (word === '芙宁娜 coser' && parsed.searchParams.get('pn') === '0') {
        return makeRes({ textBody: JSON.stringify({ data: [...brokenItems, knownItem] }) });
      }
      return makeRes({ textBody: '{"data":[]}' });
    }
    if (u.startsWith('https://bing.test/images')) return makeRes({ textBody: '<html></html>' });
    if (u.startsWith('https://bad.test/')) return makeRes({ ok: false, status: 403 });
    if (u === knownGoodUrl) return makeRes({ buffer: pngBuffer(1148, 2040, 17) });
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    wallhavenApiUrl: 'https://wallhaven.test/api',
    bingImagesUrl: 'https://bing.test/images',
    baiduImagesUrl: 'https://baidu.test/acjson',
  });
  const result = await fetcher.findImage('芙宁娜 coser');
  assert.equal(result.found, true);
  assert.equal(result.imageUrl, knownGoodUrl);
  assert.equal(result.width, 1148);
  assert.equal(result.height, 2040);
  // 13 个无效候选最多尝试 12 次，随后回退时直接复用已知可下载的旧图
  assert.ok(calls.filter((u) => u.startsWith('https://bad.test/')).length <= 12);
  assert.equal(calls.filter((u) => u === knownGoodUrl).length, 1);
});
