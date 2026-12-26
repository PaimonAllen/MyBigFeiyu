# 大肥鱼翻唱语音（/唱歌）模型与素材署名

`/唱歌` 支持多唱歌音色切换（`/音色`）：默认 **hanser 声线**，可切回 **大肥鱼声线**（FeiyuVoice-RVC）。模型权重与索引文件较大，不随 Git 仓库分发，需用 `scripts/setup-voice.ps1`（或 `node scripts/fetch-voice-assets.mjs`）下载到 `bot/assets/voice/models/` 下（该目录已被 `.gitignore` 忽略）。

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
| [rvc-python](https://pypi.org/project/rvc-python/) 0.1.5 + RVC 基础模型（ContentVec/HuBERT、RMVPE） | RVC v2 换声推理 | 上游各自许可；基础模型由脚本从 `Daswer123/RVC_Base` 下载到 `runtime/voice-venv` |
| [fairseq](https://github.com/facebookresearch/fairseq)、faiss-cpu、librosa、soxr、soundfile、praat-parselmouth、pyworld、torchcrepe 等 | 推理依赖 | 各自开源许可（随 Python 环境安装，不随仓库分发） |
| `silk-wasm`、`mpg123-decoder`（npm） | PCM→QQ 语音 SILK 编码 / 可选音频解码 | MIT / 各自许可 |
| B 站公开接口 | 搜索并下载歌曲视频音频作为翻唱源（优先） | 音频版权归原唱片公司/歌手/上传者所有；仅按需临时下载、处理后缓存，不随仓库分发；如权利人要求可删除 `data/voice/` 缓存 |
| 网易云音乐公开搜索/播放外链 | B 站没有可信音乐候选/生成失败时的曲库兜底音源 | 仅用公开搜索接口与匿名可播外链（不登录/不保存 Cookie/VIP 不可播自动跳过）；歌曲版权归原唱片公司/歌手/词曲作者所有；仅按需临时下载到 gitignored 工作目录、处理后自动删除，不随仓库分发 |

> 本项目与大肥鱼角色相关权利人、星落落_oi、hanser 本人、米哈游、Hugging Face、B 站、腾讯及任何原唱歌手均无隶属或背书关系；仅用于个人非商业娱乐，请遵守平台规则与版权/声音权要求。
