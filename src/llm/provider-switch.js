import fs from 'node:fs';
import path from 'node:path';
import { ROOT_DIR, loadConfig, parseEnvText, validateLlmConfig } from '../config.js';
import { LLMError, OpenCodeClient } from './opencode-client.js';

/**
 * 写入 .env 时的值格式化：安全值不加引号，其余用双引号并转义，
 * 保证 parseEnvText 能无损读回（尤其是含引号的 OPENCODE_EXTRA_HEADERS JSON）。
 */
export function formatEnvValue(value) {
  const text = value === undefined || value === null ? '' : String(value);
  if (text === '') return '';
  if (/^[^\s"'#\\]+$/.test(text)) return text;
  return `"${text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')}"`;
}

/**
 * 只更新指定键，保留原 .env 的注释、顺序、其它键与换行风格（CRLF/LF）。
 * 同名重复键会一起更新，避免旧行覆盖新值。
 */
export function upsertEnvText(rawText, updates = {}) {
  const original = String(rawText ?? '');
  const newline = original.includes('\r\n') ? '\r\n' : '\n';
  const hadTrailingNewline = original.length === 0 ? true : /(?:\r?\n)$/.test(original);
  const lines = original === '' ? [] : original.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '' && hadTrailingNewline) lines.pop();

  const pending = new Map();
  for (const [key, value] of Object.entries(updates)) {
    pending.set(key, value === undefined || value === null ? '' : String(value));
  }
  const seen = new Set();
  const out = [];
  for (const line of lines) {
    const match = line.match(/^\s*(export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (!match) {
      out.push(line);
      continue;
    }
    const key = match[2];
    if (!pending.has(key)) {
      out.push(line);
      continue;
    }
    out.push(`${match[1] || ''}${key}=${formatEnvValue(pending.get(key))}`);
    seen.add(key);
  }
  const missing = [...pending.keys()].filter((key) => !seen.has(key));
  for (const key of missing) out.push(`${key}=${formatEnvValue(pending.get(key))}`);

  let result = out.join(newline);
  if (out.length > 0 && (hadTrailingNewline || missing.length > 0)) result += newline;
  return result;
}

export function writeFileAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(
    dir,
    `.${path.basename(filePath)}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  );
  try {
    fs.writeFileSync(tmpPath, content, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try {
      fs.rmSync(tmpPath, { force: true });
    } catch {
      // ignore cleanup failure
    }
    throw err;
  }
}

export function snapshotEnvFile(envPath) {
  const existed = fs.existsSync(envPath);
  return { existed, raw: existed ? fs.readFileSync(envPath, 'utf8') : null };
}

export function restoreEnvSnapshot(envPath, snapshot) {
  if (!snapshot) return;
  if (snapshot.existed) writeFileAtomic(envPath, snapshot.raw ?? '');
  else fs.rmSync(envPath, { force: true });
}

/**
 * 用新配置真实请求一次 chat/completions，确认鉴权、地址、模型与请求头适配都可用。
 * 强制 maxRetries=0/低上限，失败时由调用方自动回滚。
 */
export async function testLlmFeasibility({
  llm,
  fetchImpl = globalThis.fetch,
  timeoutMs = 30000,
  maxTokens = 64,
  maxRetries = 0,
  logger = null,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  const client = new OpenCodeClient({
    apiKey: llm.apiKey,
    baseUrl: llm.baseUrl,
    model: llm.model,
    temperature: 0,
    maxTokens,
    timeoutMs,
    maxRetries: Math.max(0, Math.min(Number(maxRetries) || 0, 2)),
    extraBody: llm.extraBody ?? null,
    authHeader: llm.authHeader,
    authScheme: llm.authScheme,
    extraHeaders: llm.extraHeaders,
    sessionHeader: llm.sessionHeader,
    logger,
    fetchImpl,
    sleep,
  });
  const startedAt = Date.now();
  const result = await client.chat([{ role: 'user', content: '只回复：OK' }], {
    temperature: 0,
    maxTokens,
    timeoutMs,
    purpose: 'switch-test',
    sessionId: 'mybigfeiyu-switch-test',
  });
  const latencyMs = Date.now() - startedAt;
  const hasContent =
    Boolean(result.text) || (Array.isArray(result.toolCalls) && result.toolCalls.length > 0);
  if (!hasContent) {
    throw new LLMError(
      `接口连通但模型没有返回可用内容${result.finishReason ? `（finish_reason=${result.finishReason}）` : ''}，请检查模型名或网关响应格式`,
      { code: 'EMPTY_RESPONSE' },
    );
  }
  return { ...result, latencyMs };
}

/**
 * 写入候选 .env → 用候选配置真实测试；失败/异常时自动恢复原 .env（字节级）。
 * 成功保留新 .env；返回测试结果与候选配置。
 */
export async function switchLlmProviderConfig({
  envPath,
  updates,
  rootDir = ROOT_DIR,
  snapshot = undefined,
  test = testLlmFeasibility,
  fetchImpl = undefined,
  timeoutMs = 30000,
  maxTokens = 64,
  maxRetries = 0,
  logger = null,
  sleep = undefined,
} = {}) {
  const before = snapshot || snapshotEnvFile(envPath);
  const candidateText = upsertEnvText(before.raw ?? '', updates);
  const candidateConfig = loadConfig({ env: parseEnvText(candidateText), rootDir });
  const missing = validateLlmConfig(candidateConfig);
  if (missing.length > 0) {
    throw new Error(`新配置不完整：缺少 ${missing.join(', ')}`);
  }

  writeFileAtomic(envPath, candidateText);
  let testResult;
  try {
    testResult =
      test === testLlmFeasibility
        ? await testLlmFeasibility({
            llm: candidateConfig.llm,
            fetchImpl,
            timeoutMs,
            maxTokens,
            maxRetries,
            logger,
            sleep,
          })
        : await test(candidateConfig, { envPath, candidateText });
  } catch (err) {
    let rollbackError = null;
    try {
      restoreEnvSnapshot(envPath, before);
    } catch (restoreErr) {
      rollbackError = restoreErr;
    }
    const wrapped = new Error(`切换后可行性测试失败：${err?.message || err}`, { cause: err });
    wrapped.name = 'SwitchLlmError';
    wrapped.code = err?.code || 'SWITCH_TEST_FAILED';
    wrapped.status = err?.status || 0;
    wrapped.rolledBack = !rollbackError;
    wrapped.rollbackError = rollbackError;
    throw wrapped;
  }
  return { config: candidateConfig, envText: candidateText, testResult, snapshot: before };
}
