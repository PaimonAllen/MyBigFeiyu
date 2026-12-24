import fs from 'node:fs';
import path from 'node:path';

function splitAliases(raw) {
  return String(raw ?? '')
    .split(/[,，、|/]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parsePersonaDocument(text) {
  const raw = String(text ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
  const lines = raw.split('\n');
  let meta = {};
  let bodyLines = lines;
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
    if (end !== -1) {
      meta = {};
      for (const line of lines.slice(1, end)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const colon = trimmed.indexOf(':');
        if (colon <= 0) continue;
        const key = trimmed.slice(0, colon).trim();
        let value = trimmed.slice(colon + 1).trim();
        if (
          value.length >= 2 &&
          ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
        ) {
          value = value.slice(1, -1);
        }
        meta[key] = value;
      }
      bodyLines = lines.slice(end + 1);
    }
  }
  const body = bodyLines.join('\n').trim();
  const aliases = splitAliases(meta.aliases || meta.alias);
  return {
    name: meta.name || '大肥鱼',
    version: meta.version || '',
    meta,
    aliases,
    body,
  };
}

const DEFAULT_ALIASES = ['默认', '原版', '恢复默认', '大肥鱼', '鱼鱼', '肥鱼', 'dafeiyu', 'bigfish', 'default', 'reset'];

/**
 * 人格文件读取器：
 * - 默认人格文件来自 PERSONA_FILE（默认 bot/persona/dafeiyu.md）；
 * - 同目录（或 presetsDir）下的其它 *.md 文件（跳过 NOTICE/README 等）会自动成为可切换人设，
 *   可通过 frontmatter 的 aliases 配置别名；
 * - /修改人设 的选择结果持久化在 stateFile（data/persona-state.json），未设置时使用默认人格；
 * - 文件被修改后（mtime 变化）自动重新加载，无需重启。
 */
export class PersonaStore {
  constructor(filePath, logger = null, options = {}) {
    if (!filePath) throw new Error('PersonaStore 需要文件路径');
    this.defaultFile = path.resolve(filePath);
    this.filePath = this.defaultFile;
    this.logger = logger;
    this.presetsDir = path.resolve(options.presetsDir || path.dirname(this.defaultFile));
    this.rootDir = path.resolve(options.rootDir || path.resolve(this.presetsDir, '..', '..'));
    this.stateFile = options.stateFile ? path.resolve(options.stateFile) : null;
    this.avatarOutFile = options.avatarOutFile
      ? path.resolve(options.avatarOutFile)
      : this.stateFile
        ? path.join(path.dirname(this.stateFile), 'active-avatar.png')
        : null;
    this.activeId = null;
    this.stateLoaded = false;
    this.avatarSyncedTo = null;
    this.cache = new Map();
  }

  async loadPersonaFile(filePath) {
    const resolved = path.resolve(filePath);
    let stat;
    try {
      stat = await fs.promises.stat(resolved);
    } catch (err) {
      throw new Error(`找不到人格文件：${resolved}（检查 PERSONA_FILE 配置）`, { cause: err });
    }
    const cached = this.cache.get(resolved);
    if (cached && cached.mtimeMs === stat.mtimeMs) return cached.persona;
    const text = await fs.promises.readFile(resolved, 'utf8');
    const persona = parsePersonaDocument(text);
    if (!persona.body || persona.body.length < 20) {
      throw new Error(`人格文件内容过短或为空：${resolved}`);
    }
    this.cache.set(resolved, { mtimeMs: stat.mtimeMs, persona });
    this.logger?.info?.(
      `[persona] 已加载人格「${persona.name}」${persona.version ? `（${persona.version}）` : ''}`,
    );
    return persona;
  }

  defaultPreset() {
    const id = path.basename(this.defaultFile, path.extname(this.defaultFile));
    return {
      id,
      filePath: this.defaultFile,
      fileName: path.basename(this.defaultFile),
      name: null,
      version: '',
      aliases: [...DEFAULT_ALIASES],
      defaultStickers: null,
      avatar: null,
      isDefault: true,
    };
  }

  resolveAvatarFile(avatar) {
    if (!avatar || typeof avatar !== 'string') return null;
    return path.isAbsolute(avatar) ? avatar : path.resolve(this.rootDir, avatar);
  }

  async syncActiveAvatar(avatar) {
    if (!this.avatarOutFile) return;
    const source = this.resolveAvatarFile(avatar);
    if (!source) return;
    try {
      await fs.promises.mkdir(path.dirname(this.avatarOutFile), { recursive: true });
      await fs.promises.copyFile(source, this.avatarOutFile);
    } catch (err) {
      this.logger?.warn?.(`[persona] 同步当前形象头像失败：${err?.message || err}`);
    }
  }

  normalizeKey(value) {
    return String(value ?? '')
      .trim()
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
      .toLowerCase();
  }

  async ensureStateLoaded() {
    if (this.stateLoaded) return;
    this.stateLoaded = true;
    if (!this.stateFile) return;
    try {
      const data = JSON.parse(await fs.promises.readFile(this.stateFile, 'utf8'));
      if (typeof data?.active === 'string' && data.active.trim()) {
        this.activeId = data.active.trim();
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        this.logger?.warn?.(`[persona] 读取人设状态失败，使用默认人设：${err?.message || err}`);
      }
    }
  }

  async saveState(profile = {}) {
    if (!this.stateFile) return;
    await fs.promises.mkdir(path.dirname(this.stateFile), { recursive: true });
    const tmp = `${this.stateFile}.${process.pid}.${Date.now()}.tmp`;
    const payload = JSON.stringify(
      {
        active: this.activeId,
        name: profile.name || null,
        default_stickers: profile.defaultStickers || null,
        avatar: profile.avatar || null,
        updatedAt: new Date().toISOString(),
      },
      null,
      2,
    );
    await fs.promises.writeFile(tmp, payload, 'utf8');
    await fs.promises.rename(tmp, this.stateFile);
  }

  async listPresets() {
    const files = new Set([this.defaultFile]);
    try {
      const entries = await fs.promises.readdir(this.presetsDir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isFile() || !/\.md$/i.test(entry.name)) continue;
        if (/^(notice|readme|license|credits)/i.test(entry.name)) continue;
        files.add(path.resolve(this.presetsDir, entry.name));
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        this.logger?.warn?.(`[persona] 扫描人设目录失败：${err?.message || err}`);
      }
    }
    const presets = [];
    for (const filePath of files) {
      const isDefault = path.resolve(filePath) === this.defaultFile;
      try {
        const persona = await this.loadPersonaFile(filePath);
        presets.push({
          id: path.basename(filePath, path.extname(filePath)),
          filePath,
          fileName: path.basename(filePath),
          name: persona.name,
          version: persona.version,
          aliases: isDefault
            ? [...new Set([...DEFAULT_ALIASES, ...(persona.aliases || [])])]
            : persona.aliases || [],
          defaultStickers: persona.meta?.default_stickers || null,
          avatar: persona.meta?.avatar || null,
          isDefault,
        });
      } catch (err) {
        if (isDefault) throw err;
        this.logger?.warn?.(`[persona] 跳过无效人设文件 ${path.basename(filePath)}：${err?.message || err}`);
      }
    }
    presets.sort((a, b) => {
      if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
      return String(a.name).localeCompare(String(b.name), 'zh-CN');
    });
    return presets;
  }

  matchPreset(presets, query) {
    const q = this.normalizeKey(query);
    if (!q) return null;
    const defaultPreset = presets.find((item) => item.isDefault);
    if (defaultPreset && DEFAULT_ALIASES.some((alias) => alias.toLowerCase() === q)) {
      return defaultPreset;
    }
    const keysOf = (preset) =>
      [preset.id, preset.fileName, preset.fileName.replace(/\.md$/i, ''), preset.name, ...(preset.aliases || [])]
        .map((item) => this.normalizeKey(item))
        .filter(Boolean);
    for (const preset of presets) {
      if (keysOf(preset).includes(q)) return preset;
    }
    if (q.length >= 2) {
      for (const preset of presets) {
        if (keysOf(preset).some((key) => key.includes(q) || q.includes(key))) return preset;
      }
    }
    return null;
  }

  async resolveActivePreset() {
    await this.ensureStateLoaded();
    if (!this.activeId) return this.defaultPreset();
    const presets = await this.listPresets();
    const found = presets.find(
      (preset) => this.normalizeKey(preset.id) === this.normalizeKey(this.activeId),
    );
    if (found) return found;
    this.logger?.warn?.(`[persona] 已保存的人设「${this.activeId}」不存在，回退默认人设`);
    this.activeId = null;
    return this.defaultPreset();
  }

  async personaFromPreset(preset) {
    const persona = await this.loadPersonaFile(preset.filePath);
    const defaultStickers = preset.defaultStickers || persona.meta?.default_stickers || null;
    const avatar = preset.avatar || persona.meta?.avatar || null;
    return {
      ...persona,
      presetId: preset.id,
      filePath: preset.filePath,
      fileName: preset.fileName,
      isDefault: preset.isDefault,
      defaultStickers,
      avatar,
    };
  }

  async getById(presetId) {
    const wanted = this.normalizeKey(presetId);
    if (!wanted) return null;
    const presets = await this.listPresets();
    const preset = presets.find((item) => this.normalizeKey(item.id) === wanted);
    if (!preset) return null;
    return this.personaFromPreset(preset);
  }

  async get(presetId = null) {
    if (presetId) {
      const scoped = await this.getById(presetId);
      if (scoped) return scoped;
      this.logger?.warn?.(`[persona] 会话指定的人设「${presetId}」不存在，回退全局默认人设`);
    }
    const preset = await this.resolveActivePreset();
    const resolved = await this.personaFromPreset(preset);
    const avatar = resolved.avatar;
    if (this.avatarSyncedTo !== avatar) {
      await this.syncActiveAvatar(avatar);
      this.avatarSyncedTo = avatar || null;
    }
    this.filePath = preset.filePath;
    return resolved;
  }

  /** 按 query 解析人设但不改变当前全局选择；未知返回 null */
  async resolvePreset(query) {
    const presets = await this.listPresets();
    const preset = this.matchPreset(presets, query);
    if (!preset) return null;
    const persona = await this.personaFromPreset(preset);
    return {
      preset: { ...preset, defaultStickers: persona.defaultStickers, avatar: persona.avatar },
      persona,
    };
  }

  /** 切换当前全局默认人设；query 可为人设 id / 文件名 / frontmatter name / aliases / “默认” 等；未知返回 null */
  async setActive(query) {
    const result = await this.resolvePreset(query);
    if (!result) return null;
    const { preset, persona } = result;
    this.stateLoaded = true;
    this.activeId = preset.isDefault ? null : preset.id;
    this.filePath = preset.filePath;
    await this.saveState({ name: preset.name, defaultStickers: persona.defaultStickers, avatar: persona.avatar });
    await this.syncActiveAvatar(persona.avatar);
    this.avatarSyncedTo = persona.avatar || null;
    return result;
  }
}
