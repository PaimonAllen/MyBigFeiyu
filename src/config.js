import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getProviderPreset,
  isValidHeaderName,
  normalizeAuthScheme,
  normalizeExtraHeaders,
  normalizeSessionHeader,
} from './llm/provider-presets.js';
import { DEFAULT_IMAGE_MODEL_PRESET, getImageModelPreset } from './image-presets.js';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULT_OPENCODE_BASE_URL = 'https://opencode.ai/zen/v1';
export const DEFAULT_OPENCODE_MODEL = 'deepseek-v4.1-flash';

const LOG_LEVELS = new Set(['debug', 'info', 'warn', 'error', 'silent']);

/**
 * 极简 .env 解析器：支持注释、export 前缀、单/双引号与常见转义。
 * 不引入 dotenv 依赖，保持安装体积小、行为可测。
 */
export function parseEnvText(text) {
  const result = {};
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.slice(7).trim();
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') {
        const escapes = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };
        value = value.replace(/\\([nrt"\\])/g, (_, ch) => escapes[ch]);
      }
    } else {
      // 未加引号时，空白后的 # 视为行内注释
      const hash = value.search(/\s#/);
      if (hash !== -1) value = value.slice(0, hash).trim();
    }
    result[key] = value;
  }
  return result;
}

/**
 * 读取 .env 到 env 对象；默认不覆盖已有环境变量（方便部署平台/命令行覆盖）。
 */
