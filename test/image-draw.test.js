import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CharacterLookup,
  containsNsfwRequest,
  extractCharacterTagsFromInfo,
  extractMoegirlCharacterInfo,
  extractSeriesFromText,
  parseDrawRequest,
  resolveDrawOrientationSize,
} from '../src/character-lookup.js';
import {
  buildDeterministicPrompt,
  buildLlmPromptMessages,
  composeFinalPrompt,
  parseLlmTagResponse,
} from '../src/image-prompt.js';
import { getImageModelPreset } from '../src/image-presets.js';
import { ImageDrawError, ImageDrawService, formatDrawResultCaption } from '../src/image-draw.js';
import { schedulePendingDrawDelivery } from '../src/platform/qq-runtime.js';
import { ReplyLimiter } from '../src/platform/reply-limiter.js';
import { c2cEvent, makeBrain, makeTempDir } from './helpers.js';

const FURINA_INFO_HTML = `
<html><body>
<div style="display:flex;"><div><span>发色</span></div><div style="padding:2px;"> <a href="/%E7%99%BD%E5%8F%91" title="白发">白</a>、<a href="/%E8%93%9D%E5%8F%91" title="蓝发">蓝</a></div></div>
<div><div><span>瞳色</span></div><div>深蓝（左）、浅蓝（右）</div></div>
<div><div><span>萌点</span></div><div><a title="傲娇">傲娇</a>、<a title="水神">水神</a></div></div>
<div><div><span>性别</span></div><div>女</div></div>
<div><div><span>外文名</span></div><div> 英：<span lang="en">Furina de Fontaine</span><br />日：<span lang="ja">フリーナ・ドゥ・フォンテーヌ</span><br />韩：<span lang="ko">푸리나</span></div></div>
</body></html>`;

test('parseDrawRequest 解析主题/横竖方图/seed 并去掉口头前缀', () => {
  assert.deepEqual(parseDrawRequest('芙宁娜 海边 泳装'), {
    topic: '芙宁娜 海边 泳装',
    orientation: 'portrait',
    seed: null,
  });
  assert.deepEqual(parseDrawRequest('请画一张 初音未来 樱花树下 横图 --seed 12345'), {
    topic: '初音未来 樱花树下',
    orientation: 'landscape',
    seed: 12345,
  });
  assert.deepEqual(parseDrawRequest('方图 芙宁娜 seed=7'), {
    topic: '芙宁娜',
    orientation: 'square',
    seed: 7,
  });
  assert.equal(parseDrawRequest('   ').topic, '');
  assert.equal(containsNsfwRequest('画一张 nsfw 图'), true);
  assert.equal(containsNsfwRequest('芙宁娜 海边泳装'), false);
  assert.deepEqual(resolveDrawOrientationSize(getImageModelPreset('noobai-xl-vpred'), 'landscape', 832, 1216), {
    width: 1216,
    height: 832,
  });
  assert.deepEqual(resolveDrawOrientationSize(getImageModelPreset('noobai-xl-vpred'), 'square', 832, 1216), {
    width: 1024,
    height: 1024,
  });
});

test('萌娘百科角色信息框解析：发色/瞳色/萌点/外文名/性别并转为 Danbooru 标签', () => {
  const info = extractMoegirlCharacterInfo(FURINA_INFO_HTML);
  assert.match(info.fields.hair, /白/);
  assert.match(info.fields.eyes, /深蓝/);
  assert.match(info.fields.moe, /傲娇/);
  assert.equal(info.fields.gender, '女');
  assert.deepEqual(info.foreignEn, ['Furina de Fontaine']);
  assert.deepEqual(info.foreignJa, ['フリーナ・ドゥ・フォンテーヌ']);
  const tags = extractCharacterTagsFromInfo(info, {
    summary: '芙宁娜是《原神》中的角色。',
    fields: info.fields,
    topic: '芙宁娜 海边 泳装',
  });
  for (const expected of ['white hair', 'blue hair', 'blue eyes', 'heterochromia', 'tsundere', 'swimsuit']) {
    assert.ok(tags.includes(expected), `缺少 ${expected} in ${tags.join(', ')}`);
  }
  assert.equal(tags.some((tag) => /nsfw|explicit/.test(tag)), false);
  assert.equal(extractSeriesFromText('芙宁娜是米哈游研发的游戏《原神》中的角色。'), '原神');
});

