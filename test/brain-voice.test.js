import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBrain, c2cEvent, groupEvent } from './helpers.js';
import { parseCommand } from '../src/brain.js';

const PROFILES = [
  {
    id: 'feiyu',
    name: '大肥鱼',
    label: '大肥鱼声线',
    description: 'FeiyuVoice-RVC v2 大肥鱼声线',
    aliases: ['大肥鱼', '肥鱼', 'feiyu', 'dafeiyu'],
  },
  {
    id: 'hanser',
    name: 'hanser',
    label: 'hanser 声线',
    description: 'hanser RVC v2 声线',
    aliases: ['hanser', '憨色', 'hanser声线'],
  },
];

function makeFakeVoice(overrides = {}) {
  let defaultVoice = 'hanser';
  const singCalls = [];
  const normal = (query) =>
    String(query ?? '')
      .trim()
      .toLowerCase();
  const service = {
    singCalls,
    listProfiles() {
      return PROFILES;
    },
    resolveProfile(query) {
      const q = normal(query);
      if (!q) return null;
      return (
        PROFILES.find((profile) =>
          [profile.id, profile.name, profile.label, ...profile.aliases].map(normal).includes(q),
        ) || null
      );
    },
    getDefaultProfile() {
      return PROFILES.find((profile) => profile.id === defaultVoice);
    },
    async setDefaultVoice(query) {
      const profile = this.resolveProfile(query);
      if (!profile) return null;
      defaultVoice = profile.id;
      return profile;
    },
    async resetDefaultVoice() {
      defaultVoice = 'hanser';
      return this.getDefaultProfile();
    },
    getDefaultId() {
      return defaultVoice;
    },
    async sing(song, options = {}) {
      singCalls.push({ song, full: Boolean(options.full), voice: options.voice || defaultVoice });
      const profile = PROFILES.find((item) => item.id === (options.voice || defaultVoice));
      return {
        path: `C:/data/voice/cache/${profile.id}.silk`,
        title: `${song} 无损`,
        artist: '音乐小铁匠',
        bvid: 'BV1test',
        durationSec: options.full ? 261.98 : 44.98,
        full: Boolean(options.full),
        cached: false,
        voiceId: profile.id,
        voiceName: profile.name,
        voiceLabel: profile.label,
      };
    },
    ...overrides,
  };
  return service;
}

test('指令解析：/音色 及别名 /切换音色 /voice', () => {
  assert.deepEqual(parseCommand('/音色'), { name: 'voice', rest: '' });
  assert.deepEqual(parseCommand('/音色 hanser'), { name: 'voice', rest: 'hanser' });
  assert.deepEqual(parseCommand('/切换音色 憨色'), { name: 'voice', rest: '憨色' });
  assert.deepEqual(parseCommand('/修改音色 大肥鱼'), { name: 'voice', rest: '大肥鱼' });
  assert.deepEqual(parseCommand('/voice hanser'), { name: 'voice', rest: 'hanser' });
});

test('指令：/音色 查看当前与可用音色（私聊与群聊）', async () => {
  const voice = makeFakeVoice();
  const { brain } = makeBrain({ voice });

  const c2c = await brain.handle(c2cEvent('/音色'));
  assert.equal(c2c.meta.command, 'voice');
  assert.equal(c2c.meta.voice, 'hanser');
  assert.equal(c2c.meta.globalVoice, 'hanser');
  assert.deepEqual(c2c.meta.list, ['feiyu', 'hanser']);
  assert.match(c2c.reply, /唱歌音色/);
  assert.match(c2c.reply, /当前：hanser（hanser）/);
  assert.match(c2c.reply, /大肥鱼（feiyu/);
  assert.match(c2c.reply, /hanser（hanser/);

  const group = await brain.handle(groupEvent('/音色'));
  assert.equal(group.meta.voice, 'hanser');
  assert.match(group.reply, /本群当前：hanser/);
  assert.match(group.reply, /跟随全局默认/);
  assert.match(group.reply, /全局默认音色：hanser/);
});

