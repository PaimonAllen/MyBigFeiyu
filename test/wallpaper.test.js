import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WallpaperFetcher, detectImageInfo } from '../src/wallpaper.js';

function pngBuffer(width, height) {
  const b = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

function jpegBuffer(width, height) {
  const b = Buffer.alloc(24);
  b[0] = 0xff;
  b[1] = 0xd8;
  b[2] = 0xff;
  b[3] = 0xc0;
  b.writeUInt16BE(17, 4);
  b[6] = 8;
  b.writeUInt16BE(height, 7);
  b.writeUInt16BE(width, 9);
  return b;
}

function makeRes({
  ok = true,
  status = 200,
  jsonBody = null,
  textBody = '',
  buffer = Buffer.alloc(0),
} = {}) {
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
  webp.writeUIntLE(2559, 24, 3); // width - 1
  webp.writeUIntLE(1439, 27, 3); // height - 1
  assert.deepEqual(detectImageInfo(webp), { format: 'webp', width: 2560, height: 1440 });

  assert.equal(detectImageInfo(Buffer.from('<html>not an image</html>')), null);
  assert.equal(detectImageInfo(Buffer.alloc(0)), null);
  assert.equal(detectImageInfo('not buffer'), null);
});

test('WallpaperFetcher：Wallhaven 优先，自动去掉 4K/高清/壁纸等修饰词重试，过滤低清与 NSFW', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-'));
  const calls = [];
  let searchCalls = 0;
  const wallJson = {
    data: [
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
        path: 'https://img.test/big1.png',
      },
    ],
  };
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://wallhaven.test/api')) {
      searchCalls += 1;
      const q = new URL(u).searchParams.get('q');
      if (q === '星空 4K') return makeRes({ jsonBody: { data: [] } });
      return makeRes({ jsonBody: wallJson });
    }
    if (u === 'https://img.test/big1.png') return makeRes({ buffer: pngBuffer(3840, 2160) });
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    random: () => 0,
    wallhavenApiUrl: 'https://wallhaven.test/api',
  });
  const result = await fetcher.findImage('星空 4K');
  assert.equal(result.found, true);
  assert.equal(result.source, 'wallhaven');
  assert.equal(result.sourceLabel, 'Wallhaven');
  assert.equal(result.format, 'png');
  assert.equal(result.width, 3840);
  assert.equal(result.height, 2160);
  assert.equal(result.pageUrl, 'https://wallhaven.cc/w/big1');
  assert.equal(result.keyword, '星空 4K');
  assert.ok(result.path.startsWith(outDir));
  assert.ok(fs.existsSync(result.path));
  assert.deepEqual(detectImageInfo(fs.readFileSync(result.path)), { format: 'png', width: 3840, height: 2160 });

  // 第一次 q=星空 4K 无结果，清洗修饰词后 q=星空 再查一次；过滤 1280x720 与 nsfw
  const apiUrls = calls.filter((u) => u.startsWith('https://wallhaven.test/api')).map((u) => new URL(u));
  assert.equal(apiUrls.length, 2);
  assert.equal(apiUrls[0].searchParams.get('q'), '星空 4K');
  assert.equal(apiUrls[1].searchParams.get('q'), '星空');
  for (const u of apiUrls) {
    assert.equal(u.searchParams.get('purity'), '100');
    assert.equal(u.searchParams.get('atleast'), '1920x1080');
    assert.equal(u.searchParams.get('categories'), '111');
  }
  assert.equal(calls.includes('https://img.test/small.png'), false);
  assert.equal(calls.includes('https://img.test/nsfw.png'), false);

  // 5 分钟内同关键词搜索命中缓存，不重复请求 Wallhaven
  const beforeSearch = searchCalls;
  const again = await fetcher.findImage('星空 4K');
  assert.equal(again.found, true);
  assert.equal(searchCalls, beforeSearch);
});

