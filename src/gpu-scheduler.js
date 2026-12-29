import { execFile } from 'node:child_process';

const NVIDIA_SMI_QUERY = 'nvidia-smi --query-gpu=utilization.gpu,memory.free,memory.total --format=csv,noheader,nounits';

export class GpuSchedulerError extends Error {
  constructor(message, { code = 'GPU_SCHEDULER_ERROR', cause = undefined } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'GpuSchedulerError';
    this.code = code;
  }
}

/** 解析 `nvidia-smi --query-gpu=utilization.gpu,memory.free,memory.total --format=csv,noheader,nounits` 的第一行 */
export function parseNvidiaSmiOutput(output) {
  const line = String(output ?? '')
    .split(/\r?\n/)
    .map((item) => item.trim())
    .find(Boolean);
  if (!line) return null;
  const parts = line.split(',').map((item) => item.trim());
  if (parts.length < 2) return null;
  const utilization = Number.parseFloat(parts[0]);
  const freeMb = Number.parseFloat(parts[1]);
  const totalMb = parts[2] !== undefined ? Number.parseFloat(parts[2]) : null;
  if (!Number.isFinite(utilization) || !Number.isFinite(freeMb)) return null;
  return {
    utilization,
    freeMb,
    totalMb: Number.isFinite(totalMb) ? totalMb : null,
  };
}

function execFileCapture(execFileImpl, command, args, { timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    execFileImpl(
      command,
      args,
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) {
          const detail = String(stderr || '').trim();
          const wrapped = new Error(detail || err?.message || String(err));
          wrapped.code = err?.code;
          wrapped.killed = Boolean(err?.killed);
          reject(wrapped);
          return;
        }
        resolve(String(stdout || ''));
      },
    );
  });
}

/**
 * 默认 GPU 探测：本地直接调用 nvidia-smi；SSH 节点通过 `ssh -o BatchMode=yes host ...` 查询。
 * 探测失败不会抛异常，而是返回 `{ ok:false, error }`，由调度器跳过/等待该节点。
 */
export function createGpuProbe({ execFileImpl = execFile, sshCommand = 'ssh', now = () => Date.now() } = {}) {
  return async function probeNode(node, { timeoutMs = 8000 } = {}) {
    const at = now();
    try {
      let stdout;
      if (node?.transport === 'ssh') {
        const connectTimeout = Math.max(2, Math.ceil(Number(timeoutMs) / 1000));
        const args = [
          '-o',
          'BatchMode=yes',
          '-o',
          `ConnectTimeout=${connectTimeout}`,
          '-o',
          'ServerAliveInterval=5',
          '-o',
          'ServerAliveCountMax=1',
        ];
        if (node.port && Number(node.port) !== 22) args.push('-p', String(node.port));
        if (Array.isArray(node.sshArgs)) args.push(...node.sshArgs.map(String));
        args.push(String(node.host), NVIDIA_SMI_QUERY);
        stdout = await execFileCapture(execFileImpl, sshCommand, args, { timeoutMs });
      } else {
        stdout = await execFileCapture(
          execFileImpl,
          'nvidia-smi',
          ['--query-gpu=utilization.gpu,memory.free,memory.total', '--format=csv,noheader,nounits'],
          { timeoutMs },
        );
      }
      const parsed = parseNvidiaSmiOutput(stdout);
      if (!parsed) return { ok: false, error: '无法解析 nvidia-smi 输出', at };
      return { ok: true, ...parsed, at };
    } catch (err) {
      return { ok: false, error: err?.message || String(err), at };
    }
  };
}

/**
 * 简单的多 GPU 任务调度器：
 * - 每个 GPU 节点同一时间只执行一个任务（本地 + 两个 SSH 服务器最多 3 个并发）；
 * - 每次调度前探测节点 GPU（nvidia-smi），优先选择空闲（利用率低且显存足够）的节点；
 * - 若没有空闲节点，默认仍可从“没有大肥鱼任务但被外部程序占用”的节点里选负载较低/显存更充足的
 *   （服务器允许排队共享；设 `requireIdle=true` 可改为只调度空闲节点）；
 * - 节点上的任务失败会自动释放槽位；`GPU_BUSY`（远端 flock 被占用）会自动重新排队。
 */
