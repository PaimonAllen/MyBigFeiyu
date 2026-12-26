import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VoiceError, VoiceService, voiceCacheKey } from '../src/voice.js';
import { discoverVoiceProfiles, matchVoiceProfile, voiceProfileCacheKey } from '../src/voice-profiles.js';

function writeDummy(file, content = 'x') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

function makeEnv() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-voice-profiles-'));
  const legacyPth = writeDummy(path.join(tmp, 'legacy', 'FeiyuVoice-RVC-v2.pth'));
  const legacyIdx = writeDummy(path.join(tmp, 'legacy', 'FeiyuVoice-RVC-v1.index'));
  const modelsDir = path.join(tmp, 'models');
  writeDummy(path.join(modelsDir, 'hanser', 'hanser.pth'));
  writeDummy(path.join(modelsDir, 'hanser', 'hanser.index'));
  writeDummy(path.join(modelsDir, 'custom', 'custom.pth'));
  fs.mkdirSync(path.join(modelsDir, 'empty'), { recursive: true });
  const outDir = path.join(tmp, 'voice-out');
  return { tmp, legacyPth, legacyIdx, modelsDir, outDir };
}

function makeService(env, overrides = {}) {
  return new VoiceService({
    outDir: env.outDir,
    pythonPath: writeDummy(path.join(env.tmp, 'python.exe')),
    workerScript: writeDummy(path.join(env.tmp, 'sing_worker.py')),
    modelPath: env.legacyPth,
    indexPath: env.legacyIdx,
    modelsDir: env.modelsDir,
    defaultVoice: 'hanser',
    maxSeconds: 45,
    timeoutMs: 30_000,
    now: () => Date.parse('2026-12-26T08:00:00.000Z'),
    ...overrides,
  });
}

test('discoverVoiceProfiles 扫描 feiyu/hanser/自定义音色并按别名匹配', () => {
  const env = makeEnv();
  const profiles = discoverVoiceProfiles({
    modelsDir: env.modelsDir,
    legacyModelPath: env.legacyPth,
    legacyIndexPath: env.legacyIdx,
  });
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    ['feiyu', 'hanser', 'custom'],
  );
  const hanser = profiles.find((profile) => profile.id === 'hanser');
  assert.equal(hanser.name, 'hanser');
  assert.equal(hanser.modelFile, 'hanser.pth');
  assert.equal(hanser.indexFile, 'hanser.index');
  assert.equal(hanser.hasIndex, true);
  assert.equal(hanser.rvc.f0Method, 'crepe');
  assert.equal(hanser.rvc.indexRate, 0.1);
  assert.equal(hanser.rvc.protect, 0.33);
  const feiyu = profiles.find((profile) => profile.id === 'feiyu');
  assert.equal(feiyu.rvc.f0Method, 'rmvpe');
  assert.equal(feiyu.rvc.indexRate, 0.3);
  const custom = profiles.find((profile) => profile.id === 'custom');
  assert.equal(custom.rvc.f0Method, 'rmvpe');
  assert.equal(custom.rvc.indexRate, 0.3);
  assert.equal(matchVoiceProfile(profiles, 'HANSER').id, 'hanser');
  assert.equal(matchVoiceProfile(profiles, '憨色').id, 'hanser');
  assert.equal(matchVoiceProfile(profiles, '大肥鱼').id, 'feiyu');
  assert.equal(matchVoiceProfile(profiles, 'custom').id, 'custom');
  assert.equal(matchVoiceProfile(profiles, '不存在'), null);

  // 目录内 voice.json 可覆盖该音色 RVC 参数（用于后续调音，无需改代码）
  fs.writeFileSync(
    path.join(env.modelsDir, 'hanser', 'voice.json'),
    JSON.stringify({ rvc: { indexRate: 0.25, protect: 0.4, f0Method: 'CREPE', filterRadius: 99 } }),
    'utf8',
  );
  const overridden = discoverVoiceProfiles({
    modelsDir: env.modelsDir,
    legacyModelPath: env.legacyPth,
    legacyIndexPath: env.legacyIdx,
  }).find((profile) => profile.id === 'hanser');
  assert.equal(overridden.rvc.indexRate, 0.25);
  assert.equal(overridden.rvc.protect, 0.4);
  assert.equal(overridden.rvc.f0Method, 'crepe');
  assert.equal(overridden.rvc.filterRadius, 15); // 越界值会被限制在 0~15
});

test('voiceCacheKey 同一首歌不同唱歌音色缓存键不同', () => {
  assert.notEqual(voiceCacheKey('雨爱', 45, 'v1', 'hanser'), voiceCacheKey('雨爱', 45, 'v1', 'feiyu'));
  assert.equal(voiceCacheKey('雨爱', 45, 'v1', 'HANSER'), voiceCacheKey('雨爱', 45, 'v1', 'hanser'));
});

