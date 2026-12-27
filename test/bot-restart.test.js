import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  isBotProcess,
  restartBot,
  selectBotProcesses,
  waitForBotReady,
} from '../src/bot-restart.js';
import {
  botStatusPath,
  readBotStatus,
  removeBotStatus,
  writeBotStatus,
} from '../src/bot-status.js';

const makeTempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-bot-restart-'));

test('识别本仓库机器人进程：相对/绝对路径、node 限定、排除自身与无关进程', () => {
  const rootDir = 'E:\\GitHub_SYNC\\MyBigFeiyu';
  const processes = [
    { pid: 10, commandLine: '"C:\\CodeEnv\\Node\\node.exe" src/index.js' },
    { pid: 11, commandLine: '"C:\\CodeEnv\\Node\\node.exe" E:\\GitHub_SYNC\\MyBigFeiyu\\src\\index.js' },
    { pid: 12, commandLine: 'node scripts/switch-my-dafeiyu-api.mjs' },
    { pid: 13, commandLine: 'node src/other.js' },
    { pid: 14, commandLine: '"C:\\Program Files\\Adobe\\node.exe" "C:\\Adobe\\main.js"' },
    { pid: 15, commandLine: '"C:\\CodeEnv\\Node\\node.exe" src/index.js' },
    { pid: 16, commandLine: 'python C:\\repo\\src\\index.js' },
    { pid: 17, commandLine: '/usr/bin/node /opt/other-repo/src/index.js' },
  ];
  assert.equal(isBotProcess(processes[0], { rootDir, selfPid: 99 }), true);
  assert.equal(isBotProcess(processes[0], { rootDir, selfPid: 10 }), false);
  assert.equal(isBotProcess(processes[1], { rootDir }), true);
  assert.equal(isBotProcess(processes[2], { rootDir }), false);
  assert.equal(isBotProcess(processes[5], { rootDir }), true);
  assert.equal(isBotProcess(processes[6], { rootDir }), false);

  // 同时存在带仓库绝对路径的匹配时，只返回精确匹配的
  const exact = selectBotProcesses(processes, { rootDir, selfPid: 99 });
  assert.deepEqual(
    exact.map((p) => p.pid),
    [11],
  );

  // 没有绝对路径匹配时返回相对路径匹配
  const relativeOnly = selectBotProcesses(processes.slice(0, 2).concat(processes.slice(2)), {
    rootDir: 'E:\\SomeOtherRepo',
    selfPid: 99,
  });
  assert.deepEqual(
    relativeOnly.map((p) => p.pid).sort((a, b) => a - b),
    [10, 15],
  );
});

test('bot-status.json 写入/读取/按 PID 清理且不含敏感字段', () => {
  const dir = makeTempDir();
  assert.equal(botStatusPath(dir), path.join(dir, 'bot-status.json'));
  assert.equal(readBotStatus(dir), null);
  assert.equal(
    writeBotStatus(dir, {
      pid: 12345,
      ready: true,
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    }),
    true,
  );
  const status = readBotStatus(dir);
  assert.equal(status.pid, 12345);
  assert.equal(status.ready, true);
  assert.equal(status.provider, 'openai');
  assert.equal(typeof status.updatedAt, 'string');
  assert.equal(fs.readFileSync(botStatusPath(dir), 'utf8').includes('sk-'), false);

  assert.equal(removeBotStatus(dir, 99999), false);
  assert.equal(readBotStatus(dir).pid, 12345);
  assert.equal(removeBotStatus(dir, 12345), true);
  assert.equal(fs.existsSync(botStatusPath(dir)), false);
});

