import { WallpaperFetcher, translateKeywordForWallhaven } from './wallpaper.js';

const MOEGIRL_BASE_URL = 'https://zh.moegirl.org.cn';
const LOOKUP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 MyBigFeiyu/1.0';

const CHARACTER_HINT_RE =
  /(?:角色(?!扮演)|人物|登場角色|登场角色|虛擬歌手|虚拟歌手|虚拟主播|虛擬主播|虚拟偶像|虛擬偶像|虚拟艺人|虛擬藝人|虚拟形象|虛擬形象|虚拟UP主|虛擬UP主|vup|vtuber|up主|唱见|唱見|配音|声优|聲優|\bcv\b|歌手|歌姬|主播|vocaloid|动漫人物|動漫人物|漫画角色|漫畫角色|游戏角色|遊戲角色|少女|少年|女仆|女僕|公主|王子|骑士|騎士|魔法少女|魔女|巫女|修女|吸血鬼|精灵|精靈|恶魔|惡魔|天使|兽娘|獸娘|女性|男性)/i;
const CONCEPT_HINT_RE =
  /(?:萌属性|萌屬性|萌点|萌點|用语|用語|概念|网络流行语|網絡流行語|萌宅|控|属性|屬性|服饰|服飾|发型|髮型)/i;
const NSFW_TERMS_RE =
  /(?:^|[\s,，、;；/])(?:nsfw|r-?18|explicit|nude|naked|porn|hentai|色情|裸|全裸|露点|露點|涩图|澀圖|黄图|黃圖|工口|エロ)(?=$|[\s,，、;；/])/i;

const STOP_LOOKUP_TERMS = new Set([
  '海边', '海邊', '海滩', '海灘', '沙滩', '沙灘', '泳装', '泳裝', '泳衣', '比基尼', '女仆', '女僕', '女仆装', '女僕裝',
  '猫娘', '貓娘', '猫耳', '貓耳', '兔耳', '狐耳', '兽耳', '獸耳', '樱花', '櫻花', '校园', '校園', '教室', '学校', '學校',
  '屋顶', '屋頂', '天台', '夜景', '夜晚', '星空', '壁纸', '壁紙', '插画', '插畫', '二次元', '动漫', '動漫', '女孩', '少女',
  '男孩', '少年', '风景', '風景', '背景', '头像', '頭像', '贺图', '賀圖', '生日', '圣诞', '聖誕', '万圣节', '萬聖節',
  '和服', '浴衣', '婚纱', '婚紗', '公主', '天使', '恶魔', '惡魔', '精灵', '精靈', '偶像', '歌手', '魔法少女', '战斗',
  '戰鬥', '赛博朋克', '賽博朋克', '古风', '古風', '水墨', '像素', 'q版', 'Q版', '可爱', '可愛', '帅气', '帥氣', '唯美',
  '写实', '寫實', '横图', '橫圖', '竖图', '豎圖', '方图', '方圖', '全身', '半身', '特写', '特寫', '肖像', '微笑', '眨眼',
  '回眸', '看镜头', '看鏡頭', '教室', '图书馆', '圖書館', '咖啡厅', '咖啡廳', '花园', '花園', '森林', '雪山', '雨天',
  '下雪', '樱花树下', '櫻花樹下', '月光', '月夜', '舞台', '演唱会', '演唱會', '校服', '制服', '水手服', '礼服', '禮服',
  '旗袍', '汉服', '漢服', '龙娘', '龍娘', '狐娘', '兔娘', '猫耳娘', '貓耳娘', '婚礼', '婚禮', '结婚', '結婚', '情人节',
  '情人節', '圣诞节', '聖誕節', '春节', '春節', '夏日', '夏天', '冬天', '春天', '秋天', '泳池', '温泉', '溫泉', '餐厅',
  '餐廳', '街道', '街头', '街頭', '公园', '公園', '游乐园', '遊樂園', '卧室', '臥室', '客厅', '客廳', '窗边', '窗邊',
  '雨天', '雪地', '花海', '草地', '海滩', '海灘', 'beach', 'ocean', 'swimsuit', 'bikini', 'wedding', 'dress',
  'school', 'classroom', 'city', 'night', 'forest', 'sakura', 'cherry blossoms', '女仆咖啡厅', '女僕咖啡廳',
  '女仆咖啡', '女僕咖啡', 'maid cafe', 'cafe', '咖啡馆', '咖啡館',
]);

const SERIES_EN_MAP = new Map(
  Object.entries({
    '原神': 'genshin impact',
    '崩坏星穹铁道': 'honkai: star rail',
    '崩壞星穹鐵道': 'honkai: star rail',
    '崩坏：星穹铁道': 'honkai: star rail',
    '崩坏3': 'honkai impact 3rd',
    '崩坏三': 'honkai impact 3rd',
    '碧蓝档案': 'blue archive',
    '蔚蓝档案': 'blue archive',
    '碧蓝航线': 'azur lane',
    '明日方舟': 'arknights',
    '初音未来': 'vocaloid',
    '初音未來': 'vocaloid',
    '东方project': 'touhou',
    '東方project': 'touhou',
    '东方红魔乡': 'touhou',
    'fate': 'fate (series)',
    'fate/grand order': 'fate/grand order',
    '刀剑神域': 'sword art online',
    '鬼灭之刃': 'demon slayer: kimetsu no yaiba',
    '咒术回战': 'jujutsu kaisen',
    '葬送的芙莉莲': 'sousou no frieren',
    '孤独摇滚': 'bocchi the rock!',
    '赛马娘': 'umamusume: pretty derby',
    '偶像大师': 'idolmaster',
    '新世纪福音战士': 'neon genesis evangelion',
    '魔法少女小圆': 'puella magi madoka magica',
    '紫罗兰永恒花园': 'violet evergarden',
    '尼尔机械纪元': 'nier:automata',
    '最终幻想': 'final fantasy',
    '宝可梦': 'pokemon',
    '海贼王': 'one piece',
    '航海王': 'one piece',
    '火影忍者': 'naruto',
    '死神': 'bleach',
    '龙珠': 'dragon ball',
    '名侦探柯南': 'detective conan',
    '你的名字': 'your name',
    '铃芽之旅': 'suzume',
    '天气之子': 'weathering with you',
    '药屋少女的呢喃': 'the apothecary diaries',
    '我推的孩子': 'oshi no ko',
    '无职转生': 'mushoku tensei',
    '从零开始的异世界生活': 're:zero',
    're:从零开始的异世界生活': 're:zero',
    're:從零開始的異世界生活': 're:zero',
    '从零開始的異世界生活': 're:zero',
    vocaloid: 'vocaloid',
    '辉夜大小姐想让我告白': 'kaguya-sama: love is war',
    '链锯人': 'chainsaw man',
    '电锯人': 'chainsaw man',
    '间谍过家家': 'spy x family',
    '进击的巨人': 'attack on titan',
    '轻音少女': 'k-on!',
    '魔法禁书目录': 'a certain magical index',
    '某科学的超电磁炮': 'a certain scientific railgun',
    '约会大作战': 'date a live',
    '五等分的新娘': 'the quintessential quintuplets',
    '欢迎来到实力至上主义的教室': 'classroom of the elite',
    '刀剑乱舞': 'touken ranbu',
    '偶像梦幻祭': 'ensemble stars!',
    '世界计划': 'project sekai',
    'lovelive': 'love live!',
    'love live': 'love live!',
    '少女歌剧': 'revue starlight',
    '少女与战车': 'girls und panzer',
    '兽娘动物园': 'kemono friends',
    '公主连结': 'princess connect! re:dive',
    '公主連結': 'princess connect! re:dive',
    '蔚蓝反射': 'blue reflection',
    '炼金工房': 'atelier',
    '炼金术士': 'atelier',
    '噬血狂袭': 'strike the blood',
    '路人女主的养成方法': 'saenai heroine no sodatekata',
    '埃罗芒阿老师': 'eromanga sensei',
    '干物妹小埋': 'himouto! umaru-chan',
    '小林家的龙女仆': 'kobayashi-san chi no maid dragon',
    '紫罗兰': 'violet evergarden',
    '原神project': 'genshin impact',
    '崩坏': 'honkai',
  }),
);

