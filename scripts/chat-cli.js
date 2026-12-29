#!/usr/bin/env node
import readline from 'node:readline/promises';
import { maskSecret, validateLlmConfig } from '../src/config.js';
import { loadAppEnv, createCoreServices } from '../src/app.js';
import { createLogger } from '../src/logger.js';
import { formatDrawResultCaption } from '../src/image-draw.js';

function parseArgs(argv) {
  let once = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--once') {
      once = argv[i + 1] ?? '';
      i += 1;
    }
  }
  return { once };
}

async function main() {
  const { envPath, hasEnvFile, config } = loadAppEnv();
  const missing = validateLlmConfig(config);
  if (missing.length > 0) {
    console.error(`本地对话无法启动：缺少 ${missing.join(', ')}。`);
    console.error(hasEnvFile ? `请编辑 ${envPath}。` : '请先把 .env.example 复制为 .env 并填写。');
    process.exitCode = 1;
    return;
  }

  // CLI 模式保持终端干净：只显示告警/错误，不写日志文件
  const logger = createLogger({
    level: 'warn',
    filePath: null,
    secrets: [config.llm.apiKey, config.qq.appSecret],
    logContent: false,
  });

  let brain;
  let persona;
  let core = null;
  try {
    core = createCoreServices({ config, logger });
    brain = core.brain;
    persona = await core.personaStore.get();
  } catch (err) {
    console.error(`初始化失败：${err?.message || err}`);
    process.exitCode = 1;
    return;
  }

  let counter = 0;
  async function send(text) {
    counter += 1;
    return brain.handle({
      platform: 'cli',
      scope: 'c2c',
      conversationId: 'cli-local',
      senderId: 'cli-local-user',
      senderName: '本地终端',
      content: text,
      messageId: `cli-${Date.now()}-${counter}`,
      mentioned: true,
    });
  }

  function formatResult(result, { empty = '（本轮没有回复）' } = {}) {
    const stickers = Array.isArray(result?.stickers) ? result.stickers : [];
    if (!result || (!result.reply && !result.sticker && stickers.length === 0 && !result.image?.path && !result.voice?.path)) {
      return empty;
    }
    const lines = [];
    if (result.reply) lines.push(result.reply);
    if (stickers.length > 0) {
      lines.push(`[表情包：${stickers.length}张原图（${stickers.map((s) => s.name).join('、')}）]`);
    } else if (result.sticker) {
      lines.push(`[表情包：${result.sticker.name}（${result.sticker.emotion || '其他'}）]`);
    } else if (result.image?.path) {
      lines.push(
        `[图片：${result.image.name || '图图'}（${result.image.width || '?'}×${result.image.height || '?'}）已保存：${result.image.path}]`,
      );
    } else if (result.voice?.path) {
      lines.push(`[翻唱语音：${result.voice.name || '唱歌'}（${result.voice.durationSec || '?'}秒）已保存：${result.voice.path}]`);
    }
    return lines.join('\n');
  }

  async function awaitPendingDraw(result) {
    if (!result?.pendingImage?.promise) return result;
    console.log('[画图] 本地后台渲染中，请稍候（可能需要数分钟）…');
    const rendered = await result.pendingImage.promise;
    return {
      ...result,
      reply: `${result.reply || ''}\n${formatDrawResultCaption(rendered)}\n[图片已保存：${rendered.path}]`.trim(),
    };
  }

  const { once } = parseArgs(process.argv.slice(2));
  if (once !== null) {
    try {
      const result = await awaitPendingDraw(await send(once));
      console.log(formatResult(result));
    } finally {
      core?.voice?.stop?.();
      core?.tts?.stop?.();
      core?.imageGenerator?.stop?.();
      core?.gpuScheduler?.stop?.();
    }
    return;
  }

  console.log(`MyBigFeiyu 本地对话 · 模型 ${config.llm.model} · 地址 ${config.llm.baseUrl} · Key ${maskSecret(config.llm.apiKey)}`);
  console.log(`人格：${persona.name}${persona.version ? `（${persona.version}）` : ''}；输入 /exit 退出，/reset 清空本地记忆。`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  process.once('SIGINT', () => rl.close());
  try {
    for (;;) {
      let line;
      try {
        line = await rl.question('你> ');
      } catch {
        break;
      }
      const text = line.trim();
      if (!text) continue;
      if (text === '/exit' || text === '/quit' || text === '/退出') break;
      let result;
      try {
        result = await awaitPendingDraw(await send(text));
      } catch (err) {
        console.log(`\n画图失败：${err?.message || err}\n`);
        continue;
      }
      if (result && (result.reply || result.sticker)) console.log(`\n大肥鱼> ${formatResult(result)}\n`);
      else console.log('\n（大肥鱼没有回复）\n');
    }
  } finally {
    rl.close();
    core?.voice?.stop?.();
    core?.tts?.stop?.();
    core?.imageGenerator?.stop?.();
    core?.gpuScheduler?.stop?.();
  }
}

main().catch((err) => {
  console.error(err?.stack || err);
  process.exitCode = 1;
});
