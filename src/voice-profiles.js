import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_RVC_PARAMS = Object.freeze({
  f0Method: 'rmvpe',
  indexRate: 0.3,
  filterRadius: 3,
  rmsMixRate: 1.0,
  protect: 0.33,
  f0UpKey: 0,
});

export const DEFAULT_SOVITS_PARAMS = Object.freeze({
  f0Predictor: 'rmvpe',
  clusterInferRatio: 0.3,
  noiceScale: 0.4,
  f0UpKey: 0,
  autoPredictF0: false,
  padSeconds: 0.5,
  sliceDb: -40,
  clipSeconds: 20,
});

const RVC_F0_METHODS = new Set(['rmvpe', 'crepe', 'harvest', 'pm']);
const SOVITS_F0_PREDICTORS = new Set(['rmvpe', 'fcpe', 'crepe', 'harvest', 'pm', 'dio']);

function clampNumber(value, min, max, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

/** 合并/校验 RVC 推理参数（profile 预设 / 目录内 voice.json 覆盖），范围不合法时回退默认 */
export function normalizeRvcParams(raw = {}, base = DEFAULT_RVC_PARAMS) {
  const merged = { ...DEFAULT_RVC_PARAMS, ...(base || {}), ...(raw && typeof raw === 'object' ? raw : {}) };
  const f0Method = String(merged.f0Method || '').trim().toLowerCase();
  return {
    f0Method: RVC_F0_METHODS.has(f0Method) ? f0Method : base.f0Method || DEFAULT_RVC_PARAMS.f0Method,
    indexRate: clampNumber(merged.indexRate, 0, 1, base.indexRate ?? DEFAULT_RVC_PARAMS.indexRate),
    filterRadius: Math.round(clampNumber(merged.filterRadius, 0, 15, base.filterRadius ?? DEFAULT_RVC_PARAMS.filterRadius)),
    rmsMixRate: clampNumber(merged.rmsMixRate, 0, 1, base.rmsMixRate ?? DEFAULT_RVC_PARAMS.rmsMixRate),
    protect: clampNumber(merged.protect, 0, 0.5, base.protect ?? DEFAULT_RVC_PARAMS.protect),
    f0UpKey: Math.round(clampNumber(merged.f0UpKey, -24, 24, base.f0UpKey ?? DEFAULT_RVC_PARAMS.f0UpKey)),
  };
}

/** 合并/校验 So-VITS-SVC 4.1 推理参数（profile 预设 / 目录内 voice.json 的 sovits 覆盖） */
export function normalizeSovitsParams(raw = {}, base = DEFAULT_SOVITS_PARAMS) {
  const merged = {
    ...DEFAULT_SOVITS_PARAMS,
    ...(base && typeof base === 'object' ? base : {}),
    ...(raw && typeof raw === 'object' ? raw : {}),
  };
  const f0Raw = String(merged.f0Predictor ?? merged.f0Method ?? '').trim().toLowerCase();
  return {
    f0Predictor: SOVITS_F0_PREDICTORS.has(f0Raw)
      ? f0Raw
      : base?.f0Predictor || DEFAULT_SOVITS_PARAMS.f0Predictor,
    clusterInferRatio: clampNumber(
      merged.clusterInferRatio,
      0,
      1,
      base?.clusterInferRatio ?? DEFAULT_SOVITS_PARAMS.clusterInferRatio,
    ),
    noiceScale: clampNumber(merged.noiceScale, 0, 1, base?.noiceScale ?? DEFAULT_SOVITS_PARAMS.noiceScale),
    f0UpKey: Math.round(clampNumber(merged.f0UpKey, -24, 24, base?.f0UpKey ?? DEFAULT_SOVITS_PARAMS.f0UpKey)),
    autoPredictF0: Boolean(merged.autoPredictF0),
    padSeconds: clampNumber(merged.padSeconds, 0, 2, base?.padSeconds ?? DEFAULT_SOVITS_PARAMS.padSeconds),
    sliceDb: clampNumber(merged.sliceDb, -60, -20, base?.sliceDb ?? DEFAULT_SOVITS_PARAMS.sliceDb),
    clipSeconds: Math.round(clampNumber(merged.clipSeconds, 0, 120, base?.clipSeconds ?? DEFAULT_SOVITS_PARAMS.clipSeconds)),
  };
}

/**
 * 内置唱歌音色说明：
 * - feiyu：原来的 FeiyuVoice-RVC v2 大肥鱼声线（默认兼容音色）；
 * - hanser：hanser 声线（RVC v2，第三方粉丝二创模型，仅个人本地非商用）。
 *   hanser 模型训练素材为偏高音的游戏角色语音，低音区用 rmvpe+高 index_rate 容易发闷/不稳；
 *   改为 crepe 基频提取 + 较低 indexRate（0.1）可明显改善低音区周期性与音准，同时保留 hanser 音色。
 * - yousa：泠鸢yousa 声线（So-VITS-SVC 4.1，第三方粉丝二创歌声转换模型，仅个人本地非商用）。
 *   与 RVC 不同，目录内需有 config.json（可无索引，使用目录内 kmeans*.pt 聚类检索增强音色相似度）。
 * 其它音色只要放到 modelsDir/<音色id>/ 下，其中放一个 .pth（可选同名 .index），
 * 就会被自动发现为可切换音色；目录内可选放 voice.json 覆盖 RVC/So-VITS 参数（如 {"rvc":{"indexRate":0.1}} 或 {"sovits":{"clusterInferRatio":0.5}}）。
 */
export const VOICE_PROFILE_PRESETS = Object.freeze({
  feiyu: Object.freeze({
    name: '大肥鱼',
    label: '大肥鱼声线',
    description: 'FeiyuVoice-RVC v2 大肥鱼声线',
    aliases: ['大肥鱼', '肥鱼', '鱼鱼', 'feiyu', 'dafeiyu', 'feiyuvoice'],
    order: 0,
    rvc: Object.freeze({ ...DEFAULT_RVC_PARAMS }),
  }),
  hanser: Object.freeze({
    name: 'hanser',
    label: 'hanser 声线',
    description: 'hanser RVC v2 声线（粉丝二创，个人非商用）',
    aliases: ['hanser', '憨色', 'hanser音色', 'hanser声线', 'hanser版'],
    order: 1,
    rvc: Object.freeze({
      ...DEFAULT_RVC_PARAMS,
      f0Method: 'crepe',
      indexRate: 0.1,
    }),
  }),
  yousa: Object.freeze({
    name: '泠鸢yousa',
    label: '泠鸢yousa 声线',
    description: '泠鸢yousa So-VITS-SVC 4.1 声线（粉丝二创，个人非商用）',
    aliases: [
      'yousa',
      '泠鸢',
      '泠鸢yousa',
      '泠鸢yousa声线',
      '冷鸟',
      '冷鸢',
      '阿鸢',
      '鸢宝',
      '鸢大头',
      'lingyuan',
      'lingyuan yousa',
    ],
    order: 2,
    backend: 'sovits',
    sovits: Object.freeze({ ...DEFAULT_SOVITS_PARAMS }),
  }),
});

export function normalizeVoiceId(value) {
  return String(value ?? '')
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .toLowerCase();
}

function toDisplayString(value) {
  return String(value ?? '')
    .trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '');
}

