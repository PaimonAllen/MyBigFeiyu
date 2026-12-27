// 日系 Galgame 制作社/品牌本地识别表：覆盖中文圈常用称呼、日文正式名、英文/罗马字与常见误读。
// 用途：/图图 查询制作社时，优先用「日文正式品牌名 / 代表作品」搜 Pixiv 标签，再用中文名兜底百度/必应，
// 避免把「夜羊社 / 柚子社 / 八月社」等当成普通中文词搜到无关图片或把制作社误当画师名。
//
// 字段说明：
//   brand         用于展示/检索的日文正式品牌名或通用品牌名
//   aliases       匹配用：中文圈称呼、日文名/假名、英文/罗马字、常见误读（不区分大小写与全半角）
//   pixivTerms    按优先级排列的 Pixiv 标签检索词（建议前 3 个最具体；制作社标签太少/歧义大时用代表作品タグ）
//   searchPrimary 百度/必应默认检索词（默认取 brand；英文词有歧义时改用「品牌+作品」或作品名）
//   searchVariants 百度/必应备选检索词（中文圈称呼、英文名、代表作品等，最多取前几个）
const RAW_GALGAME_BRANDS = [
  {
    id: 'yoru-no-hitsuji',
    brand: '夜のひつじ',
    aliases: [
      '夜のひつじ',
      'よるのひつじ',
      '夜羊社',
      '萝莉社',
      '夜绵羊',
      'やひつじしゃ',
      'よひつじしゃ',
      'Yoru no Hitsuji',
      'YoruHitsujiSha',
      'Night-time Sheep',
      'Night Sheep',
    ],
    pixivTerms: ['夜のひつじ', '夜羊社', '毎日キスしてロリータ'],
    searchPrimary: '夜のひつじ',
    searchVariants: ['夜羊社', 'Yoru no Hitsuji'],
  },
  {
    id: 'yuzusoft',
    brand: 'ゆずソフト',
    aliases: ['ゆずソフト', '柚子社', '柚子软', 'YUZUSOFT', 'Yuzusoft', 'Yuzu Soft'],
    pixivTerms: ['ゆずソフト', '千恋＊万花', 'サノバウィッチ'],
    searchPrimary: 'ゆずソフト',
    searchVariants: ['柚子社', 'YUZUSOFT'],
  },
  {
    id: 'august',
    brand: 'オーガスト',
    aliases: ['オーガスト', '八月社', '拔月社', 'オーガスト社', 'AUGUST', 'August'],
    pixivTerms: ['オーガスト', 'AUGUST', '八月社'],
    searchPrimary: 'オーガスト',
    searchVariants: ['八月社', 'AUGUST'],
  },
  {
    id: 'palette',
    brand: 'ぱれっと',
    aliases: ['ぱれっと', 'ぱれっと社', '调色板社', 'Palette'],
    pixivTerms: ['ぱれっと', '9-nine-', 'ましろ色シンフォニー'],
    searchPrimary: 'ぱれっと',
    searchVariants: ['调色板社', 'Palette'],
  },
  {
    id: 'madosoft',
    brand: 'まどそふと',
    aliases: ['まどそふと', 'マドソフト', '窗社', '窗软', 'Madosoft'],
    pixivTerms: ['まどそふと', 'ハミダシクリエイティブ', 'ラズベリーキューブ'],
    searchPrimary: 'まどそふと',
    searchVariants: ['窗社', 'Madosoft'],
  },
  {
    id: 'giga',
    brand: '戯画',
    aliases: ['戯画', '戏画', '戯画社', '戏画社', 'GIGA'],
    pixivTerms: ['戯画', 'パルフェ', 'BALDR SKY'],
    searchPrimary: '戯画',
    searchVariants: ['戏画', 'GIGA'],
  },
  {
    id: 'type-moon',
    brand: 'TYPE-MOON',
    aliases: ['TYPE-MOON', 'Type-Moon', 'Type Moon', 'type moon', 'type-moon', 'タイプムーン', '型月', '型月社'],
    pixivTerms: ['TYPE-MOON', '型月', '月姫'],
    searchPrimary: 'TYPE-MOON',
    searchVariants: ['型月', 'Fate/stay night'],
  },
  {
    id: 'key',
    brand: 'Key',
    aliases: ['Key', 'Key社', 'key社', '键社', 'キー'],
    pixivTerms: ['Summer Pockets', 'CLANNAD', 'Angel Beats!'],
    searchPrimary: 'Key社',
    searchVariants: ['Key', 'CLANNAD'],
  },
  {
    id: 'alicesoft',
    brand: 'アリスソフト',
    aliases: ['アリスソフト', 'ALICESOFT', 'AliceSoft', 'A社', 'a社', '爱丽丝社', '爱丽丝软件'],
    pixivTerms: ['アリスソフト', 'ランス', 'ドーナドーナ'],
    searchPrimary: 'アリスソフト',
    searchVariants: ['A社', 'ALICESOFT'],
  },
  {
    id: 'eushully',
    brand: 'エウシュリー',
    aliases: ['エウシュリー', 'エウシュリー社', 'Eushully', 'E社', 'e社'],
    pixivTerms: ['エウシュリー', '天結いキャッスルマイスター', '封緘のグラセスタ'],
    searchPrimary: 'エウシュリー',
    searchVariants: ['E社', 'Eushully'],
  },
  {
    id: 'nitroplus',
    brand: 'ニトロプラス',
    aliases: ['ニトロプラス', 'ニトロプラス社', 'Nitroplus', 'Nitro Plus', 'N+', 'nitro+'],
    pixivTerms: ['ニトロプラス', '沙耶の唄', '装甲悪鬼村正'],
    searchPrimary: 'ニトロプラス',
    searchVariants: ['Nitroplus', 'N+'],
  },
  {
    id: 'nekoneko-soft',
    brand: 'ねこねこソフト',
    aliases: ['ねこねこソフト', '猫猫社', 'NekoNeko Soft', 'Nekoneko Soft'],
    pixivTerms: ['ねこねこソフト', 'ラムネ', 'narcissu'],
    searchPrimary: 'ねこねこソフト',
    searchVariants: ['猫猫社', 'NekoNeko Soft'],
  },
  {
    id: 'favorite',
    brand: 'FAVORITE',
    aliases: ['FAVORITE', 'Favorite', 'ファヴォリット', 'FAVORITE社'],
    pixivTerms: ['さくら、もゆ。', '星空のメモリア', 'ファヴォリット'],
    searchPrimary: 'さくら、もゆ。',
    searchVariants: ['FAVORITE', '星空のメモリア'],
  },
  {
    id: 'saga-planets',
    brand: 'SAGA PLANETS',
    aliases: ['SAGA PLANETS', 'サガプラネッツ', 'SAGA社', 'サガ社'],
    pixivTerms: ['SAGA PLANETS', 'サガプラネッツ', '金色ラブリッチェ'],
    searchPrimary: 'SAGA PLANETS',
    searchVariants: ['サガプラネッツ', '金色ラブリッチェ'],
  },
  {
    id: 'azarashi-soft',
    brand: 'あざらしそふと',
    aliases: ['あざらしそふと', '海豹社', 'AZARASHI SOFT', 'Azarashi Soft'],
    pixivTerms: ['あざらしそふと', 'アマカノ', '海豹社'],
    searchPrimary: 'あざらしそふと',
    searchVariants: ['海豹社', 'アマカノ'],
  },
  {
    id: 'cabbage-soft',
    brand: 'きゃべつそふと',
    aliases: ['きゃべつそふと', '卷心菜社', 'Cabbage Soft'],
    pixivTerms: ['きゃべつそふと', 'アメイジング・グレイス', 'ジュエリー・ハーツ・アカデミア'],
    searchPrimary: 'きゃべつそふと',
    searchVariants: ['卷心菜社', 'アメイジング・グレイス'],
  },
  {
    id: 'purple-software',
    brand: 'パープルソフトウェア',
    aliases: ['パープルソフトウェア', 'パープルソフト', '紫社', 'Purple software', 'Purple Software'],
    pixivTerms: ['パープルソフトウェア', 'アマツツミ', 'アオイトリ'],
    searchPrimary: 'パープルソフトウェア',
    searchVariants: ['紫社', 'アマツツミ'],
  },
  {
    id: 'smee',
    brand: 'SMEE',
    aliases: ['SMEE', 'SMEE社', 'スミー'],
    pixivTerms: ['フレラバ', 'Making*Lovers', 'SMEE'],
    searchPrimary: 'フレラバ',
    searchVariants: ['SMEE', 'Making*Lovers'],
  },
  {
    id: 'sprite',
    brand: 'sprite',
    aliases: ['sprite', 'sprite社', 'スプライト'],
    pixivTerms: ['蒼の彼方のフォーリズム', 'sprite'],
    searchPrimary: '蒼の彼方のフォーリズム',
    searchVariants: ['sprite'],
  },
  {
    id: 'navel',
    brand: 'Navel',
    aliases: ['Navel', 'Navel社', 'ネーブル', 'ネーブル社'],
    pixivTerms: ['月に寄りそう乙女の作法', '俺たちに翼はない', 'ネーブル'],
    searchPrimary: '月に寄りそう乙女の作法',
    searchVariants: ['Navel', '俺たちに翼はない'],
  },
  {
    id: 'circus',
    brand: 'CIRCUS',
    aliases: ['CIRCUS', 'CIRCUS社', 'サーカス', '马戏团社'],
    pixivTerms: ['D.C.～ダ・カーポ～', '初音島', 'D.C.II'],
    searchPrimary: 'D.C.～ダ・カーポ～',
    searchVariants: ['初音島', 'CIRCUS'],
  },
  {
    id: 'lump-of-sugar',
    brand: 'Lump of Sugar',
    aliases: ['Lump of Sugar', 'Lump of Sugar社', 'ランプオブシュガー', '方糖社'],
    pixivTerms: ['タユタマ', 'ランプオブシュガー', 'Lump of Sugar'],
    searchPrimary: 'ランプオブシュガー',
    searchVariants: ['Lump of Sugar', '方糖社'],
  },
  {
    id: 'whirlpool',
    brand: 'Whirlpool',
    aliases: ['Whirlpool', 'Whirlpool社', 'ワールプール', '漩涡社'],
    pixivTerms: ['ワールプール', 'Whirlpool'],
    searchPrimary: 'ワールプール',
    searchVariants: ['Whirlpool', '漩涡社'],
  },
  {
    id: 'windmill',
    brand: 'ういんどみる',
    aliases: ['ういんどみる', 'ういんどみるOasis', 'Windmill', '风车社', 'ウィンドミル'],
    pixivTerms: ['ういんどみる', 'はぴねす!'],
    searchPrimary: 'ういんどみる',
    searchVariants: ['Windmill', 'はぴねす!'],
  },
  {
    id: 'akabeisoft2',
    brand: 'あかべぇそふとつぅ',
    aliases: ['あかべぇそふとつぅ', 'あかべぇそふと', 'あかべぇ', 'AKABEiSOFT2', 'AKABEiSOFT'],
    pixivTerms: ['あかべぇそふとつぅ', '車輪の国、向日葵の少女', 'G線上の魔王'],
    searchPrimary: 'あかべぇそふとつぅ',
    searchVariants: ['AKABEiSOFT2', '車輪の国、向日葵の少女'],
  },
  {
    id: 'qruppo',
    brand: 'Qruppo',
    aliases: ['Qruppo', 'Qruppo社', 'クルッポ'],
    pixivTerms: ['Qruppo', 'ぬきたし', 'ヘンタイ・プリズン'],
    searchPrimary: 'Qruppo',
    searchVariants: ['ぬきたし', 'ヘンタイ・プリズン'],
  },
  {
    id: 'lose',
    brand: 'Lose',
    aliases: ['Lose', 'Lose社', 'ルーズ'],
    pixivTerms: ['まいてつ', 'モノべノ', 'Lose'],
    searchPrimary: 'まいてつ',
    searchVariants: ['Lose', 'モノべノ'],
  },
  {
    id: 'aquaplus',
    brand: 'AQUAPLUS',
    aliases: ['AQUAPLUS', 'AQUAPLUS社', 'アクアプラス', 'Leaf', 'Leaf社', '叶子社'],
    pixivTerms: ['AQUAPLUS', 'WHITE ALBUM', 'うたわれるもの'],
    searchPrimary: 'AQUAPLUS',
    searchVariants: ['Leaf', 'WHITE ALBUM'],
  },
  {
    id: '5pb-mages',
    brand: '5pb.',
    aliases: ['5pb.', '5pb', '5pb.社', 'MAGES.', 'MAGES', 'MAGES社'],
    pixivTerms: ['STEINS;GATE', '5pb.', 'MAGES.'],
    searchPrimary: '5pb.',
    searchVariants: ['MAGES.', 'STEINS;GATE'],
  },
  {
    id: 'feng',
    brand: 'feng',
    aliases: ['feng', 'feng社', 'フォン'],
    pixivTerms: ['あかね色に染まる坂', '星空へ架かる橋', 'feng'],
    searchPrimary: 'あかね色に染まる坂',
    searchVariants: ['feng', '星空へ架かる橋'],
  },
  {
    id: 'minori',
    brand: 'minori',
    aliases: ['minori', 'minori社', 'ミノリ'],
    pixivTerms: ['minori', 'eden*', 'ef - a fairy tale of the two.'],
    searchPrimary: 'minori',
    searchVariants: ['eden*', 'ef - a fairy tale of the two.'],
  },
];

