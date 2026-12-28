// 开源二次元绘图模型预设：默认 NoobAI-XL V-Pred 1.0（SDXL，动漫角色/画风知识强，v-prediction）
// 权重不随仓库分发，通过 scripts/fetch-image-assets.mjs 下载到 gitignored 目录。

export const IMAGE_MODEL_PRESETS = Object.freeze({
  'noobai-xl-vpred': Object.freeze({
    id: 'noobai-xl-vpred',
    label: 'NoobAI-XL V-Pred 1.0',
    shortLabel: 'NoobAI-XL V-Pred',
    repoId: 'Laxhar/noobai-XL-Vpred-1.0',
    modelDirName: 'noobai-xl-vpred',
    pipeline: 'sdxl',
    scheduler: 'euler',
    predictionType: 'v_prediction',
    rescaleZeroSnr: true,
    width: 832,
    height: 1216,
    squareSize: 1024,
    steps: 30,
    cfgScale: 4.5,
    qualityTags: ['masterpiece', 'best quality', 'newest', 'absurdres', 'highres', 'safe'],
    negativePrompt:
      'nsfw, worst quality, old, early, low quality, lowres, signature, username, logo, text, watermark, bad hands, mutated hands, extra digits, fewer digits, bad anatomy, mammal, anthro, furry, ambiguous form, feral, semi-anthro',
    license: 'Fair AI Public License 1.0-SD + NoobAI 附加条款（仅限非商业用途）',
    notes: '推荐 Euler sampler + v_prediction + CFG 4~5 + 28~35 steps；竖图 832×1216 / 横图 1216×832。',
  }),
  'animagine-xl-4.0': Object.freeze({
    id: 'animagine-xl-4.0',
    label: 'Animagine XL 4.0',
    shortLabel: 'Animagine XL 4.0',
    repoId: 'cagliostrolab/animagine-xl-4.0',
    modelDirName: 'animagine-xl-4.0',
    pipeline: 'sdxl',
    scheduler: 'euler',
    predictionType: 'epsilon',
    rescaleZeroSnr: false,
    width: 832,
    height: 1216,
    squareSize: 1024,
    steps: 28,
    cfgScale: 6,
    qualityTags: ['masterpiece', 'high score', 'great score', 'absurdres', 'safe'],
    negativePrompt:
      'nsfw, lowres, bad anatomy, bad hands, text, error, missing finger, extra digits, fewer digits, cropped, worst quality, low quality, low score, bad score, average score, signature, watermark, username, blurry',
    license: 'CreativeML OpenRAIL++-M',
    notes: '备选二次元预设；需自行按其仓库结构准备本地权重。',
  }),
});

export const DEFAULT_IMAGE_MODEL_PRESET = 'noobai-xl-vpred';

export function getImageModelPreset(idOrAlias) {
  const key = String(idOrAlias ?? '')
    .trim()
    .toLowerCase();
  if (!key) return null;
  if (IMAGE_MODEL_PRESETS[key]) return IMAGE_MODEL_PRESETS[key];
  for (const preset of Object.values(IMAGE_MODEL_PRESETS)) {
    if (
      preset.id === key ||
      preset.modelDirName.toLowerCase() === key ||
      preset.repoId.toLowerCase() === key ||
      preset.label.toLowerCase() === key
    ) {
      return preset;
    }
  }
  return null;
}
