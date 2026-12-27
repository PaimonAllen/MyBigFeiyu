import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  WallpaperFetcher,
  detectImageInfo,
  isGenericMoeAnimeKeyword,
  isMainstreamShonenCandidate,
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

test('在线译名：萌娘百科（优先）+ 维基百科，中文角色解锁 Wallhaven 搜索并用于组合查询', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-alias-'));
  const calls = [];
  const wallQueries = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://moegirl.test/api.php')) {
      const parsed = new URL(u);
      assert.equal(parsed.searchParams.get('titles'), '芙宁娜');
      return makeRes({
        jsonBody: {
          batchcomplete: true,
          query: {
            pages: [
              {
                pageid: 569458,
                title: '芙宁娜·德·枫丹',
                extract: '芙宁娜·德·枫丹是米哈游研发的游戏《原神》及其衍生作品中的角色。',
              },
            ],
          },
        },
      });
    }
    if (u.startsWith('https://moegirl.test/')) {
      const title = decodeURIComponent(new URL(u).pathname.slice(1));
      assert.equal(title, '芙宁娜·德·枫丹');
      return makeRes({
        textBody:
          '<div><span>外文名</span></div><div style="padding:2px"> 英：<span lang="en">Furina de Fontaine</span><br />日：<span lang="ja">フリーナ</span></div>',
      });
    }
    if (u.startsWith('https://wiki.test/w/api.php')) {
      const parsed = new URL(u);
      assert.equal(parsed.searchParams.get('titles'), '芙宁娜');
      return makeRes({
        textBody: JSON.stringify({
          batchcomplete: true,
          query: {
            pages: [
              {
                pageid: 8433104,
                title: '芙宁娜',
                langlinks: [{ lang: 'en', title: 'Furina (Genshin Impact)' }],
                extract: '芙宁娜是《原神》中的虚构角色。',
              },
            ],
          },
        }),
      });
    }
    if (u.startsWith('https://wallhaven.test/api')) {
      const parsed = new URL(u);
      const q = parsed.searchParams.get('q');
      wallQueries.push(q);
      if (q === 'furina') {
        return makeRes({
          jsonBody: makeWallJson([
            {
              id: 'furina1',
              url: 'https://wallhaven.cc/w/furina1',
              purity: 'sfw',
              dimension_x: 2560,
              dimension_y: 1440,
              file_size: 500000,
              path: 'https://img.test/furina.png',
            },
          ]),
        });
      }
      return makeRes({ jsonBody: { data: [] } });
    }
    if (u === 'https://img.test/furina.png') return makeRes({ buffer: pngBuffer(2560, 1440, 21) });
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    moegirlBaseUrl: 'https://moegirl.test',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
  });
  const result = await fetcher.findImage('芙宁娜');
  assert.equal(result.found, true);
  assert.equal(result.source, 'wallhaven');
  assert.equal(result.imageUrl, 'https://img.test/furina.png');
  assert.equal(result.width, 2560);
  assert.equal(result.height, 1440);
  // 萌娘百科摘要无英文时读取信息框；维基百科给出简短官方名，短名优先用于 Wallhaven
  assert.ok(calls.some((u) => u.startsWith('https://moegirl.test/api.php')));
  assert.ok(calls.some((u) => u.startsWith('https://moegirl.test/') && !u.includes('api.php')));
  assert.ok(calls.some((u) => u.startsWith('https://wiki.test/w/api.php')));
  assert.deepEqual(wallQueries, ['furina']);

  // 带 coser 等明确意图词时，Wallhaven 不丢掉原词（避免把 coser 变成纯插画）；百度/必应仍额外尝试纯译名
  const coser = await fetcher.resolveKeywordForWallhaven('芙宁娜 coser');
  assert.equal(coser.wallQueries[0], 'furina coser');
  assert.ok(coser.wallQueries.every((q) => q.includes('coser')));
  assert.deepEqual(coser.extraVariants, ['furina coser', 'furina']);

  // 混合本地标签 + 在线译名：原神 芙宁娜 → genshin impact furina
  const mixed = await fetcher.resolveKeywordForWallhaven('原神 芙宁娜');
  assert.equal(mixed.wallQueries[0], 'genshin impact furina');
  assert.equal(mixed.wallQueries[1], 'furina'); // 组合过严时回退到纯角色译名
  assert.ok(mixed.extraVariants.includes('genshin impact furina'));
});

test('在线译名：萌娘百科信息框本名/罗马字（丰川祥子），维基缺失也能解析并缓存', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-alias-moegirl-'));
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://moegirl.test/api.php')) {
      return makeRes({
        jsonBody: {
          query: {
            pages: [
              {
                pageid: 100,
                title: '丰川祥子',
                extract: '丰川祥子（日语：豊川祥子）是由 Bushiroad 企划的《BanG Dream!》登场角色。',
              },
            ],
          },
        },
      });
    }
    if (u.startsWith('https://moegirl.test/')) {
      return makeRes({
        textBody:
          '<table><tr><td style="background:#B7D4FF">本名</td><td><ruby><rb><span lang="ja">豊川</span></rb><rt>とがわ</rt></ruby> <ruby><rb><span lang="ja">祥子</span></rb><rt>さきこ</rt></ruby><br />(Togawa Sakiko) </td></tr></table>',
      });
    }
    if (u.startsWith('https://wiki.test/w/api.php')) {
      return makeRes({
        textBody: JSON.stringify({ query: { pages: [{ title: '丰川祥子', missing: true }] } }),
      });
    }
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    moegirlBaseUrl: 'https://moegirl.test',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
  });
  const resolved = await fetcher.resolveKeywordForWallhaven('丰川祥子');
  assert.equal(resolved.wallQueries[0], 'togawa sakiko');
  assert.equal(resolved.extraVariants[0], 'togawa sakiko');
  assert.ok(calls.some((u) => u.startsWith('https://moegirl.test/api.php')));
  assert.ok(calls.some((u) => u.startsWith('https://moegirl.test/') && !u.includes('api.php')));

  // 24 小时别名缓存：再次解析不再请求百科
  const before = calls.length;
  const again = await fetcher.resolveKeywordForWallhaven('丰川祥子');
  assert.deepEqual(again.wallQueries, resolved.wallQueries);
  assert.equal(calls.length, before);
});

