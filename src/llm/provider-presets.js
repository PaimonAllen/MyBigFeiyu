// 大模型厂商预设：供 scripts/switch-my-dafeiyu-api.mjs 选择厂商、适配请求头与生成 .env 配置。
// 所有厂商走 OpenAI 兼容的 /chat/completions 协议；差异集中在 base URL、认证请求头/方案和附加头。

export const LLM_PROVIDER_PRESETS = Object.freeze([
  Object.freeze({
    id: 'opencode',
    label: 'OpenCode（默认）',
    baseUrl: 'https://opencode.ai/zen/v1',
    defaultModel: 'deepseek-v4.1-flash',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: 'x-opencode-session',
    keyHint: 'OpenCode Console / Go API Key',
    aliases: ['opencode', 'open-code', 'zen', 'go'],
  }),
  Object.freeze({
    id: 'openai',
    label: 'OpenAI 官方',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: 'OpenAI API Key（sk-...）',
    aliases: ['openai', 'open-ai', 'chatgpt', 'gpt'],
  }),
  Object.freeze({
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({
      'HTTP-Referer': 'https://github.com/PaimonAllen/MyBigFeiyu',
      'X-Title': 'MyBigFeiyu',
    }),
    sessionHeader: '',
    keyHint: 'OpenRouter API Key（sk-or-...）',
    aliases: ['openrouter', 'open-router', 'or'],
  }),
  Object.freeze({
    id: 'deepseek',
    label: 'DeepSeek 官方',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: 'DeepSeek API Key',
    aliases: ['deepseek', 'ds'],
  }),
  Object.freeze({
    id: 'gemini',
    label: 'Google Gemini（OpenAI 兼容）',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: 'Google AI Studio / Gemini API Key',
    aliases: ['gemini', 'google', 'google-ai', 'aistudio'],
  }),
  Object.freeze({
    id: 'dashscope',
    label: '阿里云百炼 / 通义千问（OpenAI 兼容）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: 'DashScope API Key',
    aliases: ['dashscope', 'qwen', 'aliyun', 'bailian', '通义', '千问'],
  }),
  Object.freeze({
    id: 'moonshot',
    label: 'Moonshot / Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    defaultModel: 'moonshot-v1-8k',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: 'Moonshot API Key',
    aliases: ['moonshot', 'kimi', '月之暗面'],
  }),
  Object.freeze({
    id: 'zhipu',
    label: '智谱 BigModel / GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: '智谱开放平台 API Key',
    aliases: ['zhipu', 'bigmodel', 'glm', '智谱'],
  }),
  Object.freeze({
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: '',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: 'SiliconFlow API Key',
    aliases: ['siliconflow', 'silicon', '硅基流动'],
  }),
  Object.freeze({
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: 'Groq API Key',
    aliases: ['groq'],
  }),
  Object.freeze({
    id: 'together',
    label: 'Together AI',
    baseUrl: 'https://api.together.xyz/v1',
    defaultModel: '',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: 'Together API Key',
    aliases: ['together', 'togetherai'],
  }),
  Object.freeze({
    id: 'fireworks',
    label: 'Fireworks AI',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    defaultModel: '',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: 'Fireworks API Key',
    aliases: ['fireworks', 'fireworksai'],
  }),
  Object.freeze({
    id: 'xai',
    label: 'xAI / Grok',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: '',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: 'xAI API Key',
    aliases: ['xai', 'x-ai', 'grok'],
  }),
  Object.freeze({
    id: 'mistral',
    label: 'Mistral AI',
    baseUrl: 'https://api.mistral.ai/v1',
    defaultModel: 'mistral-small-latest',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: 'Mistral API Key',
    aliases: ['mistral'],
  }),
  Object.freeze({
    id: 'azure-openai',
    label: 'Azure OpenAI',
    baseUrl: '',
    defaultModel: '',
    authHeader: 'api-key',
    authScheme: '',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: 'Azure OpenAI API Key（api-key 头）',
    aliases: ['azure', 'azure-openai', 'azureopenai'],
    customFlow: 'azure',
  }),
  Object.freeze({
    id: 'custom',
    label: '自定义 OpenAI 兼容网关',
    baseUrl: '',
    defaultModel: '',
    authHeader: 'Authorization',
    authScheme: 'Bearer',
    extraHeaders: Object.freeze({}),
    sessionHeader: '',
    keyHint: '网关 API Key',
    aliases: ['custom', 'openai-compatible', '兼容', '自定义'],
    customFlow: 'custom',
    allowCustomAuth: true,
  }),
]);

