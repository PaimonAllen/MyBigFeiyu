import { escapeRegExp, normalizeInboundContent } from '../util/text.js';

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
    let content = normalizeInboundContent(msg, { appId });
    // 群里只 @ 一下、或者内容只包含 @ 标记时，给模型一个可理解的兜底文本，避免被当成空消息忽略
    if (!content && mentioned) content = '[对方@了你一下，没有附带文字]';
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
      content,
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
    const content = normalizeInboundContent(msg, { appId });
    const senderName = msg.senderName || msg.raw?.author?.username || undefined;
    return {
      platform: 'qq',
      scope: 'c2c',
      conversationId: msg.senderId,
      senderId: msg.senderId,
      senderName,
      content,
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