test('在线译名：长音 ō→ou 罗马字转写与组合标签过严时回退纯译名（后藤一里 猫耳）', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-alias-romaji-'));
  const calls = [];
  const wallQueries = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://moegirl.test/api.php')) {
      return makeRes({
        jsonBody: {
          query: {
            pages: [{ pageid: 200, title: '后藤一里', extract: '后藤一里是《孤独摇滚！》的登场角色。' }],
          },
        },
      });
    }
    if (u.startsWith('https://moegirl.test/')) {
      return makeRes({
        textBody:
          '<div><span>本名</span></div><div> <ruby><rb><span lang="ja">後藤</span></rb><rt>ごとう</rt></ruby> <span lang="ja">ひとり</span><br />(Gotō Hitori)</div>',
      });
    }
    if (u.startsWith('https://wiki.test/w/api.php')) {
      return makeRes({ textBody: JSON.stringify({ query: { pages: [{ title: '后藤一里', missing: true }] } }) });
    }
    if (u.startsWith('https://wallhaven.test/api')) {
      const q = new URL(u).searchParams.get('q');
      wallQueries.push(q);
      if (q === 'gotou hitori') {
        return makeRes({
          jsonBody: makeWallJson([
            {
              id: 'hitori1',
              url: 'https://wallhaven.cc/w/hitori1',
              purity: 'sfw',
              dimension_x: 1920,
              dimension_y: 1080,
              file_size: 300000,
              path: 'https://img.test/hitori.png',
            },
          ]),
        });
      }
      return makeRes({ jsonBody: { data: [] } });
    }
    if (u === 'https://img.test/hitori.png') return makeRes({ buffer: pngBuffer(1920, 1080, 31) });
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    moegirlBaseUrl: 'https://moegirl.test',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
  });
  const resolved = await fetcher.resolveKeywordForWallhaven('后藤一里 猫耳');
  assert.deepEqual(resolved.wallQueries.slice(0, 2), ['gotou hitori catgirl', 'gotou hitori']);
  const result = await fetcher.findImage('后藤一里 猫耳');
  assert.equal(result.found, true);
  assert.equal(result.source, 'wallhaven');
  assert.equal(result.width, 1920);
  assert.equal(result.height, 1080);
  // 第一个组合查询 gotou hitori catgirl 在 Wallhaven 无结果，回退到 gotou hitori 命中
  assert.ok(wallQueries.includes('gotou hitori catgirl'));
  assert.ok(wallQueries.includes('gotou hitori'));
  assert.ok(wallQueries.indexOf('gotou hitori catgirl') < wallQueries.indexOf('gotou hitori'));
  assert.equal(calls.some((u) => /[\u4e00-\u9fa5]/.test(u)), false);
});

test('在线译名补充百度搜索变体：英文译名结果可按自身关键词通过标题过滤（芙宁娜 coser）', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-alias-baidu-'));
  const calls = [];
  const baiduWords = [];
  const wallhavenQueries = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://moegirl.test/api.php')) {
      return makeRes({
        jsonBody: {
          query: {
            pages: [
              {
                pageid: 300,
                title: '芙宁娜',
                extract: '芙宁娜（英语：Furina）是《原神》中的角色。',
              },
            ],
          },
        },
      });
    }
    if (u.startsWith('https://wiki.test/w/api.php')) {
      return makeRes({ textBody: JSON.stringify({ query: { pages: [{ title: '芙宁娜', missing: true }] } }) });
    }
    if (u.startsWith('https://wallhaven.test/api')) {
      wallhavenQueries.push(new URL(u).searchParams.get('q'));
      return makeRes({ jsonBody: { data: [] } });
    }
    if (u.startsWith('https://baidu.test/acjson')) {
      const parsed = new URL(u);
      const word = parsed.searchParams.get('word');
      baiduWords.push(word);
      if (word === 'furina') {
        return makeRes({
          textBody: JSON.stringify({
            data: [
              {
                width: 1080,
                height: 1920,
                fromPageTitleEnc: 'Furina cosplay photo',
                replaceUrl: [{ ObjURL: 'https://img.test/furina-cos.png', FromURL: 'https://page.test/furina' }],
              },
            ],
          }),
        });
      }
      return makeRes({ textBody: '{"data":[]}' });
    }
    if (u.startsWith('https://bing.test/images')) return makeRes({ textBody: '<html></html>' });
    if (u === 'https://img.test/furina-cos.png') return makeRes({ buffer: pngBuffer(1080, 1920, 41) });
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    moegirlBaseUrl: 'https://moegirl.test',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
  });
  const result = await fetcher.findImage('芙宁娜 coser');
  assert.equal(result.found, true);
  assert.equal(result.source, 'baidu');
  assert.equal(result.imageUrl, 'https://img.test/furina-cos.png');
  assert.equal(result.width, 1080);
  assert.equal(result.height, 1920);
  // Wallhaven 只查带 coser 的组合，不把 coser 丢掉变成纯角色插画
  assert.ok(wallhavenQueries.length > 0);
  assert.ok(wallhavenQueries.every((q) => q === 'furina coser'));
  // 百度保留原中文查询，并补充英文译名变体 furina coser / furina
  assert.ok(baiduWords.includes('芙宁娜 coser'));
  assert.ok(baiduWords.includes('furina coser'));
  assert.ok(baiduWords.includes('furina'));
  assert.ok(calls.some((u) => u.startsWith('https://moegirl.test/api.php')));
});

