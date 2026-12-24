import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PersonaStore, parsePersonaDocument } from '../src/persona.js';

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbf-persona-'));
  const defaultFile = path.join(dir, 'dafeiyu.md');
  const hachimiFile = path.join(dir, 'hachimi.md');
  fs.writeFileSync(
    defaultFile,
    '---\nname: 蓝色大肥鱼（鱼鱼）\nversion: v1\naliases: 默认,大肥鱼\ndefault_stickers: 大肥鱼\navatar: avatar-default.png\n---\n\n你是测试用的大肥鱼，会温柔地陪大家聊天和回答问题。\n',
    'utf8',
  );
  fs.writeFileSync(
    hachimiFile,
    '---\nname: 哈基米（Gemini 拟人态）\nversion: h1\naliases: 哈基米,hachimi\ndefault_stickers: 哈基米\navatar: avatar-hachimi.png\n---\n\n你是 Gemini 拟人化的星辰猫耳少女哈基米，软萌黏人又傲娇。\n',
    'utf8',
  );
  fs.writeFileSync(path.join(dir, 'avatar-default.png'), Buffer.from('default-avatar'));
  fs.writeFileSync(path.join(dir, 'avatar-hachimi.png'), Buffer.from('hachimi-avatar'));
  fs.writeFileSync(
    path.join(dir, 'NOTICE.md'),
    '---\nname: 说明\n---\n\n这个人设说明文件不应该出现在可选列表里，因为它不是人设文件。\n',
    'utf8',
  );
  const stateFile = path.join(dir, 'data', 'persona-state.json');
  return { dir, defaultFile, hachimiFile, stateFile };
}

test('parsePersonaDocument 解析 frontmatter aliases 与正文', () => {
  const p = parsePersonaDocument(
    '---\nname: 哈基米\naliases: 哈基米, hachimi ,猫娘\nversion: 1.0\n---\n\n正文内容足够长足够长足够长。',
  );
  assert.equal(p.name, '哈基米');
  assert.equal(p.version, '1.0');
  assert.deepEqual(p.aliases, ['哈基米', 'hachimi', '猫娘']);
  assert.match(p.body, /正文内容/);
});

test('PersonaStore 扫描人设、按别名切换、持久化状态并恢复默认', async () => {
  const ctx = setup();
  const opts = { rootDir: ctx.dir, stateFile: ctx.stateFile };
  const store = new PersonaStore(ctx.defaultFile, null, opts);
  const presets = await store.listPresets();
  assert.deepEqual(
    presets.map((p) => p.id),
    ['dafeiyu', 'hachimi'],
  );
  assert.equal(presets[0].isDefault, true);
  assert.equal(presets[0].defaultStickers, '大肥鱼');
  assert.equal(presets[0].avatar, 'avatar-default.png');
  assert.equal(presets[1].defaultStickers, '哈基米');
  assert.ok(presets[1].aliases.includes('哈基米'));

  let active = await store.get();
  assert.equal(active.name, '蓝色大肥鱼（鱼鱼）');
  assert.equal(active.presetId, 'dafeiyu');
  assert.equal(active.isDefault, true);
  assert.equal(active.defaultStickers, '大肥鱼');
  assert.equal(active.avatar, 'avatar-default.png');
  assert.equal(fs.readFileSync(path.join(ctx.dir, 'data', 'active-avatar.png'), 'utf8'), 'default-avatar');

  // 按 id/查询解析人设不会改变全局默认与 active-avatar（供按群切换使用）
  const scoped = await store.getById('hachimi');
  assert.equal(scoped.presetId, 'hachimi');
  assert.equal(scoped.defaultStickers, '哈基米');
  assert.match(scoped.body, /星辰猫耳少女/);
  const resolved = await store.resolvePreset('哈基米');
  assert.equal(resolved.preset.id, 'hachimi');
  assert.equal(resolved.persona.presetId, 'hachimi');
  assert.equal((await store.get()).presetId, 'dafeiyu');
  assert.equal(fs.readFileSync(path.join(ctx.dir, 'data', 'active-avatar.png'), 'utf8'), 'default-avatar');
  assert.equal(await store.getById('不存在'), null);
  assert.equal(await store.resolvePreset('不存在'), null);

  const changed = await store.setActive('哈基米');
  assert.equal(changed.preset.id, 'hachimi');
  assert.equal(changed.persona.name, '哈基米（Gemini 拟人态）');
  assert.equal(changed.preset.defaultStickers, '哈基米');
  active = await store.get();
  assert.equal(active.presetId, 'hachimi');
  assert.equal(active.isDefault, false);
  assert.equal(active.defaultStickers, '哈基米');
  assert.equal(active.avatar, 'avatar-hachimi.png');
  assert.match(active.body, /星辰猫耳少女/);
  const state = JSON.parse(fs.readFileSync(ctx.stateFile, 'utf8'));
  assert.equal(state.active, 'hachimi');
  assert.equal(state.default_stickers, '哈基米');
  assert.equal(state.avatar, 'avatar-hachimi.png');
  assert.equal(fs.readFileSync(path.join(ctx.dir, 'data', 'active-avatar.png'), 'utf8'), 'hachimi-avatar');

  // 跨实例恢复选择
  const store2 = new PersonaStore(ctx.defaultFile, null, opts);
  assert.equal((await store2.get()).presetId, 'hachimi');

  // 大小写/别名匹配 & 未知人设
  assert.equal((await store2.setActive('HACHIMI')).preset.id, 'hachimi');
  assert.equal(await store2.setActive('不存在的人设'), null);

  // 默认恢复
  const reset = await store2.setActive('默认');
  assert.equal(reset.preset.id, 'dafeiyu');
  assert.equal(reset.preset.defaultStickers, '大肥鱼');
  assert.equal((await store2.get()).presetId, 'dafeiyu');
  const stateReset = JSON.parse(fs.readFileSync(ctx.stateFile, 'utf8'));
  assert.equal(stateReset.active, null);
  assert.equal(stateReset.default_stickers, '大肥鱼');
  assert.equal(stateReset.avatar, 'avatar-default.png');
  assert.equal(fs.readFileSync(path.join(ctx.dir, 'data', 'active-avatar.png'), 'utf8'), 'default-avatar');

  // 文件热更新（mtime 变化后重新读取）
  await store2.setActive('hachimi');
  fs.writeFileSync(
    ctx.hachimiFile,
    '---\nname: 哈基米（Gemini 拟人态）\nversion: h2\naliases: 哈基米,hachimi\ndefault_stickers: 哈基米\navatar: avatar-hachimi.png\n---\n\n这是更新后的哈基米人设正文，依然软萌黏人又傲娇。\n',
    'utf8',
  );
  const future = new Date(Date.now() + 5000);
  fs.utimesSync(ctx.hachimiFile, future, future);
  assert.match((await store2.get()).body, /更新后的哈基米人设正文/);
});