export function loadDotEnv(envPath, { env = process.env, override = false } = {}) {
  if (!envPath || !fs.existsSync(envPath)) return false;
  const parsed = parseEnvText(fs.readFileSync(envPath, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (override || env[key] === undefined) env[key] = value;
  }
  return true;
}

export function isPlaceholder(value) {
  const v = String(value ?? '').trim();
  return v === '' || /^<.*>$/.test(v);
}

export function maskSecret(value) {
  const v = String(value ?? '');
  if (!v) return '(未设置)';
  if (v.length <= 6) return '***';
  return `${v.slice(0, 3)}…${v.slice(-2)}（已设置，共 ${v.length} 位）`;
}

function str(env, key, fallback = '') {
  const value = env[key];
  return value === undefined || value === null ? fallback : String(value).trim();
}

function int(env, key, fallback, { min = -Infinity, max = Infinity } = {}) {
  const raw = str(env, key, '');
  if (raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

function float(env, key, fallback, { min = -Infinity, max = Infinity } = {}) {
  const raw = str(env, key, '');
  if (raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function bool(env, key, fallback) {
  const raw = str(env, key, '').toLowerCase();
  if (raw === '') return fallback;
  if (['1', 'true', 'yes', 'on'].includes(raw)) return true;
  if (['0', 'false', 'no', 'off'].includes(raw)) return false;
  return fallback;
}

function splitList(raw) {
  return String(raw ?? '')
    .split(/[,，\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function list(env, key, fallback = '') {
  const raw = env[key];
  if (raw === undefined || raw === null) return splitList(fallback);
  return splitList(raw);
}

/**
 * 读取并校验配置。只读取，不主动抛错；用 validateLlmConfig / validateQqConfig 报告缺失项。
 */
export function loadConfig({ env = process.env, rootDir = ROOT_DIR } = {}) {
  const warnings = [];

  let chimeMode = str(env, 'QQ_GROUP_CHIME_MODE', 'off').toLowerCase();
  if (!['off', 'random', 'llm'].includes(chimeMode)) {
    warnings.push(`QQ_GROUP_CHIME_MODE=${chimeMode} 无效，已回退为 off`);
    chimeMode = 'off';
  }
  // 自动接话三重滚动上限：1 小时 / 6 小时 / 24 小时同时生效。
  // 未配置新键时兼容旧的 QQ_GROUP_CHIME_MAX_PER_3H（按 12 次/3小时 约等于 2/小时、12/6小时、48/24小时换算）。
  const hasChimeCapEnv = (name) => env[name] !== undefined && String(env[name]).trim() !== '';
  const legacyChimeMax3h = hasChimeCapEnv('QQ_GROUP_CHIME_MAX_PER_3H')
    ? int(env, 'QQ_GROUP_CHIME_MAX_PER_3H', 12, { min: 0, max: 1000 })
    : null;
  const chimeMaxPerHour = hasChimeCapEnv('QQ_GROUP_CHIME_MAX_PER_HOUR')
    ? int(env, 'QQ_GROUP_CHIME_MAX_PER_HOUR', 3, { min: 0, max: 1000 })
    : legacyChimeMax3h !== null
      ? Math.max(1, Math.ceil(legacyChimeMax3h / 6))
      : 3;
  const chimeMaxPer6Hours = hasChimeCapEnv('QQ_GROUP_CHIME_MAX_PER_6H')
    ? int(env, 'QQ_GROUP_CHIME_MAX_PER_6H', 12, { min: 0, max: 1000 })
    : legacyChimeMax3h !== null
      ? legacyChimeMax3h
      : 12;
  const chimeMaxPer24Hours = hasChimeCapEnv('QQ_GROUP_CHIME_MAX_PER_24H')
    ? int(env, 'QQ_GROUP_CHIME_MAX_PER_24H', 36, { min: 0, max: 1000 })
    : legacyChimeMax3h !== null
      ? legacyChimeMax3h * 4
      : 36;

  let transport = str(env, 'QQ_TRANSPORT', 'websocket').toLowerCase();
  if (!['websocket', 'webhook'].includes(transport)) {
    warnings.push(`QQ_TRANSPORT=${transport} 无效，已回退为 websocket`);
    transport = 'websocket';
  }

  let logLevel = str(env, 'LOG_LEVEL', 'info').toLowerCase();
  if (!LOG_LEVELS.has(logLevel)) {
    warnings.push(`LOG_LEVEL=${logLevel} 无效，已回退为 info`);
    logLevel = 'info';
  }

  const extraBodyRaw = str(env, 'OPENCODE_EXTRA_BODY', '');
  let extraBody = null;
  if (extraBodyRaw) {
    try {
      const parsed = JSON.parse(extraBodyRaw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) extraBody = parsed;
      else warnings.push('OPENCODE_EXTRA_BODY 必须是 JSON 对象，已忽略');
    } catch {
      warnings.push('OPENCODE_EXTRA_BODY 不是合法 JSON，已忽略');
    }
  }

  const providerRaw = str(env, 'OPENCODE_PROVIDER', '');
  const matchedProvider = providerRaw ? getProviderPreset(providerRaw) : getProviderPreset('opencode');
  if (providerRaw && !matchedProvider) {
    warnings.push(`OPENCODE_PROVIDER=${providerRaw} 未识别，已回退为 opencode 预设`);
  }
  const providerPreset = matchedProvider || getProviderPreset('opencode');
  const provider = providerPreset.id;
  const providerExplicit = Boolean(providerRaw && matchedProvider);

  const rawBaseUrl = str(env, 'OPENCODE_BASE_URL', '');
  const baseUrl =
    rawBaseUrl ||
    (providerExplicit ? providerPreset.baseUrl : DEFAULT_OPENCODE_BASE_URL) ||
    '';
  const rawModel = str(env, 'OPENCODE_MODEL', '');
  const model =
    rawModel ||
    (providerExplicit ? providerPreset.defaultModel : DEFAULT_OPENCODE_MODEL) ||
    '';

  const rawAuthHeader = str(env, 'OPENCODE_AUTH_HEADER', '');
  let authHeader = rawAuthHeader || providerPreset.authHeader || 'Authorization';
  if (!isValidHeaderName(authHeader)) {
    warnings.push(`OPENCODE_AUTH_HEADER=${rawAuthHeader} 无效，已回退为 Authorization`);
    authHeader = 'Authorization';
  }
  const authScheme = normalizeAuthScheme(
    env.OPENCODE_AUTH_SCHEME,
    providerPreset.authScheme ?? 'Bearer',
  );

  let extraHeaders = normalizeExtraHeaders(providerPreset.extraHeaders);
  if (env.OPENCODE_EXTRA_HEADERS !== undefined) {
    const rawExtraHeaders = String(env.OPENCODE_EXTRA_HEADERS ?? '').trim();
    extraHeaders = {};
    if (rawExtraHeaders) {
      try {
        const parsed = JSON.parse(rawExtraHeaders);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          extraHeaders = normalizeExtraHeaders(parsed);
        } else {
          warnings.push('OPENCODE_EXTRA_HEADERS 必须是 JSON 对象，已忽略');
        }
      } catch {
        warnings.push('OPENCODE_EXTRA_HEADERS 不是合法 JSON，已忽略');
      }
    }
  }

  const rawSessionHeader = env.OPENCODE_SESSION_HEADER;
  const sessionHeader = normalizeSessionHeader(
    rawSessionHeader,
    providerPreset.sessionHeader || '',
  );
  if (rawSessionHeader !== undefined) {
    const trimmedSessionHeader = String(rawSessionHeader ?? '').trim();
    if (
      trimmedSessionHeader &&
      !/^(none|off|no)$/i.test(trimmedSessionHeader) &&
      !isValidHeaderName(trimmedSessionHeader)
    ) {
      warnings.push(`OPENCODE_SESSION_HEADER=${trimmedSessionHeader} 无效，已忽略`);
    }
  }

  const historyMaxMessages = int(env, 'HISTORY_MAX_MESSAGES', 24, { min: 4, max: 200 });
  const historyKeepRecent = Math.min(
    int(env, 'HISTORY_KEEP_RECENT', 12, { min: 1, max: 199 }),
    historyMaxMessages - 1,
  );

  const imagePresetRaw = str(env, 'IMAGE_MODEL_PRESET', DEFAULT_IMAGE_MODEL_PRESET) || DEFAULT_IMAGE_MODEL_PRESET;
  const matchedImagePreset = getImageModelPreset(imagePresetRaw);
  if (!matchedImagePreset) {
    warnings.push(`IMAGE_MODEL_PRESET=${imagePresetRaw} 未识别，已回退为 ${DEFAULT_IMAGE_MODEL_PRESET}`);
  }
  const imagePreset = matchedImagePreset || getImageModelPreset(DEFAULT_IMAGE_MODEL_PRESET);
  const rawImageGpuMode = str(env, 'IMAGE_GPU_MODE', 'auto').toLowerCase();
  const imageGpuMode = ['auto', 'resident', 'offload', 'sequential', 'cpu'].includes(rawImageGpuMode)
    ? rawImageGpuMode
    : 'auto';
  if (imageGpuMode !== rawImageGpuMode) {
    warnings.push(`IMAGE_GPU_MODE=${rawImageGpuMode} 无效，已回退为 auto`);
  }
  const rawImagePython = str(env, 'IMAGE_PYTHON', '');
  let imagePythonRel = rawImagePython || 'runtime/image-venv/Scripts/python.exe';
  if (!rawImagePython) {
    const imageVenvPy = path.join(rootDir, 'runtime', 'image-venv', 'Scripts', 'python.exe');
    const voiceVenvPy = path.join(rootDir, 'runtime', 'voice-venv', 'Scripts', 'python.exe');
    if (!fs.existsSync(imageVenvPy) && fs.existsSync(voiceVenvPy)) {
      imagePythonRel = 'runtime/voice-venv/Scripts/python.exe';
    }
  }

  const dataDir = path.resolve(rootDir, str(env, 'DATA_DIR', 'data') || 'data');
  const voiceDir = path.resolve(rootDir, str(env, 'VOICE_DIR', 'bot/assets/voice') || 'bot/assets/voice');
  const voicePython = path.resolve(
    rootDir,
    str(env, 'VOICE_PYTHON', 'runtime/voice-venv/Scripts/python.exe') || 'runtime/voice-venv/Scripts/python.exe',
  );
  const logToFile = bool(env, 'LOG_TO_FILE', true);
  const logFile = logToFile
    ? path.resolve(rootDir, str(env, 'LOG_FILE', 'logs/mybigfeiyu.log') || 'logs/mybigfeiyu.log')
    : null;

  const gpuRemoteDir = (str(env, 'GPU_REMOTE_DIR', '~/mybigfeiyu-gpu') || '~/mybigfeiyu-gpu').replace(/\/+$/, '');
  const gpuRemotePythonDefault =
    str(env, 'GPU_REMOTE_PYTHON', '') || `${gpuRemoteDir}/venv/bin/python`;
  const gpuRemoteWorkerDefault =
    str(env, 'GPU_REMOTE_WORKER_SCRIPT', '') || `${gpuRemoteDir}/scripts/image/generate.py`;
  const gpuRemoteModelDefault =
    str(env, 'GPU_REMOTE_MODEL_DIR', '') || `${gpuRemoteDir}/models/noobai-xl-vpred`;
  const gpuNodes = [];
  if (bool(env, 'GPU_LOCAL_ENABLED', true)) {
    gpuNodes.push({
      id: 'local',
      label: str(env, 'GPU_LOCAL_LABEL', '本地 GPU') || '本地 GPU',
      transport: 'local',
      priority: 0,
      capabilities: ['image', 'voice'],
    });
  }
  for (const spec of [
    { id: 'server1', prefix: 'GPU_SERVER1', priority: 1, defaultLabel: '服务器 1 GPU' },
    { id: 'server2', prefix: 'GPU_SERVER2', priority: 2, defaultLabel: '服务器 2 GPU' },
  ]) {
    const host = str(env, `${spec.prefix}_HOST`, '').trim();
    if (!host || !bool(env, `${spec.prefix}_ENABLED`, true)) continue;
    gpuNodes.push({
      id: spec.id,
      label: str(env, `${spec.prefix}_LABEL`, spec.defaultLabel) || spec.defaultLabel,
      transport: 'ssh',
      host,
      port: int(env, `${spec.prefix}_PORT`, 22, { min: 1, max: 65535 }),
      priority: spec.priority,
      capabilities: ['image'],
      pythonPath: str(env, `${spec.prefix}_PYTHON`, gpuRemotePythonDefault) || gpuRemotePythonDefault,
      workerScript:
        str(env, `${spec.prefix}_WORKER_SCRIPT`, gpuRemoteWorkerDefault) || gpuRemoteWorkerDefault,
      modelDir: str(env, `${spec.prefix}_MODEL_DIR`, gpuRemoteModelDefault) || gpuRemoteModelDefault,
    });
  }

  const config = {
    rootDir,
    warnings,
    qq: {
      appId: str(env, 'QQ_APP_ID', ''),
      appSecret: str(env, 'QQ_APP_SECRET', ''),
      apiBaseUrl: str(env, 'QQ_API_BASE_URL', 'https://api.bot.qq.com') || 'https://api.bot.qq.com',
      tokenBaseUrl: str(env, 'QQ_TOKEN_BASE_URL', 'https://api.bot.qq.com') || 'https://api.bot.qq.com',
      transport,
      webhook: {
        port: int(env, 'QQ_WEBHOOK_PORT', 8080, { min: 1, max: 65535 }),
        path: str(env, 'QQ_WEBHOOK_PATH', '/qq/webhook') || '/qq/webhook',
      },
      ownerOpenIds: list(env, 'OWNER_OPENID'),
      c2cMode: str(env, 'QQ_C2C_MODE', 'allowlist').toLowerCase() === 'open' ? 'open' : 'allowlist',
      c2cAllowlist: list(env, 'QQ_C2C_ALLOWLIST'),
      groupMode: str(env, 'QQ_GROUP_MODE', 'allowlist').toLowerCase() === 'open' ? 'open' : 'allowlist',
      groupAllowlist: list(env, 'QQ_GROUP_ALLOWLIST'),
      groupAliases: list(env, 'QQ_GROUP_ALIASES', '大肥鱼,肥鱼'),
      chimeMode,
      chimeProbability: float(env, 'QQ_GROUP_CHIME_PROBABILITY', 0.12, { min: 0, max: 1 }),
      chimeCooldownSec: int(env, 'QQ_GROUP_CHIME_COOLDOWN_SEC', 30, { min: 0, max: 86400 }),
      chimeMaxPerHour,
      chimeMaxPer6Hours,
      chimeMaxPer24Hours,
      chimeMinChars: int(env, 'QQ_GROUP_CHIME_MIN_CHARS', 2, { min: 0, max: 1000 }),
      chimeJudgeIntervalSec: int(env, 'QQ_GROUP_CHIME_JUDGE_INTERVAL_SEC', 8, { min: 0, max: 3600 }),
      replyChunkLimit: int(env, 'REPLY_CHUNK_LIMIT', 1800, { min: 200, max: 4500 }),
      replyMaxChunks: int(env, 'REPLY_MAX_CHUNKS', 4, { min: 1, max: 12 }),
      typingIndicator: bool(env, 'QQ_TYPING_INDICATOR', true),
    },
    llm: {
      provider,
      apiKey: str(env, 'OPENCODE_API_KEY', ''),
      baseUrl,
      model,
      authHeader,
      authScheme,
      extraHeaders,
      sessionHeader,
      judgeModel: str(env, 'OPENCODE_JUDGE_MODEL', ''),
      summaryModel: str(env, 'OPENCODE_SUMMARY_MODEL', ''),
      temperature: float(env, 'OPENCODE_TEMPERATURE', 0.8, { min: 0, max: 2 }),
      maxTokens: int(env, 'OPENCODE_MAX_TOKENS', 1024, { min: 16, max: 32768 }),
      timeoutMs: int(env, 'OPENCODE_TIMEOUT_MS', 60000, { min: 1000, max: 600000 }),
      maxRetries: int(env, 'OPENCODE_MAX_RETRIES', 2, { min: 0, max: 10 }),
      extraBody,
    },
    personaFile: path.resolve(rootDir, str(env, 'PERSONA_FILE', 'bot/persona/dafeiyu.md') || 'bot/persona/dafeiyu.md'),
    dataDir,
    logFile,
    logLevel,
    logContent: bool(env, 'LOG_CONTENT', false),
    historyMaxMessages,
    historyKeepRecent,
    summaryEnabled: bool(env, 'SUMMARY_ENABLED', true),
    summaryMaxChars: int(env, 'SUMMARY_MAX_CHARS', 1200, { min: 100, max: 8000 }),
    messageMaxChars: int(env, 'MESSAGE_MAX_CHARS', 4000, { min: 200, max: 20000 }),
    chatArchiveEnabled: bool(env, 'CHAT_ARCHIVE_ENABLED', true),
    chatArchiveDir: path.resolve(
      rootDir,
      str(env, 'CHAT_ARCHIVE_DIR', path.join(str(env, 'DATA_DIR', 'data') || 'data', 'chatlogs')) ||
        'data/chatlogs',
    ),
    memoryAnalysisEnabled: bool(env, 'MEMORY_ANALYSIS_ENABLED', true),
    memoryAnalysisIntervalMinutes: int(env, 'MEMORY_ANALYSIS_INTERVAL_MINUTES', 60, { min: 1, max: 1440 }),
    memoryAnalysisMinMessages: int(env, 'MEMORY_ANALYSIS_MIN_MESSAGES', 2, { min: 1, max: 1000 }),
    selfImprovementEnabled: bool(env, 'SELF_IMPROVEMENT_ENABLED', true),
    lessonsMaxItems: int(env, 'LESSONS_MAX_ITEMS', 8, { min: 1, max: 50 }),
    lessonsMaxChars: int(env, 'LESSONS_MAX_CHARS', 80, { min: 10, max: 500 }),
    speechStyleMaxChars: int(env, 'SPEECH_STYLE_MAX_CHARS', 600, { min: 100, max: 3000 }),
    webSearch: {
      enabled: bool(env, 'WEB_SEARCH_ENABLED', true),
      endpoint: str(
        env,
        'WEB_SEARCH_ENDPOINT',
        'https://opencode.ai/console/api/websearch',
      ),
      apiKey:
        str(env, 'WEB_SEARCH_API_KEY', '') ||
        (provider === 'opencode' ? str(env, 'OPENCODE_API_KEY', '') : ''),
      timeoutMs: int(env, 'WEB_SEARCH_TIMEOUT_MS', 15000, { min: 1000, max: 60000 }),
      cacheTtlMs: int(env, 'WEB_SEARCH_CACHE_TTL_MS', 300000, { min: 0, max: 3600000 }),
      maxResults: int(env, 'WEB_SEARCH_MAX_RESULTS', 5, { min: 1, max: 8 }),
      maxSnippetChars: int(env, 'WEB_SEARCH_SNIPPET_CHARS', 800, { min: 100, max: 4000 }),
      maxCalls: int(env, 'WEB_SEARCH_MAX_CALLS', 4, { min: 1, max: 10 }),
      maxRounds: int(env, 'WEB_SEARCH_MAX_ROUNDS', 4, { min: 2, max: 10 }),
      maxTokens: int(env, 'WEB_SEARCH_MAX_TOKENS', 4096, { min: 512, max: 32768 }),
      llmTimeoutMs: int(env, 'WEB_SEARCH_LLM_TIMEOUT_MS', 90000, { min: 5000, max: 600000 }),
    },
    stickerEnabled: bool(env, 'STICKER_ENABLED', true),
    stickerDir: path.resolve(
      rootDir,
      str(env, 'STICKER_DIR', 'bot/assets/stickers') || 'bot/assets/stickers',
    ),
    stickerMaxRecent: int(env, 'STICKER_MAX_RECENT', 8, { min: 0, max: 50 }),
    voice: {
      enabled: bool(env, 'VOICE_ENABLED', true),
      dir: voiceDir,
      modelPath: path.resolve(
        rootDir,
        str(env, 'VOICE_MODEL_PATH', path.join('bot/assets/voice/models/feiyu', 'FeiyuVoice-RVC-v2.pth')),
      ),
      indexPath: path.resolve(
        rootDir,
        str(env, 'VOICE_INDEX_PATH', path.join('bot/assets/voice/models/feiyu', 'FeiyuVoice-RVC-v1.index')),
      ),
      modelsDir: path.resolve(
        rootDir,
        str(env, 'VOICE_MODELS_DIR', 'bot/assets/voice/models') || 'bot/assets/voice/models',
      ),
      sovitsRoot: path.resolve(
        rootDir,
        str(env, 'VOICE_SOVITS_DIR', 'runtime/voice-sovits/so-vits-svc-4.1-Stable') ||
          'runtime/voice-sovits/so-vits-svc-4.1-Stable',
      ),
      defaultVoice: str(env, 'VOICE_DEFAULT_VOICE', 'hanser') || 'hanser',
      pythonPath: voicePython,
      workerScript: path.resolve(rootDir, str(env, 'VOICE_WORKER_SCRIPT', 'scripts/voice/sing_worker.py')),
      dataDir: path.resolve(
        rootDir,
        str(env, 'VOICE_DATA_DIR', path.join(str(env, 'DATA_DIR', 'data') || 'data', 'voice')),
      ),
      device: str(env, 'VOICE_DEVICE', 'cuda:0') || 'cuda:0',
      maxSeconds: int(env, 'VOICE_MAX_SECONDS', 45, { min: 10, max: 60 }),
      timeoutMs: int(env, 'VOICE_TIMEOUT_MS', 240000, { min: 15000, max: 600000 }),
      fullTimeoutMs: int(env, 'VOICE_FULL_TIMEOUT_MS', 420000, { min: 30000, max: 1200000 }),
      ffmpegPath: str(env, 'VOICE_FFMPEG', 'ffmpeg') || 'ffmpeg',
    },
    tts: {
      enabled: bool(env, 'TTS_ENABLED', true),
      remoteHosts: list(env, 'TTS_REMOTE_HOSTS'),
      pythonPath: str(env, 'TTS_PYTHON', '~/mybigfeiyu-gpu/tts-venv/bin/python') || '~/mybigfeiyu-gpu/tts-venv/bin/python',
      workerScript:
        str(env, 'TTS_WORKER_SCRIPT', '~/mybigfeiyu-gpu/scripts/tts/qwen_tts_worker.py') ||
        '~/mybigfeiyu-gpu/scripts/tts/qwen_tts_worker.py',
      modelDir:
        str(env, 'TTS_MODEL_DIR', '~/mybigfeiyu-gpu/models/Qwen3-TTS-12Hz-1.7B-Base') ||
        '~/mybigfeiyu-gpu/models/Qwen3-TTS-12Hz-1.7B-Base',
      refsDir:
        str(env, 'TTS_REFS_DIR', '~/mybigfeiyu-gpu/tts/feiyuniang/refs') ||
        '~/mybigfeiyu-gpu/tts/feiyuniang/refs',
      dafeiyuRefsDir:
        str(env, 'TTS_DAFEIYU_REFS_DIR', '~/mybigfeiyu-gpu/tts/dafeiyu/refs') ||
        '~/mybigfeiyu-gpu/tts/dafeiyu/refs',
      device: str(env, 'TTS_DEVICE', 'cpu') || 'cpu',
      dtype: str(env, 'TTS_DTYPE', 'float16') || 'float16',
      style: str(env, 'TTS_STYLE', '清晰') || '清晰',
      threads: int(env, 'TTS_THREADS', 8, { min: 1, max: 64 }),
      timeoutMs: int(env, 'TTS_TIMEOUT_MS', 180000, { min: 10000, max: 600000 }),
      startupTimeoutMs: int(env, 'TTS_STARTUP_TIMEOUT_MS', 180000, { min: 10000, max: 600000 }),
      maxChars: int(env, 'TTS_MAX_CHARS', 200, { min: 1, max: 500 }),
      cacheDir: path.resolve(dataDir, 'tts', 'cache'),
      workDir: path.resolve(dataDir, 'tts', 'work'),
      stateFile: path.resolve(dataDir, 'tts', 'state.json'),
      ffmpegPath: str(env, 'TTS_FFMPEG', str(env, 'VOICE_FFMPEG', 'ffmpeg') || 'ffmpeg') || 'ffmpeg',
      defaultVoiceId: str(env, 'TTS_DEFAULT_VOICE', 'feiyuniang') || 'feiyuniang',
      replyEnabled: bool(env, 'TTS_REPLY_ENABLED', true),
      replyProbability: float(env, 'TTS_REPLY_PROBABILITY', 0.15, { min: 0, max: 1 }),
      replyMinChars: int(env, 'TTS_REPLY_MIN_CHARS', 2, { min: 1, max: 200 }),
      replyMaxChars: int(env, 'TTS_REPLY_MAX_CHARS', 80, { min: 4, max: 500 }),
      replyCooldownSec: int(env, 'TTS_REPLY_COOLDOWN_SEC', 60, { min: 0, max: 3600 }),
    },
    vision: {
      enabled: bool(env, 'VISION_ENABLED', true),
      model: str(env, 'OPENCODE_VISION_MODEL', '') || str(env, 'VISION_MODEL', ''),
      maxContextImages: int(env, 'VISION_MAX_CONTEXT_IMAGES', 4, { min: 0, max: 16 }),
      maxImageBytes: int(env, 'VISION_MAX_IMAGE_BYTES', 10 * 1024 * 1024, {
        min: 64 * 1024,
        max: 50 * 1024 * 1024,
      }),
      maxDimension: int(env, 'VISION_MAX_DIMENSION', 1280, { min: 256, max: 4096 }),
      downloadTimeoutMs: int(env, 'VISION_DOWNLOAD_TIMEOUT_MS', 15000, { min: 1000, max: 120000 }),
      cacheMaxAgeDays: int(env, 'VISION_CACHE_MAX_AGE_DAYS', 7, { min: 1, max: 365 }),
      cacheMaxFiles: int(env, 'VISION_CACHE_MAX_FILES', 300, { min: 10, max: 5000 }),
      cacheDir: path.resolve(dataDir, 'media', 'images'),
    },
    image: {
      enabled: bool(env, 'IMAGE_ENABLED', true),
      preset: imagePreset.id,
      modelDir: path.resolve(
        rootDir,
        str(env, 'IMAGE_MODEL_DIR', '') || path.join('runtime', 'image-models', imagePreset.modelDirName),
      ),
      pythonPath: path.resolve(rootDir, imagePythonRel),
      workerScript: path.resolve(
        rootDir,
        str(env, 'IMAGE_WORKER_SCRIPT', 'scripts/image/generate.py') || 'scripts/image/generate.py',
      ),
      outDir: path.resolve(dataDir, 'image-gen'),
      width: int(env, 'IMAGE_WIDTH', imagePreset.width, { min: 512, max: 1536 }),
      height: int(env, 'IMAGE_HEIGHT', imagePreset.height, { min: 512, max: 1536 }),
      steps: int(env, 'IMAGE_STEPS', imagePreset.steps, { min: 8, max: 80 }),
      cfgScale: float(env, 'IMAGE_CFG_SCALE', imagePreset.cfgScale, { min: 1, max: 15 }),
      timeoutMs: int(env, 'IMAGE_TIMEOUT_MS', 1800000, { min: 60000, max: 7200000 }),
      maxQueue: int(env, 'IMAGE_MAX_QUEUE', 8, { min: 1, max: 50 }),
      cooldownSec: int(env, 'IMAGE_COOLDOWN_SEC', 15, { min: 0, max: 3600 }),
      gpuMode: imageGpuMode,
      useLlmPrompt: bool(env, 'IMAGE_LLM_PROMPT', true),
      keepDays: int(env, 'IMAGE_KEEP_DAYS', 7, { min: 1, max: 30 }),
      keepFiles: int(env, 'IMAGE_KEEP_FILES', 200, { min: 10, max: 2000 }),
      seed: int(env, 'IMAGE_SEED', -1, { min: -1, max: 2147483647 }),
    },
    gpu: {
      schedulerEnabled: bool(env, 'GPU_SCHEDULER_ENABLED', true),
      idleUtilPct: int(env, 'GPU_IDLE_UTIL_PCT', 15, { min: 0, max: 100 }),
      requireIdle: bool(env, 'GPU_REQUIRE_IDLE', false),
      probeIntervalMs: int(env, 'GPU_PROBE_INTERVAL_MS', 5000, { min: 500, max: 60000 }),
      probeCacheMs: int(env, 'GPU_PROBE_CACHE_MS', 2000, { min: 0, max: 30000 }),
      probeTimeoutMs: int(env, 'GPU_PROBE_TIMEOUT_MS', 8000, { min: 1000, max: 30000 }),
      sshCommand: str(env, 'GPU_SSH_COMMAND', 'ssh') || 'ssh',
      minFreeMb: {
        image: int(env, 'GPU_IMAGE_MIN_FREE_MB', 2500, { min: 0, max: 100000 }),
        // RVC + HTDemucs 约需 1.3GB 以上额外显存；低于阈值时排队等待，避免显存过紧时硬跑
        voice: int(env, 'GPU_VOICE_MIN_FREE_MB', 3000, { min: 0, max: 100000 }),
      },
      nodes: gpuNodes,
    },
  };

  return config;
}

export function validateLlmConfig(config) {
  const missing = [];
  if (isPlaceholder(config.llm.apiKey)) missing.push('OPENCODE_API_KEY');
  if (isPlaceholder(config.llm.baseUrl)) missing.push('OPENCODE_BASE_URL');
  if (isPlaceholder(config.llm.model)) missing.push('OPENCODE_MODEL');
  return missing;
}

export function validateQqConfig(config) {
  const missing = [];
  if (isPlaceholder(config.qq.appId)) missing.push('QQ_APP_ID');
  if (isPlaceholder(config.qq.appSecret)) missing.push('QQ_APP_SECRET');
  return missing;
}