test('CharacterLookup 联网检索真实角色（含引用信息框/消歧义/排除作品本体条目）', async () => {
  const calls = [];
  const profileHtml = FURINA_INFO_HTML;
  const wallpaper = {
    async getMoegirlEvidence(term) {
      calls.push(`moe:${term}`);
      if (term === '芙宁娜') {
        return {
          status: 'ok',
          title: '芙宁娜·德·枫丹',
          extract: '芙宁娜·德·枫丹是米哈游研发的游戏《原神》及其衍生作品中的角色。',
          aliasesRaw: ['Furina de Fontaine'],
          nativeAliasesRaw: ['フリーナ・ドゥ・フォンテーヌ'],
          isDisambig: false,
        };
      }
      if (term === '雷姆') {
        return { status: 'ok', title: '雷姆', extract: '雷姆可以指：', aliasesRaw: [], nativeAliasesRaw: [], isDisambig: true };
      }
      if (term === '原神') {
        return {
          status: 'ok',
          title: '原神',
          extract: '《原神》（英语：Genshin Impact）是一款由米哈游自主研发的3D开放世界冒险类RPG。',
          aliasesRaw: ['Genshin Impact'],
          nativeAliasesRaw: [],
          isDisambig: false,
        };
      }
      return { status: 'missing', title: term, extract: '', aliasesRaw: [], nativeAliasesRaw: [], isDisambig: false };
    },
    async getWikipediaEvidence(term) {
      calls.push(`wiki:${term}`);
      if (term === '芙宁娜') {
        return {
          status: 'ok',
          title: '芙宁娜',
          extract: '芙宁娜，全名芙宁娜·德·枫丹，是米哈游开发的游戏《原神》中的虚构角色。',
          aliasesRaw: ['Furina (Genshin Impact)'],
          nativeAliasesRaw: [],
          isDisambig: false,
        };
      }
      if (term === '雷姆') {
        return { status: 'ok', title: '雷姆', extract: '雷姆可以指：', aliasesRaw: [], nativeAliasesRaw: [], isDisambig: true };
      }
      if (term === '雷姆 (角色)') {
        return {
          status: 'ok',
          title: '雷姆 (角色)',
          extract:
            '雷姆是长月达平所作的日本轻小说作品《Re:从零开始的异世界生活》中登场的鬼族少女，是双胞胎女仆拉姆的妹妹，人气极高的女性角色。',
          aliasesRaw: ['Rem (Re:Zero)', 'Rem'],
          nativeAliasesRaw: ['レム'],
          isDisambig: false,
        };
      }
      if (term === '原神') {
        return {
          status: 'ok',
          title: '原神',
          extract: '《原神》是由米哈游开发的动作角色扮演游戏。',
          aliasesRaw: ['Genshin Impact'],
          nativeAliasesRaw: [],
          isDisambig: false,
        };
      }
      return { status: 'missing', title: term, extract: '', aliasesRaw: [], nativeAliasesRaw: [], isDisambig: false };
    },
    async lookupKeywordAliases() {
      return [];
    },
  };
  let htmlFetches = 0;
  const lookup = new CharacterLookup({
    wallpaper,
    fetchImpl: async (url) => {
      htmlFetches += 1;
      assert.match(String(url), /%E8%8A%99%E5%AE%81%E5%A8%9C/);
      return new Response(profileHtml, { status: 200 });
    },
  });

  const furina = await lookup.lookup('芙宁娜 海边 泳装');
  assert.equal(furina.found, true);
  assert.equal(furina.title, '芙宁娜·德·枫丹');
  assert.equal(furina.primaryName, 'Furina');
  assert.deepEqual(furina.series, { zh: '原神', en: 'genshin impact' });
  assert.ok(furina.characterTags.includes('furina (genshin impact)'));
  assert.ok(furina.appearanceTags.includes('white hair'));
  assert.ok(furina.appearanceTags.includes('blue hair'));
  assert.ok(furina.appearanceTags.includes('heterochromia'));
  assert.ok(furina.sources.includes('萌娘百科'));
  assert.ok(furina.sources.includes('维基百科'));
  const fetchCount = htmlFetches;
  const cached = await lookup.lookup('芙宁娜 海边 泳装');
  assert.equal(cached.title, furina.title);
  assert.equal(htmlFetches, fetchCount); // 命中缓存

  const rem = await lookup.lookup('雷姆');
  assert.equal(rem.found, true);
  assert.equal(rem.primaryName, 'Rem');
  assert.equal(rem.series.en, 're:zero');
  assert.ok(rem.characterTags.includes('rem (re:zero)'));

  const work = await lookup.lookup('原神');
  assert.equal(work.found, false);
  const catgirl = await lookup.lookup('猫娘');
  assert.equal(catgirl.found, false);
  assert.equal(catgirl.reason, 'no_candidate');
  assert.ok(calls.includes('moe:芙宁娜'));
});

