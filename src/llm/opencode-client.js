import {
  normalizeAuthHeader,
  normalizeAuthScheme,
  normalizeExtraHeaders,
  normalizeSessionHeader,
} from './provider-presets.js';

export class LLMError extends Error {
  constructor(message, { status = 0, code = '', retryable = false, detail = '' } = {}) {
    super(message);
    this.name = 'LLMError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
    this.detail = detail;
  }
}

function splitUrlSuffix(rawUrl) {
  const match = String(rawUrl ?? '')
    .trim()
    .match(/^([^?#]*)([?#].*)?$/);
  return {
    pathPart: (match?.[1] || '').replace(/\/+$/, ''),
    suffix: match?.[2] || '',
  };
}

export function resolveChatCompletionsUrl(baseUrl) {
  const { pathPart, suffix } = splitUrlSuffix(baseUrl);
  if (!pathPart) throw new Error('OPENCODE_BASE_URL 不能为空');
  if (/\/chat\/completions$/i.test(pathPart)) return `${pathPart}${suffix}`;
  return `${pathPart}/chat/completions${suffix}`;
}

export function resolveModelsUrl(baseUrl) {
  const { pathPart, suffix } = splitUrlSuffix(baseUrl);
  if (!pathPart) throw new Error('OPENCODE_BASE_URL 不能为空');
  if (/\/chat\/completions$/i.test(pathPart)) {
    return `${pathPart.replace(/\/chat\/completions$/i, '/models')}${suffix}`;
  }
  // OpenCode Go 官方模型列表端点在 /inference/go/v1/models（聊天端点是 /inference/go/openai/v1）
  if (/\/inference\/go\/openai\/v1$/i.test(pathPart)) {
    return `${pathPart.replace(/\/openai\/v1$/i, '/v1/models')}${suffix}`;
  }
  return `${pathPart}/models${suffix}`;
}

/** 从 OpenAI 兼容的 chat/completions 响应中提取文本与用量 */
export function parseChatCompletion(data, fallbackModel = '') {
  const choice = data?.choices?.[0];
  const message = choice?.message;
  let content = message?.content;
  if (Array.isArray(content)) {
    content = content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (typeof part?.text === 'string') return part.text;
        if (typeof part?.content === 'string') return part.content;
        return '';
      })
      .join('');
  }
  if (typeof content !== 'string') {
    if (typeof data?.output_text === 'string') content = data.output_text;
    else if (typeof choice?.text === 'string') content = choice.text;
    else content = '';
  }
  const result = {
    text: content.trim(),
    model: typeof data?.model === 'string' && data.model ? data.model : fallbackModel,
    usage: data?.usage && typeof data.usage === 'object' ? data.usage : null,
    finishReason: typeof choice?.finish_reason === 'string' ? choice.finish_reason : null,
  };
  if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) {
    result.toolCalls = message.tool_calls
      .filter((call) => call && typeof call === 'object')
      .map((call, index) => {
        const fn = call.function && typeof call.function === 'object' ? call.function : {};
        const args = fn.arguments;
        return {
          id: typeof call.id === 'string' && call.id ? call.id : `call_${index}`,
          type: typeof call.type === 'string' && call.type ? call.type : 'function',
          function: {
            name: typeof fn.name === 'string' ? fn.name : typeof call.name === 'string' ? call.name : '',
            arguments:
              typeof args === 'string'
                ? args
                : args && typeof args === 'object'
                  ? JSON.stringify(args)
                  : '{}',
          },
        };
      });
  }
  return result;
}

function serializeContentPart(part) {
  if (typeof part === 'string') return { type: 'text', text: part };
  if (!part || typeof part !== 'object') return null;
  if (part.type === 'text' || part.type === 'input_text') {
    return typeof part.text === 'string' ? { type: 'text', text: part.text } : null;
  }
  if (part.type === 'image_url') {
    const url =
      typeof part.image_url === 'string'
        ? part.image_url
        : part.image_url && typeof part.image_url === 'object'
          ? part.image_url.url
          : '';
    if (typeof url !== 'string' || !url) return null;
    const imageUrl = { url };
    if (typeof part.image_url?.detail === 'string' && part.image_url.detail) {
      imageUrl.detail = part.image_url.detail;
    }
    return { type: 'image_url', image_url: imageUrl };
  }
  return null;
}

