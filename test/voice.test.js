import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  VoiceError,
  VoiceService,
  chooseClipStart,
  cleanBilibiliTitle,
  parseBilibiliDuration,
  rankBilibiliCandidates,
  voiceCacheKey,
} from '../src/voice.js';

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function audioResponse(bytes = 'fake-audio-data') {
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: { 'content-length': String(Buffer.byteLength(bytes)) },
  });
}

function makeService(overrides = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-voice-'));
  const dummy = (name) => {
    const file = path.join(tmp, name);
    fs.writeFileSync(file, 'x');
    return file;
  };
  const service = new VoiceService({
    outDir: path.join(tmp, 'voice-out'),
    pythonPath: dummy('python.exe'),
    workerScript: dummy('sing_worker.py'),
    modelPath: dummy('FeiyuVoice-RVC-v2.pth'),
    indexPath: dummy('FeiyuVoice-RVC-v1.index'),
    maxSeconds: 45,
    timeoutMs: 30_000,
    now: () => Date.parse('2026-12-23T08:00:00.000Z'),
    ...overrides,
  });
  return { service, tmp };
}

test('parseBilibiliDuration 支持数字与 mm:ss / hh:mm:ss', () => {
  assert.equal(parseBilibiliDuration(263), 263);
  assert.equal(parseBilibiliDuration('4:23'), 263);
  assert.equal(parseBilibiliDuration('1:02:03'), 3723);
  assert.equal(parseBilibiliDuration('bad'), 0);
  assert.equal(parseBilibiliDuration(''), 0);
});

test('cleanBilibiliTitle 清理高亮标签与实体', () => {
  assert.equal(
    cleanBilibiliTitle('<em class="keyword">雨爱</em> &amp; &#39;hi&#39; &nbsp; 杨丞琳'),
    "雨爱 & 'hi' 杨丞琳",
  );
});

test('rankBilibiliCandidates 优先原曲高音质完整版，翻唱/伴奏/片段排后', () => {
  const query = '雨爱 杨丞琳';
  const results = [
    {
      type: 'video',
      bvid: 'BV1cover',
      title: '<em class="keyword">雨爱</em> AI翻唱 大鲸鱼版',
      author: 'up1',
      duration: '4:20',
      play: 9999999,
    },
    {
      type: 'video',
      bvid: 'BV1accompaniment',
      title: '<em class="keyword">雨爱</em> 伴奏 纯音乐',
      author: 'up2',
      duration: '4:20',
      play: 9999999,
    },
    {
      type: 'video',
      bvid: 'BV1clip',
      title: '<em class="keyword">雨爱</em> 高潮片段',
      author: 'up3',
      duration: '0:35',
      play: 9999999,
    },
    {
      type: 'video',
      bvid: 'BV1original',
      title: '<em class="keyword">雨爱</em> 杨丞琳 无损 Hi-Res',
      author: 'music',
      duration: '4:23',
      play: 1000000,
    },
    {
      type: 'video',
      bvid: 'BV1short',
      title: '雨爱 杨丞琳 15秒试听',
      author: 'music',
      duration: '0:15',
      play: 500,
    },
    { type: 'video', bvid: 'not-a-bv', title: '雨爱', duration: '4:00', play: 1 },
  ];
  const ranked = rankBilibiliCandidates(results, query, 5);
  assert.equal(ranked[0].bvid, 'BV1original');
  assert.equal(ranked[0].blocked, false);
  assert.equal(ranked[0].title, '雨爱 杨丞琳 无损 Hi-Res');
  assert.ok(ranked.find((item) => item.bvid === 'BV1short') === undefined, '低于 30 秒应过滤');
  assert.ok(ranked.find((item) => item.bvid === 'not-a-bv') === undefined, '非法 bvid 应过滤');
  // 没有干净结果时，被标记的候选仍然兜底排在后面
  const fallbackOnly = rankBilibiliCandidates(
    [
      {
        type: 'video',
        bvid: 'BV1only',
        title: '雨爱 翻唱版',
        author: 'up',
        duration: '4:20',
        play: 50000,
      },
    ],
    query,
  );
  assert.equal(fallbackOnly.length, 1);
  assert.equal(fallbackOnly[0].blocked, true);
});

