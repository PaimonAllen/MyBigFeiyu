#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {
  isPlaceholder,
  maskSecret,
  validateLlmConfig,
  validateQqConfig,
} from '../src/config.js';
import { loadAppEnv } from '../src/app.js';
import { OpenCodeClient, resolveChatCompletionsUrl } from '../src/llm/opencode-client.js';
import { getProviderLabel } from '../src/llm/provider-presets.js';
import { parsePersonaDocument } from '../src/persona.js';

const args = new Set(process.argv.slice(2));
const wantModels = args.has('--models');
const online = args.has('--online') || wantModels;

const problems = [];
const ok = (label, detail = '') => console.log(`  [✓] ${label}${detail ? `：${detail}` : ''}`);
const bad = (label, detail = '') => {
  problems.push(label);
  console.log(`  [✗] ${label}${detail ? `：${detail}` : ''}`);
};
const warn = (label, detail = '') => console.log(`  [!] ${label}${detail ? `：${detail}` : ''}`);

function checkNode() {
  const major = Number(process.versions.node.split('.')[0]);
  if (major >= 20) ok('Node.js', `v${process.versions.node}`);
  else bad('Node.js 版本过低', `当前 v${process.versions.node}，需要 >= 20`);
}

async function checkQqCredentialsOnline(config) {
  const url = `${config.qq.tokenBaseUrl.replace(/\/+$/, '')}/app/getAppAccessToken`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appId: config.qq.appId, clientSecret: config.qq.appSecret }),
      signal: controller.signal,
    });
    const raw = await response.text();
    let data = null;
    try {
      data = JSON.parse(raw);
    } catch {
      data = null;
    }
    if (data?.access_token) {
      ok('QQ 凭证在线校验', `已获取 access_token（有效期约 ${data.expires_in ?? '?'} 秒）`);
      return true;
    }
    const code = data?.code ?? '';
    const message = data?.message || raw.slice(0, 200);
    let hint = '';
    if (String(code) === '100016' || /secret/i.test(String(message))) hint = '（AppID/AppSecret 不匹配，检查 .env）';
    else if (String(code) === '100007' || /appid/i.test(String(message))) hint = '（AppID 无效或机器人状态异常）';
    else if (String(code) === '100001') hint = '（请求太频繁，稍后再试）';
    bad('QQ 凭证在线校验', `HTTP ${response.status} code=${code || '?'} ${message}${hint}`);
    return false;
  } catch (err) {
    bad('QQ 凭证在线校验', `网络错误：${err?.name === 'AbortError' ? '超时' : err?.message || err}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  const { envPath, hasEnvFile, config } = loadAppEnv();

  console.log('MyBigFeiyu 诊断\n');
  console.log('基础环境');
  checkNode();
  if (hasEnvFile) ok('.env', envPath);
  else warn('.env 未找到', `当前只读环境变量；可执行 Copy-Item .env.example .env 后填写`);

  console.log('\nQQ 官方机器人');
  const missingQq = validateQqConfig(config);
  if (isPlaceholder(config.qq.appId)) bad('QQ_APP_ID', '未填写');
  else ok('QQ_APP_ID', config.qq.appId);
  if (isPlaceholder(config.qq.appSecret)) bad('QQ_APP_SECRET', '未填写');
  else ok('QQ_APP_SECRET', maskSecret(config.qq.appSecret));
  if (missingQq.length === 0) {
    ok('QQ 传输方式', config.qq.transport);
    if (config.qq.transport === 'webhook') {
      warn('Webhook 模式', `需要公网 HTTPS 地址转发到 127.0.0.1:${config.qq.webhook.port}${config.qq.webhook.path}`);
    }
    console.log(`       API 地址：${config.qq.apiBaseUrl}`);
    console.log(`       Token 地址：${config.qq.tokenBaseUrl}`);
  }

  console.log('\n模型 API（OpenCode / OpenAI 兼容）');
  const missingLlm = validateLlmConfig(config);
  console.log(`       服务商：${getProviderLabel(config.llm.provider)}（${config.llm.provider}）`);
  if (isPlaceholder(config.llm.apiKey)) bad('OPENCODE_API_KEY', '未填写');
  else ok('OPENCODE_API_KEY', maskSecret(config.llm.apiKey));
  if (isPlaceholder(config.llm.baseUrl)) bad('OPENCODE_BASE_URL', '未填写');
  else {
    ok('OPENCODE_BASE_URL', config.llm.baseUrl);
    try {
      console.log(`       Chat 地址：${resolveChatCompletionsUrl(config.llm.baseUrl)}`);
    } catch (err) {
      bad('模型 API 地址无效', err?.message || String(err));
    }
  }
  if (isPlaceholder(config.llm.model)) bad('OPENCODE_MODEL', '未填写');
  else ok('OPENCODE_MODEL', config.llm.model);
  const schemeLabel = config.llm.authScheme ? `${config.llm.authScheme} <Key>` : '<Key>';
  console.log(`       鉴权请求头：${config.llm.authHeader}: ${schemeLabel}`);
  const extraHeaderNames = Object.keys(config.llm.extraHeaders || {});
  if (extraHeaderNames.length > 0) console.log(`       附加请求头：${extraHeaderNames.join(', ')}`);
  console.log(`       会话请求头：${config.llm.sessionHeader || '（不发送）'}`);
  console.log(
    `       其他：temperature=${config.llm.temperature} max_tokens=${config.llm.maxTokens} timeout=${config.llm.timeoutMs}ms retries=${config.llm.maxRetries}`,
  );
  if (config.llm.judgeModel) console.log(`       judgeModel=${config.llm.judgeModel}`);
  if (config.llm.summaryModel) console.log(`       summaryModel=${config.llm.summaryModel}`);
  console.log(
    `       图片理解：${config.vision?.enabled ? `开（最多 ${config.vision.maxContextImages} 张上下文图片，缓存 ${config.vision.cacheDir}，${config.vision.model ? `视觉模型 ${config.vision.model}` : '使用主模型'}）` : '关'}`,
  );
  const imageMissing = [];
  if (config.image?.enabled) {
    if (!fs.existsSync(config.image.pythonPath)) imageMissing.push('Python 绘图环境');
    if (!fs.existsSync(config.image.workerScript)) imageMissing.push('scripts/image/generate.py');
    const requiredModelFiles = [
      'model_index.json',
      'unet/diffusion_pytorch_model.safetensors',
      'vae/diffusion_pytorch_model.safetensors',
      'text_encoder/model.safetensors',
      'text_encoder_2/model.safetensors',
    ];
    if (requiredModelFiles.some((rel) => !fs.existsSync(path.join(config.image.modelDir, rel)))) {
      imageMissing.push('绘图模型权重（未下载完整，运行 node scripts/fetch-image-assets.mjs）');
    }
  }
  console.log(
    `       本地画图：${config.image?.enabled ? (imageMissing.length === 0 ? `就绪（预设 ${config.image.preset}，模型目录 ${config.image.modelDir}，GPU 模式 ${config.image.gpuMode}，最多排队 ${config.image.maxQueue}，超时 ${Math.round(config.image.timeoutMs / 60000)} 分钟）` : `未就绪（缺少 ${imageMissing.join(' / ')}；运行 node scripts/fetch-image-assets.mjs 与 scripts/setup-image.ps1）`) : '关'}`,
  );
  if (config.gpu?.schedulerEnabled) {
    const nodeLabels = (config.gpu.nodes || []).map(
      (node) => `${node.id}${node.transport === 'ssh' ? `→${node.host}` : ''}（${node.label}）`,
    );
    console.log(
      `       多 GPU 调度：开 → ${nodeLabels.join(' / ') || '未配置节点'}；每卡同时 1 个任务，空闲优先（util≤${config.gpu.idleUtilPct}%${config.gpu.requireIdle ? '，仅空闲节点' : ''}）；用 npm run gpu:status 查看实时空闲状态`,
    );
  } else {
    console.log('       多 GPU 调度：关（GPU_SCHEDULER_ENABLED=false）');
  }

  console.log('\n人设与数据');
  try {
    const text = fs.readFileSync(config.personaFile, 'utf8');
    const persona = parsePersonaDocument(text);
    if (!persona.body || persona.body.length < 20) bad('人格文件内容过短', config.personaFile);
    else ok('人格文件', `${config.personaFile}（${persona.name}${persona.version ? ` / ${persona.version}` : ''}，正文 ${persona.body.length} 字）`);
  } catch (err) {
    bad('人格文件不可读', `${config.personaFile}（${err?.message || err}）`);
  }
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.accessSync(config.dataDir, fs.constants.W_OK);
    ok('数据目录可写', config.dataDir);
  } catch (err) {
    bad('数据目录不可写', `${config.dataDir}（${err?.message || err}）`);
  }
  console.log(`       会话目录：${path.join(config.dataDir, 'sessions')}`);
  console.log(`       日志文件：${config.logFile || '（关闭）'}（level=${config.logLevel}）`);
  console.log(
    `       上下文：最多 ${config.historyMaxMessages} 条，压缩后保留最近 ${config.historyKeepRecent} 条；摘要=${config.summaryEnabled ? `开（≤${config.summaryMaxChars} 字）` : '关'}`,
  );
  console.log(
    `       聊天归档：${config.chatArchiveEnabled ? `开 → ${config.chatArchiveDir}` : '关'}`,
  );
  console.log(
    `       每小时分析：${config.memoryAnalysisEnabled ? `开（每 ${config.memoryAnalysisIntervalMinutes} 分钟，最少 ${config.memoryAnalysisMinMessages} 条/会话）` : '关'}；学习式自我改进=${config.selfImprovementEnabled ? `开（最多 ${config.lessonsMaxItems} 条 × ${config.lessonsMaxChars} 字/会话）` : '关'}`,
  );
  console.log(
    `       联网搜索增强：${config.webSearch?.enabled ? `开（搜索/联网等关键词触发；最多 ${config.webSearch.maxCalls} 次搜索 / ${config.webSearch.maxRounds} 轮；${config.webSearch.apiKey ? 'OpenCode 托管优先 → Bing RSS 回退' : 'Bing RSS'}）` : '关'}`,
  );
  console.log(
    `       表情包：${config.stickerEnabled ? `开 → ${config.stickerDir}（自动扫描各套组子目录）` : '关'}（大肥鱼 GIF 缺失时运行 node scripts/fetch-nekowhale-stickers.mjs）`,
  );
  if (!config.voice.enabled) {
    console.log('       翻唱语音（/唱歌）：关（VOICE_ENABLED=false）');
  } else {
    const voiceMissing = [];
    if (!fs.existsSync(config.voice.pythonPath)) voiceMissing.push('Python 虚拟环境');
    if (!fs.existsSync(config.voice.workerScript)) voiceMissing.push('sing_worker.py');
    if (!fs.existsSync(config.voice.modelPath)) voiceMissing.push('FeiyuVoice-RVC-v2.pth');
    if (!fs.existsSync(config.voice.indexPath)) voiceMissing.push('FeiyuVoice-RVC-v1.index');
    if (voiceMissing.length === 0) {
      console.log(
        `       翻唱语音（/唱歌）：开 → 模型=${path.basename(config.voice.modelPath)}，设备=${config.voice.device}，最长=${config.voice.maxSeconds}s，缓存=${config.voice.dataDir}`,
      );
    } else {
      console.log(
        `       翻唱语音（/唱歌）：未就绪（缺少 ${voiceMissing.join(' / ')}；需要时运行 scripts/setup-voice.ps1，或设 VOICE_ENABLED=false 关闭）`,
      );
    }
  }

  console.log('\n访问控制与群聊');
  console.log(`       私聊：${config.qq.c2cMode}${config.qq.c2cAllowlist.length ? `（白名单 ${config.qq.c2cAllowlist.length} 个）` : '（白名单为空）'}`);
  console.log(`       群聊：${config.qq.groupMode}${config.qq.groupAllowlist.length ? `（白名单 ${config.qq.groupAllowlist.length} 个）` : '（白名单为空）'}`);
  console.log(`       主人 OWNER_OPENID：${config.qq.ownerOpenIds.length ? `${config.qq.ownerOpenIds.length} 个` : '未设置'}`);
  if (config.qq.ownerOpenIds.length === 0) {
    warn('还没有主人 openid', '启动后在 QQ 里发送 /id 获取，然后填入 OWNER_OPENID');
  }
  if (config.qq.c2cMode === 'allowlist' && config.qq.c2cAllowlist.length === 0 && config.qq.ownerOpenIds.length === 0) {
    warn('私聊白名单为空且未设主人', '只有 /id 与 /help 会回复；请按 /id 的提示配置');
  }
  if (config.qq.groupMode === 'allowlist' && config.qq.groupAllowlist.length === 0) {
    warn('群聊白名单为空', '在群里 @ 机器人发 /id 拿到 group_openid 后填入 QQ_GROUP_ALLOWLIST');
  }
  console.log(`       群聊称呼：${config.qq.groupAliases.join(' / ') || '（未设置）'}`);
  console.log(
    `       群聊自动接话：${config.qq.chimeMode}${
      config.qq.chimeMode === 'random'
        ? `（概率 ${config.qq.chimeProbability}，冷却 ${config.qq.chimeCooldownSec}s，每 3 小时最多 ${config.qq.chimeMaxPer3Hours} 次）`
        : config.qq.chimeMode === 'llm'
          ? `（判断间隔 ${config.qq.chimeJudgeIntervalSec}s，冷却 ${config.qq.chimeCooldownSec}s，每 3 小时最多 ${config.qq.chimeMaxPer3Hours} 次）`
          : ''
    }`,
  );
  if (config.qq.chimeMode !== 'off') {
    warn('自动接话的前提', '群主需在手机 QQ 群机器人设置里开启「获取群内全部消息」；否则只能收到 @ 机器人的消息');
  }

  for (const warning of config.warnings) warn('配置提示', warning);

  let onlineFailed = false;
  if (online) {
    console.log('\n在线测试');
    if (missingLlm.length > 0) {
      bad('模型 API 在线测试', `跳过（缺少 ${missingLlm.join(', ')}）`);
      onlineFailed = true;
    } else {
      const client = new OpenCodeClient({
        apiKey: config.llm.apiKey,
        baseUrl: config.llm.baseUrl,
        model: config.llm.model,
        timeoutMs: Math.min(config.llm.timeoutMs, 30000),
        maxRetries: config.llm.maxRetries,
        authHeader: config.llm.authHeader,
        authScheme: config.llm.authScheme,
        extraHeaders: config.llm.extraHeaders,
        sessionHeader: config.llm.sessionHeader,
      });
      const startedAt = Date.now();
      try {
        if (wantModels) {
          const models = await client.listModels({ timeoutMs: 20000 });
          const has = models.includes(config.llm.model);
          ok('模型列表', `共 ${models.length} 个${has ? `，包含 ${config.llm.model}` : `，但未列出 ${config.llm.model}`}`);
          if (models.length > 0) console.log(`       示例：${models.slice(0, 12).join(', ')}${models.length > 12 ? ' …' : ''}`);
          if (!has) warn('模型名提示', '不同网关的模型 ID 可能不同，请以列表/控制台为准');
        } else {
          const result = await client.chat([{ role: 'user', content: '只回复：OK' }], {
            temperature: 0,
            maxTokens: 32,
            timeoutMs: 30000,
            purpose: 'doctor',
            sessionId: 'mybigfeiyu-doctor',
          });
          ok('模型对话测试', `${Date.now() - startedAt}ms，返回「${(result.text || '').slice(0, 40) || '（空）'}」，模型 ${result.model || config.llm.model}`);
        }
      } catch (err) {
        onlineFailed = true;
        bad('模型 API 在线测试', err?.message || String(err));
        if (err?.status === 401 || err?.status === 403 || err?.code === 'AUTH') {
          console.log('       排查：确认 OPENCODE_API_KEY 属于当前服务商且未过期、无多余空格（可在 .env 的 OPENCODE_PROVIDER 查看服务商）。');
        } else if (err?.status === 404 || err?.code === 'NOT_FOUND') {
          console.log('       排查：检查 OPENCODE_BASE_URL 和 OPENCODE_MODEL 是否与服务商控制台一致；OpenCode 地址：Zen https://opencode.ai/zen/v1；Go https://opencode.ai/inference/go/openai/v1；OpenAI https://api.openai.com/v1。');
          console.log('       可运行 `npm run doctor -- --models` 查看该地址返回的模型列表，或 `npm run switch-my-dafeiyu-api` 重新切换服务商。');
        } else if (err?.status === 429 || err?.code === 'RATE_LIMIT') {
          console.log('       排查：限流或额度不足，稍后再试或到服务商控制台检查余额。');
        } else if (err?.code === 'NETWORK' || err?.code === 'TIMEOUT') {
          console.log('       排查：检查网络/代理能否访问模型 API 地址。');
        }
      }
    }

    if (missingQq.length === 0) {
      const qqOk = await checkQqCredentialsOnline(config);
      if (!qqOk) onlineFailed = true;
    } else {
      warn('QQ 凭证在线校验', `跳过（缺少 ${missingQq.join(', ')}）`);
    }
  } else {
    console.log('\n提示：加 `--online` 可真实测试模型对话与 QQ AppID/AppSecret；`--models` 可列出可用模型；`npm run switch-my-dafeiyu-api` 可交互切换服务商（失败自动回滚）。');
  }

  console.log('');
  if (problems.length > 0) {
    console.log(`诊断完成：发现 ${problems.length} 个阻塞项，请先按上面 [✗] 修复。`);
    process.exitCode = 1;
  } else if (onlineFailed) {
    console.log('诊断完成：本地配置通过，但在线测试失败，请按提示排查。');
    process.exitCode = 1;
  } else {
    console.log('诊断完成：配置看起来没问题 ✅');
    if (!online) console.log('下一步：`npm run doctor -- --online` → `npm run chat` → `npm start`。');
    else console.log('下一步：`npm run chat` 先在终端体验人设，再 `npm start` 连接 QQ。');
  }
}

main().catch((err) => {
  console.error(err?.stack || err);
  process.exitCode = 1;
});
