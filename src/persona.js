import fs from 'node:fs';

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
  return {
    name: meta.name || '大肥鱼',
    version: meta.version || '',
    meta,
    body,
  };
}

/**
 * 人格文件读取器：文件被修改后（mtime 变化）自动重新加载，无需重启。
 */
export class PersonaStore {
  constructor(filePath, logger = null) {
    if (!filePath) throw new Error('PersonaStore 需要文件路径');
    this.filePath = filePath;
    this.logger = logger;
    this.cached = null;
  }

  async get() {
    let stat;
    try {
      stat = await fs.promises.stat(this.filePath);
    } catch (err) {
      throw new Error(`找不到人格文件：${this.filePath}（检查 PERSONA_FILE 配置）`, { cause: err });
    }
    if (this.cached && this.cached.mtimeMs === stat.mtimeMs) return this.cached.persona;
    const text = await fs.promises.readFile(this.filePath, 'utf8');
    const persona = parsePersonaDocument(text);
    if (!persona.body || persona.body.length < 20) {
      throw new Error(`人格文件内容过短或为空：${this.filePath}`);
    }
    this.cached = { mtimeMs: stat.mtimeMs, persona };
    this.logger?.info?.(`[persona] 已加载人格「${persona.name}」${persona.version ? `（${persona.version}）` : ''}`);
    return persona;
  }
}