test('内置人设文件存在且包含哈基米 prompt 关键内容', () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const hachimi = parsePersonaDocument(
    fs.readFileSync(path.join(root, 'bot', 'persona', 'hachimi.md'), 'utf8'),
  );
  assert.equal(hachimi.name, '哈基米（Gemini 拟人态）');
  assert.ok(hachimi.aliases.includes('哈基米'));
  assert.ok(hachimi.aliases.includes('hachimi'));
  assert.equal(hachimi.meta.default_stickers, '哈基米');
  assert.equal(hachimi.meta.avatar, 'bot/assets/personas/hachimi/avatar.png');
  assert.match(hachimi.body, /# Role: 哈基米（Gemini 拟人态）/);
  assert.match(hachimi.body, /本哈基米/);
  assert.match(hachimi.body, /软萌黏人/);
  assert.match(hachimi.body, /傲娇口嫌体正直/);
  assert.ok(hachimi.body.includes('(=^･ω･^=)'));
  assert.match(hachimi.body, /互动准则/);
  assert.match(hachimi.body, /猫耳和尾巴/);
  assert.match(hachimi.body, /星形发饰/);

  const dafeiyu = parsePersonaDocument(
    fs.readFileSync(path.join(root, 'bot', 'persona', 'dafeiyu.md'), 'utf8'),
  );
  assert.ok(dafeiyu.aliases.includes('大肥鱼'));
  assert.equal(dafeiyu.meta.default_stickers, '大肥鱼');
  assert.equal(dafeiyu.meta.avatar, 'bot/assets/avatar.png');
  assert.ok(dafeiyu.body.length > 100);
  assert.ok(fs.existsSync(path.join(root, 'bot', 'assets', 'personas', 'hachimi', 'avatar.png')));

  const niren = parsePersonaDocument(
    fs.readFileSync(path.join(root, 'bot', 'persona', 'niren.md'), 'utf8'),
  );
  assert.equal(niren.name, '拟人（群友口吻）');
  assert.ok(niren.aliases.includes('拟人'));
  assert.ok(niren.aliases.includes('niren'));
  assert.equal(niren.meta.style_mode, 'mimic_group');
  assert.equal(niren.meta.default_stickers, '大肥鱼');
  assert.equal(niren.meta.avatar, 'bot/assets/avatar.png');
  assert.match(niren.body, /不冒充/);
  assert.match(niren.body, /每个群/);
  assert.ok(niren.body.length > 100);
});
