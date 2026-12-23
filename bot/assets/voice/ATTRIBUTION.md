# 大肥鱼翻唱语音（/唱歌）模型与素材署名

`/唱歌` 的「大肥鱼音色」来自公开的 RVC 歌唱声库 **FeiyuVoice-RVC**；模型权重与索引文件较大，不随 Git 仓库分发，需用 `scripts/setup-voice.ps1`（或 `node scripts/fetch-voice-assets.mjs`）下载到 `bot/assets/voice/models/feiyu/`（该目录已被 `.gitignore` 忽略）。

## 声库来源与许可

- **项目**：FeiyuVoice-RVC（W61 / v2 权重 + v1 检索索引）
- **发布页**：[Hugging Face · Esmerubphire/FeiyuVoice-RVC](https://huggingface.co/Esmerubphire/FeiyuVoice-RVC)（镜像：[ModelScope](https://modelscope.cn/models/Esmerubphire/FeiyuVoice-RVC)）
- **原始音频素材 / 训练授权**：B 站 UP 主 **星落落_oi**（<https://space.bilibili.com/30584746/>）；声库发布说明称训练素材已取得原 UP 主授权用于本项目声库训练。
- **使用限制**（摘自模型 `NOTICE.md` / `COPYRIGHT.md`）：
  - 模型、检索索引、角色身份、原始录音与衍生素材**不附带统一开源/商业许可**，未明确授予商业使用；本项目仅在本地**个人非商业**场景下用于娱乐翻唱。
  - 如再分发模型文件，请保留发布页、作者署名与 `NOTICE.md` / `COPYRIGHT.md`；本仓库不随 Git 分发权重。
  - 原始音频及其中作品的权利归各自权利人所有；生成歌曲仅用于个人娱乐二创，不代表原唱/原声优/角色权利人认可或背书。
- **参考调音**：MV 参考 B 站视频 [BV1Baxj61ESa《【AI翻唱】雨爱（司凤版）· 大鲸鱼版》](https://www.bilibili.com/video/BV1Baxj61ESa/)（UP 主 美味的肥鱼饭团，音频二创来源 BV1faak6AEzm）；本项目使用上述声库按模型卡建议参数（RMVPE、pitch 0、index 0.3、protect 0.33、volume envelope 1.0）在本地离线推理，**未**下载或再分发参考视频的音频。

## 运行时与第三方组件

| 组件 | 用途 | 许可 / 来源 |
|---|---|---|
| [HTDemucs](https://github.com/facebookresearch/demucs)（`demucs` PyPI / `adefossez/HTDemucs`） | 人声/伴奏分离 | MIT（模型权重由 demucs 首次运行时从 HF 缓存下载） |
| [rvc-python](https://pypi.org/project/rvc-python/) 0.1.5 + RVC 基础模型（ContentVec/HuBERT、RMVPE） | RVC v2 换声推理 | 上游各自许可；基础模型由脚本从 `Daswer123/RVC_Base` 下载到 `runtime/voice-venv` |
| [fairseq](https://github.com/facebookresearch/fairseq)、faiss-cpu、librosa、soxr、soundfile、praat-parselmouth、pyworld、torchcrepe 等 | 推理依赖 | 各自开源许可（随 Python 环境安装，不随仓库分发） |
| `silk-wasm`、`mpg123-decoder`（npm） | PCM→QQ 语音 SILK 编码 / 可选音频解码 | MIT / 各自许可 |
| B 站公开接口 | 搜索并下载歌曲视频音频作为翻唱源 | 音频版权归原唱片公司/歌手/上传者所有；仅按需临时下载、处理后缓存，不随仓库分发；如权利人要求可删除 `data/voice/` 缓存 |

> 本项目与大肥鱼角色相关权利人、星落落_oi、Hugging Face、B 站、腾讯及任何原唱歌手均无隶属或背书关系；仅用于个人非商业娱乐，请遵守平台规则与版权要求。
