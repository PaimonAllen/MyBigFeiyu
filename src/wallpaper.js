import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { resolveGalgameBrand } from './galgame-brands.js';

const WALLHAVEN_API_URL = 'https://wallhaven.cc/api/v1/search';
const BING_IMAGES_URL = 'https://www.bing.com/images/search';
const BAIDU_IMAGES_URL = 'https://image.baidu.com/search/acjson';
const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

function decodeHtmlEntities(input) {
  return String(input ?? '')
    .replace(/&quot;/gi, '"')
    .replace(/&#34;/g, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h) => String.fromCharCode(parseInt(h, 16)));
}

function normalizeKeyword(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, ' ')
    .slice(0, 80);
}

function isSafeHttpUrl(raw) {
  try {
    const url = new URL(String(raw));
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    if (!host || host === 'localhost' || host === '::1' || host.endsWith('.local')) return false;
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(host)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

// 已知反盗链/外链 403 的常见图源，提前过滤避免浪费每次检索的下载尝试
const BLOCKED_IMAGE_HOST_SUFFIXES = ['douyinpic.com', 'ciyuandao.com'];

function isLikelyBlockedImageHost(raw) {
  try {
    const host = new URL(String(raw)).hostname.toLowerCase();
    return BLOCKED_IMAGE_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
  } catch {
    return true;
  }
}

const GENERIC_MODIFIER_RE =
  /\b(4k|8k|2k|1080p|1440p|2160p|uhd|hd|wallpaper|wallpapers|desktop|phone|background)\b|超高清|超清|高清|壁纸级|电脑壁纸|手机壁纸|桌面壁纸|壁纸|桌面|背景图|图片|竖屏|横屏|全屏/gi;

// Wallhaven 标签以英文为主；中文关键词直接搜索会标签错配（例如「星空」可能命中动漫人物图）。
// 这里把常见中文壁纸标签映射成准确英文标签，未收录的中文词则跳过 Wallhaven，改用百度/必应图片搜索。
const KEYWORD_TAG_MAP = new Map([
  ['星空', 'starry sky'],
  ['银河', 'galaxy'],
  ['宇宙', 'space'],
  ['太空', 'space'],
  ['星球', 'planet'],
  ['月球', 'moon'],
  ['太阳', 'sun'],
  ['天空', 'sky'],
  ['云', 'clouds'],
  ['极光', 'aurora'],
  ['赛博朋克', 'cyberpunk'],
  ['蒸汽波', 'vaporwave'],
  ['像素', 'pixel art'],
  ['极简', 'minimalism'],
  ['抽象', 'abstract'],
  ['复古', 'retro'],
  ['猫娘', 'catgirl'],
  ['猫耳', 'catgirl'],
  ['猫猫', 'cat'],
  ['猫咪', 'cat'],
  ['猫', 'cat'],
  ['狗', 'dog'],
  ['狐狸', 'fox'],
  ['狼', 'wolf'],
  ['龙', 'dragon'],
  ['兔子', 'rabbit'],
  ['二次元', 'anime'],
  ['动漫', 'anime'],
  ['动画', 'anime'],
  ['漫画', 'manga'],
  ['美少女', 'anime girl'],
  ['少女', 'anime girl'],
  ['女孩', 'anime girl'],
  ['帅哥', 'boy'],
  ['男生', 'boy'],
  ['风景', 'landscape'],
  ['自然', 'nature'],
  ['山水', 'landscape'],
  ['森林', 'forest'],
  ['树木', 'tree'],
  ['樱花', 'cherry blossoms'],
  ['花朵', 'flowers'],
  ['花', 'flowers'],
  ['枫叶', 'autumn'],
  ['秋天', 'autumn'],
  ['春天', 'spring'],
  ['夏天', 'summer'],
  ['冬天', 'winter'],
  ['雪景', 'snow'],
  ['雪', 'snow'],
  ['雨天', 'rain'],
  ['雨', 'rain'],
  ['大海', 'ocean'],
  ['海洋', 'ocean'],
  ['海', 'ocean'],
  ['海滩', 'beach'],
  ['沙滩', 'beach'],
  ['山脉', 'mountain'],
  ['山', 'mountain'],
  ['日落', 'sunset'],
  ['夕阳', 'sunset'],
  ['日出', 'sunrise'],
  ['城市', 'city'],
  ['夜景', 'night city'],
  ['夜晚', 'night'],
  ['街道', 'street'],
  ['建筑', 'architecture'],
  ['初音未来', 'hatsune miku'],
  ['初音', 'hatsune miku'],
  ['原神', 'genshin impact'],
  ['星穹铁道', 'honkai star rail'],
  ['崩坏3', 'honkai impact'],
  ['崩坏', 'honkai'],
  ['明日方舟', 'arknights'],
  ['蔚蓝档案', 'blue archive'],
  ['孤独摇滚', 'bocchi the rock'],
  ['芙莉莲', 'frieren'],
  ['东方Project', 'touhou project'],
  ['東方Project', 'touhou project'],
  ['东方红魔乡', 'embodiment of scarlet devil'],
  ['東方紅魔郷', 'embodiment of scarlet devil'],
  ['东方妖妖梦', 'perfect cherry blossom'],
  ['東方妖々夢', 'perfect cherry blossom'],
  ['火影', 'naruto'],
  ['海贼王', 'one piece'],
  ['进击的巨人', 'attack on titan'],
  ['鬼灭之刃', 'demon slayer'],
  ['咒术回战', 'jujutsu kaisen'],
  ['间谍过家家', 'spy x family'],
  ['电锯人', 'chainsaw man'],
  ['排球少年', 'haikyuu'],
  ['灌篮高手', 'slam dunk'],
  ['名侦探柯南', 'detective conan'],
  ['龙珠', 'dragon ball'],
  ['宝可梦', 'pokemon'],
  ['皮卡丘', 'pikachu'],
  ['马里奥', 'mario'],
  ['塞尔达', 'zelda'],
  ['我的世界', 'minecraft'],
  ['英雄联盟', 'league of legends'],
  ['艾尔登法环', 'elden ring'],
  ['黑神话', 'black myth wukong'],
  ['高达', 'gundam'],
  ['机甲', 'mecha'],
  ['机器人', 'robot'],
  ['汽车', 'car'],
  ['跑车', 'sports car'],
  ['摩托', 'motorcycle'],
  ['火车', 'train'],
  ['飞机', 'airplane'],
  ['美食', 'food'],
  ['咖啡', 'coffee'],
  ['拉面', 'ramen'],
  ['宇航员', 'astronaut'],
  ['科幻', 'sci-fi'],
]);
const KEYWORD_TAG_KEYS = [...KEYWORD_TAG_MAP.keys()].sort((a, b) => b.length - a.length);

// 泛二次元/萌宅取向：用户只搜「二次元 / 动漫 / 萌宅 / 二次元高浓度」这类泛词时，
// 优先原创萌系美少女、Vtuber、kawaii 等萌宅高浓度图，避开海贼王/火影等大众少年漫。
const MOE_GENERIC_ANIME_RE = /(二次元|二刺螈|二刺猿|动漫|動漫|动画|動畫|漫画|漫畫|acg|anime|manga|萌宅|萌系)/i;
const MOE_GENERIC_FILLER_WORDS = [
  '二次元高浓度系列',
  '二次元高浓度',
  '二次元浓度',
  '萌宅系列',
  '二次元',
  '二刺螈',
  '二刺猿',
  '动漫',
  '動漫',
  '动画',
  '動畫',
  '漫画',
  '漫畫',
  'acg',
  'anime',
  'manga',
  '高浓度',
  '浓度',
  '纯度',
  '头像',
  '頭像',
  '女头',
  '2d',
  '宅系',
  '萌宅',
  '萌系',
  '插画',
  '插畫',
  'illustration',
  '风格',
  '系列',
  '美少女',
  '少女',
  '女孩',
  '美女',
  '女子',
  '小姐姐',
  '软妹',
  '萌妹',
  '可爱',
  '萌',
  'girls',
  'girl',
  '宅',
].sort((a, b) => b.length - a.length);

// 泛二次元查询的萌宅优先检索方案（Wallhaven / Pixiv / 百度 / 必应共用）
const MOE_WALLHAVEN_QUERIES = Object.freeze([
  'original anime girl',
  'vtuber',
  'cute anime girl',
  'kawaii anime girl',
]);
const MOE_PRIMARY_SEARCH_KEYWORD = '二次元 萌系 美少女 插画';
const MOE_EXTRA_SEARCH_VARIANTS = Object.freeze([
  '二次元 萌宅 高浓度',
  '二次元 美少女 萌系 壁纸',
  '萌系 二次元 原创 插画',
]);
const MOE_PIXIV_SEARCH_TERMS = Object.freeze(['美少女', '萌系', 'kawaii', 'vtuber', 'moe']);

// 泛二次元/萌宅检索时过滤大众少年漫 IP 候选；用户明确点名 IP（如「海贼王」）时不走萌宅分支，不受此限制。
const MAINSTREAM_SHONEN_RE =
  /海贼王|航海王|火影忍者|火影|七龙珠|龙珠|死神|名侦探柯南|柯南|银魂|妖精的尾巴|全职猎人|幽游白书|圣斗士星矢|灌篮高手|排球少年|进击的巨人|鬼灭之刃|咒术回战|电锯人|我的英雄学院|one[\s-]*piece|naruto|dragon[\s-]*ball|bleach|detective[\s-]*conan|fairy[\s-]*tail|gintama|hunter\s*x\s*hunter|yu\s*yu\s*hakusho|saint\s*seiya|slam\s*dunk|haikyuu|attack\s*on\s*titan|demon\s*slayer|jujutsu\s*kaisen|chainsaw\s*man|my\s*hero\s*academia|ワンピース|ナルト|ドラゴンボール|ブリーチ|名探偵コナン|銀魂|フェアリーテイル|ハンター×ハンター|幽☆遊☆白書|聖闘士星矢|スラムダンク|ハイキュー|進撃の巨人|鬼滅の刃|呪術廻戦|チェンソーマン|僕のヒーローアカデミア/i;

/** 从候选标题、页面地址、Pixiv 标签中判断是否属于应避开的大众少年漫 */
export function isMainstreamShonenCandidate(candidate) {
  const haystack = [
    candidate?.title,
    candidate?.pageUrl,
    ...(Array.isArray(candidate?.tags) ? candidate.tags : []),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return MAINSTREAM_SHONEN_RE.test(haystack);
}

/** 判断是否为泛二次元/萌宅泛词（如「二次元」「动漫壁纸」「二次元高浓度系列」「萌系少女」）；
 *  含具体作品/角色/画师/标签（海贼王、原神、猫娘、coser 等）时返回 false，保留精确检索。 */
export function isGenericMoeAnimeKeyword(rawKeyword) {
  const stripped = stripGenericModifiers(normalizeKeyword(rawKeyword));
  if (!stripped) return false;
  const lower = stripped.toLowerCase();
  if (!MOE_GENERIC_ANIME_RE.test(lower)) return false;
  let remainder = lower;
  for (const word of MOE_GENERIC_FILLER_WORDS) {
    if (remainder.includes(word)) remainder = remainder.split(word).join(' ');
  }
  remainder = remainder.replace(/[\s\p{P}\p{S}]+/gu, '');
  return remainder === '';
}

const CHINESE_RE = /[\u3400-\u9fff]/;
const HAN_RUN_CHAR_RE = /[\u3400-\u9fff\uf900-\ufaff·・]/;
const KANA_RE = /[\u3040-\u30ff]/;
const CJK_NAME_CHAR_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff·・]/;
const NON_LATIN_SCRIPT_RE = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/;

const MOEGIRL_API_URL = 'https://zh.moegirl.org.cn/api.php';
const MOEGIRL_BASE_URL = 'https://zh.moegirl.org.cn';
const WIKIPEDIA_API_URL = 'https://zh.wikipedia.org/w/api.php';
const LOOKUP_MAX_ALIASES = 6;
const LOOKUP_MAX_WALL_QUERIES = 4;
const LOOKUP_MAX_EXTRA_VARIANTS = 2;
const MACRON_MAP = {
  ā: 'aa',
  ē: 'ee',
  ī: 'ii',
  ō: 'ou',
  ū: 'uu',
};

function stripGenericModifiers(keyword) {
  return String(keyword ?? '')
    .replace(GENERIC_MODIFIER_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 中文关键词转成 Wallhaven 准确英文标签；含未收录中文词时返回 null（避免标签错配） */
export function translateKeywordForWallhaven(keyword) {
  const stripped = stripGenericModifiers(keyword);
  if (!stripped) return null;
  if (!/[\u4e00-\u9fa5]/.test(stripped)) return stripped;
  let translated = stripped;
  for (const key of KEYWORD_TAG_KEYS) {
    if (!translated.includes(key)) continue;
    translated = translated.split(key).join(` ${KEYWORD_TAG_MAP.get(key)} `);
  }
  translated = translated.replace(/\s+/g, ' ').trim();
  if (!translated || /[\u4e00-\u9fa5]/.test(translated)) return null;
  return translated.toLowerCase();
}

function stripHtmlTags(input) {
  return decodeHtmlEntities(
    String(input ?? '')
      .replace(/<rt\b[^>]*>[\s\S]*?<\/rt>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

/** 清洗百科文本/HTML 中提取出的拉丁字母别名 */
function cleanLatinAlias(raw) {
  let s = decodeHtmlEntities(String(raw ?? '')).replace(/\s+/g, ' ').trim();
  s = s.replace(
    /^(?:平文式罗马字|罗马字|羅馬字|罗马化|羅馬化|英文名?|英语|英語|外文名|日文名?)\s*[:：]\s*/i,
    '',
  );
  s = s.replace(/[!！?？。.,，;；]+$/g, '').trim();
  if (/^[（(][\s\S]*[）)]$/.test(s)) s = s.slice(1, -1).trim();
  if (!/[A-Za-z]/.test(s)) return '';
  if (NON_LATIN_SCRIPT_RE.test(s)) return ''; // 只接受纯拉丁字母别名，跳过日文/中文/韩文
  if (s.length < 2 || s.length > 80) return '';
  return s;
}

/** 把别名转成适合 Wallhaven 搜索的 ASCII 小写 tag 查询（长音 ō→ou，同时兼容去音标写法） */
function expandAliasVariants(raw) {
  const cleaned = cleanLatinAlias(raw);
  if (!cleaned) return [];
  const base = cleaned
    .normalize('NFC')
    .replace(/\s*\([^()]*\)\s*$/, '')
    .replace(/[:：]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!base) return [];
  const wapuro = base.replace(/[āēīōū]/g, (ch) => MACRON_MAP[ch] || ch);
  const ascii = base.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const out = [];
  for (const candidate of [wapuro, ascii]) {
    const value = candidate.replace(/\s+/g, ' ').trim();
    if (value && /^[\x20-\x7e]+$/.test(value) && /[a-z]/.test(value) && !out.includes(value)) {
      out.push(value);
    }
  }
  return out;
}

function normalizeAliasResults(rawAliases, max = LOOKUP_MAX_ALIASES) {
  const out = [];
  for (const raw of rawAliases || []) {
    for (const alias of expandAliasVariants(raw)) {
      if (out.includes(alias)) continue;
      out.push(alias);
      if (out.length >= max) return out;
    }
  }
  return out;
}

/** 归一化用于百科搜索候选比较的标题文本 */
function normalizeEvidenceKey(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_\-·・.。，,！!?？:：;；'"“”‘’()（）[\]【】/\\|]+/g, '');
}

/** 从百科 list=search 结果里挑出与关键词高度相关的候选标题，避免模糊匹配跑偏 */
function pickWikiSearchTitle(results, term) {
  const query = normalizeEvidenceKey(term);
  if (!query) return null;
  const hits = Array.isArray(results) ? results : [];
  for (const hit of hits) {
    const title = String(hit?.title ?? '').trim();
    if (!title) continue;
    const normalized = normalizeEvidenceKey(title);
    if (!normalized) continue;
    if (normalized === query || (query.length >= 2 && (normalized.includes(query) || query.includes(normalized)))) {
      return title;
    }
  }
  for (const hit of hits) {
    const title = String(hit?.title ?? '').trim();
    if (!title) continue;
    const snippet = normalizeEvidenceKey(stripHtmlTags(hit?.snippet ?? ''));
    if (query.length >= 2 && snippet.includes(query)) return title;
  }
  return null;
}

/** 从萌娘百科/维基百科纯文本摘要中提取「英语：…」「罗马字：…」等拉丁字母译名，以及开头的拉丁品牌名 */
function extractAliasesFromWikiText(text) {
  const source = String(text ?? '');
  const out = [];
  const patterns = [
    /(?:英语|英語|英文名?|外文名)\s*[:：]\s*([^）)\n；;，,（(]+)/g,
    /(?:平文式罗马字|罗马字|羅馬字|罗马化|羅馬化)\s*[:：]\s*([^）)\n；;，,（(]+)/g,
  ];
  for (const re of patterns) {
    for (const match of source.matchAll(re)) {
      const alias = cleanLatinAlias(match[1]);
      if (alias) out.push(alias);
    }
  }
  // 「YUZU SOFT（日文：ゆずソフト…）」「AUGUST是…」这类以英文/罗马字品牌名开头的导语
  const leading = source
    .trim()
    .match(/^([A-Za-z][A-Za-z0-9 .&+.'’\-]{1,40}?)(?=\s*(?:是|（|\(|，|,|\n|$|（|「|『))/);
  if (leading) {
    const alias = cleanLatinAlias(leading[1]);
    if (alias) out.push(alias);
  }
  return out;
}

/** 清洗日文/假名原生别名（仅保留含假名或显式日文栏目的日文写法，供 Pixiv/百度检索，不作为 Wallhaven 查询） */
function cleanJapaneseAlias(raw, term = '', { allowKanji = false } = {}) {
  let s = decodeHtmlEntities(String(raw ?? ''))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  s = s.replace(/^(?:名称|名稱|日文名?|日語|日语|原名|本名|外文名|正式名称)\s*[:：]\s*/i, '');
  s = s.replace(/[!！?？。.,，;；、]+$/g, '').trim();
  if (/^[（(][\s\S]*[）)]$/.test(s)) s = s.slice(1, -1).trim();
  if (s.length < 2 || s.length > 60) return '';
  if (!KANA_RE.test(s) && !(allowKanji && CHINESE_RE.test(s))) return '';
  if (String(term ?? '').trim() && s.toLowerCase() === String(term).trim().toLowerCase()) return '';
  return s;
}

/** 从百科摘要提取日文原生名（如「日文：ゆずソフト」「日语：戯画」「（タイプムーン）」） */
function extractJapaneseAliasesFromWikiText(text) {
  const source = String(text ?? '');
  const out = [];
  const add = (raw, allowKanji = true) => {
    const alias = cleanJapaneseAlias(raw, '', { allowKanji });
    if (alias && !out.some((item) => item.toLowerCase() === alias.toLowerCase())) out.push(alias);
  };
  for (const match of source.matchAll(/(?:日语|日語|日文名?|日本語)\s*[:：]\s*([^）)\n；;，,（(]+)/g)) {
    add(match[1], true);
  }
  // 「TYPE-MOON（タイプムーン）」这类括号里的假名读音/日文写法（排除带冒号的栏目说明）
  for (const match of source.matchAll(/[（(]([^（）()：:\n]{0,24}[ぁ-んァ-ヶー][^（）()：:\n]{0,24})[）)]/g)) {
    add(match[1], false);
  }
  return out;
}

/** 从萌娘百科信息框（名称/日文名等）提取含假名的日文原生名（如 夜羊社 → 夜のひつじ） */
function extractNativeAliasesFromMoegirlHtml(html) {
  const source = String(html ?? '');
  const labels = '名称|名稱|日文名|日文|日語|日语|原名|本名|外文名';
  const cellPatterns = [
    new RegExp(
      `<span[^>]*>\\s*(?:${labels})\\s*<\\/span>\\s*<\\/div>\\s*<div[^>]*>([\\s\\S]{0,1600}?)<\\/div>`,
      'g',
    ),
    new RegExp(
      `<t[dh][^>]*>\\s*(?:${labels})\\s*<\\/t[dh]>\\s*<t[dh][^>]*>([\\s\\S]{0,1600}?)<\\/t[dh]>`,
      'g',
    ),
  ];
  const cells = [];
  for (const re of cellPatterns) {
    for (const match of source.matchAll(re)) cells.push(match[1]);
  }
  const out = [];
  const add = (raw) => {
    const text = stripHtmlTags(raw);
    for (const match of text.matchAll(/[A-Za-z0-9\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff・ー]{2,40}/g)) {
      // 信息框里字段可能带中文名，仅收含假名的片段，避免把中文别名当日文名
      const alias = cleanJapaneseAlias(match[0], '', { allowKanji: false });
      if (alias && !out.some((item) => item.toLowerCase() === alias.toLowerCase())) out.push(alias);
    }
  };
  for (const cell of cells) {
    add(cell);
    for (const match of cell.matchAll(/<span[^>]*\blang=["'](?:ja|ja-JP)["'][^>]*>([\s\S]*?)<\/span>/gi)) {
      add(match[1]);
    }
  }
  return out;
}

/** 从萌娘百科页面 HTML 的信息框（外文名/本名等）提取英文名或日文罗马字 */
function extractAliasesFromMoegirlHtml(html) {
  const source = String(html ?? '');
  const labels = '外文名|英文名|英文译名|英文譯名|本名|罗马字|罗马音|罗马化|原名';
  const cellPatterns = [
    new RegExp(
      `<span[^>]*>\\s*(?:${labels})\\s*<\\/span>\\s*<\\/div>\\s*<div[^>]*>([\\s\\S]{0,1600}?)<\\/div>`,
      'g',
    ),
    new RegExp(
      `<t[dh][^>]*>\\s*(?:${labels})\\s*<\\/t[dh]>\\s*<t[dh][^>]*>([\\s\\S]{0,1600}?)<\\/t[dh]>`,
      'g',
    ),
  ];
  const cells = [];
  for (const re of cellPatterns) {
    for (const match of source.matchAll(re)) cells.push(match[1]);
  }
  const out = [];
  const add = (raw) => {
    const alias = cleanLatinAlias(stripHtmlTags(raw));
    if (alias) out.push(alias);
  };
  for (const cell of cells) {
    for (const match of cell.matchAll(/<span[^>]*\blang=["']en["'][^>]*>([\s\S]*?)<\/span>/gi)) {
      add(match[1]);
    }
    for (const match of cell.matchAll(/\(([^()<>]*[A-Za-z][^()<>]*)\)/g)) {
      add(match[1]);
    }
    const text = stripHtmlTags(cell);
    const inline = text.match(/(?:英|英文|英语|英語)\s*[:：]\s*([A-Za-z][A-Za-z0-9 .,'’\-!?:&]*)/);
    if (inline) add(inline[1]);
  }
  return out;
}

function extractMoegirlPage(data) {
  const pages = Array.isArray(data?.query?.pages) ? data.query.pages : [];
  return pages.find((page) => page && !page.missing) || null;
}

function extractWikipediaAliasesFromPage(page) {
  if (!page || page.missing) return [];
  const out = [];
  if (Array.isArray(page.langlinks)) {
    for (const link of page.langlinks) {
      if (link?.lang === 'en' && typeof link?.title === 'string') out.push(link.title);
    }
  }
  if (typeof page.extract === 'string') out.push(...extractAliasesFromWikiText(page.extract));
  return out;
}

function isDisambiguationPage(page, html = '') {
  if (page) {
    if (page.pageprops && Object.prototype.hasOwnProperty.call(page.pageprops, 'disambiguation')) {
      return true;
    }
    if (typeof page.title === 'string' && /消歧[义義]/.test(page.title)) return true;
    if (
      Array.isArray(page.categories) &&
      page.categories.some((category) => /消歧[义義]/.test(String(category?.title || '')))
    ) {
      return true;
    }
    if (/可以指|这是一个消歧[义義]页|消歧[义義]页/.test(String(page.extract || ''))) return true;
  }
  return Boolean(html) && /disambigbox|消歧[义義]页|消歧[义義]頁/i.test(String(html));
}

function textMentionsAnyTerm(text, terms) {
  const haystack = String(text ?? '').toLowerCase();
  if (!haystack) return false;
  for (const term of terms || []) {
    const needle = String(term ?? '').trim().toLowerCase();
    if (needle.length >= 2 && haystack.includes(needle)) return true;
  }
  return false;
}

function evidenceMatchesContext(evidence, contextTerms) {
  if (!evidence || evidence.status !== 'ok' || !contextTerms?.length) return false;
  const text = [evidence.title, evidence.extract, ...(evidence.aliasesRaw || [])].filter(Boolean).join('\n');
  return textMentionsAnyTerm(text, contextTerms);
}

function extractHtmlLinkEntries(html) {
  const source = String(html ?? '');
  const entries = [];
  for (const match of source.matchAll(/<li\b[^>]*>([\s\S]{0,1600}?)<\/li>/gi)) {
    const block = match[1];
    if (!/<a\b/i.test(block)) continue;
    const titles = [];
    for (const link of block.matchAll(/<a\b[^>]*\btitle="([^"]+)"/gi)) {
      const title = decodeHtmlEntities(link[1]).replace(/\s+/g, ' ').trim();
      if (!title || /^(?:File|Image|Category|Template|Help|Wikipedia|Special|Portal|Talk):/i.test(title)) {
        continue;
      }
      if (!titles.includes(title)) titles.push(title);
    }
    if (titles.length === 0) continue;
    entries.push({ text: stripHtmlTags(block).slice(0, 500), titles: titles.slice(0, 12) });
    if (entries.length >= 200) break;
  }
  return entries;
}

function extractContextLinkCandidates(entries, contextTerms, excludeTerms = []) {
  const out = [];
  const exclude = new Set((excludeTerms || []).map((term) => String(term).toLowerCase()));
  for (const entry of entries || []) {
    if (!textMentionsAnyTerm(entry.text, contextTerms)) continue;
    for (const title of entry.titles || []) {
      const key = String(title).toLowerCase();
      if (!title || exclude.has(key) || out.includes(title)) continue;
      out.push(title);
    }
  }
  return out;
}

function extractWikiLinkTitles(rawLine) {
  const out = [];
  for (const match of String(rawLine ?? '').matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
    const title = match[1].replace(/_/g, ' ').trim();
    if (title && !/^(?:File|Image|Category|Template|Help|Wikipedia|Special|Portal|Talk):/i.test(title)) {
      out.push(title);
    }
  }
  return out;
}

function extractContextCandidatesFromWikitext(wikitext, contextTerms, excludeTerms = []) {
  const out = [];
  const exclude = new Set((excludeTerms || []).map((term) => String(term).toLowerCase()));
  for (const line of String(wikitext ?? '').split(/\r?\n/)) {
    if (!textMentionsAnyTerm(line, contextTerms)) continue;
    for (const title of extractWikiLinkTitles(line)) {
      const key = title.toLowerCase();
      if (exclude.has(key) || out.includes(title)) continue;
      out.push(title);
    }
  }
  return out;
}

function aliasTokenSet(aliases) {
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'from', 'de', 'del', 'la', 'le', 'les', 'des',
    'van', 'von', 'no', 'of', 'in', 'on', 'at', 'to', 'feat', 'version',
  ]);
  const set = new Set();
  for (const alias of aliases || []) {
    for (const token of String(alias).toLowerCase().split(/[^a-z0-9]+/)) {
      if (token.length >= 3 && !stopWords.has(token)) set.add(token);
    }
  }
  return set;
}

function aliasesOverlap(a, b) {
  const ta = aliasTokenSet(a);
  const tb = aliasTokenSet(b);
  for (const token of ta) {
    if (tb.has(token)) return true;
  }
  return false;
}

function mergeAliasSources(moegirlAliases, wikipediaAliases) {
  const tagged = [
    ...(moegirlAliases || []).map((alias, index) => ({ alias, source: 0, index })),
    ...(wikipediaAliases || []).map((alias, index) => ({ alias, source: 1, index })),
  ];
  const seen = new Set();
  const unique = [];
  for (const item of tagged) {
    if (seen.has(item.alias)) continue;
    seen.add(item.alias);
    unique.push(item);
  }
  // 短名通常更接近 Wallhaven 单标签（如 Furina 比 Furina de Fontaine 更可用）；同长度萌娘百科优先
  unique.sort((a, b) => {
    const aWords = a.alias.split(' ').filter(Boolean).length;
    const bWords = b.alias.split(' ').filter(Boolean).length;
    if (aWords !== bWords) return aWords - bWords;
    if (a.source !== b.source) return a.source - b.source;
    return a.index - b.index;
  });
  return unique.slice(0, LOOKUP_MAX_ALIASES).map((item) => item.alias);
}

// ---------- 画师名识别（Pixiv）：关键词里的画师名 + 其它标签一起搜画师作品 ----------

const PIXIV_IGNORE_CONTEXT = new Set([
  '画师', '画师名', '插画', '插画师', '插画家', '画作', '作品', '作品集', '画集', '图集', '原画', '立绘', '壁纸', '图片', '照片',
  '二次元', '动漫', '漫画', '动画', '高清', '超清', '表情包', 'pixiv', 'p站', '绘师', '繪師', '绘师名',
  'anime', 'manga', 'illustration', 'illustrations', 'illustrator', 'illustrators', 'artist', 'art', 'artwork',
  'artworks', 'fanart', 'wallpaper', 'wallpapers', 'desktop', 'phone', 'background', 'picture', 'pictures',
  'image', 'images', 'photo', 'photos', '4k', '8k', '2k', 'hd', 'uhd', '1080p', '1440p', '2160p',
  'イラスト', '絵師', '絵描き', '作品', '壁紙', '画像', '二次元', 'アニメ', '漫画',
]);

// Wallhaven 英文标签（如 catgirl / anime / genshin / city 等）不是画师名，识别画师时跳过
const GENERIC_TAG_WORD_SET = new Set();
for (const value of KEYWORD_TAG_MAP.values()) {
  for (const token of String(value).toLowerCase().split(/[^a-z0-9]+/)) {
    if (token.length >= 2) GENERIC_TAG_WORD_SET.add(token);
  }
}

const PIXIV_CONTEXT_ALIASES = new Map([
  ['猫娘', ['猫耳', '猫娘', 'ねこみみ', '猫', 'ねこ', 'catgirl', 'neko', 'cat', '猫耳少女', 'ケモミミ']],
  ['猫耳', ['猫耳', '猫娘', 'ねこみみ', '猫', 'ねこ', 'catgirl', 'neko', 'cat', '猫耳少女', 'ケモミミ']],
  ['猫猫', ['猫耳', '猫娘', 'ねこみみ', '猫', 'ねこ', 'catgirl', 'neko', 'cat', '猫耳少女', 'ケモミミ']],
  ['猫', ['猫耳', '猫娘', 'ねこみみ', '猫', 'ねこ', 'catgirl', 'neko', 'cat', '猫耳少女', 'ケモミミ']],
  ['白丝', ['白タイツ', '白丝', '白丝袜', 'white pantyhose', 'pantyhose']],
  ['白丝袜', ['白タイツ', '白丝', '白丝袜', 'white pantyhose', 'pantyhose']],
  ['黑丝', ['黒タイツ', '黑丝', '黑丝袜', 'black pantyhose', 'pantyhose']],
  ['黑丝袜', ['黒タイツ', '黑丝', '黑丝袜', 'black pantyhose', 'pantyhose']],
  ['丝袜', ['タイツ', 'ストッキング', '丝袜', 'pantyhose', 'stockings']],
  ['白发', ['白髪', '白发', 'white hair']],
  ['黑发', ['黒髪', '黑发', 'black hair']],
  ['金发', ['金髪', '金发', 'blonde']],
  ['粉发', ['ピンク髪', '粉发', 'pink hair']],
  ['蓝发', ['青髪', '青い髪', '蓝发', 'blue hair']],
  ['红发', ['赤髪', '红发', 'red hair']],
  ['紫发', ['紫髪', '紫发', 'purple hair']],
  ['泳装', ['水着', '泳装', 'swimsuit']],
  ['水着', ['水着', '泳装', 'swimsuit']],
  ['女仆', ['メイド', '女仆', 'maid']],
  ['圣诞', ['クリスマス', '圣诞', 'christmas']],
  ['原神', ['原神', 'genshin', 'genshinimpact', 'ゲンシン']],
  ['碧蓝档案', ['ブルーアーカイブ', 'bluearchive', '碧蓝档案']],
  ['碧蓝航线', ['アズールレーン', 'azurlane', '碧蓝航线']],
  ['明日方舟', ['アークナイツ', 'arknights', '明日方舟']],
  ['初音未来', ['初音ミク', '初音未来', 'hatsunemiku']],
  ['兔耳', ['うさみみ', '兔耳', '兔耳少女', 'bunny ears', 'rabbit ears']],
  ['兽耳', ['獣耳', 'けもみみ', '兽耳', 'kemonomimi', 'animal ears']],
  ['制服', ['制服', '学生服', 'school uniform', 'uniform']],
  ['和服', ['着物', '和服', 'kimono']],
  ['浴衣', ['浴衣', 'yukata']],
  ['花嫁', ['花嫁', 'wedding', '婚纱']],
  ['天使', ['天使', 'angel']],
  ['恶魔', ['悪魔', '恶魔', 'demon', 'devil']],
  ['偶像', ['アイドル', '偶像', 'idol']],
  ['双马尾', ['ツインテール', '双马尾', 'twintails']],
  ['银发', ['銀髪', '银发', 'silver hair']],
  ['短发', ['ショート', '短发', 'short hair']],
  ['长发', ['ロング', '长发', 'long hair']],
]);

const PIXIV_ILLUST_BATCH_SIZE = 8;
const PIXIV_MAX_SCAN = 96;
const PIXIV_MAX_BATCHES_PER_CALL = 6;

function normalizeArtistName(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s@_\-·・.。，,！!?？:：;；'"“”‘’()（）[\]【】]+/g, '');
}

function isIgnoredPixivContext(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return true;
  const lower = raw.toLowerCase();
  return (
    PIXIV_IGNORE_CONTEXT.has(raw) ||
    PIXIV_IGNORE_CONTEXT.has(lower) ||
    KEYWORD_TAG_MAP.has(raw) ||
    GENERIC_TAG_WORD_SET.has(lower)
  );
}

function trimArtistToken(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/^[\s,，、。.！!?？:：;；/\\|()（）[\]【】"'“”‘’]+|[\s,，、。.！!?？:：;；/\\|()（）[\]【】"'“”‘’]+$/g, '')
    .trim();
}

function extractPixivArtistTerms(stripped) {
  const terms = [];
  const addTerm = (value) => {
    const term = trimArtistToken(value).replace(/\s+/g, ' ');
    if (!term || term.length < 2 || term.length > 32) return;
    if (!/[A-Za-z0-9\u3040-\u30ff\u3400-\u9fff]/.test(term)) return;
    if (isIgnoredPixivContext(term)) return;
    const lower = term.toLowerCase();
    if (terms.some((item) => item.toLowerCase() === lower)) return;
    terms.push(term);
  };
  const rawTokens = String(stripped ?? '')
    .split(/[\s,，、。;；/\\|]+/)
    .map((token) => token.trim())
    .filter(Boolean);
  const parts = [];
  for (const rawToken of rawTokens) {
    let token = rawToken
      .replace(/^(?:画师|畫師|绘师|繪師|插画师|插畫師|插画家|插畫家|illustrator|artist|pixiv|p站)\s*[:：\-_]*\s*/i, '')
      .replace(/\s*[:：\-_]?\s*(?:画师|畫師|绘师|繪師|插画师|插畫師|插画家|插畫家|illustrator|artist|pixiv|p站)$/i, '')
      .trim();
    if (!token) continue;
    if (isIgnoredPixivContext(token)) continue;
    // 纯中文词里粘连的 Wallhaven 标签（如 鬼针草猫娘）先拆掉标签；含假名的日文名保持完整
    if (!KANA_RE.test(token) && !/[A-Za-z]/.test(token)) {
      let rest = token;
      for (const key of KEYWORD_TAG_KEYS) {
        if (!rest.includes(key)) continue;
        rest = rest.split(key).join(' ');
      }
      for (const chunk of rest.split(/\s+/)) {
        const part = trimArtistToken(chunk);
        if (!part || isIgnoredPixivContext(part)) continue;
        parts.push(part);
        addTerm(part);
      }
    } else {
      const part = trimArtistToken(token);
      if (!part || isIgnoredPixivContext(part)) continue;
      parts.push(part);
      addTerm(part);
    }
  }
  // 多词画师名（如 Mika Pikazo）优先作为完整短语去匹配
  if (parts.length > 1) {
    const phrase = parts.join(' ').trim();
    addTerm(phrase);
    const compact = parts.join('').trim();
    addTerm(compact);
  }
  // 完整短语优先，其次各单词
  const phraseTerm = parts.length > 1 ? parts.join(' ').toLowerCase() : '';
  if (phraseTerm) {
    const idx = terms.findIndex((item) => item.toLowerCase() === phraseTerm);
    if (idx > 0) {
      const [item] = terms.splice(idx, 1);
      terms.unshift(item);
    }
  }
  return terms.slice(0, 5);
}

function buildPixivContextGroups(stripped, artistTerm) {
  const withoutArtist = String(stripped ?? '').split(artistTerm).join(' ');
  const contextTerms = [];
  let leftover = withoutArtist;
  for (const key of KEYWORD_TAG_KEYS) {
    if (!leftover.includes(key)) continue;
    if (!PIXIV_IGNORE_CONTEXT.has(key)) contextTerms.push(key);
    leftover = leftover.split(key).join(' ');
  }
  for (const chunk of leftover.split(/[\s,，、。.！!?？:：;；/\\|()（）[\]【】"'“”‘’]+/)) {
    const value = trimArtistToken(chunk);
    const lower = value.toLowerCase();
    if (!value || PIXIV_IGNORE_CONTEXT.has(value) || PIXIV_IGNORE_CONTEXT.has(lower)) continue;
    if (
      /^[A-Za-z0-9\u3040-\u30ff\u3400-\u9fff_\-]{2,24}$/.test(value) &&
      !contextTerms.some((term) => term.toLowerCase() === lower)
    ) {
      contextTerms.push(value);
    }
  }
  return contextTerms.map((term) => {
    const aliases = new Set([term.toLowerCase()]);
    const mapped = KEYWORD_TAG_MAP.get(term);
    if (mapped) aliases.add(mapped.toLowerCase());
    for (const alias of PIXIV_CONTEXT_ALIASES.get(term) || []) aliases.add(String(alias).toLowerCase());
    for (const alias of [...aliases]) {
      if (alias.includes(' ')) aliases.add(alias.replace(/\s+/g, ''));
    }
    return { term, aliases: [...aliases] };
  });
}

function pixivDetailMatchesContext(detail, contextGroups) {
  if (!contextGroups || contextGroups.length === 0) return true;
  const haystack = [detail.title, ...(detail.tags || []), detail.description]
    .filter(Boolean)
    .join('\n')
    .toLowerCase();
  return contextGroups.every((group) => group.aliases.some((alias) => haystack.includes(alias)));
}

function keywordCoreTokens(keyword) {
  return stripGenericModifiers(keyword)
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2 || /[\u4e00-\u9fa5]/.test(t));
}

/** 从图片二进制头部解析格式与分辨率（PNG / JPEG / GIF / WebP / BMP），不依赖第三方库 */
export function detectImageInfo(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) return null;
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { format: 'png', width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  if (buffer.length >= 10) {
    const head = buffer.subarray(0, 6).toString('ascii');
    if (head === 'GIF87a' || head === 'GIF89a') {
      return { format: 'gif', width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
    }
  }
  if (
    buffer.length >= 30 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    const fourcc = buffer.subarray(12, 16).toString('ascii');
    if (fourcc === 'VP8 ') {
      return {
        format: 'webp',
        width: buffer.readUInt16LE(26) & 0x3fff,
        height: buffer.readUInt16LE(28) & 0x3fff,
      };
    }
    if (fourcc === 'VP8L') {
      const bits = buffer.readUInt32LE(21);
      return {
        format: 'webp',
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    if (fourcc === 'VP8X') {
      return {
        format: 'webp',
        width: buffer.readUIntLE(24, 3) + 1,
        height: buffer.readUIntLE(27, 3) + 1,
      };
    }
  }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buffer.length) {
      if (buffer[i] !== 0xff) {
        i += 1;
        continue;
      }
      let marker = buffer[i + 1];
      while (marker === 0xff && i + 2 < buffer.length) {
        i += 1;
        marker = buffer[i + 1];
      }
      i += 2;
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (i + 2 > buffer.length) break;
      const len = buffer.readUInt16BE(i);
      if (len < 2) break;
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof) {
        if (i + 7 > buffer.length) break;
        return {
          format: 'jpg',
          height: buffer.readUInt16BE(i + 3),
          width: buffer.readUInt16BE(i + 5),
        };
      }
      i += len;
    }
    return null;
  }
  if (buffer.length >= 26 && buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return {
      format: 'bmp',
      width: Math.abs(buffer.readInt32LE(18)),
      height: Math.abs(buffer.readInt32LE(22)),
    };
  }
  return null;
}

/** 百度图片 acjson 偶尔含非法反斜杠转义，宽松解析一次 */
function parseLooseJson(text) {
  const cleaned = String(text ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/[\u0000-\u001f]+/g, ' ');
  try {
    return JSON.parse(cleaned);
  } catch {
    const fixed = cleaned
      .replace(/\\'/g, "'")
      .replace(/\\(?!["\\/bfnrt]|u[0-9a-fA-F]{4})/g, '\\\\');
    return JSON.parse(fixed);
  }
}

function prepareHighResFirst(candidates, meetsPreferred) {
  const seen = new Set();
  const unique = [];
  for (const c of candidates) {
    if (!c?.imageUrl || seen.has(c.imageUrl)) continue;
    seen.add(c.imageUrl);
    unique.push(c);
  }
  const preferred = [];
  const fallback = [];
  for (const c of unique) {
    if (c.width && c.height && meetsPreferred(c.width, c.height)) preferred.push(c);
    else fallback.push(c);
  }
  return [...preferred, ...fallback];
}

async function pruneOldImages(outDir, maxAgeMs = 7 * 24 * 3600_000, maxFiles = 100) {
  try {
    const names = await fs.promises.readdir(outDir);
    const files = [];
    for (const name of names) {
      if (!/^tutu-.*\.(jpg|jpeg|png|gif|webp|bmp)$/i.test(name)) continue;
      const full = path.join(outDir, name);
      const st = await fs.promises.stat(full).catch(() => null);
      if (st?.isFile()) files.push({ full, mtimeMs: st.mtimeMs });
    }
    files.sort((a, b) => b.mtimeMs - a.mtimeMs);
    const now = Date.now();
    for (let i = 0; i < files.length; i += 1) {
      if (i >= maxFiles || now - files[i].mtimeMs > maxAgeMs) {
        await fs.promises.unlink(files[i].full).catch(() => {});
      }
    }
  } catch {
    // 清理失败不影响当前图片使用
  }
}

/**
 * /图图：联网搜索清晰壁纸（优先 1080P+，找不到时接受 720P 清晰图），
 * 多源检索：Wallhaven（中文标签映射为准确英文 tag）→ 百度图片 → 必应图片；
 * 每次成功检索都会把图片保存到 data/image-search/ 并写入 history.json，后续优先避开已发过的图。
 */
export class WallpaperFetcher {
  constructor({
    fetchImpl = globalThis.fetch,
    logger = null,
    outDir = null,
    random = Math.random,
    now = () => Date.now(),
    timeoutMs = 20_000,
    searchTimeoutMs = 12_000,
    cacheTtlMs = 5 * 60_000,
    cacheMaxEntries = 80,
    preferredWidth = 1920,
    preferredHeight = 1080,
    minWidth = 1280,
    minHeight = 720,
    maxBytes = 15 * 1024 * 1024,
    maxAttempts = 12,
    historyMaxEntries = 500,
    wallhavenApiUrl = WALLHAVEN_API_URL,
    bingImagesUrl = BING_IMAGES_URL,
    baiduImagesUrl = BAIDU_IMAGES_URL,
    moegirlApiUrl = MOEGIRL_API_URL,
    moegirlBaseUrl = MOEGIRL_BASE_URL,
    wikipediaApiUrl = WIKIPEDIA_API_URL,
    webSearchUrl = 'https://cn.bing.com/search',
    pixivAjaxBaseUrl = 'https://www.pixiv.net/ajax',
    pixivWorksPageUrl = 'https://www.pixiv.net/artworks',
    lookupTimeoutMs = 6_000,
    aliasCacheTtlMs = 24 * 3600_000,
    aliasCacheMaxEntries = 300,
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.logger = logger;
    this.outDir = outDir ? path.resolve(outDir) : path.resolve('data', 'image-search');
    this.historyFile = path.join(this.outDir, 'history.json');
    this.random = random;
    this.now = now;
    this.timeoutMs = timeoutMs;
    this.searchTimeoutMs = searchTimeoutMs;
    this.cacheTtlMs = cacheTtlMs;
    this.cacheMaxEntries = cacheMaxEntries;
    this.preferredWidth = preferredWidth;
    this.preferredHeight = preferredHeight;
    this.minWidth = minWidth;
    this.minHeight = minHeight;
    this.maxBytes = maxBytes;
    this.maxAttempts = maxAttempts;
    this.historyMaxEntries = historyMaxEntries;
    this.wallhavenApiUrl = wallhavenApiUrl;
    this.bingImagesUrl = bingImagesUrl;
    this.baiduImagesUrl = baiduImagesUrl;
    this.moegirlApiUrl = moegirlApiUrl;
    this.moegirlBaseUrl = String(moegirlBaseUrl).replace(/\/+$/, '');
    this.wikipediaApiUrl = wikipediaApiUrl;
    this.webSearchUrl = webSearchUrl;
    this.pixivAjaxBaseUrl = String(pixivAjaxBaseUrl).replace(/\/+$/, '');
    this.pixivWorksPageUrl = String(pixivWorksPageUrl).replace(/\/+$/, '');
    this.lookupTimeoutMs = lookupTimeoutMs;
    this.aliasCacheTtlMs = aliasCacheTtlMs;
    this.aliasCacheMaxEntries = aliasCacheMaxEntries;
    this.cache = new Map();
    this.aliasCache = new Map();
    this.history = null;
    this.historyLoaded = false;
  }

  meetsResolution(width, height, minW = this.minWidth, minH = this.minHeight) {
    const w = Number(width);
    const h = Number(height);
    if (!Number.isFinite(w) || !Number.isFinite(h)) return false;
    return Math.max(w, h) >= Math.max(minW, minH) && Math.min(w, h) >= Math.min(minW, minH);
  }

  meetsPreferred(width, height) {
    return this.meetsResolution(width, height, this.preferredWidth, this.preferredHeight);
  }

  async request(url, { headers = {}, timeoutMs = this.timeoutMs, label = '图图' } = {}) {
    if (typeof this.fetchImpl !== 'function') throw new Error('当前环境不支持 fetch，无法搜索图片');
    let res;
    try {
      res = await this.fetchImpl(url, {
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'User-Agent': DEFAULT_UA, ...headers },
      });
    } catch (err) {
      if (err?.name === 'TimeoutError') throw new Error(`${label}请求超时`);
      throw new Error(`${label}请求失败：${err?.message || err}`, { cause: err });
    }
    if (!res?.ok) throw new Error(`${label}返回 HTTP ${res?.status ?? '?'}`);
    return res;
  }

  cacheGet(key) {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (this.now() - entry.at >= this.cacheTtlMs) {
      this.cache.delete(key);
      return null;
    }
    return entry.value;
  }

  cacheSet(key, value) {
    if (this.cache.size >= this.cacheMaxEntries) {
      const oldest = this.cache.keys().next().value;
      this.cache.delete(oldest);
    }
    this.cache.set(key, { at: this.now(), value });
  }

  aliasCacheGet(key) {
    const entry = this.aliasCache.get(key);
    if (!entry) return null;
    if (this.now() - entry.at >= this.aliasCacheTtlMs) {
      this.aliasCache.delete(key);
      return null;
    }
    return entry.value;
  }

  aliasCacheSet(key, value) {
    if (this.aliasCache.size >= this.aliasCacheMaxEntries) {
      const oldest = this.aliasCache.keys().next().value;
      this.aliasCache.delete(oldest);
    }
    this.aliasCache.set(key, { at: this.now(), value });
  }

  // ---------- 中文译名解析：萌娘百科优先（二次元为主）↔ 维基百科交叉校验 ----------

  async fetchMoegirlPageData(title) {
    const params = new URLSearchParams({
      action: 'query',
      titles: title,
      redirects: '1',
      converttitles: '1',
      prop: 'pageprops|extracts',
      exintro: '1',
      explaintext: '1',
      format: 'json',
      formatversion: '2',
    });
    const res = await this.request(`${this.moegirlApiUrl}?${params.toString()}`, {
      headers: { Accept: 'application/json' },
      timeoutMs: this.lookupTimeoutMs,
      label: '萌娘百科查询',
    });
    const data = await res.json().catch(() => null);
    return data && typeof data === 'object' ? data : null;
  }

  async searchMoegirlTitle(term) {
    try {
      const params = new URLSearchParams({
        action: 'query',
        list: 'search',
        srsearch: term,
        srlimit: '5',
        format: 'json',
        formatversion: '2',
      });
      const res = await this.request(`${this.moegirlApiUrl}?${params.toString()}`, {
        headers: { Accept: 'application/json' },
        timeoutMs: this.lookupTimeoutMs,
        label: '萌娘百科搜索',
      });
      const data = await res.json().catch(() => null);
      return pickWikiSearchTitle(data?.query?.search, term);
    } catch (err) {
      this.logger?.debug?.(`[图图] 萌娘百科模糊搜索「${term}」失败：${err?.message || err}`);
      return null;
    }
  }

  async getMoegirlEvidence(term) {
    const cleanTerm = String(term ?? '').trim();
    const empty = {
      status: 'missing',
      title: cleanTerm,
      extract: '',
      aliasesRaw: [],
      nativeAliasesRaw: [],
      isDisambig: false,
      linkEntries: [],
    };
    if (!cleanTerm) return empty;
    const cacheKey = `moegirl-evidence:${cleanTerm}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached) return cached;

    const evidence = { ...empty, status: 'error', linkEntries: [] };
    let page = null;
    let cacheable = false;
    try {
      const data = await this.fetchMoegirlPageData(cleanTerm);
      if (data) {
        cacheable = true;
        page = extractMoegirlPage(data);
        if (!page) {
          // 精确标题没有时优先用萌娘百科搜索做模糊匹配，再按候选标题查条目
          const candidateTitle = await this.searchMoegirlTitle(cleanTerm);
          if (candidateTitle && candidateTitle !== cleanTerm) {
            const fuzzyData = await this.fetchMoegirlPageData(candidateTitle);
            if (fuzzyData) {
              cacheable = true;
              page = extractMoegirlPage(fuzzyData);
            }
          }
        }
      }
      if (page) {
        evidence.status = 'ok';
        evidence.title = page.title || cleanTerm;
        evidence.extract = typeof page.extract === 'string' ? page.extract : '';
        evidence.aliasesRaw.push(...extractAliasesFromWikiText(evidence.extract));
        evidence.nativeAliasesRaw.push(...extractJapaneseAliasesFromWikiText(evidence.extract));
        const titleLatin = cleanLatinAlias(page.title);
        if (titleLatin && String(page.title || '').trim().toLowerCase() !== cleanTerm.toLowerCase()) {
          evidence.aliasesRaw.push(titleLatin);
        }
        const titleNative = cleanJapaneseAlias(page.title, cleanTerm);
        if (titleNative) evidence.nativeAliasesRaw.push(titleNative);
        evidence.isDisambig = isDisambiguationPage(page);
      } else if (cacheable) {
        evidence.status = 'missing';
      }
    } catch (err) {
      this.logger?.debug?.(`[图图] 萌娘百科查询「${cleanTerm}」失败：${err?.message || err}`);
    }

    // 摘要里没有英文/罗马字、或命中消歧义页时，读取条目 HTML（信息框「外文名/本名」或消歧义列表）
    if (page && (evidence.aliasesRaw.length === 0 || evidence.isDisambig)) {
      try {
        const res = await this.request(
          `${this.moegirlBaseUrl}/${encodeURIComponent(evidence.title || cleanTerm)}`,
          {
            headers: { Accept: 'text/html,application/xhtml+xml' },
            timeoutMs: this.lookupTimeoutMs,
            label: '萌娘百科条目',
          },
        );
        const html = await res.text();
        cacheable = true;
        evidence.aliasesRaw.push(...extractAliasesFromMoegirlHtml(html));
        evidence.nativeAliasesRaw.push(...extractNativeAliasesFromMoegirlHtml(html));
        if (isDisambiguationPage(null, html)) evidence.isDisambig = true;
        if (evidence.isDisambig) evidence.linkEntries = extractHtmlLinkEntries(html);
      } catch (err) {
        this.logger?.debug?.(`[图图] 读取萌娘百科条目「${evidence.title}」失败：${err?.message || err}`);
      }
    }

    if (cacheable || evidence.aliasesRaw.length > 0 || evidence.nativeAliasesRaw.length > 0) {
      this.aliasCacheSet(cacheKey, evidence);
    }
    return evidence;
  }

  async fetchWikipediaPageData(title) {
    const params = new URLSearchParams({
      action: 'query',
      titles: title,
      redirects: '1',
      converttitles: '1',
      prop: 'langlinks|extracts|pageprops',
      lllang: 'en',
      exintro: '1',
      explaintext: '1',
      format: 'json',
      formatversion: '2',
    });
    const res = await this.request(`${this.wikipediaApiUrl}?${params.toString()}`, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MyBigFeiyu/1.0 (QQ bot; wallpaper keyword lookup)',
      },
      timeoutMs: this.lookupTimeoutMs,
      label: '维基百科查询',
    });
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    return data && typeof data === 'object' ? data : null;
  }

  async searchWikipediaTitle(term) {
    try {
      const params = new URLSearchParams({
        action: 'query',
        list: 'search',
        srsearch: term,
        srlimit: '5',
        format: 'json',
        formatversion: '2',
      });
      const res = await this.request(`${this.wikipediaApiUrl}?${params.toString()}`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'MyBigFeiyu/1.0 (QQ bot; wallpaper keyword lookup)',
        },
        timeoutMs: this.lookupTimeoutMs,
        label: '维基百科搜索',
      });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
      return pickWikiSearchTitle(data?.query?.search, term);
    } catch (err) {
      this.logger?.debug?.(`[图图] 维基百科模糊搜索「${term}」失败：${err?.message || err}`);
      return null;
    }
  }

  async getWikipediaEvidence(term) {
    const cleanTerm = String(term ?? '').trim();
    const empty = {
      status: 'missing',
      title: cleanTerm,
      extract: '',
      aliasesRaw: [],
      nativeAliasesRaw: [],
      isDisambig: false,
    };
    if (!cleanTerm) return empty;
    const cacheKey = `wikipedia-evidence:${cleanTerm.toLowerCase()}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached) return cached;

    const evidence = { ...empty, status: 'error' };
    let cacheable = false;
    let page = null;
    try {
      const data = await this.fetchWikipediaPageData(cleanTerm);
      if (data) {
        cacheable = true;
        const pages = Array.isArray(data?.query?.pages) ? data.query.pages : [];
        page = pages.find((item) => item && !item.missing) || null;
        if (!page) {
          const candidateTitle = await this.searchWikipediaTitle(cleanTerm);
          if (candidateTitle && candidateTitle !== cleanTerm) {
            const fuzzyData = await this.fetchWikipediaPageData(candidateTitle);
            if (fuzzyData) {
              cacheable = true;
              const fuzzyPages = Array.isArray(fuzzyData?.query?.pages) ? fuzzyData.query.pages : [];
              page = fuzzyPages.find((item) => item && !item.missing) || null;
            }
          }
        }
      }
      if (page) {
        evidence.status = 'ok';
        evidence.title = page.title || cleanTerm;
        evidence.extract = typeof page.extract === 'string' ? page.extract : '';
        evidence.aliasesRaw.push(...extractWikipediaAliasesFromPage(page));
        evidence.nativeAliasesRaw.push(...extractJapaneseAliasesFromWikiText(evidence.extract));
        const titleLatin = cleanLatinAlias(page.title);
        if (titleLatin && String(page.title || '').trim().toLowerCase() !== cleanTerm.toLowerCase()) {
          evidence.aliasesRaw.push(titleLatin);
        }
        const titleNative = cleanJapaneseAlias(page.title, cleanTerm);
        if (titleNative) evidence.nativeAliasesRaw.push(titleNative);
        evidence.isDisambig = isDisambiguationPage(page);
      } else if (cacheable) {
        evidence.status = 'missing';
      }
    } catch (err) {
      this.logger?.debug?.(`[图图] 维基百科查询「${cleanTerm}」失败：${err?.message || err}`);
    }

    if (cacheable || evidence.aliasesRaw.length > 0 || evidence.nativeAliasesRaw.length > 0) {
      this.aliasCacheSet(cacheKey, evidence);
    }
    return evidence;
  }

  async lookupMoegirlAliases(term) {
    const evidence = await this.getMoegirlEvidence(term);
    return normalizeAliasResults(evidence.aliasesRaw, LOOKUP_MAX_ALIASES);
  }

  async lookupWikipediaAliases(term) {
    const evidence = await this.getWikipediaEvidence(term);
    return normalizeAliasResults(evidence.aliasesRaw, LOOKUP_MAX_ALIASES);
  }

  /** 本地上游证据里的日文原生名（供 Pixiv/百度/必应检索；不参与 Wallhaven 英文标签） */
  async lookupKeywordNativeAliases(term) {
    const cleanTerm = normalizeKeyword(term);
    if (!cleanTerm) return [];
    const cacheKey = `native-alias:${cleanTerm.toLowerCase()}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached) return cached;
    const [moeEv, wikiEv] = await Promise.all([
      this.getMoegirlEvidence(cleanTerm),
      this.getWikipediaEvidence(cleanTerm),
    ]);
    const out = [];
    const add = (raw) => {
      const alias = cleanJapaneseAlias(raw, cleanTerm, { allowKanji: true });
      if (!alias) return;
      const lower = alias.toLowerCase();
      if (out.some((item) => item.toLowerCase() === lower)) return;
      out.push(alias);
    };
    for (const raw of [...(moeEv.nativeAliasesRaw || []), ...(wikiEv.nativeAliasesRaw || [])]) add(raw);
    const limited = out.slice(0, LOOKUP_MAX_ALIASES);
    if (limited.length > 0) this.aliasCacheSet(cacheKey, limited);
    return limited;
  }

  async fetchWikipediaWikitext(title) {
    try {
      const params = new URLSearchParams({
        action: 'query',
        titles: title,
        redirects: '1',
        converttitles: '1',
        prop: 'revisions',
        rvslots: 'main',
        rvprop: 'content',
        format: 'json',
        formatversion: '2',
      });
      const res = await this.request(`${this.wikipediaApiUrl}?${params.toString()}`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'MyBigFeiyu/1.0 (QQ bot; wallpaper keyword lookup)',
        },
        timeoutMs: this.lookupTimeoutMs,
        label: '维基百科词条',
      });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
      const pages = Array.isArray(data?.query?.pages) ? data.query.pages : [];
      const page = pages.find((item) => item && !item.missing);
      return page?.revisions?.[0]?.slots?.main?.content || '';
    } catch (err) {
      this.logger?.debug?.(`[图图] 读取维基百科词条「${title}」失败：${err?.message || err}`);
      return '';
    }
  }

  /** 用上下文（如「原神」）在维基百科搜索，解析消歧义页里对应条目的链接 */
  async searchWikipediaByContext(term, contextTerms) {
    const query = [...contextTerms, term].filter(Boolean).join(' ');
    const cacheKey = `wiki-context-search:${query.toLowerCase()}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached) return cached;

    const candidates = [];
    const add = (title) => {
      const value = String(title ?? '').trim();
      if (!value) return;
      if (contextTerms.some((context) => context.toLowerCase() === value.toLowerCase())) return;
      if (!candidates.includes(value)) candidates.push(value);
    };
    try {
      const params = new URLSearchParams({
        action: 'query',
        list: 'search',
        srsearch: query,
        srlimit: '5',
        format: 'json',
        formatversion: '2',
      });
      const res = await this.request(`${this.wikipediaApiUrl}?${params.toString()}`, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'MyBigFeiyu/1.0 (QQ bot; wallpaper keyword lookup)',
        },
        timeoutMs: this.lookupTimeoutMs,
        label: '维基百科搜索',
      });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
      const results = Array.isArray(data?.query?.search) ? data.query.search : [];
      const disambigTitles = [];
      for (const item of results) {
        const title = String(item?.title || '').trim();
        if (!title) continue;
        if (/消歧[义義]/.test(title)) {
          disambigTitles.push(title);
          continue;
        }
        const snippet = stripHtmlTags(item.snippet || '');
        if (textMentionsAnyTerm(`${title}\n${snippet}`, contextTerms)) add(title);
      }
      for (const title of disambigTitles.slice(0, 2)) {
        const wikitext = await this.fetchWikipediaWikitext(title);
        for (const candidate of extractContextCandidatesFromWikitext(wikitext, contextTerms, [term, ...contextTerms])) {
          add(candidate);
        }
      }
    } catch (err) {
      this.logger?.debug?.(`[图图] 维基百科搜索「${query}」失败：${err?.message || err}`);
    }

    if (candidates.length > 0) this.aliasCacheSet(cacheKey, candidates);
    return candidates;
  }

  async validateResolutionCandidate(title, contextTerms) {
    const [moe, wiki] = await Promise.all([
      this.getMoegirlEvidence(title),
      this.getWikipediaEvidence(title),
    ]);
    if ((moe.status === 'ok' && moe.isDisambig) || (wiki.status === 'ok' && wiki.isDisambig)) return null;
    const moeAliases = normalizeAliasResults(moe.aliasesRaw, LOOKUP_MAX_ALIASES);
    const wikiAliases = normalizeAliasResults(wiki.aliasesRaw, LOOKUP_MAX_ALIASES);
    if (moeAliases.length === 0 && wikiAliases.length === 0) return null;
    const moeContext = evidenceMatchesContext(moe, contextTerms);
    const wikiContext = evidenceMatchesContext(wiki, contextTerms);
    if (!moeContext && !wikiContext) return null;
    const overlap =
      moeAliases.length > 0 && wikiAliases.length > 0 && aliasesOverlap(moeAliases, wikiAliases);
    const bothExist = moe.status === 'ok' && wiki.status === 'ok';
    const score =
      (moeContext ? 5 : 0) +
      (wikiContext ? 5 : 0) +
      (moeAliases.length > 0 ? 2 : 0) +
      (wikiAliases.length > 0 ? 2 : 0) +
      (overlap ? 8 : 0) +
      (bothExist && (overlap || (moeContext && wikiContext)) ? 6 : 0);
    return { score, moeAliases, wikiAliases, moeContext, wikiContext, overlap };
  }

  async lookupKeywordAliases(term, contextTerms = []) {
    const cleanTerm = normalizeKeyword(term);
    if (!cleanTerm) return [];
    const contexts = [
      ...new Set(
        (Array.isArray(contextTerms) ? contextTerms : [])
          .map((item) => normalizeKeyword(item))
          .filter((item) => item && item.toLowerCase() !== cleanTerm.toLowerCase()),
      ),
    ];
    const cacheKey = `alias:${cleanTerm.toLowerCase()}|${contexts.join('|').toLowerCase()}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached) return cached;

    const [moeEv, wikiEv] = await Promise.all([
      this.getMoegirlEvidence(cleanTerm),
      this.getWikipediaEvidence(cleanTerm),
    ]);
    const moeAliases = normalizeAliasResults(moeEv.aliasesRaw, LOOKUP_MAX_ALIASES);
    const wikiAliases = normalizeAliasResults(wikiEv.aliasesRaw, LOOKUP_MAX_ALIASES);

    if (!moeEv.isDisambig && !wikiEv.isDisambig) {
      let moePart = moeAliases;
      let wikiPart = wikiAliases;
      // 两站指向不同译名且带了上下文时，只保留上下文真正命中的那一站，避免错配
      if (contexts.length > 0 && moePart.length > 0 && wikiPart.length > 0 && !aliasesOverlap(moePart, wikiPart)) {
        const moeCtx = evidenceMatchesContext(moeEv, contexts);
        const wikiCtx = evidenceMatchesContext(wikiEv, contexts);
        if (moeCtx && !wikiCtx) wikiPart = [];
        else if (wikiCtx && !moeCtx) moePart = [];
      }
      const merged = mergeAliasSources(moePart, wikiPart);
      if (merged.length > 0) this.aliasCacheSet(cacheKey, merged);
      return merged;
    }

    // 没有上下文时无法消歧，只采用非消歧义页的明确译名
    if (contexts.length === 0) {
      const merged = mergeAliasSources(
        moeEv.isDisambig ? [] : moeAliases,
        wikiEv.isDisambig ? [] : wikiAliases,
      );
      if (merged.length > 0) this.aliasCacheSet(cacheKey, merged);
      return merged;
    }

    // 先定位实体：从萌娘百科消歧义列表 + 维基百科上下文搜索收集候选，再逐一到两站交叉验证
    const candidateTitles = [];
    const addCandidate = (title) => {
      const value = String(title ?? '').trim();
      if (!value) return;
      if (contexts.some((context) => context.toLowerCase() === value.toLowerCase())) return;
      if (!candidateTitles.some((item) => item.toLowerCase() === value.toLowerCase())) candidateTitles.push(value);
    };
    for (const title of extractContextLinkCandidates(moeEv.linkEntries, contexts, [cleanTerm, ...contexts])) {
      addCandidate(title);
    }
    for (const title of await this.searchWikipediaByContext(cleanTerm, contexts)) {
      addCandidate(title);
    }
    if (!moeEv.isDisambig && evidenceMatchesContext(moeEv, contexts)) addCandidate(moeEv.title);
    if (!wikiEv.isDisambig && evidenceMatchesContext(wikiEv, contexts)) addCandidate(wikiEv.title);

    let best = null;
    for (const title of candidateTitles.slice(0, 6)) {
      const candidate = await this.validateResolutionCandidate(title, contexts);
      if (!candidate) continue;
      if (!best || candidate.score > best.score) best = candidate;
      // 两站都命中上下文、译名重合且互相印证时已是强匹配，无需再验证重复候选
      if (candidate.score >= 26) break;
    }

    if (best) {
      const moePart = best.moeContext ? best.moeAliases : [];
      const wikiPart =
        best.wikiContext || (best.moeContext && best.overlap) ? best.wikiAliases : [];
      const merged = mergeAliasSources(
        moePart.length > 0 ? moePart : best.overlap ? best.moeAliases : [],
        wikiPart.length > 0 ? wikiPart : [],
      );
      if (merged.length > 0) {
        this.aliasCacheSet(cacheKey, merged);
        return merged;
      }
    }

    // 候选都没通过时，只接受非消歧义且正文确实提到上下文的精确词条
    const fallbackMoe = !moeEv.isDisambig && evidenceMatchesContext(moeEv, contexts) ? moeAliases : [];
    const fallbackWiki = !wikiEv.isDisambig && evidenceMatchesContext(wikiEv, contexts) ? wikiAliases : [];
    const fallback = mergeAliasSources(fallbackMoe, fallbackWiki);
    if (fallback.length > 0) this.aliasCacheSet(cacheKey, fallback);
    return fallback;
  }

  // ---------- Pixiv 画师搜索：识别关键词里的画师名，再按画师作品与其它标签筛选 ----------

  /** 调用 Pixiv 公开作品搜索（按标签/关键词），返回作品基础条目（无需登录） */
  async fetchPixivSearchArtworks(word, { page = 1 } = {}) {
    const cleanWord = String(word ?? '').trim();
    if (!cleanWord) return [];
    const pageNo = Math.max(1, Math.trunc(Number(page) || 1));
    const cacheKey = `pixiv-search-art:${cleanWord.toLowerCase()}:${pageNo}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached) return cached;
    try {
      const encoded = encodeURIComponent(cleanWord);
      const url =
        `${this.pixivAjaxBaseUrl}/search/artworks/${encoded}` +
        `?word=${encoded}&order=date_d&mode=all&p=${pageNo}&s_mode=s_tag&lang=zh`;
      const res = await this.request(url, {
        headers: { Accept: 'application/json', Referer: 'https://www.pixiv.net/' },
        timeoutMs: this.lookupTimeoutMs,
        label: 'Pixiv 作品搜索',
      });
      const data = await res.json().catch(() => null);
      const list = data?.body?.illustManga?.data || data?.body?.illust?.data || [];
      const items = Array.isArray(list)
        ? list
            .filter((item) => item && /^\d+$/.test(String(item.id ?? '')))
            .map((item) => ({
              id: String(item.id),
              userId: item.userId !== undefined && item.userId !== null ? String(item.userId) : '',
              userName: String(item.userName ?? '').trim(),
              xRestrict: Number(item.xRestrict ?? 0),
              width: Number(item.width || 0),
              height: Number(item.height || 0),
            }))
        : [];
      if (data && !data.error && items.length > 0) this.aliasCacheSet(cacheKey, items);
      return items;
    } catch (err) {
      this.logger?.debug?.(`[图图] Pixiv 作品搜索「${cleanWord}」失败：${err?.message || err}`);
      return [];
    }
  }

  /** 通过 Pixiv 公开作品搜索找到名字精确匹配的画师 userId（支持假名/英文/多词画师名） */
  async searchPixivForUserIds(term) {
    const cleanTerm = String(term ?? '').trim();
    if (!cleanTerm) return [];
    const cacheKey = `pixiv-user-pixivsearch:${normalizeArtistName(cleanTerm)}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached) return cached;
    const target = normalizeArtistName(cleanTerm);
    const found = [];
    for (const page of [1, 2]) {
      const items = await this.fetchPixivSearchArtworks(cleanTerm, { page });
      for (const item of items) {
        if (!item.userId || !item.userName) continue;
        if (normalizeArtistName(item.userName) !== target) continue;
        if (!found.includes(item.userId)) found.push(item.userId);
      }
      if (found.length > 0) break;
    }
    if (found.length > 0) this.aliasCacheSet(cacheKey, found);
    return found;
  }

  async searchWebForPixivUserIds(term) {
    const cacheKey = `pixiv-user-search:${term.toLowerCase()}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached) return cached;
    const queries = [`${term} pixiv`, `${term} 画师 pixiv`];
    for (const query of queries) {
      try {
        const params = new URLSearchParams({ q: query, ensearch: '0', count: '20' });
        const res = await this.request(`${this.webSearchUrl}?${params.toString()}`, {
          headers: {
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
          },
          timeoutMs: this.lookupTimeoutMs,
          label: '网页搜索画师',
        });
        const html = await res.text();
        const visibleText = stripHtmlTags(
          html
            .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
            .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' '),
        );
        const ids = [];
        const add = (id) => {
          const value = String(id || '').trim();
          if (/^\d{4,12}$/.test(value) && !ids.includes(value)) ids.push(value);
        };
        for (const match of html.matchAll(/pixiv\.net\\?\/(?:en\\?\/)?users\\?\/(\d+)/gi)) add(match[1]);
        for (const match of html.matchAll(/pixiv\.net%(?:2F|2f)(?:en%2F)?users%2F(\d+)/gi)) add(match[1]);
        for (const match of html.matchAll(/pixivfind\.com\/artist\/[^"'\s<>]*?pixiv-(\d{4,12})/gi)) add(match[1]);
        const patterns = [
          /(?:pixiv\s*(?:id|用户)?|p站(?:\s*(?:id|用户)?)?|pid)\s*[:：]?\s*(\d{4,12})/gi,
        ];
        for (const re of patterns) {
          for (const match of visibleText.matchAll(re)) add(match[1]);
        }
        const limited = ids.slice(0, 8);
        if (limited.length > 0) {
          this.aliasCacheSet(cacheKey, limited);
          return limited;
        }
      } catch (err) {
        this.logger?.debug?.(`[图图] 网页搜索画师「${term}」失败：${err?.message || err}`);
      }
    }
    return [];
  }

  async lookupPixivArtist(term) {
    const cleanTerm = String(term ?? '').trim();
    if (!cleanTerm) return null;
    const cacheKey = `pixiv-artist:${cleanTerm}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached !== null) return cached || null;
    const termNorm = normalizeArtistName(cleanTerm);
    let found = null;
    const tryIds = async (ids) => {
      for (const id of ids) {
        if (!/^\d{1,15}$/.test(String(id))) continue;
        try {
          const res = await this.request(
            `${this.pixivAjaxBaseUrl}/user/${encodeURIComponent(id)}?full=1&lang=zh`,
            {
              headers: { Accept: 'application/json', Referer: 'https://www.pixiv.net/' },
              timeoutMs: this.lookupTimeoutMs,
              label: 'Pixiv 画师资料',
            },
          );
          const data = await res.json().catch(() => null);
          const body = data?.body;
          const name = typeof body?.name === 'string' ? body.name.trim() : '';
          if (name && normalizeArtistName(name) === termNorm && body?.userId) {
            return { id: String(body.userId || id), name, term: cleanTerm };
          }
        } catch (err) {
          this.logger?.debug?.(`[图图] 读取 Pixiv 画师资料 ${id} 失败：${err?.message || err}`);
        }
      }
      return null;
    };
    // 先走 Pixiv 站内公开作品搜索（对日文假名/英文画师名更可靠），再用网页搜索兜底（如 鬼针草）
    const directIds = await this.searchPixivForUserIds(cleanTerm);
    if (directIds.length > 0) found = await tryIds(directIds);
    if (!found) {
      const webIds = await this.searchWebForPixivUserIds(cleanTerm);
      const extraIds = webIds.filter((id) => !directIds.includes(id));
      if (extraIds.length > 0) found = await tryIds(extraIds);
    }
    if (found) {
      this.aliasCacheSet(cacheKey, found);
      return found;
    }
    this.aliasCacheSet(cacheKey, false);
    return null;
  }

  async fetchPixivArtistIllustIds(userId) {
    const cacheKey = `pixiv-artist-ids:${userId}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached) return cached;
    try {
      const res = await this.request(
        `${this.pixivAjaxBaseUrl}/user/${encodeURIComponent(userId)}/profile/all?lang=zh`,
        {
          headers: { Accept: 'application/json', Referer: 'https://www.pixiv.net/' },
          timeoutMs: this.lookupTimeoutMs,
          label: 'Pixiv 画师作品列表',
        },
      );
      const data = await res.json().catch(() => null);
      const illusts = data?.body?.illusts;
      const ids = Object.keys(illusts && typeof illusts === 'object' ? illusts : {})
        .filter((id) => /^\d+$/.test(id))
        .sort((a, b) => Number(b) - Number(a));
      if (ids.length > 0) this.aliasCacheSet(cacheKey, ids);
      return ids;
    } catch (err) {
      this.logger?.debug?.(`[图图] 读取 Pixiv 画师 ${userId} 作品列表失败：${err?.message || err}`);
      return [];
    }
  }

  async fetchPixivIllustDetail(illustId) {
    const cacheKey = `pixiv-illust:${illustId}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached !== null) return cached || null;
    try {
      const res = await this.request(
        `${this.pixivAjaxBaseUrl}/illust/${encodeURIComponent(illustId)}?lang=zh`,
        {
          headers: { Accept: 'application/json', Referer: 'https://www.pixiv.net/' },
          timeoutMs: this.lookupTimeoutMs,
          label: 'Pixiv 作品详情',
        },
      );
      const data = await res.json().catch(() => null);
      const body = data?.body;
      if (!body || !body.illustId) return null;
      const detail = {
        id: String(body.illustId || illustId),
        title: String(body.illustTitle || ''),
        description: stripHtmlTags(String(body.description || body.illustComment || '')).slice(0, 1200),
        xRestrict: Number(body.xRestrict ?? 0),
        restrict: Number(body.restrict ?? 0),
        illustType: Number(body.illustType ?? 0),
        sl: Number(body.sl ?? 6),
        width: Number(body.width),
        height: Number(body.height),
        tags: Array.isArray(body.tags?.tags)
          ? body.tags.tags.map((t) => String(t?.tag || '')).filter(Boolean)
          : [],
        urls: {
          original: typeof body.urls?.original === 'string' ? body.urls.original : '',
          regular: typeof body.urls?.regular === 'string' ? body.urls.regular : '',
        },
      };
      this.aliasCacheSet(cacheKey, detail);
      return detail;
    } catch (err) {
      this.logger?.debug?.(`[图图] 读取 Pixiv 作品 ${illustId} 失败：${err?.message || err}`);
      return null;
    }
  }

  async resolvePixivArtistForKeyword(rawKeyword) {
    const keyword = normalizeKeyword(rawKeyword);
    const stripped = stripGenericModifiers(keyword);
    if (!stripped) return null;
    const cacheKey = `pixiv-artist-resolve:${stripped.toLowerCase()}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached !== null) return cached || null;
    const terms = extractPixivArtistTerms(stripped);
    for (const term of terms) {
      const artist = await this.lookupPixivArtist(term);
      if (!artist) continue;
      const contextGroups = buildPixivContextGroups(stripped, term);
      const result = {
        artist,
        contextGroups,
        contextKey: contextGroups.map((group) => group.term).join(','),
      };
      this.aliasCacheSet(cacheKey, result);
      return result;
    }
    return null;
  }

  async searchPixivArtistWorks(rawKeyword, { excludeUrls = new Set(), resolved = null } = {}) {
    const resolvedInfo = resolved || (await this.resolvePixivArtistForKeyword(rawKeyword));
    if (!resolvedInfo) return [];
    const { artist, contextGroups, contextKey } = resolvedInfo;
    const scanKey = `pixiv-artist-scan:${artist.id}:${contextKey}`;
    let state = this.aliasCacheGet(scanKey);
    if (!state || typeof state.nextIndex !== 'number' || !Array.isArray(state.matches)) {
      state = { nextIndex: 0, matches: [] };
    }
    const exclude = excludeUrls instanceof Set ? excludeUrls : new Set();
    const hasUnused = () => state.matches.some((candidate) => !exclude.has(candidate.imageUrl));
    if (!hasUnused()) {
      const ids = await this.fetchPixivArtistIllustIds(artist.id);
      let batches = 0;
      while (
        state.nextIndex < ids.length &&
        state.nextIndex < PIXIV_MAX_SCAN &&
        batches < PIXIV_MAX_BATCHES_PER_CALL &&
        !hasUnused()
      ) {
        const batchIds = ids.slice(state.nextIndex, state.nextIndex + PIXIV_ILLUST_BATCH_SIZE);
        state.nextIndex += batchIds.length;
        batches += 1;
        const details = await Promise.all(batchIds.map((id) => this.fetchPixivIllustDetail(id)));
        for (const detail of details) {
          if (!detail) continue;
          if (detail.xRestrict !== 0 || detail.restrict !== 0 || detail.illustType === 2) continue;
          if (!Number.isFinite(detail.width) || !Number.isFinite(detail.height)) continue;
          if (!this.meetsResolution(detail.width, detail.height)) continue;
          if (!pixivDetailMatchesContext(detail, contextGroups)) continue;
          const imageUrl = detail.urls?.original;
          if (!imageUrl || !isSafeHttpUrl(imageUrl)) continue;
          if (state.matches.some((candidate) => candidate.imageUrl === imageUrl)) continue;
          state.matches.push({
            source: 'pixiv',
            sourceLabel: 'Pixiv 画师',
            id: detail.id,
            title: detail.title || `Pixiv ${detail.id}`,
            tags: detail.tags,
            imageUrl,
            pageUrl: `${this.pixivWorksPageUrl}/${detail.id}`,
            width: detail.width,
            height: detail.height,
            fileSize: null,
            referer: 'https://www.pixiv.net/',
          });
        }
      }
      this.aliasCacheSet(scanKey, state);
    }
    return state.matches.slice();
  }

  /** Pixiv 公开标签/关键词搜索（二次元角色/作品/主题），过滤 R-18 与低清后返回可下载候选 */
  async searchPixivTagWorks(rawKeyword, { terms = [], excludeUrls = new Set() } = {}) {
    const baseWord = stripGenericModifiers(normalizeKeyword(rawKeyword));
    const words = [];
    for (const raw of [...(Array.isArray(terms) ? terms : []), baseWord]) {
      const word = String(raw ?? '').trim();
      if (!word || word.length < 2) continue;
      if (words.some((item) => item.toLowerCase() === word.toLowerCase())) continue;
      words.push(word);
    }
    const limitedWords = words.slice(0, 3);
    if (limitedWords.length === 0) return [];
    const cacheKey = `pixiv-tag-scan:${limitedWords.map((w) => w.toLowerCase()).join('|')}`;
    const exclude = excludeUrls instanceof Set ? excludeUrls : new Set();
    let state = this.aliasCacheGet(cacheKey);
    if (state && Array.isArray(state.matches) && state.matches.some((c) => !exclude.has(c.imageUrl))) {
      return state.matches.slice();
    }
    const ids = [];
    const seenIds = new Set();
    for (const word of limitedWords) {
      for (const page of [1, 2]) {
        const items = await this.fetchPixivSearchArtworks(word, { page });
        for (const item of items) {
          if (!item?.id || seenIds.has(item.id)) continue;
          if (item.xRestrict && item.xRestrict !== 0) continue;
          if (item.width && item.height && !this.meetsResolution(item.width, item.height)) continue;
          seenIds.add(item.id);
          ids.push(item.id);
          if (ids.length >= 40) break;
        }
        if (ids.length >= 40 || items.length === 0) break;
      }
      if (ids.length >= 40) break;
    }
    const matches = [];
    for (let i = 0; i < ids.length && matches.length < 32; i += PIXIV_ILLUST_BATCH_SIZE) {
      const batchIds = ids.slice(i, i + PIXIV_ILLUST_BATCH_SIZE);
      const details = await Promise.all(batchIds.map((id) => this.fetchPixivIllustDetail(id)));
      for (const detail of details) {
        if (!detail) continue;
        if (detail.xRestrict !== 0 || detail.restrict !== 0 || detail.illustType === 2) continue;
        if (!Number.isFinite(detail.width) || !Number.isFinite(detail.height)) continue;
        if (!this.meetsResolution(detail.width, detail.height)) continue;
        const imageUrl = detail.urls?.original;
        if (!imageUrl || !isSafeHttpUrl(imageUrl)) continue;
        if (matches.some((candidate) => candidate.imageUrl === imageUrl)) continue;
        matches.push({
          source: 'pixiv',
          sourceLabel: 'Pixiv 搜索',
          id: detail.id,
          title: detail.title || `Pixiv ${detail.id}`,
          tags: detail.tags,
          imageUrl,
          pageUrl: `${this.pixivWorksPageUrl}/${detail.id}`,
          width: detail.width,
          height: detail.height,
          fileSize: null,
          referer: 'https://www.pixiv.net/',
        });
      }
    }
    if (matches.length > 0) this.aliasCacheSet(cacheKey, { matches });
    return matches;
  }

  /**
   * 解析中文关键词：先查本地准确标签映射，剩余中文词再查萌娘百科（优先）与维基百科译名。
   * 返回按可能性排序的 Wallhaven 查询与供百度/必应补充的英文查询变体。
   */
  async resolveKeywordForWallhaven(rawKeyword) {
    const keyword = normalizeKeyword(rawKeyword);
    const stripped = stripGenericModifiers(keyword);
    if (!stripped) {
      return { wallQueries: [], extraVariants: [], kbResolved: false, searchTerms: [], acgEvidence: false, artistEvidence: false };
    }
    const cacheKey = `resolved:${stripped.toLowerCase()}`;
    const cached = this.aliasCacheGet(cacheKey);
    if (cached) return cached;

    // 日系 Galgame 制作社/品牌：本地字典优先，直接映射到日文正式品牌名/代表作品标签（Pixiv 优先），
    // 避免把「夜羊社 / 柚子社 / 八月社」当普通中文词去搜百度或把制作社误认成画师。
    const brandResolved = resolveGalgameBrand(stripped);
    if (brandResolved) {
      const result = {
        wallQueries: [],
        extraVariants: brandResolved.extraVariants.slice(0, LOOKUP_MAX_EXTRA_VARIANTS),
        kbResolved: true,
        searchTerms: brandResolved.pixivTerms,
        acgEvidence: true,
        artistEvidence: false,
        brandFocused: true,
        primaryKeyword: brandResolved.primaryKeyword,
      };
      this.aliasCacheSet(cacheKey, result);
      return result;
    }

    if (isGenericMoeAnimeKeyword(stripped)) {
      const result = {
        wallQueries: [...MOE_WALLHAVEN_QUERIES],
        extraVariants: [...MOE_EXTRA_SEARCH_VARIANTS],
        kbResolved: false,
        searchTerms: [...MOE_PIXIV_SEARCH_TERMS],
        acgEvidence: true,
        artistEvidence: false,
        moeFocused: true,
        primaryKeyword: MOE_PRIMARY_SEARCH_KEYWORD,
      };
      this.aliasCacheSet(cacheKey, result);
      return result;
    }

    const hasKana = KANA_RE.test(stripped);
    const localOnly = translateKeywordForWallhaven(keyword);
    if (localOnly && !hasKana) {
      const result = {
        wallQueries: [localOnly],
        extraVariants: [],
        kbResolved: false,
        searchTerms: [...new Set([stripped, localOnly])],
        acgEvidence: false,
        artistEvidence: false,
      };
      this.aliasCacheSet(cacheKey, result);
      return result;
    }
    if (!CHINESE_RE.test(stripped) && !hasKana) {
      const normalized = stripped.toLowerCase();
      const result = {
        wallQueries: [normalized],
        extraVariants: [],
        kbResolved: false,
        searchTerms: [...new Set([stripped, normalized])],
        acgEvidence: false,
        artistEvidence: false,
      };
      this.aliasCacheSet(cacheKey, result);
      return result;
    }

    const pieces = [];
    const trimRawToken = (text) =>
      String(text ?? '')
        .replace(/^[\s,，、。.！!?？:：;"'“”‘’()（）[\]【】]+/, '')
        .replace(/[\s,，、。.！!?？:：;"'“”‘’()（）[\]【】]+$/, '')
        .trim();
    for (const rawToken of stripped.split(/\s+/)) {
      if (!rawToken) continue;
      const runs = [];
      let current = '';
      let currentCjk = null;
      const flush = () => {
        if (!current) return;
        runs.push({ cjk: currentCjk === true, text: current });
        current = '';
      };
      for (const ch of rawToken) {
        // 汉字与假名保持在同一段，避免把「藤ちょこ」「初音ミク」这类日文名拆散
        const cjk = CJK_NAME_CHAR_RE.test(ch);
        if (currentCjk !== null && cjk !== currentCjk) flush();
        currentCjk = cjk;
        current += ch;
      }
      flush();
      for (const run of runs) {
        if (!run.cjk) {
          const raw = trimRawToken(run.text);
          if (raw) pieces.push({ type: 'raw', text: raw.toLowerCase() });
          continue;
        }
        let text = run.text;
        if (!KANA_RE.test(text)) {
          for (const key of KEYWORD_TAG_KEYS) {
            if (!text.includes(key)) continue;
            text = text.split(key).join(`\u0001${KEYWORD_TAG_MAP.get(key)}\u0001`);
          }
        }
        for (const part of text.split('\u0001')) {
          const trimmed = part.trim();
          if (!trimmed) continue;
          if (CHINESE_RE.test(trimmed) || KANA_RE.test(trimmed)) pieces.push({ type: 'han', text: trimmed });
          else pieces.push({ type: 'trusted', text: trimmed.toLowerCase() });
        }
      }
    }

    const hanTerms = [...new Set(pieces.filter((piece) => piece.type === 'han').map((piece) => piece.text))];
    if (hanTerms.length === 0) {
      const result = {
        wallQueries: [],
        extraVariants: [],
        kbResolved: false,
        searchTerms: [stripped],
        acgEvidence: false,
        artistEvidence: false,
      };
      return result;
    }
    const contextTermsFor = (term) => {
      const rest = stripped.split(term).join(' ');
      return [
        ...new Set(
          rest
            .split(/[\s,，、。.！!?？:：;；/\\|()（）[\]【】"'“”‘’]+/)
            .map((item) => item.trim())
            .filter((item) => item && item !== term && (CHINESE_RE.test(item) || KANA_RE.test(item))),
        ),
      ];
    };
    const aliasMap = new Map();
    const nativeAliasMap = new Map();
    await Promise.all(
      hanTerms.map(async (term) => {
        const contextTerms = contextTermsFor(term);
        // 先查拉丁译名（证据会进入缓存），再取同一份证据里的日文原生名
        const latinAliases = await this.lookupKeywordAliases(term, contextTerms);
        const nativeAliases = await this.lookupKeywordNativeAliases(term);
        aliasMap.set(term, latinAliases);
        nativeAliasMap.set(term, nativeAliases);
      }),
    );
    const resolvedAliasList = [
      ...new Set(hanTerms.flatMap((term) => aliasMap.get(term) || [])),
    ];
    const nativeAliasList = [
      ...new Set(hanTerms.flatMap((term) => nativeAliasMap.get(term) || [])),
    ];
    const kbResolved = resolvedAliasList.length > 0;
    let acgEvidence = false;
    let artistEvidence = false;
    const evidenceList = [];
    await Promise.all(
      hanTerms.map(async (term) => {
        const [moe, wiki] = await Promise.all([this.getMoegirlEvidence(term), this.getWikipediaEvidence(term)]);
        evidenceList.push(moe, wiki);
      }),
    );
    const evidenceText = evidenceList
      .filter((ev) => ev?.status === 'ok')
      .map((ev) => `${ev.title || ''}\n${ev.extract || ''}`)
      .join('\n');
    if (evidenceText) {
      artistEvidence =
        /(插画家|插畫家|插画师|插畫師|漫画家|漫畫家|绘师|繪師|画师|畫師|illustrator|manga artist|イラストレーター|絵師|漫画家|画家)/i.test(
          evidenceText,
        );
      acgEvidence =
        /(动画|動畫|漫画|漫畫|动漫|動漫|游戏|遊戲|登场角色|登場角色|角色|声优|聲優|轻小说|輕小說|二次元|vocaloid|初音|原神|崩坏|星穹|明日方舟|蔚蓝档案|bang dream|偶像|vtuber|虚拟主播|anime|manga|game|ギャルゲ|エロゲ|アダルトゲーム|ビジュアルノベル|同人ゲーム|同人社团|同人社團|制作会社|ゲームブランド|アニメ|漫画|ゲーム|キャラクター)/i.test(
          evidenceText,
        );
    }
    if (nativeAliasList.length > 0 && /(galgame|ギャルゲ|エロゲ|美少女ゲーム|同人|ゲーム|游戏|遊戲)/i.test(evidenceText)) {
      acgEvidence = true;
    }
    if (hanTerms.some((term) => !(aliasMap.get(term)?.length > 0))) {
      // 有中文/日文词未查到拉丁译名时不硬搜 Wallhaven，避免标签错配；仍把日文原生名/拉丁译名交给 Pixiv 标签与百度/必应
      const fallbackSearchTerms = [...new Set([stripped, ...resolvedAliasList, ...nativeAliasList])].slice(0, 4);
      const fallbackPrimary = nativeAliasList[0] || resolvedAliasList[0] || '';
      const fallbackExtra = [...new Set([...resolvedAliasList, ...nativeAliasList])]
        .filter((item) => item && item.toLowerCase() !== stripped.toLowerCase())
        .slice(0, LOOKUP_MAX_EXTRA_VARIANTS);
      const fallbackResult = {
        wallQueries: [],
        extraVariants: fallbackExtra,
        kbResolved,
        searchTerms: fallbackSearchTerms,
        acgEvidence,
        artistEvidence,
        ...(fallbackPrimary ? { primaryKeyword: fallbackPrimary } : {}),
        ...(nativeAliasList.length > 0 ? { nativeResolved: true } : {}),
      };
      if (fallbackPrimary || fallbackExtra.length > 0) this.aliasCacheSet(cacheKey, fallbackResult);
      return fallbackResult;
    }

    const render = (aliasChoices, { includeRaw = true, includeTrusted = true } = {}) => {
      const parts = [];
      for (const piece of pieces) {
        if (piece.type === 'trusted') {
          if (includeTrusted) parts.push(piece.text);
        } else if (piece.type === 'han') {
          parts.push(aliasChoices.get(piece.text) || '');
        } else if (piece.type === 'raw' && includeRaw) {
          parts.push(piece.text);
        }
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim().toLowerCase();
    };

    const primaryAliases = new Map(hanTerms.map((term) => [term, aliasMap.get(term)[0]]));
    const normalizeQuery = (value) =>
      String(value ?? '')
        .replace(/[!！?？。.,，;；:：]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
    const addTo = (list, value) => {
      const normalized = normalizeQuery(value);
      if (normalized && !list.includes(normalized)) list.push(normalized);
    };
    const rawQueries = [];
    const plainQueries = [];
    const hasRawPieces = pieces.some((piece) => piece.type === 'raw');

    if (hasRawPieces) {
      addTo(rawQueries, render(primaryAliases, { includeRaw: true, includeTrusted: true }));
    }
    addTo(plainQueries, render(primaryAliases, { includeRaw: false, includeTrusted: true }));
    // 组合标签在 Wallhaven 可能因过严为 0（如 后藤一里 猫耳 → gotou hitori catgirl 为 0），保留纯译名兜底
    addTo(plainQueries, render(primaryAliases, { includeRaw: false, includeTrusted: false }));
    for (const term of hanTerms) {
      const aliases = aliasMap.get(term) || [];
      for (let i = 1; i < aliases.length; i += 1) {
        const choices = new Map(primaryAliases);
        choices.set(term, aliases[i]);
        if (hasRawPieces) {
          addTo(rawQueries, render(choices, { includeRaw: true, includeTrusted: true }));
        }
        addTo(plainQueries, render(choices, { includeRaw: false, includeTrusted: true }));
        addTo(plainQueries, render(choices, { includeRaw: false, includeTrusted: false }));
      }
    }

    // 自己输入的英文/数字词（如 coser）代表明确意图：Wallhaven 只查带原词的组合，避免把「coser」丢掉变成纯插画；
    // 但百度/必应仍额外尝试纯译名，扩大可搜到的资源。
    const wallQueries = (hasRawPieces ? rawQueries : plainQueries).slice(0, LOOKUP_MAX_WALL_QUERIES);
    const extraPool = hasRawPieces ? [...rawQueries.slice(0, 1), ...plainQueries] : plainQueries;
    const extraVariants = extraPool.slice(0, LOOKUP_MAX_EXTRA_VARIANTS);
    const searchTerms = [...new Set([stripped, ...resolvedAliasList, ...nativeAliasList, ...wallQueries, ...extraVariants])].slice(0, 5);
    const result = {
      wallQueries,
      extraVariants,
      kbResolved: kbResolved && (wallQueries.length > 0 || extraVariants.length > 0),
      searchTerms,
      acgEvidence,
      artistEvidence,
    };
    if (wallQueries.length > 0 || extraVariants.length > 0) this.aliasCacheSet(cacheKey, result);
    return result;
  }

  // ---------- 检索记录持久化：每检索一次保存一次，后续避开重复图 ----------

  async loadHistory() {
    if (this.historyLoaded) return this.history;
    this.historyLoaded = true;
    this.history = { version: 1, used: [] };
    try {
      const data = JSON.parse(await fs.promises.readFile(this.historyFile, 'utf8'));
      if (Array.isArray(data?.used)) {
        this.history = {
          version: 1,
          used: data.used.filter((e) => e && typeof e === 'object' && (e.imageUrl || e.hash)),
        };
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        this.logger?.warn?.(`[图图] 读取检索记录失败，将重新记录：${err?.message || err}`);
      }
    }
    return this.history;
  }

  async saveHistory() {
    try {
      await fs.promises.mkdir(this.outDir, { recursive: true });
      const tmp = `${this.historyFile}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify(this.history, null, 2), 'utf8');
      await fs.promises.rename(tmp, this.historyFile);
    } catch (err) {
      this.logger?.warn?.(`[图图] 保存检索记录失败：${err?.message || err}`);
    }
  }

  async recordUsed(entry) {
    await this.loadHistory();
    this.history.used.push({ ...entry, at: new Date(this.now()).toISOString() });
    if (this.history.used.length > this.historyMaxEntries) {
      this.history.used = this.history.used.slice(-this.historyMaxEntries);
    }
    await this.saveHistory();
  }

  // ---------- 多源检索 ----------

  async searchWallhaven(tagQuery, keyword) {
    const cacheKey = `wallhaven:${tagQuery.toLowerCase()}`;
    const cached = this.cacheGet(cacheKey);
    if (cached) return cached;
    const thresholds = [
      { atleast: `${this.preferredWidth}x${this.preferredHeight}`, preferred: true },
      { atleast: `${this.minWidth}x${this.minHeight}`, preferred: false },
    ];
    const candidates = [];
    const seen = new Set();
    let lastError = null;
    let succeeded = false;
    for (const threshold of thresholds) {
      try {
        const params = new URLSearchParams({
          q: tagQuery,
          categories: '111',
          purity: '100',
          sorting: 'relevance',
          order: 'desc',
          atleast: threshold.atleast,
          page: '1',
        });
        const res = await this.request(`${this.wallhavenApiUrl}?${params.toString()}`, {
          headers: { Accept: 'application/json' },
          timeoutMs: this.searchTimeoutMs,
          label: 'Wallhaven 搜索',
        });
        const data = await res.json();
        succeeded = true;
        const list = Array.isArray(data?.data) ? data.data : [];
        for (const item of list) {
          if (!item || typeof item.path !== 'string' || !isSafeHttpUrl(item.path) || seen.has(item.path)) continue;
          if (item.purity && item.purity !== 'sfw') continue;
          const w = Number(item.dimension_x);
          const h = Number(item.dimension_y);
          if (!this.meetsResolution(w, h)) continue;
          if (threshold.preferred && !this.meetsPreferred(w, h)) continue;
          if (Number(item.file_size) > this.maxBytes) continue;
          seen.add(item.path);
          candidates.push({
            source: 'wallhaven',
            sourceLabel: 'Wallhaven',
            id: String(item.id || ''),
            title: `Wallhaven ${item.id || keyword}`,
            imageUrl: item.path,
            pageUrl: typeof item.url === 'string' ? item.url : '',
            width: w,
            height: h,
            fileSize: Number(item.file_size) || null,
            referer: 'https://wallhaven.cc/',
          });
        }
        if (candidates.length > 0) break;
      } catch (err) {
        lastError = err;
        this.logger?.warn?.(`[图图] Wallhaven 查询「${tagQuery}」(${threshold.atleast}) 失败：${err?.message || err}`);
        if (!succeeded) break;
      }
    }
    if (candidates.length === 0 && !succeeded && lastError) throw lastError;
    this.cacheSet(cacheKey, candidates);
    return candidates;
  }

  async searchBaiduImages(keyword, extraVariants = []) {
    const extras = (Array.isArray(extraVariants) ? extraVariants : [])
      .map((v) => String(v ?? '').trim())
      .filter(Boolean);
    const cacheKey = `baidu:${keyword.toLowerCase()}|${extras.join('|')}`;
    const cached = this.cacheGet(cacheKey);
    if (cached) return cached;
    const variants = [];
    const addVariant = (v) => {
      const s = v.trim();
      if (s && !variants.includes(s)) variants.push(s);
    };
    addVariant(keyword);
    for (const extra of extras) addVariant(extra);
    if (!/壁纸|wallpaper/i.test(keyword)) addVariant(`${keyword} 壁纸`);
    if (!/高清|超清|4k|8k/i.test(keyword)) addVariant(`${keyword} 高清`);
    const candidates = [];
    const seen = new Set();
    let lastError = null;
    let succeeded = false;
    outer: for (const variant of variants) {
      const tokens = keywordCoreTokens(variant);
      const hasChinese = tokens.some((t) => /[\u4e00-\u9fa5]/.test(t));
      for (const pn of [0, 30]) {
        try {
          const params = new URLSearchParams({
            tn: 'resultjson_com',
            ipn: 'rj',
            word: variant,
            pn: String(pn),
            rn: '30',
            ie: 'utf-8',
            oe: 'utf-8',
          });
          const res = await this.request(`${this.baiduImagesUrl}?${params.toString()}`, {
            headers: { Accept: 'application/json,text/plain,*/*', Referer: 'https://image.baidu.com/' },
            timeoutMs: this.searchTimeoutMs,
            label: '百度图片搜索',
          });
          const text = await res.text();
          let data;
          try {
            data = parseLooseJson(text);
          } catch (err) {
            throw new Error(`百度图片返回数据无法解析：${err?.message || err}`);
          }
          succeeded = true;
          const list = Array.isArray(data?.data) ? data.data : [];
          for (const item of list) {
            if (!item || !Array.isArray(item.replaceUrl) || item.replaceUrl.length === 0) continue;
            const raw = item.replaceUrl[0] || {};
            const imageUrl = raw.ObjURL || raw.ObjUrl || '';
            if (!imageUrl || seen.has(imageUrl) || !isSafeHttpUrl(imageUrl) || isLikelyBlockedImageHost(imageUrl)) {
              continue;
            }
            const w = Number(item.width);
            const h = Number(item.height);
            if (Number.isFinite(w) && Number.isFinite(h) && !this.meetsResolution(w, h)) continue;
            const title = decodeHtmlEntities(item.fromPageTitleEnc || '');
            if (hasChinese && title && tokens.length > 0) {
              const lower = title.toLowerCase();
              if (!tokens.some((t) => lower.includes(t))) continue; // 标签/配字不相关的图不要
            }
            const pageUrl = raw.FromURL || raw.FromUrl || '';
            seen.add(imageUrl);
            candidates.push({
              source: 'baidu',
              sourceLabel: '百度图片',
              id: '',
              title: title || keyword,
              imageUrl,
              pageUrl: pageUrl && isSafeHttpUrl(pageUrl) ? pageUrl : '',
              width: w,
              height: h,
              fileSize: null,
              referer: 'https://image.baidu.com/',
            });
          }
          if (candidates.length >= 15) break outer;
          if (candidates.length >= 8) break; // 结果足够时不再翻页；不足则继续翻下一页补充可用候选
        } catch (err) {
          lastError = err;
          this.logger?.warn?.(`[图图] 百度图片搜索「${variant}」失败：${err?.message || err}`);
        }
      }
    }
    if (candidates.length === 0 && !succeeded && lastError) throw lastError;
    const ordered = prepareHighResFirst(candidates, (w, h) => this.meetsPreferred(w, h));
    this.cacheSet(cacheKey, ordered);
    return ordered;
  }

  async searchBingImages(keyword, extraVariants = []) {
    const extras = (Array.isArray(extraVariants) ? extraVariants : [])
      .map((v) => String(v ?? '').trim())
      .filter(Boolean);
    const cacheKey = `bing:${keyword.toLowerCase()}|${extras.join('|')}`;
    const cached = this.cacheGet(cacheKey);
    if (cached) return cached;
    const variants = [];
    const addVariant = (v) => {
      const s = v.trim();
      if (s && !variants.includes(s)) variants.push(s);
    };
    addVariant(keyword);
    for (const extra of extras) addVariant(extra);
    if (!/高清|超清|4k|8k/i.test(keyword)) addVariant(`${keyword} 高清`);
    if (!/壁纸|wallpaper/i.test(keyword)) addVariant(`${keyword} 壁纸`);
    const candidates = [];
    const seen = new Set();
    let lastError = null;
    let succeeded = false;
    outer: for (const q of variants) {
      const urls = [
        `${this.bingImagesUrl}?q=${encodeURIComponent(q)}&adlt=strict&qft=${encodeURIComponent('+filterui:imagesize-wallpaper')}&form=IRFLTR&first=1`,
        `${this.bingImagesUrl}?q=${encodeURIComponent(q)}&form=HDRSC2&first=1`,
      ];
      for (const url of urls) {
        try {
          const res = await this.request(url, {
            headers: { Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
            timeoutMs: this.searchTimeoutMs,
            label: '必应图片搜索',
          });
          const html = await res.text();
          succeeded = true;
          if (!html.includes('murl') && !html.includes('iusc')) continue;
          for (const match of html.matchAll(/class="iusc"[^>]*?\bm="([^"]+)"/g)) {
            try {
              const meta = JSON.parse(decodeHtmlEntities(match[1]));
              const imageUrl = meta?.murl || '';
              if (!imageUrl || seen.has(imageUrl) || !isSafeHttpUrl(imageUrl) || isLikelyBlockedImageHost(imageUrl)) {
                continue;
              }
              const pageUrl = meta.purl || '';
              seen.add(imageUrl);
              candidates.push({
                source: 'bing',
                sourceLabel: '必应图片搜索',
                id: '',
                title: meta.t || keyword,
                imageUrl,
                pageUrl: pageUrl && isSafeHttpUrl(pageUrl) ? pageUrl : '',
                width: 0,
                height: 0,
                fileSize: null,
                referer: '',
              });
            } catch {
              // 跳过无法解析的条目
            }
            if (candidates.length >= 25) break;
          }
          if (candidates.length === 0) {
            for (const match of html.matchAll(/murl(?:&quot;|")\s*:\s*(?:&quot;|")(.*?)(?:&quot;|")/g)) {
              const imageUrl = decodeHtmlEntities(match[1]);
              if (!imageUrl || seen.has(imageUrl) || !isSafeHttpUrl(imageUrl) || isLikelyBlockedImageHost(imageUrl)) {
                continue;
              }
              seen.add(imageUrl);
              candidates.push({
                source: 'bing',
                sourceLabel: '必应图片搜索',
                id: '',
                title: keyword,
                imageUrl,
                pageUrl: '',
                width: 0,
                height: 0,
                fileSize: null,
                referer: '',
              });
              if (candidates.length >= 25) break;
            }
          }
          if (candidates.length > 0) break outer;
        } catch (err) {
          lastError = err;
          this.logger?.warn?.(`[图图] 必应图片搜索「${q}」失败：${err?.message || err}`);
        }
      }
    }
    if (candidates.length === 0 && !succeeded && lastError) throw lastError;
    this.cacheSet(cacheKey, candidates);
    return candidates;
  }

  async downloadCandidate(candidate) {
    const res = await this.request(candidate.imageUrl, {
      headers: {
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        ...(candidate.referer ? { Referer: candidate.referer } : {}),
      },
      timeoutMs: this.timeoutMs,
      label: '图片下载',
    });
    const contentLength = Number(res.headers?.get?.('content-length'));
    if (Number.isFinite(contentLength) && contentLength > this.maxBytes) {
      throw new Error(`图片过大（${Math.round(contentLength / 1048576)}MB）`);
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length <= 0) throw new Error('图片内容为空');
    if (buffer.length > this.maxBytes) throw new Error('图片超过大小限制');
    const info = detectImageInfo(buffer);
    if (!info) throw new Error('下载内容不是可识别的图片');
    if (!this.meetsResolution(info.width, info.height)) {
      throw new Error(`分辨率不足（${info.width}x${info.height}）`);
    }
    return { ...candidate, buffer, ...info, bytes: buffer.length };
  }

  async saveImage(buffer, format) {
    await fs.promises.mkdir(this.outDir, { recursive: true });
    const token = `${this.now()}-${randomBytes(3).toString('hex')}`;
    const ext = format === 'jpeg' ? 'jpg' : format;
    const filePath = path.join(this.outDir, `tutu-${token}.${ext}`);
    await fs.promises.writeFile(filePath, buffer);
    await pruneOldImages(this.outDir);
    return filePath;
  }

  async findImage(rawKeyword) {
    const keyword = normalizeKeyword(rawKeyword);
    if (!keyword) return { found: false, keyword: '', reason: 'empty' };
    const history = await this.loadHistory();
    const usedUrls = new Set(history.used.map((e) => e.imageUrl).filter(Boolean));
    const usedHashes = new Set(history.used.map((e) => e.hash).filter(Boolean));
    const failures = [];
    const searchErrors = [];
    let searchSuccess = false;

    const tryCandidatePool = async (candidates, { allowUsed = false } = {}) => {
      if (!candidates.length) return null;
      let attempts = 0;
      for (const candidate of candidates) {
        if (attempts >= this.maxAttempts) break;
        if (isLikelyBlockedImageHost(candidate.imageUrl)) continue;
        if (!allowUsed && usedUrls.has(candidate.imageUrl)) continue;
        attempts += 1;
        try {
          const image = await this.downloadCandidate(candidate);
          const hash = createHash('sha256').update(image.buffer).digest('hex');
          if (!allowUsed && usedHashes.has(hash)) {
            failures.push(`${candidate.source}:重复图片已跳过`);
            continue;
          }
          const savedPath = await this.saveImage(image.buffer, image.format);
          await this.recordUsed({
            keyword,
            imageUrl: image.imageUrl,
            pageUrl: image.pageUrl,
            hash,
            source: image.source,
            width: image.width,
            height: image.height,
            bytes: image.bytes,
            path: path.basename(savedPath),
          });
          usedUrls.add(image.imageUrl);
          usedHashes.add(hash);
          return {
            found: true,
            keyword,
            path: savedPath,
            format: image.format,
            width: image.width,
            height: image.height,
            bytes: image.bytes,
            source: image.source,
            sourceLabel: image.sourceLabel,
            title: image.title,
            pageUrl: image.pageUrl,
            imageUrl: image.imageUrl,
          };
        } catch (err) {
          failures.push(`${candidate.source}:${err?.message || err}`);
          this.logger?.warn?.(`[图图] 候选图片不可用 ${candidate.imageUrl}：${err?.message || err}`);
        }
      }
      return null;
    };

    const resolution = await this.resolveKeywordForWallhaven(keyword);
    const searchKeyword = resolution.primaryKeyword || keyword;
    const strippedKeyword = stripGenericModifiers(keyword);
    const hasKanaKeyword = KANA_RE.test(strippedKeyword);
    const hasArtistCue = /(画师|畫師|绘师|繪師|插画师|插畫師|插画家|插畫家|illustrator|artist|pixiv|p站)/i.test(keyword);
    // 模糊匹配优先级：萌宅泛词优先走萌宅检索方案；萌娘百科/维基百科解析出 ACG 实体时先走知识库标签；
    // 知识库没命中（或用户明确找画师）时先查 Pixiv 画师并把该画师作品排在其它图源之前。
    const allowArtistLookup =
      !resolution.moeFocused &&
      !resolution.brandFocused &&
      !resolution.nativeResolved &&
      (hasArtistCue || !resolution.kbResolved || !resolution.acgEvidence || resolution.artistEvidence);
    const artistResolved = allowArtistLookup ? await this.resolvePixivArtistForKeyword(keyword) : null;
    const sources = [];
    if (artistResolved) {
      sources.push({
        name: 'pixiv-artist',
        search: () => this.searchPixivArtistWorks(keyword, { excludeUrls: usedUrls, resolved: artistResolved }),
      });
    }
    for (const wallQuery of resolution.wallQueries) {
      sources.push({ name: 'wallhaven', search: () => this.searchWallhaven(wallQuery, keyword) });
    }
    const acgHint =
      resolution.kbResolved ||
      resolution.acgEvidence ||
      resolution.nativeResolved ||
      resolution.moeFocused ||
      hasKanaKeyword ||
      /(二次元|动漫|動漫|漫画|漫畫|动画|動畫|acg|anime|manga|galgame|gal game|eroge|visual novel|美少女游戏|美少女遊戲|视觉小说|視覺小說|ギャルゲ|ギャルゲー|エロゲ|エロゲー|アダルトゲーム|ビジュアルノベル|同人游戏|同人遊戲|pixiv|p站|同人|角色|插画|cosplay|coser|初音|原神|崩坏|星穹|明日方舟|蔚蓝档案|东方project|東方project|touhou|fate|vtuber|虚拟主播|游戏公司|遊戲公司|制作社|同人社团|同人社團)/i.test(keyword);
    if (!artistResolved && acgHint) {
      sources.push({
        name: 'pixiv-tag',
        search: () =>
          this.searchPixivTagWorks(searchKeyword, { terms: resolution.searchTerms || [], excludeUrls: usedUrls }),
      });
    }
    sources.push({
      name: 'baidu',
      search: () => this.searchBaiduImages(searchKeyword, resolution.extraVariants),
    });
    sources.push({
      name: 'bing',
      search: () => this.searchBingImages(searchKeyword, resolution.extraVariants),
    });

    const fallbackPool = [];
    for (const source of sources) {
      let candidates = [];
      try {
        candidates = await source.search();
        // 画师/二次元增强源是可选的：没匹配到不算一次成功的网络搜索，避免掩盖其它图片源全部报错
        if (!['pixiv-artist', 'pixiv-tag'].includes(source.name) || candidates.length > 0) searchSuccess = true;
      } catch (err) {
        searchErrors.push(err);
        this.logger?.warn?.(`[图图] ${source.name} 搜索失败：${err?.message || err}`);
        continue;
      }
      if (resolution.moeFocused && candidates.length > 0) {
        const filtered = candidates.filter((candidate) => !isMainstreamShonenCandidate(candidate));
        if (filtered.length !== candidates.length) {
          this.logger?.info?.(
            `[图图] 萌宅取向过滤大众少年漫候选 ${candidates.length - filtered.length} 张（keyword=${keyword}）`,
          );
        }
        candidates = filtered;
      }
      if (!candidates.length) continue;
      const unseen = candidates.filter((c) => !usedUrls.has(c.imageUrl));
      const result = await tryCandidatePool(unseen);
      if (result) {
        this.logger?.info?.(
          `[图图] 命中 source=${result.source} keyword=${keyword} size=${result.width}x${result.height} bytes=${result.bytes}`,
        );
        return result;
      }
      // 已确认画师时只复用该画师作品，绝不因为画师作品都发过就回退到同名的植物/无关百度结果
      if (source.name === 'pixiv-artist' && candidates.length > 0 && unseen.length === 0) {
        const reused = await tryCandidatePool(candidates, { allowUsed: true });
        if (reused) {
          this.logger?.info?.(
            `[图图] 复用画师旧图 source=${reused.source} keyword=${keyword} size=${reused.width}x${reused.height}`,
          );
          return reused;
        }
      }
      fallbackPool.push(...candidates);
    }

    // 所有来源都没有新图时，允许复用旧图：
    // 优先已成功使用过的图（已知可下载，避免又去撞 403 外链），同类中按最久未用优先，保证尽量有图且不连续重复
    if (fallbackPool.length > 0) {
      const usedAtByUrl = new Map(history.used.map((e) => [e.imageUrl, e.at || '']));
      const uniqueFallback = new Map();
      for (const candidate of fallbackPool) {
        if (!uniqueFallback.has(candidate.imageUrl)) uniqueFallback.set(candidate.imageUrl, candidate);
      }
      const sorted = [...uniqueFallback.values()]
        .map((candidate, index) => ({ candidate, index, usedAt: usedAtByUrl.get(candidate.imageUrl) || '' }))
        .sort((a, b) => {
          if (a.usedAt && b.usedAt) return a.usedAt.localeCompare(b.usedAt) || a.index - b.index;
          if (a.usedAt) return -1;
          if (b.usedAt) return 1;
          return a.index - b.index;
        })
        .map((item) => item.candidate);
      const reused = await tryCandidatePool(sorted, { allowUsed: true });
      if (reused) {
        this.logger?.info?.(
          `[图图] 复用旧图 source=${reused.source} keyword=${keyword} size=${reused.width}x${reused.height}`,
        );
        return reused;
      }
    }

    if (!searchSuccess && searchErrors.length > 0) throw searchErrors[searchErrors.length - 1];
    return { found: false, keyword, reason: 'not_found', failures };
  }

  /**
   * 批量搜索 N 张不同图片（/图图N张）：循环调用 findImage，
   * 依赖 history 去重逐张挑新图；若来源耗尽或只凑不出更多不同图片则返回已找到的部分。
   */
  async findImages(rawKeyword, count = 1) {
    const limit = Math.max(1, Math.min(10, Math.floor(Number(count) || 1)));
    const keyword = normalizeKeyword(rawKeyword);
    const results = [];
    const seen = new Set();
    let lastReason = 'not_found';
    for (let i = 0; i < limit; i += 1) {
      const result = await this.findImage(keyword);
      if (!result?.found || !result.path) {
        lastReason = result?.reason || lastReason;
        break;
      }
      const key = result.imageUrl || result.pageUrl || result.path;
      if (seen.has(key)) break;
      seen.add(key);
      results.push(result);
    }
    return {
      found: results.length > 0,
      keyword,
      results,
      requested: limit,
      ...(results.length === 0 ? { reason: lastReason } : {}),
    };
  }
}