test('提示词：确定性提示词 + LLM 标签解析/安全过滤/颜色冲突过滤', () => {
  const preset = getImageModelPreset('noobai-xl-vpred');
  const profile = {
    found: true,
    title: '芙宁娜·德·枫丹',
    matchedTerm: '芙宁娜',
    primaryName: 'Furina',
    englishNames: ['Furina', 'Furina de Fontaine'],
    series: { zh: '原神', en: 'genshin impact' },
    genderTag: '1girl',
    characterTags: ['1girl', 'furina (genshin impact)', 'furina', 'genshin impact'],
    appearanceTags: ['gradient hair', 'white hair', 'blue hair', 'blue eyes', 'heterochromia'],
    evidenceText: 'hair: 白、蓝\neyes: 深蓝、浅蓝',
  };
  const local = buildDeterministicPrompt({ topic: '芙宁娜 海边 泳装', profile, preset });
  assert.match(local.prompt, /furina \(genshin impact\)/);
  assert.match(local.prompt, /white hair/);
  assert.match(local.prompt, /beach, ocean/);
  assert.match(local.prompt, /swimsuit/);
  assert.match(local.negativePrompt, /nsfw/);
  assert.equal(local.prompt.includes('nsfw'), false);

  const messages = buildLlmPromptMessages({ topic: '芙宁娜 海边 泳装', profile, preset, localPrompt: local });
  assert.match(messages[0].content, /JSON/);
  assert.match(messages[1].content, /"primaryName":"Furina"/);
  assert.match(messages[1].content, /genshin impact/);

  const parsed = parseLlmTagResponse(
    '```json\n{"character_tags":["furina"],"scene_tags":["beach","smile","smile"],"extra_tags":["sun hat","nsfw"],"quality_tags":["detailed background"]}\n```',
  );
  assert.deepEqual(parsed.characterTags, ['furina']);
  assert.deepEqual(parsed.sceneTags, ['beach', 'smile']);
  assert.deepEqual(parsed.extraTags, ['sun hat']); // nsfw 已被过滤
  assert.equal(parseLlmTagResponse('not json'), null);
  assert.equal(parseLlmTagResponse('{"prompt":"beach, swimsuit"}').extraTags.join(','), 'beach,swimsuit');

  const final = composeFinalPrompt({
    topic: '芙宁娜 海边 泳装',
    profile,
    preset,
    localPrompt: local,
    llmTags: {
      characterTags: ['black hair', 'blue eyes', 'furina'],
      sceneTags: ['beach', 'long hair', 'smile', 'nude'],
      extraTags: ['sun hat'],
      qualityTags: ['detailed background'],
    },
  });
  assert.match(final.prompt, /furina \(genshin impact\)/);
  assert.match(final.prompt, /white hair/);
  assert.match(final.prompt, /long hair/);
  assert.match(final.prompt, /beach/);
  assert.match(final.prompt, /smile/);
  assert.equal(final.prompt.includes('black hair'), false); // 与百科白/蓝发冲突被过滤
  assert.equal(final.prompt.includes('nude'), false);
  assert.equal(final.prompt.includes('nsfw'), false);
  assert.equal(final.usedLlmTags, true);
});

