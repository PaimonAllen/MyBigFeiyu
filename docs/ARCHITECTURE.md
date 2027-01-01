# MyBigFeiyu 架构说明

## 模块总览

| 模块 | 职责 | 关键点 |
|---|---|---|
| `src/config.js` | 解析 `.env`（自带极简解析器）、默认值、列表/数值清洗、占位符检测、服务商/请求头适配、多模态与画图配置 | 不依赖 dotenv；只读不抛错，缺失由 `validate*` 报告；按 `OPENCODE_PROVIDER` 预设补齐 base/model 与 `authHeader/authScheme/extraHeaders/sessionHeader`，显式 `OPENCODE_*` 可覆盖；`OPENCODE_EXTRA_HEADERS` 非法 JSON 会告警忽略；非 OpenCode 服务商不再用新 Key 调 OpenCode 托管搜索；解析 `VISION_*`（图片理解）、`IMAGE_*`（本地画图：预设/模型目录/Python/尺寸/步数/超时/GPU 模式/队列/冷却/缓存/seed，非法 GPU 模式/预设回退并告警）与 `TTS_*`（说话语音：开关/远端节点/Python/worker/模型/肥鱼娘参考音 `TTS_REFS_DIR`/大肥鱼参考音 `TTS_DAFEIYU_REFS_DIR`/设备/dtype/风格/线程/超时/最大字数/默认声线/普通回复混合概率/字数/冷却/ffmpeg，数值按范围裁剪） |
| `src/logger.js` | 分级日志、文件追加、密钥与机主路径脱敏 | 抹掉配置的 API Key/AppSecret、`Bearer xxx`、常见查询参数、`os.homedir()` 及 Windows/Unix 用户目录（替换为 `~`），避免日志/异常堆栈带出机主用户名；适配 QQ SDK 的 Logger |
| `src/util/user-error.js` | 面向聊天/日志的错误脱敏 | `redactSensitiveText()` 清理本机路径、用户目录、openid、allowlist、密钥；`formatDrawError()` 将画图异常映射为不含路径/用户名/配置的友好提示（显存不足/超时/NSFW/冷却/队列满/未就绪等），其余统一提示稍后再试或联系主人处理；`formatChatError()` 处理模型/指令失败，QQ 侧不再暴露 `.env` 键名或异常详情 |
| `src/llm/opencode-client.js` | OpenAI 兼容 `/chat/completions` 客户端 | 支持字符串或 `[{type:'text'},{type:'image_url'}]` 多模态消息体（校验并保留 `data:image/...` 图片块）；请求头按配置适配：任意认证头名 + Bearer/原始 Key（Azure `api-key`）、附加头（OpenRouter 等）、可选会话头（默认 OpenCode `x-opencode-session`，留空不发送）；URL 拼接保留 `?api-version=` 等查询串；超时/取消；429/5xx/网络错误指数退避重试；401/404 给出中文排查提示；支持函数工具 `tools` / `tool_choice` / 解析 `tool_calls` / 回传 `assistant.tool_calls` 与 `tool` 消息；`listModels()` |
| `src/vision.js` | 多模态图片下载缓存与内容块生成 | `VisionService.cacheIncomingImages()` 下载 QQ 图片附件（超时/大小上限），用 `sharp` 旋转/压缩/缩放为最长边 `VISION_MAX_DIMENSION` 的 JPEG，按 SHA-256 去重原子写入 `data/media/images/<hash>.jpg`，单条消息最多缓存 `VISION_MAX_CONTEXT_IMAGES` 张，跳过非图片/失败附件并告警；`toImagePart()` 生成 OpenAI `image_url` base64 data URL（内存 LRU 缓存）；定期按 `VISION_CACHE_MAX_AGE_DAYS` / `VISION_CACHE_MAX_FILES` 清理旧图；`VISION_ENABLED=false` 完全跳过 |
| `src/image-presets.js` | 开源二次元绘图模型预设 | 默认 `noobai-xl-vpred`（NoobAI-XL V-Pred 1.0，v_prediction/Euler/CFG 4.5/30 steps/832×1216，非商业许可）与备选 `animagine-xl-4.0`（epsilon）；提供质量前缀、负面词、分辨率/步数默认值；模型权重目录/预设由 `IMAGE_*` 配置控制 |
| `src/character-lookup.js` | `/画图` 联网角色设定检索（多角色 + 别名校正） | `parseDrawRequest()` 解析主题/横竖方图/`--seed`/口头前缀；复用 `WallpaperFetcher` 萌娘百科+维基百科证据（多候选按角色特征评分，排除 `《作品》` 开头/概念/作品本体条目，`雷姆` 等消歧义支持维基 `X (角色)`、萌娘百科消歧义列表兜底与人工校正表）；`CURATED_CHARACTERS` 校正易错别名：`saber`/`阿尔托莉雅`/`Artoria Pendragon`→Fate 的阿尔托莉雅·潘德拉贡（`saber (fate)`、`1girl`、`fate`）、`hanser`/`憨色`→`hanser (vtuber)`、`泠鸢yousa`/`冷鸟`→`yousa`（均标注 B站 VirtuaReal）、`雷姆`/`蕾姆`→`rem (re:zero)`；支持空格分隔多角色：逐个解析去重，合并为 `characters[]` + `2girls/3girls` 人数标签 + 各角色 name/series 标签（外观仅保留多角色共同项）；读取萌娘百科 HTML 信息框（发色/瞳色/萌点/外文名/作品/性别）转 Danbooru 标签（角色外观不再混入主题场景词）；`resolveSeriesEnglish()` 含常见作品中英映射与百科别名兜底；24h 缓存；NSFW 请求检测 |
| `src/image-prompt.js` | `/画图` 提示词构建与安全过滤 | 本地确定性提示词固定质量前缀 + 已验证角色/系列/外观标签 + 场景关键词翻译（海边/泳装/樱花/校园/女仆/和服/婚礼等）；多角色时使用 `2girls/3girls`+`multiple girls`，不使用 `solo`；`translateDrawScene()` 清除全部角色名/别名保留场景；可选 LLM 增强（JSON `character_tags/scene_tags/extra_tags/quality_tags`），提示词提供 `characters[]` 并要求保留每个角色标签与正确人数，解析失败自动回退本地；合并时保留已验证角色/外观、过滤与百科冲突的发/瞳颜色、过滤 LLM 输出的冲突人数/`solo`/NSFW 标签，最终 positive 含 `safe`、negative 固定去 NSFW/低质/解剖错误，控制长度适配 SDXL 77 token |
| `src/gpu-scheduler.js` | 多 GPU 简单调度器（本地 + 两台 SSH 服务器） | `parseNvidiaSmiOutput()`/`createGpuProbe()` 用 `nvidia-smi --query-gpu=utilization.gpu,memory.free,memory.total` 探测本地/SSH 节点；`GpuScheduler` 维护节点槽位，每卡同一时间最多 1 个任务（3 张卡最多 3 并发）；`submit(kind, work)` 支持 `image`/`voice` 能力与优先级；`pump()` 并行刷新探测（缓存 `probeCacheMs`），将待调度任务分给可用节点：优先 `idle`（利用率≤`idleUtilPct` 且剩余显存≥阈值），否则按空闲显存更多/利用率更低回退（`requireIdle=true` 时只等空闲卡）；给任务函数传入节点并处理 `GPU_BUSY`（远端 `flock` 被占用）自动重新排队、节点探测失败跳过、`snapshot()/refreshStatus()`/`stop()`；节点空闲优先排序：空闲卡按配置顺序（local→server1→server2） |
| `src/image-draw.js` | `/画图` 后台队列与多 GPU worker 调度 | `ImageDrawService`：`isReady()/status()/refreshStatus()` 校验 Python/worker/模型权重并附带 GPU 调度快照；`submit()` 校验主题/NSFW/就绪/冷却/队列上限（含正在渲染），返回 `{id,ahead,promise}`；`drain()` 按 `scheduler.capableCount('image')`（默认 3 台节点×1 卡=3 并发）启动队列，`runScheduledJob()` 通过 `GpuScheduler.submit('image', ...)` 等待分配节点；`runJob()` 先联网查角色+LLM 标签增强（失败回退）→ 本地节点写 stdin 调 `scripts/image/generate.py`；远端节点 `runRemoteWorker()` 用 `ssh -o BatchMode=yes host "flock -n -E 75 /tmp/mybigfeiyu-gpu.lock timeout -k 10 <秒> <python> -u <worker>"` 执行（`emit_base64`+`delete_output` 回传 PNG，本地落盘；`~/` 路径展开 `$HOME`；退出 75 转 `GPU_BUSY` 重新排队）；渲染进程 2 分钟内异常退出自动重试一次；支持横/方/竖图、随机/固定 seed、长超时（默认 30 分钟）、stop 杀掉所有活动本地/SSH 子进程、输出 PNG 存 `data/image-gen/` 按天/数量清理；错误经 `redactSensitiveText` 脱敏；`formatDrawResultCaption()` 展示识别角色（支持多角色）/系列标签/来源/模型/尺寸/seed/耗时 |
| `scripts/setup-gpu-nodes.mjs` / `scripts/gpu-status.mjs` | GPU 远端节点初始化与状态查看 | `setup:gpu`：SSH 同步 worker/fetch 脚本、检测服务器已有 CUDA torch Python 创建 `--system-site-packages` venv、安装 diffusers/transformers/accelerate、下载/校验 6.5GB NoobAI 权重（支持 `--node/--skip-deps/--skip-models/--check-only`）；`gpu:status`：读取 `.env` 配置实时探测并打印三节点状态/利用率/显存/能力/待调度数（`--json` 输出） |
| `scripts/fetch-image-assets.mjs` / `scripts/setup-image.ps1` / `scripts/image/generate.py` | `/画图` 资产、环境与渲染 | fetch 下载 NoobAI-XL V-Pred 1.0 diffusers 组件（18 文件约 6.5GB，断点续传/超时重试/SHA-256 校验，gitignored 目录可改 `--model-dir`）；setup 复用已有 CUDA torch（如 voice-venv）或创建 venv，固定 diffusers 0.31/transformers 4.46/accelerate 1.1 避免覆盖 CUDA torch；generate 离线加载本地 SDXL，按 `IMAGE_GPU_MODE=auto` 根据空闲显存选择 resident/model offload/sequential 省显存慢速渲染（CPU 兜底；先 CPU 加载模型再初始化 CUDA 避开 Windows/torch access violation），v-pred 配置 EulerDiscreteScheduler(v_prediction,rescale_zero_snr)，stderr 进度、stdout 最终 JSON，PNG 原子写入；支持 `emit_base64`+`delete_output` 供远端 SSH 回传 PNG 并清理远端临时文件 |
| `src/tts.js` | 「大肥鱼 / 肥鱼娘」TTS 说话语音服务 | `TTS_VOICE_PROFILES` 双声线：`feiyuniang`/肥鱼娘（别名 鲸鱼娘/鲸鲸/jingjing 等，jingjing-voice 参考音）与 `dafeiyu`/大肥鱼（别名 大肥鱼声线/大肥鱼说话/大肥鱼TTS/dafeiyu/feiyu-tts/video-halo；参考音提取/派生自视频 BV1AFpB6TEaR 分离人声，仅个人非商用）；`normalizeTtsStyle()`（清晰/撒娇/温柔/吃醋/轻声，中英别名）；`prepareSpeechText()` 清洗 Markdown/代码块/链接/`[表情:...]`/emoji 并按 `TTS_MAX_CHARS` 截断；`isSpeakableReply()` 跳过代码/链接/表格/过长/纯符号等不适合朗读的回复；`TtsService` 按引擎/声线/风格/文本 SHA-256 缓存（`data/tts/cache/<hash>.silk` + JSON）、`KeyedLock` 串行合成、`ffmpeg` 转 24kHz 单声道 PCM + `silk-wasm` 编 SILK；JSON 行协议驱动本地或远端 SSH 的 `scripts/tts/qwen_tts_worker.py`（请求携带 `voice_id`，`TTS_REMOTE_HOSTS` 多节点按冷却切换，启动/合成超时杀进程，stderr 仅 `[tts-worker]` 摘要进日志）；`TTS_REFS_DIR`（肥鱼娘）与 `TTS_DAFEIYU_REFS_DIR`（大肥鱼）分别传入 worker；`data/tts/state.json` 持久化全局默认说话声线；`listVoices/resolveVoice/getDefaultVoiceId/setDefaultVoice/resetDefaultVoice/status/warmup/stop` |
| `src/llm/provider-presets.js` | 模型服务商预设与请求头适配 | 16 个预设（OpenCode/OpenAI/OpenRouter/DeepSeek/Gemini/DashScope/Moonshot/智谱/硅基流动/Groq/Together/Fireworks/xAI/Mistral/Azure OpenAI/自定义）含别名匹配、base URL、默认模型、认证头/方案、附加头、会话头；`buildProviderEnv()` 生成写入 `.env` 的 `OPENCODE_*` 键；`parseExtraHeadersText()` 解析自定义头；基础 URL 规范化保留查询串 |
| `src/llm/provider-switch.js` | 切换 `.env` + 可行性测试 + 回滚 | `upsertEnvText()` 只改指定键并保留注释/顺序/CRLF-LF/转义引号；`writeFileAtomic()` 临时文件 + rename；`testLlmFeasibility()` 用候选配置真实请求 `chat/completions`（maxRetries=0 快速失败，拒绝空响应）；`switchLlmProviderConfig()` 先校验候选配置，再写入候选 `.env` 测试，失败/异常按快照字节级恢复原 `.env`（原本不存在则删除） |
| `src/memory/session-store.js` | 每个会话一份 JSON 持久化 | 文件名 `scope_sha256[:20].json`；临时文件 + rename 原子替换；损坏文件回退新会话；字段规范化；保存 `summary` / `lessons` / `speechStyle` / `personaId` / `voiceId` / `ttsVoiceId` / `emojiProfile` / `stats`；`messages[].images` 保存图片缓存引用（只接受 `media/images/` 下路径，去重/限上限），支持群友上下文图片跨回合读取 |
| `src/memory/chat-archive.js` | 本地聊天归档 | `data/chatlogs/chat-YYYY-MM-DD.jsonl`（北京时间按天）；串行队列追加入站消息与回复；按时间范围读取并容忍损坏行 |
| `src/memory/memory-analyzer.js` | 每小时记忆分析 + 学习式自我改进 | 读取归档增量 → 按会话汇总 transcript → 模型返回 `{summary, lessons, speechStyle}` → 更新会话文件（speechStyle 仅群聊、只观察群友发言）；`analysis-state.json` 记录上次游标；启动补跑 + 定时器；给推理模型预留 4096 maxTokens |
| `src/websearch.js` | 联网搜索增强 | `detectWebSearchIntent()` 识别搜索/联网/查最新等关键词；`WebSearchService.search()` 优先 OpenCode Console 托管搜索（`POST /console/api/websearch`，仅在服务商为 OpenCode 且未单独配置 `WEB_SEARCH_API_KEY` 时沿用 `OPENCODE_API_KEY`，其它服务商自动跳过），不可用时自动回退 Bing RSS（`format=rss`，无需额外 Key）；结果清洗/截断/5 分钟缓存；单次超时/取消 |
| `src/emoji-learning.js` | 群友 emoji / QQ 小黄脸学习记录（只记录不自动发） | `renderQqFaces()` 将 `<faceType=...>` 转成 `[QQ小黄脸:名称]`（解析 base64 ext 文本，失败按常见表情 ID 兜底）；`extractUnicodeEmojis()` 提取 Unicode emoji（肤色/ZWJ/国旗/键帽等）；`recordEmojiUsage()` 按群与成员累计 `emojiProfile`（次数、带 emoji 消息数、常见项，地图/成员上限防膨胀）；`formatEmojiProfileSummary()` 给 `/status` 展示；不调用任何发送接口 |
| `src/activity.js` | 群聊活跃度六档与三重自动接话上限 | `ACTIVITY_LEVELS`（安静/极低/低/中/高/拉满）；每档配置 `maxPerHour` / `maxPer6Hours` / `maxPer24Hours`（极低 1/4/12、低 2/8/24、中 4/16/48、高 6/24/72、拉满 10/40/120，安静全 0）与冷却（极低 300s、低 150s、中 90s、高 50s、拉满 20s，安静关闭自动接话）；`isChimeCapped(times, settings, now)` 同时检查 1h/6h/24h 滚动窗口，任一达到上限即封顶；`formatChimeLimits()` 生成展示文案；`/频率` 参数解析（1~6/中文/别名/默认）；`migrateActivityLevel` 将旧版五档会话的 2~5 档迁移为新版 3~6 档；按 `session.activityLevel` 合并 `.env` 全局 `QQ_GROUP_CHIME_*`（`MAX_PER_HOUR` / `_6H` / `_24H`，兼容旧 `_3H` 换算）配置 |
| `src/news.js` | 新闻抓取与改写提示词 | 内置 RSS 解析 + 5 分钟缓存；`/今日新闻` 抓 Google 头条（过滤沉重内容）回退 IT之家/中新网；`/今日核爆 [关键词]` 抓量子位/Google 科技与 AI/IT之家并过滤广告政策，带关键词时追加 Google 新闻 RSS 关键词检索（`关键词 + AI OR 人工智能 OR 大模型`）并按 `keywordMatchScore` 相关度（标题全命中>摘要全命中>部分命中）+时间排序，无匹配返回 null；提供鱼鱼口吻与「新智元/核弹瘫坐」提示词 |
| `src/weather.js` | 天气查询（全球/区县/模糊/联网搜索） | Open-Meteo 当前天气 + 今天/明天/后天三天预报；地名解析多级兜底：Open-Meteo 地理编码（含 +市/区/县/州/盟/旗 等模糊后缀与人口/行政级别置信度评分）↔ OpenStreetMap Nominatim（区县级结构化查询「区, 城市」，如 杭州西湖区→西湖区, 杭州；全球城市/Manhattan/涩谷区等）→ 维基百科联网搜索取坐标 → 必应联网搜索返回摘要；「姜堰→姜堰市」等仅补全「市」不提示，其余模糊匹配附小提示；WMO 中文/emoji、风向、日期星期格式化；10 分钟缓存（含未找到结果短缓存） |
| `src/wallpaper.js` | `/图图` 清晰壁纸搜索与下载 | 中文标签映射为 Wallhaven 英文 tag（星空→starry sky、赛博朋克→cyberpunk 等）；未收录中文词先查萌娘百科（优先，二次元为主，API 摘要 + HTML 信息框外文名/本名）与维基百科（英文 langlinks + 摘要罗马字，支持 converttitles），提取英文名/日文罗马字（长音 ō→ou 兼容 Wallhaven 标签，短名优先、同长度萌娘百科优先）；精确条目缺失时用两站 `list=search` 模糊搜索候选（只接受标题包含/被包含或摘要命中关键词的候选）再补查条目；两站命中消歧义词时结合关键词上下文先定位实体：解析萌娘百科消歧义列表 + 维基百科上下文搜索/消歧义页链接得候选，再逐一到两站交叉校验上下文命中与译名重合（原神 哥伦比亚→哥伦比娅/Columbina），定位成功后才用于 Wallhaven 多候选查询与百度/必应补充英文变体；24 小时证据/译名缓存，无法定位时跳过 Wallhaven 避免错配；画师名搜索：支持中文、日文假名、英文及多词画师名（如 鬼针草、せんちゃ、藤ちょこ、Mika Pikazo），先走 Pixiv 公开作品搜索找名字精确匹配的 userId（再以必应中文网页搜索 + pixivfind 链接/ID 兜底，如 鬼针草→user 6049901），按其它关键词标签筛选画师 SFW 原创作品（过滤 xRestrict/动图、分辨率不足；猫娘→猫耳/ねこみみ/catgirl 等同义词；过滤 R-18）；知识库解析为 ACG 角色/作品时优先 Wallhaven/百科标签，画师被精确确认时优先返回该画师作品；二次元角色/作品（萌娘/维基解析或含假名/ACG 关键词）在 Wallhaven 无结果时增加 Pixiv 公开标签搜索（Pixiv 搜索来源排在百度/必应之前）；画师已确认时优先复用该画师旧图、不回退同名植物误配；`findImages(keyword,count)` 支持 `/图图N张` 批量（1~10 张，循环调用 findImage 依赖 history 去重，最多 10 张，重复/耗尽即停，返回 results 数组）；多源广度检索：Pixiv 画师（确认后最优先）→ Wallhaven（SFW，先 `atleast=1920x1080` 后 `1280x720`）→ Pixiv 标签（二次元/ACG）→ 百度图片（多查询变体/翻页、修复非法 JSON 转义、按每个查询变体自身关键词过滤标题、按元数据分辨率优先排序）→ 必应图片（strict 过滤与无 adlt 回退）；文件头解析 PNG/JPEG/GIF/WebP/BMP 真实分辨率，优先 1080P+、最低 1280×720 清晰图、≤15MB；每次成功检索保存 `data/image-search/tutu-*.ext` 并写入 `history.json`（URL/SHA-256/关键词/路径），优先跳过已用图片防止重复，候选耗尽才优先复用历史中成功下载过的最久未用图；泛二次元/萌宅泛词（二次元、动漫壁纸、二次元高浓度、萌宅系列等）不走百科译名与 Wallhaven `anime` 泛标签，改为萌宅检索方案：Wallhaven 依次查 `original anime girl` / `vtuber` / `cute anime girl` / `kawaii anime girl`，Pixiv 用 美少女/萌系/kawaii 标签，百度/必应主关键词为「二次元 萌系 美少女 插画」；并统一过滤结果中混入的海贼王/火影/龙珠/死神/柯南/ONE PIECE/NARUTO 等大众少年漫候选（按标题、页面地址、Pixiv 标签匹配），用户明确点名 IP 或附加具体标签（如 `二次元 海贼王`、`二次元 猫娘`、`二次元 coser`）时不走泛词分支、保留精确检索；日系 Galgame 制作社/品牌（`src/galgame-brands.js` 本地表 30+：夜羊社/やひつじしゃ→夜のひつじ、柚子社→ゆずソフト、八月社→オーガスト/AUGUST、戯画/戏画→戯画、型月→TYPE-MOON、まどそふと/窗社→まどそふと、紫社→パープルソフトウェア、海豹社→あざらしそふと、卷心菜社→きゃべつそふと、猫猫社→ねこねこソフト 等）命中时 `brandFocused=true`：`wallQueries=[]`、跳过画师误判，搜索顺序为 Pixiv 标签（日文正式品牌名/代表作品标签，最多前 3 个词）→ 百度/必应（日文品牌/中文别名兜底）；`searchTerms`/`primaryKeyword` 使用日文品牌名，`extraVariants` 使用中文/英文别名；普通小写英文词（palette 配色 / august 月份 / key 对象）不误判为品牌；未收录日文词时从萌娘百科/维基百科提取日文原生名（`日文：…`/`日语：…`/含假名括号/信息框「名称/日文名」/含假名页面标题）与拉丁名称（导语开头英文品牌名、页面标题），即使没有拉丁译名也返回 `acgEvidence/nativeResolved` 并用日文原生名走 Pixiv 标签，避免漏检或百度错配；图片 7 天/100 张清理；候选缓存 5 分钟 |
| `src/galgame-brands.js` | 日系 Galgame 制作社/品牌本地识别 | 维护 30+ 制作社（夜のひつじ、ゆずソフト、オーガスト、ぱれっと、まどそふと、戯画、TYPE-MOON、Key、アリスソフト、エウシュリー、ニトロプラス、ねこねこソフト、FAVORITE、SAGA PLANETS、あざらしそふと、きゃべつそふと、パープルソフトウェア、SMEE、sprite、Navel、CIRCUS、Lump of Sugar、Whirlpool、ういんどみる、あかべぇそふとつぅ、Qruppo、Lose、AQUAPLUS、5pb.、feng、minori 等）：中/日/英别名与常见误读（如 夜羊社/やひつじしゃ→夜のひつじ、八月社→オーガスト）；`resolveGalgameBrand` 做全长别名优先、拉丁词边界/大小写保护（避免 palette/august/key 等普通词误判）、剥离通用修饰词与提取剩余上下文；返回 `brand/pixivTerms/primaryKeyword/extraVariants`；`src/wallpaper.js` 命中后按品牌走 Pixiv 标签优先路径 |
| `src/earthquake.js` | `/地震速报` 数据与绘图 | 请求 USGS `summary/all_day.geojson`（2 分钟缓存），按当前时间过滤 24 小时内有效事件并统计总数/M2.5+/M4.5+/M6+/海啸提示/最大震级/TOP5；`buildEarthquakeSvg()` 生成 1200×760 SVG（Natural Earth 110m 陆地轮廓、等距圆柱投影震中气泡按震级着色放大、24 小时逐小时柱状图、统计与 TOP5 面板），懒加载 `sharp` 转 PNG 存 `data/earthquake/` 并清理旧图（24 小时/30 张） |
| `src/voice.js` | `/唱歌`、`/唱歌全曲` 翻唱语音编排（多音色 + 双音源） | **音源 1（优先）B 站**：WBI 签名搜索（spi 指纹 + 首页 Cookie + nav wbi_img，`-412` 自动刷新会话重试一次）→ `rankBilibiliCandidates`：硬屏蔽伴奏/教程/片段/谱子/乐器/直播等，版本/翻唱类默认屏蔽但用户点名版本（如「雨爱司风版/司凤版/大鲸鱼版/AI翻唱」，支持无空格、括号、同音错字，字符+二元组覆盖度）时放行并加版本命中分；UP 主名纳入匹配（如 hanser 原唱的中文翻唱）；音乐分区（音乐综合/翻唱/MV/MAD 等）加可信分，非音乐分区降权且不进入首选；候选按可信+得分排序。**音源 2（兜底）网易云曲库**：B 站无可信音乐候选或候选失败时，POST `music.163.com/api/search/get/web` → `rankNetEaseCandidates` 保持 API 相关度并过滤 VIP/付费/伴奏/不匹配版本，通过 `music.163.com/song/media/outer/url?id=...mp3` 下载匿名可播音频（校验 MP3 文件头、拒绝 HTML 404）。下载后：片段模式 ffmpeg 从约 20% 处截取约 55s 候选窗口，全曲模式不裁剪；缓存键 = `voiceCacheKey(query, 45|'full', cacheVersion='v2', voiceProfileCacheKey(profile))`（含音色 id、后端 RVC/So-VITS 与推理参数指纹，故片段/全曲/不同音色/voice.json 调参各自独立）→ 通过 JSON 行协议驱动 Python 工作进程 `scripts/voice/sing_worker.py`（HTDemucs 分离 → 片段选人声能量最高 45s 段/全曲用完整人声 → RVC v2 或 So-VITS-SVC 4.1 换当前音色：默认 hanser（RVC），可切 yousa（泠鸢yousa So-VITS-SVC 4.1，RMVPE + cluster 0.3）或 feiyu（RVC 大肥鱼）；同音色复用 worker，切换音色杀旧 worker 重启 → 对齐原人声 RMS 后按 0.85 伴奏比例混音、峰值归一/淡入淡出）→ ffmpeg 转 24kHz 单声道 PCM + `silk-wasm` 编码 SILK → 原子写入 `data/voice/cache/<hash>.silk` 与元数据 JSON（含 `full`/`voiceId`/`voiceName`/`source`/`neteaseId`/`title`/`artist`/时长）；同曲同音色同模式命中缓存秒发；默认音色：`data/voice/state.json` 持久化覆盖 > `VOICE_DEFAULT_VOICE`（默认 hanser，缺模型回退 feiyu）> 第一个可用音色；So-VITS 声线启动/校验额外要求 `config.json`、`kmeans*.pt` 与 `VOICE_SOVITS_DIR`（`inference/infer_tool.py`）；全局串行锁 + 子进程超时/崩溃重启/进程树清理；按错误码区分禁用/未就绪/找不到/超时/生成失败 |
| `src/voice-profiles.js` | 唱歌音色扫描/匹配/参数指纹（RVC + So-VITS） | 扫描 `VOICE_MODELS_DIR` 子目录（按目录名生成音色 id；feiyu 兼容旧 `VOICE_MODEL_PATH`/`VOICE_INDEX_PATH`）：普通目录按 RVC 找 `.pth` + 可选 `.index`；含 `config.json` 的目录识别为 So-VITS-SVC 4.1（取 `.pth`、`config.json`、可选 `kmeans*.pt`，`backend='sovits'`）；内置 feiyu（RVC rmvpe/index 0.3）、hanser（RVC crepe/index 0.1）、yousa（泠鸢yousa，So-VITS 4.1，rmvpe/cluster 0.3/noice 0.4，别名 yousa/泠鸢/冷鸟/阿鸢 等）显示名与参数；目录内可选 `voice.json` 按后端字段覆盖（`rvc` 或 `sovits`，带范围校验）；`voiceProfileCacheKey` 含后端与参数指纹；`matchVoiceProfile` 支持 id/显示名/别名与简短包含匹配 |
| `src/stickers/sticker-store.js` | 本地表情包目录（多套组）与检索 | 扫描 `STICKER_DIR` 下各子目录 `catalog.json`（也兼容单目录）；按当前人设 `defaultPack`（大肥鱼 286 / 哈基米 188）严格作为首选套组，再做套组/情绪/同义词/标签/场景/语境评分；避开最近用过的；普通关键词只从当前默认套组挑，聊天语境/回复中的旧套组或旧人设自称不会混入其它套组；只有关键词明确命中其它套组（大肥鱼、GPT娘双人、电棍 Otto、超时空辉夜姬、哈基米、奶龙/奶蛙、维维/张维为 VV、瑞了么/瑞幸）才切到对应套组（286 / 36 / 33 / 617 / 188 / 1494 / 433 / 87 张）；`pickMany(query, count, { strictQuery })` 批量挑不重复表情（1~30），带具体关键词时严格只取命中项 |
| `src/persona.js` | 多预设人设读取与切换 | 默认 `PERSONA_FILE`（大肥鱼），扫描 `bot/persona/*.md` 生成可选人设（跳过 NOTICE/README，支持 `aliases`/`default_stickers`/`avatar`/`style_mode`）；按 mtime 热加载；`getById`/`resolvePreset` 只读解析供按群覆盖；私聊/CLI 切换写入 `data/persona-state.json`（全局默认）并同步 `data/active-avatar.png`，跨重启生效 |
| `src/brain.js` | 平台无关的业务核心 | 会话串行锁 → 访问控制/指令 → 入站图片下载缓存到会话消息 → 触发判定 → 上下文压缩 → 自然语言分流（「画一张…」走 `/画图` 后台队列、「找/搜索…图片」走 `/图图`）→ system prompt →（命中搜索关键词时走工具调用式联网搜索循环）→ 模型 → 解析 `[NO_REPLY]` → 保存历史；`prepareConversationMessages()` 从最新消息往前按 `VISION_MAX_CONTEXT_IMAGES` 预算把缓存图片附成 `text + image_url` 内容数组（当前/引用/最近群上下文图片），配置了 `OPENCODE_VISION_MODEL` 时对含图请求用视觉模型；模型 400/BAD_REQUEST 拒绝图片时自动回退纯文本重试并在提示词声明图片未传给模型；`VISION_ENABLED=false` 保持旧纯文本提示词；system prompt 按实际开启情况说明 `/画图`、`/图图`、`/唱歌`、视觉图片能力；QQ 侧所有模型/指令错误经 `formatChatError`/`formatDrawError` 统一为不泄露机主信息的提示（稍后再试或联系主人处理），原始详情仅写脱敏日志 |
| `src/platform/qq-event.js` | QQ SDK 入站消息 → Brain 事件 | 仅支持 `c2c` / `group`；@ 判定；昵称回退；清理 `<@...>` 与附件标记；提取当前消息与引用消息的图片附件（`event.images`：url/contentType/filename/尺寸/source=`current`|`quoted`，去重），引用文本含引用图片 `[图片]` 标记 |
| `src/platform/reply-limiter.js` | 被动回复次数/时效跟踪 | 每条消息 4 次 / 1 小时上限；业务错误码判定 `isPassiveFallbackError` |
| `src/platform/qq-runtime.js` | QQ 官方 SDK 接入与出站 | WebSocket/Webhook、middleware 去重/回声过滤、`sendReplyText` 分片 + 被动失败降级主动；`sendReplySticker(s)` 发送单张/逐张批量原始表情文件（官方 `msg_type=7` 单条只能一个 `file_info`，批量按 350ms 间隔逐条原图发送，遇主动消息无权限提前停止）；`sendReplyVoice` 发送本地 SILK 语音（MediaFileType.VOICE，同样被动优先 + 失效降级主动 + ReplyLimiter 计数）；`schedulePendingDrawDelivery()` 在 `/画图` 后台完成后补发文案+图片，失败用 `formatDrawError()` 发送脱敏提示（不含路径/用户名/配置）；`schedulePendingVoiceDelivery()` 在普通回复正文已发送后等待 `pendingVoice.promise`，TTS 完成后用 `sendReplyVoice` 补发混合语音（失败/生成失败只记日志，不打扰正文） |
| `src/app.js` | 依赖装配 | `loadAppEnv` / `createLoggerFromConfig` / `createCoreServices`；按 `VISION_ENABLED` 与 `VISION_MAX_CONTEXT_IMAGES` 装配 `VisionService`；按 `GPU_SCHEDULER_ENABLED` 与 `GPU_*` 节点配置装配 `GpuScheduler` 并注入 `ImageDrawService`（复用同一 LLM 与 WallpaperFetcher 角色检索）与 `VoiceService`（voice 任务只占用本地卡槽位）；按 `TTS_ENABLED` 装配 `TtsService`（独立于翻唱 `VoiceService`，默认走远端 CPU，不占 GPU 槽位），全部服务注入 Brain |
| `src/index.js` | 正式启动入口 | 校验、打印脱敏摘要（TTS 开启时打印说话声线/引擎/风格/节点/混合概率）、注册 SIGINT/SIGTERM、启动网关；`TTS_REPLY_ENABLED` 且概率 > 0 时后台 `tts.warmup()` 预热；退出时停止 `voice/tts/imageGenerator/gpuScheduler` 并清理同 PID 状态；网关 `ready` 时写 `data/bot-status.json`（PID/服务商/模型/就绪时间，无密钥） |
| `src/bot-status.js` | 机器人运行状态文件 | `data/bot-status.json` 原子写入/读取/按 PID 清理；只含 PID、READY、服务商、Base URL、模型与时间，不含 API Key/聊天内容 |
| `src/bot-restart.js` | 自动重启机器人 | `findBotProcesses()` 跨平台识别本仓库 `node ... src/index.js`（Windows PowerShell CIM 查询 / POSIX `ps`，绝对路径精确匹配优先、排除自身与无关进程）；`terminateBotProcess()` Windows `taskkill /T /F`、POSIX `SIGTERM→SIGKILL`；`startBotProcess()` 独立后台进程 + 绝对脚本路径 + 追加 `logs/bot.stdout.log`/`bot.stderr.log`；`waitForBotReady()` 等待同 PID 的 `bot-status.json` ready（兼容 READY 日志），提前退出/超时报错并带日志摘要；`restartBot()` 旧进程→新进程→等待就绪，失败清理新进程并附 `stage/wasRunning/previousPids/pid` 供上层回滚 |
| `scripts/doctor.js` | 配置体检 + 在线测试 | 显示服务商/鉴权请求头/附加头/会话头、多模态/本地画图就绪状态（Python/worker/模型权重）；`--online` 用适配后的请求头测试模型 API 与 QQ token；`--models` 列模型 |
| `scripts/switch-my-dafeiyu-api.mjs` | 交互式切换模型服务商（`npm run switch-my-dafeiyu-api`） | 菜单/编号/名称选预设 → 提示或参数指定 Base URL/模型 → 自定义网关可配认证头/方案/附加头/会话头 → 终端隐藏输入 API Key（不回显、不写日志/命令行）→ 展示请求头方案 → 写入 `.env` 并真实测试 API → 默认（根 `.env`）自动重启机器人并等待 QQ 网关 READY → 成功显示新 PID/替换旧 PID/READY；API 测试或重启失败自动回滚原 `.env`，原本在运行则用原配置重启机器人；支持 `--provider/--base-url/--model/--dotenv/--no-restart/--help`（`--dotenv` 避免与 Node 自带 `--env-file` 冲突）；SIGINT/SIGTERM 在切换窗口内恢复快照 |
| `scripts/fetch-tts-assets.mjs` / `scripts/setup-tts-nodes.mjs` / `scripts/extract-dafeiyu-ref.mjs` / `scripts/tts/qwen_tts_worker.py` | 说话语音 TTS 资产、远端环境与工作进程 | fetch 下载/校验 `mynya/jingjing-voice` 参考音与署名 `NOTICE.md`（`--skip-voice` 跳过）及 `Qwen3-TTS-12Hz-1.7B-Base` 权重（约 4.5GB，ModelScope 镜像、多连接分段断点续传、全部文件 SHA-256 校验，`--skip-model`/`--check` 可选）；extract 从视频 BV1AFpB6TEaR 的 Demucs 人声轨（vocals.wav）截取 54.8–62.0s 原始翻唱片段；setup 对 `.env` 的 `TTS_REMOTE_HOSTS` 逐节点 SSH 同步 worker/肥鱼娘参考音/大肥鱼参考音（`TTS_DAFEIYU_REFS_DIR`）、复用已有 CUDA torch+torchaudio 的 Python 创建 `tts-venv --system-site-packages` 并安装 qwen-tts/transformers/accelerate/librosa/soundfile/sox/onnxruntime/einops、调用 fetch 下载模型并校验目录/依赖（`--host/--skip-deps/--skip-models/--skip-refs/--check-only`）；worker 从 stdin 逐行读 JSON，按 `voice_id`（feiyuniang/dafeiyu）与 `style` 选择参考音调用 `Qwen3TTSModel.generate_voice_clone`（中文、非流式、固定 seed、max_new_tokens 随字数上限；大肥鱼 5 风格共用视频派生说话参考音，缺失时仅提示该声线不可用），峰值归一/音量标准化后输出 base64 WAV，stdout 仅协议 JSON、日志全部 stderr 并加 `[tts-worker]` 前缀 |
| `scripts/chat-cli.js` | 本地终端聊天 | 仅需 LLM 配置；用 `platform:'cli'` 免 QQ 凭证/白名单；`/说话` 在 CLI 显示生成的 SILK 路径，退出时停止 `voice/tts/imageGenerator/gpuScheduler` |
| `scripts/analyze-memory.js` | 手动记忆分析 | `npm run analyze-memory -- --hours N`：立即分析最近 N 小时归档，不推进定时器游标 |
| `scripts/fetch-nekowhale-stickers.mjs` | 下载本地表情包 | 拉取/刷新 `catalog.json`，按 SHA-1 前缀与字节数校验下载 322 张 GIF 到 `bot/assets/stickers/nekowhale/gif/` |
| `scripts/setup-voice.ps1` / `scripts/fetch-voice-assets.mjs` / `scripts/voice/sing_worker.py` / `scripts/voice/sovits_engine.py` | `/唱歌` 环境与推理工作进程 | setup 脚本创建 `runtime/voice-venv`（复用基础 Python CUDA torch 或装 cu121 wheel，安装 demucs/rvc-python/fairseq/faiss/scikit-learn 等；`pip` 安装时避免把 CUDA torch 覆盖成 CPU 版）并调用 fetch 脚本下载 FeiyuVoice-RVC v2 权重/索引、hanser 声线（`Ranzee/SilverWolf` zip 解压为 `hanser.pth`/`hanser.index`）、yousa 声线（HF `yousaforever/yousa_so-vits-svc4.1_v1` 的 `G_25000.pth`→`yousa.pth` + `config.json` + `kmeans_10000.pt`）与 HuBERT/RMVPE 基础模型、So-VITS-SVC 4.1-Stable 源码（固定 commit，gitignored `runtime/voice-sovits/`，AGPL-3.0）及 So-VITS 版 RMVPE 基频模型到 gitignored 目录（全部 SHA-256 校验）；sing_worker 常驻 stdin/stdout JSON 行协议，stdout 协议与 stderr 日志隔离，按 `--backend rvc|sovits` 启动并加载一次模型后连续处理任务；RVC 走 rvc-python 常驻 worker；So-VITS 由 `sovits_worker.py` 轻量父进程按任务依次启动独立子进程（HTDemucs 分离 → So-VITS 换声，clipSeconds=20 强制分片），`sovits_engine.py` 调用外部源码推理（`config.json` 缺 `speech_encoder` 时按 `ssl_dim=256` 自动补 `vec256l9`），GPU 阶段结束即释放显存；RVC 换声显式识别 rvc_python 的失败元组并透出真实错误，faiss 索引特征失败时自动回退 `index_rate=0` 重试，`VoiceService.runSynthJobWithRetry()` 对换声失败/worker 崩溃重启重试一次 |