function serializeRequestMessage(message) {
  const role = String(message?.role ?? 'user');
  let content;
  if (Array.isArray(message?.content)) {
    content = message.content.map(serializeContentPart).filter(Boolean);
    if (content.length === 0) content = '';
  } else if (message?.content === null || message?.content === undefined) {
    content = role === 'assistant' ? null : '';
  } else {
    content = String(message.content);
  }
  const out = { role, content };
  if (Array.isArray(message?.tool_calls) && message.tool_calls.length > 0) {
    out.tool_calls = message.tool_calls;
  }
  if (typeof message?.tool_call_id === 'string' && message.tool_call_id) {
    out.tool_call_id = message.tool_call_id;
  }
  if (typeof message?.name === 'string' && message.name) {
    out.name = message.name;
  }
  return out;
}

async function readErrorDetail(response) {
  let raw = '';
  try {
    raw = await response.text();
  } catch {
    raw = '';
  }
  let message = '';
  let code = '';
  try {
    const data = JSON.parse(raw);
    const error = data?.error;
    if (typeof error === 'string') message = error;
    else if (error && typeof error === 'object') {
      message = typeof error.message === 'string' ? error.message : '';
      code = String(error.code ?? error.type ?? '');
    }
    if (!message && typeof data?.message === 'string') message = data.message;
    if (!code && data?.code !== undefined) code = String(data.code);
  } catch {
    message = raw.trim();
  }
  return { message: message.slice(0, 500), code, raw: raw.slice(0, 1000) };
}

function httpErrorFromResponse(status, detail) {
  const suffix = detail.message ? `：${detail.message}` : '';
  if (status === 401 || status === 403) {
    return new LLMError(`模型 API 认证失败（HTTP ${status}），请检查 OPENCODE_API_KEY${suffix}`, {
      status,
      code: 'AUTH',
      detail: detail.raw,
    });
  }
  if (status === 404) {
    return new LLMError(
      `模型 API 返回 404，请检查 OPENCODE_BASE_URL 与 OPENCODE_MODEL 是否正确${suffix}`,
      { status, code: 'NOT_FOUND', detail: detail.raw },
    );
  }
  if (status === 429) {
    return new LLMError(`模型 API 限流或额度不足（HTTP 429）${suffix}`, {
      status,
      code: 'RATE_LIMIT',
      retryable: true,
      detail: detail.raw,
    });
  }
  if (status === 408 || status === 409 || status >= 500) {
    return new LLMError(`模型 API 暂时不可用（HTTP ${status}）${suffix}`, {
      status,
      code: status >= 500 ? 'UPSTREAM' : 'RETRYABLE',
      retryable: true,
      detail: detail.raw,
    });
  }
  return new LLMError(`模型 API 请求被拒绝（HTTP ${status}）${suffix}`, {
    status,
    code: detail.code || 'BAD_REQUEST',
    detail: detail.raw,
  });
}

function setHeaderCaseInsensitive(headers, name, value) {
  const lower = String(name).toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === lower) delete headers[key];
  }
  headers[name] = value;
}

/**
 * 模型 API 客户端（OpenAI 兼容 /chat/completions）。
 * 默认 OpenCode 的 Bearer + x-opencode-session；也可按服务商适配认证请求头/方案与附加头（如 OpenAI、Azure api-key）。
 * 只依赖 Node 内置 fetch；不打印密钥；支持超时、重试、取消。
 */
