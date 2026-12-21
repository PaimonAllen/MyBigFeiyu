import fs from 'node:fs';
import path from 'node:path';

const MARKER_RE = /\[(?:表情|sticker)\s*[:：]\s*([^\]\n]{1,40})\]/gi;

/**
 * 从模型回复里提取表情标记（[表情:关键词] / [sticker:关键词]）。
 * 返回剥离标记后的正文和关键词（多个标记时取最后一个）。
 */
export function extractStickerMarker(text) {
  const raw = String(text ?? '');
  let query = '';
  const cleaned = raw.replace(MARKER_RE, (_match, value) => {
    const v = String(value ?? '').trim();
    if (v) query = v;
    return '';
  });
  const body = cleaned
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text: body, query };
}

/** 常见情绪/场景词的同义词表：让模型写“高兴/摸鱼/晚安”等也能匹配到合适的表情 */
const SYNONYMS = {
  开心: ['高兴', '快乐', '好耶', '耶', '庆祝', '欢呼', '棒', '赞', '哈哈', '笑', '愉快', '满足', '乐', '绷不住', '笑嘻了'],
  大笑: ['爆笑', '笑死', '好笑', '哈哈哈', '狂笑', '捧场'],
  兴奋: ['激动', '冲', '加油', '期待', '跃跃欲试', '好耶', '打气', '鼓励', '冲刺', '上号', '开黑'],
  喜欢: ['爱', '心动', '比心', '贴贴', '亲亲', '抱抱', '喜欢你', '表白', '爱了'],
  害羞: ['脸红', '不好意思', '羞', '羞涩', '不好意思'],
  得意: ['骄傲', '叉腰', '哼哼', '自豪', '小得意', '得意洋洋', '自信', '牌面', '排面', '装酷', '耍帅', '高冷'],
  惊讶: ['震惊', '惊', '不会吧', '哇', '惊呆', '目瞪口呆'],
  疑惑: ['问号', '?', '？', '不懂', '疑惑', '黑人问号', '满头问号', '啥', '凝视', '发呆', '在吗', '盯'],
  思考: ['想想', '思考', '考虑', '琢磨', '沉思', '嗯'],
  无语: ['汗', '服了', '无奈', '沉默', '尴尬', '...', '……', '无语子', '顺从', '算了'],
  难过: ['伤心', '失落', '委屈', '呜呜', '不开心', '沮丧', '破防', '失败'],
  哭: ['哭哭', '呜呜', '泪', '大哭', '委屈', '哭唧唧'],
  生气: ['气', '怒', '炸毛', '奶凶', '生气', '气鼓鼓', '恼', '急眼', '红温', '破防', '抓狂', '急了'],
  害怕: ['怕', '吓', '瑟瑟发抖', '惊恐', '慌了'],
  疲惫: ['困', '累', '睡觉', '晚安', '休息', '摆烂', '躺', '摸鱼', '好困', '累了', '开摆', '躺平'],
  赞同: ['赞', '点赞', '牛', '厉害', '同意', '确实', '好的', '收到', 'OK', '可以', '支持'],
  拒绝: ['不要', '不行', '拒绝', '漏', '哒咩', '不', 'non'],
  打招呼: ['你好', '嗨', '早安', '早上好', '冒泡', '探头', '在吗', 'hi', 'hello', '晚上好'],
  感谢: ['谢谢', '感谢', '多谢', '谢啦', '爱你', '感恩'],
  道歉: ['对不起', '抱歉', '我的错', 'sry', 'sorry'],
  安慰: ['抱抱', '摸摸头', '别难过', '没事', '安慰', '贴贴', '拍拍'],
  卖萌: ['可爱', '撒娇', '贴贴', '猫猫', '喵', '卖萌', '软萌', '滴捏'],
  搞怪: ['整活', '恶作剧', '调皮', '搞笑', '抽象', '整蛊', '轮椅', '沙雕', '西游寄'],
  嘲讽: ['嫌弃', '就这', '呵', '小丑', '嘲笑', '吐槽', '攻击性', '阴阳怪气'],
  吃瓜: ['围观', '看戏', '瓜', '热闹', '吃瓜群众'],
  摸鱼: ['咸鱼', '偷懒', '划水', '上班摸鱼', '不想工作', '上班', '打工'],
  干饭: ['吃饭', '饿了', '馋', '美食', '好吃', '干饭', '火锅', '奶茶', '干饭人'],
  工作: ['写代码', '加班', '上班', '打工', '干活', '搬砖', '工作'],
  游戏: ['打游戏', '开黑', '上号', '游戏', '玩游戏'],
  晚安: ['睡觉', '睡了', '困', '晚安', '好梦'],
  早安: ['早上好', '起床', '早安', '早'],
};