test('在线译名：萌娘百科↔维基百科交叉校验消歧义，原神 哥伦比亚 定位到 哥伦比娅/Columbina', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-disambig-'));
  const fetchImpl = async (url) => {
    const u = String(url);
    const parsed = new URL(u);
    if (u.startsWith('https://moegirl.test/api.php')) {
      const titles = parsed.searchParams.get('titles');
      if (titles === '哥伦比亚') {
        return makeRes({
          jsonBody: {
            query: {
              pages: [
                {
                  pageid: 1,
                  title: '哥伦比亚',
                  pageprops: { disambiguation: '' },
                  extract: '哥伦比亚（Columbia/Colombia），可以指：南美洲国家哥伦比亚共和国、日本哥伦比亚等。',
                },
              ],
            },
          },
        });
      }
      if (titles === '哥伦比娅' || titles === '哥倫比婭') {
        return makeRes({
          jsonBody: {
            query: {
              pages: [
                {
                  pageid: 2,
                  title: '哥伦比娅',
                  extract: '哥伦比娅·希珀塞莱尼娅是游戏《原神》及其衍生作品的登场角色。',
                },
              ],
            },
          },
        });
      }
      return makeRes({ jsonBody: { query: { pages: [{ title: titles || '', missing: true }] } } });
    }
    if (u.startsWith('https://moegirl.test/')) {
      const title = decodeURIComponent(parsed.pathname.slice(1));
      if (title === '哥伦比亚') {
        return makeRes({
          textBody:
            '<html><body><ul>' +
            '<li><b><a href="/x" title="哥伦比娅">哥伦比娅</a></b>————《<a href="/y" title="原神">原神</a>》的登场角色。</li>' +
            '<li><a href="/z" title="哥伦比亚共和国">哥伦比亚共和国</a>————南美洲国家。</li>' +
            '</ul></body></html>',
        });
      }
      if (title === '哥伦比娅') {
        return makeRes({
          textBody:
            '<div><span>外文名</span></div><div> 英：<span lang="en">Columbina Hyposelenia</span><br />日：<span lang="ja">コロンビーナ</span></div>',
        });
      }
      throw new Error(`unexpected moegirl page ${title}`);
    }
    if (u.startsWith('https://wiki.test/w/api.php')) {
      if (parsed.searchParams.get('list') === 'search') {
        assert.equal(parsed.searchParams.get('srsearch'), '原神 哥伦比亚');
        return makeRes({
          textBody: JSON.stringify({
            query: {
              search: [
                { title: '哥伦比亚', snippet: '哥伦比亚共和国，南美洲国家' },
                { title: '哥伦比亚 (消歧义)', snippet: '哥倫比婭，《原神》登场角色' },
                { title: '哥伦比亚大学', snippet: '纽约的私立大学' },
              ],
            },
          }),
        });
      }
      if (parsed.searchParams.get('prop') === 'revisions') {
        assert.equal(parsed.searchParams.get('titles'), '哥伦比亚 (消歧义)');
        return makeRes({
          textBody: JSON.stringify({
            query: {
              pages: [
                {
                  title: '哥伦比亚 (消歧义)',
                  revisions: [
                    {
                      slots: {
                        main: {
                          content: '*[[哥伦比亚]]，南美洲国家\n*[[哥倫比婭]]，《原神》登场角色',
                        },
                      },
                    },
                  ],
                },
              ],
            },
          }),
        });
      }
      const titles = parsed.searchParams.get('titles');
      if (titles === '哥伦比亚') {
        return makeRes({
          textBody: JSON.stringify({
            query: {
              pages: [
                {
                  pageid: 10,
                  title: '哥伦比亚',
                  langlinks: [{ lang: 'en', title: 'Colombia' }],
                  extract: '哥伦比亚共和国是南美洲的一个国家。',
                  pageprops: { wikibase_item: 'Q739' },
                },
              ],
            },
          }),
        });
      }
      if (titles === '哥伦比娅' || titles === '哥倫比婭') {
        return makeRes({
          textBody: JSON.stringify({
            query: {
              converted: [{ from: '哥伦比娅', to: '哥倫比婭' }],
              pages: [
                {
                  pageid: 11,
                  title: '哥倫比婭',
                  langlinks: [{ lang: 'en', title: 'Columbina (Genshin Impact)' }],
                  extract: '哥倫比婭·希珀塞萊尼婭是米哈遊開發的電子遊戲《原神》中的虛構角色。',
                  pageprops: { wikibase_item: 'Q136338582' },
                },
              ],
            },
          }),
        });
      }
      return makeRes({ textBody: JSON.stringify({ query: { pages: [{ title: titles || '', missing: true }] } }) });
    }
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    moegirlBaseUrl: 'https://moegirl.test',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
  });

  const resolved = await fetcher.resolveKeywordForWallhaven('原神 哥伦比亚');
  assert.equal(resolved.wallQueries[0], 'genshin impact columbina');
  assert.ok(resolved.wallQueries.includes('columbina'));
  assert.ok(resolved.extraVariants.includes('genshin impact columbina'));
  assert.equal(resolved.wallQueries.join(' ').includes('colombia'), false);
  const aliases = await fetcher.lookupKeywordAliases('哥伦比亚', ['原神']);
  assert.deepEqual(aliases, ['columbina', 'columbina hyposelenia']);
  assert.equal(aliases.join(' ').includes('colombia'), false);

  // 没有上下文时保持原有明确国家词条 Colombia（不因未消歧而误译角色）
  const noContext = await fetcher.lookupKeywordAliases('哥伦比亚', []);
  assert.deepEqual(noContext, ['colombia']);
});

test('画师名搜索：识别 Pixiv 画师（鬼针草）并按猫娘标签筛选 SFW 作品', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-pixiv-'));
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://websearch.test/search')) {
      const parsed = new URL(u);
      assert.match(parsed.searchParams.get('q'), /鬼针草/);
      return makeRes({
        textBody:
          '<html><body><li class="b_algo"><h2><a href="https://www.pixivfind.com/artist/example">鬼针草（Pixiv 6049901）插画师资料</a></h2><p>鬼针草，Pixiv ID 6049901，白丝画师。</p></li></body></html>',
      });
    }
    if (u.startsWith('https://pixiv.test/ajax/user/6049901?')) {
      return makeRes({
        jsonBody: { error: false, body: { userId: '6049901', name: '鬼针草', comment: '白丝画师' } },
      });
    }
    if (u.startsWith('https://pixiv.test/ajax/user/6049901/profile/all')) {
      return makeRes({
        jsonBody: {
          error: false,
          body: { illusts: { '9001': null, '9002': null, '9003': null }, manga: {} },
        },
      });
    }
    if (u.startsWith('https://pixiv.test/ajax/illust/9001')) {
      return makeRes({
        jsonBody: {
          body: {
            illustId: '9001',
            illustTitle: '风景',
            xRestrict: 0,
            restrict: 0,
            illustType: 0,
            sl: 2,
            width: 1920,
            height: 1080,
            tags: { tags: [{ tag: '風景' }] },
            description: '',
            urls: { original: 'https://i.pximg.test/9001.jpg' },
          },
        },
      });
    }
    if (u.startsWith('https://pixiv.test/ajax/illust/9002')) {
      return makeRes({
        jsonBody: {
          body: {
            illustId: '9002',
            illustTitle: '泳装逍遥猫猫',
            xRestrict: 0,
            restrict: 0,
            illustType: 0,
            sl: 2,
            width: 2508,
            height: 3541,
            tags: { tags: [{ tag: '猫耳' }, { tag: '水着' }] },
            description: '',
            urls: { original: 'https://i.pximg.test/9002.jpg' },
          },
        },
      });
    }
    if (u.startsWith('https://pixiv.test/ajax/illust/9003')) {
      return makeRes({
        jsonBody: {
          body: {
            illustId: '9003',
            illustTitle: 'R-18',
            xRestrict: 1,
            restrict: 0,
            illustType: 0,
            sl: 6,
            width: 2508,
            height: 3541,
            tags: { tags: [{ tag: '猫耳' }, { tag: 'R-18' }] },
            description: '',
            urls: { original: 'https://i.pximg.test/9003.jpg' },
          },
        },
      });
    }
    if (u === 'https://i.pximg.test/9002.jpg') return makeRes({ buffer: pngBuffer(2508, 3541, 77) });
    if (u.startsWith('https://moegirl.test/') || u.startsWith('https://wiki.test/')) {
      throw new Error('no wiki artist page');
    }
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    webSearchUrl: 'https://websearch.test/search',
    pixivAjaxBaseUrl: 'https://pixiv.test/ajax',
    pixivWorksPageUrl: 'https://pixiv.test/artworks',
    moegirlApiUrl: 'https://moegirl.test/api.php',
    moegirlBaseUrl: 'https://moegirl.test',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
  });
  const result = await fetcher.findImage('鬼针草 猫娘');
  assert.equal(result.found, true);
  assert.equal(result.source, 'pixiv');
  assert.equal(result.sourceLabel, 'Pixiv 画师');
  assert.equal(result.imageUrl, 'https://i.pximg.test/9002.jpg');
  assert.equal(result.pageUrl, 'https://pixiv.test/artworks/9002');
  assert.equal(result.title, '泳装逍遥猫猫');
  assert.equal(result.width, 2508);
  assert.equal(result.height, 3541);
  assert.ok(calls.some((u) => u.startsWith('https://websearch.test/search')));
  assert.ok(calls.some((u) => u.startsWith('https://pixiv.test/ajax/user/6049901/profile/all')));
  assert.ok(calls.includes('https://i.pximg.test/9002.jpg'));
  assert.equal(calls.includes('https://i.pximg.test/9001.jpg'), false); // 风景不匹配猫娘标签
  assert.equal(calls.includes('https://i.pximg.test/9003.jpg'), false); // R-18 过滤
});

