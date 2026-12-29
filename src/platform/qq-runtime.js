import { QQBot, messageFilter } from '@tencent-connect/qqbot-nodejs';
import { chunkMarkdownText, truncateText } from '../util/text.js';
import { toBrainEvent } from './qq-event.js';
import { ReplyLimiter, isPassiveFallbackError } from './reply-limiter.js';
import { formatDrawResultCaption } from '../image-draw.js';
import { formatDrawError } from '../util/user-error.js';

function describeSendError(err) {
  const parts = [];
  if (err?.bizCode !== undefined) parts.push(`bizCode=${err.bizCode}`);
  if (err?.httpStatus !== undefined) parts.push(`httpStatus=${err.httpStatus}`);
  if (err?.message) parts.push(err.message);
  return parts.join(' ') || String(err);
}

/**
 * 后台画图任务完成后自动补发文案+图片（或失败提示）。返回 Promise 便于测试/日志收尾。
 */
export function schedulePendingDrawDelivery({
  bot,
  target,
  pending,
  config,
  logger = null,
  replyLimiter = null,
}) {
  if (!pending?.promise) return Promise.resolve();
  return Promise.resolve(pending.promise).then(
    async (rendered) => {
      if (!rendered?.path) return;
      try {
        const caption = formatDrawResultCaption(rendered);
        await sendReplyText(bot, target, caption, { config, logger, replyLimiter });
        await sendReplySticker(bot, target, rendered.path, { logger, replyLimiter });
        logger?.info?.(
          `[画图] 已发送结果 ${rendered.id}（${rendered.width}x${rendered.height} seed=${rendered.seed} 耗时=${((rendered.elapsedMs || 0) / 1000).toFixed(1)}s）`,
        );
      } catch (sendErr) {
        logger?.error?.(`[画图] 结果发送失败 job=${pending.jobId}：${describeSendError(sendErr)}`);
      }
    },
    async (err) => {
      logger?.warn?.(`[画图] 后台任务失败 job=${pending.jobId}：${err?.message || err}`);
      try {
        await sendReplyText(bot, target, formatDrawError(err, { config }), {
          config,
          logger,
          replyLimiter,
        });
      } catch (sendErr) {
        logger?.error?.(`[画图] 失败提示发送也失败：${describeSendError(sendErr)}`);
      }
    },
  );
}

/**
 * 普通聊天回复的混合语音：正文先照常发送，TTS 在后台合成完成后补发一条语音。
 * 失败只记日志，不打扰已发送的正文。
 */
export function schedulePendingVoiceDelivery({
  bot,
  target,
  pending,
  config,
  logger = null,
  replyLimiter = null,
}) {
  if (!pending?.promise) return Promise.resolve();
  return Promise.resolve(pending.promise).then(
    async (voiceResult) => {
      if (!voiceResult?.path) return;
      try {
        await sendReplyVoice(bot, target, voiceResult.path, { logger, replyLimiter });
        logger?.info?.(
          `[tts] 已发送混合语音 voice=${voiceResult.voiceName || voiceResult.voiceId || '?'} duration=${voiceResult.durationSec || '?'}s cached=${voiceResult.cached ? 'yes' : 'no'}`,
        );
      } catch (sendErr) {
        logger?.warn?.(`[tts] 混合语音发送失败：${describeSendError(sendErr)}`);
      }
    },
    (err) => {
      logger?.warn?.(`[tts] 混合语音生成失败：${err?.message || err}`);
    },
  );
}

/**
 * 发送一条回复（自动按长度切分；优先用被动回复，超限/过期时降级为主动消息）。
 * 返回值：SDK 的 MessageResponse 数组。
 */