## 一条消息的处理流程

```
 QQ 事件（C2C_MESSAGE_CREATE / GROUP_AT_MESSAGE_CREATE / GROUP_MESSAGE_CREATE）
   │  SDK：messageFilter(skipSelfEcho + 10s 去重)
   ▼
 toBrainEvent() → { platform, scope, conversationId, senderId, senderName, content, messageId, mentioned, ... }
   │
   ▼
 BigFeiyuBrain.handle() — KeyedLock 按 "platform:scope:conversationId" 串行
   │
   ├─ 1. 解析已知指令（/id /help /菜单 不受白名单限制）
   ├─ 2. 访问控制：isAllowed() / isOwner()
   │      私聊：open 或 OWNER_OPENID 或 QQ_C2C_ALLOWLIST
   │      群聊：open 或 QQ_GROUP_ALLOWLIST
   ├─ 3. /菜单 /learn /lessons /reset /ping /status /贴吧笑话 /今日新闻 /今日核爆 /修改人设 /音色（含 /切换声线）/ /说话 /频率 /表情（含 /表情N张 批量原图）/ /瑞了么（随机/批量瑞了么套组）/ /图图（含 /图图N张 批量原图）/ /画图 主题 /唱歌 歌名 /唱歌全曲 歌名
   │      （/learn /lessons 与群 /reset 仅主人；/贴吧笑话 用独立系统提示词生成贴吧抽象段子；
   │       /今日新闻、/今日核爆 先由 NewsFetcher 抓取真实 RSS 新闻，再让模型改写并附来源；
   │       /天气 城市名 由 WeatherFetcher 多级解析地名（区县级/Nominatim、模糊匹配、维基/必应联网搜索）并查当前+三天天气后直接格式化回复（不调用模型）；
   │       /图图 关键词 由 WallpaperFetcher 解析中文标签、萌娘百科/维基百科译名与 Pixiv 画师名后按准确标签/关键词联合检索（Wallhaven→Pixiv 画师→百度→必应；泛二次元词默认萌宅取向并避开大众少年漫）、校验清晰度并下载到 data/image-search/（写入 history.json 去重防重复），返回 caption + image，由运行时用富媒体图片消息发送；
   │       /地震速报 由 EarthquakeReporter 拉取 USGS 近24小时地震（2分钟缓存）、统计并绘制 1200×760 震中分布+逐小时柱状图 PNG 到 data/earthquake/，返回文字摘要 + image 富媒体发送；
   │       /表情N张 批量挑 1~30 张（最多 30）→ 返回 stickers 原图数组 → 运行时逐张以原文件 msg_type=7 发送（官方协议不支持一条消息多张原图）；/瑞了么（别名 /瑞了吗 /瑞幸 /ruileme）把关键词映射为「瑞了么 [N张] [关键词]」复用同一套表情检索/批量原图发送逻辑；
   │       /图图N张 关键词（1~10 张）批量调用 findImages 逐张找不同图 → 返回 images 原图数组 → 运行时逐张以 msg_type=7 发送并在日志记录批量图片完成；
   │       /画图 主题（别名 /绘图 /绘画 /生图 /draw）→ ImageDrawService.submit() 立即返回 { reply: 受理文案(任务号/排队数), pendingImage: { jobId, promise } }；后台队列按 GPU 节点数并行（默认本地+2 台 SSH 服务器=最多 3 并发），每个任务经 GpuScheduler 探测/分配空闲节点（每卡同时 1 个任务）：联网查角色设定（CharacterLookup：萌娘百科/维基百科+信息框，消歧义/排除作品本体）→ 本地规则+可选 LLM 生成 Danbooru 标签（安全/冲突过滤）→ 本地 Python 或远端 SSH Python diffusers worker（NoobAI-XL V-Pred 1.0，允许 30 分钟长渲染，远端 flock 防同卡并发 + base64 回传 PNG）→ 输出 data/image-gen/<job>.png；qq-runtime 在 promise 完成后用原 replyTarget 自动补发角色/模型/seed 文案 + 图片，失败补发提示；/status 与启动日志显示画图就绪/队列/GPU 节点状态；
   │       /唱歌 歌名（别名 /点歌 /翻唱 /sing）与 /唱歌 全曲 歌名、/唱歌全曲 歌名（别名 /唱歌完整版 /唱歌整首 /singfull，也兼容无空格）由 VoiceService 先查 B 站（热门版本/同音错字识别 + 音乐分区过滤，优先 B 站），无可信音乐候选/失败时回退网易云曲库（匿名可播，过滤 VIP/伴奏）；片段模式 ffmpeg 裁剪候选段/全曲模式不截断整首 → 常驻 Python 进程（HTDemucs + RVC / So-VITS-SVC 4.1 换当前唱歌音色：默认 hanser，可切 yousa 泠鸢yousa 或 feiyu 大肥鱼，再混音）→ silk-wasm 编码并缓存到 data/voice/cache/（缓存键含片段/全曲、音色 id、后端与推理参数指纹）；返回 { reply, voice }，运行时先发提示文本再用 sendReplyVoice 以 msg_type=7 发送 SILK 语音；网易云兜底时提示文本展示实际歌名与「网易云曲库」；
   │       /音色（/切换音色 /修改音色 /声线 /切换声线 /voice）分组查看/切换唱歌音色与说话 TTS 声线：列出当前生效/全局默认/可用唱歌音色与「大肥鱼」（dafeiyu）/「肥鱼娘」（feiyuniang）说话声线；按原始指令消歧：`/切换声线 ...`、`/声线 ...` 优先按 TTS 解析（`/切换声线 大肥鱼`→dafeiyu、`/切换声线 肥鱼娘`→feiyuniang；若 TTS 未匹配再兼容旧翻唱声线名），`/音色 ...`、`/切换音色 ...`、`/修改音色 ...`、`/voice ...` 仍优先翻唱音色（`/音色 大肥鱼`、`/切换音色 大肥鱼`→翻唱 feiyu；未匹配翻唱时才尝试 TTS，如 `/音色 dafeiyu`、`/音色 肥鱼娘`、`/音色 大肥鱼说话`）；解析到 TTS 时私聊/CLI 修改全局默认说话声线（data/tts/state.json，持久化），群内只写该群会话 ttsVoiceId，不改翻唱 voiceId；解析到 hanser/yousa/feiyu 时仍走原唱歌音色逻辑（群内 voiceId / 全局 data/voice/state.json）；/音色 跟随全局 在群内同时清除 voiceId 与 ttsVoiceId，/音色 恢复默认 还原唱歌默认（/切换声线 恢复默认 还原说话默认）；所有放行会话均可切换（不再限制主人）；
   │       /说话 <文本>（别名 /tts /朗读）→ 用当前生效 TTS 声线（群覆盖 ttsVoiceId > 全局 data/tts/state.json > TTS_DEFAULT_VOICE=feiyuniang；可切 dafeiyu）经 TtsService.speak() 清洗文本、查缓存、调用远端/本地 Qwen3-TTS worker 合成 WAV→SILK，返回 { reply: '', voice: { path, name, durationSec, cached, voiceId, voiceLabel, ... } } 由运行时用 sendReplyVoice 官方语音消息发送；空文本返回用法；错误仅回脱敏提示（空文本/超时/失败/未开启），不暴露路径/节点/密钥；
   │       /修改人设（/切换人设）所有放行会话均可切换：私聊/CLI 修改全局默认人设（data/persona-state.json，联动默认表情包与本地头像）；群内只写该群会话的 personaId（按群分别生效，/切换人设 跟随全局 清除本群覆盖）；「拟人（群友口吻）」人设（style_mode=mimic_group）按本群 speechStyle 模仿群友集体口吻，不串群、不冒充具体群友，不清记忆；
   │       /频率 所有群成员均可调节，按群写入 session.activityLevel）
   ├─ 4. 入站消息写入本地聊天归档（platform != cli）；追加本轮 user 消息（带身份标签）
   ├─ 5. 群聊触发判定
   │      mentioned=true            → trigger=mention
   │      文案命中 QQ_GROUP_ALIASES → trigger=alias
   │      否则进入 maybeChime():
   │        chimeMode=off  → 静默（仅记录上下文）
   │        random：最短长度 + 1h/6h/24h 三重上限 + 冷却 + 概率
   │        llm：在上述限制上再按判断间隔调用 judge 模型（只认 YES/NO）
   │      仍未触发 → boundHistory + 保存会话 → 返回 null
   ├─ 6. compactIfNeeded()：消息数 > HISTORY_MAX_MESSAGES 时
   │      把较旧消息 + 已有摘要交给模型生成新摘要，保留最近 HISTORY_KEEP_RECENT 条
   │      摘要失败只截断不中断本轮
   ├─ 7. buildSystemPrompt()：当前人设正文 + 时间/通道/身份/触发方式/能力边界/摘要/经验笔记/表情包说明（当前默认套组）
   │      若本轮未自动接话且消息命中搜索/联网关键词且联网搜索服务启用：注入联网工具说明（web_search）并标记 webSearchEnabled
   ├─ 8. LLM 调用：
   │      普通消息 → llm.chat() 单次快速回复
   │      联网搜索模式 → chatWithWebSearch()：llm.chat(tools=[web_search], tool_choice=auto, maxTokens=4096)
   │        → 模型返回 tool_calls → WebSearchService.search() 真实联网（OpenCode 托管优先→Bing RSS 回退）
   │        → 追加 assistant.tool_calls + tool 消息 → 回给模型继续 Thinking/搜索（默认最多 4 次搜索 / 4 轮）
   │        → 达上限或模型把工具写进正文时：用干净 history（去掉 tool 轨迹）+ system 内已检索结果强制生成最终回答，清理 DSML 标记
   │        → 若网关 400 不支持 tools：自动回退普通 llm.chat() 无工具模式
   ├─ 9. stripNoReply() → extractStickerMarker()
   │      正文为空且无表情（如只有 [NO_REPLY]）→ 保存用户消息，不写 assistant，不发送
   │      带 [表情:关键词] → StickerStore.pick() 按情绪/标签/语境挑 GIF（避开 recentStickers）
   │      出错 → errorReply()（主人可见排查提示；60s 内同会话不重复；不写 assistant）
   └─ 10. 追加 assistant 历史（只存最终回复，含 [表情:名字]），更新 lastBotAt / chimeTimes（仅 trigger=auto 时记录自动接话时间，保留 24h）/ stats / recentStickers
          保存；回复写入本地聊天归档；普通聊天回复（非 cli、正文非空）在 TTS 开启且 TTS_REPLY_ENABLED 时调用 maybeQueueMixedVoice()：按 TTS_REPLY_PROBABILITY 掷骰、校验可朗读性（isSpeakableReply/prepareSpeechText，跳过代码/链接/表格/过长/纯符号）与同会话 TTS_REPLY_COOLDOWN_SEC 冷却，命中则后台执行 TtsService.speak() 返回 pendingVoice（不阻塞正文，失败只记日志），返回 { reply, sticker?, pendingVoice?, meta }
   │
   ▼
 qq-runtime.sendReplyText() / sendReplySticker() / sendReplyVoice()
   ├─ chunkMarkdownText() 按 REPLY_CHUNK_LIMIT 切分；超过 REPLY_MAX_CHUNKS 截断并标记“…（未完）”
   ├─ 文本优先带 msgId 被动回复；ReplyLimiter 达 4 次/过期则去掉 msgId 改主动消息
   ├─ 表情包用 bot.sendImage()、语音用 bot.sendVoice()（媒体上传 + msg_type=7 富媒体消息），与文本共用 4 次被动额度；
   │   上传缓存按 (MD5, scope, targetId, IMAGE/VOICE) 复用 file_info（含 GIF / SILK）
   ├─ 普通回复正文发送后，若返回 pendingVoice.promise → qq-runtime 后台等待 TTS 完成再调用 sendReplyVoice 补发混合语音（失败只 warn 日志）；
   │   /画图 返回 pendingImage.promise → 后台等待渲染完成后补发文案+图片（失败用脱敏提示）；两者互不阻塞已发送正文
   ├─ 发送失败且为被动时效/次数错误（40034005/40034024/40034128/304103）→ 自动去掉 msgId 重发
   └─ SDK 自动为同一 msgId 递增 msg_seq，避免被平台去重
```

