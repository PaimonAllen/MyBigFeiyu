import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { StickerStore, extractStickerMarker } from '../src/stickers/sticker-store.js';

function makeStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-stickers-'));
  const items = [
    {
      id: '大肥鱼/101_吃瓜',
      pack: '大肥鱼',
      name: '吃瓜',
      file: 'gif/1.gif',
      emotion: '搞怪',
      tags: ['吃瓜', '围观', '看戏'],
      use: '围观热闹时',
      desc: '大肥鱼捧着西瓜看戏',
    },
    {
      id: '大肥鱼/102_开心',
      pack: '大肥鱼',
      name: '开心',
      file: 'gif/2.gif',
      emotion: '开心',
      tags: ['开心', '庆祝', '好耶'],
      use: '开心庆祝时',
      desc: '大肥鱼开心地蹦跳',
    },
    {
      id: '大肥鱼/103_晚安',
      pack: '大肥鱼',
      name: '晚安',
      file: 'gif/3.gif',
      emotion: '疲惫',
      tags: ['晚安', '睡觉', '休息'],
      use: '准备睡觉时',
      desc: '大肥鱼盖着被子睡觉',
    },
    {
      id: '大肥鱼/104_贴贴',
      pack: '大肥鱼',
      name: '贴贴',
      file: 'gif/4.gif',
      emotion: '喜欢',
      tags: ['贴贴', '抱抱', '撒娇'],
      use: '想和对方亲近时',
      desc: '大肥鱼抱住对方',
    },
    {
      id: '大肥鱼/106_摸鱼',
      pack: '大肥鱼',
      name: '摸鱼',
      file: 'gif/6.gif',
      emotion: '搞怪',
      tags: ['摸鱼', '偷懒', '划水'],
      use: '想摸鱼偷懒时',
      desc: '大肥鱼躺着摸鱼',
    },
    {
      id: '大肥鱼和GPT娘/105_双人整活',
      pack: '大肥鱼和GPT娘',
      name: '双人整活',
      file: 'gif/5.gif',
      emotion: '搞怪',
      tags: ['GPT', '整活'],
      use: '和GPT娘一起整活时',
      desc: '大肥鱼和GPT娘互动整活',
    },
    {
      id: '电棍/急眼',
      pack: '电棍',
      name: '急眼',
      file: 'gif/7.gif',
      emotion: '生气',
      tags: ['急眼', '红温', '破防', '生气'],
      use: '急眼红温时',
      desc: '电棍急眼抓狂',
    },
    {
      id: '电棍/可爱滴捏',
      pack: '电棍',
      name: '可爱滴捏',
      file: 'gif/8.gif',
      emotion: '卖萌',
      tags: ['可爱', '卖萌', '滴捏'],
      use: '夸可爱时',
      desc: '电棍配字可爱滴捏',
    },
  ];
  for (const item of items) {
    const file = path.join(dir, ...item.file.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from('GIF89a'));
  }
  fs.writeFileSync(
    path.join(dir, 'catalog.json'),
    JSON.stringify({
      source: 'unit-test',
      author: 'tester',
      site: 'https://example.test',
      license: 'test-only',
      stickers: items,
    }),
  );
  return new StickerStore({ dir });
}

test('extractStickerMarker 提取并剥离表情标记，支持中英文与全角冒号', () => {
  assert.deepEqual(extractStickerMarker('好耶～[表情:开心]'), { text: '好耶～', query: '开心' });
  assert.deepEqual(extractStickerMarker('[sticker：摸鱼]\n今天先这样'), { text: '今天先这样', query: '摸鱼' });
  assert.deepEqual(extractStickerMarker('[表情:吃瓜]  '), { text: '', query: '吃瓜' });
  assert.deepEqual(extractStickerMarker('没有标记的回复'), { text: '没有标记的回复', query: '' });
  assert.deepEqual(extractStickerMarker('第一行\n\n[表情:开心]\n'), { text: '第一行', query: '开心' });
  assert.deepEqual(extractStickerMarker('[表情:吃瓜][表情:晚安]'), { text: '', query: '晚安' });
});