export class OpenCodeClient {
  constructor({
    apiKey,
    baseUrl,
    model,
    temperature = 0.8,
    maxTokens = 1024,
    timeoutMs = 60000,
    maxRetries = 2,
    extraBody = null,
    authHeader = 'Authorization',
    authScheme = 'Bearer',
    extraHeaders = {},
    sessionHeader = 'x-opencode-session',
    logger = null,
    fetchImpl = globalThis.fetch,
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    retryBaseMs = 500,
    userAgent = 'MyBigFeiyu/0.1.0',
  } = {}) {
    if (!apiKey) throw new Error('OpenCodeClient 需要 apiKey');
    if (!baseUrl) throw new Error('OpenCodeClient 需要 baseUrl');
    if (!model) throw new Error('OpenCodeClient 需要 model');
    if (typeof fetchImpl !== 'function') throw new Error('当前 Node 版本缺少 fetch（需要 Node.js >= 20）');
    this.apiKey = apiKey;
    this.baseUrl = baseUrl;
    this.model = model;
    this.temperature = temperature;
    this.maxTokens = maxTokens;
    this.timeoutMs = timeoutMs;
    this.maxRetries = Math.max(0, Number(maxRetries) || 0);
    this.extraBody = extraBody && typeof extraBody === 'object' ? extraBody : null;
    this.authHeader = normalizeAuthHeader(authHeader, 'Authorization');
    this.authScheme = normalizeAuthScheme(authScheme, 'Bearer');
    this.extraHeaders = normalizeExtraHeaders(extraHeaders);
    this.sessionHeader = normalizeSessionHeader(sessionHeader, '');
    this.logger = logger;
    this.fetchImpl = fetchImpl;
    this.sleep = sleep;
    this.retryBaseMs = retryBaseMs;
    this.userAgent = userAgent;
  }