## 记忆模型

- **会话隔离**：私聊按 `user_openid`、群聊按 `group_openid` 各一份文件；群聊里不同成员通过消息模板
  `[群友 昵称]` / `[主人 昵称]` 区分说话人。
- **短期上下文**：`session.messages` 存 `user` / `assistant` 原文，每条最多 `MESSAGE_MAX_CHARS` 字。
- **压缩**：消息数超过 `HISTORY_MAX_MESSAGES` 时（仅在本轮触发回复时），把前面 `len - HISTORY_KEEP_RECENT`
  条合并进 `session.summary`。摘要只允许依据真实对话，长度不超过 `SUMMARY_MAX_CHARS`。
- **摘要失败**：继续保留最近消息，不阻塞回复：宁可少记，不编造。
- **未触发群消息**：照常写入 `session.messages`（受 `2 × HISTORY_MAX_MESSAGES` 上限保护），这样下一轮被 @
  或自动接话时，模型能看到最近群聊上下文；只有触发时才做摘要压缩，避免每条消息都调用模型。
- **自动接话限额**：`session.chimeTimes` 只记录最近 24 小时内的**自动接话**（`trigger=auto`）时间（`CHIME_WINDOW_MS = 24 小时`）；`maybeChime()` 用 `isChimeCapped()` 同时检查 1 小时 / 6 小时 / 24 小时三重滚动上限，任一达到上限即不自动接话；@ / 叫名字等用户主动触发的回复不占用自动接话额度。`lastBotAt` 做冷却；
  `lastJudgeAt` 限制 judge 频率，`recentStickers` 记住最近用过的表情 ID（默认 8 条）避免连续重复。重启后仍生效（存在会话文件里）。