function listFiles(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b, 'en'));
  } catch {
    return [];
  }
}

function pickModelFile(files, id) {
  const candidates = files.filter((name) => /\.pth$/i.test(name));
  if (candidates.length === 0) return null;
  const exact = candidates.find((name) => normalizeVoiceId(path.basename(name, path.extname(name))) === id);
  if (exact) return exact;
  const fuzzy = candidates.find((name) => normalizeVoiceId(name).includes(id));
  return fuzzy || candidates[0];
}

function pickIndexFile(files, id, modelStem) {
  const candidates = files.filter((name) => /\.index$/i.test(name));
  if (candidates.length === 0) return null;
  const modelKey = normalizeVoiceId(modelStem);
  const exact = candidates.find((name) => normalizeVoiceId(path.basename(name, path.extname(name))) === id);
  if (exact) return exact;
  const related = candidates.find((name) => {
    const key = normalizeVoiceId(name);
    return (modelKey.length >= 4 && key.includes(modelKey)) || (id.length >= 2 && key.includes(id));
  });
  return related || candidates[0];
}

/** So-VITS-SVC 4.1 聚类模型：优先 kmeans*.pt / kmeans*.pkl，其次 kmeans 关键字文件 */
function pickSovitsClusterFile(files) {
  const candidates = files.filter((name) => /^kmeans.*\.(?:pt|pkl)$/i.test(name) || /kmeans/i.test(name));
  if (candidates.length === 0) return null;
  const pt = candidates.find((name) => /\.pt$/i.test(name) && /^kmeans/i.test(name));
  return pt || candidates[0];
}

