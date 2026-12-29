#!/usr/bin/env node
// 下载「肥鱼娘」TTS 声线所需资源：
// 1) 鲸鱼娘/大肥鱼二创声线参考音（mynya/jingjing-voice，作者 B站 @萌音nya，非商业署名使用）
// 2) Qwen3-TTS-12Hz-1.7B-Base（Apache-2.0，肥鱼娘 TTS 底模，约 4.5GB；可用 --skip-model 跳过）
// 用法：node scripts/fetch-tts-assets.mjs [--model-dir <dir>] [--voice-dir <dir>] [--skip-model] [--skip-voice] [--with-weights] [--check] [--connections 4]
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const argValue = (name, fallback) => {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] ?? fallback : fallback;
};
const hasFlag = (name) => argv.includes(name);
if (hasFlag('--help') || hasFlag('-h')) {
  console.log(`用法：node scripts/fetch-tts-assets.mjs [选项]
  --model-dir <目录>    Qwen3-TTS 底模目录（默认 runtime/tts-models/Qwen3-TTS-12Hz-1.7B-Base）
  --voice-dir <目录>    肥鱼娘参考音/署名目录（默认 bot/assets/voice/models/feiyuniang）
  --skip-model          只下载/校验参考音
  --skip-voice          只下载/校验 Qwen3-TTS 模型
  --with-weights        同时下载 jingjing-voice 仓库的旧版权重（约 33MB，仅存档不用）
  --check               只校验，不下载
  --connections <N>     大文件并行分段数（默认 4，1~8）`);
  process.exit(0);
}

const modelDir = path.resolve(ROOT, argValue('--model-dir', 'runtime/tts-models/Qwen3-TTS-12Hz-1.7B-Base'));
const voiceDir = path.resolve(ROOT, argValue('--voice-dir', 'bot/assets/voice/models/feiyuniang'));
const connections = Math.max(1, Math.min(8, Number(argValue('--connections', '4')) || 4));
const checkOnly = hasFlag('--check');
const skipModel = hasFlag('--skip-model');
const skipVoice = hasFlag('--skip-voice');
const withWeights = hasFlag('--with-weights');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MyBigFeiyu/0.3';
const QWEN_REPO = 'Qwen/Qwen3-TTS-12Hz-1.7B-Base';
const QWEN_MS_BASE = `https://www.modelscope.cn/api/v1/models/${QWEN_REPO}/repo`;
const QWEN_HF_BASE = `https://huggingface.co/${QWEN_REPO}/resolve/main`;
const JING_COMMIT = 'b5d3928c58bcfbe36bd8af37e52dd6034be709d2';
const JING_RAW_BASE = `https://raw.githubusercontent.com/mynya/jingjing-voice/${JING_COMMIT}`;

const MODEL_ASSETS = [
  ['config.json', 4494, 'b4f01752d15a488abde3e1ab44723ae4f4b9e68a4037257b098b3737893cc1f9'],
  ['generation_config.json', 245, 'f1b90b4513f3b34c62851049e2492d7b4c5940daf1276f89c82b8ef04127f3aa'],
  ['merges.txt', 1671839, '599bab54075088774b1733fde865d5bd747cbcc7a547c5bc12610e874e26f5e3'],
  ['model.safetensors', 3857413744, '38fc7fc51c5e776e840414b6fd443962e9411b9654888fd7913e4da643cb857c'],
  ['preprocessor_config.json', 127, 'efdde1022ea9d76928bf7a9cd53139138f5ba2e466e837f08f6105ab1af1c119'],
  ['tokenizer_config.json', 7344, 'dc3c31c3bdaedd5016382bb3cbe07323026775ad51f5a4fb564505992ae4a670'],
  ['vocab.json', 2776833, 'ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910'],
  ['speech_tokenizer/config.json', 2336, 'ee65bb901c876664ab8707c487157aa1a6ee57c65969b28fb5ec9dc211e68167'],
  ['speech_tokenizer/configuration.json', 76, '6bc26d64eb5024b4d1dab5a52371958b429256d6c9d59787f1f5294a54e0cebd'],
  ['speech_tokenizer/model.safetensors', 682293092, '836b7b357f5ea43e889936a3709af68dfe3751881acefe4ecf0dbd30ba571258'],
  ['speech_tokenizer/preprocessor_config.json', 234, 'fcb3805e597e786d4067706e602f6688524640f8d3396790e2e09b5942fcbdfb'],
].map(([relPath, size, sha256]) => ({ relPath, size, sha256 }));