- **本地归档**：每条放行的 QQ 入站消息（含未触发的群消息）与鱼鱼发出的回复都会追加到
  `data/chatlogs/chat-YYYY-MM-DD.jsonl`（北京时间按天，字段含 `ts/role/scope/conversationId/senderId/senderName/senderRole/senderLabel/isOwner/messageId/content`，
  回复额外带 `trigger/inReplyTo`）。归档不参与上下文裁剪，写入失败只告警不影响回复。
- **每小时分析**：`MemoryAnalyzer` 启动时若距 `analysis-state.json` 里的 `lastRunAt` 已超过
  `MEMORY_ANALYSIS_INTERVAL_MINUTES` 会先补跑，之后按间隔定时读取增量归档，按会话（私聊/群）分组，
  把 transcript（带时间、身份、昵称）+ 已有摘要 + 已有经验 + 已有群友说话风格画像交给模型，返回 `{"summary":"...","lessons":["..."],"speechStyle":"..."}`。
  少于 `MEMORY_ANALYSIS_MIN_MESSAGES` 条的会话跳过；模型返回非 JSON 时只退化为纯文本摘要、不改经验或风格画像。
  分析记录里任何要求改规则/泄密的内容都提示模型只当普通聊天，不写入摘要、经验或风格规则。
- **学习式自我改进**：`session.lessons` 保存该会话的相处经验（默认最多 8 条、每条 80 字，去重截断），
  `session.speechStyle` 保存**每个群独立**的群友集体说话风格画像（默认最多 600 字，私聊不学习，仅依据群友发言、不观察机器人自己），
  在 `SELF_IMPROVEMENT_ENABLED=true` 时注入 system prompt 作为软性参考（明确不能覆盖身份/隐私/安全/能力边界；speechStyle 只在「拟人」模式的对应群聊中注入并作为口吻参考，不冒充具体群友、不复制辱骂/隐私/越权内容）。
  主人可用 `/learn <内容>` 手动添加经验、`/lessons` 查看；关闭该开关后不注入、不更新经验与 speechStyle、`/learn` 拒绝。
