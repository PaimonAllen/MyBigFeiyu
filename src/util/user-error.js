import os from 'node:os';

const CONTACT_SUFFIX = '请联系主人处理。';

/**
 * 把本机路径 / 机主用户名 / 密钥 / openid 等敏感片段从文本里抹掉。
 * 用于日志与任何可能被发送到聊天的错误文案兜底；聊天错误文案默认不直接拼接原始异常。
 */
export function redactSensitiveText(text, { config = null, extraSecrets = [] } = {}) {
  let out = String(text ?? '');
  if (!out) return '';

  const home = (() => {
    try {
      return os.homedir();
    } catch {
      return '';
    }
  })();
  const homeVariants = new Set();
  for (const value of [home, process.env.USERPROFILE, process.env.HOME]) {
    if (typeof value === 'string' && value.trim().length >= 4) {
      homeVariants.add(value.trim());
      homeVariants.add(value.trim().replace(/\\/g, '/'));
    }
  }
  for (const variant of homeVariants) {
    if (out.includes(variant)) out = out.split(variant).join('~');
  }
  // 兜底抹掉 Windows/macOS/Linux 的用户目录名（即使运行环境 home 与报错里的路径不同）
  out = out.replace(/[A-Za-z]:\\Users\\[^\\\s"'<>|]+/gi, '~');
  out = out.replace(/\/Users\/[^/\s"'<>]+/g, '~');
  out = out.replace(/\/home\/[^/\s"'<>]+/g, '~');
  out = out.replace(/\/root(?=[/\s"'<>]|$)/g, '~');
  // 其余本机绝对路径与 file:// URL 同样不应出现在任何错误文案或日志里
  out = out.replace(/(?<![A-Za-z0-9])[A-Za-z]:[\\/][^\s"'<>|]+/g, '<路径>');
  out = out.replace(/file:\/\/\/?[^\s"'<>]+/gi, '<路径>');

  const secrets = new Set();
  const addSecret = (value) => {
    const textValue = String(value ?? '').trim();
    if (textValue.length >= 4) secrets.add(textValue);
  };
  for (const item of extraSecrets) addSecret(item);
  if (config) {
    addSecret(config.llm?.apiKey);
    addSecret(config.qq?.appSecret);
    addSecret(config.qq?.appId);
    for (const item of config.qq?.ownerOpenIds || []) addSecret(item);
    for (const item of config.qq?.c2cAllowlist || []) addSecret(item);
    for (const item of config.qq?.groupAllowlist || []) addSecret(item);
  }
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    if (secret.length >= 4 && out.includes(secret)) out = out.split(secret).join('[已隐藏]');
  }
  out = out.replace(/\bBearer\s+(?!Bearer\b)(?!\[REDACTED\])[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED]');
  return out;
}

/**
 * 生成可以安全发送到 QQ 的画图失败提示：绝不包含本机路径、用户名、openid、密钥或原始堆栈。
 */
export function formatDrawError(err, { config = null } = {}) {
  const code = String(err?.code || '').toUpperCase();
  const raw = String(err?.message || err || '');
  const lower = raw.toLowerCase();

  if (code === 'NSFW') {
    return '大肥鱼只画全年龄向的二次元插画，这个主题不能画哦。';
  }
  if (code === 'EMPTY') {
    return '画图主题是空的，告诉我想画什么吧～';
  }
  if (code === 'COOLDOWN') {
    const seconds = raw.match(/(\d+)\s*秒/)?.[1];
    return seconds ? `画图冷却中，请 ${seconds} 秒后再试吧。` : '画图冷却中，请稍后再试吧。';
  }
  if (code === 'QUEUE_FULL') {
    return '画图队列满啦，请稍后再试或联系主人处理。';
  }
  if (code === 'DISABLED') {
    return `画图功能现在没开哦…${CONTACT_SUFFIX}`;
  }
  if (code === 'NOT_READY') {
    return `画图模型还没准备好…${CONTACT_SUFFIX}`;
  }
  if (code === 'CANCELLED') {
    return '画图任务已取消。';
  }
  if (code === 'TIMEOUT' || /时间.*超时|timeout|timed out/.test(lower)) {
    return '画图超时了…请稍后再试或联系主人处理。';
  }
  if (/out of memory|\boom\b|cuda.*memory|显存不足|显存不够/.test(lower)) {
    return '显卡显存不足，请关闭占显存的程序后再试，或联系主人处理。';
  }
  if (
    /memoryerror|memory allocation failure|access violation|exit code -1073741819|exit code 3221225477|3221225477/.test(
      lower,
    )
  ) {
    return '运行内存或显存不足，请稍后再试或联系主人处理。';
  }
  if (/模型.*没|缺少.*模型|not_ready/.test(lower)) {
    return `画图模型还没准备好…${CONTACT_SUFFIX}`;
  }
  // 未分类的底层异常一律不原样透出，避免带出本机路径/用户名/配置等机主信息
  return '画图失败啦…请稍后再试或联系主人处理。';
}

/**
 * 生成可安全发送到聊天的模型/指令错误提示。不向 QQ 暴露 `.env` 键名、路径、Key、openid 等细节；
 * 详细错误只写日志（日志本身也会脱敏）。
 */
export function formatChatError(err, { config = null, kind = 'generic' } = {}) {
  if (kind === 'draw') return formatDrawError(err, { config });
  const code = String(err?.code || '').toUpperCase();
  if (code === 'RATE_LIMIT' || Number(err?.status) === 429) {
    return '模型那边有点忙，请稍后再试或联系主人处理。';
  }
  return '唔……鱼脑子刚才卡了一下，请稍后再试或联系主人处理。';
}