/**
 * 常见易错/易混角色的人工校正表（别名 → 正确角色 / Danbooru 角色标签 / 所属作品）。
 * 只用于消歧义与标签校正，发色/瞳色等外观仍优先从萌娘百科信息框实时读取；信息框缺失时用 fallback 兜底。
 */
const CURATED_CHARACTERS = [
  {
    id: 'saber',
    terms: [
      'saber', 'saber (fate)', 'saber(fate)', '阿尔托莉雅', '阿尔托莉亚', '阿尔托莉雅·潘德拉贡',
      '阿尔托莉雅潘德拉贡', 'artoria', 'artoria pendragon', 'altria', 'altria pendragon', 'セイバー',
    ],
    moegirlTitle: '阿尔托莉雅·潘德拉贡',
    title: '阿尔托莉雅·潘德拉贡',
    primaryName: 'Saber',
    englishNames: ['Saber', 'Altria Pendragon', 'Artoria Pendragon'],
    nativeNames: ['アルトリア・ペンドラゴン'],
    series: { zh: 'Fate系列', en: 'fate', label: 'Fate系列' },
    danbooruTags: ['saber (fate)', 'saber', 'fate'],
    genderTag: '1girl',
    appearanceFallback: ['blonde hair', 'green eyes', 'ahoge', 'ponytail', 'long hair'],
  },
  {
    id: 'hanser',
    terms: ['hanser', 'hanser (vtuber)', '憨色', 'hanser小姐姐'],
    moegirlTitle: 'Hanser',
    title: 'Hanser',
    primaryName: 'Hanser',
    englishNames: ['Hanser'],
    nativeNames: [],
    series: { zh: 'B站（VirtuaReal）', en: 'virtuareal', label: 'B站 · VirtuaReal' },
    danbooruTags: ['hanser (vtuber)', 'virtuareal', 'indie utaite'],
    genderTag: '1girl',
    appearanceFallback: ['brown hair', 'yellow eyes'],
  },
  {
    id: 'yousa',
    terms: ['泠鸢yousa', '泠鳶yousa', '泠鸢', '泠鳶', '冷鸟', '冷鳥', '阿鸢', 'yousa', 'lingyuan yousa', 'lingyuan'],
    moegirlTitle: '泠鸢yousa',
    title: '泠鸢yousa',
    primaryName: 'Yousa',
    englishNames: ['Yousa'],
    nativeNames: [],
    series: { zh: 'B站（VirtuaReal）', en: 'virtuareal', label: 'B站 · VirtuaReal' },
    danbooruTags: ['yousa', 'virtuareal', 'indie virtual youtuber'],
    genderTag: '1girl',
    appearanceFallback: ['brown hair', 'red eyes'],
  },
  {
    id: 'rem',
    terms: ['雷姆', '蕾姆', 'rem', 'レム', 'rem (re:zero)'],
    moegirlTitle: '雷姆(Re:从零开始的异世界生活)',
    title: '雷姆',
    primaryName: 'Rem',
    englishNames: ['Rem'],
    nativeNames: ['レム'],
    series: { zh: 'Re:从零开始的异世界生活', en: 're:zero', label: 'Re:从零开始的异世界生活' },
    danbooruTags: ['rem (re:zero)', 'rem', 're:zero'],
    genderTag: '1girl',
    appearanceFallback: ['blue hair', 'blue eyes', 'maid', 'maid headdress'],
  },
];

function normalizeCharacterKey(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_\-·・.。，,！!?？:：;；'"“”‘’()（）[\]【】/\\|]+/g, '');
}

const CURATED_BY_TERM = new Map();
const CURATED_BY_TITLE = new Map();
for (const entry of CURATED_CHARACTERS) {
  for (const term of [entry.id, ...(entry.terms || []), entry.title, entry.moegirlTitle]) {
    const key = normalizeCharacterKey(term);
    if (key && !CURATED_BY_TERM.has(key)) CURATED_BY_TERM.set(key, entry);
  }
  for (const title of [entry.title, entry.moegirlTitle]) {
    const key = normalizeCharacterKey(title);
    if (key && !CURATED_BY_TITLE.has(key)) CURATED_BY_TITLE.set(key, entry);
  }
}

function findCuratedByTerm(term) {
  const key = normalizeCharacterKey(term);
  return key ? CURATED_BY_TERM.get(key) || null : null;
}

function findCuratedByTitle(title) {
  const key = normalizeCharacterKey(title);
  return key ? CURATED_BY_TITLE.get(key) || null : null;
}

const HAIR_COLOR_RULES = [
  [/渐变|漸變/, 'gradient hair'],
  [/银白|銀白/, 'silver hair'],
  [/白/, 'white hair'],
  [/银|銀/, 'silver hair'],
  [/金|金黃|金黄|金色/, 'blonde hair'],
  [/橙|橘/, 'orange hair'],
  [/红|紅|赤/, 'red hair'],
  [/粉/, 'pink hair'],
  [/紫/, 'purple hair'],
  [/蓝|藍/, 'blue hair'],
  [/青/, 'aqua hair'],
  [/绿|綠/, 'green hair'],
  [/棕|褐|茶/, 'brown hair'],
  [/黑|烏|乌/, 'black hair'],
  [/灰/, 'grey hair'],
  [/黄|黃/, 'yellow hair'],
];

const EYE_COLOR_RULES = [
  [/异色瞳|異色瞳|虹膜异色|虹膜異色/, 'heterochromia'],
  [/红|紅|赤/, 'red eyes'],
  [/粉/, 'pink eyes'],
  [/橙|橘/, 'orange eyes'],
  [/金|黄|黃|琥珀/, 'yellow eyes'],
  [/绿|綠/, 'green eyes'],
  [/青/, 'aqua eyes'],
  [/蓝|藍/, 'blue eyes'],
  [/紫/, 'purple eyes'],
  [/银|銀/, 'silver eyes'],
  [/白/, 'white eyes'],
  [/灰/, 'grey eyes'],
  [/棕|褐|茶/, 'brown eyes'],
  [/黑|烏|乌/, 'black eyes'],
];

const HAIR_STYLE_RULES = [
  [/双马尾|雙馬尾/, 'twintails'],
  [/单马尾|單馬尾|(?<!双)(?<!雙)马尾|(?<!双)(?<!雙)馬尾/, 'ponytail'],
  [/双辫|雙辮|麻花辫|麻花辮/, 'twin braids'],
  [/辫子|辮子/, 'braid'],
  [/呆毛/, 'ahoge'],
  [/齐刘海|齊劉海|齐头帘|齊頭簾/, 'blunt bangs'],
  [/刘海|劉海/, 'bangs'],
  [/长髮|长发|長髮/, 'long hair'],
  [/短发|短髮/, 'short hair'],
  [/卷发|捲髮|卷髮|波浪发|波浪髮|波浪卷|波浪捲/, 'wavy hair'],
  [/直发|直髮/, 'straight hair'],
  [/中分/, 'parted hair'],
  [/波波头|波波頭|妹妹头|妹妹頭/, 'bob cut'],
  [/挑染/, 'streaked hair'],
  [/双色|雙色|多色/, 'multicolored hair'],
];

