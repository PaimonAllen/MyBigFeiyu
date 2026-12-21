import fs from 'node:fs';
import path from 'node:path';

/** 用北京时间（Asia/Shanghai）日期作为归档文件名，便于人直接阅读 */
export function localDateString(ts = Date.now()) {
  const date = new Date(ts);
  try {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

/**
 * 本地聊天归档：data/chatlogs/chat-YYYY-MM-DD.jsonl（每行一条 JSON 记录）。
 * 所有允许的私聊/群聊入站消息与鱼鱼的回复都会追加到这里，不参与模型上下文裁剪。
 * 写入按队列串行追加，单次写入失败只告警，不影响机器人回复。
 */
export class ChatArchive {
  constructor({ dir, logger = null, enabled = true } = {}) {
    if (!dir) throw new Error('ChatArchive 需要 dir');
    this.dir = dir;
    this.logger = logger;
    this.enabled = enabled !== false;
    this.queue = Promise.resolve();
  }

  filePathForTs(ts) {
    return path.join(this.dir, `chat-${localDateString(ts)}.jsonl`);
  }

  append(record) {
    if (!this.enabled) return Promise.resolve();
    const entry = {
      ts: Number.isFinite(record?.ts) ? record.ts : Date.now(),
      ...record,
    };
    const line = `${JSON.stringify(entry)}\n`;
    const file = this.filePathForTs(entry.ts);
    this.queue = this.queue
      .then(async () => {
        await fs.promises.mkdir(this.dir, { recursive: true });
        await fs.promises.appendFile(file, line, 'utf8');
      })
      .catch((err) => {
        this.logger?.warn?.(`[archive] 写入聊天归档失败：${err?.message || err}`);
      });
    return this.queue;
  }

  /** 读取 [fromMs, toMs] 区间内所有归档记录，按时间升序 */
  async readRange(fromMs, toMs = Date.now()) {
    if (!this.enabled || !Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) return [];
    const dates = new Set();
    for (let t = fromMs; t <= toMs; t += 6 * 3600_000) dates.add(localDateString(t));
    dates.add(localDateString(fromMs));
    dates.add(localDateString(toMs));
    const records = [];
    for (const date of dates) {
      const file = path.join(this.dir, `chat-${date}.jsonl`);
      let text;
      try {
        text = await fs.promises.readFile(file, 'utf8');
      } catch (err) {
        if (err?.code === 'ENOENT') continue;
        this.logger?.warn?.(`[archive] 读取聊天归档失败 ${file}：${err?.message || err}`);
        continue;
      }
      for (const line of text.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const item = JSON.parse(line);
          if (item && Number.isFinite(item.ts) && item.ts >= fromMs && item.ts <= toMs) {
            records.push(item);
          }
        } catch {
          // 单行损坏跳过，不影响其余记录
        }
      }
    }
    records.sort((a, b) => a.ts - b.ts);
    return records;
  }
}
