import fs from 'node:fs';
import path from 'node:path';

/** 机器人运行状态文件（只含 PID/时间/服务商等非敏感信息，用于切换脚本确认真实就绪） */
export function botStatusPath(dataDir) {
  return path.join(dataDir, 'bot-status.json');
}

export function writeBotStatus(dataDir, status) {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    const file = botStatusPath(dataDir);
    const tmp = `${file}.${process.pid}.tmp`;
    const payload = { ...status, updatedAt: new Date().toISOString() };
    fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

export function readBotStatus(dataDir) {
  try {
    const data = JSON.parse(fs.readFileSync(botStatusPath(dataDir), 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

export function removeBotStatus(dataDir, pid) {
  try {
    const status = readBotStatus(dataDir);
    if (status && Number(status.pid) !== Number(pid)) return false;
    fs.rmSync(botStatusPath(dataDir), { force: true });
    return true;
  } catch {
    return false;
  }
}