test('findImages 批量找多张：循环去重、最多 10 张、首轮未找到返回空', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-batch-'));
  const calls = [];
  const fetcher = new WallpaperFetcher({ outDir });
  let seq = 0;
  fetcher.findImage = async (keyword) => {
    calls.push(keyword);
    seq += 1;
    return {
      found: true,
      keyword,
      path: `C:/tmp/tutu-${seq}.jpg`,
      format: 'jpg',
      width: 1920,
      height: 1080,
      source: 'pixiv',
      sourceLabel: 'Pixiv 画师',
      pageUrl: `https://www.pixiv.net/artworks/${seq}`,
      imageUrl: `https://i.pximg.test/${seq}.jpg`,
    };
  };
  const batch = await fetcher.findImages('鬼针草', 20);
  assert.equal(batch.found, true);
  assert.equal(batch.requested, 10); // 单次最多 10 张
  assert.equal(batch.results.length, 10);
  assert.equal(calls.length, 10);
  assert.deepEqual(
    batch.results.map((r) => r.imageUrl),
    Array.from({ length: 10 }, (_, i) => `https://i.pximg.test/${i + 1}.jpg`),
  );

  // 连续返回同一张图时去重停止，不重复发送同一张
  const dupFetcher = new WallpaperFetcher({ outDir });
  dupFetcher.findImage = async (keyword) => ({
    found: true,
    keyword,
    path: 'C:/tmp/same.jpg',
    imageUrl: 'https://i.pximg.test/same.jpg',
    pageUrl: 'https://www.pixiv.net/artworks/1',
    width: 1920,
    height: 1080,
    source: 'pixiv',
  });
  const dup = await dupFetcher.findImages('鬼针草', 3);
  assert.equal(dup.found, true);
  assert.equal(dup.results.length, 1);

  // 第一张就找不到
  const emptyFetcher = new WallpaperFetcher({ outDir });
  emptyFetcher.findImage = async (keyword) => ({ found: false, keyword, reason: 'not_found' });
  const none = await emptyFetcher.findImages('不存在', 3);
  assert.equal(none.found, false);
  assert.equal(none.results.length, 0);
  assert.equal(none.reason, 'not_found');
});

test('画师名搜索：日文假名画师 せんちゃ 优先返回 Pixiv 画师作品（不再落到百度/无关图）', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-sencha-'));
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    const parsed = new URL(u);
    if (u.startsWith('https://moegirl.test/api.php')) {
      if (parsed.searchParams.get('list') === 'search') return makeRes({ jsonBody: { query: { search: [] } } });
      return makeRes({ jsonBody: { query: { pages: [{ title: 'せんちゃ', missing: true }] } } });
    }
    if (u.startsWith('https://wiki.test/w/api.php')) {
      if (parsed.searchParams.get('list') === 'search') {
        return makeRes({ textBody: JSON.stringify({ query: { search: [] } }) });
      }
      return makeRes({ textBody: JSON.stringify({ query: { pages: [{ title: 'せんちゃ', missing: true }] } }) });
    }
    if (u.startsWith('https://pixiv.test/ajax/search/artworks/')) {
      assert.equal(parsed.searchParams.get('word'), 'せんちゃ');
      return makeRes({
        jsonBody: {
          error: false,
          body: {
            illustManga: {
              data: [
                { id: '8001', userId: '111', userName: '别的画师', xRestrict: 0, width: 2000, height: 3000 },
                { id: '8102', userId: '3388329', userName: 'せんちゃ', xRestrict: 0, width: 2400, height: 3400 },
              ],
            },
          },
        },
      });
    }
    if (u.startsWith('https://pixiv.test/ajax/user/3388329?')) {
      return makeRes({ jsonBody: { error: false, body: { userId: '3388329', name: 'せんちゃ' } } });
    }
    if (u.startsWith('https://pixiv.test/ajax/user/3388329/profile/all')) {
      return makeRes({ jsonBody: { error: false, body: { illusts: { '8101': null, '8102': null }, manga: {} } } });
    }
    if (u.startsWith('https://pixiv.test/ajax/illust/8101')) {
      return makeRes({
        jsonBody: {
          body: {
            illustId: '8101',
            illustTitle: 'R-18',
            xRestrict: 1,
            restrict: 0,
            illustType: 0,
            sl: 6,
            width: 2400,
            height: 3400,
            tags: { tags: [{ tag: 'R-18' }] },
            description: '',
            urls: { original: 'https://i.pximg.test/8101.jpg' },
          },
        },
      });
    }
    if (u.startsWith('https://pixiv.test/ajax/illust/8102')) {
      return makeRes({
        jsonBody: {
          body: {
            illustId: '8102',
            illustTitle: 'せんちゃ作品',
            xRestrict: 0,
            restrict: 0,
            illustType: 0,
            sl: 2,
            width: 2400,
            height: 3400,
            tags: { tags: [{ tag: 'オリジナル' }] },
            description: '',
            urls: { original: 'https://i.pximg.test/8102.jpg' },
          },
        },
      });
    }
    if (u === 'https://i.pximg.test/8102.jpg') return makeRes({ buffer: pngBuffer(2400, 3400, 6) });
    if (
      u.startsWith('https://wallhaven.test/') ||
      u.startsWith('https://baidu.test/') ||
      u.startsWith('https://bing.test/') ||
      u.startsWith('https://websearch.test/')
    ) {
      throw new Error(`命中画师后不应访问非画师源：${u}`);
    }
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    webSearchUrl: 'https://websearch.test/search',
    pixivAjaxBaseUrl: 'https://pixiv.test/ajax',
    pixivWorksPageUrl: 'https://pixiv.test/artworks',
    moegirlApiUrl: 'https://moegirl.test/api.php',
    moegirlBaseUrl: 'https://moegirl.test',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
  });
  const result = await fetcher.findImage('せんちゃ');
  assert.equal(result.found, true);
  assert.equal(result.source, 'pixiv');
  assert.equal(result.sourceLabel, 'Pixiv 画师');
  assert.equal(result.pageUrl, 'https://pixiv.test/artworks/8102');
  assert.equal(result.imageUrl, 'https://i.pximg.test/8102.jpg');
  assert.equal(result.width, 2400);
  assert.equal(result.height, 3400);
  assert.ok(calls.some((u) => u.startsWith('https://pixiv.test/ajax/search/artworks/')));
  assert.ok(calls.some((u) => u.startsWith('https://pixiv.test/ajax/user/3388329?')));
  assert.ok(calls.some((u) => u.startsWith('https://pixiv.test/ajax/user/3388329/profile/all')));
  assert.equal(calls.includes('https://i.pximg.test/8101.jpg'), false); // R-18 过滤
  assert.equal(calls.some((u) => u.startsWith('https://baidu.test/')), false);
  assert.equal(calls.some((u) => u.startsWith('https://wallhaven.test/')), false);

  const withContext = await fetcher.resolvePixivArtistForKeyword('せんちゃ 猫娘');
  assert.equal(withContext.artist.id, '3388329');
  assert.equal(withContext.contextGroups[0].term, '猫娘');
  assert.ok(withContext.contextGroups[0].aliases.includes('catgirl'));
});