function makeReadyConfig(tmp, overrides = {}) {
  const modelDir = path.join(tmp, 'model');
  const pythonPath = path.join(tmp, 'python.exe');
  const workerScript = path.join(tmp, 'worker.py');
  fs.mkdirSync(path.join(modelDir, 'unet'), { recursive: true });
  fs.mkdirSync(path.join(modelDir, 'vae'), { recursive: true });
  fs.mkdirSync(path.join(modelDir, 'text_encoder'), { recursive: true });
  fs.mkdirSync(path.join(modelDir, 'text_encoder_2'), { recursive: true });
  for (const rel of [
    'model_index.json',
    'unet/config.json',
    'unet/diffusion_pytorch_model.safetensors',
    'vae/config.json',
    'vae/diffusion_pytorch_model.safetensors',
    'text_encoder/model.safetensors',
    'text_encoder_2/model.safetensors',
  ]) {
    fs.writeFileSync(path.join(modelDir, rel), '{}');
  }
  fs.writeFileSync(pythonPath, 'fake');
  fs.writeFileSync(workerScript, '# fake');
  return {
    rootDir: tmp,
    dataDir: path.join(tmp, 'data'),
    image: {
      enabled: true,
      preset: 'noobai-xl-vpred',
      modelDir,
      pythonPath,
      workerScript,
      outDir: path.join(tmp, 'data', 'image-gen'),
      width: 832,
      height: 1216,
      steps: 30,
      cfgScale: 4.5,
      timeoutMs: 60000,
      maxQueue: 2,
      cooldownSec: 0,
      gpuMode: 'sequential',
      useLlmPrompt: true,
      keepDays: 7,
      keepFiles: 10,
      seed: -1,
      ...overrides,
    },
  };
}

const fakeProfile = {
  found: true,
  title: '芙宁娜·德·枫丹',
  matchedTerm: '芙宁娜',
  primaryName: 'Furina',
  englishNames: ['Furina'],
  series: { zh: '原神', en: 'genshin impact' },
  sources: ['萌娘百科', '维基百科'],
  genderTag: '1girl',
  characterTags: ['1girl', 'furina (genshin impact)', 'furina', 'genshin impact'],
  appearanceTags: ['white hair', 'blue hair', 'blue eyes'],
  tags: ['1girl', 'furina (genshin impact)', 'furina', 'genshin impact', 'white hair', 'blue hair', 'blue eyes'],
  evidenceText: 'title: 芙宁娜',
};

