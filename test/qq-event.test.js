import test from 'node:test';
import assert from 'node:assert/strict';
import { isGroupSelfMentioned, toBrainEvent } from '../src/platform/qq-event.js';

test('isGroupSelfMentioned 识别 @ 事件、mentions.is_you 与文本标记', () => {
  assert.equal(isGroupSelfMentioned({ rawEventType: 'GROUP_AT_MESSAGE_CREATE' }, 'app'), true);
  assert.equal(isGroupSelfMentioned({ rawEventType: 'GROUP_MESSAGE_CREATE', mentions: [{ is_you: true }] }, 'app'), true);
  assert.equal(isGroupSelfMentioned({ rawEventType: 'GROUP_MESSAGE_CREATE', content: 'hi <@!app123>' }, 'app123'), true);
  assert.equal(isGroupSelfMentioned({ rawEventType: 'GROUP_MESSAGE_CREATE', content: 'hi <@app123>' }, 'app123'), true);
  assert.equal(
    isGroupSelfMentioned({ rawEventType: 'GROUP_MESSAGE_CREATE', content: 'hi <@other>', mentions: [{ is_you: false }] }, 'app123'),
    false,
  );
  assert.equal(isGroupSelfMentioned(null, 'app123'), false);
});

test('toBrainEvent 转换群聊消息：@ 标记、昵称、附件与机器人标记', () => {
  const event = toBrainEvent(
    {
      kind: 'group',
      rawEventType: 'GROUP_MESSAGE_CREATE',
      senderId: 'M1',
      senderName: '小明',
      groupOpenid: 'G1',
      content: '你好 <@M2> <@!app123>',
      mentions: [
        { member_openid: 'M2', member_nickname: '小红', is_you: false },
        { member_openid: 'M3', is_you: true },
      ],
      attachments: [{ content_type: 'image/png', filename: 'a.png' }],
      messageId: 'msg-1',
      timestamp: '2026-12-21T00:00:00+08:00',
    },
    { appId: 'app123' },
  );
  assert.equal(event.platform, 'qq');
  assert.equal(event.scope, 'group');
  assert.equal(event.conversationId, 'G1');
  assert.equal(event.senderId, 'M1');
  assert.equal(event.senderName, '小明');
  assert.equal(event.content, '你好 @小红\n[图片]');
  assert.equal(event.messageId, 'msg-1');
  assert.equal(event.rawEventType, 'GROUP_MESSAGE_CREATE');
  assert.equal(event.mentioned, true); // 内容里带有 <@!app123> 机器人标记
  assert.equal(event.senderIsBot, false);
});

test('toBrainEvent 群 @ 空内容时有兜底文本，不会当成空消息丢弃', () => {
  const event = toBrainEvent(
    {
      kind: 'group',
      rawEventType: 'GROUP_AT_MESSAGE_CREATE',
      senderId: 'M1',
      groupOpenid: 'G1',
      content: '<@!bot-openid>',
      mentions: [{ member_openid: 'bot-openid', is_you: true }],
      messageId: 'msg-empty-at',
    },
    { appId: 'app123' },
  );
  assert.equal(event.mentioned, true);
  assert.equal(event.content, '[对方@了你一下，没有附带文字]');
});

test('toBrainEvent 群 @ 事件一定视为 mentioned，并支持昵称回退', () => {
  const event = toBrainEvent(
    {
      kind: 'group',
      rawEventType: 'GROUP_AT_MESSAGE_CREATE',
      senderId: 'M1',
      groupOpenid: 'G1',
      content: '在吗',
      raw: { author: { member_nickname: '群内昵称', bot: false } },
      messageId: 'msg-2',
    },
    { appId: 'app123' },
  );
  assert.equal(event.mentioned, true);
  assert.equal(event.senderName, '群内昵称');
  assert.equal(event.content, '在吗');
});

test('toBrainEvent 标记机器人与缺失关键字段返回 null', () => {
  const fromBot = toBrainEvent({
    kind: 'group',
    senderId: 'M1',
    groupOpenid: 'G1',
    senderIsBot: true,
    content: '我是机器人',
    rawEventType: 'GROUP_MESSAGE_CREATE',
  });
  assert.equal(fromBot.senderIsBot, true);

  assert.equal(toBrainEvent({ kind: 'group', senderId: 'M1' }), null);
  assert.equal(toBrainEvent({ kind: 'group', groupOpenid: 'G1' }), null);
  assert.equal(toBrainEvent({ kind: 'c2c', content: 'x' }), null);
  assert.equal(toBrainEvent({ kind: 'guild', senderId: 'u', content: 'x' }), null);
  assert.equal(toBrainEvent({ kind: 'dm', senderId: 'u', content: 'x' }), null);
  assert.equal(toBrainEvent(null), null);
});

