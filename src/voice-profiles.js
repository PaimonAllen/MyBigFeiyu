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

const RVC_F0_METHODS = new Set(['rmvpe', 'crepe', 'harvest', 'pm']);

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

/**
 * 内置唱歌音色说明：
 * - feiyu：原来的 FeiyuVoice-RVC v2 大肥鱼声线（默认兼容音色）；
 * - hanser：hanser 声线（RVC v2，第三方粉丝二创模型，仅个人本地非商用）。
 *   hanser 模型训练素材为偏高音的游戏角色语音，低音区用 rmvpe+高 index_rate 容易发闷/不稳；
 *   改为 crepe 基频提取 + 较低 indexRate（0.1）可明显改善低音区周期性与音准，同时保留 hanser 音色。
 * 其它音色只要放到 modelsDir/<音色id>/ 下，其中放一个 .pth（可选同名 .index），
 * 就会被自动发现为可切换音色；目录内可选放 voice.json 覆盖 RVC 参数（如 {"rvc":{"indexRate":0.1}}）。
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

function makeProfile({ id, name, label, description, aliases, modelPath, indexPath, builtin = false, order = 99, rvc = null }) {
  const presetRvc = VOICE_PROFILE_PRESETS[id]?.rvc || DEFAULT_RVC_PARAMS;
  return {
    id,
    name,
    label,
    description,
    aliases: [...new Set((aliases || []).filter(Boolean))],
    modelPath,
    indexPath: indexPath || '',
    modelFile: path.basename(modelPath),
    indexFile: indexPath ? path.basename(indexPath) : '',
    hasIndex: Boolean(indexPath),
    rvc: normalizeRvcParams(rvc, presetRvc),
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
      const indexFile = pickIndexFile(files, id, modelStem);
      const indexPath = indexFile ? path.join(profileDir, indexFile) : '';
      const preset = VOICE_PROFILE_PRESETS[id];
      const aliases = preset ? [id, dirName, ...preset.aliases] : [id, dirName];
      const override = readVoiceJsonOverrides(profileDir);
      profiles.set(
        id,
        makeProfile({
          id,
          name: preset?.name || dirName,
          label: preset?.label || `${dirName} 声线`,
          description: preset?.description || `自定义 RVC 音色（${dirName}）`,
          aliases,
          modelPath: path.resolve(modelPath),
          indexPath: indexPath && fs.existsSync(indexPath) ? path.resolve(indexPath) : '',
          builtin: Boolean(preset),
          order: preset?.order ?? 50,
          rvc: override.rvc || null,
        }),
      );
    }
  }

  return [...profiles.values()].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.id.localeCompare(b.id, 'en');
  });
}

/** 音色+RVC 参数指纹：用于缓存键，voice.json 调参后自动失效旧缓存 */
export function voiceProfileCacheKey(profile) {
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
