import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VoiceService, rankBilibiliCandidates, rankNetEaseCandidates } from '../src/voice.js';

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function makeService(fetchImpl = null) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-voice-search-'));
  const dummy = (name) => {
    const file = path.join(tmp, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'x');
    return file;
  };
  const modelsDir = path.join(tmp, 'models');
  dummy(path.join('models', 'hanser', 'hanser.pth'));
  dummy(path.join('models', 'hanser', 'hanser.index'));
  const service = new VoiceService({
    outDir: path.join(tmp, 'voice-out'),
    pythonPath: dummy('python.exe'),
    workerScript: dummy('sing_worker.py'),
    modelPath: dummy('FeiyuVoice-RVC-v2.pth'),
    indexPath: dummy('FeiyuVoice-RVC-v1.index'),
    modelsDir,
    defaultVoice: 'hanser',
    maxSeconds: 45,
    timeoutMs: 30_000,
    now: () => Date.parse('2026-12-26T08:00:00.000Z'),
    ...(fetchImpl ? { fetchImpl } : {}),
  });
  return { service, tmp };
}

function stubSingPipeline(service, { onJob = null, onPrepare = null } = {}) {
  service.searchBilibili = async () => [];
  service.searchNetEase = async () => [];
  service.downloadSource = async (_url, dest) => {
    fs.writeFileSync(dest, 'bili-audio');
    return 10;
  };
  service.downloadNetEaseSong = async (_song, dest) => {
    fs.writeFileSync(dest, Buffer.alloc(2048, 1));
    return 2048;
  };
  service.prepareAudio = async (_source, outputWav, startSec, windowSec) => {
    if (onPrepare) onPrepare({ startSec, windowSec });
    fs.writeFileSync(outputWav, Buffer.alloc(2048, 2));
  };
  service.runPythonJob = async (job, opts) => {
    if (onJob) onJob({ job, opts });
    fs.writeFileSync(job.outputPath, Buffer.alloc(2048, 3));
    return { ok: true, durationSec: job.full ? 260 : 44.98, vocalStartSec: 0, timings: { rvcSec: 1 } };
  };
  service.encodeSilkFromWav = async (_wav, silkPath) => {
    fs.mkdirSync(path.dirname(silkPath), { recursive: true });
    fs.writeFileSync(silkPath, Buffer.alloc(1024, 4));
    return { bytes: 1024, durationSec: 44.98 };
  };
}