const VOICE_ASSETS = [
  ['refs/05_408.wav', 131298, 'a2f938ca41eb2e3771ee0a9e6b40b2165c866fcd4e1d6e57a184321135d47454'],
  ['refs/05_690.wav', 56546, 'e93e8bc8969dbe8667cfe26c3b302f2282bd9906cd876ae5e5e0cee119c20a33'],
  ['refs/07_434.wav', 119010, '225ec6fb7018188dbe8560c64c6703458de2804ec364257bcad5abd98f39b2c3'],
  ['refs/12_1247.wav', 73954, '927af1b82898f5a3885ceb252501a6c596db65680bbed52dd24238529840256b'],
  ['refs/B01_669.wav', 206260, '843c69e36ef55bd454c2611148878e2dd28ff144db353229a81688da1bad77d1'],
  ['refs/ref_jing_10s.wav', 922598, '5236b18fc36e52a571582592c012090a211020b72a06a0befd70ae3f9e71dc9e'],
  ['refs/ref_jing_xie_10s.wav', 900018, '8e6eafe1cfd60c9d4e881a9f86257567ade86b258ed65a5601aac3e23b8f9ec1'],
  ['refs/speaker.wav', 416830, 'ebf2afc32960cb692fbb4f5a56025c15bc59e228e0adc371bb2139bf5ee51be9'],
  ['refs/shy.wav', 186504, 'f5ea16636cdd3e3d191084fc70bd83baa2d60a94176925f83da57b7766db1091'],
  ['refs/cheer.wav', 361492, '1a46b7e18bfe17bb478bb1fc6826e1518903850bd1175087afd94be055cbefd5'],
  ['refs/text.tsv', 297, '236f728b927e5d95efa04cb232b357773b0f399fd2fff396ec06a4af1da08811'],
].map(([relPath, size, sha256]) => ({ relPath, size, sha256 }));

const WEIGHT_ASSETS = [
  ['weights/index-r4.safetensors', 246816, '3ba1f834fd46eee83f84b30328a602c9303fc2473d6eec4b97154cb9097fa0c2'],
  ['weights/index-r8.safetensors', 492584, 'ddede477ce7c72556ae4759b71c3104ee7cf6c1fb436f49177bb395e36b574e5'],
  ['weights/jing-ab.safetensors', 27320928, '5e824079c6f66b6b80e5a08a7c38e5e9d13486ff6bd1f7cbe8456e307361ffae'],
  ['weights/jing-v2.safetensors', 27320928, 'b9c4701cf65fd174f1fac07efdbf8903bae74921500f93b6731676594f4bede4'],
  ['weights/jing.safetensors', 2099520, '8a9823e74ba08cb871679d41ad8cf512bf222ee0d34126a3a5176921c5f74155'],
  ['weights/kokoro-1.npy', 522368, '925775fefcf5f687e8bfdde73ce9da4b3069bca50f53d94d73c545cf509d8a2b'],
  ['weights/kokoro-2.npy', 522368, 'ab6e127475b70729a462c38fe95782919d6ee5f26abcfca1d9590b9f762e4439'],
  ['weights/kokoro-3.npy', 522368, '753b13a30308034ddf147d6dfb4bd0200f800cae8e5c22d09f3eb048ff214c11'],
].map(([relPath, size, sha256]) => ({ relPath, size, sha256 }));

function formatBytes(n) {
  if (n >= 1024 ** 3) return `${(n / 1024 ** 3).toFixed(2)}GB`;
  if (n >= 1024 ** 2) return `${(n / 1024 ** 2).toFixed(1)}MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)}KB`;
  return `${n}B`;
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function verify(dest, asset) {
  try {
    const stat = await fsp.stat(dest);
    if (!stat.isFile() || stat.size !== asset.size) return false;
    return (await sha256File(dest)) === asset.sha256;
  } catch {
    return false;
  }
}

function fileSizeOrZero(filePath) {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return 0;
  }
}

