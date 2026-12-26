# 唱歌语音（/唱歌）模型与素材署名

`/唱歌` 支持多唱歌音色切换（`/音色`）：默认 **hanser 声线**，可切回 **大肥鱼声线**（FeiyuVoice-RVC），也可切换到 **泠鸢yousa 声线**（`yousa`，So-VITS-SVC 4.1）。模型权重与索引文件较大，不随 Git 仓库分发，需用 `scripts/setup-voice.ps1`（或 `node scripts/fetch-voice-assets.mjs`）下载到 `bot/assets/voice/models/` 与 `runtime/voice-sovits/` 下（均已被 `.gitignore` 忽略）。所有声线模型仅限个人本地非商业使用，详见下文与 `CREDITS.md`。

## hanser 声线（默认，仅个人本地自用）

- **模型**：`bot/assets/voice/models/hanser/hanser.pth` + `hanser.index`
- **来源**：Hugging Face **[Ranzee/SilverWolf](https://huggingface.co/Ranzee/SilverWolf)**（`SilverWolf.zip`；镜像 `jsnsbsbjwj/SilverWolf`）；元数据标题 `Silver Wolf CN (Honkai Star Rail) (RVC V2) 275 Epochs RMVPE`，原文件名 `SW_e275_s6050.pth` + `added_IVF1016_Flat_nprobe_1_SW_v2.index`；RVC v2 / 40kHz / 275 epochs。
- **参考动机**：B 站视频 [BV11GsK6REZS《这一口吃了几个hanser？》](https://www.bilibili.com/video/BV11GsK6REZS)（UP 主 cyh的小肥鱼）翻唱 hanser 中文版《室内系的TrackMaker》；本地音轨比对显示其人声基频/颤音与 hanser 原唱高度重合、频谱包络最接近 hanser 原唱，故本项用 hanser 声线模型复刻同款听感（仅作本地个人参考，不下载/再分发原视频音频）。
- **音源检索说明**：`/唱歌` 优先在 B 站按歌名/版本/UP 主匹配适合翻唱的音乐分区视频（如 `雨爱司风版`→`雨爱（司凤版）` 热门视频，支持无空格/括号/同音错字、非音乐分区降权）；B 站没有可信音乐候选或候选失败时，回退 **网易云音乐公开搜索/播放外链**（仅选免费可播放曲目，过滤 VIP/伴奏/翻唱标签不匹配条目；不保存登录 Cookie、不存储离线曲库、源音频仅临时下载到 gitignored 工作目录处理完成后自动清理）。`scripts/fetch-voice-assets.mjs` 支持下载并校验本仓库使用的两个音色模型。
  - **推理调音**：hanser 默认 RVC v2 / 40k 原调，`f0_method=crepe`、`index_rate=0.1`、`protect=0.33`、`filter_radius=3`、`rms_mix_rate=1.0`（见 `bot/assets/voice/models/hanser/voice.json` 可覆盖）；该模型偏低音游戏语音素材，`rmvpe + index 0.3` 在低音区容易发闷/不稳，改用 crepe + 较低检索权重后低音区基频稳定性与谐波周期性明显改善，同时保持 hanser 声线（仍仅个人本地非商用）。
- **授权与限制**：这是**第三方粉丝二创模型**（训练素材来自游戏角色「银狼 / Silver Wolf」中文语音，CV 为 hanser），**未取得 hanser 本人或米哈游/相关权利人的授权**。本项目仅按需求在本地**个人非商业**使用（个人翻唱/娱乐），不公开分发权重、不商用、不冒充真人或制作违法/侵权内容；如权利人要求会立即删除本地文件。模型权重不入 Git，仅由脚本下载到 gitignored 目录。
- **校验**：`SilverWolf.zip` 129,458,908 字节（SHA-256 `be4cb1d9b049620cc882aed1363c878854708c096c442db14c3ba3f6d0a1c007`）→ `hanser.pth` 55,226,033 字节（`d2f8769e...`）/ `hanser.index` 125,279,139 字节（`6419a49d...`），脚本会校验 SHA-256。
- **推理调音**：RVC v2 / 40k 原调；`f0_method=crepe`、`index_rate=0.1`、`protect=0.33`、`filter_radius=3`、`rms_mix_rate=1.0`（参数保存在 `bot/assets/voice/models/hanser/voice.json`，可按需覆盖）。该模型偏低音游戏语音素材，原 `rmvpe + index 0.3` 在低音区容易发闷/不稳；改用 crepe 基频 + 较低检索权重后，低音区基频稳定性与谐波周期性明显改善，同时保持 hanser 声线（仍仅个人本地非商用）。
- **替换**：如后续有自备/已获授权的 hanser 声线模型，保持同名 `hanser.pth` + `hanser.index` 覆盖即可（或放进 `bot/assets/voice/models/<新id>/`，重启后 `/音色` 自动识别）。

## 泠鸢yousa 声线（`yousa`，可选，So-VITS-SVC 4.1，仅个人本地自用）

- **用途/切换**：`/音色 yousa`、`/音色 泠鸢yousa`、`/音色 冷鸟`、`/音色 阿鸢` 等；按群/私聊切换规则与 hanser/feiyu 相同。
- **声线模型**：`bot/assets/voice/models/yousa/yousa.pth`（原 `G_25000.pth`，542,789,405 字节，SHA-256 `4bd2ebf081dbf11c5ae9b6f9b3f3029bc2133d44f7b9d8a35af2cc7a654c2cb1`，iteration 569）+ `config.json`（1,575 字节，SHA-256 `cd99b95671695cc7bc26e37ecb8acacb1b555fc7b5caf11b95dc8b32052b99ad`）+ `kmeans_10000.pt`（15,422,521 字节，SHA-256 `51851476dc93038a6c77031b562e5bc65a73800a09cd4a5c5d21e98290f1c221`）。
- **模型来源**：Hugging Face **[yousaforever/yousa_so-vits-svc4.1_v1](https://huggingface.co/yousaforever/yousa_so-vits-svc4.1_v1)**（So-VITS-SVC 4.1；模型仓库标注 `gpl-3.0`；训练到 25000 步 / 569 epoch）。
- **训练数据**：Hugging Face dataset **[yousaforever/yousa_data_0](https://huggingface.co/datasets/yousaforever/yousa_data_0)**（约 138 分钟、约 50 首 2016–2022 年泠鸢yousa 歌曲切片，796 个 4–15s WAV；数据集标注 `gpl-3.0`）。
- **推理引擎**：**[So-VITS-SVC 4.1-Stable](https://github.com/svc-develop-team/so-vits-svc)**（固定 commit `730930d337d171479eadf305f96cbed4bb393e77`，**AGPL-3.0**）；源码由 `scripts/fetch-voice-assets.mjs` 下载到 gitignored 的 `runtime/voice-sovits/so-vits-svc-4.1-Stable/`，不随仓库分发，本项目通过 `scripts/voice/sovits_engine.py` 调用其推理接口。为降低显存峰值并避免模型跨设备搬运/长期驻留引发的原生崩溃，`/唱歌` 的 `yousa` 声线由 `scripts/voice/sovits_worker.py` 轻量父进程按任务依次启动两个独立子进程：HTDemucs 分离（子进程 A）→ 选段 → So-VITS 换声（子进程 B，`clipSeconds=20` 强制分片避免长段注意力显存爆炸）→ 父进程对齐音量混音，每个 GPU 阶段结束即退出释放显存。另需：
  - **RMVPE 基频模型**（So-VITS 4.1 推荐版）：[yxlllc/RMVPE · 230917](https://github.com/yxlllc/RMVPE/releases/tag/230917) 的 `rmvpe.zip`（340,638,958 字节，SHA-256 `54ae40d9c066d998b94574f6ef0deea19ed1565bd655b3f0d9b1ad612fb5309c`）→ `pretrain/rmvpe.pt`（`model.pt`，368,492,925 字节，SHA-256 `19dc1809cf4cdb0a18db93441816bc327e14e5644b72eeaae5220560c6736fe2`）。注意：它与 RVC 基础模型目录里的 `rmvpe.pt` 格式不同，不能混用。
  - **ContentVec/HuBERT**：复用 RVC 基础模型 `hubert_base.pt`（Hugging Face `Daswer123/RVC_Base`），脚本硬链接/复制为 So-VITS 的 `pretrain/checkpoint_best_legacy_500.pt`。
  - 原模型 `config.json` 未写 `speech_encoder`；`sovits_engine.py` 按 `ssl_dim=256` 在加载时自动补 `vec256l9`（So-VITS 4.1 兼容旧 4.0 模型的官方做法），不修改下载的原始 `config.json`。
  - 依赖：`scikit-learn`（kmeans 聚类加载/检索）、PyTorch 2.3.1+cu121 / torchaudio 2.3.1+cu121（复用 RVC 环境）、fairseq 0.12.2、librosa、soundfile、soxr、numpy 等；见 `scripts/setup-voice.ps1`。
- **推理调音**：`bot/assets/voice/models/yousa/voice.json` 的 `sovits` 字段可覆盖：默认 `f0Predictor=rmvpe`、`clusterInferRatio=0.3`、`noiceScale=0.4`、`f0UpKey=0`、`autoPredictF0=false`、`padSeconds=0.5`、`sliceDb=-40`、`clipSeconds=20`（RVC 的 `rvc` 字段对 So-VITS 声线不生效；缓存键包含音色 id + 后端 + 参数指纹，改 `voice.json` 后自动重新合成）。
- **重要说明（为何不用官方 DiffSinger 换声）**：泠鸢yousa 官方有授权制作的 **DiffSinger 声库**（官方发布文档当前版本 V1.7，CC BY-NC-SA 4.0；GitHub `yousa-ling-official-production/yousa-ling-diffsinger-v1` 已归档，最新下载见其飞书文档）。但 DiffSinger 是 **MIDI + 歌词 → 歌声** 的合成器，不能直接对任意歌曲音频做换声；本项目的 `/唱歌` 是“源歌曲人声 → 目标声线”的歌声转换（SVC），因此选用上述 So-VITS-SVC 4.1 粉丝模型。若未来增加按歌谱合成功能，可另行接入官方 DiffSinger 声库并遵守其 CC BY-NC-SA 4.0 与官方利用规约。
- **授权与限制**：So-VITS 模型为**第三方粉丝二创模型**，训练数据来自网络收集的泠鸢yousa 歌曲音频；**未取得泠鸢yousa 本人、泠鸢yousa 创作组/官方或相关权利人的授权或背书**。本项目仅按需求在本地**个人非商业**使用（个人翻唱/娱乐），不公开分发权重、不商用、不冒充本人/官方或制作违法侵权内容；如权利人要求会立即删除本地文件。模型权重与源码均不入 Git，仅由脚本下载到 gitignored 目录。
- **校验**：`yousa.pth` 542,789,405 字节（SHA-256 `4bd2ebf0...`）、`config.json` 1,575 字节（`cd99b956...`）、`kmeans_10000.pt` 15,422,521 字节（`51851476...`）、源码 zip 840,868 字节（`491a1593...`）、RMVPE zip 340,638,958 字节（`54ae40d9...`）/ `rmvpe.pt` 368,492,925 字节（`19dc1809...`），`scripts/fetch-voice-assets.mjs` 逐项校验。
- **替换**：如后续有自备/已获授权的 yousa 声线，保持目录内同名 `yousa.pth` + `config.json`（+ 可选 `kmeans_*.pt`）覆盖即可；或放进 `bot/assets/voice/models/<新id>/`（含 `config.json` 会被识别为 So-VITS 声线），重启后 `/音色` 自动识别。

## 大肥鱼声线（FeiyuVoice-RVC，可选）

- **用途/默认**：`/音色 大肥鱼` 或 `/音色 feiyu` 切换；`VOICE_DEFAULT_VOICE=feiyu` 可设为默认音色。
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
| [rvc-python](https://pypi.org/project/rvc-python/) 0.1.5 + RVC 基础模型（ContentVec/HuBERT、RMVPE） | RVC v2 换声推理（feiyu / hanser） | 上游各自许可；基础模型由脚本从 `Daswer123/RVC_Base` 下载到 `runtime/voice-venv` |
| [So-VITS-SVC 4.1-Stable](https://github.com/svc-develop-team/so-vits-svc)（commit `730930d3...`） | So-VITS 歌声转换推理（yousa） | **AGPL-3.0**；源码由 `scripts/fetch-voice-assets.mjs` 下载到 gitignored 的 `runtime/voice-sovits/so-vits-svc-4.1-Stable/`，不随仓库分发；仅本地个人非商业使用 |
| [RMVPE](https://github.com/yxlllc/RMVPE/releases/tag/230917)（So-VITS 版 `rmvpe.pt`） | So-VITS 音高（F0）提取 | 上游各自许可；由脚本下载并校验到 `runtime/voice-sovits/.../pretrain/rmvpe.pt` |
| `fairseq`、`faiss-cpu`、`librosa`、`scikit-learn`、`soxr`、`soundfile`、`torchcrepe`、`praat-parselmouth`、`pyworld` 等 | 推理依赖 | 各自开源许可（随 Python 环境安装，不随仓库分发） |
| `silk-wasm`、`mpg123-decoder`（npm） | PCM→QQ 语音 SILK 编码 / 可选音频解码 | MIT / 各自许可 |
| B 站公开接口 | 搜索并下载歌曲视频音频作为翻唱源（优先） | 音频版权归原唱片公司/歌手/上传者所有；仅按需临时下载、处理后缓存，不随仓库分发；如权利人要求可删除 `data/voice/` 缓存 |
| 网易云音乐公开搜索/播放外链 | B 站没有可信音乐候选/生成失败时的曲库兜底音源 | 仅用公开搜索接口与匿名可播外链（不登录/不保存 Cookie/VIP 不可播自动跳过）；歌曲版权归原唱片公司/歌手/词曲作者所有；仅按需临时下载到 gitignored 工作目录、处理后自动删除，不随仓库分发 |

> 本项目与大肥鱼角色相关权利人、星落落_oi、hanser 本人、米哈游、泠鸢yousa 本人/创作组/相关权利人、So-VITS-SVC 开发者、Hugging Face、B 站、腾讯及任何原唱歌手均无隶属或背书关系；仅用于个人非商业娱乐，请遵守平台规则与版权/声音权要求。