test('StickerStore 加载目录、跳过缺失文件并可按情绪/同义词/标签/ID 检索', async () => {
  const store = makeStore();
  const missingDir = path.dirname(store.dir);
  // 额外写一个文件缺失的条目验证跳过
  const catalogPath = path.join(store.dir, 'catalog.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  catalog.stickers.push({
    id: '大肥鱼/999_缺失',
    pack: '大肥鱼',
    name: '缺失',
    file: 'gif/missing.gif',
    emotion: '开心',
    tags: ['开心'],
  });
  fs.writeFileSync(catalogPath, JSON.stringify(catalog));
  await store.load();
  assert.equal(store.available, true);
  assert.equal(store.count, 8);
  assert.equal(store.catalogInfo.author, 'tester');
  assert.ok(missingDir);

  assert.equal(store.pick('吃瓜').id, '大肥鱼/101_吃瓜');
  assert.equal(store.pick('摸鱼').id, '大肥鱼/106_摸鱼');
  assert.equal(store.pick('贴贴').id, '大肥鱼/104_贴贴');
  assert.equal(store.pick('高兴').id, '大肥鱼/102_开心'); // 同义词 → 开心
  assert.equal(store.pick('困').id, '大肥鱼/103_晚安'); // 同义词 → 疲惫/晚安
  assert.equal(store.pick('大肥鱼/102_开心').id, '大肥鱼/102_开心'); // 精确 ID
  assert.equal(store.pick('GPT').id, '大肥鱼和GPT娘/105_双人整活'); // 双人套组按关键词命中
  assert.equal(store.pick('GPT娘').pack, '大肥鱼和GPT娘');
  assert.equal(store.pick('ChatGPT').pack, '大肥鱼和GPT娘');
  assert.equal(store.pick('GPT娘 整活').id, '大肥鱼和GPT娘/105_双人整活');
  assert.equal(store.pick('整活').pack, '大肥鱼'); // 普通关键词默认只用单人表情
  assert.equal(store.pick('整活', { context: '他们在聊GPT娘' }).pack, '大肥鱼'); // 语境提到其它套组不抢默认套组

  // 电棍套组：/表情 电棍 xxx 或 /表情 Otto xxx 只从电棍套组挑
  assert.equal(store.pick('电棍').pack, '电棍');
  assert.equal(store.pick('电棍 急眼').id, '电棍/急眼');
  assert.equal(store.pick('电棍 可爱').id, '电棍/可爱滴捏');
  assert.equal(store.pick('Otto 红温').id, '电棍/急眼');
  assert.equal(store.pick('急眼').pack, '大肥鱼'); // 不带套组关键词时默认不混入电棍
  assert.equal(store.pick('急眼', { context: '群里在聊电棍' }).pack, '大肥鱼'); // 语境提到电棍也不抢默认套组

  // 最近用过的会被避开（没有其他同分强匹配时改挑其他表情）
  const next = store.pick('吃瓜', { excludeIds: ['大肥鱼/101_吃瓜'] });
  assert.notEqual(next.id, '大肥鱼/101_吃瓜');
  assert.equal(next.pack, '大肥鱼');

  // 关键词完全匹配不到时：从单人套组里随机挑一张，不优先双人套组
  const randomPick = store.pick('完全未知的词xyz', { random: () => 0 });
  assert.equal(randomPick.pack, '大肥鱼');
  assert.equal(randomPick.path.endsWith('.gif'), true);

  // 语境词可以辅助匹配（“好耶” → 开心标签）
  const ctxPick = store.pick('', { context: '好耶好耶', random: () => 0 });
  assert.equal(ctxPick.id, '大肥鱼/102_开心');

  assert.equal(new StickerStore({ dir: missingDir }).pick('吃瓜'), null);
});