test('toBrainEvent 透传群角色（群主/管理员）并把引用消息内容拼进上下文', () => {
  const owner = toBrainEvent(
    {
      kind: 'group',
      rawEventType: 'GROUP_MESSAGE_CREATE',
      senderId: 'M1',
      groupOpenid: 'G1',
      senderName: '群主大人',
      content: ' ',
      msgType: 103,
      msgElements: [{ content: '明天中午吃什么' }],
      raw: { author: { member_role: 'owner' } },
      messageId: 'msg-quote-1',
    },
    { appId: 'app123' },
  );
  assert.equal(owner.senderRole, 'owner');
  assert.equal(owner.content, '[引用的消息：明天中午吃什么]');

  const admin = toBrainEvent(
    {
      kind: 'group',
      rawEventType: 'GROUP_MESSAGE_CREATE',
      senderId: 'M2',
      groupOpenid: 'G1',
      senderName: '小红',
      content: '同意',
      msgType: 103,
      raw: {
        author: { member_role: 'admin' },
        message_type: 103,
        msg_elements: [{ content: '今晚去吃火锅' }],
      },
      messageId: 'msg-quote-2',
    },
    { appId: 'app123' },
  );
  assert.equal(admin.senderRole, 'admin');
  assert.equal(admin.content, '同意\n[引用的消息：今晚去吃火锅]');

  const member = toBrainEvent(
    { kind: 'group', rawEventType: 'GROUP_MESSAGE_CREATE', senderId: 'M3', groupOpenid: 'G1', content: '好', raw: {} },
    { appId: 'app123' },
  );
  assert.equal(member.senderRole, 'member');
});

test('toBrainEvent 提取当前消息与引用消息的图片附件', () => {
  const event = toBrainEvent(
    {
      kind: 'group',
      rawEventType: 'GROUP_MESSAGE_CREATE',
      senderId: 'M1',
      senderName: '小红',
      groupOpenid: 'G1',
      content: '看看这个',
      attachments: [
        {
          content_type: 'image/jpeg',
          url: 'https://img.test/1.jpg',
          filename: '1.jpg',
          width: 800,
          height: 600,
          size: 12345,
        },
        { content_type: 'file', url: 'https://file.test/a.txt', filename: 'a.txt' },
      ],
      messageId: 'msg-img',
      msgType: 103,
      msgElements: [
        {
          content: '引用文字',
          attachments: [{ content_type: 'image/png', url: 'https://img.test/quoted.png' }],
        },
      ],
      raw: { message_type: 103 },
    },
    { appId: 'app123' },
  );
  assert.equal(event.content, '看看这个\n[图片] [文件：a.txt]\n[引用的消息：引用文字 [图片]]');
  assert.deepEqual(event.images, [
    {
      source: 'current',
      url: 'https://img.test/1.jpg',
      contentType: 'image/jpeg',
      filename: '1.jpg',
      width: 800,
      height: 600,
      size: 12345,
    },
    {
      source: 'quoted',
      url: 'https://img.test/quoted.png',
      contentType: 'image/png',
    },
  ]);

  const quotedOnly = toBrainEvent(
    {
      kind: 'group',
      rawEventType: 'GROUP_MESSAGE_CREATE',
      senderId: 'M2',
      groupOpenid: 'G1',
      content: '',
      messageId: 'msg-quote-img',
      msgType: 103,
      msgElements: [
        {
          attachments: [{ content_type: 'image/webp', url: 'https://img.test/q.webp' }],
        },
      ],
      raw: {},
    },
    { appId: 'app123' },
  );
  assert.equal(quotedOnly.content, '[引用的消息：[图片]]');
  assert.equal(quotedOnly.images.length, 1);
  assert.equal(quotedOnly.images[0].source, 'quoted');
});

test('toBrainEvent 转换私聊消息：字段、昵称与语音转写', () => {
  const event = toBrainEvent(
    {
      kind: 'c2c',
      rawEventType: 'C2C_MESSAGE_CREATE',
      senderId: 'U1',
      messageId: 'msg-3',
      content: '听一下',
      attachments: [{ content_type: 'voice', asr_refer_text: '你好呀' }],
      raw: { author: { username: '主人', bot: false } },
      author: { id: 'U1' },
      timestamp: '2026-12-21T01:00:00+08:00',
    },
    { appId: 'app123' },
  );
  assert.equal(event.scope, 'c2c');
  assert.equal(event.conversationId, 'U1');
  assert.equal(event.senderId, 'U1');
  assert.equal(event.senderName, '主人');
  assert.equal(event.content, '听一下\n[语音：你好呀]');
  assert.equal(event.mentioned, true);
  assert.equal(event.senderIsBot, false);
  assert.equal(event.messageId, 'msg-3');
});

test('toBrainEvent 把 QQ 小黄脸与引用消息中的小黄脸转成可读文本', () => {
  const ext = Buffer.from(JSON.stringify({ text: '憨笑' })).toString('base64');
  const tag = `<faceType=1,faceId="28",ext="${ext}">`;
  const event = toBrainEvent(
    {
      kind: 'group',
      rawEventType: 'GROUP_MESSAGE_CREATE',
      senderId: 'M1',
      senderName: '小明',
      groupOpenid: 'G1',
      content: `哈哈${tag}😂`,
      messageId: 'msg-face',
      msgType: 103,
      msgElements: [{ content: `引用里也有${tag}` }],
      raw: {},
    },
    { appId: 'app123' },
  );
  assert.equal(event.content, '哈哈[QQ小黄脸:憨笑]😂\n[引用的消息：引用里也有[QQ小黄脸:憨笑]]');
});
