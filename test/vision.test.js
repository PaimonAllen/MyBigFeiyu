import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { VisionService } from '../src/vision.js';
import { SessionStore } from '../src/memory/session-store.js';
import { LLMError } from '../src/llm/opencode-client.js';
import { FakeLLM, groupEvent, makeBrain, makeTempDir } from './helpers.js';

async function makeJpeg(width = 120, height = 80) {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 12, g: 34, b: 56 },
    },
  })
    .jpeg()
    .toBuffer();
}

test('VisionService 下载压缩去重、跳过失败图片并生成 image_url data URL', async () => {
  const dir = makeTempDir();
  const jpeg = await makeJpeg(120, 80);
  const calls = [];
  const warnings = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.endsWith('/bad')) {
      return new Response('<html>not an image</html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    }
    if (url.endsWith('/404')) return new Response('missing', { status: 404 });
    if (url.endsWith('/err')) throw new Error('network failed');
    return new Response(jpeg, {
      status: 200,
      headers: { 'content-type': 'image/jpeg', 'content-length': String(jpeg.length) },
    });
  };
  const service = new VisionService({
    dataDir: dir,
    fetchImpl,
    logger: { warn: (message) => warnings.push(message) },
    maxImagesPerMessage: 8,
  });
  const refs = await service.cacheIncomingImages([
    { url: 'https://img.test/a.jpg', filename: 'a.jpg', source: 'current' },
    { url: 'https://img.test/b.jpg', filename: 'b.jpg', source: 'quoted' },
    { url: 'https://img.test/bad' },
    { url: 'https://img.test/404' },
    { url: 'https://img.test/err' },
    { url: 'ftp://img.test/ignored.jpg' },
  ]);
  assert.equal(calls.length, 5);
  assert.equal(refs.length, 1);
  assert.match(refs[0].id, /^[0-9a-f]{32}$/);
  assert.match(refs[0].file, /^media\/images\/[0-9a-f]{32}\.jpg$/);
  assert.equal(refs[0].mime, 'image/jpeg');
  assert.equal(refs[0].width, 120);
  assert.equal(refs[0].height, 80);
  assert.ok(refs[0].size > 0);
  assert.ok(fs.existsSync(path.join(dir, refs[0].file)));
  assert.equal(warnings.length, 4);

  const part = service.toImagePart(refs[0]);
  assert.equal(part.type, 'image_url');
  assert.match(part.image_url.url, /^data:image\/jpeg;base64,/);
  const decoded = Buffer.from(part.image_url.url.split(',')[1], 'base64');
  assert.equal(decoded[0], 0xff);
  assert.equal(decoded[1], 0xd8);
  assert.equal(service.toImagePart({ file: '../secret.jpg' }), null);
  assert.equal(service.toImagePart({ file: 'media/images/missing.jpg' }), null);

  let disabledCalled = false;
  const disabled = new VisionService({
    dataDir: dir,
    enabled: false,
    fetchImpl: async () => {
      disabledCalled = true;
      return new Response(jpeg, { status: 200 });
    },
  });
  assert.deepEqual(await disabled.cacheIncomingImages([{ url: 'https://img.test/a.jpg' }]), []);
  assert.equal(disabledCalled, false);
});

test('SessionStore 持久化消息图片引用并过滤非法/重复路径', async () => {
  const root = makeTempDir();
  const store = new SessionStore({ dataDir: path.join(root, 'data') });
  const session = await store.load('group', 'g1');
  session.messages.push({
    role: 'user',
    content: '[群友 小红] [图片]',
    ts: 1700000000000,
    images: [
      { id: 'abc', file: 'media/images/abc.jpg', mime: 'image/jpeg', width: 64, height: 48, size: 123 },
      { id: 'bad1', file: '../secret.jpg' },
      { id: 'bad2', file: 'other/abc.jpg' },
      { id: 'dup', file: 'media/images/abc.jpg', width: 1 },
    ],
  });
  session.messages.push({ role: 'assistant', content: '看到了', ts: 1700000000001 });
  await store.save(session);
  store.clearCache();
  const loaded = await store.load('group', 'g1');
  assert.equal(loaded.messages.length, 2);
  assert.deepEqual(loaded.messages[0].images, [
    {
      id: 'abc',
      file: 'media/images/abc.jpg',
      mime: 'image/jpeg',
      width: 64,
      height: 48,
      size: 123,
    },
  ]);
  assert.equal(loaded.messages[1].images, undefined);
});