test('VoiceService 默认 hanser 音色、缺省回退 feiyu、可切换并持久化', async () => {
  const env = makeEnv();
  const service = makeService(env);
  assert.deepEqual(
    service.listProfiles().map((profile) => profile.id),
    ['feiyu', 'hanser', 'custom'],
  );
  assert.equal(service.getDefaultProfile().id, 'hanser');
  assert.equal(service.resolveProfile('憨色').id, 'hanser');

  // 切换全局默认到 feiyu 后持久化，新实例也生效
  const switched = await service.setDefaultVoice('大肥鱼');
  assert.equal(switched.id, 'feiyu');
  assert.equal(service.getDefaultProfile().id, 'feiyu');
  const stateFile = path.join(env.outDir, 'state.json');
  assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).defaultVoice, 'feiyu');

  const service2 = makeService(env);
  assert.equal(service2.getDefaultProfile().id, 'feiyu');
  const restored = await service2.resetDefaultVoice();
  assert.equal(restored.id, 'hanser');
  assert.equal(service2.getDefaultProfile().id, 'hanser');

  assert.equal(await service2.setDefaultVoice('不存在'), null);

  // 没有 hanser 模型时，默认音色自动回退 feiyu
  const noHanserModels = path.join(env.tmp, 'models-no-hanser');
  writeDummy(path.join(noHanserModels, 'custom', 'custom.pth'));
  const fallback = makeService(env, {
    modelsDir: noHanserModels,
    defaultVoice: 'hanser',
    outDir: path.join(env.tmp, 'voice-out-fallback'),
  });
  assert.deepEqual(fallback.resolveProfile('hanser'), null);
  assert.equal(fallback.getDefaultProfile().id, 'feiyu');
});

test('VoiceService.runPythonJob 在同一音色复用 worker，切换音色时杀掉旧 worker', async () => {
  const env = makeEnv();
  const service = makeService(env);
  const spawned = [];
  const killed = [];
  service.killWorker = (worker) => {
    killed.push(worker.profileId);
    worker.exited = true;
    if (service.worker === worker) service.worker = null;
  };
  service.spawnWorker = (profile) => {
    const worker = {
      child: {
        stdin: {
          write(line, cb) {
            const message = JSON.parse(line);
            const job = worker.pending.get(message.id);
            if (job) {
              worker.pending.delete(message.id);
              job.cleanup();
              job.resolve({ id: message.id, ok: true, profileId: profile.id });
            }
            cb?.();
          },
        },
      },
      pending: new Map(),
      profileId: profile.id,
      ready: true,
      exited: false,
      readyPromise: Promise.resolve(),
    };
    spawned.push(profile.id);
    return worker;
  };

  const hanser = service.resolveProfile('hanser');
  const feiyu = service.resolveProfile('feiyu');
  const r1 = await service.runPythonJob({ inputPath: 'a', outputPath: 'b' }, { profile: hanser });
  const r2 = await service.runPythonJob({ inputPath: 'a', outputPath: 'b' }, { profile: hanser });
  assert.equal(r1.profileId, 'hanser');
  assert.equal(r2.profileId, 'hanser');
  assert.deepEqual(spawned, ['hanser']);
  assert.deepEqual(killed, []);

  const r3 = await service.runPythonJob({ inputPath: 'a', outputPath: 'b' }, { profile: feiyu });
  assert.equal(r3.profileId, 'feiyu');
  assert.deepEqual(spawned, ['hanser', 'feiyu']);
  assert.deepEqual(killed, ['hanser']);
});

