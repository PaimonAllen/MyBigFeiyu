export function escapeRegExp(text) {
  return String(text ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function truncateText(text, max) {
  const input = String(text ?? '');
  const limit = Number(max);
  if (!Number.isFinite(limit) || limit <= 0) return '';
  if (input.length <= limit) return input;
  return `${input.slice(0, Math.max(0, limit - 1))}…`;
}

/** 判断附件是否图片（优先看 content_type，缺省时用文件名兜底） */
export function isImageAttachment(attachment) {
  if (!attachment || typeof attachment !== 'object') return false;
  const contentType = String(attachment.content_type ?? attachment.contentType ?? '').toLowerCase();
  if (contentType.startsWith('image')) return true;
  if (contentType.startsWith('video') || contentType.includes('voice') || contentType.includes('audio')) {
    return false;
  }
  const filename = String(attachment.filename ?? '').toLowerCase();
  return /\.(?:png|jpe?g|gif|webp|bmp|avif)$/.test(filename);
}

/** 把单个附件转为文字标记（图片/语音转写/视频/文件） */
export function attachmentMarker(attachment) {
  if (!attachment) return '';
  const contentType = String(attachment.content_type ?? attachment.contentType ?? '').toLowerCase();
  const filename = attachment.filename ? String(attachment.filename).slice(0, 80) : '';
  if (isImageAttachment(attachment)) return '[图片]';
  if (contentType.includes('voice') || contentType.includes('audio')) {
    const asr =
      typeof attachment.asr_refer_text === 'string' && attachment.asr_refer_text.trim()
        ? attachment.asr_refer_text.trim().slice(0, 300)
        : '';
    return asr ? `[语音：${asr}]` : '[语音消息]';
  }
  if (contentType.startsWith('video')) return '[视频]';
  if (filename) return `[文件：${filename}]`;
  if (contentType === 'file') return '[文件]';
  return '';
}

/**
 * 清洗入站消息：
 * - 把 <@openid> 这类提及标记替换成可读昵称 / 移除 @ 机器人自身
 * - 把图片、语音、视频、文件等附件追加成文本标记
 */
export function normalizeInboundContent(msg, { appId } = {}) {
  const raw = typeof msg?.content === 'string' ? msg.content : '';
  const mentions = Array.isArray(msg?.mentions) ? msg.mentions : [];

  const mentionInfo = new Map();
  for (const mention of mentions) {
    if (!mention) continue;
    const id = mention.member_openid || mention.id;
    if (!id) continue;
    mentionInfo.set(id, {
      isYou: mention.is_you === true,
      name: mention.member_nickname || mention.username || '',
    });
  }

  let text = raw.replace(/<@!?([^<>\s]+)>/g, (_whole, id) => {
    if (id === 'all') return '@全体成员';
    if (appId && id === appId) return '';
    const info = mentionInfo.get(id);
    if (info) {
      if (info.isYou) return '';
      return info.name ? `@${info.name}` : '@某位成员';
    }
    return '@某位成员';
  });

  const attachments = Array.isArray(msg?.attachments) ? msg.attachments : [];
  const markers = attachments.map((attachment) => attachmentMarker(attachment)).filter(Boolean);

  text = text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const parts = [];
  if (text) parts.push(text);
  if (markers.length > 0) parts.push(markers.join(' '));
  return parts.join('\n').trim();
}

/**
 * 模型输出解析：
 * - 仅输出 [NO_REPLY] → 本轮保持沉默，返回 null
 * - 其它内容原样返回（容忍开头误带一个 [NO_REPLY] 前缀，会剥掉）
 */
export function stripNoReply(input) {
  let text = typeof input === 'string' ? input.replace(/\r\n?/g, '\n').trim() : '';
  if (!text) return null;
  if (/^[`"'“”]?\[NO_REPLY\][`"'“”]?$/i.test(text)) return null;
  text = text.replace(/^\[NO_REPLY\]\s*/i, '').trim();
  return text || null;
}

/**
 * 按长度切分 Markdown 文本，尽量不拆开代码块和 GFM 表格。
 * 改编自 tencent-connect/dsh-qqbot 的 src/transport/chunker.ts（MIT，Copyright (c) 2026 Tencent Connect），
 * 并补充了超长单行硬切分，保证每段都不超过 limit。
 */
export function chunkMarkdownText(text, limit = 1800) {
  const input = String(text ?? '').replace(/\r\n?/g, '\n').trim();
  if (!input) return [];
  const max = Math.max(50, Number(limit) || 1800);
  if (input.length <= max) return [input];

  const chunks = [];
  let current = '';
  let inCodeBlock = false;
  let tableBuffer = [];

  const flush = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };

  const appendPiece = (line) => {
    if (line.length <= max) {
      if (!current) current = line;
      else if (current.length + 1 + line.length <= max) current += `\n${line}`;
      else {
        flush();
        current = line;
      }
      return;
    }
    flush();
    for (let i = 0; i < line.length; i += max) {
      const piece = line.slice(i, i + max);
      if (i + max >= line.length) current = piece;
      else if (piece.trim()) chunks.push(piece);
    }
  };

  const flushTable = () => {
    if (tableBuffer.length === 0) return;
    const rows = tableBuffer;
    tableBuffer = [];
    const block = rows.join('\n');
    if (block.length > max) {
      for (const row of rows) appendPiece(row);
      return;
    }
    if (!current) current = block;
    else if (current.length + 1 + block.length <= max) current += `\n${block}`;
    else {
      flush();
      current = block;
    }
  };

  for (const line of input.split('\n')) {
    if (/^```/.test(line)) {
      flushTable();
      inCodeBlock = !inCodeBlock;
      appendPiece(line);
      continue;
    }
    if (inCodeBlock) {
      appendPiece(line);
      continue;
    }
    if (/^\|.+\|$/.test(line)) {
      tableBuffer.push(line);
      continue;
    }
    flushTable();
    appendPiece(line);
  }

  flushTable();
  flush();
  return chunks.length > 0 ? chunks : [input];
}