test('Brain 缓存群友发送的上下文图片，并在后续 @ 提问时送入多模态模型', async () => {
  const root = makeTempDir();
  const dataDir = path.join(root, 'data');
  const jpeg = await makeJpeg(160, 90);
  let fetchCalls = 0;
  const vision = new VisionService({
    dataDir,
    fetchImpl: async () => {
      fetchCalls += 1;
      return new Response(jpeg, {
        status: 200,
        headers: { 'content-type': 'image/jpeg', 'content-length': String(jpeg.length) },
      });
    },
  });
  const llm = new FakeLLM('看到了，是一张纯色图。');
  const { brain, sessions } = makeBrain({
    rootDir: root,
    env: { OPENCODE_VISION_MODEL: 'vision-model-x' },
    llm,
    vision,
  });

  const first = await brain.handle(
    groupEvent('[图片]', {
      senderId: 'member-a',
      senderName: '小红',
      mentioned: false,
      images: [{ source: 'current', url: 'https://qq.test/a.jpg', contentType: 'image/jpeg' }],
    }),
  );
  assert.equal(first, null);
  assert.equal(fetchCalls, 1);
  const saved = await sessions.load('group', 'group-1');
  assert.equal(saved.messages.length, 1);
  assert.equal(saved.messages[0].images.length, 1);
  assert.ok(fs.existsSync(path.join(dataDir, saved.messages[0].images[0].file)));

  const second = await brain.handle(
    groupEvent('这张图是什么', {
      senderId: 'member-b',
      senderName: '小李',
      mentioned: true,
      rawEventType: 'GROUP_AT_MESSAGE_CREATE',
    }),
  );
  assert.equal(second.reply, '看到了，是一张纯色图。');
  const call = llm.chatCalls().at(-1);
  assert.equal(call.options.model, 'vision-model-x');
  assert.match(call.messages[0].content, /真实图片块/);
  assert.match(call.messages[0].content, /已把本轮上下文中的图片作为真实图片块/);
  const withImage = call.messages.find((m) => m.role === 'user' && Array.isArray(m.content));
  assert.ok(withImage);
  assert.deepEqual(withImage.content[0], { type: 'text', text: '[群友 小红] [图片]' });
  assert.equal(withImage.content[1].type, 'image_url');
  assert.match(withImage.content[1].image_url.url, /^data:image\/jpeg;base64,/);
  assert.deepEqual(call.messages.at(-1), {
    role: 'user',
    content: '[群友 小李] 这张图是什么',
  });
});

test('Brain 上下文图片预算限制为最新 N 张；VISION_ENABLED=false 时不下载不附图', async () => {
  const root = makeTempDir();
  const jpeg = await makeJpeg(80, 60);
  const vision = new VisionService({
    dataDir: path.join(root, 'data'),
    fetchImpl: async () =>
      new Response(jpeg, {
        status: 200,
        headers: { 'content-type': 'image/jpeg', 'content-length': String(jpeg.length) },
      }),
  });
  const llm = new FakeLLM('好的');
  const { brain } = makeBrain({
    rootDir: root,
    env: { VISION_MAX_CONTEXT_IMAGES: '1' },
    llm,
    vision,
  });
  await brain.handle(
    groupEvent('[图片]', {
      senderId: 'member-a',
      senderName: '甲',
      images: [{ source: 'current', url: 'https://qq.test/old.jpg', contentType: 'image/jpeg' }],
    }),
  );
  await brain.handle(
    groupEvent('[图片]', {
      senderId: 'member-b',
      senderName: '乙',
      mentioned: true,
      rawEventType: 'GROUP_AT_MESSAGE_CREATE',
      images: [{ source: 'current', url: 'https://qq.test/new.jpg', contentType: 'image/jpeg' }],
    }),
  );
  const call = llm.chatCalls().at(-1);
  const withImages = call.messages.filter((m) => m.role === 'user' && Array.isArray(m.content));
  assert.equal(withImages.length, 1);
  assert.deepEqual(withImages[0].content[0], { type: 'text', text: '[群友 乙] [图片]' });
  assert.ok(call.messages.some((m) => m.role === 'user' && typeof m.content === 'string' && m.content.includes('甲')));

  const rootOff = makeTempDir();
  let fetched = false;
  const offVision = new VisionService({
    dataDir: path.join(rootOff, 'data'),
    fetchImpl: async () => {
      fetched = true;
      return new Response(jpeg, { status: 200 });
    },
  });
  const offLlm = new FakeLLM('看不到图');
  const { brain: offBrain, sessions: offSessions } = makeBrain({
    rootDir: rootOff,
    env: { VISION_ENABLED: 'false' },
    llm: offLlm,
    vision: offVision,
  });
  await offBrain.handle(
    groupEvent('[图片]', {
      senderId: 'member-a',
      senderName: '小红',
      mentioned: true,
      rawEventType: 'GROUP_AT_MESSAGE_CREATE',
      images: [{ source: 'current', url: 'https://qq.test/off.jpg', contentType: 'image/jpeg' }],
    }),
  );
  assert.equal(fetched, false);
  const offCall = offLlm.chatCalls().at(-1);
  assert.equal(offCall.messages.some((m) => Array.isArray(m.content)), false);
  assert.match(offCall.messages[0].content, /你看不到图片画面/);
  const offSession = await offSessions.load('group', 'group-1');
  assert.equal(offSession.messages[0].images, undefined);
});

