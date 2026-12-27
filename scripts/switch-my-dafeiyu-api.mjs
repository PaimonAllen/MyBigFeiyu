#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import {
  DEFAULT_PROVIDER_ID,
  LLM_PROVIDER_PRESETS,
  buildProviderEnv,
  getProviderPreset,
  isValidHeaderName,
  normalizeAuthScheme,
  normalizeExtraHeaders,
  normalizeProviderBaseUrl,
  parseExtraHeadersText,
} from '../src/llm/provider-presets.js';
import {
  restoreEnvSnapshot,
  snapshotEnvFile,
  switchLlmProviderConfig,
} from '../src/llm/provider-switch.js';
import {
  ROOT_DIR,
  loadConfig,
  maskSecret,
  parseEnvText,
} from '../src/config.js';
import { restartBot } from '../src/bot-restart.js';

const RESTART_TIMEOUT_MS = 45000;

function samePath(a, b) {
  const left = path.resolve(a);
  const right = path.resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

function printHelp() {
  console.log(`MyBigFeiyu 模型服务商交互式切换

用法：
  npm run switch-my-dafeiyu-api
  node scripts/switch-my-dafeiyu-api.mjs [选项]

流程：
  1. 选择服务商（OpenAI / OpenCode / OpenRouter / 自定义 OpenAI 兼容网关等）
  2. 按服务商自动适配请求头（认证头、Bearer/原始 Key、附加头、OpenCode 会话头）
  3. 交互输入 API Key（终端不回显，不写入日志或命令行参数）
  4. 写入 .env 并真实请求一次 /chat/completions 测试可行性
  5. 测试失败自动回滚到切换前的 .env 与 API 配置
  6. 自动重启机器人并等待 QQ 网关 READY；重启失败会回滚 .env 并重启原配置

选项：
  --provider <编号/ID>   跳过服务商菜单（如 openai、opencode、custom）
  --base-url <URL>       直接指定 Base URL（跳过该提示）
  --model <名称>         直接指定模型 ID（跳过该提示）
  --dotenv <路径>        操作指定 .env 文件（默认项目根目录 .env）
  --no-restart           只切换配置，不自动重启机器人
  -h, --help             显示本帮助`);
}

function parseArgs(argv) {
  const opts = {
    envFile: path.join(ROOT_DIR, '.env'),
    provider: '',
    baseUrl: '',
    model: '',
    noRestart: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--no-restart') opts.noRestart = true;
    else if (arg === '--provider') opts.provider = String(argv[++i] ?? '').trim();
    else if (arg === '--base-url') opts.baseUrl = String(argv[++i] ?? '').trim();
    else if (arg === '--model') opts.model = String(argv[++i] ?? '').trim();
    else if (arg === '--dotenv') opts.envFile = path.resolve(process.cwd(), String(argv[++i] ?? ''));
    else throw new Error(`未知参数：${arg}（用 --help 查看用法）`);
  }
  return opts;
}

function readSecretTty(promptText) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    let value = '';
    let done = false;
    let escape = false;
    stdout.write(promptText);
    const wasRaw = stdin.isRaw;
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.removeListener('end', onEnd);
      try {
        stdin.setRawMode(Boolean(wasRaw));
      } catch {
        // ignore
      }
      stdin.pause();
    };
    const finish = (result) => {
      if (done) return;
      done = true;
      cleanup();
      stdout.write('\n');
      resolve(result);
    };
    const onEnd = () => finish(value);
    const onData = (chunk) => {
      if (done) return;
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      for (const ch of text) {
        if (done) break;
        if (ch === '\u0003') {
          cleanup();
          stdout.write('\n');
          process.exit(130);
        }
        if (escape) {
          if (/[A-Za-z~]/.test(ch)) escape = false;
          continue;
        }
        if (ch === '\u001b') {
          escape = true;
          continue;
        }
        if (ch === '\r' || ch === '\n') {
          finish(value);
          break;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
            stdout.write('\b \b');
          }
          continue;
        }
        if (ch < ' ') continue;
        value += ch;
        stdout.write('*');
      }
    };
    try {
      stdin.setRawMode(true);
    } catch {
      // ignore
    }
    stdin.resume();
    stdin.on('data', onData);
    stdin.on('end', onEnd);
  });
}

