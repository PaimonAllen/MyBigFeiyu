import fs from 'node:fs';
import path from 'node:path';

/**
 * 内置唱歌音色说明：
 * - feiyu：原来的 FeiyuVoice-RVC v2 大肥鱼声线（默认兼容音色）；
 * - hanser：hanser 声线（RVC v2，第三方粉丝二创模型，仅个人本地非商用）。
 * 其它音色只要放到 modelsDir/<音色id>/ 下，其中放一个 .pth（可选同名 .index），
 * 就会被自动发现为可切换音色。
 */
export const VOICE_PROFILE_PRESETS = Object.freeze({
  feiyu: Object.freeze({
    name: '大肥鱼',
    label: '大肥鱼声线',
    description: 'FeiyuVoice-RVC v2 大肥鱼声线',
    aliases: ['大肥鱼', '肥鱼', '鱼鱼', 'feiyu', 'dafeiyu', 'feiyuvoice'],
    order: 0,
  }),
  hanser: Object.freeze({
    name: 'hanser',
    label: 'hanser 声线',
    description: 'hanser RVC v2 声线（粉丝二创，个人非商用）',
    aliases: ['hanser', '憨色', 'hanser音色', 'hanser声线', 'hanser版'],
    order: 1,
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

function makeProfile({ id, name, label, description, aliases, modelPath, indexPath, builtin = false, order = 99 }) {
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
        }),
      );
    }
  }

  return [...profiles.values()].sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.id.localeCompare(b.id, 'en');
  });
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