export async function sendReplyText(bot, target, text, { config, logger = null, replyLimiter = null } = {}) {
  const limit = config?.qq?.replyChunkLimit ?? 1800;
  const maxChunks = config?.qq?.replyMaxChunks ?? 4;
  let chunks = chunkMarkdownText(text, limit);
  if (chunks.length === 0) return [];
  if (chunks.length > maxChunks) {
    logger?.warn?.(`[qq] 回复共 ${chunks.length} 段，超过 REPLY_MAX_CHUNKS=${maxChunks}，仅发送前 ${maxChunks} 段`);
    chunks = chunks.slice(0, maxChunks);
    const suffix = '…（未完）';
    chunks[chunks.length - 1] = `${truncateText(chunks[chunks.length - 1], Math.max(1, limit - suffix.length)).trimEnd()}${suffix}`;
  }

  const cleanTarget = (includeAnchor) => {
    const out = { scope: target.scope, targetId: target.targetId };
    if (includeAnchor) {
      if (target.msgId) out.msgId = target.msgId;
      else if (target.eventId) out.eventId = target.eventId;
    }
    return out;
  };

  let passiveAllowed = Boolean(target.msgId || target.eventId);
  if (passiveAllowed && replyLimiter) {
    const check = replyLimiter.checkLimit(target.msgId || target.eventId);
    if (!check.allowed) {
      passiveAllowed = false;
      logger?.info?.(`[qq] 无法被动回复（${check.fallbackReason}），改用主动消息`);
    }
  }

  const sent = [];
  for (const chunk of chunks) {
    const usePassive = passiveAllowed;
    const sendTarget = cleanTarget(usePassive);
    try {
      const response = await bot.sendText(sendTarget, chunk);
      sent.push(response);
      if (usePassive && replyLimiter) replyLimiter.record(target.msgId || target.eventId);
    } catch (err) {
      if (usePassive && isPassiveFallbackError(err)) {
        passiveAllowed = false;
        logger?.info?.(`[qq] 被动回复失败（${describeSendError(err)}），改用主动消息重发`);
        try {
          const response = await bot.sendText(cleanTarget(false), chunk);
          sent.push(response);
        } catch (fallbackErr) {
          logger?.error?.(`[qq] 主动消息重发也失败：${describeSendError(fallbackErr)}`);
          throw fallbackErr;
        }
      } else {
        throw err;
      }
    }
  }
  return sent;
}

/**
 * 发送一张本地表情包图片（官方媒体消息 msg_type=7）。
 * 同样优先被动回复，超限/过期/被动失效时降级为主动消息；成功发送计入 ReplyLimiter。
 */
export async function sendReplySticker(
  bot,
  target,
  localPath,
  { logger = null, replyLimiter = null } = {},
) {
  const cleanTarget = (includeAnchor) => {
    const out = { scope: target.scope, targetId: target.targetId };
    if (includeAnchor) {
      if (target.msgId) out.msgId = target.msgId;
      else if (target.eventId) out.eventId = target.eventId;
    }
    return out;
  };
  const anchor = target.msgId || target.eventId;
  let passiveAllowed = Boolean(anchor);
  if (passiveAllowed && replyLimiter) {
    const check = replyLimiter.checkLimit(anchor);
    if (!check.allowed) {
      passiveAllowed = false;
      logger?.info?.(`[qq] 无法被动回复表情（${check.fallbackReason}），改用主动消息`);
    }
  }
  const send = (usePassive) => bot.sendImage(cleanTarget(usePassive), { localPath });
  try {
    const result = await send(passiveAllowed);
    if (passiveAllowed && replyLimiter) replyLimiter.record(anchor);
    return result;
  } catch (err) {
    if (passiveAllowed && isPassiveFallbackError(err)) {
      logger?.info?.(`[qq] 被动回复表情失败（${describeSendError(err)}），改用主动消息重发`);
      return send(false);
    }
    throw err;
  }
}

/**
 * 发送一条本地语音（QQ 官方媒体消息 msg_type=7 / MediaFileType.VOICE，SILK）。
 * 同样优先被动回复，超限/过期/被动失效时降级为主动消息；成功发送计入 ReplyLimiter。
 */