test('StickerStore 支持从根目录扫描多个套组子目录（catalog.json）', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-multi-'));
  const writePack = (folder, items) => {
    const base = path.join(root, folder);
    fs.mkdirSync(path.join(base, 'media'), { recursive: true });
    for (const item of items) {
      fs.writeFileSync(path.join(base, ...item.file.split('/')), Buffer.from('GIF89a'));
    }
    fs.writeFileSync(path.join(base, 'catalog.json'), JSON.stringify({ source: folder, stickers: items }));
  };
  writePack('fish', [
    {
      id: '大肥鱼/吃瓜',
      pack: '大肥鱼',
      name: '吃瓜',
      file: 'media/a.gif',
      emotion: '搞怪',
      tags: ['吃瓜'],
      use: '吃瓜时',
    },
  ]);
  writePack('otto', [
    {
      id: '电棍/红温',
      pack: '电棍',
      name: '红温',
      file: 'media/b.gif',
      emotion: '生气',
      tags: ['红温', '急眼'],
      use: '红温时',
    },
  ]);
  writePack('kaguya', [
    {
      id: '超时空辉夜姬/辉夜姬-0001',
      pack: '超时空辉夜姬',
      name: '辉夜姬-0001',
      file: 'media/c.gif',
      emotion: '卖萌',
      tags: ['超时空辉夜姬', '辉夜姬', '超かぐや姫', '可爱', '贴贴'],
      use: '聊到超时空辉夜姬时',
    },
    {
      id: '超时空辉夜姬/辉夜姬-0002',
      pack: '超时空辉夜姬',
      name: '辉夜姬-0002',
      file: 'media/d.gif',
      emotion: '生气',
      tags: ['超时空辉夜姬', '辉夜姬', '超かぐや姫', '生气', '气鼓鼓'],
      use: '聊到超时空辉夜姬时',
    },
  ]);
  writePack('hachimi', [
    {
      id: '哈基米/比心',
      pack: '哈基米',
      name: '比心',
      file: 'media/e.gif',
      emotion: '喜欢',
      tags: ['哈基米', 'Gemini娘', '猫猫', '猫娘', '比心', '可爱', '贴贴'],
      use: '比心时',
    },
  ]);
  writePack('nailong', [
    {
      id: '奶龙/抽象大笑',
      pack: '奶龙',
      name: '抽象大笑',
      file: 'media/f.gif',
      emotion: '大笑',
      tags: ['奶龙', '奶蛙', '小奶龙', 'Nailong', 'Naiwa', '大笑', '捧腹', '抽象'],
      use: '奶龙捧腹大笑时',
    },
    {
      id: '奶龙/无语凝噎',
      pack: '奶龙',
      name: '无语凝噎',
      file: 'media/g.gif',
      emotion: '无语',
      tags: ['奶龙', '奶蛙', '无语', '沉默', '服了'],
      use: '奶龙无语时',
    },
  ]);
  writePack('weiwei', [
    {
      id: '维维/自信',
      pack: '维维',
      name: '我觉得这就是一种自信',
      file: 'media/h.png',
      emotion: '自信',
      tags: ['维维', 'VV', '张维为', '张维维', '自信', '我觉得这就是一种自信'],
      text: '我觉得这就是一种自信',
      use: '维维自信表情',
    },
    {
      id: '维维/迎头痛击',
      pack: '维维',
      name: '要给他迎头痛击',
      file: 'media/i.png',
      emotion: '生气',
      tags: ['维维', 'VV', '张维为', '迎头痛击', '生气'],
      text: '要给他迎头痛击',
      use: '维维生气表情',
    },
  ]);
  const store = new StickerStore({ dir: root });
  await store.load();
  assert.equal(store.count, 9);
  assert.equal(store.catalogMetas.length, 6);
  assert.equal(store.pick('吃瓜').pack, '大肥鱼');
  assert.equal(store.pick('电棍 红温').pack, '电棍');
  assert.equal(store.pick('电棍 红温').name, '红温');
  assert.equal(store.pick('超时空辉夜姬 可爱').pack, '超时空辉夜姬');
  assert.equal(store.pick('超时空辉夜姬 可爱').name, '辉夜姬-0001'); // 按二级标签准确命中
  assert.equal(store.pick('辉夜姬 生气').name, '辉夜姬-0002');
  assert.equal(store.pick('辉夜姬 贴贴').pack, '超时空辉夜姬');
  assert.equal(store.pick('kaguya').pack, '超时空辉夜姬');
  assert.equal(store.pick('可爱').pack, '大肥鱼'); // 没带套组关键词时不混入

  // 奶龙/奶蛙套组：关键词与别名触发，且不影响默认套组
  assert.equal(store.pick('奶龙 大笑').pack, '奶龙');
  assert.equal(store.pick('奶龙 大笑').name, '抽象大笑');
  assert.equal(store.pick('乃龙').pack, '奶龙');
  assert.equal(store.pick('奶蛙 无语').name, '无语凝噎');
  assert.equal(store.pick('小奶龙 捧腹').pack, '奶龙');
  assert.equal(store.pick('nailong 无语').pack, '奶龙');
  assert.equal(store.pick('naiwa 抽象').pack, '奶龙');
  assert.equal(store.pick('可爱').pack, '大肥鱼');

  // 维维（张维为 / VV）套组：关键词与别名触发
  assert.equal(store.pick('维维 自信').pack, '维维');
  assert.equal(store.pick('维维 自信').name, '我觉得这就是一种自信');
  assert.equal(store.pick('VV 自信').pack, '维维');
  assert.equal(store.pick('vv 迎头痛击').name, '要给他迎头痛击');
  assert.equal(store.pick('张维为 自信').pack, '维维');
  assert.equal(store.pick('张维维 迎头痛击').pack, '维维');
  assert.equal(store.pick('维为 自信').pack, '维维');
  assert.equal(store.pick('可爱').pack, '大肥鱼');

  // defaultPack 可随当前人设切换
  assert.equal(store.pick('可爱', { defaultPack: '哈基米' }).pack, '哈基米');
  assert.equal(store.pick('可爱', { defaultPack: '哈基米' }).name, '比心');
  assert.equal(store.pick('大肥鱼 吃瓜', { defaultPack: '哈基米' }).pack, '大肥鱼');
  assert.equal(store.pick('哈基米 贴贴', { defaultPack: '大肥鱼' }).pack, '哈基米');

  // pickMany：批量挑不重复的表情；带关键词严格只取命中的，套组名/空关键词则随机挑
  const many = store.pickMany('奶龙', 5, { random: () => 0 });
  assert.equal(many.length, 2);
  assert.equal(new Set(many.map((s) => s.id)).size, 2);
  assert.ok(many.every((s) => s.pack === '奶龙'));
  const laugh = store.pickMany('奶龙 大笑', 5, { random: () => 0 });
  assert.equal(laugh.length, 1);
  assert.equal(laugh[0].name, '抽象大笑');
  const defaultBatch = store.pickMany('', 3, { defaultPack: '大肥鱼', random: () => 0 });
  assert.equal(defaultBatch.length, 1); // 该测试固件的默认套组只有 1 张
  assert.ok(defaultBatch.every((s) => s.pack === '大肥鱼'));
  assert.ok(store.pickMany('', 100, { defaultPack: '奶龙', random: () => 0 }).length <= 30);
  assert.equal(store.pickMany('维维', 5, { random: () => 0 }).length, 2);
  assert.equal(store.pickMany('维维 自信', 5, { random: () => 0 }).length, 1);
});