test('rankBilibiliCandidates 识别 B 站流行版本：雨爱司风版/司凤版（含错字、无空格）命中热门原版', () => {
  const items = [
    {
      type: 'video',
      bvid: 'BV1faak6AEzm',
      title: '「雨爱 (司凤版)」|“邦吧邦吧邦吧”| "听完感觉老通透了"',
      author: '随安SuiAan',
      duration: '2:20',
      play: 13875154,
      typeid: '130',
      typename: '音乐综合',
    },
    {
      type: 'video',
      bvid: 'BV1hjkxz1E4x',
      title: '全网首发《雨爱》活司凤版⚡现代最燃vs史上最燃⚡【新宿决战完整版】',
      author: 'BLUE屿蓝',
      duration: '3:58',
      play: 3229944,
      typeid: '24',
      typename: 'MAD·AMV',
    },
    {
      type: 'video',
      bvid: 'BV1qvHd6GEun',
      title: '这才是《雨爱司凤版》原版MV，邦吧邦吧邦吧【AI MV大赛】',
      author: '音乐老友',
      duration: '2:04',
      play: 4582702,
      typeid: '193',
      typename: 'MV',
    },
    {
      type: 'video',
      bvid: 'BV1Baxj61ESa',
      title: '【AI翻唱】雨爱（司凤版）· 大鲸鱼版',
      author: '美味的肥鱼饭团',
      duration: '2:21',
      play: 2322108,
      typeid: '31',
      typename: '翻唱',
    },
    {
      type: 'video',
      bvid: 'BV1xAS4zfE7s',
      title: '【人声伴奏分离素材】雨爱 (司风版)',
      author: 'bili_94062624219',
      duration: '7:50',
      play: 97,
      typeid: '130',
      typename: '音乐综合',
    },
    {
      type: 'video',
      bvid: 'BV118411B7XU',
      title: '在百万豪装录音棚大声听 杨丞琳《雨爱》【Hi-res】',
      author: 'JLRS-LeoFM',
      duration: '4:23',
      play: 19615848,
      typeid: '130',
      typename: '音乐综合',
    },
    {
      type: 'video',
      bvid: 'BV1r6h2z8Ebg',
      title: '哈基米：雨爱（完整版）',
      author: '萨塔喵喵喵',
      duration: '4:22',
      play: 423939,
      typeid: '138',
      typename: '搞笑',
    },
  ];

  for (const query of ['雨爱司风版', '雨爱 司风版', '雨爱 司凤版']) {
    const ranked = rankBilibiliCandidates(items, query, 20);
    assert.equal(ranked[0].bvid, 'BV1faak6AEzm', `query=${query} 应命中播放最高的司凤版`);
    assert.equal(ranked[0].blocked, false);
    assert.equal(ranked[0].confident, true);
    const accompaniment = ranked.find((item) => item.bvid === 'BV1xAS4zfE7s');
    assert.equal(accompaniment.blocked, true, '伴奏/分离素材仍应屏蔽');
    const meme = ranked.find((item) => item.bvid === 'BV1r6h2z8Ebg');
    assert.equal(meme.confident, false, '非音乐分区（搞笑）不作为可信音源');
  }

  // 仅空格版/大鲸鱼版点名时，也能命中对应热门版本
  const whale = rankBilibiliCandidates(items, '雨爱 司凤版 大鲸鱼', 20);
  assert.equal(whale[0].bvid, 'BV1Baxj61ESa');
  assert.equal(whale[0].blocked, false);

  // 普通点歌（未点名版本）仍优先原曲，翻唱版本保持屏蔽
  const plain = rankBilibiliCandidates(items, '雨爱 杨丞琳', 20);
  assert.equal(plain[0].bvid, 'BV118411B7XU');
  const cover = plain.find((item) => item.bvid === 'BV1Baxj61ESa');
  assert.equal(cover.blocked, true);
  const versionWithoutArtist = rankBilibiliCandidates(items, '雨爱', 20);
  assert.equal(versionWithoutArtist[0].bvid, 'BV118411B7XU');
});

test('rankBilibiliCandidates 把 UP 主名纳入匹配，且非音乐分区的电影/杂谈视频不属于可信音源', () => {
  const hanserItems = [
    {
      type: 'video',
      bvid: 'BV1FW411E77Y',
      title: '室内系的TrackMaker 中文翻唱',
      author: 'hanser',
      duration: '3:22',
      play: 6809058,
      typeid: '31',
      typename: '翻唱',
    },
    {
      type: 'video',
      bvid: 'BV1Rj411b7ay',
      title: '【Phigros x Hanser】室内系的Trackmaker IN Lv.14 一定要看到最后！',
      author: 'AAA圣约拉特兰州拉面',
      duration: '3:25',
      play: 73166,
      typeid: '136',
      typename: '音游',
    },
  ];
  const hanserRanked = rankBilibiliCandidates(hanserItems, '室内系的TrackMaker hanser', 10);
  assert.equal(hanserRanked[0].bvid, 'BV1FW411E77Y');
  assert.equal(hanserRanked[0].blocked, false);
  assert.equal(hanserRanked.find((item) => item.bvid === 'BV1Rj411b7ay').confident, false);

  const movieItems = [
    {
      type: 'video',
      bvid: 'BV1bRSWz4EJ1',
      title: '【边狱巴士】【超时空辉夜姬】改衣室-酒寄彩叶',
      author: '雷克萨绫音',
      duration: '3:55',
      play: 1091,
      typeid: '17',
      typename: '单机游戏',
    },
    {
      type: 'video',
      bvid: 'BV1qoS3zqEYg',
      title: '[超时空辉夜姬] 注意自己 | Следи за собой',
      author: '試製赤いナツメ0號機',
      duration: '4:18',
      play: 424,
      typeid: '21',
      typename: '日常',
    },
    {
      type: 'video',
      bvid: 'BV1X163BQEo8',
      title: '『𝟒𝐊·𝐇𝐢-𝐑𝐞𝐬』《超时空辉夜姬》「世界第一公主殿下」、「Ex-Otogibanashi」Live片段',
      author: '空想Caesar',
      duration: '7:06',
      play: 10771229,
      typeid: '24',
      typename: 'MAD·AMV',
    },
  ];
  const movieRanked = rankBilibiliCandidates(movieItems, '超时空辉夜姬', 10);
  assert.equal(movieRanked.filter((item) => item.confident && !item.blocked).length, 0);
  assert.equal(movieRanked.find((item) => item.bvid === 'BV1X163BQEo8').blocked, true);
});

