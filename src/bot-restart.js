import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { readBotStatus } from './bot-status.js';

const execFileAsync = promisify(execFile);
const DEFAULT_READY_TIMEOUT_MS = 45000;
const READY_LOG_PATTERN = /\[qq\].*(?:READY|已就绪)/;

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createRestartError(message, info = {}) {
  const err = new Error(message);
  err.name = 'BotRestartError';
  Object.assign(err, info);
  return err;
}

function normalizeForMatch(value) {
  return String(value ?? '')
    .replace(/\\/g, '/')
    .toLowerCase();
}

function stripTrailingSlash(value) {
  return String(value ?? '').replace(/\/+$/, '');
}

function isNodeCommandLine(raw) {
  const trimmed = String(raw ?? '').trim();
  const match = trimmed.match(/^"([^"]+)"|^(\S+)/);
  const token = match?.[1] || match?.[2] || '';
  return /(?:^|\/)node(?:\.exe)?$/i.test(token.replace(/\\/g, '/'));
}

/** 判断一条系统进程记录是否像本仓库的机器人（node ... src/index.js） */
export function isBotProcess(entry, { rootDir, selfPid } = {}) {
  const pid = Number(entry?.pid);
  if (!Number.isInteger(pid) || pid <= 0) return false;
  if (selfPid && pid === Number(selfPid)) return false;
  const raw = String(entry?.commandLine ?? '');
  if (!raw || !isNodeCommandLine(raw)) return false;
  const normalized = raw.replace(/\\/g, '/');
  const lower = normalized.toLowerCase();
  const rootNorm = stripTrailingSlash(normalizeForMatch(rootDir));
  const hasRootScript = Boolean(rootNorm) && lower.includes(`${rootNorm}/src/index.js`);
  const hasRelativeScript = /(?:^|[\s"'])src\/index\.js(?:\s|["']|$)/i.test(normalized);
  return hasRootScript || hasRelativeScript;
}

/** 从进程列表里筛出机器人；存在带仓库绝对路径的匹配时优先只返回这些 */
export function selectBotProcesses(processes, { rootDir, selfPid } = {}) {
  const list = Array.isArray(processes) ? processes : [];
  const matches = list.filter((entry) => isBotProcess(entry, { rootDir, selfPid }));
  const rootNorm = stripTrailingSlash(normalizeForMatch(rootDir));
  if (!rootNorm) return matches;
  const exact = matches.filter((entry) =>
    normalizeForMatch(entry?.commandLine).includes(`${rootNorm}/src/index.js`),
  );
  return exact.length > 0 ? exact : matches;
}

export function isPidAlive(pid) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  try {
    process.kill(n, 0);
    return true;
  } catch (err) {
    return err?.code !== 'ESRCH';
  }
}

async function listSystemProcesses({ platform = process.platform } = {}) {
  if (platform === 'win32') {
    const script =
      "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress";
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 15000, maxBuffer: 8 * 1024 * 1024 },
    );
    const text = String(stdout ?? '').trim();
    if (!text) return [];
    const parsed = JSON.parse(text);
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    return rows
      .map((row) => ({
        pid: Number(row?.ProcessId ?? row?.processId),
        commandLine: String(row?.CommandLine ?? row?.commandLine ?? ''),
      }))
      .filter((row) => Number.isInteger(row.pid) && row.pid > 0);
  }
  const { stdout } = await execFileAsync('ps', ['-eo', 'pid=,args='], {
    timeout: 10000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const rows = [];
  for (const line of String(stdout ?? '').split(/\r?\n/)) {
    const match = line.match(/^\s*(\d+)\s+(.+?)\s*$/);
    if (match) rows.push({ pid: Number(match[1]), commandLine: match[2] });
  }
  return rows;
}

export async function findBotProcesses({
  rootDir,
  selfPid = process.pid,
  listProcesses = listSystemProcesses,
} = {}) {
  const processes = await listProcesses();
  return selectBotProcesses(processes, { rootDir, selfPid });
}

async function waitUntilDead(pid, { timeoutMs, pollMs, isAlive, sleep }) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isAlive(pid)) return true;
    await sleep(pollMs);
  }
  return !isAlive(pid);
}

