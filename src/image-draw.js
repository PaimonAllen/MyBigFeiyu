import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getImageModelPreset } from './image-presets.js';
import {
  CharacterLookup,
  containsNsfwRequest,
  parseDrawRequest,
  resolveDrawOrientationSize,
} from './character-lookup.js';
import {
  buildDeterministicPrompt,
  buildLlmPromptMessages,
  composeFinalPrompt,
  parseLlmTagResponse,
} from './image-prompt.js';
import { truncateText } from './util/text.js';
import { redactSensitiveText } from './util/user-error.js';
import { GpuScheduler } from './gpu-scheduler.js';

export class ImageDrawError extends Error {
  constructor(message, { code = 'DRAW_ERROR', cause = undefined } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'ImageDrawError';
    this.code = code;
  }
}

function killChildTree(child) {
  if (!child) return;
  try {
    if (process.platform === 'win32' && child.pid) {
      spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      child.kill('SIGKILL');
    }
  } catch {
    // ignore
  }
}

const REQUIRED_MODEL_FILES = [
  'model_index.json',
  'unet/config.json',
  'unet/diffusion_pytorch_model.safetensors',
  'vae/config.json',
  'vae/diffusion_pytorch_model.safetensors',
  'text_encoder/model.safetensors',
  'text_encoder_2/model.safetensors',
];

export function quoteShellArg(value) {
  return `'${String(value ?? '').replace(/'/g, `'\\''`)}'`;
}

function remotePathExpr(value) {
  const text = String(value ?? '');
  if (text.startsWith('~/')) {
    return `"$HOME/${text.slice(2).replace(/"/g, '\\"')}"`;
  }
  return quoteShellArg(text);
}

/**
 * 开源二次元本地绘图服务：
 * - 主题先联网查询真实动漫角色（萌娘百科/维基百科 + 信息框设定），生成 Danbooru 提示词
 * - 可在后台排队串行调用 Python diffusers 工作进程长时间渲染（默认 NoobAI-XL V-Pred 1.0）
 * - 每个任务返回 Promise，由 QQ 运行时在完成后发送图片
 */
export class ImageDrawService {
  constructor({
    config,
    logger = null,
    llm = null,
    wallpaper = null,
    fetchImpl = globalThis.fetch,
    spawnImpl = spawn,
    workerRunner = null,
    lookup = null,
    scheduler = null,
    now = () => Date.now(),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  } = {}) {
    if (!config) throw new Error('ImageDrawService 需要 config');
    this.config = config;
    this.imageConfig = config.image || {};
    this.preset = getImageModelPreset(this.imageConfig.preset) || getImageModelPreset('noobai-xl-vpred');
    this.logger = logger;
    this.llm = llm;
    this.fetchImpl = fetchImpl;
    this.spawnImpl = spawnImpl;
    this.workerRunner = workerRunner;
    this.now = now;
    this.sleep = sleep;
    this.lookup =
      lookup ||
      new CharacterLookup({
        wallpaper,
        fetchImpl,
        logger,
        now,
      });
    this.outDir = this.imageConfig.outDir || path.join(config.dataDir || 'data', 'image-gen');
    this.maxQueue = Math.max(1, Number(this.imageConfig.maxQueue) || 8);
    this.cooldownMs = Math.max(0, Number(this.imageConfig.cooldownSec) || 0) * 1000;
    this.sshCommand = config.gpu?.sshCommand || 'ssh';
    this.ownsScheduler = !scheduler;
    this.scheduler =
      scheduler ||
      new GpuScheduler({
        nodes: [
          {
            id: 'local',
            label: '本地 GPU',
            transport: 'local',
            priority: 0,
            capabilities: ['image', 'voice'],
          },
        ],
        logger,
        probeNode: async () => ({ ok: true, utilization: 0, freeMb: 999999, totalMb: null, at: now() }),
        idleUtilPct: 100,
        probeCacheMs: 0,
        probeIntervalMs: 1000,
      });
    this.maxParallel = Math.max(1, this.scheduler.capableCount?.('image') || 1);
    this.queue = [];
    this.activeJobs = new Set();
    this.activeChildren = new Set();
    this.workerStdoutLimit = 64 * 1024 * 1024;
    this.lastSubmitByKey = new Map();
    this.stopped = false;
    this.lastCleanupAt = 0;
  }

