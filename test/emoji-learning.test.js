import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEmptyEmojiProfile,
  extractEmojiUsage,
  extractQqFaces,
  extractUnicodeEmojis,
  formatEmojiProfileSummary,
  normalizeEmojiProfile,
  recordEmojiUsage,
  renderQqFaces,
} from '../src/emoji-learning.js';

const faceTag = (faceId, text = '', faceType = 1) => {
  const ext = Buffer.from(JSON.stringify({ text })).toString('base64');
  return `<faceType=${faceType},faceId="${faceId}",ext="${ext}">`;
};

test('renderQqFaces/extractQqFaces 解析 QQ 小黄脸标签（含 base64 名称与兜底）', () => {
  const raw = `哈哈${faceTag(424, '续标识')} ${faceTag(28, '憨笑')} ${faceTag(0, '', 6)}`;
  const rendered = renderQqFaces(raw);
  assert.equal(rendered, '哈哈[QQ小黄脸:续标识] [QQ小黄脸:憨笑] [QQ小黄脸:小黄脸#0]');
  assert.equal(renderQqFaces('<emoji:76>'), '[QQ小黄脸:赞]');
  assert.equal(renderQqFaces('纯文本'), '纯文本');
  const faces = extractQqFaces(raw);
  assert.equal(faces.length, 3);
  assert.equal(faces[0].name, '续标识');
  assert.equal(faces[1].faceId, '28');
  assert.equal(faces[2].name, '小黄脸#0');
  const renderedFaces = extractQqFaces(rendered);
  assert.deepEqual(
    renderedFaces.map((f) => f.name),
    ['续标识', '憨笑', '小黄脸#0'],
  );
  // 已经渲染过的内容不会再匹配出重复项
  assert.equal(extractQqFaces('[QQ小黄脸:憨笑] 普通文字').length, 1);
});

test('extractUnicodeEmojis 支持连续 emoji、肤色、ZWJ、国旗、爱心与键帽', () => {
  const samples = ['😂', '😂', '🔥', '👍🏻', '👨‍👩‍👧‍👦', '🇨🇳', '❤️', '☀️', '1️⃣'];
  const text = `笑死 ${samples.join(' ')} 结束`;
  const found = extractUnicodeEmojis(text);
  assert.deepEqual(found, samples);
  assert.deepEqual(extractEmojiUsage(`好耶😂${faceTag(28, '憨笑')}`).faces.map((f) => f.name), ['憨笑']);
  assert.equal(extractEmojiUsage('plain text').hasEmoji, false);
});

test('recordEmojiUsage 按群与群友累计 emoji/小黄脸次数并限制体积', () => {
  let profile = createEmptyEmojiProfile();
  profile = recordEmojiUsage(profile, {
    content: `笑死 😂😂 ${faceTag(28, '憨笑')}`,
    senderId: 'M1',
    senderName: '小明',
    now: 1_700_000_000_000,
  });
  assert.equal(profile.messages, 1);
  assert.equal(profile.messagesWithEmoji, 1);
  assert.equal(profile.totalUnicode, 2);
  assert.equal(profile.totalFaces, 1);
  assert.equal(profile.unicode['😂'], 2);
  assert.equal(Object.values(profile.faces)[0].name, '憨笑');
  assert.equal(profile.members.M1.name, '小明');
  assert.equal(profile.members.M1.totalEmoji, 3);
  assert.equal(profile.members.M1.messages, 1);
  assert.ok(profile.updatedAt);

  profile = recordEmojiUsage(profile, { content: '普通聊天', senderId: 'M1', senderName: '小明', now: 1_700_000_001_000 });
  profile = recordEmojiUsage(profile, {
    content: '[QQ小黄脸:愤怒] 🔥',
    senderId: 'M2',
    senderName: '小红',
    now: 1_700_000_002_000,
  });
  assert.equal(profile.messages, 3);
  assert.equal(profile.messagesWithEmoji, 2);
  assert.equal(profile.totalUnicode, 3);
  assert.equal(profile.totalFaces, 2);
  assert.equal(profile.members.M1.messages, 2);
  assert.equal(profile.members.M2.name, '小红');
  assert.equal(profile.members.M2.totalEmoji, 2);
  assert.equal(profile.unicode['🔥'], 1);
  assert.ok(Object.values(profile.faces).some((f) => f.name === '愤怒' && f.count === 1));

  const summary = formatEmojiProfileSummary(profile);
  assert.match(summary, /已观察 3 条群消息，2 条含 emoji，共 5 次（Unicode emoji 3 \/ QQ 小黄脸 2）/);
  assert.match(summary, /😂×2/);
  assert.match(summary, /小明\(3次\)/);

  // 超量 emoji 只保留高频项
  for (let i = 0; i < 120; i += 1) {
    const emoji = String.fromCodePoint(0x1f600 + i);
    profile = recordEmojiUsage(profile, { content: emoji, senderId: 'M3', senderName: '刷屏', now: 1 });
  }
  assert.ok(Object.keys(profile.unicode).length <= 80);
  assert.ok(Object.keys(profile.members).length <= 60);
});

test('normalizeEmojiProfile 容忍缺失/损坏字段并从 JSON 还原', () => {
  const empty = normalizeEmojiProfile(null);
  assert.equal(empty.messages, 0);
  assert.deepEqual(empty.unicode, {});
  assert.equal(formatEmojiProfileSummary(empty), '暂无记录（只学习记录群友消息里的 emoji/QQ 小黄脸，不自动贴表情）');

  const restored = normalizeEmojiProfile(
    JSON.parse(
      JSON.stringify({
        messages: '3',
        messagesWithEmoji: 99,
        unicode: { '😂': 2, bad: -1 },
        faces: { 'id:28': { name: '憨笑', faceId: '28', faceType: 1, count: 1 } },
        members: { M1: { name: '小明', messages: 3, messagesWithEmoji: 2, totalEmoji: 4, unicode: { '😂': 2 } } },
      }),
    ),
  );
  assert.equal(restored.messages, 3);
  assert.equal(restored.messagesWithEmoji, 3);
  assert.equal(restored.unicode['😂'], 2);
  assert.equal(restored.faces['id:28'].name, '憨笑');
  assert.equal(restored.members.M1.totalEmoji, 4);
  assert.deepEqual(normalizeEmojiProfile('broken').unicode, {});
});