async function downloadChunk(urls, start, end, chunkPath) {
  const expected = end - start + 1;
  let have = Math.min(fileSizeOrZero(chunkPath), expected);
  if (have === expected) return;
  let lastError = null;
  for (let round = 0; round < 3; round += 1) {
    for (const url of urls) {
      if (have >= expected) return;
      const controller = new AbortController();
      let gotHeaders = false;
      let stalled = false;
      let lastProgressAt = Date.now();
      let stream = null;
      const timer = setInterval(() => {
        if (gotHeaders && Date.now() - lastProgressAt > 60_000) {
          stalled = true;
          controller.abort();
        }
      }, 10_000);
      const headerTimer = setTimeout(() => {
        if (!gotHeaders) controller.abort();
      }, 30_000);
      try {
        const from = start + have;
        const res = await fetch(url, {
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'User-Agent': UA,
            Range: `bytes=${from}-${end}`,
          },
        });
        gotHeaders = true;
        lastProgressAt = Date.now();
        clearTimeout(headerTimer);
        if (res.status === 416 && have >= expected) return;
        const fullIgnoringRange = res.status === 200 && start === 0 && have === 0 && expected === end + 1;
        if (res.status !== 206 && !fullIgnoringRange) throw new Error(`HTTP ${res.status}（期望 206 Range）`);
        if (!res.body) throw new Error('响应没有数据流');
        stream = fs.createWriteStream(chunkPath, have > 0 ? { flags: 'a' } : { flags: 'w' });
        let streamError = null;
        stream.on('error', (err) => {
          streamError = err;
        });
        for await (const raw of res.body) {
          if (streamError) throw streamError;
          const buf = Buffer.from(raw);
          if (!stream.write(buf)) {
            await new Promise((resolve) => {
              const onDrain = () => {
                stream.removeListener('close', onClose);
                resolve();
              };
              const onClose = () => {
                stream.removeListener('drain', onDrain);
                resolve();
              };
              stream.once('drain', onDrain);
              stream.once('close', onClose);
            });
          }
          have += buf.length;
          lastProgressAt = Date.now();
        }
        await new Promise((resolve, reject) => {
          if (streamError) {
            reject(streamError);
            return;
          }
          stream.once('error', reject);
          stream.end((err) => (err ? reject(err) : resolve()));
        });
        stream.removeListener('error', () => {});
        stream = null;
        if (have !== expected) throw new Error(`分块大小不完整（${have}/${expected}）`);
        return;
      } catch (err) {
        lastError = err;
        if (stream) {
          try {
            stream.destroy();
          } catch {
            // ignore
          }
          stream = null;
        }
        if (have >= expected) return;
        if (stalled) lastError = new Error('下载停滞超时');
      } finally {
        clearTimeout(headerTimer);
        clearInterval(timer);
      }
    }
    if (round < 2) await new Promise((resolve) => setTimeout(resolve, 1500 * (round + 1)));
  }
  throw new Error(lastError?.message || lastError || '下载失败');
}