test('rankNetEaseCandidates 过滤 VIP/伴奏并按 API 相关度与版本命中排序', () => {
  const movieSongs = [
    { id: 1, name: 'VIP不可播', artists: [{ name: '某歌手' }], album: { name: '超时空辉夜姬' }, duration: 200000, fee: 1 },
    {
      id: 3340112782,
      name: '星降る海',
      artists: [{ name: 'Aqu3ra' }, { name: '月見ヤチヨ(cv.早見沙織)' }],
      album: { name: '超かぐや姫！' },
      duration: 253000,
      fee: 8,
    },
    {
      id: 3340105619,
      name: 'Ex-Otogibanashi',
      artists: [{ name: 'ryo (supercell)' }, { name: '夏吉ゆうこ' }],
      album: { name: 'Ex-Otogibanashi' },
      duration: 217000,
      fee: 8,
    },
    {
      id: 3,
      name: '超时空辉夜姬 伴奏',
      artists: [{ name: '伴奏' }],
      album: { name: '超时空辉夜姬' },
      duration: 220000,
      fee: 0,
    },
  ];
  const movieRanked = rankNetEaseCandidates(movieSongs, '超时空辉夜姬', 5);
  assert.deepEqual(
    movieRanked.map((song) => song.id),
    ['3340112782', '3340105619'],
  );
  assert.equal(movieRanked[0].title, '星降る海');
  assert.equal(movieRanked[0].artist, 'Aqu3ra / 月見ヤチヨ(cv.早見沙織)');

  const versionSongs = [
    { id: 'vip', name: '雨爱', artists: [{ name: '杨丞琳' }], album: { name: '雨爱' }, duration: 260000, fee: 1 },
    { id: 'generic', name: '雨爱', artists: [{ name: 'DJ冷冰冰' }], album: { name: '雨爱' }, duration: 94000, fee: 8 },
    {
      id: 'version',
      name: '雨爱（司凤版）',
      artists: [{ name: '完美' }],
      album: { name: '雨爱（司凤版）' },
      duration: 136000,
      fee: 8,
    },
    {
      id: 'acc',
      name: '雨爱司凤版伴奏纯享',
      artists: [{ name: '亦Eason' }],
      album: { name: '雨爱司凤版伴奏纯享版' },
      duration: 138000,
      fee: 0,
    },
  ];
  const versionRanked = rankNetEaseCandidates(versionSongs, '雨爱 司凤版', 5);
  assert.deepEqual(
    versionRanked.map((song) => song.id),
    ['version', 'generic'],
  );
});

test('VoiceService.searchNetEase 调用网易云搜索接口并解析结果', async () => {
  const calls = [];
  const { service } = makeService(async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method, body: String(init.body || '') });
    return jsonResponse({
      code: 200,
      result: {
        songs: [
          {
            id: 3340112782,
            name: '星降る海',
            artists: [{ name: 'Aqu3ra' }],
            album: { name: '超かぐや姫！' },
            duration: 253000,
            fee: 8,
          },
        ],
      },
    });
  });
  const songs = await service.searchNetEase('超时空辉夜姬');
  assert.equal(songs.length, 1);
  assert.equal(songs[0].id, 3340112782);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /music\.163\.com\/api\/search\/get\/web/);
  assert.equal(calls[0].method, 'POST');
  assert.match(calls[0].body, /s=%E8%B6%85%E6%97%B6%E7%A9%BA%E8%BE%89%E5%A4%9C%E5%A7%AC/);
  assert.match(calls[0].body, /type=1/);
});

