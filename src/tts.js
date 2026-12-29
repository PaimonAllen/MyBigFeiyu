import { createHash } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { encode as encodeSilk } from 'silk-wasm';
import { KeyedLock } from './util/keyed-lock.js';
import { truncateText } from './util/text.js';

export class TtsError extends Error {
  constructor(message, { code = 'TTS_ERROR', cause = undefined } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'TtsError';
    this.code = code;
  }
}

/**
 * 「肥鱼娘」TTS 说话声线：
 * - 参考音/声线来源：B站 @萌音nya / https://github.com/mynya/jingjing-voice（非商业署名使用）
 * - 底模：Qwen3-TTS-12Hz-1.7B-Base（Apache-2.0），由远端/本地 Python 工作进程做零样本声音克隆
 * - 输出经 ffmpeg + silk-wasm 编码为 24kHz SILK，供 QQ 官方语音消息发送
 */
export const TTS_VOICE_PROFILES = Object.freeze({
  feiyuniang: Object.freeze({
    id: 'feiyuniang',
    name: '肥鱼娘',
    label: '肥鱼娘 TTS 声线',
    description: '鲸鱼娘/肥鱼娘 TTS（Qwen3-TTS 零样本克隆；参考音 B站 @萌音nya/jingjing-voice，非商用）',
    aliases: [
      '肥鱼娘',
      '鲸鱼娘',
      '鲸鲸',
      '肥鱼娘声线',
      '鲸鱼娘声线',
      'feiyuniang',
      'jingjing',
      'jingjing-voice',
    ],
  }),
  dafeiyu: Object.freeze({
    id: 'dafeiyu',
    name: '大肥鱼',
    label: '大肥鱼 TTS 声线',
    description:
      '视频 BV1AFpB6TEaR 分离人声参考的 Qwen3-TTS 零样本高音可爱声线（参考源为 Synthesizer V 夢ノ結唱 HALO 翻唱片段，仅个人非商用）',
    aliases: [
      '大肥鱼',
      '大肥鱼声线',
      '大肥鱼说话',
      '大肥鱼TTS',
      'dafeiyu',
      'da-fei-yu',
      'feiyu-tts',
      'video-halo',
    ],
  }),
});

const TTS_STYLE_ALIASES = new Map(
  Object.entries({
    清晰: '清晰',
    clear: '清晰',
    default: '清晰',
    自然: '清晰',
    撒娇: '撒娇',
    sweet: '撒娇',
    温柔: '温柔',
    gentle: '温柔',
    吃醋: '吃醋',
    jealous: '吃醋',
    轻声: '轻声',
    whisper: '轻声',
    soft: '轻声',
  }),
);

export function normalizeTtsStyle(value, fallback = '清晰') {
  const raw = String(value ?? '').trim();
  const mapped = TTS_STYLE_ALIASES.get(raw.toLowerCase()) || TTS_STYLE_ALIASES.get(raw);
  if (mapped) return mapped;
  const fallbackMapped = TTS_STYLE_ALIASES.get(String(fallback ?? '').trim().toLowerCase()) || TTS_STYLE_ALIASES.get(String(fallback ?? '').trim()) || '清晰';
  return fallbackMapped;
}

function normalizeAliasKey(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_\-·・.。，,！!?？:：;；'"“”‘’()（）[\]【】/\\|]+/g, '');
}

const VOICE_ALIAS_INDEX = (() => {
  const map = new Map();
  for (const voice of Object.values(TTS_VOICE_PROFILES)) {
    for (const key of [voice.id, voice.name, voice.label, ...(voice.aliases || [])]) {
      const normalized = normalizeAliasKey(key);
      if (normalized && !map.has(normalized)) map.set(normalized, voice);
    }
  }
  return map;
})();

export function resolveTtsVoiceProfile(nameOrId) {
  const key = normalizeAliasKey(nameOrId);
  if (!key) return null;
  return VOICE_ALIAS_INDEX.get(key) || null;
}

