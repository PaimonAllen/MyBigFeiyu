import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GALGAME_BRANDS,
  isGalgameBrandKeyword,
  resolveGalgameBrand,
} from '../src/galgame-brands.js';

test('Galgame 制作社识别：中/日/英与常见误读都映射到正确品牌', () => {
  assert.ok(GALGAME_BRANDS.length >= 25);
  const yoru = resolveGalgameBrand('夜羊社');
  assert.equal(yoru.brand.id, 'yoru-no-hitsuji');
  assert.equal(yoru.brand.brand, '夜のひつじ');
  assert.equal(yoru.primaryKeyword, '夜のひつじ');
  assert.deepEqual(yoru.pixivTerms.slice(0, 3), ['夜のひつじ', '夜羊社', '毎日キスしてロリータ']);
  assert.ok(yoru.extraVariants.includes('夜羊社'));
  assert.equal(yoru.remainder, '');

  for (const alias of ['夜のひつじ', 'よるのひつじ', 'やひつじしゃ', 'Yoru no Hitsuji', 'Night-time Sheep']) {
    const hit = resolveGalgameBrand(alias);
    assert.equal(hit?.brand.id, 'yoru-no-hitsuji', `应识别为夜のひつじ：${alias}`);
    assert.equal(hit.primaryKeyword, '夜のひつじ');
  }

  assert.equal(resolveGalgameBrand('柚子社').brand.id, 'yuzusoft');
  assert.equal(resolveGalgameBrand('ゆずソフト').brand.id, 'yuzusoft');
  assert.equal(resolveGalgameBrand('YUZUSOFT').brand.id, 'yuzusoft');
  assert.equal(resolveGalgameBrand('柚子社').primaryKeyword, 'ゆずソフト');
  assert.ok(resolveGalgameBrand('柚子社').extraVariants.includes('YUZUSOFT'));

  // 八月社的关键不是中文「八月社」标签（Pixiv 仅 5 条），而是日文/英文正式品牌名
  const august = resolveGalgameBrand('八月社');
  assert.equal(august.brand.id, 'august');
  assert.equal(august.primaryKeyword, 'オーガスト');
  assert.ok(august.pixivTerms.includes('オーガスト'));
  assert.ok(august.pixivTerms.includes('AUGUST'));
  assert.equal(resolveGalgameBrand('AUGUST').brand.id, 'august');

  assert.equal(resolveGalgameBrand('戯画').brand.id, 'giga');
  assert.equal(resolveGalgameBrand('戏画').brand.id, 'giga');
  assert.equal(resolveGalgameBrand('型月').brand.id, 'type-moon');
  assert.equal(resolveGalgameBrand('TYPE-MOON').brand.id, 'type-moon');
  assert.equal(resolveGalgameBrand('Key社').brand.id, 'key');
  assert.equal(resolveGalgameBrand('Key').brand.id, 'key');
  assert.equal(resolveGalgameBrand('まどそふと').brand.id, 'madosoft');
  assert.equal(resolveGalgameBrand('窗社').brand.id, 'madosoft');
  assert.equal(resolveGalgameBrand('紫社').brand.id, 'purple-software');
  assert.equal(resolveGalgameBrand('海豹社').brand.id, 'azarashi-soft');
  assert.equal(resolveGalgameBrand('卷心菜社').brand.id, 'cabbage-soft');
  assert.equal(resolveGalgameBrand('猫猫社').brand.id, 'nekoneko-soft');
  assert.equal(resolveGalgameBrand('A社').brand.id, 'alicesoft');
  assert.equal(resolveGalgameBrand('E社').brand.id, 'eushully');
});

test('Galgame 制作社识别：带修饰词/作品名查询可剥离，不误伤普通词与具体角色', () => {
  const withNoise = resolveGalgameBrand('夜羊社 4K 壁纸');
  assert.equal(withNoise?.brand.id, 'yoru-no-hitsuji');
  assert.equal(withNoise.remainder, '');
  assert.equal(withNoise.primaryKeyword, '夜のひつじ');

  const withWork = resolveGalgameBrand('柚子社 千恋万花');
  assert.equal(withWork?.brand.id, 'yuzusoft');
  assert.equal(withWork.remainder, '千恋万花');
  assert.equal(withWork.primaryKeyword, 'ゆずソフト 千恋万花');
  assert.ok(withWork.extraVariants.includes('千恋万花'));

  assert.equal(resolveGalgameBrand('柚子'), null); // 水果词不误判
  assert.equal(resolveGalgameBrand('八月'), null); // 月份不误判
  // 单独的小写英文普通词不误判为品牌（palette 配色 / august 月份）；品牌写法（Palette / AUGUST）仍可命中
  assert.equal(resolveGalgameBrand('palette'), null);
  assert.equal(resolveGalgameBrand('Palette').brand.id, 'palette');
  assert.equal(resolveGalgameBrand('august'), null);
  assert.equal(resolveGalgameBrand('August').brand.id, 'august');
  assert.equal(resolveGalgameBrand('palette 配色'), null);
  assert.equal(resolveGalgameBrand('palette 二次元').brand.id, 'palette');
  assert.equal(resolveGalgameBrand('key'), null);
  assert.equal(resolveGalgameBrand('keyboard'), null); // 英文单词内不误判
  assert.equal(resolveGalgameBrand('原神'), null); // 具体作品/角色仍走原精确检索
  assert.equal(resolveGalgameBrand('芙宁娜'), null);
  const phrased = resolveGalgameBrand('夜羊社 洛丽塔');
  assert.equal(phrased?.brand.id, 'yoru-no-hitsuji');
  assert.equal(phrased.remainder, '洛丽塔');
  assert.equal(isGalgameBrandKeyword('やひつじしゃ'), true);
  assert.equal(isGalgameBrandKeyword('红烧肉'), false);
});
