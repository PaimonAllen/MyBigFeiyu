import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { GpuScheduler } from '../src/gpu-scheduler.js';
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
import { parseNaturalDrawRequest } from '../src/websearch.js';
import { formatDrawError, redactSensitiveText } from '../src/util/user-error.js';
import { c2cEvent, groupEvent, makeBrain, makeTempDir } from './helpers.js';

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

function makeCuratedLookup() {
  const calls = [];
  const moeEvidence = {
    saber: {
      status: 'ok',
      title: 'Saber',
      extract: 'Saber（セイバー）的本义可指军刀，也常特指《Fate》的阿尔托莉雅。',
      aliasesRaw: ['Saber'],
      nativeAliasesRaw: ['セイバー'],
      isDisambig: true,
      linkEntries: [],
    },
    '阿尔托莉雅·潘德拉贡': {
      status: 'ok',
      title: '阿尔托莉雅·潘德拉贡',
      extract: '阿尔托莉雅·潘德拉贡是TYPE-MOON旗下《Fate系列》的登场角色，第五次圣杯战争时期的Saber。',
      aliasesRaw: ['Altria Pendragon'],
      nativeAliasesRaw: ['アルトリア・ペンドラゴン'],
      isDisambig: false,
    },
    Hanser: {
      status: 'ok',
      title: 'Hanser',
      extract: 'Hanser是2009年活跃至今的UP主，同时也作为唱见、CV。在2020年-2023年为虚拟艺人团体VirtuaReal Star成员。',
      aliasesRaw: ['Hanser'],
      nativeAliasesRaw: [],
      isDisambig: false,
    },
    泠鸢yousa: {
      status: 'ok',
      title: '泠鸢yousa',
      extract: '泠鸢yousa是活跃于网络的多元化歌手，曾为虚拟艺人团体VirtuaReal Star成员，现以个人势活动于b站。',
      aliasesRaw: [],
      nativeAliasesRaw: [],
      isDisambig: false,
    },
    雷姆: {
      status: 'ok',
      title: '雷姆',
      extract: '雷姆/蕾姆可以指：',
      aliasesRaw: [],
      nativeAliasesRaw: [],
      isDisambig: true,
      linkEntries: [],
    },
    '雷姆(Re:从零开始的异世界生活)': {
      status: 'ok',
      title: '雷姆(Re:从零开始的异世界生活)',
      extract: '雷姆是《Re:从零开始的异世界生活》中登场的鬼族少女、女仆，是双胞胎拉姆的妹妹。',
      aliasesRaw: ['Rem (Re:Zero)'],
      nativeAliasesRaw: ['レム'],
      isDisambig: false,
    },
  };
  const wallpaper = {
    async getMoegirlEvidence(term) {
      calls.push(`moe:${term}`);
      return (
        moeEvidence[term] || {
          status: 'missing',
          title: term,
          extract: '',
          aliasesRaw: [],
          nativeAliasesRaw: [],
          isDisambig: false,
        }
      );
    },
    async getWikipediaEvidence(term) {
      calls.push(`wiki:${term}`);
      return {
        status: 'missing',
        title: term,
        extract: '',
        aliasesRaw: [],
        nativeAliasesRaw: [],
        isDisambig: false,
      };
    },
    async lookupKeywordAliases() {
      return [];
    },
  };
  const lookup = new CharacterLookup({
    wallpaper,
    fetchImpl: async () => new Response('', { status: 200 }),
  });
  lookup.fetchMoegirlHtml = async (title) => {
    if (title === '阿尔托莉雅·潘德拉贡') {
      return '<div><span>发色</span></div><div>金发</div><div><span>瞳色</span></div><div>绿瞳</div><div><span>性别</span></div><div>女</div><div><span>萌点</span></div><div>呆毛、骑士</div>';
    }
    if (title === 'Hanser') {
      return '<div><span>发色</span></div><div>棕发</div><div><span>瞳色</span></div><div>金瞳</div><div><span>萌点</span></div><div>歌姬、小天使</div>';
    }
    if (title === '泠鸢yousa') {
      return '<div><span>发色</span></div><div>棕发</div><div><span>瞳色</span></div><div>红瞳</div><div><span>萌点</span></div><div>歌姬、汉服</div>';
    }
    if (title.includes('雷姆')) {
      return '<div><span>发色</span></div><div>蓝发</div><div><span>瞳色</span></div><div>蓝瞳</div><div><span>萌点</span></div><div>女仆</div>';
    }
    return '';
  };
  return { lookup, calls };
}

