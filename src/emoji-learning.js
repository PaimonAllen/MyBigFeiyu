/**
 * 群友 emoji / QQ 小黄脸使用习惯学习与记录。
 *
 * 说明：QQ 官方 Bot API 目前仅支持频道表情表态（贴表情），群聊/单聊既不能给消息贴表情，
 * 也不会向机器人推送群消息的贴表情事件或计数。这里只学习群友「消息正文里」出现的
 * Unicode emoji 与 QQ 系统小黄脸（<faceType=...>），按群、按成员记录统计；不自动发送。
 */

const MAX_UNICODE_KEYS = 80;
const MAX_FACE_KEYS = 80;
const MAX_MEMBER_KEYS = 60;
const MAX_MEMBER_ITEM_KEYS = 40;

// 常见 QQ 系统表情 ID → 名称（仅在 ext 无法解码出 text 时兜底）
const KNOWN_QQ_FACES = {
  4: '得意',
  5: '流泪',
  8: '睡',
  9: '大哭',
  10: '尴尬',
  12: '调皮',
  14: '微笑',
  16: '酷',
  21: '可爱',
  23: '傲慢',
  24: '饥饿',
  25: '困',
  26: '惊恐',
  27: '流汗',
  28: '憨笑',
  29: '悠闲',
  30: '奋斗',
  32: '疑问',
  33: '嘘',
  34: '晕',
  38: '敲打',
  39: '再见',
  41: '发抖',
  42: '爱情',
  43: '跳跳',
  49: '拥抱',
  53: '蛋糕',
  60: '咖啡',
  63: '玫瑰',
  66: '爱心',
  74: '太阳',
  75: '月亮',
  76: '赞',
  78: '握手',
  79: '胜利',
  85: '飞吻',
  89: '西瓜',
  96: '冷汗',
  97: '擦汗',
  98: '抠鼻',
  99: '鼓掌',
  100: '糗大了',
  101: '坏笑',
  102: '左哼哼',
  103: '右哼哼',
  104: '哈欠',
  106: '委屈',
  109: '左亲亲',
  111: '可怜',
  116: '示爱',
  118: '抱拳',
  120: '拳头',
  122: '爱你',
  123: 'NO',
  124: 'OK',
  125: '转圈',
  129: '挥手',
  144: '喝彩',
  147: '棒棒糖',
  171: '茶',
  173: '泪奔',
  174: '无奈',
  175: '卖萌',
  176: '小纠结',
  179: 'doge',
  180: '惊喜',
  181: '骚扰',
  182: '笑哭',
  183: '我最美',
  201: '点赞',
  203: '托脸',
  212: '托腮',
  214: '啵啵',
  219: '蹭一蹭',
  222: '抱抱',
  227: '拍手',
  232: '佛系',
  240: '喷脸',
  243: '甩头',
  246: '加油抱抱',
  262: '脑阔疼',
  264: '捂脸',
  265: '辣眼睛',
  266: '哦哟',
  267: '头秃',
  268: '问号脸',
  269: '暗中观察',
  270: 'emm',
  271: '吃瓜',
  272: '呵呵哒',
  273: '我酸了',
  277: '汪汪',
  278: '汗',
  281: '无眼笑',
  282: '敬礼',
  284: '面无表情',
  285: '摸鱼',
  287: '哦',
  289: '睁眼',
  290: '敲开心',
  293: '摸锦鲤',
  294: '期待',
  297: '拜谢',
  298: '元宝',
  299: '牛啊',
  305: '右亲亲',
  306: '牛气冲天',
  307: '喵喵',
  314: '仔细分析',
  315: '加油',
  318: '崇拜',
  319: '比心',
  320: '庆祝',
  322: '拒绝',
  324: '吃糖',
  326: '生气',
};