test('waitForBotReady 等待同 PID 的 ready 状态、兼容 READY 日志并报告提前退出', async () => {
  const dir = makeTempDir();
  writeBotStatus(dir, { pid: 4242, ready: true });
  const status = await waitForBotReady({
    pid: 4242,
    dataDir: dir,
    timeoutMs: 1000,
    pollMs: 5,
    deps: { isAlive: () => true, sleep: async () => {} },
  });
  assert.equal(status.pid, 4242);
  assert.equal(status.ready, true);

  const logDir = makeTempDir();
  const stdoutPath = path.join(logDir, 'bot.stdout.log');
  fs.writeFileSync(stdoutPath, '[qq] 官方网关已就绪（READY）\n', 'utf8');
  const viaLog = await waitForBotReady({
    pid: 5151,
    dataDir: path.join(logDir, 'data'),
    stdoutPath,
    timeoutMs: 1000,
    pollMs: 5,
    deps: { isAlive: () => true, sleep: async () => {} },
  });
  assert.equal(viaLog.source, 'log');

  const stderrPath = path.join(logDir, 'bot.stderr.log');
  fs.writeFileSync(stderrPath, 'Error: bad config\n', 'utf8');
  await assert.rejects(
    () =>
      waitForBotReady({
        pid: 6262,
        dataDir: path.join(logDir, 'data'),
        stderrPath,
        timeoutMs: 1000,
        pollMs: 5,
        deps: { isAlive: () => false, sleep: async () => {} },
      }),
    (err) => err.message.includes('提前退出') && err.message.includes('6262') && err.message.includes('bad config'),
  );
});

test('restartBot 检测旧进程→结束→启动→等待 READY；失败时清理新进程并保留回滚信息', async () => {
  const dir = makeTempDir();
  const calls = { terminated: [], started: 0, waited: [] };
  const success = await restartBot({
    rootDir: dir,
    dataDir: path.join(dir, 'data'),
    timeoutMs: 1234,
    deps: {
      findProcesses: async () => [{ pid: 111, commandLine: 'node src/index.js' }],
      terminateProcess: async (pid) => {
        calls.terminated.push(pid);
        return true;
      },
      startProcess: async () => {
        calls.started += 1;
        return {
          pid: 222,
          stdoutPath: path.join(dir, 'out.log'),
          stderrPath: path.join(dir, 'err.log'),
          stdoutOffset: 10,
          stderrOffset: 20,
        };
      },
      waitForReady: async (options) => {
        calls.waited.push(options);
        return { pid: options.pid, ready: true };
      },
    },
  });
  assert.equal(success.pid, 222);
  assert.equal(success.restarted, true);
  assert.equal(success.wasRunning, true);
  assert.deepEqual(success.previousPids, [111]);
  assert.deepEqual(calls.terminated, [111]);
  assert.equal(calls.started, 1);
  assert.equal(calls.waited[0].pid, 222);
  assert.equal(calls.waited[0].timeoutMs, 1234);
  assert.equal(calls.waited[0].dataDir, path.join(dir, 'data'));
  assert.equal(calls.waited[0].stdoutOffset, 10);

  const failCalls = { terminated: [] };
  await assert.rejects(
    () =>
      restartBot({
        rootDir: dir,
        dataDir: path.join(dir, 'data'),
        deps: {
          findProcesses: async () => [{ pid: 333, commandLine: 'node src/index.js' }],
          terminateProcess: async (pid) => {
            failCalls.terminated.push(pid);
            return true;
          },
          startProcess: async () => ({ pid: 444, stdoutPath: '', stderrPath: '' }),
          waitForReady: async () => {
            throw new Error('等待机器人网关就绪超时');
          },
        },
      }),
    (err) => {
      assert.equal(err.name, 'BotRestartError');
      assert.equal(err.stage, 'ready');
      assert.equal(err.wasRunning, true);
      assert.deepEqual(err.previousPids, [333]);
      assert.equal(err.pid, 444);
      assert.match(err.message, /重启失败/);
      return true;
    },
  );
  assert.deepEqual(failCalls.terminated, [333, 444]);

  const startFailCalls = { terminated: [] };
  await assert.rejects(
    () =>
      restartBot({
        rootDir: dir,
        dataDir: path.join(dir, 'data'),
        deps: {
          findProcesses: async () => [],
          terminateProcess: async (pid) => {
            startFailCalls.terminated.push(pid);
            return true;
          },
          startProcess: async () => {
            throw new Error('spawn failed');
          },
          waitForReady: async () => assert.fail('启动失败不应等待'),
        },
      }),
    (err) => {
      assert.equal(err.stage, 'start');
      assert.equal(err.wasRunning, false);
      assert.deepEqual(err.previousPids, []);
      assert.match(err.message, /spawn failed/);
      return true;
    },
  );
  assert.deepEqual(startFailCalls.terminated, []);
});