  headers(extra = {}) {
    const headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'User-Agent': this.userAgent,
      ...this.extraHeaders,
    };
    if (this.apiKey && this.authHeader) {
      setHeaderCaseInsensitive(
        headers,
        this.authHeader,
        this.authScheme ? `${this.authScheme} ${this.apiKey}` : this.apiKey,
      );
    }
    for (const [name, value] of Object.entries(extra)) {
      if (value === undefined || value === null || value === '') continue;
      setHeaderCaseInsensitive(headers, name, String(value));
    }
    return headers;
  }

  async request(url, { method = 'POST', body, headers = {}, timeoutMs = this.timeoutMs, signal } = {}) {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, Math.max(1, timeoutMs));
    const onAbort = () => controller.abort();
    if (signal) {
      if (signal.aborted) controller.abort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }
    try {
      const response = await this.fetchImpl(url, {
        method,
        headers: this.headers(headers),
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      return response;
    } catch (err) {
      if (timedOut) {
        const timeoutError = new Error('request timed out');
        timeoutError.name = 'TimeoutError';
        throw timeoutError;
      }
      throw err;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
    }
  }

  retryDelayMs(attempt, retryAfterHeader) {
    if (retryAfterHeader) {
      const seconds = Number(retryAfterHeader);
      if (Number.isFinite(seconds) && seconds >= 0) return Math.min(30000, seconds * 1000);
    }
    const base = this.retryBaseMs * 2 ** attempt;
    const jitter = Math.floor(base * 0.25 * Math.random());
    return Math.min(10000, base + jitter);
  }

  /**
   * 发起一次对话补全。
   * @param {Array<{role:string, content?:string|null, tool_calls?:Array<object>, tool_call_id?:string, name?:string}>} messages
   * @param {{model?:string, temperature?:number, maxTokens?:number, timeoutMs?:number, signal?:AbortSignal, purpose?:string, sessionId?:string, tools?:Array<object>, toolChoice?:string}} [options]
   *   sessionId: 同一会话的稳定标识；OpenCode Go 要求客户端发送 `x-opencode-session` 头
   *   tools / toolChoice: 函数工具声明与选择策略（用于联网搜索等工具回合）
   */
  async chat(messages, options = {}) {
    if (!Array.isArray(messages) || messages.length === 0) {
      throw new LLMError('messages 不能为空', { code: 'BAD_REQUEST' });
    }
    const url = resolveChatCompletionsUrl(this.baseUrl);
    const model = options.model || this.model;
    const body = {
      ...(this.extraBody || {}),
      model,
      messages: messages.map((message) => serializeRequestMessage(message)),
      temperature: options.temperature ?? this.temperature,
      max_tokens: options.maxTokens ?? this.maxTokens,
      stream: false,
      ...(Array.isArray(options.tools) && options.tools.length > 0 ? { tools: options.tools } : {}),
      ...(options.toolChoice ? { tool_choice: options.toolChoice } : {}),
    };
    const purpose = options.purpose || 'chat';
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    const requestHeaders =
      options.sessionId && this.sessionHeader
        ? { [this.sessionHeader]: String(options.sessionId) }
        : {};

    for (let attempt = 0; ; attempt += 1) {
      let response;
      try {
        response = await this.request(url, {
          method: 'POST',
          body,
          headers: requestHeaders,
          timeoutMs,
          signal: options.signal,
        });
      } catch (err) {
        const abortedByCaller = Boolean(options.signal?.aborted);
        const isTimeout = err?.name === 'TimeoutError';
        const wrapped = new LLMError(
          abortedByCaller
            ? '模型 API 请求已取消'
            : isTimeout
              ? `模型 API 请求超时（${timeoutMs}ms）`
              : `无法连接模型 API：${err?.message || err}`,
          {
            code: abortedByCaller ? 'ABORTED' : isTimeout ? 'TIMEOUT' : 'NETWORK',
            retryable: !abortedByCaller,
          },
        );
        if (!wrapped.retryable || attempt >= this.maxRetries) {
          this.logger?.warn?.(`[opencode] ${purpose} 请求失败（第 ${attempt + 1} 次）：${wrapped.message}`);
          throw wrapped;
        }
        const delay = this.retryDelayMs(attempt);
        this.logger?.warn?.(`[opencode] ${purpose} 请求失败（第 ${attempt + 1} 次），${delay}ms 后重试：${wrapped.message}`);
        await this.sleep(delay);
        continue;
      }

      if (!response.ok) {
        const detail = await readErrorDetail(response);
        const error = httpErrorFromResponse(response.status, detail);
        if (error.retryable && attempt < this.maxRetries) {
          const delay = this.retryDelayMs(attempt, response.headers?.get?.('retry-after'));
          this.logger?.warn?.(`[opencode] ${purpose} HTTP ${response.status}，${delay}ms 后重试（${attempt + 1}/${this.maxRetries}）`);
          await this.sleep(delay);
          continue;
        }
        this.logger?.warn?.(`[opencode] ${purpose} 失败：${error.message}`);
        throw error;
      }

      let data;
      try {
        data = await response.json();
      } catch {
        throw new LLMError('模型 API 返回了无法解析的 JSON 响应', {
          status: response.status,
          code: 'BAD_JSON',
        });
      }
      const parsed = parseChatCompletion(data, model);
      this.logger?.debug?.(
        `[opencode] ${purpose} ok model=${parsed.model} chars=${parsed.text.length} usage=${JSON.stringify(parsed.usage || {})}`,
      );
      return parsed;
    }
  }

  /** 获取模型列表（部分网关可能不支持；失败会抛出 LLMError） */
  async listModels({ timeoutMs = 15000, signal } = {}) {
    const url = resolveModelsUrl(this.baseUrl);
    let response;
    try {
      response = await this.request(url, { method: 'GET', timeoutMs, signal });
    } catch (err) {
      throw new LLMError(`无法连接模型 API：${err?.message || err}`, {
        code: err?.name === 'TimeoutError' ? 'TIMEOUT' : 'NETWORK',
      });
    }
    if (!response.ok) {
      const detail = await readErrorDetail(response);
      throw httpErrorFromResponse(response.status, detail);
    }
    const data = await response.json();
    const items = Array.isArray(data?.data) ? data.data : Array.isArray(data) ? data : [];
    return items.map((item) => (typeof item === 'string' ? item : item?.id)).filter(Boolean);
  }
}