/** 清洗适合朗读的文本：去掉 Markdown/链接/表情标记/emoji 等，保留中文、英文、数字与标点。 */
export function prepareSpeechText(rawText, { maxChars = 200 } = {}) {
  let text = String(rawText ?? '');
  if (!text.trim()) return '';
  text = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\[(?:表情|图片|语音|视频|文件)[^\]]*\]/g, ' ')
    .replace(/\[NO_REPLY\]/gi, ' ')
    .replace(/^\s{0,3}(?:#{1,6}|>|[-*+]\s+|\d+[.)、]\s+)/gm, '')
    .replace(/[*_~`|>#]+/g, '')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\r?\n+/g, '，')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/([，。！？!?.,])\1+/g, '$1')
    .replace(/\s*([，。！？；：,.!?;:])\s*/g, '$1')
    .replace(/^[，。！？；：,.!?;:\s]+|[，、；：,;\s]+$/g, '')
    .trim();
  if (!text) return '';
  const limit = Math.max(1, Math.min(500, Math.trunc(Number(maxChars) || 200)));
  if (text.length > limit) {
    text = truncateText(text, limit);
  }
  return text.trim();
}

/** 普通聊天回复是否适合自动附带语音：跳过代码/链接/表格/过长或表情包等不适合朗读的内容。 */
export function isSpeakableReply(reply, { minChars = 2, maxChars = 80 } = {}) {
  const raw = String(reply ?? '').trim();
  if (!raw) return false;
  if (raw.length < Math.max(1, minChars)) return false;
  if (raw.length > Math.max(minChars, maxChars) * 2) return false;
  if (/```|`[^`]+`|https?:\/\/|\[表情:|\[图片|\[语音|\[文件|^\s*[|>#]/m.test(raw)) return false;
  const clean = prepareSpeechText(raw, { maxChars: maxChars + 80 });
  if (!clean) return false;
  if (clean.length < Math.max(1, minChars)) return false;
  const printable = clean.replace(/[\s，。！？；：,.!?;:、~～…()（）\-—]/g, '');
  if (!printable) return false;
  return true;
}

function nowIso(now) {
  return new Date(now).toISOString();
}

function ttsCacheKey(voiceId, style, text) {
  return createHash('sha256')
    .update(`qwen3-tts-12hz-1.7b-base-v1|${voiceId}|${style}|${text}`)
    .digest('hex')
    .slice(0, 32);
}

function quoteShellArg(value) {
  return `'${String(value ?? '').replace(/'/g, `'\\''`)}'`;
}

function remotePathExpr(value) {
  const text = String(value ?? '');
  if (text.startsWith('~/')) return `"$HOME/${text.slice(2).replace(/"/g, '\\"')}"`;
  return quoteShellArg(text);
}

function expandLocalTilde(value) {
  const text = String(value ?? '');
  if (text === '~') return os.homedir();
  if (text.startsWith('~/') || text.startsWith('~\\')) return path.join(os.homedir(), text.slice(2));
  return text;
}

function killChildTree(child) {
  if (!child) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    } else {
      child.kill('SIGKILL');
    }
  } catch {
    // ignore
  }
}

function execFileBuffer(file, args, { timeoutMs = 60_000, signal } = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      {
        encoding: 'buffer',
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        timeout: timeoutMs,
        ...(signal ? { signal } : {}),
      },
      (err, stdout, stderr) => {
        if (err) {
          const detail = Buffer.isBuffer(stderr)
            ? stderr.toString('utf8', 0, Math.min(stderr.length, 500)).trim()
            : '';
          reject(
            new TtsError(
              `ffmpeg 处理失败：${err.code === 'ENOENT' ? `找不到 ${file}` : err.message}${detail ? `（${detail}）` : ''}`,
              { code: 'FFMPEG_FAILED', cause: err },
            ),
          );
          return;
        }
        resolve(stdout);
      },
    );
  });
}