test('ImageDrawService：校验/NSFW/未就绪/冷却/队列，后台串行调用 worker 并生成结果文案', async () => {
  const tmp = makeTempDir();
  const config = makeReadyConfig(tmp);
  let active = 0;
  let maxActive = 0;
  const payloads = [];
  const llmCalls = [];
  const llm = {
    async chat(messages, options) {
      llmCalls.push({ messages, options });
      return {
        text: JSON.stringify({
          character_tags: ['furina'],
          scene_tags: ['beach', 'smile'],
          extra_tags: ['sun hat'],
        }),
      };
    },
  };
  const service = new ImageDrawService({
    config,
    lookup: { async lookup() { return fakeProfile; } },
    llm,
    workerRunner: async (payload) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      payloads.push(payload);
      await new Promise((resolve) => setTimeout(resolve, 20));
      fs.mkdirSync(path.dirname(payload.output), { recursive: true });
      fs.writeFileSync(payload.output, Buffer.from([137, 80, 78, 71, 1, 2, 3]));
      active -= 1;
      return {
        ok: true,
        output: payload.output,
        width: payload.width,
        height: payload.height,
        gpu_mode: payload.gpu_mode,
        generate_seconds: 0.2,
      };
    },
  });
  assert.equal(service.isReady(), true);
  const status = service.status();
  assert.equal(status.ready, true);
  assert.equal(status.preset, 'noobai-xl-vpred');
  assert.equal(status.maxQueue, 2);

  assert.throws(() => service.submit({ topic: '   ' }), (err) => err instanceof ImageDrawError && err.code === 'EMPTY');
  assert.throws(() => service.submit({ topic: 'nsfw 芙宁娜' }), (err) => err.code === 'NSFW');

  const first = service.submit({ topic: '芙宁娜 海边 泳装 横图 --seed 42', senderKey: 'u1' });
  assert.equal(first.ahead, 0);
  const second = service.submit({ topic: '初音未来 樱花树下', senderKey: 'u2' });
  assert.equal(second.ahead, 1);
  assert.throws(
    () => service.submit({ topic: '第三个任务', senderKey: 'u3' }),
    (err) => err.code === 'QUEUE_FULL',
  );
  const [r1, r2] = await Promise.all([first.promise, second.promise]);
  assert.equal(maxActive, 1);
  assert.equal(payloads.length, 2);
  assert.equal(r1.width, 1216);
  assert.equal(r1.height, 832);
  assert.equal(r1.seed, 42);
  assert.match(r1.prompt, /furina \(genshin impact\)/);
  assert.match(r1.prompt, /beach/);
  assert.match(r1.prompt, /smile/);
  assert.match(r1.negativePrompt, /nsfw/);
  assert.equal(r1.profile.found, true);
  assert.equal(r1.llmUsed, true);
  assert.equal(llmCalls[0].options.sessionId, 'mybigfeiyu-image-prompt');
  assert.equal(payloads[0].prediction_type, 'v_prediction');
  assert.equal(payloads[0].rescale_zero_snr, true);
  assert.equal(payloads[0].gpu_mode, 'sequential');
  assert.equal(payloads[1].prediction_type, 'v_prediction');
  assert.ok(fs.existsSync(r2.path));
  const caption = formatDrawResultCaption(r1);
  assert.match(caption, /芙宁娜/);
  assert.match(caption, /genshin impact/);
  assert.match(caption, /NoobAI-XL V-Pred/);

  // 未就绪
  const badConfig = makeReadyConfig(makeTempDir(), { modelDir: path.join(tmp, 'missing-model') });
  const notReady = new ImageDrawService({ config: badConfig, lookup: service.lookup, workerRunner: service.workerRunner });
  assert.equal(notReady.isReady(), false);
  assert.throws(() => notReady.submit({ topic: '芙宁娜' }), (err) => err.code === 'NOT_READY');

  // 冷却
  let now = 1000;
  const cooled = new ImageDrawService({
    config: makeReadyConfig(makeTempDir(), { cooldownSec: 15 }),
    lookup: { async lookup() { return fakeProfile; } },
    workerRunner: service.workerRunner,
    now: () => now,
  });
  const j1 = cooled.submit({ topic: '芙宁娜 海边', senderKey: 'same' });
  assert.throws(
    () => cooled.submit({ topic: '芙宁娜 泳装', senderKey: 'same' }),
    (err) => err.code === 'COOLDOWN',
  );
  await j1.promise;
  now += 16000;
  const j2 = cooled.submit({ topic: '芙宁娜 泳装', senderKey: 'same' });
  await j2.promise;
  service.stop();
  cooled.stop();
});

test('ImageDrawService：LLM 提示词失败时回退本地确定性提示词', async () => {
  const config = makeReadyConfig(makeTempDir());
  const payloads = [];
  const service = new ImageDrawService({
    config,
    lookup: { async lookup() { return fakeProfile; } },
    llm: {
      async chat() {
        throw new Error('llm down');
      },
    },
    workerRunner: async (payload) => {
      payloads.push(payload);
      fs.mkdirSync(path.dirname(payload.output), { recursive: true });
      fs.writeFileSync(payload.output, Buffer.from('png'));
      return { ok: true, width: payload.width, height: payload.height, gpu_mode: 'sequential' };
    },
  });
  const job = service.submit({ topic: '芙宁娜 海边 泳装', senderKey: 'u1' });
  const result = await job.promise;
  assert.equal(result.llmUsed, false);
  assert.match(result.prompt, /furina \(genshin impact\)/);
  assert.match(result.prompt, /beach, ocean, swimsuit/);
  assert.match(payloads[0].prompt, /safe/);
  service.stop();
});

