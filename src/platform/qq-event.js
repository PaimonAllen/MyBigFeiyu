import { attachmentMarker, escapeRegExp, isImageAttachment, normalizeInboundContent, truncateText } from '../util/text.js';
import { renderQqFaces } from '../emoji-learning.js';

function quotedElements(msg) {
  const msgType = Number(msg?.msgType ?? msg?.raw?.message_type ?? 0);
  if (msgType !== 103) return [];
  return Array.isArray(msg?.msgElements) && msg.msgElements.length > 0
    ? msg.msgElements
    : Array.isArray(msg?.raw?.msg_elements)
      ? msg.raw.msg_elements
      : [];
}

/** 从引用消息（message_type=103）的 msg_elements 中提取被引用文本与附件标记，供模型理解上下文 */
export function extractQuotedText(msg) {
  const elements = quotedElements(msg);
  const parts = [];
  for (const el of elements) {
    const content = typeof el?.content === 'string' ? el.content.trim() : '';
    const markers = (Array.isArray(el?.attachments) ? el.attachments : [])
      .map((att) => attachmentMarker(att))
      .filter(Boolean)
      .join(' ');
    const part = [content, markers].filter(Boolean).join(' ');
    if (part) parts.push(part);
  }
  if (parts.length === 0) return '';
  return truncateText(parts.join(' / ').replace(/\s+/g, ' ').trim(), 300);
}

function normalizeImageAttachment(attachment, source) {
  if (!isImageAttachment(attachment)) return null;
  const url = String(attachment.url ?? attachment.attachment_url ?? '').trim();
  if (!/^https?:\/\//i.test(url) || url.length > 4096) return null;
  const item = {
    source,
    url,
    contentType:
      String(attachment.content_type ?? attachment.contentType ?? '').trim().toLowerCase().slice(0, 64) ||
      'image/jpeg',
  };
  if (attachment.filename) item.filename = String(attachment.filename).slice(0, 80);
  for (const field of ['width', 'height', 'size']) {
    const value = Number(attachment[field]);
    if (Number.isFinite(value) && value > 0) item[field] = Math.trunc(value);
  }
  return item;
}

/** 提取当前消息与引用消息中的图片附件（供 VisionService 下载缓存并送入多模态模型） */
export function extractImageAttachments(msg, { includeQuoted = true } = {}) {
  const out = [];
  const seen = new Set();
  const collect = (list, source) => {
    if (!Array.isArray(list)) return;
    for (const attachment of list) {
      const item = normalizeImageAttachment(attachment, source);
      if (!item || seen.has(item.url)) continue;
      seen.add(item.url);
      out.push(item);
    }
  };
  const currentAttachments =
    Array.isArray(msg?.attachments) && msg.attachments.length > 0
      ? msg.attachments
      : msg?.raw?.attachments;
  collect(currentAttachments, 'current');
  if (includeQuoted) {
    for (const el of quotedElements(msg)) collect(el?.attachments, 'quoted');
  }
  return out;
}

function buildInboundContent(msg, { appId, fallbackOnEmptyMention = false } = {}) {
  // 把 QQ 小黄脸 <faceType=...> 转成可读的 [QQ小黄脸:名称]，便于模型理解/风格学习与登记
  let content = renderQqFaces(normalizeInboundContent(msg, { appId }));
  const quoteRaw = extractQuotedText(msg);
  const quote = quoteRaw ? renderQqFaces(quoteRaw) : '';
  if (quote) {
    content = content ? `${content}\n[引用的消息：${quote}]` : `[引用的消息：${quote}]`;
  }
  // 群里只 @ 一下、或者内容只包含 @ 标记时，给模型一个可理解的兜底文本，避免被当成空消息忽略
  if (!content && fallbackOnEmptyMention) content = '[对方@了你一下，没有附带文字]';
  return content;
}

function groupSenderRole(msg) {
  const raw = String(msg?.raw?.author?.member_role ?? msg?.author?.memberRole ?? '').toLowerCase();
  if (raw === 'owner') return 'owner';
  if (raw === 'admin') return 'admin';
  return 'member';
}

/** 判断群消息是否在叫机器人：@ 事件 / mentions.is_you / 文本里的 <@appId> 标记 */
export function isGroupSelfMentioned(msg, appId) {
  if (!msg) return false;
  if (msg.rawEventType === 'GROUP_AT_MESSAGE_CREATE') return true;
  if (Array.isArray(msg.mentions) && msg.mentions.some((m) => m?.is_you === true)) return true;
  if (appId && typeof msg.content === 'string') {
    const marker = new RegExp(`<@!?${escapeRegExp(appId)}>`);
    if (marker.test(msg.content)) return true;
  }
  return false;
}

/**
 * 把 QQ 官方 SDK 的入站消息（仅 c2c / group）转换为 Brain 的平台无关事件。
 * 频道 / 频道私信（guild / dm）当前版本不支持，返回 null。
 */
export function toBrainEvent(msg, { appId } = {}) {
  if (!msg || typeof msg !== 'object') return null;

  if (msg.kind === 'group') {
    if (!msg.groupOpenid || !msg.senderId) return null;
    const mentioned = isGroupSelfMentioned(msg, appId);
    const content = buildInboundContent(msg, { appId, fallbackOnEmptyMention: mentioned });
    const senderName =
      msg.senderName ||
      msg.author?.name ||
      msg.raw?.author?.member_nickname ||
      msg.raw?.author?.username ||
      undefined;
    return {
      platform: 'qq',
      scope: 'group',
      conversationId: msg.groupOpenid,
      senderId: msg.senderId,
      senderName,
      senderRole: groupSenderRole(msg),
      content,
      images: extractImageAttachments(msg),
      messageId: msg.messageId,
      rawEventType: msg.rawEventType,
      mentioned,
      mentions: Array.isArray(msg.mentions) ? msg.mentions : [],
      senderIsBot: Boolean(msg.senderIsBot || msg.author?.isBot || msg.raw?.author?.bot),
      timestamp: msg.timestamp,
    };
  }

  if (msg.kind === 'c2c') {
    if (!msg.senderId) return null;
    const content = buildInboundContent(msg, { appId });
    const senderName = msg.senderName || msg.raw?.author?.username || undefined;
    return {
      platform: 'qq',
      scope: 'c2c',
      conversationId: msg.senderId,
      senderId: msg.senderId,
      senderName,
      content,
      images: extractImageAttachments(msg),
      messageId: msg.messageId,
      rawEventType: msg.rawEventType,
      mentioned: true,
      mentions: [],
      senderIsBot: Boolean(msg.author?.isBot || msg.raw?.author?.bot),
      timestamp: msg.timestamp,
    };
  }

  return null;
}