test('画师名搜索：英文多词画师 Mika Pikazo 通过 Pixiv 公开搜索精确匹配', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-pixiv-latin-'));
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    const parsed = new URL(u);
    if (u.startsWith('https://pixiv.test/ajax/search/artworks/')) {
      assert.equal(parsed.searchParams.get('word'), 'Mika Pikazo');
      return makeRes({
        jsonBody: {
          error: false,
          body: {
            illustManga: {
              data: [{ id: '1', userId: '1039353', userName: 'Mika Pikazo', xRestrict: 0, width: 2000, height: 3000 }],
            },
          },
        },
      });
    }
    if (u.startsWith('https://pixiv.test/ajax/user/1039353?')) {
      return makeRes({ jsonBody: { error: false, body: { userId: '1039353', name: 'Mika Pikazo' } } });
    }
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    pixivAjaxBaseUrl: 'https://pixiv.test/ajax',
    webSearchUrl: 'https://websearch.test/search',
  });
  const resolved = await fetcher.resolvePixivArtistForKeyword('Mika Pikazo');
  assert.equal(resolved?.artist.id, '1039353');
  assert.equal(resolved?.artist.name, 'Mika Pikazo');
  assert.equal(calls.filter((u) => u.includes('/ajax/search/artworks/')).length, 1);
  assert.equal(calls.some((u) => u.startsWith('https://websearch.test/')), false);
});

test('模糊匹配：萌娘百科精确条目缺失时用搜索候选补全译名', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-moegirl-fuzzy-'));
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    const parsed = new URL(u);
    if (u.startsWith('https://moegirl.test/api.php')) {
      if (parsed.searchParams.get('list') === 'search') {
        assert.equal(parsed.searchParams.get('srsearch'), '祥子');
        return makeRes({
          jsonBody: { query: { search: [{ title: '丰川祥子', snippet: '丰川祥子是由 Bushiroad 企划的《BanG Dream!》登场角色。' }] } },
        });
      }
      const titles = parsed.searchParams.get('titles');
      if (titles === '祥子') {
        return makeRes({ jsonBody: { query: { pages: [{ title: '祥子', missing: true }] } } });
      }
      if (titles === '丰川祥子') {
        return makeRes({
          jsonBody: {
            query: {
              pages: [
                {
                  pageid: 100,
                  title: '丰川祥子',
                  extract: '丰川祥子（英语：Togawa Sakiko）是《BanG Dream!》登场角色。',
                },
              ],
            },
          },
        });
      }
      throw new Error(`unexpected moegirl titles=${titles}`);
    }
    if (u.startsWith('https://wiki.test/w/api.php')) {
      return makeRes({ textBody: JSON.stringify({ query: { pages: [{ title: '祥子', missing: true }], search: [] } }) });
    }
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    wallhavenApiUrl: 'https://wallhaven.test/api',
  });
  const resolved = await fetcher.resolveKeywordForWallhaven('祥子');
  assert.equal(resolved.kbResolved, true);
  assert.deepEqual(resolved.wallQueries, ['togawa sakiko']);
  assert.ok(calls.some((u) => u.includes('list=search') && u.includes('srsearch=%E7%A5%A5%E5%AD%90')));
  assert.ok(calls.some((u) => u.includes('titles=%E4%B8%B0%E5%B7%9D%E7%A5%A5%E5%AD%90')));
});

test('模糊匹配：维基百科精确条目缺失时用搜索候选补全英文译名', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-wiki-fuzzy-'));
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    const parsed = new URL(u);
    if (u.startsWith('https://moegirl.test/api.php')) {
      if (parsed.searchParams.get('list') === 'search') return makeRes({ jsonBody: { query: { search: [] } } });
      return makeRes({ jsonBody: { query: { pages: [{ title: '露比', missing: true }] } } });
    }
    if (u.startsWith('https://wiki.test/w/api.php')) {
      if (parsed.searchParams.get('list') === 'search') {
        assert.equal(parsed.searchParams.get('srsearch'), '露比');
        return makeRes({
          textBody: JSON.stringify({ query: { search: [{ title: '星野露比', snippet: '露比是作品主角。' }] } }),
        });
      }
      const titles = parsed.searchParams.get('titles');
      if (titles === '露比') {
        return makeRes({ textBody: JSON.stringify({ query: { pages: [{ title: '露比', missing: true }] } }) });
      }
      if (titles === '星野露比') {
        return makeRes({
          textBody: JSON.stringify({
            query: {
              pages: [
                {
                  pageid: 200,
                  title: '星野露比',
                  langlinks: [{ lang: 'en', title: 'Ruby Hoshino' }],
                  extract: '星野露比是漫画《我推的孩子》的角色。',
                },
              ],
            },
          }),
        });
      }
      throw new Error(`unexpected wiki titles=${titles}`);
    }
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
  });
  const resolved = await fetcher.resolveKeywordForWallhaven('露比');
  assert.equal(resolved.kbResolved, true);
  assert.deepEqual(resolved.wallQueries, ['ruby hoshino']);
  assert.ok(calls.some((u) => u.includes('list=search') && u.includes('srsearch=%E9%9C%B2%E6%AF%94')));
  assert.ok(calls.some((u) => u.includes('titles=%E6%98%9F%E9%87%8E%E9%9C%B2%E6%AF%94')));
});