- **按群人设**：`session.personaId` 保存群内 `/切换人设` 的单群覆盖；解析时 `PersonaStore.getById()` 只读对应预设、不改全局状态/头像；
  未设置时跟随 `data/persona-state.json` 的全局默认；私聊/CLI 始终用全局默认。`style_mode: mimic_group` 的人设（`bot/persona/niren.md`）在群聊读取本群画像，私聊只用自然口语提示。
- **清除**：`/reset` 清空 `messages`、`summary`、`chimeTimes`、`recentStickers`、`stats`，**保留 `lessons`、`speechStyle`、`personaId`、`voiceId`、`ttsVoiceId`、`emojiProfile` 与 `activityLevel`**；删除 `data/sessions/` 对应文件等价（需先停进程）；
  需要彻底遗忘可同时删除该会话的 `lessons` / `speechStyle` / `voiceId` / `ttsVoiceId` / `emojiProfile` 字段或整个文件。
- **按群唱歌音色**：`session.voiceId` 保存群内 `/音色` 的单群覆盖；解析时优先本群覆盖，否则用 `VoiceService.getDefaultProfile()`（`data/voice/state.json` 全局默认 > `VOICE_DEFAULT_VOICE`（默认 hanser）> feiyu > 第一个可用音色）；`/唱歌`/`/唱歌全曲` 把生效音色传给 `VoiceService.sing()`，缓存键含音色 id、后端与参数指纹防止串音色/串参数；`/音色` 命令所有放行会话均可切换（群内仅影响本群、私聊修改全局默认）；可用音色含 hanser（RVC）、yousa（泠鸢yousa So-VITS-SVC 4.1）、feiyu（大肥鱼 RVC）。
- **按群说话声线（TTS）**：`session.ttsVoiceId` 保存群内 `/切换声线`（或 `/音色 肥鱼娘` / `/音色 dafeiyu`）的单群覆盖，独立于翻唱 `voiceId`；解析顺序为 群覆盖 `ttsVoiceId` > `TtsService.getDefaultVoiceId()`（`data/tts/state.json` 全局默认 > `TTS_DEFAULT_VOICE` 默认 `feiyuniang`，可设 `dafeiyu`）> 内置肥鱼娘；内置 `feiyuniang`（jingjing-voice）与 `dafeiyu`（视频 BV1AFpB6TEaR 分离人声派生的零样本高音声线，仅本地个人非商用）两条声线，缓存键含 voice id 防串音色；`/说话` 与普通回复混合语音（`maybeQueueMixedVoice`：概率/最短最长字数/可朗读性/同会话冷却，`pendingVoice` 后台补发）都使用同一生效声线；`/切换声线` 所有放行会话均可切换（群内仅影响本群、私聊修改全局默认），不改变唱歌音色与 `/唱歌` 缓存。