test('指令：群里切换音色只影响本群，所有放行群友都可切换，跟随全局清除覆盖', async () => {
  const voice = makeFakeVoice();
  const { brain, sessions } = makeBrain({ voice });

  // 普通群友也可以切换，且只写入本群会话，不影响全局默认
  const memberSet = await brain.handle(groupEvent('/切换音色 大肥鱼'));
  assert.equal(memberSet.meta.command, 'voice');
  assert.equal(memberSet.meta.voice, 'feiyu');
  assert.equal(memberSet.meta.groupOverride, true);
  assert.match(memberSet.reply, /本群唱歌音色已切换为「大肥鱼」/);
  let session = await sessions.load('group', 'group-1');
  assert.equal(session.voiceId, 'feiyu');
  assert.equal(voice.getDefaultId(), 'hanser');

  const ownerEvent = groupEvent('/切换音色 hanser', { senderId: 'owner-1', senderName: '主人' });
  const set = await brain.handle(ownerEvent);
  assert.equal(set.meta.command, 'voice');
  assert.equal(set.meta.voice, 'hanser');
  assert.equal(set.meta.groupOverride, true);
  assert.match(set.reply, /本群唱歌音色已切换为「hanser」/);
  session = await sessions.load('group', 'group-1');
  assert.equal(session.voiceId, 'hanser');

  // 本群唱歌传给语音服务的是本群音色
  const sing = await brain.handle(groupEvent('/唱歌 雨爱'));
  assert.equal(voice.singCalls.at(-1).voice, 'hanser');
  assert.equal(sing.meta.voiceId, 'hanser');
  assert.match(sing.reply, /hanser 声线/);
  assert.equal(sing.meta.command, 'sing');

  // 切换本群到 feiyu
  const setFeiyu = await brain.handle(
    groupEvent('/音色 大肥鱼', { senderId: 'owner-1', senderName: '主人' }),
  );
  assert.equal(setFeiyu.meta.voice, 'feiyu');
  session = await sessions.load('group', 'group-1');
  assert.equal(session.voiceId, 'feiyu');
  const singFeiyu = await brain.handle(groupEvent('/唱歌 雨爱'));
  assert.equal(voice.singCalls.at(-1).voice, 'feiyu');
  assert.equal(singFeiyu.meta.voiceId, 'feiyu');
  assert.match(singFeiyu.reply, /大肥鱼翻唱《雨爱》/);
  assert.doesNotMatch(singFeiyu.reply, /hanser 声线/);

  // 跟随全局清除本群覆盖
  const inherit = await brain.handle(
    groupEvent('/音色 跟随全局', { senderId: 'owner-1', senderName: '主人' }),
  );
  assert.equal(inherit.meta.inherited, true);
  assert.equal(inherit.meta.voice, 'hanser');
  assert.match(inherit.reply, /跟随全局默认「hanser」/);
  session = await sessions.load('group', 'group-1');
  assert.equal(session.voiceId, null);
});