const MOE_TAG_MAP = new Map(
  Object.entries({
    傲娇: 'tsundere',
    傲嬌: 'tsundere',
    病娇: 'yandere',
    病嬌: 'yandere',
    三无: 'kuudere',
    三無: 'kuudere',
    天然呆: 'airhead',
    元气: 'cheerful',
    元氣: 'cheerful',
    腹黑: 'scheming',
    中二: 'chuunibyou',
    辣妹: 'gyaru',
    猫娘: 'catgirl',
    貓娘: 'catgirl',
    猫耳: 'cat ears',
    貓耳: 'cat ears',
    猫尾: 'cat tail',
    貓尾: 'cat tail',
    兔耳: 'rabbit ears',
    狐耳: 'fox ears',
    兽耳: 'animal ears',
    獸耳: 'animal ears',
    犬耳: 'dog ears',
    狼耳: 'wolf ears',
    精灵: 'elf',
    精靈: 'elf',
    精灵耳: 'pointy ears',
    精靈耳: 'pointy ears',
    女仆: 'maid',
    女僕: 'maid',
    护士: 'nurse',
    護士: 'nurse',
    巫女: 'miko',
    修女: 'nun',
    魔法少女: 'magical girl',
    天使: 'angel',
    恶魔: 'demon',
    惡魔: 'demon',
    吸血鬼: 'vampire',
    龙娘: 'dragon girl',
    龍娘: 'dragon girl',
    偶像: 'idol',
    公主: 'princess',
    王子: 'prince',
    骑士: 'knight',
    騎士: 'knight',
    忍者: 'ninja',
    海盗: 'pirate',
    海盜: 'pirate',
    侦探: 'detective',
    偵探: 'detective',
    眼镜: 'glasses',
    眼鏡: 'glasses',
    眼罩: 'eyepatch',
    绷带: 'bandage',
    繃帶: 'bandage',
    呆毛: 'ahoge',
    双马尾: 'twintails',
    雙馬尾: 'twintails',
    长发: 'long hair',
    長髮: 'long hair',
    短发: 'short hair',
    短髮: 'short hair',
    水手服: 'serafuku',
    和服: 'kimono',
    浴衣: 'yukata',
    旗袍: 'china dress',
    泳装: 'swimsuit',
    泳裝: 'swimsuit',
    比基尼: 'bikini',
    军装: 'military uniform',
    軍裝: 'military uniform',
    西装: 'suit',
    西裝: 'suit',
    礼服: 'dress',
    禮服: 'dress',
    披风: 'cape',
    披風: 'cape',
    兜帽: 'hood',
    围巾: 'scarf',
    圍巾: 'scarf',
    蝴蝶结: 'ribbon',
    蝴蝶結: 'ribbon',
    发带: 'hairband',
    髮帶: 'hairband',
    耳机: 'headphones',
    耳機: 'headphones',
    眼镜娘: 'glasses',
    眼鏡娘: 'glasses',
    白丝: 'white pantyhose',
    白絲: 'white pantyhose',
    黑丝: 'black pantyhose',
    黑絲: 'black pantyhose',
  }),
);

export const SEARCH_KEYWORD_TAGS = new Map(
  Object.entries({
    海边: 'beach, ocean',
    海邊: 'beach, ocean',
    海滩: 'beach, ocean',
    海灘: 'beach, ocean',
    沙滩: 'beach, ocean',
    沙灘: 'beach, ocean',
    大海: 'ocean',
    泳装: 'swimsuit',
    泳裝: 'swimsuit',
    泳衣: 'swimsuit',
    比基尼: 'bikini',
    樱花: 'cherry blossoms',
    櫻花: 'cherry blossoms',
    樱花树: 'cherry blossoms, tree',
    櫻花樹: 'cherry blossoms, tree',
    樱花树下: 'cherry blossoms, under tree',
    櫻花樹下: 'cherry blossoms, under tree',
    校园: 'school',
    校園: 'school',
    学校: 'school',
    學校: 'school',
    教室: 'classroom',
    屋顶: 'rooftop',
    屋頂: 'rooftop',
    天台: 'rooftop',
    城市: 'city',
    都市: 'city',
    夜景: 'night, city lights',
    夜晚: 'night',
    星空: 'starry sky',
    月光: 'moonlight',
    月夜: 'moonlight, night',
    森林: 'forest',
    花园: 'flower garden',
    花園: 'flower garden',
    草原: 'grassland',
    雪山: 'snow mountain',
    雪: 'snow',
    下雪: 'snowing',
    雨: 'rain',
    雨天: 'rain',
    咖啡厅: 'cafe',
    咖啡廳: 'cafe',
    咖啡馆: 'cafe',
    咖啡館: 'cafe',
    图书馆: 'library',
    圖書館: 'library',
    舞台: 'stage',
    演唱会: 'concert, stage',
    演唱會: 'concert, stage',
    女仆: 'maid',
    女僕: 'maid',
    女仆装: 'maid, maid headdress',
    女僕裝: 'maid, maid headdress',
    水手服: 'serafuku',
    校服: 'school uniform',
    制服: 'uniform',
    和服: 'kimono',
    浴衣: 'yukata',
    旗袍: 'china dress',
    汉服: 'hanfu',
    漢服: 'hanfu',
    婚纱: 'wedding dress',
    婚紗: 'wedding dress',
    婚礼: 'wedding, wedding dress',
    婚禮: 'wedding, wedding dress',
    花嫁: 'wedding dress',
    礼服: 'dress',
    禮服: 'dress',
    洛丽塔: 'lolita fashion',
    洛麗塔: 'lolita fashion',
    哥特: 'gothic lolita',
    战斗: 'fighting',
    戰鬥: 'fighting',
    魔法: 'magic',
    魔法阵: 'magic circle',
    魔法陣: 'magic circle',
    翅膀: 'wings',
    光环: 'halo',
    光環: 'halo',
    耳机: 'headphones',
    耳機: 'headphones',
    麦克风: 'microphone',
    麥克風: 'microphone',
    吉他: 'holding guitar',
    咖啡: 'holding cup',
    蛋糕: 'sweets, cake',
    甜点: 'sweets',
    甜點: 'sweets',
    猫: 'cat',
    貓: 'cat',
    猫耳: 'cat ears',
    貓耳: 'cat ears',
    猫娘: 'catgirl, cat ears, cat tail',
    貓娘: 'catgirl, cat ears, cat tail',
    兔耳: 'rabbit ears',
    狐耳: 'fox ears',
    兽耳: 'animal ears',
    獸耳: 'animal ears',
    精灵: 'elf, pointy ears',
    精靈: 'elf, pointy ears',
    天使: 'angel, halo, wings',
    恶魔: 'demon, horns',
    惡魔: 'demon, horns',
    赛博朋克: 'cyberpunk',
    賽博朋克: 'cyberpunk',
    古风: 'chinese clothes, traditional media',
    古風: 'chinese clothes, traditional media',
    圣诞: 'christmas, santa costume',
    聖誕: 'christmas, santa costume',
    生日: 'birthday',
    贺图: 'illustration',
    賀圖: 'illustration',
    可爱: 'cute',
    可愛: 'cute',
    帅气: 'cool',
    帥氣: 'cool',
    唯美: 'beautiful',
    微笑: 'smile',
    眨眼: 'wink',
    回眸: 'looking back',
    看镜头: 'looking at viewer',
    看鏡頭: 'looking at viewer',
    全身: 'full body',
    半身: 'upper body',
    特写: 'portrait',
    特寫: 'portrait',
    肖像: 'portrait',
    室内: 'indoors',
    室內: 'indoors',
    室外: 'outdoors',
    白天: 'day',
    晴天: 'sunny',
    雨天: 'rain',
    打伞: 'holding umbrella',
    撑伞: 'holding umbrella',
    撐傘: 'holding umbrella',
    读书: 'reading book',
    讀書: 'reading book',
    睡觉: 'sleeping',
    睡覺: 'sleeping',
    吃东西: 'eating',
    吃東西: 'eating',
    喝茶: 'drinking tea',
    咖啡杯: 'holding cup',
    坐: 'sitting',
    站: 'standing',
    跳舞: 'dancing',
    唱歌: 'singing',
    弹琴: 'playing piano',
    彈琴: 'playing piano',
  }),
);