/** 结束旧机器人进程（Windows 用 taskkill 杀进程树；POSIX 先 SIGTERM 后 SIGKILL） */
export async function terminateBotProcess(
  pid,
  { platform = process.platform, timeoutMs = 5000, deps = {} } = {},
) {
  const n = Number(pid);
  if (!Number.isInteger(n) || n <= 0) return false;
  const isAlive = deps.isAlive ?? isPidAlive;
  const sleep = deps.sleep ?? defaultSleep;
  if (!isAlive(n)) return false;

  if (platform === 'win32') {
    await new Promise((resolve) => {
      const child = spawn('taskkill', ['/PID', String(n), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
      child.once('error', () => resolve());
      child.once('exit', () => resolve());
    });
    const dead = await waitUntilDead(n, { timeoutMs, pollMs: 100, isAlive, sleep });
    if (!dead) throw new Error(`无法结束旧机器人进程（PID ${n}）`);
    return true;
  }

  try {
    process.kill(n, 'SIGTERM');
  } catch (err) {
    if (err?.code === 'ESRCH') return false;
    throw err;
  }
  let dead = await waitUntilDead(n, { timeoutMs, pollMs: 100, isAlive, sleep });
  if (!dead) {
    try {
      process.kill(n, 'SIGKILL');
    } catch (err) {
      if (err?.code !== 'ESRCH') throw err;
    }
    dead = await waitUntilDead(n, { timeoutMs: 2000, pollMs: 100, isAlive, sleep });
  }
  if (!dead) throw new Error(`无法结束旧机器人进程（PID ${n}）`);
  return true;
}

function fileSizeOrZero(filePath) {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

function readNewText(filePath, offset = 0, maxBytes = 64 * 1024) {
  if (!filePath) return '';
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size <= offset) return '';
    const start = Math.max(offset, stat.size - maxBytes);
    const length = stat.size - start;
    const buffer = Buffer.alloc(length);
    const fd = fs.openSync(filePath, 'r');
    try {
      fs.readSync(fd, buffer, 0, length, start);
    } finally {
      fs.closeSync(fd);
    }
    return buffer.toString('utf8');
  } catch {
    return '';
  }
}

function readTail(filePath, offset = 0, maxChars = 500) {
  const text = readNewText(filePath, offset, 8192).replace(/\s+/g, ' ').trim();
  return text ? text.slice(-maxChars) : '';
}

/** 后台启动新机器人：绝对脚本路径 + 独立进程 + 日志追加到 logs/bot.*.log */
export async function startBotProcess({
  rootDir,
  dataDir,
  logDir,
  nodePath = process.execPath,
  env = process.env,
} = {}) {
  const logsDir = logDir || path.join(rootDir, 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const scriptPath = path.join(rootDir, 'src', 'index.js');
  if (!fs.existsSync(scriptPath)) {
    throw new Error(`找不到机器人入口：${scriptPath}`);
  }
  const stdoutPath = path.join(logsDir, 'bot.stdout.log');
  const stderrPath = path.join(logsDir, 'bot.stderr.log');
  const stdoutOffset = fileSizeOrZero(stdoutPath);
  const stderrOffset = fileSizeOrZero(stderrPath);
  const outFd = fs.openSync(stdoutPath, 'a');
  const errFd = fs.openSync(stderrPath, 'a');
  let child;
  try {
    child = spawn(nodePath, [scriptPath], {
      cwd: rootDir,
      env,
      detached: true,
      stdio: ['ignore', outFd, errFd],
      windowsHide: true,
    });
    await new Promise((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
  } finally {
    try {
      fs.closeSync(outFd);
    } catch {
      // ignore
    }
    try {
      fs.closeSync(errFd);
    } catch {
      // ignore
    }
  }
  if (!child?.pid) throw new Error('启动机器人失败：未返回进程 PID');
  child.unref();
  return {
    pid: child.pid,
    scriptPath,
    stdoutPath,
    stderrPath,
    stdoutOffset,
    stderrOffset,
    startedAt: Date.now(),
  };
}

/**
 * 等待新机器人真的连上 QQ 网关：
 * 优先看 data/bot-status.json 中同 PID 的 ready=true；同时兼容读取新 stdout 日志中的 READY。
 */
export async function waitForBotReady({
  pid,
  dataDir,
  stdoutPath,
  stderrPath,
  stdoutOffset = 0,
  stderrOffset = 0,
  timeoutMs = DEFAULT_READY_TIMEOUT_MS,
  pollMs = 250,
  deps = {},
} = {}) {
  const isAlive = deps.isAlive ?? isPidAlive;
  const sleep = deps.sleep ?? defaultSleep;
  const now = deps.now ?? Date.now;
  const readStatus = deps.readStatus ?? (() => readBotStatus(dataDir));
  const startedAt = now();
  for (;;) {
    const status = readStatus();
    if (status && Number(status.pid) === Number(pid) && status.ready === true) {
      await sleep(Math.min(150, pollMs));
      if (isAlive(pid)) return status;
    }
    const newStdout = readNewText(stdoutPath, stdoutOffset);
    if (newStdout && READY_LOG_PATTERN.test(newStdout) && isAlive(pid)) {
      await sleep(Math.min(150, pollMs));
      if (isAlive(pid)) return { pid, ready: true, source: 'log' };
    }
    if (!isAlive(pid)) {
      const detail = [readTail(stderrPath, stderrOffset), readTail(stdoutPath, stdoutOffset)]
        .filter(Boolean)
        .join(' | ');
      const suffix = detail ? `：${detail}` : '';
      throw new Error(`机器人进程已提前退出（PID ${pid}）${suffix}`);
    }
    if (now() - startedAt >= timeoutMs) {
      const hint = stderrPath || stdoutPath ? `；日志：${[stdoutPath, stderrPath].filter(Boolean).join(' / ')}` : '';
      throw new Error(`等待机器人网关就绪超时（${Math.max(1, Math.round(timeoutMs / 1000))} 秒，PID ${pid}）${hint}`);
    }
    await sleep(pollMs);
  }
}

/**
 * 自动重启机器人：检测旧进程 → 结束 → 后台启动新进程 → 等待网关 READY。
 * 失败时会清理新进程；错误对象带 wasRunning/previousPids/stage/pid，供调用方决定是否回滚。
 */
export async function restartBot({
  rootDir,
  dataDir = path.join(rootDir, 'data'),
  logDir,
  timeoutMs = DEFAULT_READY_TIMEOUT_MS,
  pollMs = 250,
  deps = {},
} = {}) {
  const findProcesses =
    deps.findProcesses ??
    ((opts) => findBotProcesses({ ...opts, ...(deps.listProcesses ? { listProcesses: deps.listProcesses } : {}) }));
  const terminate = deps.terminateProcess ?? ((pid) => terminateBotProcess(pid, { deps }));
  const start = deps.startProcess ?? startBotProcess;
  const waitReady = deps.waitForReady ?? waitForBotReady;

  let existing;
  try {
    existing = await findProcesses({ rootDir });
  } catch (err) {
    throw createRestartError(`无法检测当前机器人进程：${err?.message || err}`, {
      stage: 'detect',
      wasRunning: false,
      previousPids: [],
      cause: err,
    });
  }
  const previousPids = (Array.isArray(existing) ? existing : [])
    .map((item) => Number(item?.pid))
    .filter((pid) => Number.isInteger(pid) && pid > 0);
  const wasRunning = previousPids.length > 0;

  for (const pid of previousPids) {
    try {
      await terminate(pid);
    } catch (err) {
      throw createRestartError(`无法停止旧机器人进程（PID ${pid}）：${err?.message || err}`, {
        stage: 'stop',
        wasRunning,
        previousPids,
        cause: err,
      });
    }
  }

  let started = null;
  try {
    started = await start({ rootDir, dataDir, logDir });
    const newPid = Number(started?.pid);
    if (!Number.isInteger(newPid) || newPid <= 0) {
      throw new Error('启动机器人失败：未返回有效 PID');
    }
    const ready = await waitReady({
      pid: newPid,
      dataDir,
      stdoutPath: started.stdoutPath,
      stderrPath: started.stderrPath,
      stdoutOffset: started.stdoutOffset ?? 0,
      stderrOffset: started.stderrOffset ?? 0,
      timeoutMs,
      pollMs,
    });
    return {
      ...started,
      pid: newPid,
      ready,
      previousPids,
      restarted: wasRunning,
      wasRunning,
    };
  } catch (err) {
    const newPid = started?.pid ? Number(started.pid) : null;
    if (newPid) {
      try {
        await terminate(newPid);
      } catch {
        // 清理失败由错误信息提示
      }
    }
    throw createRestartError(`机器人重启失败：${err?.message || err}`, {
      stage: started ? 'ready' : 'start',
      wasRunning,
      previousPids,
      pid: newPid,
      cause: err,
    });
  }
}