test('指令：私聊切换修改全局默认；/唱歌 按全局或群覆盖音色生效', async () => {
  const voice = makeFakeVoice();
  const { brain, sessions } = makeBrain({ voice });
  let session = null;

  const toFeiyu = await brain.handle(c2cEvent('/切换音色 大肥鱼'));
  assert.equal(toFeiyu.meta.voice, 'feiyu');
  assert.equal(voice.getDefaultId(), 'feiyu');
  assert.match(toFeiyu.reply, /唱歌音色已切换为「大肥鱼」/);

  const singC2c = await brain.handle(c2cEvent('/唱歌 雨爱'));
  assert.equal(voice.singCalls.at(-1).voice, 'feiyu');
  assert.match(singC2c.reply, /大肥鱼翻唱《雨爱》/);

  // 未单独设置的群跟随全局 feiyu
  const singGroup = await brain.handle(groupEvent('/唱歌全曲 雨爱'));
  assert.equal(voice.singCalls.at(-1).voice, 'feiyu');
  assert.equal(voice.singCalls.at(-1).full, true);
  assert.match(singGroup.reply, /全曲唱好啦～大肥鱼翻唱《雨爱》完整版/);

  // 群单独设 hanser 不影响全局
  await brain.handle(groupEvent('/音色 hanser', { senderId: 'owner-1', senderName: '主人' }));
  session = await sessions.load('group', 'group-1');
  assert.equal(session.voiceId, 'hanser');
  assert.equal(voice.getDefaultId(), 'feiyu');
  const groupHanser = await brain.handle(groupEvent('/唱歌 晴天'));
  assert.equal(voice.singCalls.at(-1).voice, 'hanser');
  assert.match(groupHanser.reply, /hanser 声线/);
  const c2cStillFeiyu = await brain.handle(c2cEvent('/唱歌 晴天'));
  assert.equal(voice.singCalls.at(-1).voice, 'feiyu');
  assert.match(c2cStillFeiyu.reply, /大肥鱼翻唱《晴天》/);

  // 私聊 /音色 憨色 别名切回 hanser；/音色 恢复默认 还原默认
  const back = await brain.handle(c2cEvent('/音色 憨色'));
  assert.equal(back.meta.voice, 'hanser');
  assert.equal(voice.getDefaultId(), 'hanser');
  await brain.handle(c2cEvent('/音色 大肥鱼'));
  const reset = await brain.handle(c2cEvent('/音色 恢复默认'));
  assert.equal(reset.meta.reset, true);
  assert.equal(reset.meta.voice, 'hanser');
  assert.equal(voice.getDefaultId(), 'hanser');

  const unknown = await brain.handle(c2cEvent('/音色 不存在'));
  assert.equal(unknown.meta.found, false);
  assert.match(unknown.reply, /没有找到「不存在」这个唱歌音色/);
});

test('指令：/唱歌 网易云曲库兜底时展示实际歌名与来源', async () => {
  const voice = makeFakeVoice({
    async sing(song, options = {}) {
      return {
        path: 'C:/data/voice/cache/ne3340112782.silk',
        title: '星降る海',
        artist: 'Aqu3ra / 月見ヤチヨ(cv.早見沙織)',
        source: 'netease',
        neteaseId: '3340112782',
        durationSec: 44.98,
        full: Boolean(options.full),
        cached: false,
        voiceId: options.voice || 'hanser',
        voiceName: 'hanser',
        voiceLabel: 'hanser 声线',
      };
    },
  });
  const { brain } = makeBrain({ voice });
  const result = await brain.handle(c2cEvent('/唱歌 超时空辉夜姬'));
  assert.equal(result.meta.command, 'sing');
  assert.equal(result.meta.song, '超时空辉夜姬');
  assert.equal(result.meta.source, 'netease');
  assert.equal(result.meta.neteaseId, '3340112782');
  assert.match(result.reply, /星降る海/);
  assert.match(result.reply, /网易云曲库/);
  assert.match(result.reply, /hanser 声线/);
  assert.equal(result.voice.id, 'voice/netease-3340112782');
  assert.match(result.voice.name, /星降る海/);
});

test('指令：/音色 关闭时提示，/status 展示当前唱歌音色', async () => {
  const voice = makeFakeVoice();
  const disabled = makeBrain({
    env: { VOICE_ENABLED: 'false' },
    voice,
  }).brain;
  const res = await disabled.handle(c2cEvent('/音色'));
  assert.equal(res.meta.disabled, true);
  assert.match(res.reply, /唱歌功能现在没开/);

  const { brain } = makeBrain({ voice });
  const status = await brain.handle(c2cEvent('/status'));
  assert.match(status.reply, /翻唱语音：开/);
  assert.match(status.reply, /当前音色 hanser（hanser）/);
  const groupStatus = await brain.handle(groupEvent('/status'));
  assert.match(groupStatus.reply, /当前音色 hanser（hanser，跟随全局默认）/);
});