test('切换人设后默认套组优先：旧套组名字精确命中/语境提到也有人设隔离，显式套组仍可切换', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-hachimi-pack-'));
  const writePack = (folder, items) => {
    const base = path.join(root, folder);
    fs.mkdirSync(path.join(base, 'media'), { recursive: true });
    for (const item of items) {
      fs.writeFileSync(path.join(base, ...item.file.split('/')), Buffer.from('GIF89a'));
    }
    fs.writeFileSync(path.join(base, 'catalog.json'), JSON.stringify({ source: folder, stickers: items }));
  };
  writePack('hachimi', [
    {
      id: '哈基米/瑟瑟发抖',
      pack: '哈基米',
      name: '瑟瑟发抖',
      file: 'media/a.gif',
      emotion: '害怕',
      tags: ['哈基米', '害怕', '瑟瑟发抖'],
      use: '害怕时',
      desc: '哈基米瑟瑟发抖',
    },
  ]);
  writePack('nekowhale', [
    {
      id: '大肥鱼/害怕',
      pack: '大肥鱼',
      name: '害怕',
      file: 'media/b.gif',
      emotion: '害怕',
      tags: ['大肥鱼', '害怕'],
      use: '害怕时',
      desc: '大肥鱼害怕',
    },
  ]);
  const store = new StickerStore({ dir: root });
  await store.load();

  // 哈基米人设：即使大肥鱼有同名表情且回复/语境出现「吃大肥鱼」「本哈基米」，也只用哈基米套组
  const picked = store.pick('害怕', {
    defaultPack: '哈基米',
    context: '主人要吃大肥鱼\n本哈基米有点害怕[表情:害怕]',
    random: () => 0,
  });
  assert.equal(picked.pack, '哈基米');
  assert.equal(picked.name, '瑟瑟发抖');
  // 默认套组没有匹配时也只回退当前默认套组，不混入旧套组
  const fallback = store.pick('完全未知词', {
    defaultPack: '哈基米',
    context: '大肥鱼来一个',
    random: () => 0,
  });
  assert.equal(fallback.pack, '哈基米');

  // 明确指定其它套组时仍可切换
  const explicitFish = store.pick('大肥鱼 害怕', { defaultPack: '哈基米' });
  assert.equal(explicitFish.pack, '大肥鱼');
  assert.equal(explicitFish.name, '害怕');
  const explicitHachimi = store.pick('哈基米 害怕', { defaultPack: '大肥鱼' });
  assert.equal(explicitHachimi.pack, '哈基米');
});