test('泛二次元萌宅取向：识别泛词与显式 IP，泛词直接映射萌宅方案不触发在线译名', async () => {
  assert.equal(isGenericMoeAnimeKeyword('二次元'), true);
  assert.equal(isGenericMoeAnimeKeyword('二次元 高清'), true);
  assert.equal(isGenericMoeAnimeKeyword('动漫壁纸'), true);
  assert.equal(isGenericMoeAnimeKeyword('二次元 萌系 美少女 插画'), true);
  assert.equal(isGenericMoeAnimeKeyword('萌宅系列'), true);
  assert.equal(isGenericMoeAnimeKeyword('二次元头像'), true);
  assert.equal(isGenericMoeAnimeKeyword('anime wallpaper'), true);
  assert.equal(isGenericMoeAnimeKeyword('二次元 海贼王'), false);
  assert.equal(isGenericMoeAnimeKeyword('海贼王'), false);
  assert.equal(isGenericMoeAnimeKeyword('二次元 猫娘'), false);
  assert.equal(isGenericMoeAnimeKeyword('二次元 coser'), false);
  assert.equal(isGenericMoeAnimeKeyword('芙宁娜'), false);

  assert.equal(isMainstreamShonenCandidate({ title: '海贼王 路飞 壁纸' }), true);
  assert.equal(isMainstreamShonenCandidate({ title: '作品', tags: ['ONE PIECE', '海贼王'] }), true);
  assert.equal(isMainstreamShonenCandidate({ title: 'オリジナル', tags: ['ワンピース'] }), true);
  assert.equal(isMainstreamShonenCandidate({ title: 'original anime girl', tags: ['original characters'] }), false);

  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-moe-resolve-'));
  let fetched = 0;
  const fetcher = new WallpaperFetcher({
    fetchImpl: async (url) => {
      fetched += 1;
      throw new Error(`泛二次元词不应触发在线查询：${url}`);
    },
    outDir,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    pixivAjaxBaseUrl: 'https://pixiv.test/ajax',
  });
  const resolved = await fetcher.resolveKeywordForWallhaven('二次元');
  assert.equal(resolved.moeFocused, true);
  assert.deepEqual(resolved.wallQueries, ['original anime girl', 'vtuber', 'cute anime girl', 'kawaii anime girl']);
  assert.equal(resolved.primaryKeyword, '二次元 萌系 美少女 插画');
  assert.equal(fetched, 0);
});

test('/图图 二次元：优先请求萌宅原创美少女查询并命中，不再使用泛 anime 标签', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-moe-flow-'));
  const calls = [];
  const wallQueries = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    const parsed = new URL(u);
    if (u.startsWith('https://wallhaven.test/api')) {
      const q = parsed.searchParams.get('q');
      wallQueries.push(q);
      if (q === 'original anime girl') {
        return makeRes({
          jsonBody: makeWallJson([
            {
              id: 'moe1',
              url: 'https://wallhaven.cc/w/moe1',
              purity: 'sfw',
              dimension_x: 2560,
              dimension_y: 1440,
              file_size: 600000,
              path: 'https://img.test/moe-original.png',
            },
          ]),
        });
      }
      return makeRes({ jsonBody: { data: [] } });
    }
    if (u === 'https://img.test/moe-original.png') return makeRes({ buffer: pngBuffer(2560, 1440, 7) });
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
    pixivAjaxBaseUrl: 'https://pixiv.test/ajax',
  });
  const result = await fetcher.findImage('二次元');
  assert.equal(result.found, true);
  assert.equal(result.source, 'wallhaven');
  assert.equal(result.imageUrl, 'https://img.test/moe-original.png');
  assert.deepEqual(wallQueries, ['original anime girl']);
  assert.equal(calls.some((u) => /moegirl|wiki|pixiv|baidu|bing/i.test(u)), false);
});

test('泛二次元萌宅取向：混入的少年漫角色候选被过滤，继续选择萌宅作品', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-moe-filter-'));
  const calls = [];
  const pixivWords = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    const parsed = new URL(u);
    if (u.startsWith('https://wallhaven.test/api')) return makeRes({ jsonBody: { data: [] } });
    if (u.startsWith('https://pixiv.test/ajax/search/artworks/')) {
      const word = parsed.searchParams.get('word');
      const page = parsed.searchParams.get('p');
      pixivWords.push(`${word}:${page}`);
      if (word === '美少女' && page === '1') {
        return makeRes({
          jsonBody: {
            error: false,
            body: {
              illustManga: {
                data: [
                  { id: '9001', userId: '1', userName: '绘师A', xRestrict: 0, width: 2400, height: 3200 },
                  { id: '9002', userId: '2', userName: '绘师B', xRestrict: 0, width: 2400, height: 3200 },
                ],
              },
            },
          },
        });
      }
      return makeRes({ jsonBody: { error: false, body: { illustManga: { data: [] } } } });
    }
    if (u.startsWith('https://pixiv.test/ajax/illust/9001')) {
      return makeRes({
        jsonBody: {
          body: {
            illustId: '9001',
            illustTitle: 'ルフィとナミ',
            xRestrict: 0,
            restrict: 0,
            illustType: 0,
            sl: 2,
            width: 2400,
            height: 3200,
            tags: { tags: [{ tag: 'ONE PIECE' }, { tag: '海贼王' }] },
            description: '',
            urls: { original: 'https://i.pximg.test/9001.jpg' },
          },
        },
      });
    }
    if (u.startsWith('https://pixiv.test/ajax/illust/9002')) {
      return makeRes({
        jsonBody: {
          body: {
            illustId: '9002',
            illustTitle: 'オリジナル 萌え少女',
            xRestrict: 0,
            restrict: 0,
            illustType: 0,
            sl: 2,
            width: 2400,
            height: 3200,
            tags: { tags: [{ tag: 'オリジナル' }, { tag: 'kawaii' }] },
            description: '',
            urls: { original: 'https://i.pximg.test/9002.jpg' },
          },
        },
      });
    }
    if (u === 'https://i.pximg.test/9002.jpg') return makeRes({ buffer: pngBuffer(2400, 3200, 9) });
    if (u === 'https://i.pximg.test/9001.jpg') throw new Error('少年漫候选应先被过滤，不应下载');
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
    pixivAjaxBaseUrl: 'https://pixiv.test/ajax',
    pixivWorksPageUrl: 'https://pixiv.test/artworks',
  });
  const result = await fetcher.findImage('二次元');
  assert.equal(result.found, true);
  assert.equal(result.source, 'pixiv');
  assert.equal(result.imageUrl, 'https://i.pximg.test/9002.jpg');
  assert.ok(pixivWords.includes('美少女:1'));
  assert.ok(pixivWords.some((w) => w.startsWith('萌系:')));
  assert.ok(pixivWords.some((w) => w.startsWith('kawaii:')));
  assert.equal(calls.some((u) => u.includes('9001.jpg')), false);
  assert.equal(calls.some((u) => /moegirl|wiki|baidu|bing/i.test(u)), false);
});

