#!/usr/bin/env node
// 查看本地 + 两台 SSH 服务器的 GPU 空闲/占用状态与调度队列
// 用法：node scripts/gpu-status.mjs [--json]
import { loadAppEnv } from '../src/app.js';
import { GpuScheduler } from '../src/gpu-scheduler.js';

const asJson = process.argv.includes('--json');
const { config } = loadAppEnv();

if (!config.gpu?.schedulerEnabled || !Array.isArray(config.gpu.nodes) || config.gpu.nodes.length === 0) {
  console.log('GPU 调度器未启用（检查 .env 的 GPU_SCHEDULER_ENABLED / GPU_LOCAL_ENABLED / GPU_SERVER*_HOST）');
  process.exit(0);
}

const scheduler = new GpuScheduler({
  nodes: config.gpu.nodes,
  logger: { info() {}, warn() {}, error() {}, debug() {} },
  sshCommand: config.gpu.sshCommand,
  idleUtilPct: config.gpu.idleUtilPct,
  requireIdle: config.gpu.requireIdle,
  minFreeMb: config.gpu.minFreeMb,
  probeIntervalMs: config.gpu.probeIntervalMs,
  probeCacheMs: config.gpu.probeCacheMs,
  probeTimeoutMs: config.gpu.probeTimeoutMs,
});

try {
  const snapshot = await scheduler.refreshStatus();
  if (asJson) {
    console.log(JSON.stringify(snapshot, null, 2));
  } else {
    console.log(`GPU 调度器（空闲判定：利用率≤${snapshot.idleUtilPct}%${snapshot.requireIdle ? '，仅调度空闲节点' : '，无空闲时回退负载较低节点'}）`);
    for (const node of snapshot.nodes) {
      const probe = node.probe;
      const usage = probe?.ok
        ? `util=${Math.round(Number(probe.utilization))}% free=${Math.round(Number(probe.freeMb))}MB/${Math.round(Number(probe.totalMb) || 0)}MB`
        : probe
          ? `探测失败: ${probe.error || 'unknown'}`
          : '未探测';
      const label =
        node.status === 'busy'
          ? `任务中(${node.activeTask?.kind || '?'}:${node.activeTask?.label || ''})`
          : node.status === 'idle'
            ? '空闲'
            : node.status === 'external'
              ? '外部占用'
              : node.status === 'unreachable'
                ? '不可达'
                : '未知';
      console.log(`- ${node.id} [${node.label}] ${label}｜${usage}｜能力=${node.capabilities.join(',')}`);
    }
    console.log(`待调度任务：${snapshot.pending}；正在执行：${snapshot.active}/${snapshot.nodes.length}`);
  }
} finally {
  scheduler.stop();
}