test('瑞了么套组：关键词与别名触发，可随机挑一张或批量挑不重复原图', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-ruileme-'));
  const items = [1, 2, 3].map((n) => ({
    id: `瑞了么/rlm-00${n}`,
    pack: '瑞了么',
    name: `瑞了么-00${n}`,
    file: `media/rlm-00${n}.jpg`,
    emotion: '卖萌',
    tags: ['瑞了么', '瑞了吗', '瑞幸', '原图', '卖萌', '可爱', 'ruileme'],
    use: '瑞了吗？请你喝！瑞幸联动表情包合集',
  }));
  const base = path.join(root, 'ruileme');
  fs.mkdirSync(path.join(base, 'media'), { recursive: true });
  for (const item of items) {
    fs.writeFileSync(path.join(base, item.file), Buffer.from('fake-jpeg'));
  }
  fs.writeFileSync(path.join(base, 'catalog.json'), JSON.stringify({ source: 'test', stickers: items }));
  const store = new StickerStore({ dir: base });
  await store.load();
  assert.equal(store.count, 3);
  for (const query of ['瑞了么', '瑞了吗', '瑞幸', 'ruileme', 'ruilema', '瑞了么 可爱', '瑞幸 卖萌']) {
    const picked = store.pick(query, { random: () => 0 });
    assert.equal(picked?.pack, '瑞了么', query);
  }
  const batch = store.pickMany('瑞了么', 3, { random: () => 0 });
  assert.equal(batch.length, 3);
  assert.equal(new Set(batch.map((s) => s.id)).size, 3);
  assert.ok(batch.every((s) => s.pack === '瑞了么'));
});