test('WallpaperFetcher：Wallhaven 无结果时回退必应图片搜索，跳过低分辨率候选', async () => {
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
    if (u.startsWith('https://wallhaven.test/api')) return makeRes({ jsonBody: { data: [] } });
    if (u.startsWith('https://baidu.test/acjson')) return makeRes({ jsonBody: { data: [] } });
    if (u.startsWith('https://bing.test/images')) return makeRes({ textBody: html });
    if (u === 'https://img.test/small.jpg') return makeRes({ buffer: jpegBuffer(800, 600) });
    if (u === 'https://img.test/big.jpg') return makeRes({ buffer: jpegBuffer(3840, 2160) });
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
  assert.equal(result.sourceLabel, '必应图片搜索');
  assert.equal(result.format, 'jpg');
  assert.equal(result.width, 3840);
  assert.equal(result.height, 2160);
  assert.equal(result.pageUrl, 'https://page.test/big');
  // 先下到小图（被分辨率校验拒绝），再下大图成功
  assert.ok(calls.includes('https://img.test/small.jpg'));
  assert.ok(calls.includes('https://img.test/big.jpg'));
  const bingCall = calls.find((u) => u.startsWith('https://bing.test/images'));
  const bingUrl = new URL(bingCall);
  assert.match(bingUrl.searchParams.get('q'), /冷门关键词/);
  assert.equal(bingUrl.searchParams.get('adlt'), 'strict');
  assert.ok(fs.existsSync(result.path));
  assert.deepEqual(detectImageInfo(fs.readFileSync(result.path)), { format: 'jpg', width: 3840, height: 2160 });
});

test('WallpaperFetcher：Wallhaven 无结果时回退百度图片（按元数据预筛高分辨率并下载原图）', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-baidu-'));
  const calls = [];
  const baiduJson = {
    data: [
      {
        width: 1280,
        height: 720,
        fromPageTitleEnc: '低清图',
        replaceUrl: [{ ObjURL: 'https://img.test/baidu-small.jpg', FromURL: 'https://page.test/bs' }],
      },
      {},
      {
        width: 2560,
        height: 1440,
        fromPageTitleEnc: '超帅赛博朋克壁纸',
        replaceUrl: [{ ObjURL: 'https://img.test/baidu-big.png', FromURL: 'https://page.test/bb' }],
      },
    ],
  };
  const fetchImpl = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://wallhaven.test/api')) return makeRes({ jsonBody: { data: [] } });
    if (u.startsWith('https://baidu.test/acjson')) return makeRes({ jsonBody: baiduJson });
    if (u === 'https://img.test/baidu-big.png') return makeRes({ buffer: pngBuffer(2560, 1440) });
    if (u.startsWith('https://bing.test/images')) throw new Error('不应回退到必应');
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
  assert.equal(result.format, 'png');
  assert.ok(calls.includes('https://img.test/baidu-big.png'));
  // 低清元数据候选被提前过滤，不会下载
  assert.equal(calls.includes('https://img.test/baidu-small.jpg'), false);
  const baiduCall = calls.find((u) => u.startsWith('https://baidu.test/acjson'));
  assert.match(new URL(baiduCall).searchParams.get('word'), /赛博朋克/);
  assert.ok(fs.existsSync(result.path));
});

test('WallpaperFetcher：无结果返回 not_found；全部搜索失败抛出错误', async () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-tutu-none-'));
  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes('wallhaven')) return makeRes({ jsonBody: { data: [] } });
    if (u.includes('baidu')) return makeRes({ jsonBody: { data: [] } });
    if (u.includes('bing')) return makeRes({ textBody: '<html>no results</html>' });
    throw new Error(`unexpected ${u}`);
  };
  const fetcher = new WallpaperFetcher({
    fetchImpl,
    outDir,
    wallhavenApiUrl: 'https://wallhaven.test/api',
    bingImagesUrl: 'https://bing.test/images',
    baiduImagesUrl: 'https://baidu.test/acjson',
  });
  const none = await fetcher.findImage('完全没有图的词zzz');
  assert.equal(none.found, false);
  assert.equal(none.reason, 'not_found');
  assert.equal((await fetcher.findImage('   ')).reason, 'empty');

  const bad = new WallpaperFetcher({
    fetchImpl: async () => makeRes({ ok: false, status: 503 }),
    outDir,
    wallhavenApiUrl: 'https://wallhaven.test/api',
    bingImagesUrl: 'https://bing.test/images',
    baiduImagesUrl: 'https://baidu.test/acjson',
  });
  await assert.rejects(() => bad.findImage('星空'), /HTTP 503/);
});