export async function sendReplyVoice(
  bot,
  target,
  localPath,
  { logger = null, replyLimiter = null } = {},
) {
  const cleanTarget = (includeAnchor) => {
    const out = { scope: target.scope, targetId: target.targetId };
    if (includeAnchor) {
      if (target.msgId) out.msgId = target.msgId;
      else if (target.eventId) out.eventId = target.eventId;
    }
    return out;
  };
  const anchor = target.msgId || target.eventId;
  let passiveAllowed = Boolean(anchor);
  if (passiveAllowed && replyLimiter) {
    const check = replyLimiter.checkLimit(anchor);
    if (!check.allowed) {
      passiveAllowed = false;
      logger?.info?.(`[qq] 无法被动回复语音（${check.fallbackReason}），改用主动消息`);
    }
  }
  const send = (usePassive) => bot.sendVoice(cleanTarget(usePassive), { localPath });
  try {
    const result = await send(passiveAllowed);
    if (passiveAllowed && replyLimiter) replyLimiter.record(anchor);
    return result;
  } catch (err) {
    if (passiveAllowed && isPassiveFallbackError(err)) {
      logger?.info?.(`[qq] 被动回复语音失败（${describeSendError(err)}），改用主动消息重发`);
      return send(false);
    }
    throw err;
  }
}

/**
 * 批量发送多张本地表情原图（每张原文件单独走富媒体消息 msg_type=7）。
 * QQ 官方 API 一条富媒体消息只能带一个 file_info，无法把多张独立原图塞进同一条消息，
 * 因此批量命令按顺序逐张发送原图；第 5 张起自动按 ReplyLimiter 降级为主动消息。
 */
export async function sendReplyStickers(
  bot,
  target,
  localPaths,
  { logger = null, replyLimiter = null, intervalMs = 350, delay = (ms) => new Promise((r) => setTimeout(r, ms)), label = '表情' } = {},
) {
  const list = Array.isArray(localPaths) ? localPaths.filter((p) => typeof p === 'string' && p) : [];
  const sent = [];
  const failed = [];
  for (let i = 0; i < list.length; i += 1) {
    try {
      const response = await sendReplySticker(bot, target, list[i], { logger, replyLimiter });
      sent.push(response);
    } catch (err) {
      failed.push({ index: i, error: err });
      logger?.error?.(`[qq] 批量${label}第 ${i + 1}/${list.length} 张发送失败：${describeSendError(err)}`);
      if (err?.bizCode === 40034105) {
        logger?.warn?.(`[qq] 没有主动消息权限，停止继续发送本批剩余${label}`);
        for (let rest = i + 1; rest < list.length; rest += 1) {
          failed.push({ index: rest, error: err });
        }
        break;
      }
    }
    if (i < list.length - 1 && intervalMs > 0) await delay(intervalMs);
  }
  return { sent, failed, total: list.length };
}

/**
 * 创建 QQ 官方机器人运行时：基于官方 @tencent-connect/qqbot-nodejs SDK 管理 WebSocket/Webhook、
 * 鉴权、心跳、重连与消息收发；业务逻辑委托给 BigFeiyuBrain。
 */