  missingAssets() {
    const missing = [];
    if (!this.imageConfig.enabled) missing.push('IMAGE_ENABLED=false');
    if (!this.imageConfig.pythonPath || !fs.existsSync(this.imageConfig.pythonPath)) {
      missing.push('Python 绘图环境（运行 scripts/setup-image.ps1）');
    }
    if (!this.imageConfig.workerScript || !fs.existsSync(this.imageConfig.workerScript)) {
      missing.push('scripts/image/generate.py');
    }
    if (!this.imageConfig.modelDir) {
      missing.push('IMAGE_MODEL_DIR');
    } else {
      for (const rel of REQUIRED_MODEL_FILES) {
        if (!fs.existsSync(path.join(this.imageConfig.modelDir, rel))) {
          missing.push(`模型权重 ${rel}`);
          break;
        }
      }
    }
    return missing;
  }

  isReady() {
    return Boolean(this.imageConfig.enabled) && this.missingAssets().length === 0;
  }

  status() {
    const missing = this.missingAssets();
    return {
      enabled: this.imageConfig.enabled !== false,
      ready: this.isReady(),
      preset: this.preset.id,
      model: this.preset.label,
      modelDir: this.imageConfig.modelDir,
      queueLength: this.queue.length,
      running: this.activeJobs.size > 0,
      runningCount: this.activeJobs.size,
      maxQueue: this.maxQueue,
      maxParallel: this.maxParallel,
      cooldownSec: this.cooldownMs / 1000,
      gpu: this.scheduler.snapshot?.() || null,
      missing,
    };
  }

  async refreshStatus() {
    if (this.scheduler?.refreshStatus) await this.scheduler.refreshStatus();
    return this.status();
  }