test('VoiceService.sing 按音色分别缓存并传递对应音色', async () => {
  const env = makeEnv();
  const service = makeService(env);
  const jobs = [];
  service.searchBilibili = async () => [
    { type: 'video', bvid: 'BV1test', title: '雨爱 无损', author: 'a', duration: '4:23', play: 999 },
  ];
  service.getVideoInfo = async () => ({
    bvid: 'BV1test',
    cid: 1,
    title: '雨爱 无损',
    duration: 263,
    owner: 'a',
    sourceUrl: 'https://www.bilibili.com/video/BV1test/',
  });
  service.resolveAudioUrl = async () => 'https://cdn.example/a.m4s';
  service.downloadSource = async (_url, dest) => {
    fs.writeFileSync(dest, 'audio');
    return 5;
  };
  service.prepareAudio = async (_source, outputWav) => fs.writeFileSync(outputWav, Buffer.alloc(2048, 1));
  service.runPythonJob = async (job, { profile } = {}) => {
    jobs.push({ voice: profile?.id, full: Boolean(job.full) });
    fs.writeFileSync(job.outputPath, Buffer.alloc(2048, 2));
    return { ok: true, durationSec: 45, timings: {} };
  };
  service.encodeSilkFromWav = async (_wav, silkPath) => {
    fs.mkdirSync(path.dirname(silkPath), { recursive: true });
    fs.writeFileSync(silkPath, Buffer.alloc(1024, 3));
    return { bytes: 1024, durationSec: 45 };
  };

  const hanser = await service.sing('雨爱');
  assert.equal(hanser.voiceId, 'hanser');
  assert.equal(hanser.voiceLabel, 'hanser 声线');
  assert.equal(jobs.length, 1);
  assert.deepEqual(jobs[0], { voice: 'hanser', full: false });
  const hanserMeta = JSON.parse(fs.readFileSync(hanser.path.replace(/\.silk$/, '.json'), 'utf8'));
  assert.equal(hanserMeta.voiceId, 'hanser');
  assert.equal(hanserMeta.voiceName, 'hanser');

  const hanserCached = await service.sing('雨爱');
  assert.equal(hanserCached.cached, true);
  assert.equal(hanserCached.voiceId, 'hanser');
  assert.equal(jobs.length, 1);

  const feiyu = await service.sing('雨爱', { voice: 'feiyu' });
  assert.equal(feiyu.voiceId, 'feiyu');
  assert.equal(feiyu.cached, false);
  assert.notEqual(feiyu.path, hanser.path);
  assert.equal(jobs.length, 2);
  assert.deepEqual(jobs[1], { voice: 'feiyu', full: false });

  await assert.rejects(
    () => service.sing('雨爱', { voice: '不存在' }),
    (err) => err instanceof VoiceError && err.code === 'VOICE_UNAVAILABLE',
  );
});

test('yousa 声线：So-VITS 目录自动发现、别名匹配、参数覆盖与缓存键', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-voice-yousa-'));
  const modelsDir = path.join(tmp, 'models');
  writeDummy(path.join(modelsDir, 'yousa', 'yousa.pth'));
  writeDummy(path.join(modelsDir, 'yousa', 'config.json'), '{}');
  writeDummy(path.join(modelsDir, 'yousa', 'kmeans_10000.pt'));
  writeDummy(path.join(modelsDir, 'other', 'other.pth'));
  writeDummy(path.join(modelsDir, 'other', 'config.json'), '{}');

  const profiles = discoverVoiceProfiles({ modelsDir });
  assert.deepEqual(
    profiles.map((profile) => profile.id),
    ['yousa', 'other'],
  );
  const yousa = profiles.find((profile) => profile.id === 'yousa');
  assert.equal(yousa.name, '泠鸢yousa');
  assert.equal(yousa.label, '泠鸢yousa 声线');
  assert.equal(yousa.backend, 'sovits');
  assert.equal(yousa.builtin, true);
  assert.equal(yousa.modelFile, 'yousa.pth');
  assert.equal(yousa.configFile, 'config.json');
  assert.equal(yousa.clusterFile, 'kmeans_10000.pt');
  assert.equal(yousa.hasIndex, false);
  assert.equal(yousa.sovits.f0Predictor, 'rmvpe');
  assert.equal(yousa.sovits.clusterInferRatio, 0.3);
  assert.equal(yousa.sovits.noiceScale, 0.4);
  assert.equal(yousa.sovits.f0UpKey, 0);
  assert.equal(yousa.sovits.autoPredictF0, false);
  assert.equal(yousa.sovits.padSeconds, 0.5);
  assert.equal(yousa.sovits.sliceDb, -40);
  assert.equal(yousa.sovits.clipSeconds, 20);
  assert.equal(matchVoiceProfile(profiles, 'yousa').id, 'yousa');
  assert.equal(matchVoiceProfile(profiles, 'YOUSA').id, 'yousa');
  assert.equal(matchVoiceProfile(profiles, '泠鸢').id, 'yousa');
  assert.equal(matchVoiceProfile(profiles, '泠鸢yousa').id, 'yousa');
  assert.equal(matchVoiceProfile(profiles, '冷鸟').id, 'yousa');
  assert.equal(matchVoiceProfile(profiles, '阿鸢').id, 'yousa');
  assert.equal(matchVoiceProfile(profiles, 'lingyuan yousa').id, 'yousa');
  const other = profiles.find((profile) => profile.id === 'other');
  assert.equal(other.backend, 'sovits');
  assert.equal(other.builtin, false);
  assert.equal(other.clusterPath, '');
  assert.match(voiceProfileCacheKey(yousa), /^yousa@sovits:rmvpe,0\.3,0\.4,0,0,0\.5,-40,20$/);
  assert.notEqual(voiceProfileCacheKey(yousa), voiceProfileCacheKey(other));

  // voice.json 可覆盖 So-VITS 参数并自动失效旧缓存键
  fs.writeFileSync(
    path.join(modelsDir, 'yousa', 'voice.json'),
    JSON.stringify({
      sovits: { clusterInferRatio: 0.55, f0Predictor: 'CREPE', f0UpKey: 99, sliceDb: -100, noiceScale: 2 },
    }),
    'utf8',
  );
  const overridden = discoverVoiceProfiles({ modelsDir }).find((profile) => profile.id === 'yousa');
  assert.equal(overridden.sovits.f0Predictor, 'crepe');
  assert.equal(overridden.sovits.clusterInferRatio, 0.55);
  assert.equal(overridden.sovits.f0UpKey, 24);
  assert.equal(overridden.sovits.sliceDb, -60);
  assert.equal(overridden.sovits.noiceScale, 1);
  assert.notEqual(voiceProfileCacheKey(overridden), voiceProfileCacheKey(yousa));
  assert.match(voiceProfileCacheKey(overridden), /^yousa@sovits:crepe,0\.55,1,24,0,0\.5,-60,20$/);
});

