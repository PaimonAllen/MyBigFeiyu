import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkMarkdownText,
  escapeRegExp,
  normalizeInboundContent,
  stripNoReply,
  truncateText,
} from '../src/util/text.js';

test('escapeRegExp 转义正则元字符', () => {
  assert.equal(escapeRegExp('a.b*c?'), 'a\\.b\\*c\\?');
});

test('truncateText 超长时截断并加省略号', () => {
  assert.equal(truncateText('hello', 10), 'hello');
  assert.equal(truncateText('hello world', 6), 'hello…');
  assert.equal(truncateText('hello', 0), '');
});

test('normalizeInboundContent 处理 @ 标记与附件标记', () => {
  const msg = {
    content: '  <@!bot-openid> 你好 <@M1> <@all>  ',
    mentions: [{ member_openid: 'M1', member_nickname: '小红', is_you: false }, { member_openid: 'bot-openid', is_you: true }],
    attachments: [
      { content_type: 'image/jpeg', filename: 'a.jpg' },
      { content_type: 'voice', asr_refer_text: '今天天气不错' },
      { content_type: 'file', filename: '报告.pdf' },
      { content_type: 'video/mp4' },
    ],
  };
  const out = normalizeInboundContent(msg, { appId: 'bot-appid' });
  assert.equal(out, '你好 @小红 @全体成员\n[图片] [语音：今天天气不错] [文件：报告.pdf] [视频]');
});

test('normalizeInboundContent 处理空内容、未知提及与 appId 提及', () => {
  assert.equal(normalizeInboundContent({ content: ' <@!app-1>  ', mentions: [] }, { appId: 'app-1' }), '');
  assert.equal(normalizeInboundContent({ content: 'hi <@X>', mentions: [] }), 'hi @某位成员');
  assert.equal(normalizeInboundContent({ content: '', attachments: [{ content_type: 'voice' }] }), '[语音消息]');
  assert.equal(normalizeInboundContent({}), '');
});

test('stripNoReply 识别静默标记并剥离误带前缀', () => {
  assert.equal(stripNoReply('[NO_REPLY]'), null);
  assert.equal(stripNoReply('  [NO_REPLY]  '), null);
  assert.equal(stripNoReply('`[NO_REPLY]`'), null);
  assert.equal(stripNoReply('[NO_REPLY] 你好呀'), '你好呀');
  assert.equal(stripNoReply('[NO_REPLY]'), null);
  assert.equal(stripNoReply('正常回复 [NO_REPLY]'), '正常回复 [NO_REPLY]');
  assert.equal(stripNoReply(''), null);
  assert.equal(stripNoReply(undefined), null);
  assert.equal(stripNoReply('你好'), '你好');
});

test('chunkMarkdownText 短文本原样返回', () => {
  assert.deepEqual(chunkMarkdownText('你好', 100), ['你好']);
  assert.deepEqual(chunkMarkdownText('  ', 100), []);
  assert.deepEqual(chunkMarkdownText('a\r\nb', 100), ['a\nb']);
});

test('chunkMarkdownText 按行切分且每段不超过上限', () => {
  const text = Array.from({ length: 30 }, (_, i) => `第 ${i} 行，一些内容`).join('\n');
  const chunks = chunkMarkdownText(text, 80);
  assert.ok(chunks.length > 1);
  for (const c of chunks) assert.ok(c.length <= 80, `chunk too long: ${c.length}`);
  assert.equal(chunks.join('\n').replace(/\s/g, ''), text.replace(/\s/g, ''));
});

test('chunkMarkdownText 保留代码块与表格的整块优先', () => {
  const lines = ['开头 ' + 'x'.repeat(40), '```js', 'const a = 1;', 'const b = 2;', '```', '| a | b |', '| - | - |', '| 1 | 2 |', '结尾'];
  const chunks = chunkMarkdownText(lines.join('\n'), 60);
  assert.ok(chunks.length > 1);
  for (const c of chunks) assert.ok(c.length <= 60);
  const joined = chunks.join('\n');
  assert.match(joined, /```js\nconst a = 1;\nconst b = 2;\n```/);
});

test('chunkMarkdownText 超长单行会被硬切分', () => {
  const long = 'a'.repeat(250);
  const chunks = chunkMarkdownText(long, 80);
  assert.equal(chunks.length, 4);
  for (const c of chunks) assert.ok(c.length <= 80);
  assert.equal(chunks.join(''), long);
});

test('chunkMarkdownText 表格过长时拆成多行而不超限', () => {
  const table = Array.from({ length: 12 }, (_, i) => `| row${i} | ${'y'.repeat(15)} |`).join('\n');
  const chunks = chunkMarkdownText(table, 50);
  assert.ok(chunks.length > 1);
  for (const c of chunks) assert.ok(c.length <= 50, `too long ${c.length}`);
});