async function downloadAsset(asset, destRoot, urlsForAsset) {
  const dest = path.join(destRoot, asset.relPath);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  if (await verify(dest, asset)) {
    console.log(`[跳过] ${asset.relPath}（校验通过）`);
    return;
  }
  if (checkOnly) throw new Error(`缺少或校验失败：${dest}`);
  await fsp.rm(`${dest}.part`, { force: true });
  const chunkCount = asset.size <= 64 * 1024 * 1024 ? 1 : Math.min(8, Math.max(2, Math.ceil(asset.size / (512 * 1024 * 1024))));
  const chunks = [];
  for (let i = 0; i < chunkCount; i += 1) {
    const start = Math.floor((asset.size * i) / chunkCount);
    const end = Math.floor((asset.size * (i + 1)) / chunkCount) - 1;
    const chunkPath = `${dest}.chunk-${i}`;
    const have = Math.min(fileSizeOrZero(chunkPath), end - start + 1);
    chunks.push({ index: i, start, end, chunkPath, have, done: have === end - start + 1, expected: end - start + 1 });
  }
  console.log(`[下载] ${asset.relPath}（${formatBytes(asset.size)}${chunkCount > 1 ? `，${chunkCount} 段 × ${connections} 连接` : ''}）`);
  let next = 0;
  let doneBytes = chunks.reduce((sum, item) => sum + item.have, 0);
  let lastReport = 0;
  const reportEvery = Math.max(16 * 1024 * 1024, asset.size * 0.1);
  const urls = urlsForAsset(asset);
  const worker = async () => {
    for (;;) {
      const idx = next;
      next += 1;
      const chunk = chunks[idx];
      if (!chunk) return;
      if (!chunk.done) {
        const before = fileSizeOrZero(chunk.chunkPath);
        await downloadChunk(urls, chunk.start, chunk.end, chunk.chunkPath);
        const after = fileSizeOrZero(chunk.chunkPath);
        doneBytes += Math.max(0, after - before);
        chunk.done = true;
      }
      if (doneBytes - lastReport >= reportEvery || doneBytes >= asset.size) {
        lastReport = doneBytes;
        console.log(`       ${asset.relPath}: ${((doneBytes / asset.size) * 100).toFixed(1)}%（${formatBytes(doneBytes)} / ${formatBytes(asset.size)}）`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(connections, chunks.length) }, () => worker()));
  const tmp = `${dest}.combining`;
  await fsp.rm(tmp, { force: true });
  for (const chunk of chunks) {
    await fsp.appendFile(tmp, await fsp.readFile(chunk.chunkPath));
    await fsp.rm(chunk.chunkPath, { force: true });
  }
  await fsp.rename(tmp, dest);
  if (!(await verify(dest, asset))) {
    await fsp.rm(dest, { force: true });
    throw new Error(`SHA-256 校验失败：${asset.relPath}`);
  }
  console.log(`[完成] ${asset.relPath}`);
}

const qwenUrls = (asset) => [
  `${QWEN_MS_BASE}?Revision=master&FilePath=${encodeURIComponent(asset.relPath)}`,
  `${QWEN_HF_BASE}/${asset.relPath}`,
];
const jingUrls = (asset) => [`${JING_RAW_BASE}/${asset.relPath}`];

async function main() {
  if (!skipVoice) {
    console.log(`\n=== 下载鲸鱼娘/肥鱼娘参考音与署名（mynya/jingjing-voice @ ${JING_COMMIT.slice(0, 8)}）→ ${voiceDir}`);
    const assets = withWeights ? [...VOICE_ASSETS, ...WEIGHT_ASSETS] : VOICE_ASSETS;
    for (const asset of assets) await downloadAsset(asset, voiceDir, jingUrls);
    const notice = `# 肥鱼娘（鲸鱼娘）TTS 声线来源与授权\n\n- 参考音/声线来源：B站 **@萌音nya**（https://space.bilibili.com/548945918）\n- 原仓库：https://github.com/mynya/jingjing-voice（commit ${JING_COMMIT}）\n- 本项目仅使用仓库提供的参考音，通过 **Qwen3-TTS-12Hz-1.7B-Base**（Qwen，Apache-2.0）进行零样本声音克隆，生成「肥鱼娘」说话语音；非商用，不冒充本人或官方。\n- 原仓库说明：参考音取自鲸鱼娘二创素材短人声片段；转载/分享须清晰标注原作者与仓库地址；公开可下载不代表取得商业授权，权利人可要求移除。\n- 上游：Qwen3-TTS https://github.com/QwenLM/Qwen3-TTS （Apache-2.0）；参考音使用说明见原仓库 README/来源与使用范围。\n`;
    await fsp.writeFile(path.join(voiceDir, 'NOTICE.md'), notice, 'utf8');
    console.log(`已写入 ${path.join(voiceDir, 'NOTICE.md')}`);
  }
  if (!skipModel) {
    console.log(`\n=== 下载 Qwen3-TTS-12Hz-1.7B-Base（约 4.54GB）→ ${modelDir}`);
    for (const asset of MODEL_ASSETS) await downloadAsset(asset, modelDir, qwenUrls);
  }
  console.log('\nTTS 资源全部完成 ✓');
}

main().catch((err) => {
  console.error(`\nTTS 资源处理失败：${err?.message || err}`);
  process.exitCode = 1;
});