  submit({ topic, senderKey = '' } = {}) {
    if (this.stopped) {
      throw new ImageDrawError('机器人正在停止，暂时不能提交画图任务。', { code: 'CANCELLED' });
    }
    if (!this.imageConfig.enabled) {
      throw new ImageDrawError('画图功能现在没开哦…请联系主人处理。', { code: 'DISABLED' });
    }
    const parsed = parseDrawRequest(topic);
    if (!parsed.topic) {
      throw new ImageDrawError('画图主题是空的。', { code: 'EMPTY' });
    }
    if (containsNsfwRequest(parsed.topic)) {
      throw new ImageDrawError('大肥鱼只画全年龄向的二次元插画，这个主题不能画哦。', { code: 'NSFW' });
    }
    const missing = this.missingAssets();
    if (missing.length > 0) {
      this.logger?.warn?.(`[画图] 模型/环境未就绪：${missing.join(' / ')}`);
      throw new ImageDrawError('画图模型/环境还没准备好，请联系主人处理。', { code: 'NOT_READY' });
    }
    const now = this.now();
    if (senderKey && this.cooldownMs > 0 && this.lastSubmitByKey.has(senderKey)) {
      const last = this.lastSubmitByKey.get(senderKey) || 0;
      const waitMs = this.cooldownMs - (now - last);
      if (waitMs > 0) {
        throw new ImageDrawError(
          `画图冷却中，请 ${Math.ceil(waitMs / 1000)} 秒后再试。`,
          { code: 'COOLDOWN' },
        );
      }
    }
    const pendingCount = this.queue.length + this.activeJobs.size;
    if (pendingCount >= this.maxQueue) {
      throw new ImageDrawError(
        `画图队列已满（最多同时排队/渲染 ${this.maxQueue} 个任务），请稍后再试。`,
        { code: 'QUEUE_FULL' },
      );
    }

    const ahead = this.activeJobs.size + this.queue.length;
    const id = `img-${now.toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    let resolveJob;
    let rejectJob;
    const promise = new Promise((resolve, reject) => {
      resolveJob = resolve;
      rejectJob = reject;
    });
    // 防止调用方尚未挂载 catch 时出现未处理拒绝警告；原 Promise 仍可正常 await/catch
    promise.catch(() => {});
    const job = {
      id,
      topic: parsed.topic,
      orientation: parsed.orientation,
      requestedSeed: parsed.seed,
      senderKey,
      createdAt: now,
      status: 'queued',
      node: null,
      resolve: resolveJob,
      reject: rejectJob,
      promise,
    };
    if (senderKey) this.lastSubmitByKey.set(senderKey, now);
    this.queue.push(job);
    this.drain();
    return {
      id,
      ahead,
      topic: parsed.topic,
      orientation: parsed.orientation,
      preset: this.preset.id,
      promise,
    };
  }

  drain() {
    if (this.stopped) return;
    while (this.queue.length > 0 && this.activeJobs.size < this.maxParallel) {
      const job = this.queue.shift();
      job.status = 'running';
      this.activeJobs.add(job);
      void this.runScheduledJob(job);
    }
  }

  async runScheduledJob(job) {
    const startedAt = this.now();
    try {
      this.logger?.info?.(`[画图] 开始任务 ${job.id}：${truncateText(job.topic, 60)}`);
      const result = await this.scheduler.submit(
        'image',
        (node) => {
          job.node = node;
          this.logger?.info?.(`[画图] 任务 ${job.id} 分配到 GPU 节点 ${node.label || node.id || 'local'}`);
          return this.runJob(job, { startedAt, node });
        },
        { label: `画图:${truncateText(job.topic, 28)}` },
      );
      job.status = 'done';
      job.resolve(result);
    } catch (err) {
      job.status = 'error';
      this.logger?.warn?.(`[画图] 任务失败 ${job.id}：${err?.message || err}`);
      job.reject(err);
    } finally {
      this.activeJobs.delete(job);
      if (this.queue.length > 0 && !this.stopped) this.drain();
    }
  }

  async preparePrompt(topic) {
    const parsed = parseDrawRequest(topic);
    let profile = { found: false, topic: parsed.topic, tags: [], characterTags: [], appearanceTags: [] };
    try {
      const lookedUp = await this.lookup.lookup(parsed.topic);
      if (lookedUp && lookedUp.found) profile = lookedUp;
    } catch (err) {
      this.logger?.warn?.(`[画图] 联网检索角色失败，将按主题泛二次元绘制：${err?.message || err}`);
    }
    const local = buildDeterministicPrompt({
      topic: parsed.topic,
      profile,
      preset: this.preset,
    });
    let llmTags = null;
    let llmError = '';
    if (this.imageConfig.useLlmPrompt !== false && this.llm && typeof this.llm.chat === 'function') {
      try {
        const messages = buildLlmPromptMessages({
          topic: parsed.topic,
          profile,
          preset: this.preset,
          localPrompt: local,
        });
        const result = await this.llm.chat(messages, {
          purpose: 'image-prompt',
          temperature: 0.2,
          maxTokens: 1600,
          timeoutMs: 60000,
          sessionId: 'mybigfeiyu-image-prompt',
        });
        llmTags = parseLlmTagResponse(result?.text);
        if (!llmTags) llmError = 'LLM 返回不是合法 JSON，已回退本地提示词';
      } catch (err) {
        llmError = err?.message || String(err);
        this.logger?.warn?.(`[画图] LLM 提示词增强失败，使用本地提示词：${llmError}`);
      }
    }
    const final = composeFinalPrompt({
      topic: parsed.topic,
      profile,
      preset: this.preset,
      localPrompt: local,
      llmTags,
    });
    return {
      ...parsed,
      profile,
      localPrompt: local,
      finalPrompt: final,
      llmUsed: Boolean(llmTags),
      llmError,
    };
  }

  async runJob(job, { startedAt = this.now(), node = null } = {}) {
    const remote = node?.transport === 'ssh';
    const prepared = await this.preparePrompt(job.topic);
    if (this.stopped) {
      throw new ImageDrawError('机器人正在停止，画图任务已取消。', { code: 'CANCELLED' });
    }
    const dimensions = resolveDrawOrientationSize(
      this.preset,
      job.orientation || prepared.orientation,
      this.imageConfig.width,
      this.imageConfig.height,
    );
    const seed =
      job.requestedSeed != null
        ? job.requestedSeed
        : this.imageConfig.seed >= 0
          ? this.imageConfig.seed
          : crypto.randomInt(0, 2147483646);
    fs.mkdirSync(this.outDir, { recursive: true });
    const outputPath = path.join(this.outDir, `${job.id}.png`);
    const remoteOutputPath = `/tmp/mybigfeiyu-${job.id}.png`;
    const payload = {
      model_dir: remote ? node.modelDir || this.imageConfig.modelDir : this.imageConfig.modelDir,
      prompt: prepared.finalPrompt.prompt,
      negative_prompt: prepared.finalPrompt.negativePrompt,
      output: remote ? remoteOutputPath : outputPath,
      width: dimensions.width,
      height: dimensions.height,
      steps: this.imageConfig.steps,
      cfg_scale: this.imageConfig.cfgScale,
      seed,
      scheduler: this.preset.scheduler,
      prediction_type: this.preset.predictionType,
      rescale_zero_snr: Boolean(this.preset.rescaleZeroSnr),
      gpu_mode: this.imageConfig.gpuMode,
      ...(remote ? { emit_base64: true, delete_output: true } : {}),
    };

    const invokeWorker = () =>
      typeof this.workerRunner === 'function'
        ? this.workerRunner(payload, job, this, node)
        : remote
          ? this.runRemoteWorker(payload, job, node, outputPath)
          : this.runWorkerProcess(payload, job, node);
    let workerResult;
    const workerStartedAt = this.now();
    try {
      workerResult = await invokeWorker();
    } catch (err) {
      const workerElapsed = Math.max(0, this.now() - workerStartedAt);
      const retryable =
        typeof this.workerRunner !== 'function' &&
        err?.code === 'WORKER_FAILED' &&
        workerElapsed < 120_000 &&
        !/out of memory|显存|模型目录|缺少|not found|ENOENT/i.test(String(err?.message || ''));
      if (!retryable || this.stopped) throw err;
      this.logger?.warn?.(
        `[画图] ${job.id} 渲染进程异常退出（${(workerElapsed / 1000).toFixed(1)}s），稍后自动重试一次`,
      );
      await this.sleep(3000);
      if (this.stopped) throw new ImageDrawError('机器人正在停止，画图任务已取消。', { code: 'CANCELLED' });
      workerResult = await invokeWorker();
    }
    let stat = null;
    try {
      stat = fs.statSync(outputPath);
    } catch {
      stat = null;
    }
    if (!stat || !stat.isFile() || stat.size <= 0) {
      throw new ImageDrawError('绘图进程结束但没有生成图片文件。', { code: 'WORKER_FAILED' });
    }
    this.cleanupOutputs();
    const elapsedMs = Math.max(0, this.now() - startedAt);
    const characterLabel = prepared.profile?.found
      ? prepared.profile.characters?.length > 1
        ? prepared.profile.characters.map((item) => item.title).join(' / ')
        : prepared.profile.title
      : '通用';
    const nodeLabel = node?.label || node?.id || 'local';
    this.logger?.info?.(
      `[画图] 完成任务 ${job.id}：${payload.width}x${payload.height} seed=${seed} 角色=${characterLabel} GPU=${nodeLabel} 耗时=${(elapsedMs / 1000).toFixed(1)}s mode=${workerResult?.gpu_mode || payload.gpu_mode}`,
    );
    return {
      id: job.id,
      topic: prepared.topic,
      path: outputPath,
      width: Number(workerResult?.width) || payload.width,
      height: Number(workerResult?.height) || payload.height,
      seed,
      steps: payload.steps,
      cfgScale: payload.cfg_scale,
      model: this.preset.label,
      modelShort: this.preset.shortLabel,
      gpuMode: workerResult?.gpu_mode || payload.gpu_mode,
      gpuNode: node?.id || 'local',
      gpuLabel: nodeLabel,
      prompt: payload.prompt,
      negativePrompt: payload.negative_prompt,
      profile: prepared.profile,
      llmUsed: prepared.llmUsed,
      elapsedMs,
      generateSeconds: workerResult?.generate_seconds,
      fileBytes: stat.size,
    };
  }

  workerTimeoutMs() {
    return Math.max(60000, Number(this.imageConfig.timeoutMs) || 1800000);
  }

  parseWorkerJson(stdout) {
    const lines = String(stdout ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      try {
        const candidate = JSON.parse(lines[i]);
        if (candidate && typeof candidate === 'object') return candidate;
      } catch {
        // keep looking at earlier lines
      }
    }
    return null;
  }

  buildWorkerEnv() {
    return {
      ...process.env,
      PYTHONIOENCODING: 'utf-8',
      PYTHONUTF8: '1',
      HF_HUB_OFFLINE: '1',
      TRANSFORMERS_OFFLINE: '1',
      OMP_NUM_THREADS: '1',
      MKL_NUM_THREADS: '1',
      TOKENIZERS_PARALLELISM: 'false',
    };
  }

  buildRemoteCommand(node, timeoutMs) {
    const timeoutSec = Math.max(30, Math.ceil(timeoutMs / 1000) + 15);
    const lockFile = node?.lockFile || '/tmp/mybigfeiyu-gpu.lock';
    const pythonExpr = remotePathExpr(node?.pythonPath || this.imageConfig.pythonPath);
    const scriptExpr = remotePathExpr(node?.workerScript || this.imageConfig.workerScript);
    const remoteCommand = [
      'export PYTHONIOENCODING=utf-8 PYTHONUTF8=1 HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 TOKENIZERS_PARALLELISM=false',
      `exec flock -n -E 75 ${quoteShellArg(lockFile)} timeout -k 10 ${timeoutSec} ${pythonExpr} -u ${scriptExpr}`,
    ].join('; ');
    const args = [
      '-o',
      'BatchMode=yes',
      '-o',
      'ConnectTimeout=8',
      '-o',
      'ServerAliveInterval=10',
      '-o',
      'ServerAliveCountMax=3',
    ];
    if (node?.port && Number(node.port) !== 22) args.push('-p', String(node.port));
    if (Array.isArray(node?.sshArgs)) args.push(...node.sshArgs.map(String));
    args.push(String(node?.host || ''), remoteCommand);
    return { command: this.sshCommand, args, env: { ...process.env } };
  }

  runWorkerChild({ command, args, cwd, env, payload, job, node = null, timeoutMs, onResult = null }) {
    const isRemote = node?.transport === 'ssh';
    return new Promise((resolve, reject) => {
      let child;
      try {
        child = this.spawnImpl(command, args, {
          ...(cwd ? { cwd } : {}),
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
          env,
        });
      } catch (err) {
        reject(
          new ImageDrawError(`无法启动绘图进程：${redactSensitiveText(err?.message || err)}`, {
            code: 'WORKER_FAILED',
            cause: err,
          }),
        );
        return;
      }
      this.activeChildren.add(child);
      let stdout = '';
      let stdoutOverflow = false;
      let stderrTail = '';
      let settled = false;
      let timedOut = false;
      let timer = null;
      const finish = (err, value) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        this.activeChildren.delete(child);
        if (err) reject(err);
        else resolve(value);
      };
      timer = setTimeout(() => {
        timedOut = true;
        killChildTree(child);
        finish(
          new ImageDrawError(
            `绘图超时（超过 ${Math.round(timeoutMs / 60000)} 分钟）。可以稍后重试或减少步数/关闭占显存程序。`,
            { code: 'TIMEOUT' },
          ),
        );
      }, timeoutMs);
      child.on('error', (err) => {
        finish(
          new ImageDrawError(`绘图进程启动失败：${redactSensitiveText(err?.message || err)}`, {
            code: 'WORKER_FAILED',
            cause: err,
          }),
        );
      });
      child.stdin?.on?.('error', () => {});
      child.stdout?.setEncoding?.('utf8');
      child.stderr?.setEncoding?.('utf8');
      child.stdout?.on('data', (chunk) => {
        if (stdoutOverflow) return;
        stdout += String(chunk);
        if (stdout.length > this.workerStdoutLimit) {
          stdoutOverflow = true;
          stdout = '';
        }
      });
      child.stderr?.on('data', (chunk) => {
        const text = String(chunk);
        stderrTail = `${stderrTail}${text}`.slice(-8000);
        const prefix = isRemote ? `[画图 worker ${job.id} @${node.id}]` : `[画图 worker ${job.id}]`;
        for (const line of text.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (trimmed) this.logger?.debug?.(`${prefix} ${trimmed}`);
        }
      });
      child.on('close', (code) => {
        if (settled) return;
        if (this.stopped) {
          finish(new ImageDrawError('画图任务已因机器人停止而取消。', { code: 'CANCELLED' }));
          return;
        }
        if (stdoutOverflow) {
          finish(new ImageDrawError('绘图进程输出过大，无法解析结果。', { code: 'WORKER_FAILED' }));
          return;
        }
        const parsed = this.parseWorkerJson(stdout);
        if (code === 75) {
          const busyErr = new ImageDrawError(
            isRemote ? '远端显卡正被其他大肥鱼任务占用。' : 'GPU 正被其他任务占用。',
            { code: 'GPU_BUSY' },
          );
          busyErr.nodeBusy = true;
          finish(busyErr);
          return;
        }
        if (timedOut || code === 124) {
          finish(
            new ImageDrawError(
              `绘图超时（超过 ${Math.round(timeoutMs / 60000)} 分钟）。可以稍后重试或减少步数/关闭占显存程序。`,
              { code: 'TIMEOUT' },
            ),
          );
          return;
        }
        if (code === 0 && parsed?.ok) {
          try {
            finish(null, onResult ? onResult(parsed) : parsed);
          } catch (err) {
            finish(err);
          }
          return;
        }
        const tail = stderrTail
          .split(/\r?\n/)
          .map((line) => line.trim())
          .filter(Boolean)
          .slice(-3)
          .join(' | ');
        const reason = parsed?.error ? parsed.error : `exit code ${code}${tail ? `: ${tail}` : ''}`;
        const drawErr = new ImageDrawError(
          `绘图失败：${truncateText(redactSensitiveText(reason), 260)}`,
          { code: timedOut ? 'TIMEOUT' : 'WORKER_FAILED' },
        );
        drawErr.workerExitCode = code;
        drawErr.workerTimedOut = timedOut;
        finish(drawErr);
      });
      try {
        child.stdin?.end(JSON.stringify(payload));
      } catch (err) {
        finish(
          new ImageDrawError(`无法向绘图进程发送任务：${redactSensitiveText(err?.message || err)}`, {
            code: 'WORKER_FAILED',
            cause: err,
          }),
        );
      }
    });
  }

  runWorkerProcess(payload, job, node = null) {
    const timeoutMs = this.workerTimeoutMs();
    return this.runWorkerChild({
      command: this.imageConfig.pythonPath,
      args: [this.imageConfig.workerScript],
      cwd: this.config.rootDir || process.cwd(),
      env: this.buildWorkerEnv(),
      payload,
      job,
      node,
      timeoutMs,
    });
  }

  runRemoteWorker(payload, job, node, outputPath) {
    if (!node?.host) {
      return Promise.reject(new ImageDrawError('远端 GPU 节点未配置 SSH 主机。', { code: 'WORKER_FAILED' }));
    }
    const timeoutMs = this.workerTimeoutMs();
    const { command, args, env } = this.buildRemoteCommand(node, timeoutMs);
    return this.runWorkerChild({
      command,
      args,
      env,
      payload,
      job,
      node,
      timeoutMs,
      onResult: (parsed) => {
        const base64 = parsed?.image_base64;
        if (typeof base64 !== 'string' || !base64) {
          throw new ImageDrawError('远端绘图进程未返回图片数据。', { code: 'WORKER_FAILED' });
        }
        const data = Buffer.from(base64, 'base64');
        if (
          !data ||
          data.length < 8 ||
          data[0] !== 0x89 ||
          data[1] !== 0x50 ||
          data[2] !== 0x4e ||
          data[3] !== 0x47
        ) {
          throw new ImageDrawError('远端绘图进程返回的图片数据无效。', { code: 'WORKER_FAILED' });
        }
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        const tmp = `${outputPath}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmp, data);
        fs.renameSync(tmp, outputPath);
        return { ...parsed, output: outputPath, file_bytes: data.length };
      },
    });
  }

  cleanupOutputs() {
    const now = this.now();
    if (this.lastCleanupAt && now - this.lastCleanupAt < 3600_000) return;
    this.lastCleanupAt = now;
    try {
      if (!fs.existsSync(this.outDir)) return;
      const keepDays = Math.max(1, Number(this.imageConfig.keepDays) || 7);
      const keepFiles = Math.max(10, Number(this.imageConfig.keepFiles) || 200);
      const maxAgeMs = keepDays * 86400_000;
      const files = fs
        .readdirSync(this.outDir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.png'))
        .map((entry) => {
          const filePath = path.join(this.outDir, entry.name);
          let mtimeMs = 0;
          try {
            mtimeMs = fs.statSync(filePath).mtimeMs;
          } catch {
            mtimeMs = 0;
          }
          return { filePath, mtimeMs };
        })
        .sort((a, b) => b.mtimeMs - a.mtimeMs);
      for (let i = 0; i < files.length; i += 1) {
        if (i >= keepFiles || now - files[i].mtimeMs > maxAgeMs) {
          try {
            fs.rmSync(files[i].filePath, { force: true });
          } catch {
            // ignore cleanup failure
          }
        }
      }
    } catch (err) {
      this.logger?.warn?.(`[画图] 清理旧图片失败：${err?.message || err}`);
    }
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    while (this.queue.length > 0) {
      const job = this.queue.shift();
      job.reject(new ImageDrawError('机器人正在停止，画图任务已取消。', { code: 'CANCELLED' }));
    }
    for (const child of [...this.activeChildren]) {
      killChildTree(child);
    }
    this.activeChildren.clear();
    if (this.ownsScheduler) this.scheduler?.stop?.();
  }
}