/**
 * 非默认套组的触发别名：关键词或上下文命中时启用对应套组。
 * 默认套组是「大肥鱼」（普通关键词只从单人套组挑）。
 */
const PACK_ALIASES = [
  { pack: '大肥鱼和GPT娘', re: /chatgpt|gpt娘|gpt|openai|白龙|双人|两人/i },
  { pack: '电棍', re: /电棍|otto|稳健棍|吉吉国王|侯国玉|吉吉国民|吉吉国/i },
  { pack: '超时空辉夜姬', re: /超时空辉夜姬|超かぐや姫|かぐや姫|辉夜姬|kaguya/i },
  { pack: '哈基米', re: /哈基米|hachimi|gemini娘|gemini猫|gemini|猫娘|猫猫|紫猫/i },
  { pack: '大肥鱼', re: /大肥鱼|鱼鱼|肥鱼|dafeiyu|bigfish/i },
  { pack: '奶龙', re: /奶龙|乃龙|奶蛙|小奶龙|naiwa|nailong/i },
  { pack: '维维', re: /维维|维为|张维为|张维维|(?:^|[^a-z])vv(?:$|[^a-z])|vv表情/i },
];

/** 回复语境里的常见词 → 情绪（只做小幅加分，避免压过显式关键词） */
const CONTEXT_HINTS = {
  哈哈: '开心',
  笑死: '大笑',
  好耶: '兴奋',
  抱抱: '安慰',
  贴贴: '喜欢',
  亲亲: '喜欢',
  摸鱼: '搞怪',
  吃瓜: '搞怪',
  晚安: '疲惫',
  困: '疲惫',
  谢谢: '感谢',
  早安: '打招呼',
  生气: '生气',
  呜呜: '哭',
  问号: '疑惑',
};

function expandTerms(query) {
  const raw = String(query ?? '').trim().toLowerCase();
  const out = new Set();
  if (!raw) return [];
  out.add(raw);
  for (const part of raw.split(/[\s,，、|/]+/)) {
    if (part) out.add(part);
  }
  for (const [head, syns] of Object.entries(SYNONYMS)) {
    const all = [head, ...syns].map((t) => t.toLowerCase());
    if (all.some((t) => raw === t || raw.includes(t) || (raw.length >= 2 && t.includes(raw)))) {
      out.add(head.toLowerCase());
      for (const s of syns) out.add(s.toLowerCase());
    }
  }
  return [...out].filter(Boolean);
}

function matchCount(haystack, terms) {
  const h = String(haystack ?? '').toLowerCase();
  if (!h) return 0;
  let n = 0;
  for (const t of terms) {
    if (!t) continue;
    if (h === t || h.includes(t)) n += 1;
    else if (t.length >= 2 && t.includes(h)) n += 1;
  }
  return n;
}

/**
 * 本地「大肥鱼」表情包目录与检索。
 * catalog.json 在 bot/assets/stickers/nekowhale/ 下，GIF 文件由 scripts/fetch-nekowhale-stickers.mjs 下载。
 */
export class StickerStore {
  constructor({ dir, logger = null, random = Math.random } = {}) {
    this.dir = dir ? path.resolve(dir) : null;
    this.logger = logger;
    this.random = random;
    this.stickers = [];
    this.loaded = false;
  }