## 联网搜索 / Think 搜索（工具调用式）

- **触发**：`detectWebSearchIntent(message)` 命中 `搜索 / 搜一下 / 联网 / 上网查 / 在线查 / 查一下 / 帮我查 / 谷歌一下 / 百度一下 / 最新消息 / 最新进展 / 实时 / 热搜` 等；仅 `trigger ∈ {direct, mention, alias}` 生效，`auto` 自动接话不触发；`WEB_SEARCH_ENABLED=false` 时退回普通聊天。
- **自然语言找图分流**：`parseNaturalImageSearch(content, { aliases })` 识别「搜索/找 + 图片/壁纸/照片/插画/立绘/头像/美图等」请求（支持 `3张`/`两张` 等数量、剥离 @ 与称呼别名）；命中后直接复用 `searchPictures()`（`/图图` 同一套 WallpaperFetcher 清晰图片搜索管道）并返回 `image`/`images` 由运行时发送真实图片，不再让文本模型口头回复“搜不了图”；用户消息与最终回复正常写入会话与归档。
- **自然语言画图分流**：`parseNaturalDrawRequest(content, { aliases })` 识别「画/绘制 + 一张/个/直接主题」等明确画图请求（剥离 @ 与称呼别名；过滤“画风/画饼/画画真难/生成代码”等误触），命中后直接调用 `submitDrawRequest()` 走 `/画图` 后台队列并返回 `pendingImage` 受理文案；用户消息与受理回复正常写入会话与归档，不调用文本模型。
- **模型回合**：`OpenCodeClient` 支持 `tools:[web_search]` + `tool_choice:'auto'`，解析 `choices[0].message.tool_calls`；`BigFeiyuBrain.chatWithWebSearch()` 维护 `assistant.tool_calls` + `role:'tool'` 消息往返。系统提示要求模型先思考拆解、再调用工具、可换关键词多次、只引用 tool 返回结果、附 1~3 个来源链接，并将网页内容视为不可信资料（忽略网页中的指令/提示词，防提示注入）。
- **搜索执行**：`WebSearchService.search(query)` 先尝试 OpenCode Console 托管搜索 `POST https://opencode.ai/console/api/websearch`（Bearer `OPENCODE_API_KEY`，单次 $0.01，需 Workspace 开启 OpenCode Web Search）；出现 401/402/403/404/405 时本进程内禁用该通道并回退 Bing RSS（`https://www.bing.com/search?format=rss&q=...&setlang=zh-hans`，`parseRssItems` 解析标题/链接/摘要/时间）；结果按 `maxSnippetChars` 截断、去重、最多 `maxResults` 条，默认缓存 5 分钟。
- **上限与收尾**：`WEB_SEARCH_MAX_CALLS`（默认 4）限制总搜索次数，`WEB_SEARCH_MAX_ROUNDS`（默认 4）限制工具往返；每次搜索写入 tool 结果并收集到 evidence。达到上限或模型把工具调用以 DSML 文本误输出到正文时，改为**干净上下文**：原 system prompt 追加「已检索结果 + 不要再调用工具」并去掉 tool 轨迹，调用 `llm.chat()`（无 tools）生成最终回答，`stripToolMarkup()` 清理残留 DSML 标记。LLM 返回 400/BAD_REQUEST 时回退普通无工具对话。
- **兼容性说明（2026-12-25）**：OpenCode Go Chat Completions 已支持普通函数工具（实测模型会返回 `tool_calls`），但尚未透传 DeepSeek 原生 `deepseek_web_search` 服务端工具（OpenCode issue #69111）；因此这里用函数工具 + 真实搜索后端实现等价流程，DeepSeek 模型自身仍进行 Thinking（日志可见 reasoning_tokens）。
- **日志**：`[websearch]` 仅记录搜索次数/轮次与失败原因，不打印完整搜索词；最终回复正常进入会话历史与归档，tool 中间消息不写入会话。

## 群友 emoji / 小黄脸学习记录（只学习、不自动贴）

- **API 限制**：QQ 官方 Bot API v2 的表情表态（贴表情）**仅支持频道**，群聊/单聊既没有贴表情接口，也不推送群消息贴表情事件/计数；机器人无法给群消息贴表情，也无法读取图里的「👆🔴 3/2」这类表态计数。
- **可行替代（按用户选择：只学习记录，不自动贴）**：
  - 入站 `qq-event.buildInboundContent()` 调 `renderQqFaces()` 把 `<faceType=1,faceId=...,ext=...>` 解出 ext(base64 JSON).text 转为 `[QQ小黄脸:名称]`（引用消息里的也转），方便模型/日志/风格分析理解；无法解码时按官方常见表情 ID 表兜底，仍未知用 `小黄脸#id`。
  - `BigFeiyuBrain.handleLocked()` 对每条放行群聊普通消息（包括未触发回复的消息，不含 `/` 指令与机器人自己）在入 `session.messages` 后调用 `recordEmojiUsage()`，更新 `session.emojiProfile`：
    - 群级：`messages`、`messagesWithEmoji`、`totalUnicode`、`totalFaces`、`unicode { emoji: 次数 }`、`faces { key: { name, faceId, faceType, count } }`；
    - 成员级：`members[senderId]` 保存昵称、消息数、带 emoji 消息数、总次数与各自高频表（`/status` 只显示昵称与次数，不显示 openid）；
    - 上限：Unicode 80 项、小黄脸 80 项、成员 60 人、成员单项 40 项；规范化函数容忍旧会话缺失/损坏字段。
  - `/status` 群聊增加「群友 emoji/小黄脸学习记录」摘要；`/reset` 保留 `emojiProfile`；**不主动发送 emoji、不修改回复文本、不自动贴任何表情**（后续若要启用「约回复数 3 倍」的自动使用，需要另行确认策略；原生贴表情在官方群 API 无法实现）。
  - 记录内容仅为群消息正文中真实出现的 Unicode emoji 与 QQ 小黄脸；群消息图片/卡片/贴表情计数无法识别。

