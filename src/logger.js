import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

/** 从日志文本中抹掉已知密钥、Bearer 令牌与本机用户目录（避免日志/报错带出机主用户名） */
export function redactSecrets(text, secrets = []) {
  let out = String(text ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 4) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  out = out.replace(/\bBearer\s+(?!Bearer\b)(?!\[REDACTED\])[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
  out = out.replace(/([?&](?:access_token|token|key|secret)=)[^&\s]+/gi, '$1[REDACTED]');
  const homeValues = new Set();
  try {
    homeValues.add(os.homedir());
  } catch {
    // ignore
  }
  if (process.env.USERPROFILE) homeValues.add(process.env.USERPROFILE);
  if (process.env.HOME) homeValues.add(process.env.HOME);
  for (const home of homeValues) {
    if (!home || home.length < 4) continue;
    out = out.split(home).join('~');
    out = out.split(home.replace(/\\/g, '/')).join('~');
  }
  out = out.replace(/[A-Za-z]:\\Users\\[^\\\s"'<>|]+/gi, '~');
  out = out.replace(/\/Users\/[^/\s"'<>]+/g, '~');
  out = out.replace(/\/home\/[^/\s"'<>]+/g, '~');
  out = out.replace(/\/root(?=[/\s"'<>]|$)/g, '~');
  // 其余本机绝对路径（如 E:\repo\...、C:\CodeEnv\...）与本地 file:// URL 也不进日志
  out = out.replace(/(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'<>|]+/g, '<路径>');
  out = out.replace(/file:\/\/\/?[^\s"'<>]+/gi, '<路径>');
  return out;
}

function stringifyArg(arg) {
  if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
  if (typeof arg === 'string') return arg;
  if (typeof arg === 'undefined') return 'undefined';
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

/**
 * 轻量分级日志：同时输出到控制台与可选日志文件；写入前统一脱敏。
 * 与 @tencent-connect/qqbot-nodejs 的 Logger 接口兼容（info/error/warn/debug）。
 */
export function createLogger({ level = 'info', filePath = null, secrets = [], logContent = false } = {}) {
  const threshold = LEVELS[level] ?? LEVELS.info;
  const safeSecrets = (secrets ?? []).filter((s) => typeof s === 'string' && s.length >= 4);

  let stream = null;
  if (filePath) {
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      stream = fs.createWriteStream(filePath, { flags: 'a' });
      stream.on('error', () => {
        // 文件写入失败不应影响机器人运行
      });
    } catch {
      stream = null;
    }
  }

  function emit(lvl, prefix, args) {
    if (LEVELS[lvl] < threshold) return;
    const text = args.map(stringifyArg).join(' ');
    const clean = redactSecrets(prefix ? `${prefix} ${text}` : text, safeSecrets);
    const line = `[${new Date().toISOString()}] ${lvl.toUpperCase().padEnd(5)} ${clean}`;
    if (lvl === 'error' || lvl === 'warn') console.error(line);
    else console.log(line);
    if (stream) stream.write(`${line}\n`);
  }

  function make(prefix) {
    return {
      level,
      logContent,
      debug: (...args) => emit('debug', prefix, args),
      info: (...args) => emit('info', prefix, args),
      warn: (...args) => emit('warn', prefix, args),
      error: (...args) => emit('error', prefix, args),
      child: (scope) => make(prefix ? `${prefix} [${scope}]` : `[${scope}]`),
      close: () => {
        if (stream) {
          const s = stream;
          stream = null;
          s.end();
        }
      },
    };
  }

  return make('');
}