// 去掉壁纸查询里的通用修饰词，便于识别「柚子社 壁纸」「夜羊社 4K」这类查询
const BRAND_GENERIC_MODIFIER_RE =
  /\b(4k|8k|2k|1080p|1440p|2160p|uhd|hd|wallpaper|wallpapers|desktop|phone|background|picture|pictures|image|images)\b|超高清|超清|高清|壁纸级|电脑壁纸|手机壁纸|桌面壁纸|壁纸|桌面|背景图|图片|竖屏|横屏|全屏/gi;

const CJK_OR_KANA_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/;

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function cleanBrandQuery(rawKeyword) {
  return String(rawKeyword ?? '')
    .normalize('NFKC')
    .replace(BRAND_GENERIC_MODIFIER_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactBrandKey(value) {
  return cleanBrandQuery(value)
    .toLowerCase()
    .replace(/[\s\u3000・·・.\-‐–—_'’"“”()（）[\]【】「」『』/\\]+/g, '')
    .trim();
}

function hasLatinAliasBoundary(query, alias) {
  const pattern = new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(alias)}($|[^A-Za-z0-9])`, 'i');
  return pattern.test(query);
}

function hasExactCaseLatinAliasBoundary(query, alias) {
  const pattern = new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(alias)}($|[^A-Za-z0-9])`);
  return pattern.test(query);
}

// 常见英文词/月份词同时作为品牌名时，小写普通查询（如 palette 配色 / august 八月）不强行判为 Galgame 品牌；
// 仅当大小写匹配品牌写法（Key / AUGUST / Palette / CIRCUS…）或带二次元语境时才命中。
const AMBIGUOUS_LATIN_ALIAS_KEYS = new Set([
  'august',
  'palette',
  'key',
  'favorite',
  'navel',
  'circus',
  'whirlpool',
  'windmill',
  'lose',
  'leaf',
  'giga',
  'mages',
]);
const BRAND_ACG_CUE_RE = /(二次元|动漫|動漫|漫画|漫畫|动画|動畫|galgame|gal game|美少女|视觉小说|視覺小說|ギャルゲ|エロゲ|游戏|遊戲|作品|角色|插画|插畫|pixiv|p站|社)/i;

function normalizeEntry(raw) {
  const brand = String(raw.brand ?? '').trim();
  const aliases = [...new Set([brand, ...(raw.aliases || [])].map((item) => String(item ?? '').trim()).filter(Boolean))];
  const searchPrimary = String(raw.searchPrimary || brand).trim();
  const searchVariants = [
    ...new Set(
      (raw.searchVariants || [])
        .map((item) => String(item ?? '').trim())
        .filter((item) => item && item.toLowerCase() !== searchPrimary.toLowerCase()),
    ),
  ];
  const pixivTerms = [...new Set([...(raw.pixivTerms || []), brand].map((item) => String(item ?? '').trim()).filter(Boolean))];
  return Object.freeze({
    id: String(raw.id || brand).trim(),
    brand,
    aliases: Object.freeze(aliases),
    pixivTerms: Object.freeze(pixivTerms),
    searchPrimary,
    searchVariants: Object.freeze(searchVariants),
  });
}

export const GALGAME_BRANDS = Object.freeze(RAW_GALGAME_BRANDS.map(normalizeEntry));

const ALIAS_INDEX = [];
const AMBIGUOUS_ALIAS_KEYS = new Set(
  [...AMBIGUOUS_LATIN_ALIAS_KEYS].map((value) => compactBrandKey(value)),
);
for (const entry of GALGAME_BRANDS) {
  for (const alias of entry.aliases) {
    const key = compactBrandKey(alias);
    if (!key) continue;
    const cjkOrKana = CJK_OR_KANA_RE.test(alias);
    ALIAS_INDEX.push({
      entry,
      alias,
      key,
      cjkOrKana,
      ambiguousLatin: !cjkOrKana && AMBIGUOUS_ALIAS_KEYS.has(key),
    });
  }
}
// 长别名优先（例如「柚子社」/「Key社」/「SAGA PLANETS」优先于更短词）
ALIAS_INDEX.sort((a, b) => b.key.length - a.key.length || a.alias.localeCompare(b.alias, 'ja'));

/**
 * 识别查询中的日系 Galgame 制作社/品牌。
 * 返回 null 或 { brand, matchedAlias, remainder, primaryKeyword, pixivTerms, extraVariants }。
 * - 「柚子社」「ゆずソフト」「Yuzusoft」「柚子社 千恋万花」都会命中柚子社；
 * - 「夜羊社」「やひつじしゃ」（常见误读）命中夜のひつじ；
 * - 具体角色/作品/画师名不会被误判；未收录的制作社仍走百科/Pixiv/百度通用路径。
 */
export function resolveGalgameBrand(rawKeyword) {
  const cleaned = cleanBrandQuery(rawKeyword);
  if (!cleaned) return null;
  const compact = compactBrandKey(cleaned);
  if (!compact) return null;

  let matched = null;
  let remainder = '';
  for (const item of ALIAS_INDEX) {
    if (item.key.length < 2 || item.key.length > compact.length) continue;
    if (item.cjkOrKana) {
      // 中文/日文别名在压缩后的查询里按顺序包含匹配（如「柚子社 千恋万花」）
      const direct = cleaned.toLowerCase().includes(item.alias.toLowerCase());
      if (direct) {
        matched = item;
        remainder = cleaned.replace(new RegExp(escapeRegExp(item.alias), 'i'), ' ').trim();
        break;
      }
      // 兼容用户省略空格/全半角差异
      const idx = compact.indexOf(item.key);
      if (idx >= 0) {
        matched = item;
        // 压缩匹配时用原 alias 清理剩余文本
        remainder = cleaned;
        break;
      }
    } else {
      const boundaryMatch = hasLatinAliasBoundary(cleaned, item.alias);
      if (!boundaryMatch) continue;
      if (item.ambiguousLatin) {
        const exactCase = hasExactCaseLatinAliasBoundary(cleaned, item.alias);
        const hasCue = BRAND_ACG_CUE_RE.test(cleaned);
        if (!exactCase && !hasCue) continue;
      }
      matched = item;
      remainder = cleaned.replace(new RegExp(escapeRegExp(item.alias), 'ig'), ' ').trim();
      break;
    }
  }
  if (!matched) return null;

  const entry = matched.entry;
  const cleanedRemainder = cleanBrandQuery(remainder)
    .replace(/^[\s,，、。.！!?？:：;；・\-_/\\|]+|[\s,，、。.！!?？:：;；・\-_/\\|]+$/g, '')
    .trim();
  const extraVariants = [];
  const add = (value) => {
    const s = String(value ?? '').trim();
    if (!s) return;
    if (s.toLowerCase() === entry.searchPrimary.toLowerCase()) return;
    if (!extraVariants.some((item) => item.toLowerCase() === s.toLowerCase())) extraVariants.push(s);
  };
  for (const value of entry.searchVariants) add(value);
  if (cleanedRemainder) add(cleanedRemainder);
  return {
    brand: entry,
    matchedAlias: matched.alias,
    remainder: cleanedRemainder,
    primaryKeyword: cleanedRemainder ? `${entry.searchPrimary} ${cleanedRemainder}` : entry.searchPrimary,
    pixivTerms: entry.pixivTerms.slice(0, 4),
    extraVariants: extraVariants.slice(0, 3),
  };
}

export function isGalgameBrandKeyword(rawKeyword) {
  return Boolean(resolveGalgameBrand(rawKeyword));
}