  get available() {
    return this.stickers.length > 0;
  }

  get count() {
    return this.stickers.length;
  }

  get catalogInfo() {
    return this.catalogMeta || null;
  }

  async load() {
    this.loaded = true;
    this.stickers = [];
    this.catalogMeta = null;
    this.catalogMetas = [];
    if (!this.dir) return this;
    // 支持两种布局：
    // 1) dir/catalog.json（单套目录，兼容旧配置 STICKER_DIR=.../nekowhale）
    // 2) dir/<pack>/catalog.json（多套目录，默认 STICKER_DIR=bot/assets/stickers）
    const catalogFiles = [];
    const rootCatalog = path.join(this.dir, 'catalog.json');
    if (fs.existsSync(rootCatalog)) catalogFiles.push(rootCatalog);
    try {
      const entries = await fs.promises.readdir(this.dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const subCatalog = path.join(this.dir, entry.name, 'catalog.json');
        if (fs.existsSync(subCatalog)) catalogFiles.push(subCatalog);
      }
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        this.logger?.warn?.(`[sticker] 读取表情目录失败：${err?.message || err}`);
      }
    }
    if (catalogFiles.length === 0) {
      this.logger?.warn?.(
        '[sticker] 还没有本地表情包，可运行 node scripts/fetch-nekowhale-stickers.mjs 下载大肥鱼表情包',
      );
      return this;
    }