export class GpuScheduler {
  constructor({
    nodes = [],
    logger = null,
    probeNode = null,
    sshCommand = 'ssh',
    idleUtilPct = 15,
    requireIdle = false,
    minFreeMb = {},
    probeIntervalMs = 5000,
    probeCacheMs = 2000,
    probeTimeoutMs = 8000,
    now = () => Date.now(),
    setTimer = setTimeout,
    clearTimer = clearTimeout,
  } = {}) {
    this.logger = logger;
    this.now = now;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.sshCommand = sshCommand || 'ssh';
    this.idleUtilPct = Math.max(0, Math.min(100, Number(idleUtilPct) || 0));
    this.requireIdle = Boolean(requireIdle);
    this.probeIntervalMs = Math.max(250, Number(probeIntervalMs) || 5000);
    this.probeCacheMs = Math.max(0, Number(probeCacheMs) || 0);
    this.probeTimeoutMs = Math.max(1000, Number(probeTimeoutMs) || 8000);
    const mins = minFreeMb && typeof minFreeMb === 'object' ? minFreeMb : {};
    this.minFreeMb = {
      image: Math.max(0, Number(mins.image) || 0),
      voice: Math.max(0, Number(mins.voice) || 0),
    };
    this.probeNode = probeNode || createGpuProbe({ sshCommand: this.sshCommand, now });

    const seenIds = new Set();
    const normalizedNodes = [];
    for (const [index, raw] of (Array.isArray(nodes) ? nodes : []).entries()) {
      if (!raw || raw.enabled === false) continue;
      const id = String(raw.id || `gpu-${index + 1}`).trim() || `gpu-${index + 1}`;
      if (seenIds.has(id)) continue;
      seenIds.add(id);
      const capabilities = Array.isArray(raw.capabilities) && raw.capabilities.length
        ? raw.capabilities.map((item) => String(item).trim()).filter(Boolean)
        : ['image'];
      normalizedNodes.push({
        ...raw,
        id,
        label: String(raw.label || id),
        transport: raw.transport === 'ssh' ? 'ssh' : 'local',
        host: String(raw.host || ''),
        port: Number(raw.port) || 22,
        priority: Number.isFinite(Number(raw.priority)) ? Number(raw.priority) : index,
        capabilities: [...new Set(capabilities)],
        minFreeMb: raw.minFreeMb ?? null,
      });
    }
    this.nodes = normalizedNodes;
    this.state = new Map(
      normalizedNodes.map((node) => [
        node.id,
        {
          node,
          busy: false,
          task: null,
          lastProbe: null,
          probing: null,
          cooldownUntil: 0,
        },
      ]),
    );
    this.pending = [];
    this.seq = 0;
    this.pumping = false;
    this.pumpAgain = false;
    this.timer = null;
    this.stopped = false;
  }

  hasCapability(kind) {
    return this.nodes.some((node) => node.capabilities.includes(String(kind)));
  }

  capableCount(kind) {
    return this.nodes.filter((node) => node.capabilities.includes(String(kind))).length;
  }

  minFreeForNode(node, kind) {
    if (typeof node?.minFreeMb === 'number' && Number.isFinite(node.minFreeMb)) return node.minFreeMb;
    if (node?.minFreeMb && typeof node.minFreeMb === 'object' && Number.isFinite(Number(node.minFreeMb[kind]))) {
      return Number(node.minFreeMb[kind]);
    }
    return this.minFreeMb[kind] ?? 0;
  }

  isProbeIdle(probe) {
    return Boolean(probe?.ok && Number.isFinite(Number(probe.utilization)) && Number(probe.utilization) <= this.idleUtilPct);
  }

  async refreshProbe(state, { force = false } = {}) {
    const now = this.now();
    if (!force && state.lastProbe && now - Number(state.lastProbe.at || 0) < this.probeCacheMs) {
      return state.lastProbe;
    }
    if (state.probing) return state.probing;
    state.probing = Promise.resolve()
      .then(() => this.probeNode(state.node, { timeoutMs: this.probeTimeoutMs, now }))
      .then((probe) => {
        const normalized =
          probe && typeof probe === 'object'
            ? {
                ok: Boolean(probe.ok),
                utilization: Number.isFinite(Number(probe.utilization)) ? Number(probe.utilization) : null,
                freeMb: Number.isFinite(Number(probe.freeMb)) ? Number(probe.freeMb) : null,
                totalMb: Number.isFinite(Number(probe.totalMb)) ? Number(probe.totalMb) : null,
                error: probe.error ? String(probe.error) : '',
                at: Number.isFinite(Number(probe.at)) ? Number(probe.at) : this.now(),
              }
            : { ok: false, utilization: null, freeMb: null, totalMb: null, error: '无探测结果', at: this.now() };
        if (!normalized.ok && !normalized.error) normalized.error = '探测失败';
        const previous = state.lastProbe;
        state.lastProbe = normalized;
        if (previous?.ok && !normalized.ok) {
          this.logger?.warn?.(`[gpu] 节点 ${state.node.label} 暂不可用：${normalized.error}`);
        } else if (previous && !previous.ok && normalized.ok) {
          this.logger?.info?.(
            `[gpu] 节点 ${state.node.label} 恢复：util ${Math.round(normalized.utilization)}% / free ${Math.round(normalized.freeMb)}MB`,
          );
        } else if (!previous && !normalized.ok) {
          this.logger?.debug?.(`[gpu] 节点 ${state.node.label} 探测失败：${normalized.error}`);
        }
        return normalized;
      })
      .catch((err) => {
        const failed = { ok: false, utilization: null, freeMb: null, totalMb: null, error: err?.message || String(err), at: this.now() };
        state.lastProbe = failed;
        return failed;
      })
      .finally(() => {
        state.probing = null;
      });
    return state.probing;
  }