export class TtsService {
  constructor({
    config,
    logger = null,
    spawnImpl = spawn,
    workerRunner = null,
    now = () => Date.now(),
  } = {}) {
    if (!config) throw new Error('TtsService 需要 config');
    this.config = config;
    this.ttsConfig = config.tts || {};
    this.logger = logger;
    this.spawnImpl = spawnImpl;
    this.workerRunner = workerRunner;
    this.now = now;
    this.sshCommand = this.ttsConfig.sshCommand || config.gpu?.sshCommand || 'ssh';
    this.remoteHosts = Array.isArray(this.ttsConfig.remoteHosts)
      ? this.ttsConfig.remoteHosts.map((item) => String(item || '').trim()).filter(Boolean)
      : [];
    this.dafeiyuRefsDir = this.ttsConfig.dafeiyuRefsDir || '~/mybigfeiyu-gpu/tts/dafeiyu/refs';
    this.cacheDir = this.ttsConfig.cacheDir || path.join(config.dataDir || 'data', 'tts', 'cache');
    this.workDir = this.ttsConfig.workDir || path.join(config.dataDir || 'data', 'tts', 'work');
    this.stateFile = this.ttsConfig.stateFile || path.join(config.dataDir || 'data', 'tts', 'state.json');
    this.ffmpegPath = this.ttsConfig.ffmpegPath || 'ffmpeg';
    this.style = normalizeTtsStyle(this.ttsConfig.style, '清晰');
    this.timeoutMs = Math.max(10_000, Number(this.ttsConfig.timeoutMs) || 180_000);
    this.startupTimeoutMs = Math.max(10_000, Number(this.ttsConfig.startupTimeoutMs) || 180_000);
    this.maxChars = Math.max(1, Math.min(500, Number(this.ttsConfig.maxChars) || 200));
    this.lock = new KeyedLock();
    this.worker = null;
    this.jobSeq = 0;
    this.stopping = false;
    this.hostCooldownUntil = new Map();
    this.stateLoaded = false;
    this.defaultVoiceOverride = null;
    this.lastTtsReplyAt = new Map();
  }

  isEnabled() {
    return this.ttsConfig.enabled !== false;
  }

  listVoices() {
    return Object.values(TTS_VOICE_PROFILES);
  }

  resolveVoice(nameOrId) {
    return resolveTtsVoiceProfile(nameOrId);
  }