export function createQqRuntime({ config, brain, logger }) {
  const qq = config.qq;
  const bot = new QQBot({
    appId: qq.appId,
    appSecret: qq.appSecret,
    transport: qq.transport,
    ...(qq.transport === 'webhook'
      ? { webhook: { port: qq.webhook.port, path: qq.webhook.path } }
      : {}),
    baseUrl: qq.apiBaseUrl,
    tokenBaseUrl: qq.tokenBaseUrl,
    userAgent: 'MyBigFeiyu/0.1.0',
    logger,
  });

  const replyLimiter = new ReplyLimiter({ limit: 4, ttlMs: 3600_000, maxTrackedMessages: 5000 });

  // 去重（QQ 可能重复推送同一事件）并忽略机器人自己的回声
  bot.use(messageFilter({ skipSelfEcho: true, dedup: { windowMs: 10_000, maxSize: 5000 } }));

  bot.on('connection', (state, previous) => {
    logger.debug?.(`[qq] 连接状态：${previous} → ${state}`);
  });
  bot.on('ready', () => logger.info('[qq] 官方网关已就绪（READY）'));
  bot.on('resumed', () => logger.info('[qq] 已恢复会话（RESUMED）'));
  bot.on('disconnected', (evt) => {
    logger.warn?.(
      `[qq] 网关断开：code=${evt?.code ?? '?'} willReconnect=${evt?.willReconnect ?? '?'}${evt?.reason ? ` reason=${evt.reason}` : ''}`,
    );
  });
  bot.on('error', (err) => {
    logger.warn?.(`[qq] SDK 可恢复错误：${err?.message || err}`);
  });

  bot.on('message', async (ctx, msg) => {
    try {
      const event = toBrainEvent(msg, { appId: qq.appId });
      if (!event) {
        logger.debug?.(`[qq] 忽略暂不支持的消息类型：${msg?.kind}`);
        return;
      }
      const groupInfo = event.scope === 'group' ? ` group=${event.conversationId}` : '';
      logger.info(
        `[qq] 收到 ${event.scope === 'group' ? '群聊' : '私聊'}消息 sender=${event.senderId}${groupInfo} rawType=${event.rawEventType || '?'} mentioned=${event.mentioned} chars=${event.content.length} rawChars=${typeof msg?.content === 'string' ? msg.content.length : 0} mentions=${Array.isArray(msg?.mentions) ? msg.mentions.length : 0} attachments=${Array.isArray(msg?.attachments) ? msg.attachments.length : 0}${config.logContent ? ` content=${JSON.stringify(event.content.slice(0, 200))}` : ''}`,
      );

      if (qq.typingIndicator && event.scope === 'c2c' && !event.content.trim().startsWith('/')) {
        bot.sendTyping(msg.replyTarget, 30).catch((err) => {
          logger.debug?.(`[qq] 输入中提示发送失败（可忽略）：${err?.message || err}`);
        });
      }

      const result = await brain.handle(event, { signal: ctx.signal });
      const batchStickers = Array.isArray(result?.stickers) ? result.stickers.filter((s) => s?.path) : [];
      const batchImages = Array.isArray(result?.images) ? result.images.filter((img) => img?.path) : [];
      const voice = result?.voice?.path ? result.voice : null;
      if (
        !result ||
        (!result.reply && !result.sticker && batchStickers.length === 0 && batchImages.length === 0 && !result.image?.path && !voice)
      ) {
        return;
      }

      if (result.meta?.error) {
        logger.warn?.(`[brain] 回复为错误提示 code=${result.meta.code || ''} status=${result.meta.status || 0}`);
      } else {
        logger.info(
          `[qq] 回复 ${event.scope === 'group' ? '群聊' : '私聊'} sender=${event.senderId} trigger=${result.meta?.trigger || result.meta?.command || '?'} chars=${(result.reply || '').length} model=${result.meta?.model || config.llm.model}${result.sticker ? ` sticker=${result.sticker.name}` : ''}${batchStickers.length ? ` stickers=${batchStickers.length}` : ''}${batchImages.length ? ` images=${batchImages.length}` : ''}${result.image?.path ? ` image=${result.image.name || '图图'}` : ''}${voice ? ` voice=${voice.name || '唱歌'}` : ''}${result.meta?.batchCount ? ` batch=${result.meta.batchCount}` : ''}`,
        );
      }

      if (result.reply) {
        try {
          await sendReplyText(bot, msg.replyTarget, result.reply, { config, logger, replyLimiter });
        } catch (err) {
          logger.error(`[qq] 回复发送失败：${describeSendError(err)}`);
        }
      }
      if (batchImages.length > 0) {
        const { sent, failed, total } = await sendReplyStickers(
          bot,
          msg.replyTarget,
          batchImages.map((img) => img.path),
          { logger, replyLimiter, label: '图片' },
        );
        const scopeName = event.scope === 'group' ? '群聊' : '私聊';
        logger.info(
          `[qq] 批量图片发送完成 ${scopeName} sender=${event.senderId} sent=${sent.length}/${total} failed=${failed.length}`,
        );
      } else if (batchStickers.length > 0) {
        const { sent, failed, total } = await sendReplyStickers(
          bot,
          msg.replyTarget,
          batchStickers.map((s) => s.path),
          { logger, replyLimiter },
        );
        const scopeName = event.scope === 'group' ? '群聊' : '私聊';
        logger.info(
          `[qq] 批量表情发送完成 ${scopeName} sender=${event.senderId} sent=${sent.length}/${total} failed=${failed.length}`,
        );
      } else if (result.sticker?.path) {
        try {
          await sendReplySticker(bot, msg.replyTarget, result.sticker.path, { logger, replyLimiter });
          logger.info(
            `[qq] 已发送表情 ${event.scope === 'group' ? '群聊' : '私聊'} sender=${event.senderId} sticker=${result.sticker.name} emotion=${result.sticker.emotion || '?'}`,
          );
        } catch (err) {
          logger.error(`[qq] 表情发送失败（${result.sticker.name}）：${describeSendError(err)}`);
        }
      } else if (result.image?.path) {
        try {
          await sendReplySticker(bot, msg.replyTarget, result.image.path, { logger, replyLimiter });
          logger.info(
            `[qq] 已发送图片 ${event.scope === 'group' ? '群聊' : '私聊'} sender=${event.senderId} image=${result.image.name || '图图'} size=${result.image.width || '?'}x${result.image.height || '?'} source=${result.meta?.source || '?'}`,
          );
        } catch (err) {
          logger.error(`[qq] 图片发送失败（${result.image.name || '图图'}）：${describeSendError(err)}`);
        }
      } else if (voice) {
        try {
          await sendReplyVoice(bot, msg.replyTarget, voice.path, { logger, replyLimiter });
          logger.info(
            `[qq] 已发送语音 ${event.scope === 'group' ? '群聊' : '私聊'} sender=${event.senderId} voice=${voice.name || '唱歌'} duration=${voice.durationSec || '?'}s cached=${voice.cached ? 'yes' : 'no'} bvid=${voice.bvid || '?'}`,
          );
        } catch (err) {
          logger.error(`[qq] 语音发送失败（${voice.name || '唱歌'}）：${describeSendError(err)}`);
        }
      }

      // /画图：先回复受理文案，本地模型在后台排队渲染完成后自动补发图片
      if (result.pendingImage?.promise) {
        void schedulePendingDrawDelivery({
          bot,
          target: msg.replyTarget,
          pending: result.pendingImage,
          config,
          logger,
          replyLimiter,
        });
      }
      // 普通回复的混合语音：正文已发送，TTS 完成后后台补发语音（失败只记日志）
      if (result.pendingVoice?.promise) {
        void schedulePendingVoiceDelivery({
          bot,
          target: msg.replyTarget,
          pending: result.pendingVoice,
          config,
          logger,
          replyLimiter,
        });
      }
    } catch (err) {
      logger.error(`[qq] 消息处理异常：${err?.stack || err?.message || err}`);
    }
  });

  return {
    bot,
    replyLimiter,
    async start(signal) {
      try {
        await bot.start(signal);
      } catch (err) {
        logger.error(`[qq] 启动或运行失败：${describeSendError(err)}${err?.code ? ` code=${err.code}` : ''}`);
        throw err;
      }
    },
    stop() {
      bot.stop();
    },
  };
}