test('显式 IP：搜索海贼王保留 One Piece 精确检索，不走萌宅泛词分支', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-explicit-ip-'));
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.startsWith('https://moegirl.test/api.php')) {
      return makeRes({
        jsonBody: {
          query: {
            pages: [
              {
                pageid: 1,
                title: '海贼王',
                extract: '《海贼王》（英语：One Piece）是日本漫画家尾田荣一郎创作的漫画。',
              },
            ],
          },
        },
      });
    }
    if (u.startsWith('https://moegirl.test/')) return makeRes({ textBody: '<div></div>' });
    if (u.startsWith('https://wiki.test/w/api.php')) {
      return makeRes({ textBody: JSON.stringify({ query: { pages: [{ title: '海贼王', missing: true }], search: [] } }) });
    }
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    moegirlBaseUrl: 'https://moegirl.test',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
  });
  const resolved = await fetcher.resolveKeywordForWallhaven('海贼王');
  assert.ok(!resolved.moeFocused);
  assert.equal(resolved.wallQueries[0], 'one piece');
});

test('二次元角色：Wallhaven 无结果时优先走 Pixiv 标签搜索再回退百度', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-pixiv-tag-'));
  const calls = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    const parsed = new URL(u);
    if (u.startsWith('https://moegirl.test/api.php')) {
      const titles = parsed.searchParams.get('titles');
      if (titles === '芙宁娜') {
        return makeRes({
          jsonBody: {
            query: {
              pages: [
                {
                  pageid: 1,
                  title: '芙宁娜',
                  extract: '芙宁娜（英语：Furina）是《原神》中的角色。',
                },
              ],
            },
          },
        });
      }
      return makeRes({ jsonBody: { query: { pages: [{ title: titles || '', missing: true }], search: [] } } });
    }
    if (u.startsWith('https://wiki.test/w/api.php')) {
      return makeRes({ textBody: JSON.stringify({ query: { pages: [{ title: '芙宁娜', missing: true }], search: [] } }) });
    }
    if (u.startsWith('https://wallhaven.test/api')) return makeRes({ jsonBody: { data: [] } });
    if (u.startsWith('https://pixiv.test/ajax/search/artworks/')) {
      const word = parsed.searchParams.get('word');
      if (word === '芙宁娜') return makeRes({ jsonBody: { error: false, body: { illustManga: { data: [] } } } });
      if (word === 'furina') {
        return makeRes({
          jsonBody: {
            error: false,
            body: {
              illustManga: {
                data: [{ id: '7001', userId: '42', userName: '绘师', xRestrict: 0, width: 2400, height: 3200 }],
              },
            },
          },
        });
      }
      return makeRes({ jsonBody: { error: false, body: { illustManga: { data: [] } } } });
    }
    if (u.startsWith('https://pixiv.test/ajax/illust/7001')) {
      return makeRes({
        jsonBody: {
          body: {
            illustId: '7001',
            illustTitle: 'Furina',
            xRestrict: 0,
            restrict: 0,
            illustType: 0,
            sl: 2,
            width: 2400,
            height: 3200,
            tags: { tags: [{ tag: 'Furina' }, { tag: '原神' }] },
            description: '',
            urls: { original: 'https://i.pximg.test/7001.jpg' },
          },
        },
      });
    }
    if (u === 'https://i.pximg.test/7001.jpg') return makeRes({ buffer: pngBuffer(2400, 3200, 1) });
    if (u.startsWith('https://baidu.test/') || u.startsWith('https://bing.test/')) {
      throw new Error(`Pixiv 命中后不应再回退通用图片源：${u}`);
    }
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
    pixivAjaxBaseUrl: 'https://pixiv.test/ajax',
    pixivWorksPageUrl: 'https://pixiv.test/artworks',
  });
  const result = await fetcher.findImage('芙宁娜');
  assert.equal(result.found, true);
  assert.equal(result.source, 'pixiv');
  assert.equal(result.sourceLabel, 'Pixiv 搜索');
  assert.equal(result.pageUrl, 'https://pixiv.test/artworks/7001');
  assert.equal(result.imageUrl, 'https://i.pximg.test/7001.jpg');
  assert.ok(calls.some((u) => u.includes('/ajax/search/artworks/') && u.includes('word=furina')));
  assert.equal(calls.some((u) => u.startsWith('https://baidu.test/')), false);
});

