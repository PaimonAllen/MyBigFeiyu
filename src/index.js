import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { maskSecret, validateLlmConfig, validateQqConfig } from './config.js';
import { loadAppEnv, createLoggerFromConfig, createCoreServices } from './app.js';
import { getProviderLabel } from './llm/provider-presets.js';
import { createQqRuntime } from './platform/qq-runtime.js';
import { removeBotStatus, writeBotStatus } from './bot-status.js';

export async function main() {
  const { envPath, hasEnvFile, config } = loadAppEnv();
  const missingLlm = validateLlmConfig(config);
  const missingQq = validateQqConfig(config);
  const missing = [...missingQq, ...missingLlm];

  if (missing.length > 0) {
    console.error('MyBigFeiyu 启动失败：.env 里还有必需项没填好。');
    if (!hasEnvFile) {
      console.error(`- 没有找到 ${envPath}，请先执行：Copy-Item .env.example .env（然后编辑 .env）`);
    }
    console.error(`- 缺少：${missing.join(', ')}`);
    console.error('- 可以运行 `npm run doctor` 查看逐项诊断；先填 QQ_APP_ID / QQ_APP_SECRET / OPENCODE_API_KEY。');
    process.exitCode = 1;
    return;
  }

  const logger = createLoggerFromConfig(config);
  for (const warning of config.warnings) logger.warn(`[config] ${warning}`);

  logger.info('============================================================');
  logger.info('MyBigFeiyu · 大肥鱼 QQ 机器人（QQ 官方 API + OpenAI 兼容模型 API）');
  logger.info(`AppID=${config.qq.appId}  Secret=${maskSecret(config.qq.appSecret)}  transport=${config.qq.transport}`);
  logger.info(
    `模型服务商=${getProviderLabel(config.llm.provider)}(${config.llm.provider})  base=${config.llm.baseUrl}  model=${config.llm.model}  key=${maskSecret(config.llm.apiKey)}  auth=${config.llm.authHeader}${config.llm.authScheme ? `(${config.llm.authScheme})` : '(raw key)'}`,
  );
  logger.info(
    `[vision] 图片理解=${config.vision?.enabled ? '开' : '关'}  最多上下文图片=${config.vision?.maxContextImages ?? 0}  视觉模型=${config.vision?.model || config.llm.model}  缓存目录=${config.vision?.cacheDir}`,
  );
  logger.info(`访问控制：私聊=${config.qq.c2cMode}  群聊=${config.qq.groupMode}  群自动接话=${config.qq.chimeMode}`);
  logger.info(`人格文件：${config.personaFile}  数据目录：${config.dataDir}`);

  fs.mkdirSync(config.dataDir, { recursive: true });

  let runtime;
  let analyzer = null;
  let services = null;
  try {
    services = createCoreServices({ config, logger });
    const { personaStore, brain, memoryAnalyzer, stickers, voice, tts, gpuScheduler, imageGenerator } = services;
    analyzer = memoryAnalyzer;
    const imageStatus = imageGenerator?.status?.();
    if (imageStatus) {
      logger.info(
        imageStatus.enabled
          ? imageStatus.ready
            ? `[画图] 本地画图就绪：模型=${imageStatus.model} 目录=${imageStatus.modelDir} 队列上限=${imageStatus.maxQueue} 超时=${Math.round((config.image.timeoutMs || 0) / 60000)}分钟 GPU并行=${imageStatus.maxParallel || 1}`
            : `[画图] 本地画图未就绪：缺少 ${imageStatus.missing.join(' / ')}`
          : '[画图] 本地画图已关闭（IMAGE_ENABLED=false）',
      );
    }
    if (gpuScheduler) {
      const gpuNodes = gpuScheduler.snapshot().nodes;
      logger.info(
        `[gpu] GPU 调度器就绪：节点=${gpuNodes.map((node) => `${node.id}(${node.label})`).join(' / ')}；每卡同时 1 个任务，最多 ${gpuNodes.length} 并发；空闲优先（util≤${config.gpu.idleUtilPct}%${config.gpu.requireIdle ? '，仅空闲节点' : ''}）`,
      );
    }
    const persona = await personaStore.get();
    logger.info(`人格「${persona.name}」加载成功${persona.version ? `（${persona.version}）` : ''}，正文 ${persona.body.length} 字`);
    if (config.stickerEnabled) {
      await stickers.load();
      logger.info(
        stickers.available
          ? `[sticker] 表情包就绪：${stickers.count} 张（目录 ${config.stickerDir}）`
          : `[sticker] 表情包暂不可用（目录 ${config.stickerDir}，可运行 node scripts/fetch-nekowhale-stickers.mjs 下载）`,
      );
    } else {
      logger.info('[sticker] 表情包功能已关闭（STICKER_ENABLED=false）');
    }
    if (config.voice.enabled && voice) {
      try {
        const defaultProfile = voice.assertAvailable();
        const profileIds = voice.listProfiles().map((profile) => profile.id).join(', ');
        logger.info(
          `[voice] 翻唱语音就绪：默认音色=${defaultProfile.id}（${defaultProfile.modelFile}），可用音色=[${profileIds}]，时长上限=${config.voice.maxSeconds}s，设备=${config.voice.device}，缓存目录=${config.voice.dataDir}`,
        );
      } catch (err) {
        logger.warn(`[voice] 翻唱语音暂不可用：${err?.message || err}`);
      }
    } else {
      logger.info('[voice] 翻唱语音功能已关闭（VOICE_ENABLED=false）');
    }
    if (config.tts?.enabled && tts) {
      const ttsStatus = tts.status();
      logger.info(
        `[tts] 说话声线就绪：${ttsStatus.voiceName}（${ttsStatus.voiceId}，${ttsStatus.engine}/${ttsStatus.model}，style=${ttsStatus.style}，节点=${ttsStatus.remote ? ttsStatus.remoteHosts.join(',') : 'local'}）；/切换声线 ${ttsStatus.voiceName} 可切换；普通回复混合语音概率=${ttsStatus.replyProbability}`,
      );
      if (config.tts.replyEnabled !== false && ttsStatus.replyProbability > 0) {
        void tts.warmup?.().catch((err) => logger.warn(`[tts] 预热失败：${err?.message || err}`));
      }
    } else {
      logger.info('[tts] 说话语音功能已关闭（TTS_ENABLED=false）');
    }
    runtime = createQqRuntime({ config, brain, logger });
    const startedAt = new Date().toISOString();
    runtime.bot?.on?.('ready', () => {
      writeBotStatus(config.dataDir, {
        pid: process.pid,
        ready: true,
        startedAt,
        readyAt: new Date().toISOString(),
        provider: config.llm.provider,
        baseUrl: config.llm.baseUrl,
        model: config.llm.model,
      });
    });
    analyzer.start();
  } catch (err) {
    analyzer?.stop();
    logger.error(`初始化失败：${err?.stack || err?.message || err}`);
    logger.close();
    process.exitCode = 1;
    return;
  }

  const ac = new AbortController();
  let shuttingDown = false;
  const shutdown = (sig) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`收到 ${sig}，正在停止机器人…`);
    try {
      ac.abort();
      analyzer?.stop();
      services?.voice?.stop?.();
      services?.tts?.stop?.();
      services?.imageGenerator?.stop?.();
      services?.gpuScheduler?.stop?.();
      runtime.stop();
    } catch {
      // 忽略停止过程中的次生错误
    }
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));

  try {
    await runtime.start(ac.signal);
    logger.info('机器人已停止。');
  } catch (err) {
    process.exitCode = 1;
    const code = err?.code || '';
    if (String(code).includes('FATAL_CLOSE') || /4914|4915/.test(String(err?.message || ''))) {
      logger.error('QQ 网关返回致命关闭码（机器人可能未上线/仅沙箱可用/被封禁），请到 QQ 开放平台查看状态；不要反复重启。');
    } else if (/token|appid|secret|credential/i.test(String(err?.message || ''))) {
      logger.error('看起来是 QQ AppID / AppSecret 或 token 获取失败，请检查 .env，并运行 `npm run doctor -- --online`。');
    }
  } finally {
    removeBotStatus(config.dataDir, process.pid);
    analyzer?.stop();
    logger.close();
  }
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    console.error(err?.stack || err);
    process.exitCode = 1;
  });
}
