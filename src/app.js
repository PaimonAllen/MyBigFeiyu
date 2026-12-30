import path from 'node:path';
import { ROOT_DIR, loadConfig, loadDotEnv } from './config.js';
import { createLogger } from './logger.js';
import { OpenCodeClient } from './llm/opencode-client.js';
import { SessionStore } from './memory/session-store.js';
import { ChatArchive } from './memory/chat-archive.js';
import { MemoryAnalyzer } from './memory/memory-analyzer.js';
import { StickerStore } from './stickers/sticker-store.js';
import { NewsFetcher } from './news.js';
import { WeatherFetcher } from './weather.js';
import { WallpaperFetcher } from './wallpaper.js';
import { EarthquakeReporter } from './earthquake.js';
import { PersonaStore } from './persona.js';
import { VoiceService } from './voice.js';
import { TtsService } from './tts.js';
import { WebSearchService } from './websearch.js';
import { VisionService } from './vision.js';
import { ImageDrawService } from './image-draw.js';
import { GpuScheduler } from './gpu-scheduler.js';
import { BigFeiyuBrain } from './brain.js';

export function loadAppEnv({ rootDir = ROOT_DIR, env = process.env } = {}) {
  const envPath = path.join(rootDir, '.env');
  const hasEnvFile = loadDotEnv(envPath, { env });
  const config = loadConfig({ env, rootDir });
  return { envPath, hasEnvFile, config };
}

export function createLoggerFromConfig(config, overrides = {}) {
  return createLogger({
    level: overrides.level ?? config.logLevel,
    filePath: overrides.filePath !== undefined ? overrides.filePath : config.logFile,
    secrets: [
      config.llm.apiKey,
      config.qq.appSecret,
      config.webSearch?.apiKey,
      ...(config.qq.ownerOpenIds || []),
      ...(config.qq.c2cAllowlist || []),
      ...(config.qq.groupAllowlist || []),
    ],
    logContent: config.logContent,
  });
}

export function createCoreServices({ config, logger }) {
  const llm = new OpenCodeClient({
    apiKey: config.llm.apiKey,
    baseUrl: config.llm.baseUrl,
    model: config.llm.model,
    temperature: config.llm.temperature,
    maxTokens: config.llm.maxTokens,
    timeoutMs: config.llm.timeoutMs,
    maxRetries: config.llm.maxRetries,
    extraBody: config.llm.extraBody,
    authHeader: config.llm.authHeader,
    authScheme: config.llm.authScheme,
    extraHeaders: config.llm.extraHeaders,
    sessionHeader: config.llm.sessionHeader,
    logger,
  });
  const sessions = new SessionStore({ dataDir: config.dataDir, logger });
  const chatArchive = new ChatArchive({
    dir: config.chatArchiveDir,
    logger,
    enabled: config.chatArchiveEnabled,
  });
  const personaStore = new PersonaStore(config.personaFile, logger, {
    rootDir: config.rootDir,
    stateFile: path.join(config.dataDir, 'persona-state.json'),
  });
  const stickers = new StickerStore({ dir: config.stickerDir, logger });
  const news = new NewsFetcher({ logger });
  const weather = new WeatherFetcher({ logger });
  const wallpaper = new WallpaperFetcher({
    logger,
    outDir: path.join(config.dataDir, 'image-search'),
  });
  const earthquake = new EarthquakeReporter({
    logger,
    outDir: path.join(config.dataDir, 'earthquake'),
    landGeoJsonPath: path.join(config.rootDir, 'bot', 'assets', 'geo', 'ne_110m_land.geojson'),
  });
  const gpuScheduler =
    config.gpu?.schedulerEnabled && Array.isArray(config.gpu.nodes) && config.gpu.nodes.length > 0
      ? new GpuScheduler({
          nodes: config.gpu.nodes,
          logger,
          sshCommand: config.gpu.sshCommand,
          idleUtilPct: config.gpu.idleUtilPct,
          requireIdle: config.gpu.requireIdle,
          minFreeMb: config.gpu.minFreeMb,
          probeIntervalMs: config.gpu.probeIntervalMs,
          probeCacheMs: config.gpu.probeCacheMs,
          probeTimeoutMs: config.gpu.probeTimeoutMs,
        })
      : null;
  const voice = config.voice?.enabled
    ? new VoiceService({
        logger,
        scheduler: gpuScheduler,
        outDir: config.voice.dataDir,
        pythonPath: config.voice.pythonPath,
        workerScript: config.voice.workerScript,
        modelPath: config.voice.modelPath,
        indexPath: config.voice.indexPath,
        modelsDir: config.voice.modelsDir,
        sovitsRoot: config.voice.sovitsRoot,
        defaultVoice: config.voice.defaultVoice,
        device: config.voice.device,
        maxSeconds: config.voice.maxSeconds,
        timeoutMs: config.voice.timeoutMs,
        fullTimeoutMs: config.voice.fullTimeoutMs,
        ffmpegPath: config.voice.ffmpegPath,
      })
    : null;
  const tts = config.tts?.enabled
    ? new TtsService({
        config,
        logger,
      })
    : null;
  const webSearch = config.webSearch?.enabled
    ? new WebSearchService({
        logger,
        opencodeEndpoint: config.webSearch.endpoint,
        opencodeApiKey: config.webSearch.apiKey,
        timeoutMs: config.webSearch.timeoutMs,
        cacheTtlMs: config.webSearch.cacheTtlMs,
        maxResults: config.webSearch.maxResults,
        maxSnippetChars: config.webSearch.maxSnippetChars,
      })
    : null;
  const vision =
    config.vision?.enabled && config.vision.maxContextImages > 0
      ? new VisionService({
          logger,
          dataDir: config.dataDir,
          cacheDir: config.vision.cacheDir,
          timeoutMs: config.vision.downloadTimeoutMs,
          maxImageBytes: config.vision.maxImageBytes,
          maxDimension: config.vision.maxDimension,
          maxImagesPerMessage: config.vision.maxContextImages,
          maxContextImages: config.vision.maxContextImages,
          cacheMaxAgeDays: config.vision.cacheMaxAgeDays,
          cacheMaxFiles: config.vision.cacheMaxFiles,
        })
      : null;
  const imageGenerator = new ImageDrawService({
    config,
    llm,
    wallpaper,
    logger,
    scheduler: gpuScheduler,
  });
  const brain = new BigFeiyuBrain({
    config,
    llm,
    sessions,
    personaStore,
    logger,
    archive: chatArchive,
    stickers,
    news,
    weather,
    wallpaper,
    earthquake,
    voice,
    tts,
    webSearch,
    vision,
    imageGenerator,
  });
  const memoryAnalyzer = new MemoryAnalyzer({
    config,
    llm,
    archive: chatArchive,
    sessions,
    logger,
  });
  return { llm, sessions, chatArchive, memoryAnalyzer, personaStore, stickers, news, weather, wallpaper, earthquake, voice, tts, webSearch, vision, gpuScheduler, imageGenerator, brain };
}