    let missing = 0;
    const seenPaths = new Set();
    for (const catalogFile of catalogFiles) {
      const baseDir = path.dirname(catalogFile);
      let catalog;
      try {
        catalog = JSON.parse(await fs.promises.readFile(catalogFile, 'utf8'));
      } catch (err) {
        this.logger?.warn?.(`[sticker] 读取表情目录失败 ${catalogFile}：${err?.message || err}`);
        continue;
      }
      const meta = {
        source: catalog.source,
        author: catalog.author,
        site: catalog.site,
        license: catalog.license,
        pack: catalog.pack || null,
        dir: baseDir,
      };
      if (!this.catalogMeta) this.catalogMeta = meta;
      this.catalogMetas.push(meta);

      const items = Array.isArray(catalog.stickers) ? catalog.stickers : [];
      for (const item of items) {
        if (!item || typeof item.id !== 'string' || typeof item.file !== 'string') continue;
        const abs = path.resolve(baseDir, ...item.file.split(/[\\/]+/).filter(Boolean));
        if (!abs.startsWith(baseDir)) continue;
        if (seenPaths.has(abs)) continue;
        if (!fs.existsSync(abs)) {
          missing += 1;
          continue;
        }
        seenPaths.add(abs);
        this.stickers.push({
          id: item.id,
          pack: item.pack || '大肥鱼',
          name: item.name || item.id.split('/').pop(),
          file: item.file,
          path: abs,
          emotion: item.emotion || '其他',
          tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
          text: item.text || '',
          use: item.use || '',
          desc: item.desc || '',
          meme: item.meme || '',
          dir: item.dir || '',
          hash: item.hash || '',
        });
      }
    }
    const packCounts = {};
    for (const s of this.stickers) packCounts[s.pack] = (packCounts[s.pack] || 0) + 1;
    const packSummary = Object.entries(packCounts).map(([p, n]) => `${p} ${n}`).join(' / ');
    this.logger?.info?.(
      `[sticker] 表情包已加载：${this.stickers.length} 张${packSummary ? `（${packSummary}）` : ''}${missing ? `；另有 ${missing} 张文件缺失，可运行 scripts/fetch-*.mjs 或补回本地素材` : ''}`,
    );
    return this;
  }

  async ensureLoaded() {
    if (!this.loaded) await this.load();
    return this;
  }

  score(sticker, terms, rawQuery, context) {
    let score = 0;
    const emotion = String(sticker.emotion || '').toLowerCase();
    const name = String(sticker.name || '').toLowerCase();
    const id = String(sticker.id || '').toLowerCase();
    const tags = (sticker.tags || []).map((t) => String(t).toLowerCase());
    const text = String(sticker.text || '').toLowerCase();
    const use = String(sticker.use || '').toLowerCase();
    const desc = String(sticker.desc || '').toLowerCase();

    if (rawQuery) {
      const q = rawQuery.toLowerCase();
      if (id === q || name === q || id.endsWith(`/${q}`)) score += 1000;
      else if (q.length >= 2 && name && (name.includes(q) || q.includes(name))) score += 180;
      for (const t of terms) {
        if (!t) continue;
        if (emotion === t) score += 90;
        else if (emotion.includes(t) || (t.length >= 2 && t.includes(emotion))) score += 45;
        if (tags.includes(t)) score += 70;
        else if (tags.some((tag) => tag === t || tag.includes(t) || (t.length >= 2 && t.includes(tag)))) {
          score += 32;
        }
        if (text && text.includes(t)) score += 40;
        if (name.includes(t) || (t.length >= 2 && t.includes(name))) score += 26;
        if (use.includes(t)) score += 12;
        if (desc.includes(t)) score += 8;
      }
    }
    if (context) {
      const ctx = String(context).toLowerCase();
      let ctxScore = 0;
      for (const tag of tags) {
        if (tag.length >= 2 && ctx.includes(tag)) ctxScore += 14;
      }
      if (name.length >= 2 && ctx.includes(name)) ctxScore += 20;
      if (emotion.length >= 2 && ctx.includes(emotion)) ctxScore += 8;
      for (const [word, emo] of Object.entries(CONTEXT_HINTS)) {
        if (ctx.includes(word) && emotion === emo) ctxScore += 10;
      }
      score += Math.min(ctxScore, 40);
    }
    return score;
  }

  /**
   * 根据关键词（情绪/场景/名字/ID）挑一张表情；同一会话最近用过的会被避开。
   * - `defaultPack` 指定当前人设的默认表情套组（如大肥鱼人设=大肥鱼、哈基米人设=哈基米），未传时回退大肥鱼；
   * - 关键词里带某个套组的名字或别名（如「电棍」「GPT娘」「哈基米」「大肥鱼」）→ 只从该套组挑；
   * - 普通关键词默认只用当前默认套组，语境提到其他套组时才把对应套组加入候选；
   * - 没有命中关键词时会用回复语境辅助，再不行就从候选套组里随机挑一张。
   */
  pick(query, { context = '', excludeIds = [], random = this.random, defaultPack: preferredPack = null, strictQuery = false } = {}) {
    if (this.stickers.length === 0) return null;
    const rawQuery = String(query ?? '').trim();
    const exclude = new Set(Array.isArray(excludeIds) ? excludeIds : []);
    const packNames = [...new Set(this.stickers.map((s) => s.pack))];
    const defaultPack =
      preferredPack && packNames.includes(preferredPack)
        ? preferredPack
        : packNames.includes('大肥鱼')
          ? '大肥鱼'
          : packNames.sort(
              (a, b) =>
                this.stickers.filter((s) => s.pack === b).length -
                this.stickers.filter((s) => s.pack === a).length,
            )[0];

    const matchPacks = (text) => {
      const matched = new Set();
      const value = String(text ?? '');
      if (!value) return matched;
      for (const pack of packNames) {
        if (pack === defaultPack) continue;
        if (value.includes(pack)) {
          matched.add(pack);
          continue;
        }
        const alias = PACK_ALIASES.find((a) => a.pack === pack);
        if (alias && alias.re.test(value)) matched.add(pack);
      }
      return matched;
    };

    const explicitPacks = matchPacks(rawQuery);
    const contextPacks = matchPacks(context);

    // 去掉套组触发词，让「/表情 电棍 急眼」里的「急眼」成为主要检索词
    let scoringQuery = rawQuery;
    for (const pack of explicitPacks) {
      scoringQuery = scoringQuery.split(pack).join(' ');
      const alias = PACK_ALIASES.find((a) => a.pack === pack);
      if (alias) scoringQuery = scoringQuery.replace(new RegExp(alias.re.source, 'gi'), ' ');
    }
    scoringQuery = scoringQuery.replace(/\s+/g, ' ').trim();
    const terms = expandTerms(scoringQuery);

    const defaultPackItems = this.stickers.filter((s) => s.pack === defaultPack);
    let base;
    if (explicitPacks.size > 0) {
      base = this.stickers.filter((s) => explicitPacks.has(s.pack));
      if (base.length === 0) base = this.stickers;
    } else {
      const contextItems = this.stickers.filter((s) => contextPacks.has(s.pack));
      if (contextItems.length > 0) {
        base = defaultPackItems.length > 0 ? [...defaultPackItems, ...contextItems] : contextItems;
      } else {
        base = defaultPackItems.length > 0 ? defaultPackItems : this.stickers;
      }
    }
    const packBonus = (sticker) => {
      if (sticker.pack === defaultPack) return 2;
      if (explicitPacks.has(sticker.pack) || contextPacks.has(sticker.pack)) return 14;
      return -4;
    };
    const scored = base.map((sticker) => {
      const baseScore = this.score(sticker, terms, scoringQuery, context);
      return {
        sticker,
        baseScore,
        score: baseScore + packBonus(sticker),
      };
    });
    // 严格模式（批量按关键词挑图）下，带检索词时必须真正命中词条，不能仅靠套组加分混入
    const positive = scored.filter((x) => (strictQuery && terms.length > 0 ? x.baseScore > 0 : x.score > 0));
    let candidates = positive.filter((x) => !exclude.has(x.sticker.id));
    if (candidates.length === 0 && positive.length > 0) {
      if (strictQuery) return null;
      candidates = positive;
    }
    if (candidates.length > 0) {
      const best = Math.max(...candidates.map((x) => x.score));
      // 高质量命中（精确 ID/名字/多个标签）时不混入明显弱相关的
      let finalists;
      if (best >= 180) finalists = candidates.filter((x) => x.score === best);
      else {
        const threshold = Math.max(12, best * 0.6);
        finalists = candidates.filter((x) => x.score >= threshold);
        if (finalists.length === 0) finalists = candidates.filter((x) => x.score === best);
      }
      return finalists[Math.min(finalists.length - 1, Math.floor(random() * finalists.length))].sticker;
    }
    if (strictQuery && terms.length > 0) return null;
    let fallback = base.filter((s) => !exclude.has(s.id));
    if (fallback.length === 0) fallback = base.slice();
    return fallback[Math.min(fallback.length - 1, Math.floor(random() * fallback.length))];
  }

  /**
   * 一次挑多张不重复的表情（最多 30 张）。
   * - 带关键词时只从命中的表情里挑（不拿无关的补齐）；关键词仅指定套组或为空时从该套组随机挑；
   * - 仍会避开 excludeIds 中最近用过的表情（除非候选已用尽）。
   */
  pickMany(query, count, options = {}) {
    const limit = Math.max(1, Math.min(30, Math.floor(Number(count) || 1)));
    const exclude = new Set(Array.isArray(options.excludeIds) ? options.excludeIds : []);
    const hasQuery = Boolean(String(query ?? '').trim());
    const seen = new Set();
    const picked = [];
    for (let i = 0; i < limit; i += 1) {
      const one = this.pick(query, {
        ...options,
        excludeIds: [...exclude],
        strictQuery: hasQuery,
      });
      if (!one || seen.has(one.id)) break;
      picked.push(one);
      seen.add(one.id);
      exclude.add(one.id);
    }
    return picked;
  }

  /** 给 prompt 用的简短可用关键词提示（可按需调整） */
  usageHint() {
    if (!this.available) return '';
    const emotions = [...new Set(this.stickers.map((s) => s.emotion))].filter(Boolean);
    return emotions.slice(0, 24).join('、');
  }
}
