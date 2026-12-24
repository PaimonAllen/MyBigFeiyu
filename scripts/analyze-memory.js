#!/usr/bin/env node
/**
 * 手动立即分析最近 N 小时的聊天归档，更新各会话摘要、经验笔记与群友说话风格画像。
 * 用法：node scripts/analyze-memory.js [--hours 1]
 * 不改动定时分析器的 lastRunAt 状态（persistState=false），定时器仍会按自己的周期运行。
 */
import { validateLlmConfig } from '../src/config.js';
import { loadAppEnv, createLoggerFromConfig, createCoreServices } from '../src/app.js';
import { ChatArchive } from '../src/memory/chat-archive.js';

function parseHours(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--hours' && argv[i + 1] !== undefined) {
      const n = Number(argv[i + 1]);
      if (Number.isFinite(n) && n > 0 && n <= 168) return n;
    }
  }
  return 1;
}

async function main() {
  const { config } = loadAppEnv();
  const missing = validateLlmConfig(config);
  if (missing.length > 0) {
    console.error(`无法分析记忆：缺少 ${missing.join(', ')}（请检查 .env）`);
    process.exitCode = 1;
    return;
  }
  if (!config.chatArchiveEnabled) {
    console.error('CHAT_ARCHIVE_ENABLED=false，没有本地聊天归档可供分析。');
    process.exitCode = 1;
    return;
  }
  const hours = parseHours(process.argv.slice(2));
  const logger = createLoggerFromConfig(config);
  const core = createCoreServices({ config, logger });
  // 如果关闭了每小时分析，手动脚本仍可独立读取归档分析（不改配置）
  const untilMs = Date.now();
  const sinceMs = untilMs - hours * 3600_000;
  if (!core.memoryAnalyzer.enabled) {
    logger.info('[memory] MEMORY_ANALYSIS_ENABLED=false：仍按手动请求分析一次');
    core.memoryAnalyzer.enabled = true;
  }
  // 手动脚本可能在机器人运行时执行：启用写入前重读，避免覆盖期间新增的会话消息
  core.memoryAnalyzer.freshBeforeSave = true;
  try {
    const stats = await core.memoryAnalyzer.runOnce({ sinceMs, untilMs, persistState: false });
    console.log(`分析完成（最近 ${hours} 小时）：`);
    console.log(JSON.stringify(stats, null, 2));
  } finally {
    logger.close();
  }
}

main().catch((err) => {
  console.error(err?.stack || err);
  process.exitCode = 1;
});