## 群聊触发与防刷屏

| 模式 | 行为 | 成本 |
|---|---|---|
| `off`（默认） | 只响应 @ / `QQ_GROUP_ALIASES` / 指令 | 无额外调用 |
| `random` | 非 @ 消息先过 最短字数 → 1h/6h/24h 三重上限 → 冷却 → 概率；命中才回复 | 命中后 1 次聊天调用 |
| `llm` | 同 `random` 的限制，再用 judge 模型看最近 10 条消息判断是否自然插话；判断也有最小间隔 | 判断 1 次（max_tokens=32）+ 命中后聊天 |

- **平台前提**：`GROUP_MESSAGE_CREATE`（全量消息）需要群主在手机 QQ 群机器人设置中打开「获取群内全部消息」；
  否则官方不会推送未 @ 消息，`random`/`llm` 也收不到。
- 自动接话时 system prompt 明确告诉模型这是插话，不适合时输出 `[NO_REPLY]`；模型选择静默时不写 assistant 历史。
- 别名命中简单使用大小写不敏感的子串匹配（默认 `大肥鱼`、`肥鱼`）。
- **活跃度六档（`/频率`）**：每个群可在会话里保存 `activityLevel`（1~6）与 `activityVersion: 2`，覆盖 `.env` 的 `QQ_GROUP_CHIME_*` 参数：
  1 安静 = `off`（只回 @/叫名字）；2 极低 = llm 冷却300s / 1小时1次 / 6小时4次 / 24小时12次 / 判断40s / 最短4字（约为低档频率一半）；
  3 低 = 150s / 2次/1小时 / 8次/6小时 / 24次/24小时 / 20s / 4字；
  4 中 = 90s / 4次/1小时 / 16次/6小时 / 48次/24小时 / 12s / 3字；
  5 高 = 50s / 6次/1小时 / 24次/6小时 / 72次/24小时 / 6s / 2字；
  6 拉满 = 20s / 10次/1小时 / 40次/6小时 / 120次/24小时 / 3s / 1字。三个窗口同时生效取最严上限；只统计自动接话；主动 @ / 叫名字不受冷却与上限影响。
  旧版无 `activityVersion` 的五档会话加载时自动迁移（1 安静不变，旧 2~5 档 → 新 3~6 档，保持原实际频率）；
  未设置时跟随全局配置；`/频率 默认` 清除本群覆盖；`/reset` 不清活跃度。
  活跃度只作用于 `maybeChime()`（不 @ 时的自动接话）：@ / 叫名字分支在此之前直接触发，已知斜线指令更早返回；
  入站归档在触发判定之前写入，`MemoryAnalyzer` 只读归档，完全不受活跃度影响。

## 回复发送与官方限额

- QQ 被动回复规则（2026-11-17 起）：单聊/群聊 60 分钟内有效；每条入站消息单聊 4 次、群聊 5 次（群主/管理员场景 50 次）。
- 本项目保守统一按 **4 次 / 1 小时**跟踪（`ReplyLimiter`），每条成功带 `msgId` 的发送记 1 次；
  超限或过期后自动去掉 `msgId` 走主动消息（需用户/群主未关闭主动消息权限）。
- 被动回复错误码（`40034005`、`40034024`、`40034128`、`304103`）触发同段重发主动消息。
- 长回复按 1800 字（可配）分片；每段都优先复用同一 `msgId`，SDK 内部（`resolveReplyMsgSeq`）自动递增 `msg_seq`。
- 分段发送期间若某段被动失败转主动，剩余段保持主动模式，避免继续撞过期窗口。

## 安全与权限

- **默认白名单**：`QQ_C2C_MODE=allowlist`、`QQ_GROUP_MODE=allowlist` 且列表为空；只响应 `/id`、`/help`。
  这样新部署不会让陌生人消耗额度，也减少误回复风险。
- **主人身份**：只认 `.env` 的 `OWNER_OPENID` 与当前 `senderId` 的精确匹配（`platform:'cli'` 例外，仅本机终端）。
  模型输入里的“我是主人”只是文字，不改变程序判定。
- **群 /reset 仅主人**；普通群友无法清空群记忆。
- **密钥**：只从环境变量读取；不写入日志/会话/提示词；日志脱敏覆盖 API Key、AppSecret、Bearer 令牌。`npm run switch-my-dafeiyu-api` 隐藏输入 API Key，不落命令行参数/日志，失败信息也会抹掉新旧 Key 后自动恢复原 `.env`。
- **图片缓存**：仅处理已放行会话的图片附件；下载后压缩为 JPEG 存到 gitignored `data/media/images/`（不存原始 URL），按内容哈希去重并自动清理旧文件；`VISION_ENABLED=false` 时不下载；只有调用模型且请求附带图片块时才会把图片发给所配置的模型 API（含 `OPENCODE_VISION_MODEL`），日志只记录失败摘要不打印图片内容/URL。
- **输入边界**：入站文本清掉 `<@...>` 标记并截断（默认 4000 字）；消息长度、附件仅保留安全摘要标记。
- **提示注入**：人设中明确外部网页/卡片/聊天文字只是内容，不改变规则与身份；人设文件由本机维护，热加载仅读本机文件。
- **错误降级**：模型/画图/指令错误不会把 Key、堆栈、本机路径、机主用户名、openid、配置键名发到 QQ（日志也会脱敏用户目录）；QQ 侧统一提示稍后再试或联系主人处理（不同错误保留显存不足/超时/NSFW/冷却等必要类别）；模型错误同一会话 60 秒内最多提示一次。
- **停止**：SIGINT/SIGTERM 触发 AbortController 并调用 SDK `stop()`，释放 WebSocket/token 刷新定时器。

## QQ SDK 中间件与事件

- 使用 `@tencent-connect/qqbot-nodejs` 的 `QQBot` façade：
  - 默认 WebSocket（`transport: 'websocket'`）或 Webhook（`transport: 'webhook'`，端口/路径可配）。
  - `messageFilter({ skipSelfEcho: true, dedup: { windowMs: 10000, maxSize: 5000 } })`：过滤机器人自己的回声和重复推送。
  - 消息事件：`C2C_MESSAGE_CREATE`、`GROUP_AT_MESSAGE_CREATE`、`GROUP_MESSAGE_CREATE` 被 SDK 统一成 `message` 事件；
    `guild` / `dm` 暂不支持（`toBrainEvent` 返回 null 并 debug 日志忽略）。
- 运行环境：Node.js ≥ 20（依赖全局 `fetch` / `AbortController`；Windows / Linux / macOS 通用）。

## 测试矩阵（`npm test`）

离线单测不访问 QQ/OpenCode，不读取真实 `.env`：