const FACE_TAG_RE = /<faceType=(\d+),faceId=["']([^"']*)["'],ext=["']([^"']*)["']>/g;
const RENDERED_FACE_RE = /\[QQ小黄脸:([^\]\r\n]+)\]/g;
const EMOJI_TAG_RE = /<emoji:(\d+)>/g;
const UNICODE_EMOJI_RE =
  /(?:[\u{1F1E6}-\u{1F1FF}]{2}|[#*0-9]\uFE0F?\u20E3|\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\p{Emoji_Modifier})?)*)/gu;

function isSafeKey(key) {
  return typeof key === 'string' && key !== '' && key !== '__proto__' && key !== 'constructor' && key !== 'prototype';
}

function toCount(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(1_000_000_000, Math.floor(n));
}

function cleanFaceName(raw) {
  return String(raw ?? '')
    .replace(/^[\s[【(（]+|[\s\]】)）]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

function decodeFaceTag(faceType, faceId, ext) {
  let name = '';
  try {
    if (ext) {
      const decoded = Buffer.from(ext, 'base64').toString('utf8');
      const parsed = JSON.parse(decoded);
      if (typeof parsed?.text === 'string') name = cleanFaceName(parsed.text);
    }
  } catch {
    name = '';
  }
  if (!name && faceId && KNOWN_QQ_FACES[Number(faceId)]) {
    name = KNOWN_QQ_FACES[Number(faceId)];
  }
  if (!name) name = `小黄脸#${faceId || faceType}`;
  return {
    faceType: Number(faceType) || 1,
    faceId: String(faceId ?? ''),
    name: name.slice(0, 40),
  };
}

/** 把消息正文里的 QQ 小黄脸标签换成可读文本，如 [QQ小黄脸:憨笑]；便于模型/检索理解 */
export function renderQqFaces(text) {
  let s = String(text ?? '');
  if (!s) return '';
  s = s.replace(FACE_TAG_RE, (_match, faceType, faceId, ext) => {
    const face = decodeFaceTag(faceType, faceId, ext);
    return `[QQ小黄脸:${face.name}]`;
  });
  s = s.replace(EMOJI_TAG_RE, (_match, id) => {
    const name = KNOWN_QQ_FACES[Number(id)] || `小黄脸#${id}`;
    return `[QQ小黄脸:${name}]`;
  });
  return s;
}

/** 提取一条消息中的 QQ 小黄脸（支持原始 <faceType...> 标签与已渲染 [QQ小黄脸:名称]） */
export function extractQqFaces(text) {
  const s = String(text ?? '');
  const faces = [];
  // 避免 render 后再匹配导致重复：先匹配原始标签
  let match;
  const rawRe = new RegExp(FACE_TAG_RE.source, 'g');
  while ((match = rawRe.exec(s))) {
    const face = decodeFaceTag(match[1], match[2], match[3]);
    faces.push({ ...face, key: face.faceId && face.faceId !== '0' ? `id:${face.faceId}` : `name:${face.name}` });
  }
  const emojiTagRe = new RegExp(EMOJI_TAG_RE.source, 'g');
  while ((match = emojiTagRe.exec(s))) {
    const name = KNOWN_QQ_FACES[Number(match[1])] || `小黄脸#${match[1]}`;
    faces.push({ faceType: 1, faceId: String(match[1]), name, key: `id:${match[1]}` });
  }
  const renderedRe = new RegExp(RENDERED_FACE_RE.source, 'g');
  while ((match = renderedRe.exec(s))) {
    const name = cleanFaceName(match[1]) || '小黄脸';
    faces.push({ faceType: 1, faceId: '', name, key: `name:${name}` });
  }
  return faces;
}

/** 提取文本中的 Unicode emoji（支持肤色、VS16、ZWJ 组合、国旗与数字键帽） */
export function extractUnicodeEmojis(text) {
  const s = String(text ?? '');
  if (!s) return [];
  const matches = s.match(UNICODE_EMOJI_RE);
  return Array.isArray(matches) ? matches.filter(Boolean) : [];
}

/** 解析一条消息里的 emoji/小黄脸使用 */
export function extractEmojiUsage(content) {
  const text = String(content ?? '');
  const unicode = extractUnicodeEmojis(text);
  const faces = extractQqFaces(text);
  return { unicode, faces, hasEmoji: unicode.length > 0 || faces.length > 0 };
}

export function createEmptyEmojiProfile() {
  return {
    updatedAt: null,
    messages: 0,
    messagesWithEmoji: 0,
    totalUnicode: 0,
    totalFaces: 0,
    unicode: {},
    faces: {},
    members: {},
  };
}

function normalizeUnicodeMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [emoji, value] of Object.entries(raw).slice(0, 300)) {
    if (!isSafeKey(emoji)) continue;
    const count = toCount(value);
    if (count > 0) out[emoji.slice(0, 40)] = count;
  }
  return out;
}

function normalizeFaceMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw).slice(0, 300)) {
    if (!isSafeKey(key) || !value || typeof value !== 'object') continue;
    const count = toCount(value.count);
    if (count <= 0) continue;
    const name = cleanFaceName(value.name) || '小黄脸';
    out[key.slice(0, 80)] = {
      name: name.slice(0, 40),
      faceId: String(value.faceId ?? '').slice(0, 20),
      faceType: Number(value.faceType) || 1,
      count,
    };
  }
  return out;
}

