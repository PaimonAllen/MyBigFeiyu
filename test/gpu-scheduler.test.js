import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuScheduler, createGpuProbe, parseNvidiaSmiOutput } from '../src/gpu-scheduler.js';

const wait = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(fn, { timeoutMs = 1500, stepMs = 5 } = {}) {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor 超时');
    await wait(stepMs);
  }
}

test('parseNvidiaSmiOutput 与 createGpuProbe：本地/SSH 探测 GPU 利用率与显存', async () => {
  assert.deepEqual(parseNvidiaSmiOutput('12, 23000, 24576\n'), {
    utilization: 12,
    freeMb: 23000,
    totalMb: 24576,
  });
  assert.equal(parseNvidiaSmiOutput(''), null);
  assert.equal(parseNvidiaSmiOutput('bad output'), null);

  const calls = [];
  const execFileImpl = (command, args, opts, cb) => {
    calls.push({ command, args });
    if (command === 'nvidia-smi') {
      cb(null, '3, 15000, 24576\n', '');
      return;
    }
    if (command === 'ssh') {
      cb(null, '80, 2000, 32768\n', '');
      return;
    }
    cb(new Error('unexpected command'));
  };
  const probe = createGpuProbe({ execFileImpl, sshCommand: 'ssh', now: () => 123 });
  const local = await probe({ transport: 'local' }, { timeoutMs: 5000 });
  assert.deepEqual(local, { ok: true, utilization: 3, freeMb: 15000, totalMb: 24576, at: 123 });

  const remote = await probe(
    { transport: 'ssh', host: '1110-1-tzr', port: 2222, sshArgs: ['-i', 'id_test'] },
    { timeoutMs: 6000 },
  );
  assert.equal(remote.ok, true);
  assert.equal(remote.utilization, 80);
  assert.equal(remote.freeMb, 2000);
  const sshCall = calls.find((item) => item.command === 'ssh');
  assert.ok(sshCall.args.includes('1110-1-tzr'));
  assert.ok(sshCall.args.includes('2222'));
  assert.ok(sshCall.args.includes('BatchMode=yes'));
  assert.ok(sshCall.args.includes('-i'));
  assert.ok(sshCall.args.includes('id_test'));
  assert.equal(
    sshCall.args.at(-1),
    'nvidia-smi --query-gpu=utilization.gpu,memory.free,memory.total --format=csv,noheader,nounits',
  );

  const failing = createGpuProbe({
    execFileImpl: (_command, _args, _opts, cb) => cb(new Error('ssh connect failed')),
    now: () => 456,
  });
  const bad = await failing({ transport: 'local' }, { timeoutMs: 1000 });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /ssh connect failed/);
});

test('GpuScheduler：3 张卡最多同时 3 个任务、每卡同一时间只执行 1 个，优先空闲卡', async () => {
  const nodes = [
    { id: 'local', label: '本地 RTX', transport: 'local', priority: 0, capabilities: ['image', 'voice'] },
    { id: 'server1', label: '服务器1 V100', transport: 'ssh', host: '1110-1-tzr', priority: 1, capabilities: ['image'] },
    { id: 'server2', label: '服务器2 3090', transport: 'ssh', host: '1110-2-tzr', priority: 2, capabilities: ['image'] },
  ];
  const probeMap = {
    local: { ok: true, utilization: 65, freeMb: 9000 },
    server1: { ok: true, utilization: 5, freeMb: 28000 },
    server2: { ok: true, utilization: 3, freeMb: 24000 },
  };
  let now = 1000;
  const scheduler = new GpuScheduler({
    nodes,
    probeNode: async (node) => ({ ...probeMap[node.id], at: now }),
    now: () => now,
    probeCacheMs: 0,
    probeIntervalMs: 50,
    idleUtilPct: 15,
    minFreeMb: { image: 2500, voice: 1500 },
  });

  let active = 0;
  let maxActive = 0;
  const perNodeActive = new Map();
  let maxPerNode = 0;
  const nodeByTask = new Map();
  const releases = new Map();
  const submit = (name) =>
    scheduler.submit(
      'image',
      async (node) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        const next = (perNodeActive.get(node.id) || 0) + 1;
        perNodeActive.set(node.id, next);
        maxPerNode = Math.max(maxPerNode, next);
        nodeByTask.set(name, node.id);
        await new Promise((resolve) => releases.set(name, resolve));
        perNodeActive.set(node.id, (perNodeActive.get(node.id) || 1) - 1);
        active -= 1;
        return node.id;
      },
      { label: name },
    );

  const p1 = submit('a');
  await waitFor(() => releases.has('a'));
  const p2 = submit('b');
  await waitFor(() => releases.has('b'));
  const p3 = submit('c');
  await waitFor(() => releases.has('c'));

  // 服务器两张卡空闲（server1 优先级高于 server2），本地卡被外部占用（65%）只作为回退
  assert.equal(nodeByTask.get('a'), 'server1');
  assert.equal(nodeByTask.get('b'), 'server2');
  assert.equal(nodeByTask.get('c'), 'local');
  assert.equal(active, 3);
  assert.equal(maxActive, 3);
  assert.equal(maxPerNode, 1);
  assert.equal(scheduler.snapshot().active, 3);

  // 3 张卡都被大肥鱼任务占满后，第 4 个任务必须排队等待
  const p4 = submit('d');
  await wait(30);
  assert.equal(releases.has('d'), false);
  assert.equal(scheduler.snapshot().pending, 1);

  // 释放 server1 后，第 4 个任务应马上调度到刚空闲的 server1
  releases.get('a')('release-a');
  await waitFor(() => releases.has('d'));
  assert.equal(nodeByTask.get('d'), 'server1');
  assert.equal(active, 3);
  assert.equal(maxPerNode, 1);

  releases.get('b')('release-b');
  releases.get('c')('release-c');
  releases.get('d')('release-d');
  const results = await Promise.all([p1, p2, p3, p4]);
  assert.equal(results.length, 4);
  assert.equal(maxActive, 3);
  assert.equal(maxPerNode, 1);
  assert.equal(active, 0);
  assert.equal(scheduler.snapshot().pending, 0);
  assert.equal(scheduler.snapshot().active, 0);
  scheduler.stop();
});

