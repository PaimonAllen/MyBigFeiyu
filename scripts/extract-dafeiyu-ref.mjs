#!/usr/bin/env node
// 从视频 BV1AFpB6TEaR 的 Demucs 分离人声（vocals.wav）中截取「大肥鱼」TTS 参考音。
// 原始人声轨来源：活跃黑江乐 BV1hXbN6VEKV（Synthesizer V 夢ノ結唱 HALO《朋友的酒》DJ 版）。
// 仅本地个人非商业使用，参考音不随仓库提交；运行前请先自行下载视频并分离人声。
// 用法：node scripts/extract-dafeiyu-ref.mjs --input <vocals.wav> [--out bot/assets/voice/models/dafeiyu/refs/dafeiyu_source_clip.wav]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const argValue = (name, fallback = '') => {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] ?? fallback : fallback;
};
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(`用法：node scripts/extract-dafeiyu-ref.mjs --input <vocals.wav> [选项]
  --input <文件>     Demucs 分离后的视频人声轨（ vocals.wav ）
  --out <文件>       输出原始翻唱片段（默认 bot/assets/voice/models/dafeiyu/refs/dafeiyu_source_clip.wav）
  --start <秒>       起始时间（默认 54.8）
  --duration <秒>    截取时长（默认 7.2）
说明：本脚本截取视频 BV1AFpB6TEaR 中 54.8s–62.0s 的翻唱片段，得到 24kHz 单声道 PCM16 WAV；
      该片段歌词为「理想改变了我们的模样，也让我懂得了要珍惜朋友的肩膀」。
      生产用参考音 dafeiyu_ref.wav 是该片段经 Qwen3-TTS 零样本克隆成的说话参考音（见 README 的 TTS 说明）。`);
  process.exit(0);
}
const input = path.resolve(argValue('--input'));
const out = path.resolve(
  argValue('--out', path.join(ROOT, 'bot', 'assets', 'voice', 'models', 'dafeiyu', 'refs', 'dafeiyu_source_clip.wav')),
);
const start = String(Number(argValue('--start', '54.8')) || 54.8);
const duration = String(Number(argValue('--duration', '7.2')) || 7.2);
if (!argValue('--input') || !fs.existsSync(input)) {
  console.error('请用 --input 指定存在的 Demucs 人声轨 vocals.wav（先用 node scripts/... 或 Demucs 分离视频音频）');
  process.exit(1);
}
fs.mkdirSync(path.dirname(out), { recursive: true });
const result = spawnSync(
  'ffmpeg',
  [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-ss',
    start,
    '-t',
    duration,
    '-i',
    input,
    '-ar',
    '24000',
    '-ac',
    '1',
    '-c:a',
    'pcm_s16le',
    out,
  ],
  { stdio: 'inherit', windowsHide: true },
);
if (result.error) {
  console.error(`ffmpeg 启动失败：${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status || 1);
console.log(`大肥鱼原始翻唱片段已保存：${path.relative(ROOT, out)}（${start}s 起 ${duration}s）`);