  isNodeAvailable(state, kind, probe) {
    if (!state || state.busy) return false;
    if (this.now() < state.cooldownUntil) return false;
    if (!state.node.capabilities.includes(kind)) return false;
    if (!probe?.ok) return false;
    if (!Number.isFinite(Number(probe.freeMb))) return false;
    if (Number(probe.freeMb) < this.minFreeForNode(state.node, kind)) return false;
    if (this.requireIdle && !this.isProbeIdle(probe)) return false;
    return true;
  }

  pickCandidate(kind) {
    const candidates = [];
    for (const state of this.state.values()) {
      const probe = state.lastProbe;
      if (!this.isNodeAvailable(state, kind, probe)) continue;
      candidates.push({
        state,
        probe,
        idle: this.isProbeIdle(probe),
        priority: state.node.priority,
      });
    }
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => {
      if (a.idle !== b.idle) return a.idle ? -1 : 1;
      if (a.idle) {
        if (a.priority !== b.priority) return a.priority - b.priority;
        const utilDiff = Number(a.probe.utilization) - Number(b.probe.utilization);
        if (Math.abs(utilDiff) >= 1) return utilDiff;
        return Number(b.probe.freeMb) - Number(a.probe.freeMb);
      }
      // 没有空闲卡时，优先选择空闲显存更充足 / 外部利用率更低的节点
      const freeDiff = Number(b.probe.freeMb) - Number(a.probe.freeMb);
      if (Math.abs(freeDiff) >= 256) return freeDiff;
      const utilA = Number.isFinite(Number(a.probe.utilization)) ? Number(a.probe.utilization) : 100;
      const utilB = Number.isFinite(Number(b.probe.utilization)) ? Number(b.probe.utilization) : 100;
      if (Math.abs(utilA - utilB) >= 1) return utilA - utilB;
      return a.priority - b.priority;
    });
    return candidates[0];
  }

  sortPending() {
    this.pending.sort((a, b) => {
      if (b.priority !== a.priority) return b.priority - a.priority;
      if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
      return a.id.localeCompare(b.id);
    });
  }

  clearTimer() {
    if (this.timer) {
      this.clearTimer(this.timer);
      this.timer = null;
    }
  }

  scheduleProbeTimer() {
    if (this.timer || this.stopped || this.pending.length === 0) return;
    this.timer = this.setTimer(() => {
      this.timer = null;
      if (this.stopped) return;
      // 定时重新探测时强制刷新空闲节点，避免缓存把刚空闲的卡误判为忙
      for (const state of this.state.values()) {
        if (!state.busy) state.lastProbe = null;
      }
      void this.pump();
    }, this.probeIntervalMs);
    this.timer?.unref?.();
  }

  async pump() {
    if (this.stopped) return;
    if (this.pumping) {
      this.pumpAgain = true;
      return;
    }
    this.pumping = true;
    try {
      do {
        this.pumpAgain = false;
        if (this.stopped || this.pending.length === 0) break;
        const neededKinds = new Set(this.pending.map((task) => task.kind));
        const probes = [];
        for (const state of this.state.values()) {
          if (state.busy) continue;
          if (![...neededKinds].some((kind) => state.node.capabilities.includes(kind))) continue;
          probes.push(this.refreshProbe(state));
        }
        if (probes.length > 0) await Promise.all(probes);
        if (this.stopped) break;

        let assigned = true;
        while (assigned && this.pending.length > 0 && !this.stopped) {
          assigned = false;
          for (let i = 0; i < this.pending.length; i += 1) {
            const task = this.pending[i];
            const candidate = this.pickCandidate(task.kind);
            if (!candidate) continue;
            this.pending.splice(i, 1);
            const state = candidate.state;
            state.busy = true;
            state.task = task;
            state.lastProbe = candidate.probe;
            task.startedAt = this.now();
            const idleLabel = candidate.idle ? ' [空闲]' : '';
            this.logger?.info?.(
              `[gpu] 分配 ${task.label}（${task.id}）→ ${state.node.label}${idleLabel}（util ${Math.round(Number(candidate.probe.utilization))}% / free ${Math.round(Number(candidate.probe.freeMb))}MB，待调度 ${this.pending.length}）`,
            );
            void this.runTask(state, task, candidate);
            assigned = true;
            break;
          }
        }
      } while (this.pumpAgain && !this.stopped);
    } finally {
      this.pumping = false;
    }
    if (this.pending.length > 0 && !this.stopped) this.scheduleProbeTimer();
    else this.clearTimer();
  }

  async runTask(state, task, candidate) {
    const startedAt = this.now();
    try {
      const result = await task.work(state.node, { scheduler: this, task, probe: candidate.probe });
      state.busy = false;
      state.task = null;
      state.lastProbe = null;
      task.resolve(result);
      this.logger?.info?.(
        `[gpu] 完成 ${task.label}（${task.id}）@ ${state.node.label} 耗时=${((this.now() - startedAt) / 1000).toFixed(1)}s`,
      );
    } catch (err) {
      state.busy = false;
      state.task = null;
      state.lastProbe = null;
      if ((err?.nodeBusy || err?.code === 'GPU_BUSY') && !this.stopped) {
        state.cooldownUntil = this.now() + Math.max(this.probeIntervalMs, 1000);
        this.pending.unshift(task);
        this.sortPending();
        this.logger?.warn?.(`[gpu] ${state.node.label} 正被占用，任务重新排队：${task.label}（${task.id}）`);
      } else {
        task.reject(err);
        this.logger?.warn?.(
          `[gpu] 失败 ${task.label}（${task.id}）@ ${state.node.label}：${err?.message || err}`,
        );
      }
    } finally {
      state.busy = false;
      if (state.task === task) state.task = null;
      if (!this.stopped) void this.pump();
    }
  }

  submit(kind, work, { label = '', priority = 0 } = {}) {
    const normalizedKind = String(kind || 'image').trim() || 'image';
    if (typeof work !== 'function') {
      return Promise.reject(new TypeError('GpuScheduler.submit 需要一个任务函数'));
    }
    if (this.stopped) {
      return Promise.reject(new GpuSchedulerError('GPU 调度器已停止，任务已取消', { code: 'SCHEDULER_STOPPED' }));
    }
    if (!this.hasCapability(normalizedKind)) {
      return Promise.reject(
        new GpuSchedulerError(`没有支持 ${normalizedKind} 的 GPU 节点`, { code: 'NO_GPU_NODE' }),
      );
    }
    return new Promise((resolve, reject) => {
      const task = {
        id: `gpu-${++this.seq}`,
        kind: normalizedKind,
        work,
        label: String(label || normalizedKind),
        priority: Number.isFinite(Number(priority)) ? Number(priority) : 0,
        createdAt: this.now(),
        startedAt: null,
        resolve,
        reject,
      };
      this.pending.push(task);
      this.sortPending();
      void this.pump();
    });
  }

  snapshot() {
    const now = this.now();
    const nodes = [...this.state.values()].map((state) => {
      const probe = state.lastProbe;
      const idle = Boolean(!state.busy && this.isProbeIdle(probe));
      let status = 'unknown';
      if (state.busy) status = 'busy';
      else if (!probe) status = 'unknown';
      else if (!probe.ok) status = 'unreachable';
      else if (idle) status = 'idle';
      else status = 'external';
      return {
        id: state.node.id,
        label: state.node.label,
        transport: state.node.transport,
        host: state.node.host || '',
        capabilities: [...state.node.capabilities],
        status,
        busy: state.busy,
        idle,
        activeTask: state.task
          ? {
              id: state.task.id,
              kind: state.task.kind,
              label: state.task.label,
              startedAt: state.task.startedAt,
            }
          : null,
        probe: probe
          ? {
              ok: Boolean(probe.ok),
              utilization: probe.utilization,
              freeMb: probe.freeMb,
              totalMb: probe.totalMb,
              error: probe.error || '',
              at: probe.at,
            }
          : null,
        cooldownMs: Math.max(0, state.cooldownUntil - now),
      };
    });
    return {
      idleUtilPct: this.idleUtilPct,
      requireIdle: this.requireIdle,
      pending: this.pending.length,
      active: nodes.filter((node) => node.busy).length,
      nodes,
    };
  }

  async refreshStatus() {
    const probes = [];
    for (const state of this.state.values()) {
      if (state.busy) continue;
      probes.push(this.refreshProbe(state, { force: true }));
    }
    if (probes.length > 0) await Promise.all(probes);
    return this.snapshot();
  }

  stop() {
    if (this.stopped) return;
    this.stopped = true;
    this.clearTimer();
    const err = new GpuSchedulerError('GPU 调度器已停止，任务已取消', { code: 'SCHEDULER_STOPPED' });
    for (const task of this.pending.splice(0)) task.reject(err);
  }
}