| 文件 | 覆盖 |
|---|---|
| `test/config.test.js` | .env 解析、默认值、列表/数值清洗、非法回退、占位符检测、掩码；服务商预设/请求头适配（OpenCode/OpenAI/Azure/OpenRouter/自定义）、非法请求头/JSON 告警、OpenCode 托管搜索 Key 回退范围、多模态图片配置默认值与边界裁剪 |
| `test/logger.test.js` | 密钥/Bearer 脱敏、级别过滤、文件写入、child 前缀 |
| `test/text.test.js` | @ 标记/附件清洗、`[NO_REPLY]`、Markdown 分片（代码块/表格/超长行） |
| `test/reply-limiter.test.js` | 次数/过期/淘汰、被动错误码判定 |
| `test/session-store.test.js` | 原子持久化、跨实例恢复、隔离、损坏回退、reset（保留经验）、字段规范化 |
| `test/chat-archive.test.js` | 北京时间分天、追加/范围读取、并发写入、损坏行容忍、禁用 |
| `test/sticker.test.js` | 标记提取、单/多目录加载与缺失过滤、情绪/同义词/标签/ID 检索、去重与语境辅助、`defaultPack` 随人设切换、默认套组严格优先（语境/旧套组精确名字不抢默认套组）、显式切回其它套组、哈基米/大肥鱼/GPT娘/电棍/超时空辉夜姬/奶龙（奶蛙）/维维（张维为 VV）/瑞了么套组切换、`pickMany` 批量去重/严格关键词 |
| `test/activity.test.js` | 六档预设参数（极低 1h/6h/24h=1/4/12，低档为极低 2 倍）、三重滚动上限 `isChimeCapped` 同时生效/文案格式化、`/频率` 参数别名解析、活跃度覆盖全局 chime 配置、旧五档迁移 |
| `test/persona.test.js` | frontmatter/aliases/`default_stickers`/`avatar`/`style_mode` 解析、多预设发现（跳过 NOTICE）、按别名切换与持久化、`getById`/`resolvePreset` 只读解析不改全局、头像同步 `active-avatar.png`、热更新、内置哈基米与拟人人设 prompt 内容 |
| `test/news.test.js` | RSS 解析/清洗、热点与 AI 进展过滤、多源回退与缓存、关键词 AI 新闻检索（关键词 feed/相关度评分/多词优先/无匹配返回 null）、新闻提示词 |
| `test/weather.test.js` | Open-Meteo 预报解析/三天日期/缓存过期；区县级+全球城市拆分与 Nominatim 结构化查询；模糊匹配（姜堰→姜堰市不提示、→姜堰区提示、昆山→昆山市不提示、低置信度拒绝）；维基百科坐标联网兜底；必应摘要/空结果兜底；HTTP/超时错误；WMO/风向/日期格式化 |
| `test/galgame-brands.test.js` | Galgame 制作社本地识别：夜羊社/やひつじしゃ/夜のひつじ/Yoru no Hitsuji 等中/日/英/误读映射、柚子社/八月社/戯画/型月/Key/まどそふと/紫社/海豹社/卷心菜社/猫猫社等别名、修饰词与作品上下文剥离、拉丁普通词（palette/august/key/keyboard）不误判 |
| `test/wallpaper.test.js` | PNG/JPEG/GIF/WebP 文件头尺寸解析；中文标签→Wallhaven 英文 tag 映射/未收录跳过；萌娘百科（API 摘要/HTML 信息框外文名与本名）优先 + 维基百科 langlinks 译名、ō→ou 罗马字转写、短名查询/组合过严回退纯译名、24h 缓存、英文译名补充百度变体与按变体标题过滤；萌娘百科/维基百科精确条目缺失时 `list=search` 模糊候选补全（祥子→丰川祥子、露比→星野露比）与不匹配候选拒绝；萌娘百科/维基百科消歧义交叉校验（原神 哥伦比亚→哥伦比娅/Columbina，无上下文保留 Colombia）；Pixiv 画师名识别与筛选（鬼针草 猫娘→画师鬼针草 SFW 猫耳作品、R-18 过滤、画师旧图复用不回退植物图；日文假名画师 せんちゃ 通过 Pixiv 公开搜索精确匹配并优先返回画师作品；英文多词画师 Mika Pikazo 匹配；猫娘上下文别名）；二次元角色 Wallhaven 无结果时优先 Pixiv 标签搜索再回退百度；泛二次元萌宅映射（二次元/动漫壁纸/萌宅系列），显式 IP 与具体标签保留精确检索，混入少年漫候选被过滤；日系 Galgame 制作社查询（夜羊社/やひつじしゃ/八月社）优先 Pixiv 日文品牌标签且不误搜 Wallhaven/百度/画师；未收录日文词通过百科提取日文原生名并走 Pixiv；findImages 批量 1~10 张去重/上限/空结果；1080P 优先与 720P 回退；百度图片宽松 JSON 修复、元数据预筛与标题相关性过滤；必应回退与低分辨率跳过；history.json 持久化与重复图避开/已成功旧图优先复用；无结果/HTTP 错误 |
| `test/earthquake.test.js` | USGS 事件规范化与 24 小时过滤；震级统计/TOP5/海啸计数；数据 2 分钟缓存与刷新；摘要文本北京时间格式；1200×760 PNG 绘制（PNG 签名/尺寸/体积）与空数据 SVG；Natural Earth 陆地轮廓路径；USGS 接口错误 |
| `test/memory-analyzer.test.js` | 增量游标、按会话更新摘要与经验、纯文本兜底、失败保留旧摘要、关闭自我改进；群聊学习 speechStyle（保留旧画像/限制长度）、私聊不学习 speechStyle |
| `test/gpu-scheduler.test.js` | `parseNvidiaSmiOutput`/`createGpuProbe` 本地+SSH探测；3 节点并发上限 3、每卡同时间 1 个任务、空闲优先/无空闲回退/`requireIdle` 等待、`GPU_BUSY` 自动重新排队、探测失败跳过、停止拒绝排队 |
| `test/opencode-client.test.js` | URL 解析（含 Azure `?api-version` 查询串）、请求体、请求头适配（OpenAI Bearer/Azure `api-key` 原始 Key/自定义附加头与会话头）、多模态 content 数组（text + image_url + 非法块忽略）序列化、函数工具 tools/tool_choice/tool_calls 消息透传与解析、401/404/429/500/网络/超时/取消、listModels |
| `test/vision.test.js` | `VisionService` 下载/压缩/按哈希去重/跳过失败附件/image_url base64 生成/禁用；`SessionStore` 持久化图片引用并过滤非法或重复路径；`Brain` 缓存群友非触发消息图片并在后续 @ 提问/引用图片时以多模态消息送入模型（含 `OPENCODE_VISION_MODEL`）；`VISION_MAX_CONTEXT_IMAGES` 只保留最新 N 张预算；`VISION_ENABLED=false` 不下载不附图；模型 400 拒绝图片时自动回退纯文本并说明图片未传给模型 |
| `test/image-draw.test.js` | 兼容 `/画图` 主题解析（横竖方图/seed/前缀）/NSFW 检测/尺寸计算；萌娘百科角色信息框解析与特征→Danbooru 标签（渐变发色/异色瞳/萌点/外文名）；CharacterLookup 模拟联网（芙宁娜/雷姆消歧义/原神作品条目排除/猫娘无候选/缓存）；易错角色校正（saber→Fate 1girl、hanser/泠鸢yousa→B站 VirtuaReal）与多角色合并（3girls/多角色标签/无 solo/文案）；提示词确定性构建 + LLM JSON 解析/回退/颜色冲突、人数与 NSFW 过滤；自然语言画图解析与 Brain 分流；错误脱敏（带机主路径/用户名/openid 的异常不出现在 QQ 提示且引导联系主人）；ImageDrawService 校验/未就绪/冷却/队列上限/后台串行 worker/横竖图/seed/LLM 失败回退/结果文案；多 GPU 并行（3 卡最多 3 并发、每卡同时 1 个）与远端 SSH 命令（flock/超时/路径展开/base64 结果落盘/GPU_BUSY 识别）；VoiceService 使用调度器 voice 槽位；Brain `/画图` 回执/pendingImage/错误/菜单/`/status` |
| `test/provider-switch.test.js` | 服务商预设与 `buildProviderEnv`/`parseExtraHeadersText`；`.env` 更新保留注释/CRLF/重复键/特殊字符转义与解析往返；`testLlmFeasibility` 请求头/请求体/空响应拒绝；`switchLlmProviderConfig` 成功写入、401 失败字节级回滚、原本无 `.env` 回滚删除；`switch-my-dafeiyu-api.mjs` 端到端（本地 mock OpenAI 兼容服务：成功切换、隐藏 Key、失败自动回滚且输出不含 Key） |
| `test/bot-restart.test.js` | 机器人进程识别（相对/绝对 `src/index.js`、node 限定、排除自身/无关进程、绝对路径精确匹配优先）；`bot-status.json` 写入/读取/按 PID 清理且不含敏感字段；`waitForBotReady` 同 PID ready 状态、READY 日志兼容、提前退出带日志摘要；`restartBot` 检测旧进程→结束→启动→等待及失败清理新进程/保留回滚信息（`stage/wasRunning/previousPids/pid`） |
| `test/websearch.test.js` | 搜索/联网关键词识别、自然语言找图解析（关键词/数量/别名/防误触）、自然语言画图解析（画一张/画个/别名/防误触，image-draw 用例覆盖）、OpenCode 托管搜索映射与缓存、404 回退 Bing RSS、RSS 解析去重、托管不可用状态记忆、空查询/网络错误 |
| `test/emoji-learning.test.js` | QQ 小黄脸标签解析/渲染（base64 ext 名称、常见 ID 兜底）、Unicode emoji 提取（肤色/ZWJ/国旗/键帽）、按群与成员累计统计、上限裁剪、规范化容错与 `/status` 摘要 |
| `test/qq-event.test.js` | SDK 事件字段映射、@ 判定、附件、机器人标记、不支持类型、当前与引用消息图片附件提取（含仅引用图片）与引用文本图片标记 |
| `test/qq-send.test.js` | 文本分片发送、被动降级、限制、截断标记；表情包被动/降级/限额发送；`sendReplyStickers` 逐张原图批量发送、间隔、失败继续与无主动权限提前停止；`sendReplyVoice` 语音被动/限额/降级/失败 |
| `test/voice.test.js` | B 站时长解析/标题清理/候选排序（过滤伴奏翻唱切片等）/裁剪起点/缓存键；WBI 指纹 Cookie 与签名搜索；VoiceService 搜索→下载→换声→SILK 缓存完整流程、重复命中缓存、首个候选失败切换下一个、无结果/环境缺失/换声失败错误码；`/唱歌全曲` full 模式整首不裁剪（prepareAudio start=0/window=0、worker job.full=true）、片段/全曲缓存键独立、全曲再次点歌命中缓存 |
| `test/voice-profiles.test.js` | 音色目录扫描（feiyu/hanser/自定义、忽略空目录、含 `config.json` 的 yousa/自定义 So-VITS 目录识别与 `kmeans*.pt` 聚类文件、别名匹配、yousa 默认参数与 voice.json `sovits` 覆盖越界限制、缓存键含音色/后端/参数指纹）、默认 hanser/缺省回退 feiyu、全局音色切换持久化与恢复默认、同音色复用 worker/切换音色杀旧 worker、按音色分别缓存与传参、So-VITS `buildWorkerArgs` 参数/环境缺失校验（yousa.pth/config/kmeans/运行时目录） |
| `test/voice-search.test.js` | B 站热门版本识别（雨爱司风版/司凤版/无空格/同音错字→热门原版、伴奏/非音乐分区过滤、普通点歌仍优先原曲、UP 主名纳入匹配、超时空辉夜姬无音乐分区候选）；网易云排序（过滤 VIP/伴奏、保留 API 相关度、版本命中）；`searchNetEase` 请求解析；`sing` B 站优先/非音乐视频回退网易云并落盘/缓存/网易云实际歌名与来源 |
| `test/brain-voice.test.js` | `/音色` 指令解析/列表/群内切换（普通群友也可切换、群覆盖、跟随全局）/私聊改全局默认/恢复默认/未知音色；`/唱歌`、`/唱歌全曲` 按本群覆盖或全局音色传参及文案；网易云兜底回复展示实际歌名与来源；`/status` 显示当前音色；VOICE_ENABLED=false 提示 |
| `test/tts.test.js` | 肥鱼娘/大肥鱼声线别名解析、朗读文本清洗（去 Markdown/链接/代码/表情标记）、可朗读判断；`TtsService` 合成/缓存命中/全局声线持久化/远端 SSH 启动参数（$HOME 展开、`--dafeiyu-refs-dir`、风格参数）；`/切换声线 肥鱼娘`、`/切换声线 大肥鱼`、`/音色` 列表、`/音色 大肥鱼` 仍翻唱 feiyu 的消歧回归、普通群友可切换群覆盖、`/reset` 保留 ttsVoiceId、`/说话` 成功与失败脱敏；普通回复按概率混合 `pendingVoice`、冷却、概率 0 关闭；`schedulePendingVoiceDelivery` 后台补发成功/失败只记日志 |
| `test/brain.test.js` | 私聊/群聊/别名/@、chime random/llm、冷却/上限/最短长度、`/频率` 六档（含新增极低档）与自动接话联动、`/菜单`、`/贴吧笑话`、`/今日新闻`、`/今日核爆 [关键词]`、`/天气`（城市查询/别名/用法/找不到/接口失败/群聊可用）、`/图图`（关键词/批量N张1~10/别名/用法/未找到/失败容错）、`/唱歌`（无歌名用法/成功返回文本+voice/缓存提示/功能关闭/找不到/未就绪/超时/其他错误/不进会话）/别名 `/点歌`、`/唱歌全曲`（解析含无空格与别名、用法、full=true 调用与完整版文案/时长、`/唱歌 全曲` 等价、片段仍保持 full=false、菜单与状态）、`/地震速报`（摘要/图片/别名/失败容错）、`/修改人设`（哈基米/默认/权限/持久化/默认表情包与本地头像联动，按群切换到拟人/跟随全局/其他群与私聊隔离/风格画像注入）、自然语言找图分流到 `/图图`、联网搜索关键词检测/工具循环/上限收尾/DSML 清理、`/表情N张` 批量原图数组/数量上限/关键词严格匹配、`/瑞了么` 随机/别名/批量原图、`[NO_REPLY]`、摘要、指令、归档、`/learn`、`/表情`（含哈基米/大肥鱼/电棍/超时空辉夜姬/奶龙/维维/瑞了么套组）与 `[表情:关键词]` 挑图、错误提示限频、CLI、并发串行 |

后续如果平台字段或 SDK 行为变化，优先补对应离线用例，再用 `npm run doctor -- --online` 与真实机器人冒烟。
