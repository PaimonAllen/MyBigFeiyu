import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { SessionStore } from '../src/memory/session-store.js';
import { PersonaStore } from '../src/persona.js';
import { BigFeiyuBrain } from '../src/brain.js';

export class FakeLLM {
  constructor(handler) {
    this.handler = handler;
    this.calls = [];
  }

  async chat(messages, options = {}) {
    this.calls.push({ messages, options });
    if (typeof this.handler === 'function') {
      return this.handler(messages, options, this.calls.length);
    }
    if (this.handler && typeof this.handler === 'object') {
      return this.handler;
    }
    return { text: typeof this.handler === 'string' ? this.handler : '好的。', model: 'fake-model', usage: null };
  }

  chatCalls() {
    return this.calls.filter((c) => (c.options?.purpose || 'chat') === 'chat');
  }

  callsFor(purpose) {
    return this.calls.filter((c) => c.options?.purpose === purpose);
  }
}

export function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mybigfeiyu-test-'));
}

export function makeTestConfig(env = {}, rootDir = makeTempDir()) {
  const personaFile = path.join(rootDir, 'persona.md');
  if (!fs.existsSync(personaFile)) {
    fs.writeFileSync(
      personaFile,
      '---\nname: 测试鱼\nversion: test-1\n---\n你是测试用的大肥鱼，用自然、口语化的方式回答用户。\n',
      'utf8',
    );
  }
  const baseEnv = {
    QQ_APP_ID: 'test-app-id',
    QQ_APP_SECRET: 'test-app-secret',
    OPENCODE_API_KEY: 'sk-test-secret-123456',
    OPENCODE_BASE_URL: 'https://example.test/v1',
    OPENCODE_MODEL: 'test-model',
    OWNER_OPENID: 'owner-1',
    QQ_C2C_MODE: 'allowlist',
    QQ_C2C_ALLOWLIST: '',
    QQ_GROUP_MODE: 'allowlist',
    QQ_GROUP_ALLOWLIST: 'group-1',
    QQ_GROUP_ALIASES: '大肥鱼,肥鱼',
    PERSONA_FILE: personaFile,
    DATA_DIR: path.join(rootDir, 'data'),
    LOG_TO_FILE: 'false',
    LOG_LEVEL: 'silent',
    SUMMARY_ENABLED: 'true',
    HISTORY_MAX_MESSAGES: '24',
    HISTORY_KEEP_RECENT: '12',
    ...env,
  };
  const config = loadConfig({ env: baseEnv, rootDir });
  return { tmp: rootDir, config, env: baseEnv, personaFile };
}

export function makeBrain({
  env = {},
  llm,
  clock,
  random,
  now,
  rootDir,
  archive = null,
  stickers = null,
  news = null,
  weather = null,
  wallpaper = null,
  earthquake = null,
  voice = null,
  tts = null,
  webSearch = null,
  vision = null,
  imageGenerator = null,
} = {}) {
  const made = makeTestConfig(env, rootDir);
  const { config, tmp } = made;
  const sessions = new SessionStore({ dataDir: config.dataDir, logger: null });
  const personaStore = new PersonaStore(config.personaFile, null, {
    rootDir: config.rootDir,
    stateFile: path.join(config.dataDir, 'persona-state.json'),
  });
  const fake = llm ?? new FakeLLM('好的。');
  const brain = new BigFeiyuBrain({
    config,
    llm: fake,
    sessions,
    personaStore,
    logger: null,
    archive,
    stickers,
    news,
    weather,
    wallpaper,
    earthquake,
    voice,
    tts,
    webSearch,
    vision,
    imageGenerator,
    ...(clock ? { clock } : {}),
    ...(random ? { random } : {}),
    ...(now ? { now } : {}),
  });
  return { brain, config, sessions, personaStore, tmp, llm: fake, ...made };
}

let seq = 0;
export function c2cEvent(content, overrides = {}) {
  seq += 1;
  return {
    platform: 'qq',
    scope: 'c2c',
    conversationId: 'owner-1',
    senderId: 'owner-1',
    senderName: '主人',
    content,
    messageId: `c2c-${seq}`,
    mentioned: true,
    ...overrides,
  };
}

export function groupEvent(content, overrides = {}) {
  seq += 1;
  return {
    platform: 'qq',
    scope: 'group',
    conversationId: 'group-1',
    senderId: 'member-1',
    senderName: '小明',
    content,
    messageId: `group-${seq}`,
    rawEventType: 'GROUP_MESSAGE_CREATE',
    mentioned: false,
    ...overrides,
  };
}

export function cliEvent(content) {
  seq += 1;
  return {
    platform: 'cli',
    scope: 'c2c',
    conversationId: 'cli-local',
    senderId: 'cli-local-user',
    senderName: '本地终端',
    content,
    messageId: `cli-${seq}`,
    mentioned: true,
  };
}