test('/图图 日系 Galgame 制作社：夜羊社/やひつじしゃ/八月社 优先走日文品牌标签 Pixiv，不再误搜 Wallhaven/百度', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-galgame-brand-'));
  const calls = [];
  const pixivWords = [];
  let offlineLookupCalls = 0;
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    const parsed = new URL(u);
    if (
      u.startsWith('https://moegirl.test') ||
      u.startsWith('https://wiki.test') ||
      u.startsWith('https://wallhaven.test') ||
      u.startsWith('https://baidu.test') ||
      u.startsWith('https://bing.test') ||
      u.startsWith('https://websearch.test')
    ) {
      offlineLookupCalls += 1;
      throw new Error(`Galgame 制作社不应触发该查询：${u}`);
    }
    if (u.startsWith('https://pixiv.test/ajax/search/artworks/')) {
      const word = parsed.searchParams.get('word');
      pixivWords.push(word);
      if (word === '夜のひつじ' || word === '夜羊社') {
        return makeRes({
          jsonBody: {
            error: false,
            body: {
              illustManga: {
                data: [{ id: '8801', userId: '11', userName: '绘师', xRestrict: 0, width: 2400, height: 3400 }],
              },
            },
          },
        });
      }
      return makeRes({ jsonBody: { error: false, body: { illustManga: { data: [] } } } });
    }
    if (u.startsWith('https://pixiv.test/ajax/illust/8801')) {
      return makeRes({
        jsonBody: {
          body: {
            illustId: '8801',
            illustTitle: '夜のひつじ 作品',
            xRestrict: 0,
            restrict: 0,
            illustType: 0,
            sl: 2,
            width: 2400,
            height: 3400,
            tags: { tags: [{ tag: '夜のひつじ' }, { tag: '夜羊社' }] },
            description: '',
            urls: { original: 'https://i.pximg.test/8801.jpg' },
          },
        },
      });
    }
    if (u === 'https://i.pximg.test/8801.jpg') return makeRes({ buffer: pngBuffer(2400, 3400, 13) });
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
    webSearchUrl: 'https://websearch.test/search',
    pixivAjaxBaseUrl: 'https://pixiv.test/ajax',
    pixivWorksPageUrl: 'https://pixiv.test/artworks',
  });

  const resolved = await fetcher.resolveKeywordForWallhaven('夜羊社');
  assert.equal(resolved.brandFocused, true);
  assert.deepEqual(resolved.wallQueries, []);
  assert.equal(resolved.primaryKeyword, '夜のひつじ');
  assert.equal(resolved.searchTerms[0], '夜のひつじ');
  assert.ok(resolved.searchTerms.includes('夜羊社'));
  assert.ok(resolved.extraVariants.includes('夜羊社'));
  assert.equal(resolved.acgEvidence, true);

  // 常见误读「やひつじしゃ」也映射到 夜のひつじ，避免百度按错误假名搜出无关图
  const typo = await fetcher.resolveKeywordForWallhaven('やひつじしゃ');
  assert.equal(typo.brandFocused, true);
  assert.equal(typo.primaryKeyword, '夜のひつじ');
  assert.equal(typo.searchTerms[0], '夜のひつじ');

  // 八月社 → 日文正式品牌名 オーガスト / AUGUST，不查 Wallhaven 的月份词 august
  const august = await fetcher.resolveKeywordForWallhaven('八月社');
  assert.equal(august.brandFocused, true);
  assert.deepEqual(august.wallQueries, []);
  assert.equal(august.primaryKeyword, 'オーガスト');
  assert.equal(august.searchTerms[0], 'オーガスト');
  assert.ok(august.searchTerms.includes('AUGUST'));
  assert.ok(august.extraVariants.includes('八月社'));

  const result = await fetcher.findImage('夜羊社');
  assert.equal(result.found, true);
  assert.equal(result.source, 'pixiv');
  assert.equal(result.imageUrl, 'https://i.pximg.test/8801.jpg');
  assert.equal(result.width, 2400);
  assert.equal(pixivWords[0], '夜のひつじ');
  assert.equal(calls.some((u) => u.includes('/user/')), false);
  assert.equal(offlineLookupCalls, 0);
});

test('日文二次元识别：未收录日文词通过百科提取日文原生名（不以拉丁译名为前提）并走 Pixiv 标签', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-jp-native-'));
  const calls = [];
  const pixivWords = [];
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    const parsed = new URL(u);
    if (u.startsWith('https://moegirl.test/api.php')) {
      return makeRes({
        jsonBody: {
          query: {
            pages: [
              {
                pageid: 1,
                title: '某日文新作',
                extract: '某日文新作（日文：アマカノ）是日本Galgame作品，属于美少女游戏。',
              },
            ],
          },
        },
      });
    }
    if (u.startsWith('https://moegirl.test/')) return makeRes({ textBody: '<div></div>' });
    if (u.startsWith('https://wiki.test/w/api.php')) {
      return makeRes({ textBody: JSON.stringify({ query: { pages: [{ title: '某日文新作', missing: true }], search: [] } }) });
    }
    if (u.startsWith('https://pixiv.test/ajax/search/artworks/')) {
      const word = parsed.searchParams.get('word');
      pixivWords.push(word);
      if (word === 'アマカノ') {
        return makeRes({
          jsonBody: {
            error: false,
            body: {
              illustManga: {
                data: [{ id: '9901', userId: '22', userName: '绘师', xRestrict: 0, width: 1920, height: 1080 }],
              },
            },
          },
        });
      }
      return makeRes({ jsonBody: { error: false, body: { illustManga: { data: [] } } } });
    }
    if (u.startsWith('https://pixiv.test/ajax/illust/9901')) {
      return makeRes({
        jsonBody: {
          body: {
            illustId: '9901',
            illustTitle: 'アマカノ 作品',
            xRestrict: 0,
            restrict: 0,
            illustType: 0,
            sl: 2,
            width: 1920,
            height: 1080,
            tags: { tags: [{ tag: 'アマカノ' }] },
            description: '',
            urls: { original: 'https://i.pximg.test/9901.png' },
          },
        },
      });
    }
    if (u === 'https://i.pximg.test/9901.png') return makeRes({ buffer: pngBuffer(1920, 1080, 14) });
    if (u.startsWith('https://wallhaven.test') || u.startsWith('https://baidu.test') || u.startsWith('https://bing.test')) {
      throw new Error(`日文原生名解析后应优先 Pixiv 标签，不应回退通用源：${u}`);
    }
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    moegirlApiUrl: 'https://moegirl.test/api.php',
    moegirlBaseUrl: 'https://moegirl.test',
    wikipediaApiUrl: 'https://wiki.test/w/api.php',
    wallhavenApiUrl: 'https://wallhaven.test/api',
    baiduImagesUrl: 'https://baidu.test/acjson',
    bingImagesUrl: 'https://bing.test/images',
    pixivAjaxBaseUrl: 'https://pixiv.test/ajax',
    pixivWorksPageUrl: 'https://pixiv.test/artworks',
  });
  const resolved = await fetcher.resolveKeywordForWallhaven('某日文新作');
  assert.equal(resolved.acgEvidence, true);
  assert.equal(resolved.nativeResolved, true);
  assert.deepEqual(resolved.wallQueries, []);
  assert.ok(resolved.extraVariants.includes('アマカノ'));
  assert.equal(resolved.primaryKeyword, 'アマカノ');
  assert.ok(resolved.searchTerms.includes('アマカノ'));

  const result = await fetcher.findImage('某日文新作');
  assert.equal(result.found, true);
  assert.equal(result.source, 'pixiv');
  assert.equal(result.imageUrl, 'https://i.pximg.test/9901.png');
  assert.ok(pixivWords.includes('アマカノ'));
  assert.equal(calls.some((u) => /wallhaven|baidu|bing|websearch/i.test(u)), false);
});