export const DEFAULT_PROVIDER_ID = 'opencode';

const HEADER_NAME_RE = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

function normalizeProviderKey(value) {
  return String(value ?? '').trim().toLowerCase();
}

export function isValidHeaderName(value) {
  return HEADER_NAME_RE.test(String(value ?? '').trim());
}

export function getProviderPreset(idOrAlias) {
  const key = normalizeProviderKey(idOrAlias);
  if (!key) return null;
  for (const preset of LLM_PROVIDER_PRESETS) {
    if (preset.id === key) return preset;
    if ((preset.aliases || []).some((alias) => normalizeProviderKey(alias) === key)) return preset;
    if (normalizeProviderKey(preset.label) === key) return preset;
  }
  return null;
}

export function normalizeAuthHeader(value, fallback = 'Authorization') {
  const raw = String(value ?? '').trim();
  return raw && isValidHeaderName(raw) ? raw : fallback;
}

export function normalizeAuthScheme(value, fallback = 'Bearer') {
  if (value === undefined) return fallback;
  const raw = String(value ?? '').trim();
  if (/^(none|raw|off|no)$/i.test(raw)) return '';
  return raw;
}

export function normalizeSessionHeader(value, fallback = '') {
  if (value === undefined) return fallback;
  const raw = String(value ?? '').trim();
  if (!raw || /^(none|off|no)$/i.test(raw) || !isValidHeaderName(raw)) return '';
  return raw;
}

export function getProviderLabel(id) {
  return getProviderPreset(id)?.label || String(id || '');
}

export function normalizeProviderBaseUrl(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  // 只去掉路径尾斜杠，保留 ?api-version=... 查询串
  const queryIndex = raw.indexOf('?');
  if (queryIndex === -1) return raw.replace(/\/+$/, '');
  const base = raw.slice(0, queryIndex).replace(/\/+$/, '');
  const query = raw.slice(queryIndex);
  return `${base}${query}`;
}

export function normalizeExtraHeaders(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [rawName, rawValue] of Object.entries(raw)) {
    const name = String(rawName ?? '').trim();
    if (!isValidHeaderName(name)) continue;
    if (rawValue === undefined || rawValue === null) continue;
    const value = String(rawValue).trim();
    if (!value) continue;
    out[name] = value;
  }
  return out;
}

/** 解析交互输入的多条自定义请求头：`Name: Value; Name2: Value2` */
export function parseExtraHeadersText(text) {
  const headers = {};
  const invalid = [];
  for (const part of String(text ?? '').split(/[;\n]+/)) {
    const item = part.trim();
    if (!item) continue;
    const sep = item.search(/[:=]/);
    if (sep <= 0) {
      invalid.push(item);
      continue;
    }
    const name = item.slice(0, sep).trim();
    const value = item.slice(sep + 1).trim();
    if (!isValidHeaderName(name) || !value) {
      invalid.push(item);
      continue;
    }
    headers[name] = value;
  }
  return { headers, invalid };
}

/** 生成写入 .env 的厂商配置键（请求头按厂商智能适配） */
export function buildProviderEnv({
  providerId,
  apiKey = '',
  baseUrl = '',
  model = '',
  authHeader = undefined,
  authScheme = undefined,
  extraHeaders = undefined,
  sessionHeader = undefined,
} = {}) {
  const preset = getProviderPreset(providerId) || getProviderPreset('custom');
  const headers = normalizeExtraHeaders(extraHeaders === undefined ? preset.extraHeaders : extraHeaders);
  return {
    OPENCODE_PROVIDER: preset.id,
    OPENCODE_API_KEY: String(apiKey ?? '').trim(),
    OPENCODE_BASE_URL: normalizeProviderBaseUrl(baseUrl || preset.baseUrl),
    OPENCODE_MODEL: String(model ?? '').trim(),
    OPENCODE_AUTH_HEADER: normalizeAuthHeader(
      authHeader === undefined ? preset.authHeader : authHeader,
      preset.authHeader || 'Authorization',
    ),
    OPENCODE_AUTH_SCHEME: normalizeAuthScheme(
      authScheme === undefined ? preset.authScheme : authScheme,
      preset.authScheme ?? '',
    ),
    OPENCODE_EXTRA_HEADERS: Object.keys(headers).length > 0 ? JSON.stringify(headers) : '',
    OPENCODE_SESSION_HEADER: normalizeSessionHeader(
      sessionHeader === undefined ? preset.sessionHeader || '' : sessionHeader,
      preset.sessionHeader || '',
    ),
  };
}