test('chooseClipStart 从约 20% 处截取候选窗口并夹在歌曲范围内', () => {
  assert.equal(chooseClipStart(263, 55), 53);
  assert.equal(chooseClipStart(140, 55), 28);
  assert.equal(chooseClipStart(50, 55), 0);
  assert.equal(chooseClipStart(0, 55), 0);
});

test('voiceCacheKey 对空白与大小写稳定，随版本/时长变化', () => {
  assert.equal(voiceCacheKey('  雨爱   杨丞琳 '), voiceCacheKey('雨爱 杨丞琳'));
  assert.equal(voiceCacheKey('Love Story'), voiceCacheKey('love   story'));
  assert.notEqual(voiceCacheKey('雨爱', 45), voiceCacheKey('雨爱', 30));
  assert.notEqual(voiceCacheKey('雨爱', 45, 'v1'), voiceCacheKey('雨爱', 45, 'v2'));
});

test('VoiceService.searchBilibili 使用指纹 Cookie + WBI 签名搜索', async () => {
  const calls = [];
  const mixinSrc = '7cd084941338484aae1ad9425b84077c4932caff0ff746eab6f01bf08b70ac45';
  const expectedMixin = [
    46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12,
    38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62,
    11, 36, 20, 34, 44, 52,
  ]
    .map((index) => mixinSrc[index])
    .join('')
    .slice(0, 32);
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers });
    if (String(url).includes('/x/frontend/finger/spi')) {
      return jsonResponse({ code: 0, data: { b_3: 'B3-COOKIE', b_4: 'B4-COOKIE' } });
    }
    if (String(url) === 'https://www.bilibili.com/') {
      return new Response('<html></html>', {
        status: 200,
        headers: { 'set-cookie': 'b_nut=12345; path=/; Max-Age=999' },
      });
    }
    if (String(url).includes('/x/web-interface/nav')) {
      return jsonResponse({
        code: -101,
        data: {
          wbi_img: {
            img_url: 'https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png',
            sub_url: 'https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png',
          },
        },
      });
    }
    if (String(url).includes('/x/web-interface/wbi/search/type')) {
      return jsonResponse({
        code: 0,
        data: {
          result: [
            {
              type: 'video',
              bvid: 'BV118411B7XU',
              title: '杨丞琳《雨爱》',
              author: 'JLRS-LeoFM',
              duration: '4:23',
              play: 19517110,
            },
          ],
        },
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  const { service } = makeService({ fetchImpl });
  const results = await service.searchBilibili('雨爱 杨丞琳');
  assert.equal(results.length, 1);
  assert.equal(results[0].bvid, 'BV118411B7XU');
  const navCall = calls.find((call) => call.url.includes('/x/web-interface/nav'));
  assert.match(navCall.headers.Cookie, /buvid3=B3-COOKIE/);
  assert.match(navCall.headers.Cookie, /buvid4=B4-COOKIE/);
  const searchCall = calls.find((call) => call.url.includes('/wbi/search/type'));
  assert.match(searchCall.url, /w_rid=[0-9a-f]{32}/);
  assert.match(searchCall.url, /keyword=%E9%9B%A8%E7%88%B1%20%E6%9D%A8%E4%B8%9E%E7%90%B3/);
  assert.match(searchCall.headers.Cookie, /buvid3=B3-COOKIE/);
  assert.ok(expectedMixin.length === 32);

  // 第二次搜索复用会话缓存，不再请求 spi/nav/home
  await service.searchBilibili('雨爱');
  assert.equal(calls.filter((call) => call.url.includes('/x/frontend/finger/spi')).length, 1);
});

test('VoiceService.sing 搜索→下载→换声→SILK 缓存，重复点歌直接命中缓存', async () => {
  let playurlCalls = 0;
  let workerCalls = 0;
  let prepareCalls = 0;
  let encodeCalls = 0;
  const fetchImpl = async (url) => {
    const href = String(url);
    if (href.includes('/x/web-interface/view')) {
      return jsonResponse({
        code: 0,
        data: {
          bvid: 'BV1test',
          cid: 123456,
          title: '<em class="keyword">雨爱</em> 杨丞琳 无损',
          duration: 263,
          owner: { name: '音乐小铁匠' },
        },
      });
    }
    if (href.includes('/x/player/playurl')) {
      playurlCalls += 1;
      assert.match(href, /bvid=BV1test/);
      assert.match(href, /cid=123456/);
      return jsonResponse({
        code: 0,
        data: {
          dash: {
            audio: [
              { bandwidth: 64000, baseUrl: 'https://cdn.example/low.m4s' },
              { bandwidth: 192000, baseUrl: 'https://cdn.example/high.m4s' },
            ],
          },
        },
      });
    }
    if (href === 'https://cdn.example/high.m4s') return audioResponse('best-quality-audio-bytes');
    throw new Error(`unexpected fetch ${url}`);
  };
  const { service } = makeService({ fetchImpl });
  service.searchBilibili = async () => [
    {
      type: 'video',
      bvid: 'BV1test',
      title: '雨爱 杨丞琳 无损',
      author: '音乐小铁匠',
      duration: '4:23',
      play: 123456,
    },
  ];
  service.prepareAudio = async (sourcePath, outputWav) => {
    prepareCalls += 1;
    assert.ok(fs.existsSync(sourcePath));
    fs.writeFileSync(outputWav, Buffer.alloc(2048, 1));
  };
  service.runPythonJob = async (job) => {
    workerCalls += 1;
    assert.equal(job.maxSeconds, 45);
    fs.writeFileSync(job.outputPath, Buffer.alloc(2048, 2));
    return {
      id: 'stub',
      ok: true,
      durationSec: 44.98,
      vocalStartSec: 3.5,
      timings: { rvcSec: 1 },
    };
  };
  service.encodeSilkFromWav = async (_wavPath, silkPath) => {
    encodeCalls += 1;
    fs.mkdirSync(path.dirname(silkPath), { recursive: true });
    fs.writeFileSync(silkPath, Buffer.alloc(1024, 7));
    return { bytes: 1024, durationSec: 44.98 };
  };

  const first = await service.sing(' 雨爱   杨丞琳 ');
  assert.equal(first.cached, false);
  assert.equal(first.bvid, 'BV1test');
  assert.equal(first.artist, '音乐小铁匠');
  assert.equal(first.title, '雨爱 杨丞琳 无损');
  assert.equal(first.durationSec, 44.98);
  assert.equal(first.clipStartSec, 53);
  assert.ok(fs.existsSync(first.path));
  assert.equal(fs.statSync(first.path).size, 1024);
  assert.equal(playurlCalls, 1);
  assert.equal(workerCalls, 1);
  assert.equal(prepareCalls, 1);
  assert.equal(encodeCalls, 1);
  const meta = JSON.parse(fs.readFileSync(first.path.replace(/\.silk$/, '.json'), 'utf8'));
  assert.equal(meta.bvid, 'BV1test');
  assert.equal(meta.query, '雨爱 杨丞琳');
  assert.equal(meta.requestedTitle, '雨爱 杨丞琳');
  assert.equal(meta.durationSec, 44.98);

  const second = await service.sing('雨爱 杨丞琳');
  assert.equal(second.cached, true);
  assert.equal(second.path, first.path);
  assert.equal(playurlCalls, 1);
  assert.equal(workerCalls, 1);
  assert.equal(prepareCalls, 1);
  assert.equal(encodeCalls, 1);
});

test('VoiceService.sing 首个候选失败时会换下一个候选', async () => {
  const attempted = [];
  const fetchImpl = async (url) => {
    const href = String(url);
    if (href.includes('/x/web-interface/view')) {
      attempted.push(href.match(/bvid=([^&]+)/)?.[1]);
      if (href.includes('BV1bad')) {
        return jsonResponse({ code: 0, data: { bvid: 'BV1bad', cid: 1, title: '坏源', duration: 200, owner: { name: 'a' } } });
      }
      return jsonResponse({ code: 0, data: { bvid: 'BV1good', cid: 2, title: '好源', duration: 200, owner: { name: 'b' } } });
    }
    if (href.includes('/x/player/playurl')) {
      if (href.includes('BV1bad')) return jsonResponse({ code: -404, message: '稿件不可见' });
      return jsonResponse({
        code: 0,
        data: { dash: { audio: [{ bandwidth: 192000, baseUrl: 'https://cdn.example/good.m4s' }] } },
      });
    }
    if (href === 'https://cdn.example/good.m4s') return audioResponse('good');
    throw new Error(`unexpected fetch ${url}`);
  };
  const { service } = makeService({ fetchImpl });
  service.searchBilibili = async () => [
    { type: 'video', bvid: 'BV1bad', title: '雨爱 原版', duration: '3:20', play: 50000, author: 'a' },
    { type: 'video', bvid: 'BV1good', title: '雨爱 无损', duration: '3:20', play: 40000, author: 'b' },
  ];
  service.prepareAudio = async (_source, outputWav) => fs.writeFileSync(outputWav, Buffer.alloc(2048));
  service.runPythonJob = async (job) => {
    fs.writeFileSync(job.outputPath, Buffer.alloc(2048));
    return { ok: true, durationSec: 30, timings: {}, vocalStartSec: 1 };
  };
  service.encodeSilkFromWav = async (_wav, silkPath) => {
    fs.mkdirSync(path.dirname(silkPath), { recursive: true });
    fs.writeFileSync(silkPath, Buffer.alloc(1024));
    return { bytes: 1024 };
  };
  const result = await service.sing('雨爱');
  assert.equal(result.bvid, 'BV1good');
  assert.deepEqual(attempted, ['BV1bad', 'BV1good']);
});

test('VoiceService.sing 无结果/环境缺失/换声失败返回明确错误码', async () => {
  const { service } = makeService();
  await assert.rejects(() => service.sing('   '), (err) => err instanceof VoiceError && err.code === 'EMPTY');

  const missing = makeService({
    pythonPath: path.join(os.tmpdir(), 'missing-voice-python.exe'),
  }).service;
  await assert.rejects(
    () => missing.sing('雨爱'),
    (err) => err instanceof VoiceError && err.code === 'VOICE_UNAVAILABLE',
  );

  service.searchBilibili = async () => [
    { type: 'video', bvid: 'BV1test', title: '雨爱 无损', duration: '4:23', play: 999, author: 'a' },
  ];
  service.getVideoInfo = async () => ({
    bvid: 'BV1test',
    cid: 1,
    title: '雨爱 无损',
    duration: 263,
    owner: 'a',
    sourceUrl: 'https://www.bilibili.com/video/BV1test/',
  });
  service.resolveAudioUrl = async () => 'https://cdn.example/a.m4s';
  service.downloadSource = async (_url, dest) => {
    fs.writeFileSync(dest, 'audio');
    return 5;
  };
  service.prepareAudio = async (_source, outputWav) => fs.writeFileSync(outputWav, Buffer.alloc(2048));
  service.runPythonJob = async () => {
    throw new VoiceError('WORKER_FAILED', 'simulated');
  };
  await assert.rejects(
    () => service.sing('雨爱'),
    (err) => err instanceof VoiceError && err.code === 'WORKER_FAILED',
  );

  const notFound = makeService().service;
  notFound.searchBilibili = async () => [];
  notFound.searchNetEase = async () => [];
  await assert.rejects(
    () => notFound.sing('不存在的歌'),
    (err) => err instanceof VoiceError && err.code === 'NOT_FOUND',
  );
});

test('VoiceService.sing 全曲模式：整首不截断、缓存与片段独立、再次点歌命中缓存', async () => {
  let playurlCalls = 0;
  let encodeCalls = 0;
  let prepareCalls = 0;
  let jobCalls = 0;
  const prepareArgs = [];
  const jobHistory = [];
  const fetchImpl = async (url) => {
    const href = String(url);
    if (href.includes('/x/web-interface/view')) {
      return jsonResponse({
        code: 0,
        data: {
          bvid: 'BV1full',
          cid: 888,
          title: '雨爱 完整版',
          duration: 263,
          owner: { name: '音乐小铁匠' },
        },
      });
    }
    if (href.includes('/x/player/playurl')) {
      playurlCalls += 1;
      return jsonResponse({
        code: 0,
        data: { dash: { audio: [{ bandwidth: 192000, baseUrl: 'https://cdn.example/full.m4s' }] } },
      });
    }
    if (href === 'https://cdn.example/full.m4s') return audioResponse('full-song-audio');
    throw new Error(`unexpected fetch ${url}`);
  };
  const { service } = makeService({ fetchImpl });
  service.searchBilibili = async () => [
    { type: 'video', bvid: 'BV1full', title: '雨爱 完整版', duration: '4:23', play: 10000, author: '音乐小铁匠' },
  ];
  service.prepareAudio = async (_source, outputWav, startSec, windowSec) => {
    prepareCalls += 1;
    prepareArgs.push({ startSec, windowSec });
    fs.writeFileSync(outputWav, Buffer.alloc(2048, 1));
  };
  service.runPythonJob = async (job) => {
    jobCalls += 1;
    jobHistory.push({ ...job });
    fs.writeFileSync(job.outputPath, Buffer.alloc(2048, 2));
    return {
      id: 'stub',
      ok: true,
      durationSec: job.full ? 261.98 : 44.98,
      vocalStartSec: 0,
      timings: { rvcSec: 10 },
    };
  };
  service.encodeSilkFromWav = async (_wavPath, silkPath) => {
    encodeCalls += 1;
    fs.mkdirSync(path.dirname(silkPath), { recursive: true });
    fs.writeFileSync(silkPath, Buffer.alloc(2048, 3));
    return { bytes: 2048, durationSec: 261.98 };
  };

  const full = await service.sing('雨爱', { full: true });
  assert.equal(full.full, true);
  assert.equal(full.durationSec, 261.98);
  assert.equal(full.clipStartSec, 0);
  assert.equal(full.cached, false);
  assert.deepEqual(prepareArgs.at(-1), { startSec: 0, windowSec: 0 });
  assert.equal(jobHistory.at(-1).full, true);
  assert.equal(jobHistory.at(-1).maxSeconds, 45);
  const fullMeta = JSON.parse(fs.readFileSync(full.path.replace(/\.silk$/, '.json'), 'utf8'));
  assert.equal(fullMeta.full, true);
  assert.equal(fullMeta.clipWindowSec, 0);
  assert.equal(fullMeta.durationSec, 261.98);

  // 同曲片段版走独立缓存键，仍按原 45 秒逻辑生成
  const clip = await service.sing('雨爱');
  assert.equal(clip.full, false);
  assert.notEqual(clip.path, full.path);
  assert.equal(clip.durationSec, 44.98);
  assert.deepEqual(prepareArgs.at(-1), { startSec: 53, windowSec: 55 });
  assert.equal(jobHistory.at(-1).full, false);
  assert.equal(jobHistory.at(-1).maxSeconds, 45);
  assert.equal(encodeCalls, 2);
  assert.equal(prepareCalls, 2);
  assert.equal(jobCalls, 2);
  assert.equal(playurlCalls, 2);

  // 全曲第二次点歌直接命中缓存，不再下载/推理
  const again = await service.sing('雨爱', { full: true });
  assert.equal(again.cached, true);
  assert.equal(again.full, true);
  assert.equal(again.path, full.path);
  assert.equal(again.durationSec, 261.98);
  assert.equal(encodeCalls, 2);
  assert.equal(prepareCalls, 2);
  assert.equal(jobCalls, 2);
  assert.equal(playurlCalls, 2);
  assert.notEqual(
    voiceCacheKey('雨爱', 'full', 'v1'),
    voiceCacheKey('雨爱', 45, 'v1'),
  );
});

test('VoiceService.runSynthJobWithRetry：worker 换声/崩溃异常时重启重试一次，普通错误不重试', async () => {
  const { service } = makeService();
  const profile = service.resolveProfile('feiyu');
  service.retryDelayMs = 0;
  let calls = 0;
  let kills = 0;
  service.killWorker = () => {
    kills += 1;
  };
  service.runPythonJob = async () => {
    calls += 1;
    if (calls === 1) throw new VoiceError('WORKER_FAILED', '歌声合成失败：RVC 换声失败：bad allocation');
    return { ok: true, durationSec: 44.98 };
  };
  const result = await service.runSynthJobWithRetry({}, { profile });
  assert.equal(result.ok, true);
  assert.equal(calls, 2);
  assert.equal(kills, 1);

  let nonRetryCalls = 0;
  service.runPythonJob = async () => {
    nonRetryCalls += 1;
    throw new VoiceError('WORKER_FAILED', 'simulated');
  };
  await assert.rejects(
    () => service.runSynthJobWithRetry({}, { profile }),
    (err) => err instanceof VoiceError && err.code === 'WORKER_FAILED',
  );
  assert.equal(nonRetryCalls, 1);
});