function createPrompter() {
  if (!process.stdin.isTTY) {
    const raw = fs.readFileSync(0, 'utf8');
    const lines = raw.split(/\r?\n/);
    let index = 0;
    const take = (question, { secret = false } = {}) => {
      process.stdout.write(question);
      if (index >= lines.length) {
        process.stdout.write('\n');
        throw new Error('输入已结束（EOF）');
      }
      const value = lines[index++];
      if (secret) process.stdout.write(value.trim() ? '********\n' : '\n');
      else process.stdout.write(`${value.trim()}\n`);
      return value.trim();
    };
    return {
      ask: async (question) => take(question),
      askSecret: async (question) => take(question, { secret: true }),
      close: () => {},
    };
  }

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let closed = false;
  const closeRl = () => {
    if (!closed) {
      closed = true;
      rl.close();
    }
  };
  return {
    ask: async (question) => {
      if (closed) throw new Error('输入流已关闭');
      const onSigint = () => {
        closeRl();
        process.exit(130);
      };
      rl.once('SIGINT', onSigint);
      try {
        return (await rl.question(question)).trim();
      } catch {
        throw new Error('已取消输入');
      } finally {
        rl.removeListener('SIGINT', onSigint);
      }
    },
    askSecret: async (question) => {
      closeRl();
      return (await readSecretTty(question)).trim();
    },
    close: () => {
      if (!closed) {
        closed = true;
        rl.close();
      }
    },
  };
}

function resolveCurrentProvider(env) {
  const explicit = String(env.OPENCODE_PROVIDER ?? '').trim();
  if (explicit) {
    const preset = getProviderPreset(explicit);
    if (preset) return preset;
    return { id: explicit, label: `${explicit}（未知预设）`, sessionHeader: '' };
  }
  return getProviderPreset(DEFAULT_PROVIDER_ID);
}

function isValidHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

function describeAuthHeader(envUpdates) {
  const header = envUpdates.OPENCODE_AUTH_HEADER || 'Authorization';
  const scheme = envUpdates.OPENCODE_AUTH_SCHEME || '';
  return `${header}: ${scheme ? `${scheme} <Key>` : '<Key>'}`;
}

function describeExtraHeaders(envUpdates) {
  if (!envUpdates.OPENCODE_EXTRA_HEADERS) return '';
  try {
    const parsed = JSON.parse(envUpdates.OPENCODE_EXTRA_HEADERS);
    return Object.entries(parsed)
      .map(([name, value]) => `${name}: ${value}`)
      .join('；');
  } catch {
    return envUpdates.OPENCODE_EXTRA_HEADERS;
  }
}

function redactSecret(text, secret) {
  const value = String(text ?? '');
  if (!secret) return value;
  return value.split(String(secret)).join('***');
}

function printFailureHint(err) {
  if (err?.status === 401 || err?.status === 403 || err?.code === 'AUTH') {
    console.log('排查：确认 API Key 属于该服务商、未过期、没有多余空格，且账号有该模型权限。');
  } else if (err?.status === 404 || err?.code === 'NOT_FOUND') {
    console.log('排查：检查 Base URL 与模型 ID 是否匹配（OpenAI 官方为 https://api.openai.com/v1）。');
  } else if (err?.status === 429 || err?.code === 'RATE_LIMIT') {
    console.log('排查：限流或余额/额度不足，稍后重试或检查服务商控制台。');
  } else if (err?.code === 'NETWORK' || err?.code === 'TIMEOUT') {
    console.log('排查：检查网络/代理能否访问该 Base URL，或地址是否写错。');
  } else if (err?.code === 'BAD_JSON') {
    console.log('排查：该地址可能不是 OpenAI 兼容 /chat/completions 接口，检查 Base URL。');
  } else if (err?.code === 'EMPTY_RESPONSE') {
    console.log('排查：接口可连通但模型未返回文本，确认模型 ID 可用且不是仅推理/仅工具模型。');
  }
}