test('GpuScheduler：requireIdle 只调度真正空闲卡；GPU_BUSY 自动重新排队；探测失败节点跳过', async () => {
  let now = 1000;
  let utilization = 80;
  const nodes = [{ id: 'local', label: '本地', transport: 'local', capabilities: ['image', 'voice'] }];
  const scheduler = new GpuScheduler({
    nodes,
    requireIdle: true,
    probeNode: async () => ({ ok: true, utilization, freeMb: 9000, totalMb: 12282, at: now }),
    now: () => now,
    probeCacheMs: 0,
    probeIntervalMs: 30,
    idleUtilPct: 15,
    minFreeMb: { image: 2500, voice: 1500 },
  });
  let started = false;
  const pending = scheduler.submit('image', async () => {
    started = true;
    return 'ok';
  });
  await wait(60);
  assert.equal(started, false);
  assert.equal(scheduler.snapshot().pending, 1);
  utilization = 2;
  now += 100;
  const result = await Promise.race([
    pending,
    wait(1500).then(() => {
      throw new Error('等待空闲 GPU 超时');
    }),
  ]);
  assert.equal(result, 'ok');
  assert.equal(started, true);
  scheduler.stop();

  // GPU_BUSY（远端 flock 被占用）会释放节点并重新调度到另一张卡
  const busyNodes = [
    { id: 'server1', label: 'V100', transport: 'ssh', host: 'h1', priority: 1, capabilities: ['image'] },
    { id: 'server2', label: '3090', transport: 'ssh', host: 'h2', priority: 2, capabilities: ['image'] },
  ];
  const busyScheduler = new GpuScheduler({
    nodes: busyNodes,
    probeNode: async (node) => ({ ok: true, utilization: 1, freeMb: 23000, totalMb: 24576, at: now }),
    now: () => now,
    probeCacheMs: 0,
    probeIntervalMs: 30,
    idleUtilPct: 15,
  });
  const attempts = [];
  const busyResult = await busyScheduler.submit('image', async (node) => {
    attempts.push(node.id);
    if (node.id === 'server1') {
      const err = new Error('lock busy');
      err.code = 'GPU_BUSY';
      err.nodeBusy = true;
      throw err;
    }
    return node.id;
  });
  assert.equal(busyResult, 'server2');
  assert.deepEqual(attempts, ['server1', 'server2']);
  busyScheduler.stop();

  // 探测失败节点会被跳过
  const skipScheduler = new GpuScheduler({
    nodes: busyNodes,
    probeNode: async (node) =>
      node.id === 'server1'
        ? { ok: false, error: 'ssh timeout', at: now }
        : { ok: true, utilization: 1, freeMb: 23000, totalMb: 24576, at: now },
    now: () => now,
    probeCacheMs: 0,
    idleUtilPct: 15,
  });
  const skipResult = await skipScheduler.submit('image', async (node) => node.id);
  assert.equal(skipResult, 'server2');
  skipScheduler.stop();

  // 无法识别的任务类型直接报错
  await assert.rejects(
    () => skipScheduler.submit('image', async () => 'x'),
    (err) => err.code === 'SCHEDULER_STOPPED',
  );
});