function normalizeMember(raw, fallbackId) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return {
    name: String(raw.name ?? '群友').replace(/\s+/g, ' ').trim().slice(0, 40) || '群友',
    messages: toCount(raw.messages),
    messagesWithEmoji: toCount(raw.messagesWithEmoji),
    totalEmoji: toCount(raw.totalEmoji),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    unicode: normalizeUnicodeMap(raw.unicode),
    faces: normalizeFaceMap(raw.faces),
    ...(fallbackId ? {} : {}),
  };
}

/** 规范化会话里记录的 emoji 学习档案，容忍旧版本/损坏字段并限制体积 */
export function normalizeEmojiProfile(raw) {
  const base = createEmptyEmojiProfile();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const profile = {
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    messages: toCount(raw.messages),
    messagesWithEmoji: toCount(raw.messagesWithEmoji),
    totalUnicode: toCount(raw.totalUnicode),
    totalFaces: toCount(raw.totalFaces),
    unicode: normalizeUnicodeMap(raw.unicode),
    faces: normalizeFaceMap(raw.faces),
    members: {},
  };
  if (raw.members && typeof raw.members === 'object' && !Array.isArray(raw.members)) {
    for (const [id, value] of Object.entries(raw.members).slice(0, 300)) {
      if (!isSafeKey(id)) continue;
      const member = normalizeMember(value, id);
      if (member) profile.members[id.slice(0, 120)] = member;
    }
  }
  profile.messagesWithEmoji = Math.min(profile.messagesWithEmoji, profile.messages);
  return profile;
}

function pruneCountMap(map, maxKeys) {
  const entries = Object.entries(map);
  if (entries.length <= maxKeys) return;
  entries.sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  for (const [key] of entries.slice(maxKeys)) delete map[key];
}

function pruneFaceMap(map, maxKeys) {
  const entries = Object.entries(map);
  if (entries.length <= maxKeys) return;
  entries.sort((a, b) => (b[1]?.count || 0) - (a[1]?.count || 0));
  for (const [key] of entries.slice(maxKeys)) delete map[key];
}

function bumpUnicode(map, emoji) {
  const key = String(emoji).slice(0, 40);
  if (!isSafeKey(key)) return;
  map[key] = toCount(map[key]) + 1;
}

function bumpFace(map, face) {
  const key = String(face.key || `name:${face.name}`).slice(0, 80);
  if (!isSafeKey(key)) return;
  const existing = map[key];
  map[key] = {
    name: face.name,
    faceId: face.faceId || '',
    faceType: face.faceType || 1,
    count: (toCount(existing?.count) || 0) + 1,
  };
}