test('VoiceService 支持 So-VITS yousa 声线：环境校验、worker 参数与切换持久化', async () => {
  const env = makeEnv();
  writeDummy(path.join(env.modelsDir, 'yousa', 'yousa.pth'));
  writeDummy(path.join(env.modelsDir, 'yousa', 'config.json'), '{}');
  writeDummy(path.join(env.modelsDir, 'yousa', 'kmeans_10000.pt'));
  const sovitsRoot = path.join(env.tmp, 'sovits-root');
  writeDummy(path.join(sovitsRoot, 'inference', 'infer_tool.py'));
  const service = makeService(env, { sovitsRoot });
  const yousa = service.resolveProfile('yousa');
  assert.ok(yousa);
  assert.equal(service.getDefaultProfile().id, 'hanser');
  assert.equal(service.assertAvailable(yousa), yousa);

  const args = service.buildWorkerArgs(yousa);
  const argValue = (name) => args[args.indexOf(name) + 1];
  assert.equal(argValue('--backend'), 'sovits');
  assert.equal(argValue('--model-path'), yousa.modelPath);
  assert.equal(argValue('--config-path'), yousa.configPath);
  assert.equal(argValue('--cluster-path'), yousa.clusterPath);
  assert.equal(argValue('--sovits-root'), path.resolve(sovitsRoot));
  assert.equal(argValue('--device'), 'cuda:0');
  assert.equal(argValue('--f0-predictor'), 'rmvpe');
  assert.equal(argValue('--cluster-infer-ratio'), '0.3');
  assert.equal(argValue('--noice-scale'), '0.4');
  assert.equal(argValue('--f0-up-key'), '0');
  assert.equal(argValue('--pad-seconds'), '0.5');
  assert.equal(argValue('--slice-db'), '-40');
  assert.equal(argValue('--clip-seconds'), '20');
  assert.equal(args.includes('--f0-method'), false);
  assert.equal(args.includes('--auto-predict-f0'), false);

  const hanserArgs = service.buildWorkerArgs(service.resolveProfile('hanser'));
  assert.equal(hanserArgs[hanserArgs.indexOf('--backend') + 1], 'rvc');
  assert.equal(hanserArgs[hanserArgs.indexOf('--f0-method') + 1], 'crepe');
  assert.equal(hanserArgs[hanserArgs.indexOf('--index-rate') + 1], '0.1');
  assert.equal(hanserArgs.includes('--config-path'), false);
  assert.equal(hanserArgs.includes('--f0-predictor'), false);

  // 切换/恢复全局默认音色（yousa 走通用音色状态持久化）
  assert.equal((await service.setDefaultVoice('冷鸟')).id, 'yousa');
  const service2 = makeService(env, { sovitsRoot });
  assert.equal(service2.getDefaultProfile().id, 'yousa');
  assert.equal((await service2.resetDefaultVoice()).id, 'hanser');

  // 缺少 So-VITS 运行环境 / 聚类模型时给出明确不可用错误
  const noRoot = makeService(env, { sovitsRoot: path.join(env.tmp, 'missing-sovits') });
  assert.throws(
    () => noRoot.assertAvailable(yousa),
    (err) => err instanceof VoiceError && err.code === 'VOICE_UNAVAILABLE' && err.message.includes('So-VITS 运行环境'),
  );
  fs.rmSync(path.join(env.modelsDir, 'yousa', 'kmeans_10000.pt'));
  const noCluster = makeService(env, { sovitsRoot });
  assert.throws(
    () => noCluster.assertAvailable(noCluster.resolveProfile('yousa')),
    (err) => err instanceof VoiceError && err.code === 'VOICE_UNAVAILABLE' && err.message.includes('So-VITS 聚类模型'),
  );
});
