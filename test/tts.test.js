import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  TtsService,
  isSpeakableReply,
  prepareSpeechText,
  resolveTtsVoiceProfile,
} from '../src/tts.js';
import { schedulePendingVoiceDelivery } from '../src/platform/qq-runtime.js';
import { ReplyLimiter } from '../src/platform/reply-limiter.js';
import { FakeLLM, c2cEvent, groupEvent, makeBrain, makeTempDir, makeTestConfig } from './helpers.js';

const FISH_VOICE = resolveTtsVoiceProfile('肥鱼娘');
const DAFEIYU_VOICE = resolveTtsVoiceProfile('大肥鱼');

function makeFakeTts(overrides = {}) {
  let defaultId = overrides.defaultId || 'feiyuniang';
  const calls = [];
  return {
    calls,
    voices: [FISH_VOICE, DAFEIYU_VOICE],
    listVoices() {
      return this.voices;
    },
    resolveVoice(name) {
      return resolveTtsVoiceProfile(name);
    },
    getDefaultVoiceId() {
      return defaultId;
    },
    async setDefaultVoice(name) {
      const voice = resolveTtsVoiceProfile(name);
      if (!voice) return null;
      defaultId = voice.id;
      return voice;
    },
    async resetDefaultVoice() {
      defaultId = 'feiyuniang';
      return FISH_VOICE;
    },
    async speak(text, options = {}) {
      calls.push({ text, ...options });
      if (overrides.fail) throw overrides.fail;
      const profile = resolveTtsVoiceProfile(options.voiceId || defaultId) || FISH_VOICE;
      return {
        path: `C:/tmp/tts/${profile.id}.silk`,
        text,
        voiceId: profile.id,
        voiceName: profile.name,
        voiceLabel: profile.label,
        durationSec: 1.8,
        cached: false,
        bytes: 18000,
      };
    },
  };
}