/**
 * 记录一条群友消息的 emoji / QQ 小黄脸使用情况（只记录，不发送）。
 * 返回规范化并更新后的新 profile（不修改传入对象）。
 */
export function recordEmojiUsage(profile, { content, senderId, senderName, now = Date.now() }) {
  const p = normalizeEmojiProfile(profile);
  const { unicode, faces } = extractEmojiUsage(content);
  const total = unicode.length + faces.length;
  const ts = new Date(Number.isFinite(Number(now)) ? Number(now) : Date.now()).toISOString();
  p.updatedAt = ts;
  p.messages += 1;
  if (total > 0) p.messagesWithEmoji += 1;
  p.totalUnicode += unicode.length;
  p.totalFaces += faces.length;

  for (const emoji of unicode) bumpUnicode(p.unicode, emoji);
  for (const face of faces) bumpFace(p.faces, face);
  pruneCountMap(p.unicode, MAX_UNICODE_KEYS);
  pruneFaceMap(p.faces, MAX_FACE_KEYS);

  if (senderId) {
    const id = String(senderId).slice(0, 120);
    if (isSafeKey(id)) {
      const existing = p.members[id] || {
        name: '群友',
        messages: 0,
        messagesWithEmoji: 0,
        totalEmoji: 0,
        updatedAt: null,
        unicode: {},
        faces: {},
      };
      existing.name = String(senderName || existing.name || '群友')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 40) || '群友';
      existing.messages += 1;
      if (total > 0) existing.messagesWithEmoji += 1;
      existing.totalEmoji += total;
      existing.updatedAt = ts;
      for (const emoji of unicode) bumpUnicode(existing.unicode, emoji);
      for (const face of faces) bumpFace(existing.faces, face);
      pruneCountMap(existing.unicode, MAX_MEMBER_ITEM_KEYS);
      pruneFaceMap(existing.faces, MAX_MEMBER_ITEM_KEYS);
      p.members[id] = existing;
      const memberEntries = Object.entries(p.members);
      if (memberEntries.length > MAX_MEMBER_KEYS) {
        memberEntries.sort(
          (a, b) => (b[1]?.totalEmoji || 0) - (a[1]?.totalEmoji || 0) || (b[1]?.messages || 0) - (a[1]?.messages || 0),
        );
        p.members = Object.fromEntries(memberEntries.slice(0, MAX_MEMBER_KEYS));
      }
    }
  }
  return p;
}

/** 生成用于 /status 的简短摘要（不展示 openid） */
export function formatEmojiProfileSummary(profile, { maxTop = 3, maxMembers = 2 } = {}) {
  const p = normalizeEmojiProfile(profile);
  if (!p.messages) return '暂无记录（只学习记录群友消息里的 emoji/QQ 小黄脸，不自动贴表情）';
  const topItems = [];
  for (const [emoji, count] of Object.entries(p.unicode)) topItems.push({ label: emoji, count });
  for (const item of Object.values(p.faces)) {
    topItems.push({ label: `QQ小黄脸「${item.name}」`, count: item.count });
  }
  topItems.sort((a, b) => b.count - a.count);
  const topText = topItems
    .slice(0, maxTop)
    .map((item) => `${item.label}×${item.count}`)
    .join('、');
  const memberItems = Object.values(p.members)
    .filter((item) => item.totalEmoji > 0)
    .sort((a, b) => b.totalEmoji - a.totalEmoji);
  const memberText = memberItems
    .slice(0, maxMembers)
    .map((item) => `${item.name}(${item.totalEmoji}次)`)
    .join('、');
  return (
    `已观察 ${p.messages} 条群消息，${p.messagesWithEmoji} 条含 emoji，共 ${p.totalUnicode + p.totalFaces} 次` +
    `（Unicode emoji ${p.totalUnicode} / QQ 小黄脸 ${p.totalFaces}）` +
    (topText ? `；高频：${topText}` : '') +
    (memberText ? `；常发群友：${memberText}` : '')
  );
}