const SERIES_EXCLUDE_TITLES = new Set([
  '游戏', '遊戲', '动画', '動畫', '漫画', '漫畫', '轻小说', '輕小說', '二次元', '动漫', '動漫', '作品', '小说', '小說',
]);

export function containsNsfwRequest(text) {
  return NSFW_TERMS_RE.test(String(text ?? ''));
}

export function parseDrawRequest(rawText) {
  let text = String(rawText ?? '').replace(/\s+/g, ' ').trim();
  let orientation = 'portrait';
  if (/横图|橫圖|横屏|橫屏|横版|橫版|宽屏|寬屏|landscape/i.test(text)) {
    orientation = 'landscape';
    text = text.replace(/(?:横图|橫圖|横屏|橫屏|横版|橫版|宽屏|寬屏|landscape)/gi, ' ');
  } else if (/方图|方圖|正方形|方形|square/i.test(text)) {
    orientation = 'square';
    text = text.replace(/(?:方图|方圖|正方形|方形|square)/gi, ' ');
  } else if (/竖图|豎圖|竖屏|豎屏|竖版|豎版|portrait/i.test(text)) {
    orientation = 'portrait';
    text = text.replace(/(?:竖图|豎圖|竖屏|豎屏|竖版|豎版|portrait)/gi, ' ');
  }
  let seed = null;
  const seedMatch = text.match(/(?:^|\s)(?:--seed|seed=)\s*(\d{1,10})(?=\s|$)/i);
  if (seedMatch) {
    const parsed = Number(seedMatch[1]);
    if (Number.isSafeInteger(parsed) && parsed >= 0) seed = parsed;
    text = text.replace(seedMatch[0], ' ');
  }
  text = text
    .replace(
      /^(?:(?:请|請|麻烦|麻煩|帮我|幫我|给我|給我)\s*)?(?:画|畫|绘制|繪製|生成|来|來|整)(?:一张|一張|一幅|一个|一個|一下)?\s*/i,
      '',
    )
    .replace(/^[「」『』“”"'《》【】\[\]()（）]+|[「」『』“”"'《》【】\[\]()（）]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { topic: text.slice(0, 200), orientation, seed };
}

function decodeHtmlEntities(input) {
  return String(input ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, entity) => {
    const key = String(entity).toLowerCase();
    if (key === 'amp') return '&';
    if (key === 'lt') return '<';
    if (key === 'gt') return '>';
    if (key === 'quot') return '"';
    if (key === 'apos' || key === '#39') return "'";
    if (key === 'nbsp') return ' ';
    if (key.startsWith('#x')) {
      const code = Number.parseInt(key.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    if (key.startsWith('#')) {
      const code = Number.parseInt(key.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole;
    }
    return whole;
  });
}

function stripHtml(html) {
  return decodeHtmlEntities(
    String(html ?? '')
      .replace(/<br\s*\/?>/gi, '、')
      .replace(/<\/p>|<\/div>|<\/li>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

const INFOBOX_LABELS = new Map([
  ['发色', 'hair'],
  ['髮色', 'hair'],
  ['头发', 'hair'],
  ['頭髮', 'hair'],
  ['瞳色', 'eyes'],
  ['眼睛', 'eyes'],
  ['眼色', 'eyes'],
  ['眸色', 'eyes'],
  ['萌点', 'moe'],
  ['萌點', 'moe'],
  ['萌属性', 'moe'],
  ['外文名', 'foreign'],
  ['外文名稱', 'foreign'],
  ['英文名', 'foreign'],
  ['日文名', 'foreign'],
  ['本名', 'name'],
  ['原名', 'name'],
  ['姓名', 'name'],
  ['所属作品', 'work'],
  ['所屬作品', 'work'],
  ['作品', 'work'],
  ['登场作品', 'work'],
  ['登場作品', 'work'],
  ['出自', 'work'],
  ['性别', 'gender'],
  ['性別', 'gender'],
  ['年龄', 'age'],
  ['年齡', 'age'],
  ['身高', 'height'],
  ['声优', 'voice'],
  ['聲優', 'voice'],
  ['身份', 'identity'],
  ['职业', 'identity'],
  ['職業', 'identity'],
  ['种族', 'species'],
  ['種族', 'species'],
  ['阵营', 'affiliation'],
  ['陣營', 'affiliation'],
]);

/** 从萌娘百科 HTML 信息框提取角色基础设定（发色/瞳色/萌点/外文名/作品/性别等） */
export function extractMoegirlCharacterInfo(html) {
  const source = String(html ?? '');
  const labels = [...INFOBOX_LABELS.keys()]
    .sort((a, b) => b.length - a.length)
    .map((label) => label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');
  const fields = {};
  const raw = {};
  const addField = (rawLabel, valueHtml) => {
    const canonical = INFOBOX_LABELS.get(String(rawLabel).trim());
    if (!canonical) return;
    const text = stripHtml(valueHtml);
    if (!text) return;
    if (canonical === 'foreign' || canonical === 'moe') {
      fields[canonical] = fields[canonical] ? `${fields[canonical]}、${text}` : text;
      raw[canonical] = raw[canonical] ? `${raw[canonical]}\n${valueHtml}` : valueHtml;
    } else if (!fields[canonical]) {
      fields[canonical] = text;
      raw[canonical] = valueHtml;
    }
  };
  const patterns = [
    new RegExp(
      `<span[^>]*>\\s*(${labels})\\s*<\\/span>\\s*<\\/div>\\s*<div[^>]*>([\\s\\S]{0,2500}?)<\\/div>`,
      'gi',
    ),
    new RegExp(
      `<t[dh][^>]*>\\s*(${labels})\\s*<\\/t[dh]>\\s*<t[dh][^>]*>([\\s\\S]{0,2500}?)<\\/t[dh]>`,
      'gi',
    ),
    new RegExp(
      `<div[^>]*>\\s*(${labels})\\s*<\\/div>\\s*<div[^>]*>([\\s\\S]{0,2500}?)<\\/div>`,
      'gi',
    ),
  ];
  for (const re of patterns) {
    for (const match of source.matchAll(re)) addField(match[1], match[2]);
  }

  const foreignRaw = String(raw.foreign ?? '');
  const foreignEn = [];
  const foreignJa = [];
  for (const match of foreignRaw.matchAll(/<span[^>]*\blang=["']en[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)) {
    const text = stripHtml(match[1]);
    if (text) foreignEn.push(text);
  }
  for (const match of foreignRaw.matchAll(/<span[^>]*\blang=["']ja[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)) {
    const text = stripHtml(match[1]);
    if (text) foreignJa.push(text);
  }
  const foreignText = fields.foreign || '';
  for (const match of foreignText.matchAll(/(?:英|英文|英語|英语|英文名)\s*[:：]\s*([A-Za-z][A-Za-z0-9 .&'’()\-·:]{1,60}?)(?=\s*(?:日|日文|日語|日语|韓|韩|英)\s*[:：]|$)/gi)) {
    foreignEn.push(match[1].trim());
  }
  for (const match of foreignText.matchAll(/(?:日|日文|日語|日语|日文名)\s*[:：]\s*([\u3040-\u30ff\u3400-\u9fff・ーA-Za-z0-9 .\-]{1,60}?)(?=\s*(?:韓|韩|英|英文|英文名)\s*[:：]|$)/gi)) {
    foreignJa.push(match[1].trim());
  }
  return {
    fields,
    foreignEn: [...new Set(foreignEn.filter(Boolean))].slice(0, 6),
    foreignJa: [...new Set(foreignJa.filter(Boolean))].slice(0, 6),
  };
}

export function extractSeriesFromText(...texts) {
  for (const raw of texts) {
    const source = String(raw ?? '');
    for (const match of source.matchAll(/《([^》]{1,40})》/g)) {
      const title = match[1].replace(/\s+/g, ' ').trim();
      if (!title || SERIES_EXCLUDE_TITLES.has(title)) continue;
      if (/(?:角色|人物|登场|作品|游戏|动画|漫画|轻小说|衍生)/.test(source.slice(Math.max(0, match.index - 30), match.index + match[0].length + 30))) {
        return title;
      }
    }
  }
  return '';
}

export function extractCharacterTagsFromInfo(info, { summary = '', fields = {}, topic = '' } = {}) {
  const tags = [];
  const add = (value) => {
    const tag = String(value ?? '').trim().toLowerCase();
    if (!tag || /\b(?:nsfw|explicit|nude|naked|sex|porn|r-18|r18)\b/i.test(tag)) return;
    if (!tags.includes(tag)) tags.push(tag);
  };
  const allText = `${summary} ${fields.hair || ''} ${fields.eyes || ''} ${fields.moe || ''} ${fields.identity || ''} ${fields.species || ''}`;

  const hairText = `${fields.hair || ''}`;
  for (const [re, tag] of HAIR_COLOR_RULES) if (re.test(hairText)) add(tag);
  if (fields.hair && /发|髮|hair/i.test(fields.hair) && !tags.some((t) => t.endsWith('hair'))) {
    // 常见于只写“白毛/银发”等，由通用规则兜底
  }
  const eyeText = `${fields.eyes || ''}`;
  const eyeColors = [];
  for (const [re, tag] of EYE_COLOR_RULES) {
    if (re.test(eyeText)) {
      add(tag);
      if (tag !== 'heterochromia') eyeColors.push(tag);
    }
  }
  if (
    /异色瞳|異色瞳|虹膜异色|虹膜異色/.test(allText) ||
    (/左/.test(eyeText) && /右/.test(eyeText) && /深|浅|淺/.test(eyeText) && new Set(eyeColors).size >= 1) ||
    new Set(eyeColors).size > 1
  ) {
    add('heterochromia');
  }
  const styleText = `${hairText} ${fields.moe || ''} ${summary.slice(0, 500)}`;
  for (const [re, tag] of HAIR_STYLE_RULES) {
    if (re.test(styleText)) {
      // 排除“长发/短发”等被误判到瞳色说明里
      if ((tag === 'long hair' || tag === 'short hair') && /瞳色|眼睛/.test(hairText) && !/发|髮|hair/i.test(hairText)) continue;
      add(tag);
    }
  }
  const moeParts = String(fields.moe || '')
    .split(/[、,，;；/|]+/)
    .map((item) => item.replace(/[（(].*?[)）]/g, '').trim())
    .filter(Boolean);
  for (const part of moeParts) {
    if (MOE_TAG_MAP.has(part)) add(MOE_TAG_MAP.get(part));
  }
  for (const [key, tag] of MOE_TAG_MAP) {
    if (key.length >= 2 && allText.includes(key)) add(tag);
  }
  // 主题中明确写出的外观/服饰关键词（如 猫耳、泳装、和服）
  for (const [key, tag] of SEARCH_KEYWORD_TAGS) {
    if (key.length >= 2 && topic.includes(key)) {
      for (const item of tag.split(/,\s*/)) add(item);
    }
  }
  return tags;
}

function normalizeEvidenceKey(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_\-·・.。，,！!?？:：;；'"“”‘’()（）[\]【】/\\|]+/g, '');
}

function parseLatinName(raw) {
  const value = String(raw ?? '').trim();
  const match = value.match(/^(.+?)\s*[（(]([^()（）]+)[）)]\s*$/);
  if (match) return { name: match[1].trim(), parenthetical: match[2].trim() };
  return { name: value, parenthetical: '' };
}

function isLatinCharacterName(value) {
  const name = String(value ?? '').trim();
  if (!/^[A-Za-z][A-Za-z0-9 .&'’\-:]{1,60}$/.test(name)) return false;
  if (/^(?:anime|manga|game|character|female|male|vocaloid|vtuber|idol|princess|angel|demon)$/i.test(name)) return false;
  return name.split(/\s+/).length <= 5;
}

const SCENE_PAGE_TITLE_RE =
  /[（(](?:场景|場景|地点|地點|背景|概念|物品|食物|店铺|店鋪|建筑|建築|设定|設定)[)）]|(?:场景|場景|概念|用语|用語)$/;

function scoreEvidence(ev, term, source) {
  if (!ev || ev.status !== 'ok' || ev.isDisambig) return -99;
  const text = `${ev.title || term}\n${ev.extract || ''}`;
  const extract = String(ev.extract || '').trim();
  const head = text.slice(0, 260);
  if (SCENE_PAGE_TITLE_RE.test(ev.title || '')) return -50;
  if (!CHARACTER_HINT_RE.test(head)) return -50;
  // 游戏/动画/漫画作品本体条目常以《作品名》开头，不能当成角色
  if (/^《[^》]+》/.test(extract)) return -50;
  if (CONCEPT_HINT_RE.test(ev.title || '') || /^(?:本条目|此条目|关于)/.test(extract)) return -50;
  let score = 0;
  const termKey = normalizeEvidenceKey(term);
  const titleKey = normalizeEvidenceKey(ev.title || '');
  if (titleKey === termKey) score += 5;
  else if (titleKey.includes(termKey) || termKey.includes(titleKey)) score += 3;
  if (CHARACTER_HINT_RE.test(head)) score += 4;
  if ((ev.extract || '').length > 40) score += 1;
  if (source === 'moegirl') score += 1;
  return score;
}

function detectGenderTag(info, summary, topic) {
  const gender = String(info?.fields?.gender || '');
  if (/男/.test(gender) && !/女/.test(gender)) return '1boy';
  if (/女/.test(gender) && !/男/.test(gender)) return '1girl';
  const head = String(summary || '').slice(0, 240);
  if (/(?:男性角色|男性人物|男角色|少年|男孩|男性|男主)/.test(head)) return '1boy';
  if (/(?:女性角色|女性人物|女角色|少女|女孩|女性|女主)/.test(head)) return '1girl';
  if (/(?:少年|男孩|正太|男性|男生|帅哥|帥哥|男装|男裝|男主|1boy)/i.test(topic)) return '1boy';
  return '1girl';
}

function normalizeTopicSegments(topic) {
  return String(topic ?? '')
    .replace(/\s+/g, ' ')
    .split(/[\s,，、。.!！?？;；/\\|()（）【】\[\]「」『』]+/)
    .map((item) => item.replace(/^[-_]+|[-_]+$/g, '').trim())
    .filter((item) => item.length >= 2 && item.length <= 24);
}

/** 从主题里切出候选角色名：优先保留人工表里的多词别名（如 Artoria Pendragon），再取其余非场景词 */
function extractCandidateTerms(rawTopic) {
  const text = String(rawTopic ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return [];
  const tokens = text
    .split(/[\s,，、。.!！?？;；/\\|()（）【】\[\]「」『』"“”'‘’]+/)
    .map((item) => item.replace(/^[-_]+|[-_]+$/g, '').trim())
    .filter((item) => item && item.length <= 24);
  if (tokens.length === 0) return [];
  const candidates = [];
  const covered = new Set();
  const addCandidate = (term) => {
    const value = String(term ?? '').trim();
    if (!value || value.length < 2 || value.length > 24) return;
    if (STOP_LOOKUP_TERMS.has(value.toLowerCase())) return;
    if (candidates.some((item) => item.toLowerCase() === value.toLowerCase())) return;
    candidates.push(value);
  };
  // 连续词组的人工校正别名优先（如 "Artoria Pendragon"）
  for (let len = Math.min(4, tokens.length); len >= 1; len -= 1) {
    for (let i = 0; i + len <= tokens.length; i += 1) {
      let overlaps = false;
      for (let k = i; k < i + len; k += 1) {
        if (covered.has(k)) overlaps = true;
      }
      if (overlaps) continue;
      const phrase = tokens.slice(i, i + len).join(' ');
      if (!findCuratedByTerm(phrase)) continue;
      addCandidate(phrase);
      for (let k = i; k < i + len; k += 1) covered.add(k);
    }
  }
  for (let i = 0; i < tokens.length; i += 1) {
    if (covered.has(i)) continue;
    const token = tokens[i];
    if (/^\d+$/.test(token)) continue;
    addCandidate(token);
  }
  const allTokensAreStop =
    tokens.length > 0 && tokens.every((token) => STOP_LOOKUP_TERMS.has(token.toLowerCase()));
  if (
    candidates.length === 0 &&
    text.length <= 24 &&
    !STOP_LOOKUP_TERMS.has(text.toLowerCase()) &&
    !allTokensAreStop
  ) {
    addCandidate(text);
  }
  return candidates;
}

function combineCharacterProfiles(profiles, rawTopic) {
  const characters = profiles.map(({ characters: _nested, ...rest }) => rest);
  const girls = characters.filter((item) => item.genderTag === '1girl').length;
  const boys = characters.length - girls;
  const genderTags = [];
  if (girls > 0) genderTags.push(girls === 1 ? '1girl' : `${girls}girls`);
  if (boys > 0) genderTags.push(boys === 1 ? '1boy' : `${boys}boys`);
  const isGenderTag = (tag) => /^\d+(?:girl|boy)s?$/.test(tag);
  const characterTags = [];
  const addTag = (tag) => {
    const value = String(tag ?? '').trim().toLowerCase();
    if (value && !characterTags.includes(value)) characterTags.push(value);
  };
  for (const tag of genderTags) addTag(tag);
  for (const item of characters) {
    for (const tag of item.characterTags || []) {
      if (!isGenderTag(tag)) addTag(tag);
    }
  }
  const appearanceTags = characters[0].appearanceTags
    ? characters[0].appearanceTags.filter((tag) =>
        characters.every((item) => (item.appearanceTags || []).includes(tag)),
      )
    : [];
  const tags = [...new Set([...characterTags, ...appearanceTags])];
  const sources = [...new Set(characters.flatMap((item) => item.sources || []))];
  const primary = characters[0];
  return {
    ...primary,
    found: true,
    topic: rawTopic,
    multi: true,
    characters,
    title: primary.title,
    matchedTerm: primary.matchedTerm,
    matchedTerms: characters.map((item) => item.matchedTerm).filter(Boolean),
    primaryName: primary.primaryName,
    englishNames: [...new Set(characters.flatMap((item) => item.englishNames || []))].slice(0, 8),
    nativeNames: [...new Set(characters.flatMap((item) => item.nativeNames || []))].slice(0, 8),
    sources,
    summary: characters
      .map((item) => item.summary)
      .filter(Boolean)
      .join(' / ')
      .slice(0, 800),
    fields: primary.fields || {},
    genderTag: genderTags.join(', '),
    characterTags,
    appearanceTags,
    tags,
    evidenceText: characters
      .map((item, index) => `## 角色 ${index + 1}：${item.title}\n${item.evidenceText || ''}`)
      .join('\n')
      .slice(0, 4000),
  };
}

/**
 * 联网检索动漫角色设定：
 * - 复用 /图图 的萌娘百科 / 维基百科证据查询（含别名、日文原生名/外文名）
 * - 额外读取萌娘百科信息框（发色/瞳色/萌点/作品/性别等），把“真实角色”特征转成 Danbooru 标签
 */
export class CharacterLookup {
  constructor({
    wallpaper = null,
    fetchImpl = globalThis.fetch,
    logger = null,
    timeoutMs = 8000,
    cacheTtlMs = 24 * 3600_000,
    maxCacheEntries = 120,
    now = () => Date.now(),
  } = {}) {
    this.fetchImpl = fetchImpl;
    this.logger = logger;
    this.timeoutMs = Math.max(1000, Number(timeoutMs) || 8000);
    this.cacheTtlMs = cacheTtlMs;
    this.maxCacheEntries = maxCacheEntries;
    this.now = now;
    this.wallpaper = wallpaper || new WallpaperFetcher({ fetchImpl, logger, lookupTimeoutMs: timeoutMs });
    this.cache = new Map();
  }

  cacheGet(key) {
    const item = this.cache.get(key);
    if (!item) return null;
    if (this.now() - item.at >= this.cacheTtlMs) {
      this.cache.delete(key);
      return null;
    }
    return item.value;
  }

  cacheSet(key, value) {
    if (this.cache.size >= this.maxCacheEntries) {
      const oldest = this.cache.keys().next().value;
      this.cache.delete(oldest);
    }
    this.cache.set(key, { at: this.now(), value });
  }

  async fetchMoegirlHtml(title, { signal } = {}) {
    if (!title) return '';
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const res = await this.fetchImpl(`${MOEGIRL_BASE_URL}/${encodeURIComponent(title)}`, {
        headers: { 'User-Agent': LOOKUP_UA, Accept: 'text/html,application/xhtml+xml' },
        signal: controller.signal,
      });
      if (!res?.ok) return '';
      return await res.text();
    } catch (err) {
      this.logger?.debug?.(`[画图] 读取萌娘百科角色信息框失败（${title}）：${err?.message || err}`);
      return '';
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
    }
  }

  async resolveSeriesEnglish(seriesZh) {
    const raw = String(seriesZh ?? '').replace(/^《|》$/g, '').trim();
    if (!raw) return '';
    const mapped = SERIES_EN_MAP.get(raw) || SERIES_EN_MAP.get(raw.toLowerCase());
    if (mapped) return mapped;
    if (/^[A-Za-z0-9 .&'’!?:-]+$/.test(raw)) return raw.toLowerCase();
    try {
      const aliases = await this.wallpaper.lookupKeywordAliases?.(raw, []);
      const found = Array.isArray(aliases) ? aliases.find((item) => /^[A-Za-z0-9 .&'’!?:-]+$/.test(item)) : '';
      if (found) return found.toLowerCase();
    } catch {
      // ignore
    }
    return '';
  }

  async resolveTerm(term, { signal, rawTopic = term } = {}) {
    const curated = findCuratedByTerm(term);
    const fetchMoe = async (title) => {
      try {
        return (await this.wallpaper.getMoegirlEvidence?.(title)) || null;
      } catch (err) {
        this.logger?.debug?.(`[画图] 萌娘百科查询「${title}」失败：${err?.message || err}`);
        return null;
      }
    };
    const fetchWiki = async (title) => {
      try {
        let ev = (await this.wallpaper.getWikipediaEvidence?.(title)) || null;
        if (ev?.status === 'error') {
          ev = (await this.wallpaper.getWikipediaEvidence?.(title)) || ev;
        }
        return ev;
      } catch (err) {
        this.logger?.debug?.(`[画图] 维基百科查询「${title}」失败：${err?.message || err}`);
        return null;
      }
    };
    const isUsable = (ev) => Boolean(ev && ev.status === 'ok' && !ev.isDisambig && ev.title);
    let [moegirl, wikipedia] = await Promise.all([fetchMoe(term), fetchWiki(term)]);

    if (curated) {
      const curatedKeys = new Set(
        [
          curated.moegirlTitle,
          curated.title,
          curated.id,
          ...(curated.englishNames || []),
          ...(curated.nativeNames || []),
        ]
          .map((item) => normalizeEvidenceKey(item))
          .filter(Boolean),
      );
      const matchesCurated = (ev) => isUsable(ev) && curatedKeys.has(normalizeEvidenceKey(ev.title));
      // 人工表角色的百科/维基只接受标题确实对应的条目，忽略模糊搜索带出的同名/笔名噪点
      if (!matchesCurated(moegirl)) moegirl = null;
      if (!matchesCurated(wikipedia)) wikipedia = null;
    }

    // 人工校正表命中：直接定位到正确的萌娘百科正式条目（如 saber → 阿尔托莉雅·潘德拉贡）
    if (
      curated?.moegirlTitle &&
      (!isUsable(moegirl) ||
        (normalizeEvidenceKey(moegirl.title) !== normalizeEvidenceKey(curated.moegirlTitle) &&
          !findCuratedByTitle(moegirl.title)))
    ) {
      moegirl = null;
      const exact = await fetchMoe(curated.moegirlTitle);
      if (isUsable(exact)) moegirl = exact;
    }

    // 消歧义（如「雷姆」）：尝试用「角色」消歧词查维基百科角色条目
    if (!curated && !isUsable(moegirl) && !isUsable(wikipedia) && term.length <= 12 && !/\s/.test(term)) {
      const disambig = await fetchWiki(`${term} (角色)`);
      if (isUsable(disambig)) wikipedia = disambig;
    }

    // 若维基百科给出了正式角色条目，用它当标题再查萌娘百科，补全信息框/别名
    if (!curated && !isUsable(moegirl) && isUsable(wikipedia) && wikipedia.title) {
      if (normalizeEvidenceKey(wikipedia.title) !== normalizeEvidenceKey(term)) {
        const moeByTitle = await fetchMoe(wikipedia.title);
        if (isUsable(moeByTitle)) moegirl = moeByTitle;
      }
    }

    // 没有人工表时，从萌娘百科消歧义列表里挑角色条目候选（例如「雷姆」「Saber」）
    if (!curated && moegirl?.isDisambig && !isUsable(wikipedia)) {
      const entries = Array.isArray(moegirl.linkEntries) ? moegirl.linkEntries : [];
      const candidateTitles = [];
      const termKey = normalizeCharacterKey(term);
      for (const entry of entries) {
        const text = String(entry?.text || '');
        if (!CHARACTER_HINT_RE.test(text)) continue;
        for (const title of entry?.titles || []) {
          const titleKey = normalizeCharacterKey(title);
          if (!title || !titleKey || titleKey === termKey) continue;
          if (SCENE_PAGE_TITLE_RE.test(title)) continue;
          if (candidateTitles.some((item) => normalizeCharacterKey(item) === titleKey)) continue;
          candidateTitles.push(title);
          break;
        }
        if (candidateTitles.length >= 3) break;
      }
      for (const candidateTitle of candidateTitles) {
        const candidateMoe = await fetchMoe(candidateTitle);
        if (isUsable(candidateMoe)) {
          moegirl = candidateMoe;
          break;
        }
      }
    }

    const evidenceList = [];
    if (isUsable(moegirl)) evidenceList.push({ term, source: 'moegirl', ev: moegirl });
    if (isUsable(wikipedia)) evidenceList.push({ term, source: 'wikipedia', ev: wikipedia });
    for (const item of evidenceList) {
      item.score = curated ? 10 : scoreEvidence(item.ev, item.term, item.source);
    }
    evidenceList.sort((a, b) => b.score - a.score);
    let best = evidenceList[0] || null;

    if (curated) {
      // 人工校正表命中：无论百科结果如何，都按正确角色生成；百科只用于补充外观/简介
      const synthetic = {
        status: 'ok',
        title: curated.title || curated.moegirlTitle || term,
        extract:
          (isUsable(moegirl) && moegirl.extract) ||
          (isUsable(wikipedia) && wikipedia.extract) ||
          '',
        aliasesRaw: [...(curated.englishNames || [])],
        nativeAliasesRaw: [...(curated.nativeNames || [])],
        isDisambig: false,
      };
      best = isUsable(moegirl)
        ? { term, source: 'moegirl', ev: moegirl, score: 10 }
        : { term, source: 'curated', ev: synthetic, score: 10 };
    }

    if (!best || best.score < 5) {
      return {
        profile: null,
        topCandidate: best?.ev?.title || '',
        topScore: best?.score ?? 0,
        hadEvidence: evidenceList.length > 0,
      };
    }

    // 同术语的另一个百科证据也用于补充别名/简介
    const sameTermEvidence = evidenceList.filter(
      (item) =>
        item.term.toLowerCase() === best.term.toLowerCase() && item.ev?.status === 'ok' && !item.ev.isDisambig,
    );
    const effectiveCurated =
      curated || findCuratedByTitle(moegirl?.title || wikipedia?.title || best.ev?.title || '');
    const moe =
      (best.source === 'moegirl' ? best.ev : null) ||
      sameTermEvidence.find((item) => item.source === 'moegirl')?.ev ||
      (isUsable(moegirl) ? moegirl : null);
    const wiki =
      (best.source === 'wikipedia' ? best.ev : null) ||
      sameTermEvidence.find((item) => item.source === 'wikipedia')?.ev ||
      (isUsable(wikipedia) ? wikipedia : null);
    const infoTitle =
      moe?.title ||
      effectiveCurated?.moegirlTitle ||
      effectiveCurated?.title ||
      wiki?.title ||
      best.ev.title ||
      '';
    const infoHtml = infoTitle ? await this.fetchMoegirlHtml(infoTitle, { signal }) : '';
    const info = extractMoegirlCharacterInfo(infoHtml);
    const summary = String(moe?.extract || wiki?.extract || '').replace(/\s+/g, ' ').trim().slice(0, 800);

    const rawAliases = [
      ...(effectiveCurated?.englishNames || []),
      ...info.foreignEn,
      ...(moe?.aliasesRaw || []),
      ...(wiki?.aliasesRaw || []),
    ];
    const englishCandidates = [];
    const seriesFromAlias = [];
    for (const rawAlias of rawAliases) {
      const { name, parenthetical } = parseLatinName(rawAlias);
      if (isLatinCharacterName(name)) {
        const lower = name.toLowerCase();
        if (!englishCandidates.some((item) => item.toLowerCase() === lower)) englishCandidates.push(name);
      }
      if (parenthetical && /^[A-Za-z0-9 .&'’!?:-]+$/.test(parenthetical) && parenthetical.length >= 2) {
        seriesFromAlias.push(parenthetical);
      }
    }
    englishCandidates.sort((a, b) => {
      const aw = a.split(/\s+/).length;
      const bw = b.split(/\s+/).length;
      if (aw !== bw) return aw - bw;
      return a.length - b.length;
    });
    const nativeNames = [
      ...new Set([
        ...(effectiveCurated?.nativeNames || []),
        ...info.foreignJa,
        ...(moe?.nativeAliasesRaw || []),
        ...(wiki?.nativeAliasesRaw || []),
        ...(moe?.aliasesRaw || []).filter((item) => /[\u3040-\u30ff]/.test(item)),
      ]),
    ].slice(0, 4);

    let seriesZh = '';
    let seriesEn = '';
    let seriesLabel = '';
    if (effectiveCurated?.series) {
      seriesZh = String(effectiveCurated.series.zh || '');
      seriesEn = String(effectiveCurated.series.en || '');
      seriesLabel = String(effectiveCurated.series.label || '');
    } else {
      seriesZh = String(
        info.fields.work ||
          extractSeriesFromText(summary, best.ev?.extract || '', wiki?.extract || '') ||
          '',
      )
        .replace(/^《|》$/g, '')
        .replace(/[（(].*?[)）]/g, '')
        .split(/[、,，；;]/)[0]
        .trim()
        .slice(0, 40);
      if (SERIES_EXCLUDE_TITLES.has(seriesZh)) seriesZh = '';
      if (!seriesZh) {
        const combined = `${rawTopic} ${summary} ${best.ev?.title || ''}`.toLowerCase();
        if (/vocaloid|ボーカロイド|初音未来|初音未來|初音ミク|hatsune miku/.test(combined)) {
          seriesZh = 'VOCALOID';
        } else if (/东方project|東方project|touhou|幻想乡|幻想鄉/.test(combined)) {
          seriesZh = '东方Project';
        }
      }
      seriesEn = await this.resolveSeriesEnglish(seriesZh);
      if (!seriesEn && seriesFromAlias.length > 0) {
        seriesEn = (await this.resolveSeriesEnglish(seriesFromAlias[0])) || seriesFromAlias[0].toLowerCase();
      }
    }

    const primaryName = effectiveCurated?.primaryName || englishCandidates[0] || '';
    const primaryLower = primaryName.toLowerCase();
    const nameTags = [];
    const addNameTag = (value) => {
      const tag = String(value ?? '').trim().toLowerCase();
      if (tag && !nameTags.includes(tag)) nameTags.push(tag);
    };
    if (effectiveCurated?.danbooruTags?.length) {
      for (const tag of effectiveCurated.danbooruTags) addNameTag(tag);
    } else {
      if (primaryLower) {
        addNameTag(seriesEn ? `${primaryLower} (${seriesEn})` : primaryLower);
        addNameTag(primaryLower);
      }
      if (seriesEn) addNameTag(seriesEn);
    }

    const genderTag = effectiveCurated?.genderTag || detectGenderTag(info, summary, rawTopic);
    const appearanceTags = extractCharacterTagsFromInfo(info, {
      summary,
      fields: info.fields,
      // 角色外观标签不混入主题场景词（海边/泳装等由 scene 翻译统一处理）
      topic: '',
    });
    for (const tag of effectiveCurated?.appearanceFallback || []) {
      const normalized = String(tag ?? '').trim().toLowerCase();
      if (normalized && !appearanceTags.includes(normalized)) appearanceTags.push(normalized);
    }
    const characterTags = [...new Set([genderTag, ...nameTags])];
    const tags = [...new Set([...characterTags, ...appearanceTags])];
    const sourceLabels = [];
    if (moe?.status === 'ok') sourceLabels.push('萌娘百科');
    if (wiki?.status === 'ok') sourceLabels.push('维基百科');
    if (effectiveCurated && sourceLabels.length === 0) sourceLabels.push('角色资料库');
    const pageUrl = moe?.title ? `${MOEGIRL_BASE_URL}/${encodeURIComponent(moe.title)}` : '';

    const profile = {
      found: true,
      topic: rawTopic,
      matchedTerm: term,
      title: effectiveCurated?.title || moe?.title || wiki?.title || best.ev.title || term,
      source: best.source,
      sources: sourceLabels,
      pageUrl,
      summary,
      englishNames: effectiveCurated?.englishNames?.length
        ? [...new Set([...effectiveCurated.englishNames, ...englishCandidates])].slice(0, 6)
        : englishCandidates.slice(0, 4),
      primaryName,
      nativeNames,
      series: { zh: seriesZh, en: seriesEn, ...(seriesLabel ? { label: seriesLabel } : {}) },
      genderTag,
      characterTags,
      appearanceTags,
      tags,
      fields: info.fields,
      foreignEn: info.foreignEn,
      foreignJa: info.foreignJa,
      ...(effectiveCurated ? { curatedId: effectiveCurated.id } : {}),
      evidenceText: [
        `title: ${effectiveCurated?.title || moe?.title || wiki?.title || best.ev.title || term}`,
        effectiveCurated ? `curated: ${effectiveCurated.id}` : '',
        info.fields.hair ? `hair: ${info.fields.hair}` : '',
        info.fields.eyes ? `eyes: ${info.fields.eyes}` : '',
        info.fields.moe ? `moe: ${info.fields.moe}` : '',
        info.fields.work ? `work: ${info.fields.work}` : '',
        info.foreignEn.length ? `foreign_en: ${info.foreignEn.join(' / ')}` : '',
        summary ? `summary: ${summary.slice(0, 500)}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .slice(0, 1600),
    };
    return { profile, topCandidate: profile.title, topScore: best.score ?? 10, hadEvidence: true };
  }

  async lookup(topic, { signal } = {}) {
    const rawTopic = String(topic ?? '').replace(/\s+/g, ' ').trim();
    if (!rawTopic) return { found: false, topic: '', tags: [] };
    const cacheKey = rawTopic.toLowerCase();
    const cached = this.cacheGet(cacheKey);
    if (cached) return cached;

    const candidates = extractCandidateTerms(rawTopic);
    if (candidates.length === 0) {
      const empty = { found: false, topic: rawTopic, reason: 'no_candidate', tags: [] };
      this.cacheSet(cacheKey, empty);
      return empty;
    }

    const results = await Promise.all(
      candidates.slice(0, 5).map((term) => this.resolveTerm(term, { signal, rawTopic })),
    );
    const profiles = [];
    const seen = new Set();
    for (const result of results) {
      const profile = result?.profile;
      if (!profile?.found) continue;
      const key = normalizeEvidenceKey(`${profile.title}|${profile.primaryName}`);
      if (seen.has(key)) continue;
      seen.add(key);
      profiles.push(profile);
    }

    if (profiles.length === 0) {
      const hadEvidence = results.some((item) => item?.hadEvidence);
      const top = results
        .map((item) => ({ title: item?.topCandidate || '', score: Number(item?.topScore) || 0 }))
        .sort((a, b) => b.score - a.score)[0];
      const missing = {
        found: false,
        topic: rawTopic,
        reason: hadEvidence ? 'not_character' : 'lookup_failed',
        ...(top?.title ? { topCandidate: top.title } : {}),
        ...(hadEvidence ? { topScore: top?.score ?? 0 } : {}),
        tags: [],
      };
      this.cacheSet(cacheKey, missing);
      return missing;
    }

    const combined = profiles.length === 1 ? profiles[0] : combineCharacterProfiles(profiles, rawTopic);
    this.cacheSet(cacheKey, combined);
    return combined;
  }
}

export function resolveDrawOrientationSize(preset, orientation, defaultWidth, defaultHeight) {
  const longSide = Math.max(defaultWidth || preset.width || 832, defaultHeight || preset.height || 1216);
  const shortSide = Math.min(defaultWidth || preset.width || 832, defaultHeight || preset.height || 1216);
  if (orientation === 'landscape') {
    return { width: Math.max(longSide, shortSide), height: shortSide };
  }
  if (orientation === 'square') {
    const size = preset.squareSize || 1024;
    return { width: size, height: size };
  }
  return { width: shortSide, height: longSide };
}

export { translateKeywordForWallhaven };