test('TTS：肥鱼娘声线别名解析、朗读文本清洗与可朗读判断', () => {
  assert.equal(resolveTtsVoiceProfile('肥鱼娘').id, 'feiyuniang');
  assert.equal(resolveTtsVoiceProfile('鲸鱼娘').id, 'feiyuniang');
  assert.equal(resolveTtsVoiceProfile('feiyuniang').id, 'feiyuniang');
  assert.equal(resolveTtsVoiceProfile('大肥鱼').id, 'dafeiyu');
  assert.equal(resolveTtsVoiceProfile('大肥鱼声线').id, 'dafeiyu');
  assert.equal(resolveTtsVoiceProfile('dafeiyu').id, 'dafeiyu');
  assert.equal(resolveTtsVoiceProfile('feiyu-tts').id, 'dafeiyu');
  assert.equal(resolveTtsVoiceProfile('feiyu'), null);
  assert.equal(resolveTtsVoiceProfile('hanser'), null);

  const clean = prepareSpeechText('**你好呀** [表情:开心]\n看这里 https://example.com 世界！', { maxChars: 100 });
  assert.equal(/https?:\/\//.test(clean), false);
  assert.equal(clean.includes('[表情'), false);
  assert.equal(clean.includes('**'), false);
  assert.match(clean, /你好呀/);
  assert.match(clean, /世界！/);
  assert.equal(prepareSpeechText('```js\nconsole.log(1)\n```'), '');
  assert.equal(isSpeakableReply('好呀，我们一起去玩吧～'), true);
  assert.equal(isSpeakableReply('```js\nconsole.log(1)\n```'), false);
  assert.equal(isSpeakableReply('看这个 https://example.com'), false);
  assert.equal(isSpeakableReply('[表情:开心]'), false);
});

test('TtsService：合成/缓存/状态持久化与远端 SSH 启动参数', async () => {
  const tmp = makeTempDir();
  const { config } = makeTestConfig(
    {
      TTS_ENABLED: 'true',
      TTS_REMOTE_HOSTS: '1110-1-tzr,1110-2-tzr',
      TTS_PYTHON: '~/mybigfeiyu-gpu/tts-venv/bin/python',
      TTS_WORKER_SCRIPT: '~/mybigfeiyu-gpu/scripts/tts/qwen_tts_worker.py',
      TTS_MODEL_DIR: '~/mybigfeiyu-gpu/models/Qwen3-TTS-12Hz-1.7B-Base',
      TTS_REFS_DIR: '~/mybigfeiyu-gpu/tts/feiyuniang/refs',
      TTS_DAFEIYU_REFS_DIR: '~/mybigfeiyu-gpu/tts/dafeiyu/refs',
      TTS_REPLY_PROBABILITY: '0.2',
    },
    tmp,
  );
  config.tts.cacheDir = path.join(tmp, 'tts-cache');
  config.tts.workDir = path.join(tmp, 'tts-work');
  config.tts.stateFile = path.join(tmp, 'tts-state.json');
  let workerCalls = 0;
  const requests = [];
  let now = 1000;
  const service = new TtsService({
    config,
    logger: { info() {}, warn() {}, debug() {}, error() {} },
    now: () => now,
    workerRunner: async (request) => {
      workerCalls += 1;
      requests.push(request);
      assert.equal(request.style, '清晰');
      return {
        audio_base64: Buffer.alloc(200, 7).toString('base64'),
        duration_sec: 1.25,
        elapsed_sec: 0.4,
        style: '清晰',
      };
    },
  });
  service.encodeWavBufferToSilk = async (_wav, silkPath) => {
    fs.mkdirSync(path.dirname(silkPath), { recursive: true });
    fs.writeFileSync(silkPath, Buffer.alloc(512, 3));
    return { bytes: 512, durationSec: 1.25 };
  };

  const first = await service.speak('**你好呀** [表情:开心]');
  assert.equal(first.cached, false);
  assert.equal(first.voiceId, 'feiyuniang');
  assert.equal(first.voiceName, '肥鱼娘');
  assert.equal(first.durationSec, 1.25);
  assert.equal(first.path.endsWith('.silk'), true);
  assert.equal(fs.existsSync(first.path), true);
  assert.equal(first.text, '你好呀');
  assert.equal(workerCalls, 1);

  const second = await service.speak('你好呀');
  assert.equal(second.cached, true);
  assert.equal(workerCalls, 1);
  assert.equal(second.path, first.path);

  assert.equal(requests[0].voiceId, 'feiyuniang');
  const saved = await service.setDefaultVoice('大肥鱼');
  assert.equal(saved.id, 'dafeiyu');
  assert.equal(fs.existsSync(config.tts.stateFile), true);
  const service2 = new TtsService({ config, logger: null });
  assert.equal(service2.getDefaultVoiceId(), 'dafeiyu');

  const fish = await service.speak('你好呀，大肥鱼来啦');
  assert.equal(fish.voiceId, 'dafeiyu');
  assert.equal(fish.voiceName, '大肥鱼');
  assert.equal(requests[1].voiceId, 'dafeiyu');
  assert.equal(service.status().voices.includes('dafeiyu'), true);

  const launch = service.buildWorkerLaunch('1110-2-tzr');
  assert.equal(launch.command, 'ssh');
  assert.ok(launch.args.includes('1110-2-tzr'));
  const remoteCmd = launch.args.at(-1);
  assert.match(remoteCmd, /\$HOME\/mybigfeiyu-gpu\/tts-venv\/bin\/python/);
  assert.match(remoteCmd, /\$HOME\/mybigfeiyu-gpu\/scripts\/tts\/qwen_tts_worker\.py/);
  assert.match(remoteCmd, /--dafeiyu-refs-dir "\$HOME\/mybigfeiyu-gpu\/tts\/dafeiyu\/refs"/);
  assert.match(remoteCmd, /--default-style '清晰'/);

  service.stop();
  service2.stop();
});

test('指令：/切换声线 肥鱼娘、/音色 列表与 /说话 TTS（私聊/群覆盖/普通群友可切换）', async () => {
  const tts = makeFakeTts();
  const { brain, sessions } = makeBrain({ tts, env: { TTS_REPLY_PROBABILITY: '0' } });

  // 私聊切换全局说话声线（/切换声线 别名）
  const switched = await brain.handle(c2cEvent('/切换声线 肥鱼娘'));
  assert.equal(switched.meta.command, 'voice');
  assert.equal(switched.meta.ttsVoice, 'feiyuniang');
  assert.match(switched.reply, /说话声线（TTS）已切换为「肥鱼娘」/);

  // /音色 列表同时展示 TTS 声线
  const listed = await brain.handle(c2cEvent('/音色'));
  assert.match(listed.reply, /说话声线（TTS）/);
  assert.match(listed.reply, /肥鱼娘（feiyuniang/);
  assert.equal(listed.meta.ttsVoice, 'feiyuniang');

  // 群聊覆盖只影响本群；普通群友也可以切换
  const groupMemberSet = await brain.handle(groupEvent('/切换声线 大肥鱼'));
  assert.equal(groupMemberSet.meta.command, 'voice');
  assert.equal(groupMemberSet.meta.ttsVoice, 'dafeiyu');
  assert.equal(groupMemberSet.meta.groupOverride, true);
  assert.match(groupMemberSet.reply, /本群说话声线（TTS）已切换为「大肥鱼」/);
  let groupSession = await sessions.load('group', 'group-1');
  assert.equal(groupSession.ttsVoiceId, 'dafeiyu');

  const groupSet = await brain.handle(
    groupEvent('/切换音色 肥鱼娘', { senderId: 'owner-1', senderName: '主人' }),
  );
  assert.equal(groupSet.meta.ttsVoice, 'feiyuniang');
  assert.match(groupSet.reply, /本群说话声线（TTS）已切换为「肥鱼娘」/);
  groupSession = await sessions.load('group', 'group-1');
  assert.equal(groupSession.ttsVoiceId, 'feiyuniang');

  // /reset 保留本群 TTS 说话声线覆盖；/status 展示说话声线
  await brain.handle(groupEvent('/reset', { senderId: 'owner-1', senderName: '主人' }));
  const afterReset = await sessions.load('group', 'group-1');
  assert.equal(afterReset.ttsVoiceId, 'feiyuniang');
  const status = await brain.handle(c2cEvent('/status'));
  assert.match(status.reply, /说话声线（TTS）：开（肥鱼娘（feiyuniang/);

  // /切换声线 大肥鱼 切换到视频同款 TTS 声线；/音色 大肥鱼 仍保留翻唱语义（如启用唱歌声线时）
  const bigFish = await brain.handle(c2cEvent('/切换声线 大肥鱼'));
  assert.equal(bigFish.meta.command, 'voice');
  assert.equal(bigFish.meta.ttsVoice, 'dafeiyu');
  assert.match(bigFish.reply, /说话声线（TTS）已切换为「大肥鱼」/);
  const listAfter = await brain.handle(c2cEvent('/音色'));
  assert.match(listAfter.reply, /大肥鱼（dafeiyu/);
  assert.equal(listAfter.meta.ttsVoice, 'dafeiyu');
  const backFish = await brain.handle(c2cEvent('/切换声线 肥鱼娘'));
  assert.equal(backFish.meta.ttsVoice, 'feiyuniang');

  // /说话 合成语音
  const speak = await brain.handle(c2cEvent('/说话 你好呀，今天也要开心～'));
  assert.equal(speak.meta.command, 'tts');
  assert.equal(speak.meta.voiceId, 'feiyuniang');
  assert.equal(speak.voice.path, 'C:/tmp/tts/feiyuniang.silk');
  assert.match(speak.voice.name, /肥鱼娘说话/);
  assert.equal(tts.calls.at(-1).voiceId, 'feiyuniang');
  assert.match(tts.calls.at(-1).text, /今天也要开心/);

  const usage = await brain.handle(c2cEvent('/说话'));
  assert.equal(usage.meta.usage, true);
  assert.match(usage.reply, /用法：\/说话/);

  const failBrain = makeBrain({
    tts: makeFakeTts({ fail: new Error('boom') }),
    env: { TTS_REPLY_PROBABILITY: '0' },
  }).brain;
  const failed = await failBrain.handle(c2cEvent('/说话 测试'));
  assert.equal(failed.meta.error, true);
  assert.match(failed.reply, /联系主人处理/);
  assert.equal(/boom/.test(failed.reply), false);
});

test('指令消歧：同时启用翻唱与 TTS 时，/切换声线 大肥鱼 切换 TTS，/音色 大肥鱼 仍切换翻唱 feiyu', async () => {
  const tts = makeFakeTts();
  const singProfile = {
    id: 'feiyu',
    name: '大肥鱼',
    label: '大肥鱼声线',
    description: 'FeiyuVoice-RVC v2 大肥鱼声线',
    aliases: ['大肥鱼', 'feiyu', 'dafeiyu'],
  };
  let singDefault = 'hanser';
  const voice = {
    listProfiles: () => [singProfile],
    resolveProfile: (q) => (['大肥鱼', 'feiyu', 'dafeiyu'].includes(String(q).trim()) ? singProfile : null),
    getDefaultProfile: () => singProfile,
    setDefaultVoice: async (q) => {
      const p = q === '大肥鱼' || q === 'feiyu' ? singProfile : null;
      if (p) singDefault = p.id;
      return p;
    },
    resetDefaultVoice: async () => singProfile,
  };
  const { brain } = makeBrain({ voice, tts, env: { TTS_REPLY_PROBABILITY: '0' } });

  const singing = await brain.handle(c2cEvent('/音色 大肥鱼'));
  assert.equal(singing.meta.voice, 'feiyu');
  assert.equal(singing.meta.ttsVoice, undefined);
  assert.equal(singDefault, 'feiyu');

  const speaking = await brain.handle(c2cEvent('/切换声线 大肥鱼'));
  assert.equal(speaking.meta.ttsVoice, 'dafeiyu');
  assert.equal(speaking.meta.name, '大肥鱼');
  assert.match(speaking.reply, /说话声线（TTS）已切换为「大肥鱼」/);

  const listed = await brain.handle(c2cEvent('/音色'));
  assert.equal(listed.meta.voice, 'feiyu');
  assert.equal(listed.meta.ttsVoice, 'dafeiyu');
  assert.match(listed.reply, /说话声线（TTS）.*当前：大肥鱼（dafeiyu/);

  const speak = await brain.handle(c2cEvent('/说话 大肥鱼来啦'));
  assert.equal(speak.voice.voiceId, 'dafeiyu');
  assert.match(speak.voice.name, /大肥鱼说话/);
});

test('普通聊天回复按概率混合 TTS 语音：正文保留，pendingVoice 后台补发；默认/冷却生效', async () => {
  const tts = makeFakeTts();
  let now = 1000;
  const { brain } = makeBrain({
    tts,
    llm: new FakeLLM('好呀，我们一起去玩吧～'),
    env: { TTS_REPLY_PROBABILITY: '1', TTS_REPLY_COOLDOWN_SEC: '60', TTS_REPLY_MAX_CHARS: '80' },
    random: () => 0,
    clock: () => now,
  });
  const first = await brain.handle(c2cEvent('在吗'));
  assert.equal(first.reply, '好呀，我们一起去玩吧～');
  assert.ok(first.pendingVoice?.promise);
  assert.equal(first.meta.ttsPending, true);
  const voice = await first.pendingVoice.promise;
  assert.equal(voice.voiceId, 'feiyuniang');
  assert.equal(voice.text, '好呀，我们一起去玩吧～');
  assert.equal(tts.calls.length, 1);

  // 冷却内不再触发
  now += 30_000;
  const second = await brain.handle(c2cEvent('还在吗'));
  assert.equal(second.pendingVoice, undefined);

  // 冷却后再次触发
  now += 40_000;
  const third = await brain.handle(c2cEvent('再来玩'));
  assert.ok(third.pendingVoice?.promise);
  await third.pendingVoice.promise;
  assert.equal(tts.calls.length, 2);

  // 概率为 0 不触发；代码块等不可朗读内容也不触发
  const off = makeBrain({
    tts,
    llm: new FakeLLM('好的。'),
    env: { TTS_REPLY_PROBABILITY: '0' },
    random: () => 0,
  }).brain;
  const noVoice = await off.handle(c2cEvent('在吗'));
  assert.equal(noVoice.pendingVoice, undefined);
});

test('schedulePendingVoiceDelivery：后台语音补发成功/失败只记日志', async () => {
  const calls = [];
  const bot = {
    async sendVoice(target, media) {
      calls.push({ target, media });
      return { id: 'v1' };
    },
  };
  const target = { scope: 'group', targetId: 'G1', msgId: 'M1' };
  const logs = [];
  await schedulePendingVoiceDelivery({
    bot,
    target,
    pending: {
      promise: Promise.resolve({
        path: 'C:/tmp/tts/ff.silk',
        voiceName: '肥鱼娘',
        durationSec: 2.1,
        cached: false,
      }),
    },
    config: { qq: {} },
    logger: { info: (msg) => logs.push(msg), warn: (msg) => logs.push(msg), error: (msg) => logs.push(msg) },
    replyLimiter: new ReplyLimiter({ limit: 4 }),
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].media.localPath, 'C:/tmp/tts/ff.silk');
  assert.ok(logs.some((line) => /已发送混合语音/.test(line)));

  await schedulePendingVoiceDelivery({
    bot,
    target,
    pending: { promise: Promise.reject(new Error('tts failed')) },
    config: { qq: {} },
    logger: { info() {}, warn: (msg) => logs.push(msg), error() {} },
    replyLimiter: new ReplyLimiter({ limit: 4 }),
  });
  assert.ok(logs.some((line) => /混合语音生成失败/.test(line)));
});