test('CharacterLookup：saber/hanser/泠鸢yousa 正确归类，多角色合并与提示词/文案', async () => {
  const { lookup } = makeCuratedLookup();

  const saber = await lookup.lookup('Saber 海边');
  assert.equal(saber.found, true);
  assert.equal(saber.title, '阿尔托莉雅·潘德拉贡');
  assert.equal(saber.genderTag, '1girl');
  assert.equal(saber.series.en, 'fate');
  assert.equal(saber.series.label, 'Fate系列');
  assert.ok(saber.characterTags.includes('saber (fate)'));
  assert.equal(saber.characterTags.includes('1boy'), false);
  assert.ok(saber.appearanceTags.includes('blonde hair'));
  assert.ok(saber.appearanceTags.includes('green eyes'));
  assert.equal(saber.appearanceTags.includes('beach'), false); // 场景词不混入角色外观

  const hanser = await lookup.lookup('憨色');
  assert.equal(hanser.title, 'Hanser');
  assert.equal(hanser.primaryName, 'Hanser');
  assert.match(hanser.series.label, /B站/);
  assert.ok(hanser.characterTags.includes('hanser (vtuber)'));
  assert.ok(hanser.characterTags.includes('virtuareal'));
  assert.ok(hanser.appearanceTags.includes('yellow eyes'));

  const yousa = await lookup.lookup('冷鸟');
  assert.equal(yousa.title, '泠鸢yousa');
  assert.match(yousa.series.label, /B站/);
  assert.ok(yousa.characterTags.includes('yousa'));
  assert.ok(yousa.appearanceTags.includes('red eyes'));

  const rem = await lookup.lookup('雷姆');
  assert.equal(rem.primaryName, 'Rem');
  assert.equal(rem.series.en, 're:zero');
  assert.ok(rem.characterTags.includes('rem (re:zero)'));

  const multi = await lookup.lookup('saber 泠鸢yousa hanser 婚礼');
  assert.equal(multi.found, true);
  assert.equal(multi.multi, true);
  assert.equal(multi.characters.length, 3);
  assert.equal(multi.genderTag, '3girls');
  assert.deepEqual(
    multi.characters.map((item) => item.title),
    ['阿尔托莉雅·潘德拉贡', '泠鸢yousa', 'Hanser'],
  );
  assert.ok(multi.characterTags.includes('saber (fate)'));
  assert.ok(multi.characterTags.includes('yousa'));
  assert.ok(multi.characterTags.includes('hanser (vtuber)'));

  const preset = getImageModelPreset('noobai-xl-vpred');
  const local = buildDeterministicPrompt({ topic: 'saber 泠鸢yousa hanser 婚礼', profile: multi, preset });
  assert.match(local.prompt, /3girls/);
  assert.match(local.prompt, /saber \(fate\)/);
  assert.match(local.prompt, /yousa/);
  assert.match(local.prompt, /hanser \(vtuber\)/);
  assert.match(local.prompt, /wedding/);
  assert.match(local.prompt, /multiple girls/);
  assert.equal(local.prompt.includes('solo'), false);

  const llm = buildLlmPromptMessages({ topic: 'saber 泠鸢yousa hanser 婚礼', profile: multi, preset, localPrompt: local });
  assert.match(llm[0].content, /multiple verified characters/i);
  assert.match(llm[1].content, /"characters":\[/);
  assert.match(llm[1].content, /hanser \(vtuber\)/);

  const final = composeFinalPrompt({
    topic: 'saber 泠鸢yousa hanser 婚礼',
    profile: multi,
    preset,
    localPrompt: local,
    llmTags: {
      characterTags: ['solo', '1girl', 'yousa'],
      sceneTags: ['wedding', '2girls'],
      extraTags: [],
      qualityTags: [],
    },
  });
  assert.match(final.prompt, /3girls/);
  assert.equal(final.prompt.includes('1girl'), false);
  assert.equal(final.prompt.includes('solo'), false);
  assert.match(final.prompt, /wedding/);

  const caption = formatDrawResultCaption({
    topic: 'saber 泠鸢yousa hanser 婚礼',
    profile: multi,
    modelShort: 'NoobAI-XL V-Pred',
    width: 832,
    height: 1216,
    seed: 123,
    elapsedMs: 81000,
  });
  assert.match(caption, /阿尔托莉雅·潘德拉贡/);
  assert.match(caption, /Fate系列/);
  assert.match(caption, /泠鸢yousa/);
  assert.match(caption, /Hanser/);
  assert.match(caption, /B站 · VirtuaReal/);
  assert.equal(caption.includes('undefined'), false);
});

test('自然语言画图解析与 Brain 分流（不调用模型）；错误提示脱敏并引导联系主人', async () => {
  assert.deepEqual(parseNaturalDrawRequest('帮我画一张芙宁娜 海边泳装'), { topic: '芙宁娜 海边泳装' });
  assert.deepEqual(parseNaturalDrawRequest('大肥鱼画一张 saber 海边', { aliases: ['大肥鱼'] }), {
    topic: 'saber 海边',
  });
  assert.deepEqual(parseNaturalDrawRequest('画个 泠鸢yousa hanser 婚礼'), { topic: '泠鸢yousa hanser 婚礼' });
  assert.equal(parseNaturalDrawRequest('画风挺好看的'), null);
  assert.equal(parseNaturalDrawRequest('画画真难'), null);
  assert.equal(parseNaturalDrawRequest('画饼'), null);
  assert.equal(parseNaturalDrawRequest('生成一段 Python 代码'), null);
  assert.equal(parseNaturalDrawRequest('/画图 芙宁娜'), null);

  const submitted = [];
  const never = new Promise(() => {});
  const fakeGenerator = {
    preset: { shortLabel: 'NoobAI-XL V-Pred' },
    submit({ topic, senderKey }) {
      submitted.push({ topic, senderKey });
      return { id: `img-nat-${submitted.length}`, ahead: 0, topic, preset: 'noobai-xl-vpred', promise: never };
    },
  };
  const { brain, sessions, llm } = makeBrain({ imageGenerator: fakeGenerator });
  const res = await brain.handle(c2cEvent('帮我画一张芙宁娜 海边泳装'));
  assert.equal(res.meta.command, 'draw');
  assert.equal(res.meta.natural, true);
  assert.ok(res.pendingImage?.promise);
  assert.match(res.reply, /后台绘制/);
  assert.equal(submitted[0].topic, '芙宁娜 海边泳装');
  assert.equal(llm.chatCalls().length, 0);
  const session = await sessions.load('c2c', 'owner-1');
  assert.equal(session.messages.at(-1).role, 'assistant');
  assert.match(session.messages.at(-1).content, /收到/);

  const chat = await brain.handle(c2cEvent('画风挺好看的'));
  assert.notEqual(chat?.meta?.command, 'draw');
  assert.equal(submitted.length, 1);

  const group = await brain.handle(groupEvent('大肥鱼 画一张 saber 海边', { mentioned: false }));
  assert.equal(group.meta.command, 'draw');
  assert.equal(group.meta.natural, true);
  assert.equal(submitted.length, 2);
  assert.equal(submitted[1].topic, 'saber 海边');

  // 提交画图任务时的任意底层错误也不能把机主路径/用户名发到 QQ
  const throwingGenerator = {
    preset: { shortLabel: 'NoobAI-XL V-Pred' },
    submit() {
      throw new Error('boom C:\\Users\\Zhuoran Tian\\.cache\\secret\\model');
    },
  };
  const { brain: failingBrain } = makeBrain({ imageGenerator: throwingGenerator });
  const failed = await failingBrain.handle(c2cEvent('/画图 芙宁娜'));
  assert.equal(failed.meta.error, true);
  assert.match(failed.reply, /画图失败/);
  assert.match(failed.reply, /联系主人处理/);
  assert.equal(/Zhuoran|Users|secret|C:\\/i.test(failed.reply), false);

  // 通用脱敏：home 路径、allowlist openid、密钥都不能出现在错误文案
  const redacted = redactSensitiveText('C:\\Users\\Zhuoran Tian\\x owner-secret-1234', {
    config: { qq: { ownerOpenIds: ['owner-secret-1234'] }, llm: { apiKey: 'sk-secret-123456' } },
  });
  assert.equal(/Zhuoran|Users|owner-secret-1234/.test(redacted), false);
  assert.match(redacted, /~/);
  const redactedOtherDrive = redactSensitiveText(
    '失败 E:\\GitHub_SYNC\\MyBigFeiyu\\logs\\app.log 和 C:\\CodeEnv\\python.exe file:///E:/secret/a.txt',
  );
  assert.equal(/GitHub_SYNC|MyBigFeiyu|CodeEnv|secret|file:\/\//.test(redactedOtherDrive), false);
  assert.match(redactedOtherDrive, /<路径>/);
  const safeError = formatDrawError(
    new ImageDrawError('绘图失败：C:\\Users\\Zhuoran Tian\\noobai-xl-vpred load failed', { code: 'WORKER_FAILED' }),
  );
  assert.match(safeError, /联系主人处理/);
  assert.equal(/Zhuoran|Users|noobai|C:\\/i.test(safeError), false);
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
  assert.match(calls[0].content, /显存不足/);
  assert.match(calls[0].content, /联系主人处理/);

  // 底层报错带机主用户名/路径时，发到 QQ 的提示必须完全脱敏
  calls.length = 0;
  await schedulePendingDrawDelivery({
    bot,
    target,
    pending: {
      jobId: 'img-3',
      promise: Promise.reject(
        new Error('绘图失败：加载模型 C:\\Users\\Zhuoran Tian\\.cache\\mybigfeiyu\\image-models\\noobai-xl-vpred 失败'),
      ),
    },
    config: { ...config, qq: { ...config.qq, ownerOpenIds: ['owner-secret-openid'], c2cAllowlist: ['friend-secret-openid'] } },
    replyLimiter,
    logger: { info() {}, warn() {}, error() {} },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].type, 'text');
  assert.match(calls[0].content, /画图失败/);
  assert.match(calls[0].content, /联系主人处理/);
  assert.equal(/Zhuoran|Users|noobai|C:\\/i.test(calls[0].content), false);
  assert.equal(calls[0].content.includes('owner-secret-openid'), false);
});

test('ImageDrawService + GpuScheduler：3 张 GPU 并行渲染最多 3 个任务，每卡同时只跑 1 个', async () => {
  const tmp = makeTempDir();
  const config = makeReadyConfig(tmp, { maxQueue: 8, useLlmPrompt: false });
  const nodes = [
    { id: 'local', label: '本地 RTX', transport: 'local', priority: 0, capabilities: ['image', 'voice'] },
    { id: 'server1', label: 'V100', transport: 'ssh', host: '1110-1-tzr', priority: 1, capabilities: ['image'] },
    { id: 'server2', label: '3090', transport: 'ssh', host: '1110-2-tzr', priority: 2, capabilities: ['image'] },
  ];
  const scheduler = new GpuScheduler({
    nodes,
    probeNode: async () => ({ ok: true, utilization: 0, freeMb: 23000, totalMb: 24576, at: Date.now() }),
    probeCacheMs: 0,
    probeIntervalMs: 30,
    idleUtilPct: 15,
    minFreeMb: { image: 2500, voice: 1500 },
  });
  let active = 0;
  let maxActive = 0;
  const perNodeActive = new Map();
  let maxPerNode = 0;
  const service = new ImageDrawService({
    config,
    scheduler,
    lookup: { async lookup() { return fakeProfile; } },
    workerRunner: async (payload, _job, svc, node) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      const next = (perNodeActive.get(node.id) || 0) + 1;
      perNodeActive.set(node.id, next);
      maxPerNode = Math.max(maxPerNode, next);
      await new Promise((resolve) => setTimeout(resolve, 25));
      perNodeActive.set(node.id, (perNodeActive.get(node.id) || 1) - 1);
      active -= 1;
      const outputPath =
        node?.transport === 'ssh' ? path.join(svc.outDir, `${_job.id}.png`) : payload.output;
      fs.mkdirSync(path.dirname(outputPath), { recursive: true });
      fs.writeFileSync(outputPath, Buffer.from([137, 80, 78, 71, 1, 2, 3, 4]));
      return { ok: true, width: payload.width, height: payload.height, gpu_mode: 'resident' };
    },
  });
  assert.equal(service.maxParallel, 3);
  const jobs = ['一', '二', '三', '四', '五'].map((topic) =>
    service.submit({ topic: `芙宁娜 ${topic}`, senderKey: topic }),
  );
  const results = await Promise.all(jobs.map((job) => job.promise));
  assert.equal(results.length, 5);
  assert.equal(maxActive, 3);
  assert.equal(maxPerNode, 1);
  assert.equal(new Set(results.map((item) => item.gpuNode)).size, 3);
  assert.ok(results.every((item) => fs.existsSync(item.path)));
  service.stop();
  scheduler.stop();
});

test('ImageDrawService 远端 SSH 画图命令：flock/超时/路径展开、base64 结果落盘与 GPU_BUSY 识别', async () => {
  const tmp = makeTempDir();
  const config = makeReadyConfig(tmp, { useLlmPrompt: false });
  const node = {
    id: 'server1',
    label: 'V100',
    transport: 'ssh',
    host: '1110-1-tzr',
    port: 2222,
    pythonPath: '~/mybigfeiyu-gpu/venv/bin/python',
    workerScript: '~/mybigfeiyu-gpu/scripts/image/generate.py',
    modelDir: '~/mybigfeiyu-gpu/models/noobai-xl-vpred',
  };
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const makeFakeSpawn = (closeCode, payloadObj) => {
    const record = {};
    const spawnImpl = (command, args, opts) => {
      record.command = command;
      record.args = args;
      record.opts = opts;
      const child = new EventEmitter();
      child.stdout = new EventEmitter();
      child.stderr = new EventEmitter();
      child.stdout.setEncoding = () => {};
      child.stderr.setEncoding = () => {};
      child.stdin = {
        on() {},
        end(json) {
          record.payload = JSON.parse(json);
          setImmediate(() => {
            if (payloadObj) child.stdout.emit('data', JSON.stringify(payloadObj));
            child.emit('close', closeCode);
          });
        },
      };
      return child;
    };
    return { spawnImpl, record };
  };

  const { spawnImpl, record } = makeFakeSpawn(0, {
    ok: true,
    output: '/tmp/mybigfeiyu-job-remote.png',
    width: 832,
    height: 1216,
    gpu_mode: 'resident',
    image_base64: png.toString('base64'),
  });
  const service = new ImageDrawService({
    config,
    lookup: { async lookup() { return fakeProfile; } },
    spawnImpl,
  });
  const cmd = service.buildRemoteCommand(node, 600000);
  assert.equal(cmd.command, 'ssh');
  assert.ok(cmd.args.includes('BatchMode=yes'));
  assert.ok(cmd.args.includes('-p'));
  assert.ok(cmd.args.includes('2222'));
  assert.equal(cmd.args.at(-2), '1110-1-tzr');
  const remoteShell = cmd.args.at(-1);
  assert.match(remoteShell, /flock -n -E 75 '\/tmp\/mybigfeiyu-gpu\.lock'/);
  assert.match(remoteShell, /timeout -k 10 615 "\$HOME\/mybigfeiyu-gpu\/venv\/bin\/python"/);
  assert.match(remoteShell, /"\$HOME\/mybigfeiyu-gpu\/scripts\/image\/generate\.py"/);
  assert.match(remoteShell, /OMP_NUM_THREADS=1/);

  const outputPath = path.join(tmp, 'remote-result.png');
  const result = await service.runRemoteWorker(
    {
      model_dir: node.modelDir,
      prompt: 'safe, 1girl',
      output: '/tmp/mybigfeiyu-job-remote.png',
      emit_base64: true,
      delete_output: true,
    },
    { id: 'job-remote' },
    node,
    outputPath,
  );
  assert.equal(record.command, 'ssh');
  assert.equal(record.payload.emit_base64, true);
  assert.equal(record.payload.delete_output, true);
  assert.equal(record.payload.model_dir, node.modelDir);
  assert.equal(result.output, outputPath);
  assert.equal(result.width, 832);
  assert.deepEqual(fs.readFileSync(outputPath), png);
  service.stop();

  const busy = makeFakeSpawn(75, null);
  const busyService = new ImageDrawService({
    config,
    lookup: { async lookup() { return fakeProfile; } },
    spawnImpl: busy.spawnImpl,
  });
  await assert.rejects(
    () =>
      busyService.runRemoteWorker(
        { model_dir: node.modelDir, prompt: 'safe', output: '/tmp/x.png' },
        { id: 'job-busy' },
        node,
        path.join(tmp, 'busy.png'),
      ),
    (err) => err.code === 'GPU_BUSY' && err.nodeBusy === true,
  );
  busyService.stop();
});

test('VoiceService 使用 GPU 调度器申请 voice 槽位（仅本地卡可执行唱歌）', async () => {
  const tmp = makeTempDir();
  const { VoiceService } = await import('../src/voice.js');
  const submitted = [];
  const scheduler = {
    hasCapability: (kind) => kind === 'voice',
    submit(kind, fn, opts) {
      submitted.push({ kind, opts });
      return Promise.resolve().then(() => fn({ id: 'local', label: '本地 GPU' }));
    },
  };
  const service = new VoiceService({
    logger: null,
    outDir: path.join(tmp, 'voice'),
    pythonPath: path.join(tmp, 'python.exe'),
    workerScript: path.join(tmp, 'sing_worker.py'),
    modelPath: path.join(tmp, 'model.pth'),
    indexPath: path.join(tmp, 'model.index'),
    scheduler,
  });
  service.assertAvailable = () => ({});
  service.resolveProfile = () => ({ id: 'hanser', name: 'hanser', modelFile: 'hanser.pth' });
  service.getDefaultProfile = () => ({ id: 'hanser', name: 'hanser', modelFile: 'hanser.pth' });
  service.readCache = async () => null;
  service.generate = async () => ({
    path: path.join(tmp, 'voice.silk'),
    durationSec: 30,
    cached: false,
    voiceId: 'hanser',
    voiceName: 'hanser',
  });
  const result = await service.sing('晴天');
  assert.equal(result.path, path.join(tmp, 'voice.silk'));
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0].kind, 'voice');
  assert.equal(submitted[0].opts.label, 'voice:晴天');
});