async function selectProvider(prompter, opts) {
  if (opts.provider) {
    const byNumber = /^\d+$/.test(opts.provider)
      ? LLM_PROVIDER_PRESETS[Number(opts.provider) - 1]
      : null;
    const preset = byNumber || getProviderPreset(opts.provider);
    if (!preset) throw new Error(`未知服务商：${opts.provider}`);
    return preset;
  }

  console.log('\n选择模型服务商（均使用 OpenAI 兼容 /chat/completions）：');
  LLM_PROVIDER_PRESETS.forEach((preset, index) => {
    console.log(`  ${String(index + 1).padStart(2, '0')}. ${preset.label}`);
  });
  console.log('   0. 取消');

  for (;;) {
    const answer = await prompter.ask('请输入编号或名称（直接回车取消）：');
    if (!answer || answer === '0' || /^(q|quit|cancel|取消)$/i.test(answer)) return null;
    if (/^\d+$/.test(answer)) {
      const preset = LLM_PROVIDER_PRESETS[Number(answer) - 1];
      if (preset) return preset;
    } else {
      const preset = getProviderPreset(answer);
      if (preset) return preset;
    }
    console.log('无效选择，请重新输入编号或服务商名称。');
  }
}

async function askWithValidation(prompter, promptText, defaultValue, validate, errorMessage) {
  for (;;) {
    const answer = await prompter.ask(promptText);
    const value = answer === '' && defaultValue !== undefined ? defaultValue : answer;
    const error = validate(value);
    if (!error) return value;
    console.log(error || errorMessage);
  }
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err?.message || String(err));
    process.exitCode = 1;
    return;
  }
  if (opts.help) {
    printHelp();
    return;
  }

  const envPath = opts.envFile;
  const hasEnvFile = fs.existsSync(envPath);
  const currentRaw = hasEnvFile ? fs.readFileSync(envPath, 'utf8') : '';
  const currentEnv = parseEnvText(currentRaw);
  const currentProvider = resolveCurrentProvider(currentEnv);
  const currentKey = String(currentEnv.OPENCODE_API_KEY ?? '').trim();
  const currentBase = String(currentEnv.OPENCODE_BASE_URL ?? '').trim();
  const currentModel = String(currentEnv.OPENCODE_MODEL ?? '').trim();
  const currentAuthHeader = String(currentEnv.OPENCODE_AUTH_HEADER ?? '').trim();
  const currentSessionHeader = String(currentEnv.OPENCODE_SESSION_HEADER ?? '').trim();
  const currentExtraHeadersText = (() => {
    const raw = String(currentEnv.OPENCODE_EXTRA_HEADERS ?? '').trim();
    if (!raw) return '';
    try {
      const parsed = normalizeExtraHeaders(JSON.parse(raw));
      return Object.entries(parsed)
        .map(([name, value]) => `${name}: ${value}`)
        .join('; ');
    } catch {
      return '';
    }
  })();

  console.log('MyBigFeiyu · 模型服务商切换');
  console.log(`目标配置文件：${envPath}${hasEnvFile ? '' : '（不存在，将在测试通过后创建）'}`);
  console.log(`当前服务商：${currentProvider.label}`);
  console.log(`当前 Base URL：${currentBase || '（未设置）'}`);
  console.log(`当前模型：${currentModel || '（未设置）'}`);
  console.log(`当前 API Key：${maskSecret(currentKey)}`);

  const prompter = createPrompter();
  let switching = false;
  let snapshot = null;
  let activeSecret = '';
  const onSignal = (signal) => {
    if (switching && snapshot) {
      try {
        restoreEnvSnapshot(envPath, snapshot);
        console.log(`\n收到 ${signal}，已恢复切换前的 .env。`);
      } catch (err) {
        console.error(`\n收到 ${signal}，但恢复 .env 失败：${err?.message || err}`);
      }
    }
    process.exit(130);
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);

  try {
    const preset = await selectProvider(prompter, opts);
    if (!preset) {
      console.log('已取消，未修改 .env。');
      return;
    }
    const sameAsCurrent = preset.id === currentProvider.id;

    const defaultBaseUrl =
      opts.baseUrl ||
      (sameAsCurrent && currentBase ? currentBase : preset.baseUrl || '');
    let baseUrl = defaultBaseUrl;
    if (!opts.baseUrl) {
      const customFlow = preset.customFlow;
      const hint = customFlow === 'azure'
        ? '（Azure 资源部署地址，需含 ?api-version=，如 https://资源名.openai.azure.com/openai/deployments/部署名?api-version=2024-10-21）'
        : customFlow === 'custom'
          ? '（OpenAI 兼容网关的 /v1 地址，如 https://api.example.com/v1）'
          : '';
      const prompt = hint
        ? `Base URL${hint}${defaultBaseUrl ? `，回车使用 ${defaultBaseUrl}` : ''}：`
        : `Base URL（回车使用 ${defaultBaseUrl || '无'}）：`;
      baseUrl = await askWithValidation(
        prompter,
        prompt,
        defaultBaseUrl,
        (value) => {
          if (!value) return 'Base URL 不能为空，请重新输入。';
          if (!isValidHttpUrl(value)) return 'Base URL 必须是 http:// 或 https:// 开头的合法地址。';
          return '';
        },
        'Base URL 无效。',
      );
    }
    if (!isValidHttpUrl(baseUrl)) {
      throw new Error(`Base URL 无效：${baseUrl}`);
    }
    baseUrl = normalizeProviderBaseUrl(baseUrl);

    const fallbackModelDefault =
      preset.defaultModel || (preset.customFlow === 'azure' ? 'gpt-4o-mini' : '');
    const defaultModel =
      opts.model || (sameAsCurrent && currentModel ? currentModel : fallbackModelDefault);
    let model = defaultModel;
    if (!opts.model) {
      model = await askWithValidation(
        prompter,
        `模型 ID${defaultModel ? `（回车使用 ${defaultModel}）` : '（如 gpt-4o-mini / deepseek-chat，请按服务商控制台填写）'}：`,
        defaultModel,
        (value) => (value ? '' : '模型 ID 不能为空，请重新输入。'),
        '模型 ID 无效。',
      );
    }
    if (!model) throw new Error('模型 ID 不能为空');

    let authHeader = undefined;
    let authScheme = undefined;
    let extraHeaders = undefined;
    let sessionHeader = undefined;

    if (preset.customFlow === 'custom') {
      const defaultAuthHeader =
        sameAsCurrent && currentAuthHeader ? currentAuthHeader : preset.authHeader || 'Authorization';
      const headerInput = await askWithValidation(
        prompter,
        `鉴权请求头名称（回车使用 ${defaultAuthHeader}；如 Authorization 或 api-key）：`,
        defaultAuthHeader,
        (value) => (isValidHeaderName(value) ? '' : '请求头名称无效（只能包含字母、数字和常见符号，不能有空格）。'),
        '请求头名称无效。',
      );
      authHeader = headerInput;

      const currentSchemeDesc =
        currentEnv.OPENCODE_AUTH_SCHEME === undefined
          ? ''
          : normalizeAuthScheme(currentEnv.OPENCODE_AUTH_SCHEME, '') === ''
            ? 'raw'
            : normalizeAuthScheme(currentEnv.OPENCODE_AUTH_SCHEME, '');
      const defaultScheme =
        sameAsCurrent && currentSchemeDesc ? currentSchemeDesc : preset.authScheme || 'Bearer';
      const schemeInput = await askWithValidation(
        prompter,
        `鉴权方案（Bearer；直接放原始 Key 请填 raw；回车使用 ${defaultScheme || 'raw'}）：`,
        defaultScheme,
        (value) => {
          const normalized = normalizeAuthScheme(value, '');
          if (normalized && /\s/.test(normalized)) return '鉴权方案不能包含空格（例如 Bearer、Token 或 raw）。';
          return '';
        },
        '鉴权方案无效。',
      );
      authScheme = normalizeAuthScheme(schemeInput, '');

      const defaultExtra =
        sameAsCurrent && currentExtraHeadersText ? currentExtraHeadersText : '';
      const extraInput = await askWithValidation(
        prompter,
        `额外请求头（可选，格式 Name: Value; Name2: Value2${defaultExtra ? `，回车沿用 ${defaultExtra}` : '，回车跳过'}）：`,
        defaultExtra,
        (value) => {
          if (!value) return '';
          const { invalid } = parseExtraHeadersText(value);
          return invalid.length > 0 ? `请求头格式无效：${invalid.join(' / ')}` : '';
        },
        '额外请求头无效。',
      );
      extraHeaders = parseExtraHeadersText(extraInput).headers;

      const defaultSession =
        sameAsCurrent && currentSessionHeader && !/^(none|off|no)$/i.test(currentSessionHeader)
          ? currentSessionHeader
          : preset.sessionHeader || '';
      const sessionInput = await askWithValidation(
        prompter,
        `会话标识请求头（可选，如 x-opencode-session；回车${defaultSession ? `使用 ${defaultSession}` : '不发送'}）：`,
        defaultSession,
        (value) => {
          if (!value) return '';
          const normalized = /^(none|off|no)$/i.test(value) ? '' : value;
          return normalized && !isValidHeaderName(normalized) ? '会话请求头名称无效。' : '';
        },
        '会话请求头名称无效。',
      );
      sessionHeader = /^(none|off|no)$/i.test(sessionInput) ? '' : sessionInput;
    }

    const canReuseKey = sameAsCurrent && Boolean(currentKey);
    let apiKey = '';
    for (;;) {
      const reuseHint = canReuseKey ? `，直接回车沿用当前 Key（${maskSecret(currentKey)}）` : '';
      const input = await prompter.askSecret(
        `请输入「${preset.label}」的 API Key（输入不回显${reuseHint}）：`,
      );
      activeSecret = input || (canReuseKey ? currentKey : '');
      if (!activeSecret) {
        console.log('API Key 不能为空，请重新输入。');
        continue;
      }
      if (/\s/.test(activeSecret)) {
        console.log('API Key 不应包含空白字符，请重新输入。');
        activeSecret = '';
        continue;
      }
      apiKey = activeSecret;
      break;
    }

    const updates = buildProviderEnv({
      providerId: preset.id,
      apiKey,
      baseUrl,
      model,
      ...(preset.customFlow === 'custom'
        ? { authHeader, authScheme, extraHeaders, sessionHeader }
        : {}),
    });
    if (!updates.OPENCODE_BASE_URL) throw new Error('Base URL 不能为空');
    if (!updates.OPENCODE_MODEL) throw new Error('模型 ID 不能为空');

    const effectiveCurrentBase = currentBase || (currentProvider.baseUrl ?? '');
    const effectiveCurrentModel = currentModel || (currentProvider.defaultModel ?? '');
    const configChanged =
      preset.id !== currentProvider.id ||
      updates.OPENCODE_BASE_URL !== effectiveCurrentBase ||
      updates.OPENCODE_MODEL !== effectiveCurrentModel;
    if (configChanged) {
      updates.OPENCODE_JUDGE_MODEL = '';
      updates.OPENCODE_SUMMARY_MODEL = '';
    }

    console.log('\n即将切换为：');
    console.log(`  服务商：${preset.label}（${preset.id}）`);
    console.log(`  Base URL：${updates.OPENCODE_BASE_URL}`);
    console.log(`  模型：${updates.OPENCODE_MODEL}`);
    console.log(`  鉴权请求头：${describeAuthHeader(updates)}`);
    const extraDesc = describeExtraHeaders(updates);
    console.log(`  附加请求头：${extraDesc || '无'}`);
    console.log(
      `  会话请求头：${updates.OPENCODE_SESSION_HEADER ? `${updates.OPENCODE_SESSION_HEADER}: <会话ID>` : '不发送'}`,
    );
    console.log(`  API Key：${maskSecret(apiKey)}`);
    if (configChanged && (currentEnv.OPENCODE_JUDGE_MODEL || currentEnv.OPENCODE_SUMMARY_MODEL)) {
      console.log('  已清空 OPENCODE_JUDGE_MODEL / OPENCODE_SUMMARY_MODEL（避免沿用旧服务商模型名）');
    }
    if (String(currentEnv.OPENCODE_EXTRA_BODY ?? '').trim()) {
      console.log('  提示：OPENCODE_EXTRA_BODY 将原样保留；若新服务商报参数错误请手动清空');
    }

    snapshot = snapshotEnvFile(envPath);
    switching = true;
    console.log('\n正在写入新配置并真实请求测试可行性…');
    const result = await switchLlmProviderConfig({
      envPath,
      updates,
      rootDir: ROOT_DIR,
      snapshot,
    });
    const test = result.testResult || {};
    const reply = test.text ? `「${test.text.slice(0, 40)}」` : '（工具调用）';
    console.log(
      `\n✅ 可行性测试通过（${test.latencyMs ?? '?'}ms，返回${reply}，模型 ${test.model || updates.OPENCODE_MODEL}）`,
    );

    const projectEnvPath = path.join(ROOT_DIR, '.env');
    const autoRestart = !opts.noRestart && samePath(envPath, projectEnvPath);
    if (!autoRestart) {
      switching = false;
      console.log(`✅ 已切换 MyBigFeiyu 到「${preset.label}」并更新 ${envPath}`);
      if (opts.noRestart) {
        console.log('   已跳过自动重启（--no-restart）；需要时请手动重启机器人。');
      } else {
        console.log('   当前操作的 .env 不是项目根目录配置，未自动重启机器人。');
      }
      return;
    }

    console.log('\n正在自动重启机器人并等待 QQ 网关就绪…');
    let restarted = null;
    let restartError = null;
    try {
      restarted = await restartBot({
        rootDir: ROOT_DIR,
        dataDir: result.config.dataDir,
        timeoutMs: RESTART_TIMEOUT_MS,
      });
    } catch (err) {
      restartError = err;
    }

    if (!restartError) {
      switching = false;
      const replaceNote = restarted.restarted
        ? `替换旧进程 ${restarted.previousPids.join(', ')}`
        : '此前未运行';
      console.log(`✅ 已自动重启机器人（PID ${restarted.pid}，网关已 READY，${replaceNote}）`);
      console.log(`✅ 已切换 MyBigFeiyu 到「${preset.label}」并更新 ${envPath}`);
      console.log('   新配置已生效。');
      return;
    }

    switching = false;
    let restartMessage = String(restartError?.message || restartError);
    for (const secret of [activeSecret, currentKey]) {
      if (secret) restartMessage = redactSecret(restartMessage, secret);
    }
    console.error(`\n❌ 机器人重启未完成：${restartMessage}`);
    let restored = false;
    try {
      restoreEnvSnapshot(envPath, snapshot);
      restored = true;
    } catch (restoreErr) {
      let restoreMessage = String(restoreErr?.message || restoreErr);
      for (const secret of [activeSecret, currentKey]) {
        if (secret) restoreMessage = redactSecret(restoreMessage, secret);
      }
      console.error(`⚠ 恢复原 .env 失败：${restoreMessage}`);
    }
    if (restored) {
      console.error(
        `↩ 已自动回滚 ${envPath} 到切换前的配置（${currentProvider.label} / ${currentBase || '默认地址'} / ${currentModel || '默认模型'}）。`,
      );
    }
    const oldConfig = snapshot.existed
      ? loadConfig({ env: parseEnvText(snapshot.raw ?? ''), rootDir: ROOT_DIR })
      : null;
    if (restartError?.wasRunning && restored && oldConfig) {
      console.error('   正在用原配置重新启动机器人…');
      try {
        const oldRestart = await restartBot({
          rootDir: ROOT_DIR,
          dataDir: oldConfig.dataDir,
          timeoutMs: RESTART_TIMEOUT_MS,
        });
        console.error(`↩ 已用原配置重启机器人（PID ${oldRestart.pid}，网关已 READY）。`);
      } catch (oldErr) {
        let oldMessage = String(oldErr?.message || oldErr);
        for (const secret of [activeSecret, currentKey]) {
          if (secret) oldMessage = redactSecret(oldMessage, secret);
        }
        console.error(`⚠ 用原配置重启机器人也未就绪：${oldMessage}`);
      }
    } else if (restartError?.wasRunning && !restored) {
      console.error('⚠ 旧机器人已停止，且 .env 未恢复，请手动检查后重启。');
    } else if (restartError?.stage === 'detect') {
      console.error('   未能检测当前机器人进程，原进程可能仍在运行；请手动确认后再重启。');
    } else if (!restartError?.wasRunning) {
      console.error('   切换前没有运行中的机器人，无需恢复旧进程。');
    }
    process.exitCode = 1;
    return;
  } catch (err) {
    switching = false;
    let message = String(err?.message || err);
    for (const secret of [activeSecret, currentKey]) {
      if (secret) message = redactSecret(message, secret);
    }
    console.error(`\n❌ 切换失败：${message}`);
    if (err?.rolledBack === true) {
      console.error(
        `↩ 已自动回滚 ${envPath} 到切换前的配置（${currentProvider.label} / ${currentBase || '默认地址'} / ${currentModel || '默认模型'}）。`,
      );
      printFailureHint(err);
      process.exitCode = 1;
    } else if (err?.rolledBack === false) {
      console.error(
        `⚠ 自动回滚失败：${err?.rollbackError?.message || '未知错误'}。请立即手动检查 ${envPath}。`,
      );
      process.exitCode = 1;
    } else {
      console.error('未修改 .env。');
      process.exitCode = 1;
    }
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    prompter.close();
  }
}

await main();