test('Brain /画图 指令：后台任务回执、pendingImage、用法/错误/菜单与 /status 状态', async () => {
  const submitted = [];
  let resolveJob;
  const jobPromise = new Promise((resolve) => {
    resolveJob = resolve;
  });
  const fakeGenerator = {
    preset: { id: 'noobai-xl-vpred', shortLabel: 'NoobAI-XL V-Pred' },
    status: () => ({
      enabled: true,
      ready: true,
      model: 'NoobAI-XL V-Pred 1.0',
      queueLength: 1,
      maxQueue: 8,
      running: true,
      missing: [],
    }),
    submit({ topic, senderKey }) {
      submitted.push({ topic, senderKey });
      if (/nsfw/i.test(topic)) {
        throw new ImageDrawError('大肥鱼只画全年龄向的二次元插画，这个主题不能画哦。', { code: 'NSFW' });
      }
      return { id: 'img-job-1', ahead: 1, topic, preset: 'noobai-xl-vpred', promise: jobPromise };
    },
  };
  const { brain } = makeBrain({ imageGenerator: fakeGenerator });
  const res = await brain.handle(c2cEvent('/画图 芙宁娜 海边泳装'));
  assert.equal(res.meta.command, 'draw');
  assert.equal(res.meta.jobId, 'img-job-1');
  assert.equal(res.meta.queueAhead, 1);
  assert.match(res.reply, /后台绘制/);
  assert.match(res.reply, /NoobAI-XL V-Pred/);
  assert.match(res.reply, /前面还有 1 个/);
  assert.ok(res.pendingImage?.promise);
  assert.equal(submitted[0].topic, '芙宁娜 海边泳装');
  assert.match(submitted[0].senderKey, /c2c/);

  const usage = await brain.handle(c2cEvent('/画图'));
  assert.equal(usage.meta.usage, true);
  assert.match(usage.reply, /用法/);
  const blocked = await brain.handle(c2cEvent('/画图 nsfw 图'));
  assert.equal(blocked.meta.error, true);
  assert.equal(blocked.meta.code, 'NSFW');
  assert.match(blocked.reply, /全年龄/);

  const menu = await brain.handle(c2cEvent('/菜单'));
  assert.match(menu.reply, /\/画图/);
  const status = await brain.handle(c2cEvent('/status'));
  assert.match(status.reply, /画图：就绪（NoobAI-XL V-Pred 1.0，渲染中；队列 1\/8）/);

  resolveJob({ id: 'img-job-1' });
  await jobPromise;
});

test('schedulePendingDrawDelivery：后台完成后补发文案+图片，失败时补发提示', async () => {
  const calls = [];
  const bot = {
    async sendText(target, content) {
      calls.push({ type: 'text', target, content });
      return { id: `t-${calls.length}` };
    },
    async sendImage(target, media) {
      calls.push({ type: 'image', target, media });
      return { id: `i-${calls.length}` };
    },
  };
  const target = { scope: 'group', targetId: 'G1', msgId: 'M1' };
  const replyLimiter = new ReplyLimiter({ limit: 4 });
  const config = { qq: { replyChunkLimit: 1800, replyMaxChunks: 4 } };
  const rendered = {
    id: 'img-1',
    topic: '芙宁娜 海边泳装',
    path: 'C:/tmp/draw.png',
    width: 832,
    height: 1216,
    seed: 42,
    elapsedMs: 12345,
    modelShort: 'NoobAI-XL V-Pred',
    profile: fakeProfile,
  };
  await schedulePendingDrawDelivery({
    bot,
    target,
    pending: { jobId: 'img-1', promise: Promise.resolve(rendered) },
    config,
    replyLimiter,
    logger: { info() {}, warn() {}, error() {} },
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].type, 'text');
  assert.match(calls[0].content, /识别角色：芙宁娜/);
  assert.match(calls[0].content, /genshin impact/);
  assert.match(calls[0].content, /seed 42/);
  assert.equal(calls[1].type, 'image');
  assert.deepEqual(calls[1].media, { localPath: 'C:/tmp/draw.png' });
  assert.equal(calls[0].target.msgId, 'M1');
  assert.equal(calls[1].target.msgId, 'M1');

  calls.length = 0;
  await schedulePendingDrawDelivery({
    bot,
    target,
    pending: { jobId: 'img-2', promise: Promise.reject(new Error('显存不足')) },
    config,
    replyLimiter,
    logger: { info() {}, warn() {}, error() {} },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.match(calls[0].content, /画图失败啦/);
  assert.match(calls[0].content, /显存不足/);
});