  ensureStateLoaded() {
    if (this.stateLoaded) return;
    this.stateLoaded = true;
    try {
      const data = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      const voice = resolveTtsVoiceProfile(data?.defaultTtsVoice || data?.defaultVoice || '');
      if (voice) this.defaultVoiceOverride = voice.id;
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        this.logger?.warn?.(`[tts] 读取说话声线设置失败，使用默认肥鱼娘：${err?.message || err}`);
      }
    }
  }

  getDefaultVoiceId() {
    this.ensureStateLoaded();
    const fallback = resolveTtsVoiceProfile(this.ttsConfig.defaultVoiceId || 'feiyuniang')?.id || 'feiyuniang';
    return this.defaultVoiceOverride || fallback;
  }

  async setDefaultVoice(nameOrId) {
    const voice = resolveTtsVoiceProfile(nameOrId);
    if (!voice) throw new TtsError(`没有找到说话声线「${truncateText(nameOrId, 20)}」`, { code: 'VOICE_NOT_FOUND' });
    this.defaultVoiceOverride = voice.id;
    try {
      await fsp.mkdir(path.dirname(this.stateFile), { recursive: true });
      const tmp = `${this.stateFile}.${process.pid}.${Date.now()}.tmp`;
      await fsp.writeFile(tmp, JSON.stringify({ defaultTtsVoice: voice.id, updatedAt: nowIso(this.now()) }, null, 2));
      await fsp.rename(tmp, this.stateFile);
    } catch (err) {
      this.logger?.warn?.(`[tts] 保存说话声线设置失败：${err?.message || err}`);
    }
    return voice;
  }

  async resetDefaultVoice() {
    this.defaultVoiceOverride = null;
    try {
      await fsp.rm(this.stateFile, { force: true });
    } catch {
      // ignore
    }
    const voice = resolveTtsVoiceProfile(this.ttsConfig.defaultVoiceId || 'feiyuniang') || this.listVoices()[0];
    return voice;
  }

  status() {
    const voice = resolveTtsVoiceProfile(this.getDefaultVoiceId()) || this.listVoices()[0];
    return {
      enabled: this.isEnabled(),
      voiceId: voice?.id || '',
      voiceName: voice?.name || '',
      engine: 'qwen3-tts',
      model: 'Qwen3-TTS-12Hz-1.7B-Base',
      voices: this.listVoices().map((item) => item.id),
      remote: this.remoteHosts.length > 0,
      remoteHosts: this.remoteHosts,
      style: this.style,
      replyEnabled: this.ttsConfig.replyEnabled !== false,
      replyProbability: Number(this.ttsConfig.replyProbability) || 0,
      replyMaxChars: Number(this.ttsConfig.replyMaxChars) || 80,
    };
  }

  buildWorkerLaunch(host) {
    const c = this.ttsConfig;
    const pythonPath = c.pythonPath || '~/mybigfeiyu-gpu/tts-venv/bin/python';
    const workerScript = c.workerScript || '~/mybigfeiyu-gpu/scripts/tts/qwen_tts_worker.py';
    const modelDir = c.modelDir || '~/mybigfeiyu-gpu/models/Qwen3-TTS-12Hz-1.7B-Base';
    const refsDir = c.refsDir || '~/mybigfeiyu-gpu/tts/feiyuniang/refs';
    const dafeiyuRefsDir = c.dafeiyuRefsDir || '~/mybigfeiyu-gpu/tts/dafeiyu/refs';
    const device = String(c.device || 'cpu');
    const dtype = String(c.dtype || 'float16');
    const threads = Math.max(1, Math.min(64, Number(c.threads) || 8));
    const commonArgs = [
      '--model-dir',
      modelDir,
      '--refs-dir',
      refsDir,
      '--dafeiyu-refs-dir',
      dafeiyuRefsDir,
      '--device',
      device,
      '--dtype',
      dtype,
      '--threads',
      String(threads),
      '--default-style',
      this.style,
    ];
    if (host) {
      const workerArgs = [
        '--model-dir',
        remotePathExpr(modelDir),
        '--refs-dir',
        remotePathExpr(refsDir),
        '--dafeiyu-refs-dir',
        remotePathExpr(dafeiyuRefsDir),
        '--device',
        quoteShellArg(device),
        '--dtype',
        quoteShellArg(dtype),
        '--threads',
        String(threads),
        '--default-style',
        quoteShellArg(this.style),
      ].join(' ');
      const remoteCommand = [
        `export PYTHONIOENCODING=utf-8 PYTHONUTF8=1 HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 OMP_NUM_THREADS=${threads} MKL_NUM_THREADS=${threads} TOKENIZERS_PARALLELISM=false`,
        `exec ${remotePathExpr(pythonPath)} -u ${remotePathExpr(workerScript)} ${workerArgs}`,
      ].join('; ');
      const args = [
        '-o',
        'BatchMode=yes',
        '-o',
        'ConnectTimeout=10',
        '-o',
        'ServerAliveInterval=10',
        '-o',
        'ServerAliveCountMax=3',
      ];
      if (/:\d+$/.test(host)) {
        // 支持 user@host:port 写法
        const match = /^(.*):(\d+)$/.exec(host);
        args.push('-p', match[2], match[1]);
      } else {
        args.push(host);
      }
      args.push(remoteCommand);
      return {
        command: this.sshCommand,
        args,
        env: { ...process.env },
        cwd: undefined,
      };
    }
    return {
      command: expandLocalTilde(pythonPath),
      args: [expandLocalTilde(workerScript), ...commonArgs.map((value) => expandLocalTilde(value))],
      env: {
        ...process.env,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1',
        HF_HUB_OFFLINE: '1',
        TRANSFORMERS_OFFLINE: '1',
        OMP_NUM_THREADS: String(threads),
        MKL_NUM_THREADS: String(threads),
        TOKENIZERS_PARALLELISM: 'false',
      },
      cwd: this.config.rootDir || process.cwd(),
    };
  }

  spawnWorker(host) {
    const launch = this.buildWorkerLaunch(host);
    let child;
    try {
      child = this.spawnImpl(launch.command, launch.args, {
        ...(launch.cwd ? { cwd: launch.cwd } : {}),
        env: launch.env,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      throw new TtsError(`说话语音进程启动失败：${err?.message || err}`, { code: 'WORKER_FAILED', cause: err });
    }
    const worker = {
      child,
      host: host || '',
      pending: new Map(),
      ready: false,
      exited: false,
      stopping: false,
      stderrTail: '',
      resolveReady: null,
      rejectReady: null,
    };
    worker.readyPromise = new Promise((resolve, reject) => {
      worker.resolveReady = resolve;
      worker.rejectReady = reject;
    });
    worker.readyPromise.catch(() => {});
    if (child.stderr) {
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => {
        const text = String(chunk);
        worker.stderrTail = `${worker.stderrTail}${text}`.slice(-6000);
        for (const line of text.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          if (trimmed.startsWith('[tts-worker]')) {
            this.logger?.info?.(`[tts] ${trimmed.replace(/^\[tts-worker\]\s*/, '')}`);
          } else if (/error|traceback|exception|failed/i.test(trimmed)) {
            this.logger?.debug?.(`[tts-worker] ${trimmed.slice(0, 300)}`);
          }
        }
      });
    }
    if (child.stdout) {
      const rl = readline.createInterface({ input: child.stdout });
      rl.on('line', (line) => {
        const trimmed = line.trim();
        if (!trimmed) return;
        let message;
        try {
          message = JSON.parse(trimmed);
        } catch {
          this.logger?.debug?.(`[tts] worker 非协议输出：${trimmed.slice(0, 200)}`);
          return;
        }
        if (message?.event === 'ready') {
          worker.ready = true;
          const voiceIds = Array.isArray(message.voices) && message.voices.length ? message.voices.join(',') : 'feiyuniang';
          this.logger?.info?.(
            `[tts] Qwen3-TTS 工作进程就绪（voices=${voiceIds} host=${host || 'local'} device=${message.device || '?'} load=${message.load_seconds ?? '?'}s）`,
          );
          worker.resolveReady(message);
          return;
        }
        if (message?.event === 'fatal') {
          const err = new TtsError(`Qwen3-TTS 工作进程启动失败：${message.error || 'unknown'}`, {
            code: 'WORKER_FAILED',
          });
          worker.rejectReady(err);
          return;
        }
        if (!message?.id) return;
        const pending = worker.pending.get(message.id);
        if (!pending) return;
        worker.pending.delete(message.id);
        pending.cleanup();
        if (message.ok) pending.resolve(message);
        else pending.reject(new TtsError(`说话语音合成失败：${message.error || 'unknown'}`, { code: 'SYNTH_FAILED' }));
      });
    }
    const failAll = (err) => {
      if (!worker.ready) worker.rejectReady(err);
      for (const pending of worker.pending.values()) {
        pending.cleanup();
        pending.reject(err);
      }
      worker.pending.clear();
    };
    child.on('error', (err) => {
      worker.exited = true;
      if (this.worker === worker) this.worker = null;
      failAll(new TtsError(`说话语音进程启动失败：${err?.message || err}`, { code: 'WORKER_FAILED', cause: err }));
    });
    child.on('exit', (code, signal) => {
      worker.exited = true;
      if (this.worker === worker) this.worker = null;
      const err = new TtsError(
        `说话语音工作进程已退出 code=${code ?? '?'}${signal ? ` signal=${signal}` : ''}`,
        { code: 'WORKER_FAILED' },
      );
      failAll(err);
      if (!worker.stopping && this.logger) {
        this.logger.warn?.(`[tts] ${err.message}`);
      }
    });
    return worker;
  }

  async ensureWorker() {
    if (this.stopping) throw new TtsError('语音服务正在停止', { code: 'ABORT' });
    if (this.worker && !this.worker.exited) {
      await this.waitReady(this.worker);
      return this.worker;
    }
    const hosts = this.remoteHosts.length > 0 ? this.remoteHosts : [null];
    // 优先选不在冷却中的主机；都在冷却时按冷却最短的试
    const now = this.now();
    const ordered = [...hosts].sort((a, b) => {
      const ca = a ? this.hostCooldownUntil.get(a) || 0 : 0;
      const cb = b ? this.hostCooldownUntil.get(b) || 0 : 0;
      return ca - cb;
    });
    let lastError = null;
    for (const host of ordered) {
      if (host && (this.hostCooldownUntil.get(host) || 0) > now) continue;
      let worker = null;
      try {
        worker = this.spawnWorker(host);
        this.worker = worker;
        await this.waitReady(worker);
        return worker;
      } catch (err) {
        lastError = err;
        if (worker) this.killWorker(worker);
        if (host) this.hostCooldownUntil.set(host, this.now() + 15_000);
        this.logger?.warn?.(`[tts] 说话语音节点 ${host || 'local'} 启动失败：${err?.message || err}`);
      }
    }
    throw lastError || new TtsError('没有可用的说话语音工作节点', { code: 'WORKER_FAILED' });
  }

  waitReady(worker) {
    if (worker.ready) return Promise.resolve();
    if (worker.exited) return Promise.reject(new TtsError('说话语音工作进程已退出', { code: 'WORKER_FAILED' }));
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new TtsError(`说话语音模型加载超时（超过 ${Math.round(this.startupTimeoutMs / 1000)} 秒）`, { code: 'TIMEOUT' }));
      }, this.startupTimeoutMs);
      timer.unref?.();
      worker.readyPromise.then(
        () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve();
        },
        (err) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          reject(err);
        },
      );
    });
  }

  killWorker(worker = this.worker) {
    if (!worker) return;
    if (this.worker === worker) this.worker = null;
    worker.stopping = true;
    if (!worker.exited) {
      worker.exited = true;
      killChildTree(worker.child);
    }
    const err = new TtsError('说话语音工作进程已终止', { code: 'WORKER_FAILED' });
    if (!worker.ready) worker.rejectReady(err);
    for (const pending of worker.pending.values()) {
      pending.cleanup();
      pending.reject(err);
    }
    worker.pending.clear();
  }

  async requestSpeech(text, { voiceId, style, seed = 42, signal } = {}) {
    if (typeof this.workerRunner === 'function') {
      return await this.workerRunner({ text, voiceId, style, seed }, { config: this.config });
    }
    const worker = await this.ensureWorker();
    const id = `tts-${++this.jobSeq}`;
    return new Promise((resolve, reject) => {
      let settled = false;
      let timer = null;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        if (signal) signal.removeEventListener('abort', onAbort);
      };
      const finish = (fn, value) => {
        if (settled) return;
        settled = true;
        cleanup();
        worker.pending.delete(id);
        fn(value);
      };
      const onAbort = () => {
        finish(reject, new TtsError('已取消', { code: 'ABORT' }));
        this.killWorker(worker);
      };
      if (signal?.aborted) {
        reject(new TtsError('已取消', { code: 'ABORT' }));
        return;
      }
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(() => {
        finish(
          reject,
          new TtsError(`说话语音合成超时（超过 ${Math.round(this.timeoutMs / 1000)} 秒）`, { code: 'TIMEOUT' }),
        );
        this.killWorker(worker);
      }, this.timeoutMs);
      timer.unref?.();
      worker.pending.set(id, {
        cleanup: () => {
          if (timer) clearTimeout(timer);
          timer = null;
          if (signal) signal.removeEventListener('abort', onAbort);
        },
        resolve: (message) => finish(resolve, message),
        reject: (err) => finish(reject, err),
      });
      try {
        worker.child.stdin.write(
          `${JSON.stringify({ id, text, voice_id: voiceId, style, seed })}\n`,
        );
      } catch (err) {
        finish(reject, new TtsError(`向说话语音进程发送任务失败：${err?.message || err}`, { code: 'WORKER_FAILED' }));
        this.killWorker(worker);
      }
    });
  }

  async encodeWavBufferToSilk(wavBuffer, silkPath, { signal } = {}) {
    if (!wavBuffer || wavBuffer.length < 100) {
      throw new TtsError('TTS 返回的音频数据为空', { code: 'SYNTH_FAILED' });
    }
    await fsp.mkdir(this.workDir, { recursive: true });
    const tempWav = path.join(this.workDir, `tts-${process.pid}-${this.now()}-${this.jobSeq}.wav`);
    try {
      await fsp.writeFile(tempWav, wavBuffer);
      const pcm = await execFileBuffer(
        this.ffmpegPath,
        ['-hide_banner', '-loglevel', 'error', '-y', '-i', tempWav, '-f', 's16le', '-ar', '24000', '-ac', '1', 'pipe:1'],
        { timeoutMs: 60_000, signal },
      );
      if (!pcm || pcm.length < 2400) throw new TtsError('语音转码结果为空', { code: 'ENCODE_FAILED' });
      let encoded;
      try {
        encoded = await encodeSilk(new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength), 24000);
      } catch (err) {
        throw new TtsError(`SILK 编码失败：${err?.message || err}`, { code: 'ENCODE_FAILED', cause: err });
      }
      const data = Buffer.from(encoded.data.buffer, encoded.data.byteOffset, encoded.data.byteLength);
      if (data.length < 256) throw new TtsError('SILK 编码结果过小', { code: 'ENCODE_FAILED' });
      await fsp.mkdir(path.dirname(silkPath), { recursive: true });
      const tmp = `${silkPath}.${process.pid}.${Date.now()}.tmp`;
      await fsp.writeFile(tmp, data);
      await fsp.rename(tmp, silkPath);
      return { bytes: data.length, durationSec: Math.round((Number(encoded.duration) || 0) / 10) / 100 };
    } finally {
      await fsp.rm(tempWav, { force: true }).catch(() => {});
    }
  }

  cachePaths(key) {
    return {
      silk: path.join(this.cacheDir, `${key}.silk`),
      meta: path.join(this.cacheDir, `${key}.json`),
    };
  }

  async readCache(key) {
    const { silk, meta } = this.cachePaths(key);
    try {
      const stat = await fsp.stat(silk);
      if (!stat.isFile() || stat.size < 256) return null;
      const info = JSON.parse(await fsp.readFile(meta, 'utf8'));
      if (!info || typeof info !== 'object') return null;
      return {
        ...info,
        path: silk,
        bytes: stat.size,
        cached: true,
      };
    } catch {
      return null;
    }
  }

  async writeCache(key, info, silkPath) {
    const { silk, meta } = this.cachePaths(key);
    await fsp.mkdir(this.cacheDir, { recursive: true });
    if (path.resolve(silkPath) !== path.resolve(silk)) {
      const tmp = `${silk}.${process.pid}.${Date.now()}.tmp`;
      await fsp.copyFile(silkPath, tmp);
      await fsp.rename(tmp, silk);
    }
    const metaTmp = `${meta}.${process.pid}.${Date.now()}.tmp`;
    await fsp.writeFile(metaTmp, JSON.stringify(info, null, 2));
    await fsp.rename(metaTmp, meta);
  }

  async speak(text, { voiceId = '', style = '', seed = 42, maxChars = 0, signal } = {}) {
    if (!this.isEnabled()) {
      throw new TtsError('说话语音功能现在没开哦…请联系主人处理。', { code: 'DISABLED' });
    }
    const voice = resolveTtsVoiceProfile(voiceId || this.getDefaultVoiceId()) || this.listVoices()[0];
    if (!voice) throw new TtsError('说话声线还没准备好…请联系主人处理。', { code: 'VOICE_UNAVAILABLE' });
    const finalStyle = normalizeTtsStyle(style || this.style, this.style);
    const speechText = prepareSpeechText(text, { maxChars: maxChars || this.maxChars });
    if (!speechText) throw new TtsError('没有可朗读的文本。', { code: 'EMPTY' });
    const key = ttsCacheKey(voice.id, finalStyle, speechText);
    const cached = await this.readCache(key);
    if (cached) {
      this.logger?.info?.(`[tts] 命中缓存 voice=${voice.id} style=${finalStyle} key=${key}`);
      return { ...cached, voiceId: voice.id, voiceName: voice.name, voiceLabel: voice.label };
    }
    return this.lock.run('tts-speak', async () => {
      const again = await this.readCache(key);
      if (again) {
        this.logger?.info?.(`[tts] 命中缓存 voice=${voice.id} style=${finalStyle} key=${key}`);
        return { ...again, voiceId: voice.id, voiceName: voice.name, voiceLabel: voice.label };
      }
      const startedAt = this.now();
      this.logger?.info?.(`[tts] 开始合成说话语音 voice=${voice.id} style=${finalStyle} chars=${speechText.length}`);
      const response = await this.requestSpeech(speechText, {
        voiceId: voice.id,
        style: finalStyle,
        seed,
        signal,
      });
      const wav = Buffer.from(String(response?.audio_base64 || ''), 'base64');
      if (!wav || wav.length < 100) throw new TtsError('TTS 工作进程未返回音频数据', { code: 'SYNTH_FAILED' });
      const { silk: finalSilk } = this.cachePaths(key);
      const encoded = await this.encodeWavBufferToSilk(wav, finalSilk, { signal });
      const durationSec =
        Number(response?.duration_sec) > 0 ? Number(response.duration_sec) : Number(encoded.durationSec) || 0;
      const info = {
        text: speechText,
        voiceId: voice.id,
        voiceName: voice.name,
        voiceLabel: voice.label,
        style: finalStyle,
        durationSec,
        bytes: encoded.bytes,
        createdAt: nowIso(this.now()),
      };
      await this.writeCache(key, info, finalSilk);
      const elapsedMs = Math.max(0, this.now() - startedAt);
      this.logger?.info?.(
        `[tts] 合成完成 voice=${voice.id} style=${finalStyle} duration=${durationSec}s bytes=${encoded.bytes} elapsed=${(elapsedMs / 1000).toFixed(1)}s`,
      );
      return {
        ...info,
        path: finalSilk,
        cached: false,
        elapsedMs,
        synthElapsedSec: Number(response?.elapsed_sec) || undefined,
        workerHost: this.worker?.host || this.remoteHosts[0] || 'local',
      };
    });
  }

  async warmup() {
    if (!this.isEnabled() || typeof this.workerRunner === 'function' || this.stopping) return null;
    try {
      const worker = await this.ensureWorker();
      return worker;
    } catch (err) {
      this.logger?.warn?.(`[tts] 说话语音预热失败：${err?.message || err}`);
      return null;
    }
  }

  stop() {
    this.stopping = true;
    const worker = this.worker;
    if (!worker) return;
    try {
      worker.child.stdin.write(`${JSON.stringify({ action: 'exit' })}\n`);
    } catch {
      // ignore
    }
    this.killWorker(worker);
  }
}