export function formatDrawResultCaption(result) {
  const profile = result.profile;
  const lines = [`画好啦～「${truncateText(result.topic, 60)}」`];
  const characters = Array.isArray(profile?.characters) && profile.characters.length > 0
    ? profile.characters
    : profile?.found
      ? [profile]
      : [];
  if (characters.length > 0) {
    const describe = (item) => {
      const series = item.series?.label || item.series?.en || item.series?.zh || '';
      const name = item.primaryName || item.title || item.matchedTerm;
      const displayTitle = item.title || name;
      const alias = name && displayTitle && name !== displayTitle ? `（${name}）` : '';
      return `${displayTitle}${series ? ` · ${series}` : ''}${alias}`;
    };
    if (characters.length === 1) {
      const item = characters[0];
      const source = item.sources?.length ? `（联网参考：${item.sources.join('/')}）` : '';
      lines.push(`识别角色：${describe(item)}${source}`);
    } else {
      lines.push(`识别角色：${characters.map(describe).join('；')}`);
    }
  } else {
    lines.push('主题未匹配到具体动漫角色，按主题泛二次元绘制。');
  }
  const elapsedSec = Number.isFinite(Number(result.elapsedMs))
    ? (Number(result.elapsedMs) / 1000).toFixed(0)
    : '?';
  lines.push(
    `模型：${result.modelShort || result.model}｜${result.width}×${result.height}｜seed ${result.seed}｜${elapsedSec}s`,
  );
  return lines.join('\n');
}