test('VoiceService.sing B 站优先；B 站只有非音乐视频时回退网易云曲库并落盘', async () => {
  const { service } = makeService();
  const jobs = [];
  const neteaseDownloads = [];
  stubSingPipeline(service, { onJob: (entry) => jobs.push(entry) });
  let biliDetailCalled = 0;
  service.searchBilibili = async () => [
    {
      type: 'video',
      bvid: 'BV1bRSWz4EJ1',
      title: '【边狱巴士】【超时空辉夜姬】改衣室-酒寄彩叶',
      author: '雷克萨绫音',
      duration: '3:55',
      play: 1091,
      typeid: '17',
      typename: '单机游戏',
    },
    {
      type: 'video',
      bvid: 'BV1qoS3zqEYg',
      title: '[超时空辉夜姬] 注意自己',
      author: 'x',
      duration: '4:18',
      play: 424,
      typeid: '21',
      typename: '日常',
    },
  ];
  service.getVideoInfo = async () => {
    biliDetailCalled += 1;
    throw new Error('不应该使用非音乐分区的 B 站视频');
  };
  service.searchNetEase = async () => [
    {
      id: 3340112782,
      name: '星降る海',
      artists: [{ name: 'Aqu3ra' }, { name: '月見ヤチヨ(cv.早見沙織)' }],
      album: { name: '超かぐや姫！' },
      duration: 253000,
      fee: 8,
    },
  ];
  service.downloadNetEaseSong = async (song, dest) => {
    neteaseDownloads.push(song.id);
    fs.writeFileSync(dest, Buffer.alloc(2048, 1));
    return 2048;
  };

  const result = await service.sing('超时空辉夜姬');
  assert.equal(biliDetailCalled, 0);
  assert.deepEqual(neteaseDownloads, ['3340112782']);
  assert.equal(result.source, 'netease');
  assert.equal(result.neteaseId, '3340112782');
  assert.equal(result.title, '星降る海');
  assert.equal(result.artist, 'Aqu3ra / 月見ヤチヨ(cv.早見沙織)');
  assert.equal(result.bvid, '');
  assert.equal(result.voiceId, 'hanser');
  assert.equal(result.cached, false);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].opts.profile.id, 'hanser');
  const meta = JSON.parse(fs.readFileSync(result.path.replace(/\.silk$/, '.json'), 'utf8'));
  assert.equal(meta.source, 'netease');
  assert.equal(meta.neteaseId, '3340112782');
  assert.equal(meta.title, '星降る海');
  assert.equal(meta.requestedTitle, '超时空辉夜姬');

  // 再次点同一首命中缓存
  const cached = await service.sing('超时空辉夜姬');
  assert.equal(cached.cached, true);
  assert.equal(cached.source, 'netease');
  assert.equal(cached.title, '星降る海');
  assert.equal(neteaseDownloads.length, 1);
});

test('VoiceService.sing 有可信 B 站版本时优先 B 站，不调用网易云', async () => {
  const { service } = makeService();
  stubSingPipeline(service);
  service.searchBilibili = async () => [
    {
      type: 'video',
      bvid: 'BV1faak6AEzm',
      title: '「雨爱 (司凤版)」|“邦吧邦吧邦吧”| "听完感觉老通透了"',
      author: '随安SuiAan',
      duration: '2:20',
      play: 13875154,
      typeid: '130',
      typename: '音乐综合',
    },
  ];
  service.getVideoInfo = async (bvid) => ({
    bvid,
    cid: 123,
    title: '「雨爱 (司凤版)」',
    duration: 140,
    owner: '随安SuiAan',
    sourceUrl: 'https://www.bilibili.com/video/BV1faak6AEzm/',
  });
  service.resolveAudioUrl = async () => 'https://cdn.example/rain.m4s';
  let neteaseCalls = 0;
  service.searchNetEase = async () => {
    neteaseCalls += 1;
    return [];
  };
  const result = await service.sing('雨爱司风版');
  assert.equal(neteaseCalls, 0);
  assert.equal(result.source, 'bilibili');
  assert.equal(result.bvid, 'BV1faak6AEzm');
  assert.equal(result.voiceId, 'hanser');
  assert.equal(result.title, '「雨爱 (司凤版)」');
});