test('Brain 联网搜索回合带图片时也使用视觉模型并保留图片块', async () => {
  const vision = {
    async cacheIncomingImages() {
      return [{ id: 'img2', file: 'media/images/img2.jpg', mime: 'image/jpeg', width: 10, height: 10, size: 5 }];
    },
    toImagePart() {
      return { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,BBBB' } };
    },
  };
  const seen = [];
  const llm = new FakeLLM((messages, options) => {
    seen.push({ messages, options });
    return { text: '搜到了图片里的内容', model: options.model || 'm', usage: null };
  });
  const { brain } = makeBrain({
    rootDir: makeTempDir(),
    env: { OPENCODE_VISION_MODEL: 'vision-search-model' },
    llm,
    vision,
    webSearch: { async search() { return { query: 'x', provider: 'test', results: [] }; } },
  });
  const result = await brain.handle(
    groupEvent('搜索一下这张图里是什么', {
      senderId: 'member-a',
      senderName: '小红',
      mentioned: true,
      rawEventType: 'GROUP_AT_MESSAGE_CREATE',
      images: [{ source: 'current', url: 'https://qq.test/a.jpg', contentType: 'image/jpeg' }],
    }),
  );
  assert.equal(result.reply, '搜到了图片里的内容');
  assert.equal(seen.length, 1);
  assert.equal(seen[0].options.purpose, 'chat-search');
  assert.equal(seen[0].options.model, 'vision-search-model');
  assert.ok(seen[0].messages.some((m) => Array.isArray(m.content)));
});

test('Brain 模型拒绝图片输入时自动回退纯文本重试并注入说明', async () => {
  const vision = {
    async cacheIncomingImages() {
      return [{ id: 'img1', file: 'media/images/img1.jpg', mime: 'image/jpeg', width: 10, height: 10, size: 5 }];
    },
    toImagePart() {
      return { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } };
    },
  };
  const llm = new FakeLLM((messages) => {
    if (messages.some((m) => Array.isArray(m.content))) {
      throw new LLMError('image input unsupported', { status: 400, code: 'BAD_REQUEST' });
    }
    return { text: '只能看文字啦', model: 'm', usage: null };
  });
  const { brain } = makeBrain({ rootDir: makeTempDir(), llm, vision });
  const result = await brain.handle(
    groupEvent('[图片]', {
      senderId: 'member-a',
      senderName: '小红',
      mentioned: true,
      rawEventType: 'GROUP_AT_MESSAGE_CREATE',
      images: [{ source: 'current', url: 'https://qq.test/a.jpg', contentType: 'image/png' }],
    }),
  );
  assert.equal(result.reply, '只能看文字啦');
  assert.equal(llm.calls.length, 2);
  const first = llm.chatCalls()[0];
  assert.ok(first.messages.some((m) => Array.isArray(m.content)));
  const second = llm.chatCalls()[1];
  assert.equal(second.messages.some((m) => Array.isArray(m.content)), false);
  assert.match(second.messages[0].content, /本轮图片未能传给模型/);
  assert.deepEqual(second.messages.at(-1), { role: 'user', content: '[群友 小红] [图片]' });
});