function readVoiceJsonOverrides(profileDir) {
  try {
    const file = path.join(profileDir, 'voice.json');
    if (!fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function makeProfile({
  id,
  name,
  label,
  description,
  aliases,
  modelPath,
  indexPath,
  configPath = '',
  clusterPath = '',
  builtin = false,
  order = 99,
  rvc = null,
  backend = 'rvc',
  sovits = null,
}) {
  const preset = VOICE_PROFILE_PRESETS[id];
  const presetRvc = preset?.rvc || DEFAULT_RVC_PARAMS;
  const presetSovits = preset?.sovits || DEFAULT_SOVITS_PARAMS;
  const effectiveBackend = backend || preset?.backend || 'rvc';
  return {
    id,
    name,
    label,
    description,
    aliases: [...new Set((aliases || []).filter(Boolean))],
    modelPath,
    indexPath: indexPath || '',
    configPath: configPath || '',
    clusterPath: clusterPath || '',
    modelFile: path.basename(modelPath),
    indexFile: indexPath ? path.basename(indexPath) : '',
    configFile: configPath ? path.basename(configPath) : '',
    clusterFile: clusterPath ? path.basename(clusterPath) : '',
    hasIndex: Boolean(indexPath),
    backend: effectiveBackend,
    rvc: normalizeRvcParams(rvc, presetRvc),
    sovits: normalizeSovitsParams(sovits, presetSovits),
    builtin,
    order,
  };
}

/**
 * 扫描可用唱歌音色（同步、纯文件检查）：
 * - 兼容旧配置：VOICE_MODEL_PATH / VOICE_INDEX_PATH 作为 feiyu 音色；
 * - modelsDir 下的子目录（如 models/hanser）自动注册为可切换音色；
 * - 仅返回模型文件真实存在的音色。
 */
export function discoverVoiceProfiles({ modelsDir, legacyModelPath, legacyIndexPath } = {}) {
  const profiles = new Map();

  if (legacyModelPath && fs.existsSync(legacyModelPath)) {
    const preset = VOICE_PROFILE_PRESETS.feiyu;
    const indexOk = legacyIndexPath && fs.existsSync(legacyIndexPath);
    profiles.set(
      'feiyu',
      makeProfile({
        id: 'feiyu',
        name: preset.name,
        label: preset.label,
        description: preset.description,
        aliases: preset.aliases,
        modelPath: path.resolve(legacyModelPath),
        indexPath: indexOk ? path.resolve(legacyIndexPath) : '',
        builtin: true,
        order: preset.order,
      }),
    );
  }

  if (modelsDir && fs.existsSync(modelsDir)) {
    let entries = [];
    try {
      entries = fs.readdirSync(modelsDir, { withFileTypes: true });
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const dirName = toDisplayString(entry.name);
      const id = normalizeVoiceId(dirName);
      if (!id) continue;
      const existing = profiles.get(id);
      if (existing) continue;
      const profileDir = path.join(modelsDir, entry.name);
      const files = listFiles(profileDir);
      const modelFile = pickModelFile(files, id);
      if (!modelFile) continue;
      const modelPath = path.join(profileDir, modelFile);
      if (!fs.existsSync(modelPath)) continue;
      const modelStem = path.basename(modelFile, path.extname(modelFile));
      const configFile = files.find((name) => /^config\.json$/i.test(name)) || null;
      const isSovits = Boolean(configFile);
      const indexFile = isSovits ? null : pickIndexFile(files, id, modelStem);
      const clusterFile = isSovits ? pickSovitsClusterFile(files) : null;
      const indexPath = indexFile ? path.join(profileDir, indexFile) : '';
      const configPath = configFile ? path.join(profileDir, configFile) : '';
      const clusterPath = clusterFile ? path.join(profileDir, clusterFile) : '';
      const preset = VOICE_PROFILE_PRESETS[id];
      const aliases = preset ? [id, dirName, ...preset.aliases] : [id, dirName];
      const override = readVoiceJsonOverrides(profileDir);
      profiles.set(
        id,
        makeProfile({
          id,
          name: preset?.name || dirName,
          label: preset?.label || `${dirName} 声线`,
          description: preset?.description || (isSovits ? `自定义 So-VITS 音色（${dirName}）` : `自定义 RVC 音色（${dirName}）`),
          aliases,
          modelPath: path.resolve(modelPath),
          indexPath: indexPath && fs.existsSync(indexPath) ? path.resolve(indexPath) : '',
          configPath: configPath && fs.existsSync(configPath) ? path.resolve(configPath) : '',
          clusterPath: clusterPath && fs.existsSync(clusterPath) ? path.resolve(clusterPath) : '',
          builtin: Boolean(preset),
          order: preset?.order ?? 50,
          backend: isSovits ? 'sovits' : 'rvc',
          rvc: override.rvc || null,
          sovits: override.sovits || null,
        }),
      );
    }
  }

  return [...profiles.values()].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.id.localeCompare(b.id, 'en');
  });
}

/** 音色+推理参数指纹：用于缓存键，voice.json 调参后自动失效旧缓存 */
export function voiceProfileCacheKey(profile) {
  const backend = profile?.backend === 'sovits' ? 'sovits' : 'rvc';
  if (backend === 'sovits') {
    const s = profile?.sovits || {};
    const f0Predictor = String(s.f0Predictor || 'rmvpe').toLowerCase();
    return `${profile?.id || 'yousa'}@sovits:${f0Predictor},${s.clusterInferRatio ?? DEFAULT_SOVITS_PARAMS.clusterInferRatio},${s.noiceScale ?? DEFAULT_SOVITS_PARAMS.noiceScale},${s.f0UpKey ?? 0},${s.autoPredictF0 ? 1 : 0},${s.padSeconds ?? DEFAULT_SOVITS_PARAMS.padSeconds},${s.sliceDb ?? DEFAULT_SOVITS_PARAMS.sliceDb},${s.clipSeconds ?? DEFAULT_SOVITS_PARAMS.clipSeconds}`;
  }
  const rvc = profile?.rvc || {};
  const f0Method = String(rvc.f0Method || 'rmvpe').toLowerCase();
  return `${profile?.id || 'feiyu'}@${f0Method},${rvc.indexRate ?? 0.3},${rvc.filterRadius ?? 3},${rvc.rmsMixRate ?? 1},${rvc.protect ?? 0.33},${rvc.f0UpKey ?? 0}`;
}

/** 按音色 id / 显示名 / 别名匹配音色（支持简短包含匹配） */
export function matchVoiceProfile(profiles, query) {
  const q = normalizeVoiceId(query);
  if (!q || !Array.isArray(profiles)) return null;
  const keysOf = (profile) =>
    [...new Set([profile.id, profile.name, profile.label, ...(profile.aliases || [])])]
      .map(normalizeVoiceId)
      .filter(Boolean);
  for (const profile of profiles) {
    if (keysOf(profile).includes(q)) return profile;
  }
  if (q.length >= 2) {
    for (const profile of profiles) {
      if (keysOf(profile).some((key) => key.includes(q) || q.includes(key))) return profile;
    }
  }
  return null;
}
