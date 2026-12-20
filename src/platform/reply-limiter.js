/**
 * 被动回复限额管理。
 * QQ 官方规则：同一条入站消息可被动回复的次数有限（单聊 4 次、群聊 5 次；
 * 当机器人为群主/管理员时可到 50 次），且 60 分钟后过期（2026-11 起）。
 * 为了安全，这里所有场景统一按 4 次上限跟踪；超出或过期时降级为主动消息。
 *
 * 改编自 tencent-connect/dsh-qqbot 的 src/transport/reply-limiter.ts
 * （MIT，Copyright (c) 2026 Tencent Connect），改写为纯 JS 并补充错误码判定。
 */
export class ReplyLimiter {
  constructor({ limit = 4, ttlMs = 3600_000, maxTrackedMessages = 5000, now = Date.now } = {}) {
    this.limit = limit;
    this.ttlMs = ttlMs;
    this.maxTrackedMessages = maxTrackedMessages;
    this.now = now;
    this.messages = new Map();
  }

  checkLimit(messageId) {
    if (!messageId) return { allowed: false, remaining: 0, fallbackReason: 'missing_msg_id' };
    const now = this.now();
    const tracked = this.messages.get(messageId);
    if (!tracked) return { allowed: true, remaining: this.limit };
    if (now - tracked.firstSeenAt > this.ttlMs) {
      this.messages.delete(messageId);
      return { allowed: false, remaining: 0, fallbackReason: 'expired' };
    }
    const remaining = Math.max(0, this.limit - tracked.count);
    if (remaining <= 0) {
      return { allowed: false, remaining: 0, fallbackReason: 'limit_exceeded' };
    }
    return { allowed: true, remaining };
  }

  record(messageId) {
    if (!messageId) return;
    const now = this.now();
    const tracked = this.messages.get(messageId);
    if (tracked) {
      tracked.count += 1;
      return;
    }
    if (this.messages.size >= this.maxTrackedMessages) {
      const oldest = this.messages.keys().next().value;
      if (oldest !== undefined) this.messages.delete(oldest);
    }
    this.messages.set(messageId, { count: 1, firstSeenAt: now });
  }
}

const PASSIVE_FALLBACK_BIZ_CODES = new Set([
  40034005, // 回复消息 msg_id 已过期
  40034024, // 请求参数 msg_id 无效或越权
  40034128, // 被动回复时间或次数超限
  304103, // 消息 ID 已过期，不能回复
]);

/** 判断发送失败是否属于「被动回复窗口失效/超次」，此时可以去掉 msg_id 改发主动消息 */
export function isPassiveFallbackError(err) {
  const code = Number(err?.bizCode ?? err?.errCode ?? err?.code);
  if (PASSIVE_FALLBACK_BIZ_CODES.has(code)) return true;
  const message = String(err?.bizMessage ?? err?.message ?? '');
  return /msg_id.*(过期|无效)|被动回复.*(超限|超时|过期)/i.test(message);
}
