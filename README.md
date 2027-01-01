# MyBigFeiyu · 大肥鱼 QQ 机器人 🐋

一只住在 QQ 里的「大肥鱼」：**QQ 官方 Bot API + OpenAI 兼容模型 API（默认 OpenCode，可切 OpenAI 等，自备 Key）+ 大肥鱼人设**。

- ✅ 只走 **QQ 官方开放平台**接口（`@tencent-connect/qqbot-nodejs` 官方 SDK），**不登录个人 QQ、不使用 NapCat / SnowLuma 等非官方协议端**
- ✅ 模型走**任意 OpenAI 兼容接口**（默认 OpenCode，支持 OpenAI、OpenRouter、DeepSeek、Gemini、Azure OpenAI 等预设及自定义网关；`npm run switch-my-dafeiyu-api` 交互切换、自动适配请求头、自动重启机器人并等待网关 READY，测试失败自动回滚），API Key 与 QQ 凭证都只放在本机 `.env`
- ✅ **多模态图片理解**：支持读取群友/私聊当前消息图片、引用/回复消息图片，以及最近群聊上下文里群友发过的图片（本地压缩缓存，按 `image_url` 图片块送入视觉模型）
- ✅ 自带改编自 MIT 开源人设的「大肥鱼」人格、分场景的会话记忆与自动摘要
- ✅ 支持群聊被 @ / 叫名字回复；可选 **不 @ 自动接话**（random 概率 / llm 先判断再插话）
- ✅ 零额外中间件：不需要 AstrBot、不需要 DeepSeek Harness，只要 Node.js ≥ 20

> ⚠️ 本仓库**不是** DeepSeek / 腾讯官方项目。「大肥鱼」是 DeepSeek 蓝鲸 Logo 的社区二创形象，与腾讯、深度求索无关。
> 引用与致谢见 [CREDITS.md](CREDITS.md)。

---

## 特性一览

| 能力 | 说明 |
|---|---|
| QQ 官方通道 | WebSocket（默认，本机即可无需公网）或 Webhook；SDK 负责 access_token、心跳、断线重连、事件去重 |
| 模型 | OpenCode Zen / Go / Console inference、OpenAI 官方或任意 OpenAI 兼容 `/chat/completions` 网关；默认 `deepseek-v4.1-flash`，可改任意模型。`npm run switch-my-dafeiyu-api` 交互选择服务商（内置 OpenAI/OpenCode/OpenRouter/DeepSeek/Gemini/通义/智谱/Azure/自定义等预设），自动适配认证请求头与附加头（如 OpenAI Bearer、Azure `api-key`、OpenRouter 归属头），输入 Key 后真实调用一次测试，测试通过自动重启机器人并等待 QQ 网关 READY；API 测试或重启失败都会自动回滚原 `.env` 并恢复原配置机器人 |
| 多模态图片理解 | 群友/私聊消息里的图片（当前消息、引用/回复消息、最近群聊上下文里群友发过的图片）会从 QQ 官方入站附件 URL 下载，用 `sharp` 压缩缓存到 gitignored `data/media/images/`（按 SHA-256 去重，默认最多同时读取最近 4 张上下文图片，7 天/300 张自动清理），再以 OpenAI 兼容的 `content: [{type:'text'},{type:'image_url'}]` 图片块送给模型；可直接问「这张图是什么」「刚才群友发的图里有什么」。主模型不支持图片输入时会自动回退纯文本重试（提示词说明本轮图片未传给模型），也可用 `OPENCODE_VISION_MODEL` 单独指定视觉模型；`VISION_ENABLED=false` 可完全关闭（只保留 `[图片]` 文字标记） |
| 多 GPU 调度（本地 + 两台 SSH 服务器） | 简单 GPU 调度器：本地 RTX 4070 Ti + 服务器 `1110-1-tzr`（V100 32GB）+ `1110-2-tzr`（RTX 3090 24GB）最多 3 张卡；**每张卡同一时间只执行 1 个大肥鱼任务（最多同时 3 个）**；每次调度用 `nvidia-smi` 探测三张卡空闲状态/剩余显存，**优先调度空闲卡**，无空闲卡时按空闲显存/利用率回退（`GPU_REQUIRE_IDLE=true` 可强制只等空闲卡）；`/画图` 后台队列可跨 3 张卡并行/排队，远端通过 SSH 执行（`flock` 防同卡并发、base64 回传 PNG、长超时/自动重试/失败自动重新排队），`/唱歌` 占本地卡槽位避免与本地画图冲突；`npm run gpu:status` 查看实时状态，`npm run setup:gpu` 初始化远端 Python 环境/权重；`GPU_SCHEDULER_ENABLED=false` 可退回单机串行 |
| 本地开源二次元画图（`/画图`） | **联网检索真实动漫角色**（复用 `/图图` 的萌娘百科/维基百科证据查询 + 萌娘百科角色信息框发色/瞳色/萌点/外文名/所属作品；消歧义如「雷姆」自动查角色条目；支持空格分隔多角色合并并正确生成 `2girls/3girls` 等人数标签；内置常见易错别名校正：`saber`→Fate 的阿尔托莉雅·潘德拉贡、`泠鸢yousa`/`冷鸟` 与 `hanser`/`憨色`→B站 VirtuaReal，避免把 `saber` 判成男性或漏掉 B 站角色；排除作品本体条目），把角色特征、主题、画风整理成 Danbooru 标签（可让当前 LLM 协助，失败自动回退本地确定性提示词），再用开源 **NoobAI-XL V-Pred 1.0**（SDXL 动漫权重，diffusers 本地推理，仅个人非商业）后台排队渲染并输出 PNG 通过 QQ 媒体消息发送。允许长时间后台渲染（默认超时 30 分钟，串行队列/冷却/上限），支持 `横图/方图/竖图` 与 `--seed N`，也支持直接说「画一张…」「帮我画…」自动走同一后台队列；`IMAGE_GPU_MODE=auto` 根据空闲显存自动切换常驻/model offload/sequential 省显存慢速模式，全年龄向（拒绝 NSFW，负面词固定去 NSFW/低质）；权重约 6.5GB 存 gitignored 目录不随 Git 提交 |
| 人设 | 默认 `bot/persona/dafeiyu.md` 蓝色大肥鱼「鱼鱼」；内置可选 `bot/persona/hachimi.md`「哈基米（Gemini 拟人态 · 紫猫猫娘）」与 `bot/persona/niren.md`「拟人（群友口吻）」等，`bot/persona/` 下新增 `*.md` 会自动成为可切换人设；`/修改人设`（别名 `/切换人设`）支持**按群分别切换**：私聊切换全局默认并同步默认表情包/本地头像，群内切换只写入本群会话的 `personaId`（`/切换人设 跟随全局` 清除本群覆盖）；「拟人」模式按每个群每小时学习的群友说话风格画像（`speechStyle`）模仿本群口吻，不串群；系统提示会锁定当前人设并保留人设间隔离，不清空记忆 |
| 头像与角色素材 | `bot/assets/avatar.png`（640×640 可爱大肥鱼头像）；`bot/assets/personas/hachimi/avatar.png`（640×640 哈基米紫猫猫娘头像）；`bot/assets/big-blue-fish/` 常服/冬装立绘、图标、预览图、动作清单；**社区现成开源 Blender 3D 模型** `bot/assets/big-blue-fish/3d/LittleWhale_V39.blend`（AconHol/little-whale-3d V39：1,706 个可编辑网格、约 114 万面、159 根骨骼、24 个 NPR 材质、16 条动作、女仆装+冬装双季节换装；需 **Blender 5.2 LTS**，约 79.4MB 已 gitignore，运行 `node scripts/fetch-little-whale-3d.mjs` 下载校验；**CC BY-NC-SA 4.0 仅限非商业**，详见 [`bot/assets/big-blue-fish/3d/README.md`](bot/assets/big-blue-fish/3d/README.md)）；完整 440 段 WebM 动作约 943MB，按需用脚本下载 |
| 大肥鱼表情包 | 本地收集 **322 张**大肥鱼 GIF 表情（286 张单人 + 36 张与 GPT娘双人，约 388MB，由 `node scripts/fetch-nekowhale-stickers.mjs` 下载，不随 Git 提交）；带情绪/标签/场景知识库，模型回复时可自动配一张合适的表情包（通过 QQ 官方富媒体图片消息发送） |
| 电棍表情包 | 本地收集 **33 张**主播「电棍」（Otto / 稳健棍 / 吉吉国王）表情包（6 张 GIF 动图 + 27 张梗图，约 4.9MB，媒体本地保存不随 Git 提交）；`/表情 电棍 [关键词]`、`/表情 Otto [关键词]` 或标记里明确写 `[表情:电棍 关键词]` 时触发；普通聊天提到电棍或当前人设是哈基米时不会抢走默认套组 |
| 超时空辉夜姬表情包 | 本地收集 **617 张**电影《超时空辉夜姬》（超かぐや姫！）表情包（440 张 GIF 动图 + 157 张 JPG + 20 张 PNG，约 1.03GB，整理自 B 站公开表情包合集，媒体本地保存不随 Git 提交）；**已用视觉模型逐张重新分类主情绪与二级标签**（可爱、贴贴、生气、无语、哭、吃饭等），支持按标签检索；`/表情 超时空辉夜姬 [关键词]`、`/表情 辉夜姬 [关键词]` 或标记里明确写 `[表情:超时空辉夜姬 关键词]` 时触发；普通聊天提到该作不会抢走当前人设默认表情包 |
| 哈基米表情包 | 本地收集 **188 张** Gemini 拟人化紫猫猫娘「哈基米 / Gemini娘」表情包（166 张 240×240 透明动态 GIF + 22 张 Q 版静态 PNG，约 89MB；来自 `YuAiXi0914/gemini-catgirl-stickers` 与 `Pixel-fish-123/gemini-catgirl-stickers`，非商业同人素材，媒体本地保存不随 Git 提交）；带情绪/场景标签；`/修改人设 哈基米` 后成为默认表情包套组，也可用 `/表情 哈基米 [关键词]`、`/表情 Gemini [关键词]`、`/表情 猫娘 [关键词]` 直接指定 |
| 奶龙/奶蛙表情包 | 本地收集 **1494 张**「奶龙 / 奶蛙」表情包（327 张动态 GIF + 519 张 WebP + 496 张 JPG + 152 张 PNG，约 394MB；来自 `fisher-byte/NaiwaHub` 社区公开档案 1479 张与 `Nailong-Studio/NaiWa-Wallpaper` 去重后 15 张；角色版权归原权利人所有，仅限个人非商业本地使用，媒体本地保存不随 Git 提交）；带标题/描述/情绪/标签元数据；`/表情 奶龙 [关键词]`（别名 `乃龙` / `奶蛙` / `小奶龙` / `Naiwa` / `Nailong`）或 `[表情:奶龙 关键词]` 触发 |
| 维维（张维为 / VV）表情包 | 本地收集 **433 张**「维维 / 张维为（VV）」表情包（428 张 PNG + 3 张 JPG + 1 张 GIF + 1 张 WebP，约 32.7MB；来自 `ArtichoKaleyard/VVQuest` 433 张与 `HMSRenown/MemeMeow` 默认资源包 416 张，按 SHA-256 去重合并；每张配字/台词保留为标题、`text` 与标签；节目截图与二创版权归原权利人所有，仅限个人非商业本地使用，媒体本地保存不随 Git 提交）；`/表情 维维 [关键词]`（别名 `VV` / `维为` / `张维为` / `张维维`）或 `[表情:维维 关键词]` 触发 |
| 瑞了么（瑞幸联动）表情包 | 本地收集 **87 张**「瑞了么」大眼凝视/卖萌角色特写表情（JPG，高 720px，约 12.5MB，按出场顺序编号 `rlm-001`~`rlm-087`；逐帧提取自 B 站视频 [BV1TYycz1Eq3《瑞了吗？请你喝！大家一起瑞幸联动表情包合集！》](https://www.bilibili.com/video/BV1TYycz1Eq3/)，UP 主 可莉小朋友；视频简介标注 Sandrone 原图/变体灵感来自 X @SavedClickGI，标题灵感来自 `BV1Kz4y1V7VA`；角色/素材版权归米哈游、瑞幸咖啡、UP 主及原作者等权利人所有，仅限个人非商业本地使用，媒体保存在 `bot/assets/stickers/ruileme/media/` 不随 Git 提交）；新增 `/瑞了么 [N张] [关键词]` 指令（别名 `/瑞了吗`、`/瑞幸`、`/ruileme`），随机发一张或批量发原图，也可 `/表情 瑞了么 [关键词]`、`/表情N张 瑞了么`、`[表情:瑞了么 关键词]` 触发 |
| 记忆 | 每个私聊用户 / 每个群独立 JSON 会话；上下文超限自动让模型压缩为长期摘要；重启后保留 |
| 本地聊天归档 | 所有放行会话的入站消息与鱼鱼回复追加保存到 `data/chatlogs/chat-YYYY-MM-DD.jsonl`（北京时间按天分文件，不参与上下文裁剪） |
| 每小时记忆分析 | 后台定时读取上次分析后的新归档，按会话更新长期摘要、相处经验笔记，以及每个群独立的「群友说话风格画像」；启动时若距上次已满一小时会自动补跑 |
| 学习式自我改进 | 分析器从聊天里总结相处偏好（称呼/语气/长短/话题/雷区）写入经验笔记，并为每个群持续总结可模仿的群友集体口吻（句长、语气词、emoji、梗、接梗节奏）；之后对话作为软性参考注入；主人可用 `/learn` 手动教、`/lessons` 查看 |
| 联网搜索 / Think 搜索增强 | @ / 叫名字 / 私聊消息命中 **搜索 / 搜一下 / 联网 / 上网查 / 查一下 / 最新消息 / 实时 / 热搜** 等关键词时，切到工具调用式联网搜索回合：大模型先 Thinking 规划 → 调用 `web_search`（可换关键词多次，默认最多 4 次/4 轮）→ **程序真实联网检索**并把网页结果作为 `tool` 消息回传 → 模型整合、交叉核对并附 1~3 个来源链接后回复。搜索后端优先 OpenCode Console 托管搜索，不可用时自动回退 Bing RSS；无关键词消息仍走单次快速对话，自动接话不额外触发搜索；提示词把网页结果当不可信资料防提示注入 |
| 群友 emoji / 小黄脸学习记录 | **只学习记录、不自动发送**（原因：官方 QQ Bot API 群聊/单聊不支持「表情表态（贴表情）」，只有频道支持，机器人也收不到群帖表情事件/计数）。入站群消息里的 QQ 小黄脸 `<faceType=...>` 会转成可读 `[QQ小黄脸:名称]`；每组按全体+群友个人统计 Unicode emoji 与 QQ 小黄脸次数、带 emoji 消息数、高频项；`/status` 查看摘要，`/reset` 保留记录，不自动贴表情或自动追加 emoji |
| 群聊触发 | @ 必回；消息包含称呼（默认「大肥鱼 / 肥鱼」）必回；其余可配置 `QQ_GROUP_CHIME_MODE=random` 或 `llm` 自动接话 |
| 防刷屏 | 自动接话有概率、冷却时间、三重滚动上限（1 小时 / 6 小时 / 24 小时同时生效，任一达到上限就暂停自动接话）、最短长度、判断间隔；支持回复分片与长度上限 |
| 被动回复规则 | 自动跟踪每条消息最多 4 次被动回复；超限/过期自动降级为主动消息；群/私聊都安全 |
| 今日新闻 / 今日核爆 | `/今日新闻` 自动抓一条当天有点热度的新闻并用鱼鱼口吻分享；`/今日核爆 [关键词]` 抓一条 AI 进展新闻（可带关键词检索，如 `/今日核爆 OpenAI`、`/今日核爆 机器人`），用「新智元 / 核弹瘫坐」的夸张整活风格改写并附真实来源 |
| 天气查询 | `/天气 城市名`（也支持 `/weather`、`/查天气`）支持**全球城市与区县级**（如 `/天气 杭州西湖区`、`/天气 北京朝阳区`、`/天气 东京涩谷区`、`/天气 纽约曼哈顿`）：Open-Meteo 当前天气 + 今天/明天/后天三天预报（日期/星期、温度范围、降水概率），地名通过 Open-Meteo + OpenStreetMap Nominatim 结构化查询（`杭州西湖区 → 西湖区, 杭州`）；支持模糊匹配（`姜堰 → 姜堰市` 不提示，`姜堰 → 姜堰区`、`浦东 → 浦东新区`、`杭州西湖区 → 西湖区` 等会给小提示）；仍找不到城市时**立即联网搜索**（维基百科搜索坐标定位后继续查天气，或必应搜索结果摘要回复），带 10 分钟缓存 |
| 图图（高清壁纸搜索） | `/图图 关键词`（也支持 `/tutu`、`/找图`、`/壁纸`）联网搜索并推送一张**清晰壁纸图**：优先 **Wallhaven**（SFW；中文标签先映射为英文 tag，如 `星空→starry sky`、`赛博朋克→cyberpunk`、`猫娘→catgirl`、`原神→Genshin Impact`；未收录的中文角色/作品名会联网查 **萌娘百科（优先，二次元为主）** 与 **维基百科**，两站条目交叉校验后再取英文名/日文罗马字（带 24 小时缓存）；关键词里的中文词还会识别 **Pixiv 画师名**（通过必应中文网页搜索核实精确画师账号，如 `鬼针草`），命中后直接取该画师 SFW 高清作品并按关键词里的其它标签筛选（如 `鬼针草 猫娘` 找画师鬼针草笔下带猫耳/猫娘标签的作品，不再误回同名植物图）；支持 `/图图N张 关键词`（也支持 `/图图 N张 关键词`、`/找图N张`、`/壁纸N张`、`/tutuN张`，N=1~10）一次发送多张不同图片（循环检索并避开本次已选图，逐张原图发送）；遇到消歧义词会用关键词里的上下文（如 `原神 哥伦比亚`）定位到「哥伦比娅 / Columbina」再搜索，而不是误用国家 Colombia；译名用于 Wallhaven 搜索并补充百度/必应英文查询变体；仍查不到译名/无法定位才跳过 Wallhaven 避免标签错配）；无结果/下载失败回退**百度图片**（多次查询变体、多页、宽松 JSON 修复、按标题过滤不相关图）与**必应图片搜索**（strict + 无过滤多次回退）；清晰度优先 1080P+，找不到时接受 **720P 清晰图（≥1280×720）**，拒绝缩略图，≤15MB，按文件头解析真实分辨率后通过 QQ 官方富媒体接口发出；**每次检索成功都会保存图片与 `data/image-search/history.json` 检索记录，后续优先避开已发过的图（URL/SHA-256）防止重复**，候选耗尽时才优先复用历史中成功下载过的最久未用图；回复带来源页面链接。**模糊匹配强化**：萌娘百科/维基百科精确条目缺失时会用两站 `list=search` 搜索候选补全译名；日文假名/英文/中文画师名（如 `せんちゃ`、`Mika Pikazo`、`鬼针草`）会先经 Pixiv 公开作品搜索 + 资料页精确校验，确认画师后优先返回该画师 SFW 作品；二次元角色/作品在 Wallhaven 无结果时先走 Pixiv 公开标签搜索再回退百度/必应（如 `/图图 せんちゃ`、`/图图10张 せんちゃ` 会得到画师 せんちゃ 的 Pixiv 作品）；**萌宅取向**：`/图图 二次元`、`/图图 动漫壁纸`、`/图图 二次元高浓度`、`/图图 萌宅系列` 等泛二次元词默认优先 Wallhaven 原创萌系美少女/Vtuber/kawaii 等萌宅高浓度检索（Pixiv 用 美少女/萌系/kawaii 标签，百度/必应用 `二次元 萌系 美少女 插画`），并过滤混入的海贼王/火影/龙珠/死神/柯南等大众少年漫候选；明确点名 IP（如 `/图图 海贼王`、`/图图 二次元 海贼王`）或具体标签（如 `/图图 二次元 猫娘`、`/图图 二次元 coser`）时保留精确检索；**日系 Galgame 制作社/日文二次元识别**：夜羊社/やひつじしゃ→夜のひつじ、柚子社→ゆずソフト、八月社→オーガスト/AUGUST、戯画/戏画→戯画、型月→TYPE-MOON 等 30+ 制作社按日文正式品牌名/代表作优先 Pixiv 标签（再以中文/英文别名兜底百度/必应），百科解析同时提取日文原生名 |
| 翻唱语音（/唱歌、/唱歌全曲、/音色） | `/唱歌 <歌名> [歌手]`（别名 `/点歌`、`/翻唱`、`/sing`）翻唱约 45 秒副歌；`/唱歌全曲 <歌名> [歌手]`（别名 `/唱歌完整版`、`/唱歌整首`、`/singfull`，也支持 `/唱歌 全曲 歌名`、`/唱歌全曲歌名`）翻唱**整首完整版不截断**（实测《雨爱》全曲 4 分 22 秒约 32 秒生成，约 1.1MB SILK）。**音源识别（优先 B 站，其次网易云曲库）**：先按歌名/版本/UP 主在 B 站搜索并排序——普通点歌优先原曲高音质，点名版本（如 `/唱歌 雨爱司风版`、`/唱歌 雨爱 司凤版`、`大鲸鱼版`、`AI翻唱`，支持无空格/括号/“司风→司凤”同音错字）时放行并优先热门音乐分区版本（音乐综合/翻唱/MV/MAD 等；非音乐分区如游戏/reaction/杂谈降权重且不作为首选）；B 站没有可信音乐候选或全部失败时回退**网易云音乐公开搜索/匿名可播外链**（过滤 VIP/付费/伴奏/无关标签；只临时下载、不保存 Cookie/曲库）。之后：片段模式按约 20% 处截取/全曲模式保留整首 → **HTDemucs** 分离人声/伴奏 → 片段选人声能量最高副歌段/全曲用完整人声 → **RVC v2 / So-VITS-SVC 4.1** 换成当前唱歌音色（**默认 hanser 声线**；可 `/音色 yousa` 切到 **泠鸢yousa 声线**（So-VITS-SVC 4.1 第三方粉丝二创，默认 RMVPE 基频 + kmeans 聚类 0.3）、`/音色 大肥鱼` 切回 FeiyuVoice-RVC v2；hanser `f0_method=crepe` / `index_rate=0.1`，feiyu index 0.3，pitch 0、protect 0.33）→ 对齐音量混回伴奏 → 用 ffmpeg + `silk-wasm` 编码为 24kHz SILK，通过 QQ 官方语音消息发出；网易云兜底会回报实际歌名与来源（如 `/唱歌 超时空辉夜姬` → 星降る海）；缓存键含音色 id、后端（RVC/So-VITS）与推理参数指纹（`data/voice/cache/` 当前缓存版本 v2；调音/voice.json 改动自动使用新缓存），片段/全曲/不同音色各自独立，同曲同音色后续直接命中缓存秒发；hanser 声线默认用 `f0_method=crepe`、`index_rate=0.1` 改善低音区发闷/不稳（可在 `bot/assets/voice/models/hanser/voice.json` 微调），yousa 声线默认 `f0Predictor=rmvpe`、`clusterInferRatio=0.3`、`noiceScale=0.4`、`clipSeconds=20`（可在 `bot/assets/voice/models/yousa/voice.json` 的 `sovits` 字段微调）；`/音色`（`/切换音色`）查看/切换唱歌音色：私聊改全局默认（持久化到 `data/voice/state.json`），群里只写该群会话 `voiceId`，`/音色 跟随全局` 清除本群覆盖，`/音色 恢复默认` 还原默认；`models/<音色id>/` 下放 `.pth`（+可选 `.index`）会自动发现 RVC 音色，含 `config.json` 的目录按 So-VITS 声线识别（`.pth` + `config.json` + 可选 `kmeans*.pt`）。模型权重/源码/缓存均 gitignore，仅限个人非商业使用（hanser / yousa 声线均为第三方粉丝二创、未获本人或官方授权，仅本地自用；官方 DiffSinger 声库为 MIDI+歌词合成器，不能直接对任意歌曲音频换声；详见 [`bot/assets/voice/ATTRIBUTION.md`](bot/assets/voice/ATTRIBUTION.md)） |
| 说话语音（TTS：/说话、/切换声线） | 底模 **[Qwen3-TTS-12Hz-1.7B-Base](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base)**（Apache-2.0，ModelScope 镜像 `Qwen/Qwen3-TTS-12Hz-1.7B-Base`）做零样本声音克隆，内置两条说话声线：**「大肥鱼」**（`dafeiyu`，别名 `大肥鱼声线`/`大肥鱼说话`/`大肥鱼TTS`/`feiyu-tts`/`video-halo`；参考音提取/派生自视频 [BV1AFpB6TEaR](https://www.bilibili.com/video/BV1AFpB6TEaR/) 的分离人声，该视频 BGM 经比对为活跃黑江乐 [BV1hXbN6VEKV](https://www.bilibili.com/video/BV1hXbN6VEKV/) 使用 Synthesizer V 夢ノ結唱 HALO 翻唱的《朋友的酒》DJ 版；仅个人非商用，非 HALO 官方权重）与**「肥鱼娘」**（`feiyuniang`，别名 `鲸鱼娘`/`鲸鲸`/`jingjing`；参考音来自视频 [BV1Uh2wzXEVF](https://www.bilibili.com/video/BV1Uh2wzXEVF/) 对应的 **[mynya/jingjing-voice](https://github.com/mynya/jingjing-voice)**，作者 B站 **@萌音nya**，仅个人非商业署名使用；清晰/撒娇/温柔/吃醋/轻声 5 套参考音）。`/切换声线 大肥鱼`、`/切换声线 肥鱼娘` 查看/切换**说话声线**（`/音色 肥鱼娘`、`/音色 dafeiyu` 也可；`/音色 大肥鱼` 仍保留旧语义切换翻唱 feiyu）：私聊持久化全局默认（`data/tts/state.json`），群里只写本群会话 `ttsVoiceId`，`/切换声线 跟随全局` 清除本群覆盖；`/说话 <文本>`（别名 `/tts`、`/朗读`）合成语音经 QQ 官方语音消息发送。**普通聊天回复按概率混合语音**：正文照常先发文字，后台用 TTS 合成当前说话声线后补发一条语音（默认概率 15%、同会话冷却 60 秒、最多约 80 字；自动跳过代码块/链接/表格/表情包等不适合朗读的内容；`TTS_REPLY_ENABLED=false` 或 `TTS_REPLY_PROBABILITY=0` 关闭；失败只记日志不影响正文）。TTS 工作进程可跑在本地或远端 SSH 节点（默认 `TTS_REMOTE_HOSTS=1110-1-tzr,1110-2-tzr`，CPU 推理不占用 GPU 画图槽位；节点失败/冷却自动切换另一台），JSON 行协议 `scripts/tts/qwen_tts_worker.py`，缓存 `data/tts/cache/`（键含引擎/声线/风格/文本）。与 `/唱歌` 翻唱声线互相独立，不改变 hanser/yousa/feiyu 翻唱音色。模型权重约 4.5GB 不随 Git 分发，由 `npm run fetch:tts` / `npm run setup:tts` 下载/校验/部署；大肥鱼声线参考音不随 Git 分发，说明见 [`CREDITS.md`](CREDITS.md) 第 17 节 |
| 地震速报（/地震速报） | `/地震速报`（也支持 `/地震`、`/地震信息`、`/earthquake`、`/quake`）实时拉取 **USGS 过去 24 小时全球地震**数据，按北京时间统计总数、M2.5+/M4.5+/M6+ 次数、最大震级与 TOP5 地震（地点/震级/深度/时间）；使用 **sharp** 在本地绘制 `1200×760` 地震速报图（Natural Earth 世界陆地轮廓 + 震中分布气泡图 + 逐小时地震次数柱状图 + 统计面板）并推送图片与文字摘要；USGS 数据做 2 分钟缓存，绘图保存到 `data/earthquake/`（自动清理旧图，不随 Git 提交） |
| 指令 | `/id` `/help` `/菜单` `/ping` `/status` `/reset` `/learn` `/lessons` `/表情 [N张] [关键词]` `/瑞了么 [N张] [关键词]` `/贴吧笑话 [主题]` `/今日新闻` `/今日核爆 [关键词]` `/天气 [城市名]` `/图图 [关键词]` `/画图 [主题]` `/唱歌 [歌名]` `/唱歌全曲 [歌名]` `/音色 [音色名]`（`/切换声线 [声线名]`） `/说话 [文本]`（`/tts`、`/朗读`） `/地震速报` `/修改人设 [人设名]`（`/切换人设`） `/频率 [档位]` |
| 本地工具 | `npm run doctor`（体检 + `--online` 真连测试）；`npm run chat`（终端里直接和大肥鱼聊天，不需要 QQ 凭证）；`npm run setup:gpu` / `npm run gpu:status`（初始化/查看多 GPU 远端节点）；`npm run fetch:tts` / `npm run setup:tts`（下载 Qwen3-TTS 模型与肥鱼娘参考音 / 初始化 TTS 远端节点并同步大肥鱼参考音）；`npm run extract:dafeiyu-ref`（从视频分离人声提取大肥鱼原始参考片段）；`node scripts/fetch-nekowhale-stickers.mjs`（下载大肥鱼表情包） |
| 安全 | 私聊/群聊白名单（默认关闭陌生人）；日志密钥与本机用户目录脱敏；所有发到 QQ 的错误提示都不包含机主路径/用户名/openid/配置/Key，统一提示稍后再试或联系主人处理；`.env` / `data/` / `logs/` / 大体积素材全部 gitignore |

**文字 + 本地表情包 + 翻唱语音 + 说话 TTS**：普通消息仍以文字为主；表情包通过模型在回复末尾标记 `[表情:关键词]` 触发，程序从本地 **3174 张**表情（当前人设默认套组：大肥鱼 286 张单人 或 哈基米 188 张；另有瑞了么 87 张、维维/VV 433 张、奶龙/奶蛙 1494 张、GPT娘双人 36 张、电棍 33 张、超时空辉夜姬 617 张）里按套组/情绪/标签/语境挑一张，用 QQ 官方富媒体图片接口（`msg_type=7`）发出；`/唱歌 歌名` 由本地 VoiceService 离线换声生成一段大肥鱼翻唱（SILK 语音，同样走官方 `msg_type=7` 媒体上传）；`/说话 文本` 与普通聊天中按概率混合的说话语音（当前说话声线可用 `/切换声线 大肥鱼` 或 `/切换声线 肥鱼娘` 切换）由 Qwen3-TTS 零样本克隆生成 SILK 后同样走官方 `msg_type=7` 媒体上传（正文文字先发，语音后台补发，失败不影响正文）。视频、QQ 空间、戳一戳、自定义 QQ 表情等仍不在官方机器人能力内，模型不能凭空发语音/视频，人设会如实说明。

---

## 架构

```
QQ 用户（私聊 / 群聊）
   │
   ▼
QQ 官方开放平台（WebSocket / Webhook 事件）
   │  @tencent-connect/qqbot-nodejs 官方 SDK（token / 心跳 / 重连 / 去重）
   ▼
MyBigFeiyu（Node.js）
   ├─ 访问控制：/id、/help、/菜单 免鉴权；其余按白名单 / 主人
   ├─ 指令：/reset、/ping、/status、/learn、/lessons、/表情、/瑞了么、/贴吧笑话、/今日新闻、/今日核爆、/天气、/图图（含 /图图N张 1~10 张批量）、/唱歌、/唱歌全曲、/音色、/地震速报、/修改人设、/频率
   ├─ 触发：@ / 叫名字 / random 或 llm 自动接话（冷却 + 1 小时 / 6 小时 / 24 小时三重上限）
   ├─ 记忆：data/sessions/*.json；超过上限自动生成长期摘要
   ├─ 聊天归档：data/chatlogs/chat-YYYY-MM-DD.jsonl（所有放行会话入站 + 回复）
   ├─ 每小时分析：MemoryAnalyzer 定时读新归档 → 更新摘要 + 经验笔记（学习式自我改进）
   ├─ 表情包：StickerStore 扫描本地 3174 张套组目录 → 按当前人设默认套组/关键词/[表情:关键词] 检索（避开最近用过）；/表情N张、/瑞了么 批量挑选多张原图逐张发送
   ├─ 翻唱语音：VoiceService（B 站 WBI 搜索原曲 → /唱歌 45 秒副歌片段或 /唱歌全曲 整首不截断 → HTDemucs 分离 → RVC（feiyu/hanser）或 So-VITS-SVC 4.1（yousa）换声当前音色：默认 hanser，可切 yousa / 大肥鱼 → 混音 → SILK 编码）→ 按音色独立缓存 data/voice/cache/ → sendReplyVoice 以官方语音消息发送
   ├─ 人设：bot/persona/<当前人设>.md（默认 dafeiyu.md；/修改人设 同步默认表情套组与本地形象）+ 本轮运行信息 + 记忆摘要 + 经验笔记
   └─ 模型：OpenCode API（OpenAI 兼容 /chat/completions，自备 Key）
   │
   ▼
QQ 官方发送消息接口（文本被动回复优先，超限/过期降级主动消息；表情/图片/语音走媒体上传 + msg_type=7）
```

更细的模块与状态机见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

---

## 快速开始

> 环境要求：**Node.js ≥ 20**（推荐 22 / 24；Windows 10/11、Linux、macOS 均可）。

```powershell
# 1. 安装依赖（官方 QQ SDK + 地震速报绘图用的 sharp）
npm install

# 2. 复制环境变量模板并填写
Copy-Item .env.example .env        # bash / macOS: cp .env.example .env

# 2.5 下载本地大肥鱼表情包（322 张 GIF，约 388MB；不随 Git 提交，可断点续传）
node scripts/fetch-nekowhale-stickers.mjs
# 电棍（Otto）表情包 33 张：媒体文件需本地收集/备份到 bot/assets/stickers/otto/media/（不随 Git 提交）
# 超时空辉夜姬表情包 617 张：媒体文件需本地收集/备份到 bot/assets/stickers/kaguya/media/（不随 Git 提交）
# 哈基米/Gemini猫猫娘表情包 188 张：媒体文件需本地收集/备份到 bot/assets/stickers/hachimi/media/（不随 Git 提交）
# 奶龙/奶蛙表情包 1494 张：媒体文件需本地收集/备份到 bot/assets/stickers/nailong/media/（不随 Git 提交）
# 维维/张维为/VV表情包 433 张：媒体文件需本地收集/备份到 bot/assets/stickers/weiwei/media/（不随 Git 提交）
# 瑞了么/瑞幸联动表情包 87 张：已从 B站 BV1TYycz1Eq3 提取到 bot/assets/stickers/ruileme/media/（不随 Git 提交）

# 2.6（可选）准备 /唱歌 翻唱语音（RVC：feiyu/hanser；So-VITS-SVC 4.1：yousa）：需要 Python 3.10 + CUDA 显卡（推荐）+ ffmpeg
#     先确认 Python 已安装 CUDA 版 torch/torchaudio；脚本会创建 runtime/voice-venv，下载约 1.6GB 资源
#     （含 hanser 与泠鸢yousa 声线、RVC/So-VITS 基础模型），并把 So-VITS-SVC 4.1 源码/RMVPE 放到 gitignored 的 runtime/voice-sovits/
powershell -ExecutionPolicy Bypass -File scripts\setup-voice.ps1 -BasePython "python"
#     没有 NVIDIA 显卡/暂时不想用：在 .env 设 VOICE_ENABLED=false 即可（/唱歌 会提示未开启）
#     只想手动下载模型/基础模型/引擎：node scripts/fetch-voice-assets.mjs --base-model-dir runtime\voice-venv\Lib\site-packages\rvc_python\base_model

# 2.7（可选）准备 /画图 本地开源二次元绘图（NoobAI-XL V-Pred 1.0 + diffusers，约 6.5GB 权重）
#     需要 Python 3.10 + CUDA 显卡（推荐；已有 runtime/voice-venv 会自动复用）与足够磁盘空间
#     权重默认下载到 gitignored runtime/image-models/noobai-xl-vpred；空间不足可加 --model-dir D:\models\noobai-xl-vpred
#     并把 .env 的 IMAGE_MODEL_DIR 指到同一目录
powershell -ExecutionPolicy Bypass -File scripts\setup-image.ps1 -BasePython "python"
#     也可分开执行：node scripts/fetch-image-assets.mjs [--model-dir <目录>]    （全部校验 SHA-256，支持断点续传）
#     暂时不用画图：.env 设 IMAGE_ENABLED=false；显存紧张可设 IMAGE_GPU_MODE=sequential（后台慢速渲染）
#     多 GPU 调度（可选）：在 .env 填好 GPU_SERVER1_HOST / GPU_SERVER2_HOST（SSH 主机别名），
#     运行 node scripts/setup-gpu-nodes.mjs（安装远端 venv/diffusers 并下载 6.5GB 权重，可加 --skip-models/--node server1）
#     然后 node scripts/gpu-status.mjs 查看三张卡空闲状态；/画图 会自动优先分配到空闲卡

# 2.8（可选）准备说话语音 TTS（Qwen3-TTS-12Hz-1.7B-Base + 肥鱼娘/大肥鱼参考音）
#     肥鱼娘声线来自 B站 @萌音nya（mynya/jingjing-voice，仅非商业署名使用）；
#     大肥鱼声线参考音提取/派生自视频 BV1AFpB6TEaR（HALO 翻唱片段，仅个人非商用，非官方权重，详见 CREDITS 第 17 节）；
#     底模 Qwen3-TTS-12Hz-1.7B-Base（Apache-2.0）。
#     1) 下载本机肥鱼娘参考音（~几十 MB，gitignored 到 bot/assets/voice/models/feiyuniang/refs/，同时生成 NOTICE.md）：
node scripts/fetch-tts-assets.mjs --skip-model
#     1.1) 大肥鱼参考音（gitignored 到 bot/assets/voice/models/dafeiyu/refs/dafeiyu_ref.wav）：
#          需要先下载视频并 Demucs 分离出 vocals.wav，页面/文档说明了参考音派生步骤；
#          可先用 node scripts/extract-dafeiyu-ref.mjs --input <vocals.wav> 提取原始翻唱片段
#     2) 在远端 SSH 节点安装 tts-venv（复用已有 CUDA torch）并下载/校验约 4.5GB Qwen3-TTS 权重：
#        先在 .env 配置 TTS_REMOTE_HOSTS=1110-1-tzr,1110-2-tzr（也可留空本机跑，但需要 Python 3.10+ 与足够内存/磁盘）
node scripts/setup-tts-nodes.mjs
#     首次下载较慢可加 --skip-models 只装环境，之后单独跑 node scripts/fetch-tts-assets.mjs --skip-voice
#     默认说话声线可用 TTS_DEFAULT_VOICE 配置（feiyuniang / dafeiyu），运行时也可 /切换声线 大肥鱼 或 /切换声线 肥鱼娘
#     暂时不用说话语音：.env 设 TTS_ENABLED=false；只想关闭普通聊天混合语音：TTS_REPLY_ENABLED=false（/说话 仍可用）

# 3. 体检（先看缺什么；加 --online 会真实请求模型 API 与 QQ token 接口）
npm run doctor
npm run doctor -- --online

# 4. （可选）交互式切换模型服务商：选服务商 → 自动适配请求头 → 输入 Key（不回显）
#    → 写入 .env → 真实测试可行性 → 自动重启机器人并等待 QQ 网关 READY
#    测试或重启失败会自动回滚到切换前的配置（如 OpenCode）并重启原机器人
npm run switch-my-dafeiyu-api

# 5. 在终端里先体验大肥鱼人设（只需要模型 API 配置，不需要 QQ 凭证）
npm run chat

# 6. 启动 QQ 机器人
npm start
```

最少需要填的三项：

| 变量 | 从哪来 |
|---|---|
| `QQ_APP_ID` | [QQ 开放平台](https://q.qq.com/) → 创建机器人 → 开发设置 |
| `QQ_APP_SECRET` | 同上 |
| `OPENCODE_API_KEY` | [OpenCode Console](https://opencode.ai/console) 创建的 API Key |

`OPENCODE_BASE_URL` 默认 `https://opencode.ai/zen/v1`（OpenCode Zen）。**Go 套餐**填 `https://opencode.ai/inference/go/openai/v1`；Console 新推理端点可试 `https://opencode.ai/inference/openai/v1`。`OPENCODE_MODEL` 填原始模型 ID（如 `deepseek-v4.1-flash`，不要带 `opencode-go/` 前缀），以你的控制台/模型列表为准（`npm run doctor -- --models` 可列出）。

要改用 **OpenAI 或其他服务商**：直接运行 `npm run switch-my-dafeiyu-api`，按菜单选择服务商（如 `OpenAI 官方` 或 `自定义 OpenAI 兼容网关`）、确认 Base URL/模型名、输入 API Key（终端不回显）。脚本会按服务商自动写入 `OPENCODE_PROVIDER`、认证头/方案（如 OpenAI `Authorization: Bearer`，Azure `api-key` 原始 Key）、附加头和会话头到 `.env`，并真实请求一次验证可行性；通过后**自动结束旧机器人进程、后台重启并等待新进程 QQ 网关 READY**，新配置立即生效。**API 测试或机器人重启失败都会自动恢复切换前的 `.env`；若旧机器人原本在运行，还会用原配置重新启动**。只想改配置不想重启可加 `--no-restart`。兼容旧配置，变量名沿用 `OPENCODE_*` 前缀（`OPENCODE_API_KEY` 即当前服务商的 Key）。

### 首次接入 QQ（白名单是默认关闭的，需要按 `/id` 配置）

1. 在手机 QQ 上打开机器人私聊，发送 `/id`（`/id` 与 `/help` 不受白名单限制），机器人会返回你的 `openid`。
2. 把返回的 id 填进 `.env` 的 `OWNER_OPENID`（认主人）和 `QQ_C2C_ALLOWLIST`（放行私聊），重启 `npm start`。
3. 群里使用：把机器人拉进你的群（个人主体只能拉进自己当群主/管理员的群），在群里 **@ 机器人发送 `/id`** 拿到群 `group_openid`，填进 `QQ_GROUP_ALLOWLIST`，重启。
4. 想要不 @ 自动接话：群主在手机 QQ 群设置 → 群机器人 → 管理里开启「**获取群内全部消息**」（以及可选的「机器人主动在群内发言」），然后设置 `QQ_GROUP_CHIME_MODE=random` 或 `llm`。

详细的平台操作、配额与排查见 [docs/QQ官方机器人配置.md](docs/QQ官方机器人配置.md)；
模型/接口地址问题见 [docs/OpenCode配置.md](docs/OpenCode配置.md)。

---

## 配置速查（完整说明见 `.env.example`）

| 变量 | 默认 | 说明 |
|---|---|---|
| `QQ_APP_ID` / `QQ_APP_SECRET` | 空 | QQ 官方机器人凭证（**必填**） |
| `QQ_TRANSPORT` | `websocket` | `websocket`（推荐本机）或 `webhook` |
| `OPENCODE_PROVIDER` | `opencode` | 服务商预设 ID：`opencode` / `openai` / `openrouter` / `deepseek` / `gemini` / `dashscope` / `moonshot` / `zhipu` / `siliconflow` / `groq` / `together` / `fireworks` / `xai` / `mistral` / `azure-openai` / `custom`；可用 `npm run switch-my-dafeiyu-api` 自动填写 |
| `OPENCODE_API_KEY` | 空 | 当前服务商的 API Key（**必填**；OpenCode / OpenAI 等对应各自 Key） |
| `OPENCODE_BASE_URL` | `https://opencode.ai/zen/v1` | 当前服务商 OpenAI 兼容 base URL；程序自动补 `/chat/completions`（保留 `?api-version=` 等查询串，适用于 Azure） |
| `OPENCODE_MODEL` | `deepseek-v4.1-flash` | 主对话模型（切换预设且未填时使用预设默认模型） |
| `OPENCODE_AUTH_HEADER` / `OPENCODE_AUTH_SCHEME` / `OPENCODE_EXTRA_HEADERS` / `OPENCODE_SESSION_HEADER` | 按服务商自动 | 请求头适配：认证请求头+方案（OpenAI `Authorization: Bearer`；Azure `api-key` 原始 Key）、附加头 JSON（OpenRouter 归属头等）、会话标识头（仅 OpenCode `x-opencode-session`）。通常留空由 `OPENCODE_PROVIDER` 预设自动决定；`npm run switch-my-dafeiyu-api` 会自动写入显式值 |
| `OPENCODE_JUDGE_MODEL` / `OPENCODE_SUMMARY_MODEL` | 空 | 自动接话判断 / 记忆摘要用的模型，留空用主模型（切换服务商/地址/主模型时脚本会清空，避免沿用旧模型名） |
| `VISION_ENABLED` / `OPENCODE_VISION_MODEL` | `true` / 空 | 是否下载并按 `image_url` 图片块读取群友上下文图片；视觉模型留空使用主模型，主模型不支持图片时可指定支持视觉的模型（别名 `VISION_MODEL`） |
| `VISION_MAX_CONTEXT_IMAGES` / `VISION_MAX_IMAGE_BYTES` / `VISION_MAX_DIMENSION` | `4` / `10485760` / `1280` | 每次请求最多附带最近 N 张上下文图片、单张下载大小上限（字节）、压缩后最长边（像素）；0 张等于关闭附图 |
| `VISION_DOWNLOAD_TIMEOUT_MS` / `VISION_CACHE_MAX_AGE_DAYS` / `VISION_CACHE_MAX_FILES` | `15000` / `7` / `300` | 图片下载超时（毫秒）、本地缓存保留天数与最多文件数（缓存目录 `DATA_DIR/media/images`，不随 Git 提交） |
| `IMAGE_ENABLED` / `IMAGE_MODEL_PRESET` / `IMAGE_MODEL_DIR` / `IMAGE_PYTHON` | `true` / `noobai-xl-vpred` / 空 / 空 | `/画图` 开关、模型预设（默认 NoobAI-XL V-Pred 1.0，备选 animagine-xl-4.0）、本地权重目录（默认 `runtime/image-models/<preset>`，约 6.5GB，不随 Git 提交）、绘图 Python 环境（默认 `runtime/image-venv`，缺失时自动探测已有 `runtime/voice-venv`） |
| `IMAGE_WIDTH` / `IMAGE_HEIGHT` / `IMAGE_STEPS` / `IMAGE_CFG_SCALE` / `IMAGE_SEED` | `832` / `1216` / `30` / `4.5` / `-1` | 默认竖图分辨率、采样步数、CFG；seed=-1 随机；指令可加 `横图/方图/竖图` 与 `--seed N` |
| `IMAGE_TIMEOUT_MS` / `IMAGE_GPU_MODE` / `IMAGE_LLM_PROMPT` | `1800000` / `auto` / `true` | 单次后台渲染最长等待（默认 30 分钟）、GPU 模式（`auto`/`resident`/`offload`/`sequential`/`cpu`）、是否用当前 LLM 协助整理 Danbooru 标签（失败自动回退本地规则） |
| `IMAGE_MAX_QUEUE` / `IMAGE_COOLDOWN_SEC` / `IMAGE_KEEP_DAYS` / `IMAGE_KEEP_FILES` | `8` / `15` / `7` / `200` | 同时排队/渲染任务上限、同一发送者冷却秒数、生成图 `data/image-gen/` 保留天数/最多张数 |
| `GPU_SCHEDULER_ENABLED` / `GPU_LOCAL_ENABLED` / `GPU_LOCAL_LABEL` | `true` / `true` / `本地 GPU` | 是否启用多 GPU 调度器、是否把本地卡纳入调度池及其显示名；本地卡同时可执行 `/画图` 与 `/唱歌`，远端卡默认只执行 `/画图` |
| `GPU_SERVER1_HOST` / `GPU_SERVER2_HOST` | 空 | 两台 SSH 服务器的主机别名或 `user@host`（如 `1110-1-tzr` / `1110-2-tzr`）；留空不启用该节点。对应还支持 `GPU_SERVERn_LABEL/PORT/ENABLED/PYTHON/WORKER_SCRIPT/MODEL_DIR`，默认远端目录 `~/mybigfeiyu-gpu`（`GPU_REMOTE_DIR`） |
| `GPU_IDLE_UTIL_PCT` / `GPU_REQUIRE_IDLE` | `15` / `false` | GPU 利用率 ≤ 该百分比且剩余显存足够才视为“空闲”；默认优先空闲卡、无空闲卡时回退到空闲显存更充足/利用率更低的节点，设 `true` 则只在空闲卡上调度（全忙时等待） |
| `GPU_PROBE_INTERVAL_MS` / `GPU_PROBE_CACHE_MS` / `GPU_PROBE_TIMEOUT_MS` | `5000` / `2000` / `8000` | 等待调度时的重新探测间隔、探测缓存时间、`nvidia-smi`/SSH 探测超时（毫秒） |
| `GPU_IMAGE_MIN_FREE_MB` / `GPU_VOICE_MIN_FREE_MB` | `2500` / `3000` | 调度画图/唱歌到某张卡前要求的最低剩余显存（MiB）；`/唱歌` 的 RVC+HTDemucs 在本地约需 1.3GB 以上额外显存，低于阈值会排队等待；若换声失败会自动重启 worker 重试一次，仍失败则回退无索引模式并给出真实错误 |
| `WEB_SEARCH_ENABLED` / `WEB_SEARCH_ENDPOINT` / `WEB_SEARCH_API_KEY` | `true` / `https://opencode.ai/console/api/websearch` / 空 | 联网搜索增强开关、OpenCode 托管搜索地址、独立搜索 Key（留空且服务商为 OpenCode 时沿用 `OPENCODE_API_KEY`，其它服务商自动跳过托管搜索直接回退 Bing RSS）；托管搜索不可用时自动回退 Bing RSS |
| `WEB_SEARCH_MAX_CALLS` / `WEB_SEARCH_MAX_ROUNDS` / `WEB_SEARCH_MAX_RESULTS` | `4` / `4` / `5` | 单条消息最多搜索次数、模型工具往返轮数、每次返回给模型的网页结果条数 |
| `WEB_SEARCH_TIMEOUT_MS` / `WEB_SEARCH_SNIPPET_CHARS` / `WEB_SEARCH_MAX_TOKENS` / `WEB_SEARCH_LLM_TIMEOUT_MS` / `WEB_SEARCH_CACHE_TTL_MS` | `15000` / `800` / `4096` / `90000` / `300000` | 单次搜索超时、每条结果摘要上限、搜索回合模型输出 token 上限、搜索回合单次模型超时、结果内存缓存毫秒 |
| `OWNER_OPENID` | 空 | 主人 openid，可多个（逗号分隔）；群里的 member_openid 与私聊 user_openid 可能不同，可都填 |
| `QQ_C2C_MODE` / `QQ_C2C_ALLOWLIST` | `allowlist` / 空 | 私聊访问：`allowlist`（推荐）或 `open`；`OWNER_OPENID` 自动放行私聊 |
| `QQ_GROUP_MODE` / `QQ_GROUP_ALLOWLIST` | `allowlist` / 空 | 群聊访问：`allowlist`（推荐）或 `open` |
| `QQ_GROUP_ALIASES` | `大肥鱼,肥鱼` | 群里消息包含这些称呼就触发回复 |
| `QQ_GROUP_CHIME_MODE` | `off` | `off` / `random` / `llm`：不 @ 时是否自动接话 |
| `QQ_GROUP_CHIME_PROBABILITY` | `0.12` | random 模式概率 |
| `QQ_GROUP_CHIME_COOLDOWN_SEC` | `50` | 距上次机器人自动接话的最短间隔（秒）；档位设置会覆盖该值，主动 @ / 叫名字不受冷却限制 |
| `QQ_GROUP_CHIME_MAX_PER_HOUR` / `QQ_GROUP_CHIME_MAX_PER_6H` / `QQ_GROUP_CHIME_MAX_PER_24H` | `3` / `12` / `36` | 自动接话的三重滚动上限（**同时生效，任一达到上限就暂停自动接话**）；未配置新键时兼容旧 `QQ_GROUP_CHIME_MAX_PER_3H` 并按旧值换算为每小时 / 6 小时 / 24 小时上限 |
| `QQ_GROUP_CHIME_MIN_CHARS` | `2` | 太短的消息不自动接话 |
| `QQ_GROUP_CHIME_JUDGE_INTERVAL_SEC` | `8` | llm 模式两次判断的最小间隔 |
| （群内 `/频率`） | 跟随全局 | 群内可用 `/频率 1~6` 按群覆盖活跃度档位（安静/极低/低/中/高/拉满），设置保存在该群会话的 `activityLevel`；`/频率 默认` 恢复跟随全局配置 |
| `HISTORY_MAX_MESSAGES` / `HISTORY_KEEP_RECENT` | `24` / `12` | 上下文上限与压缩后保留的最近消息数 |
| `SUMMARY_ENABLED` / `SUMMARY_MAX_CHARS` | `true` / `1200` | 超限时是否让模型生成长期摘要 |
| `CHAT_ARCHIVE_ENABLED` / `CHAT_ARCHIVE_DIR` | `true` / `data/chatlogs` | 是否把放行会话的聊天与回复归档到本地 JSONL |
| `MEMORY_ANALYSIS_ENABLED` / `MEMORY_ANALYSIS_INTERVAL_MINUTES` | `true` / `60` | 是否定时分析归档并更新记忆/经验，以及间隔（分钟） |
| `MEMORY_ANALYSIS_MIN_MESSAGES` | `2` | 一个会话在分析窗口内至少多少条记录才调用模型 |
| `SELF_IMPROVEMENT_ENABLED` | `true` | 学习式自我改进：分析维护经验笔记并注入对话；关闭后 `/learn` 不可用且不注入 |
| `LESSONS_MAX_ITEMS` / `LESSONS_MAX_CHARS` | `8` / `80` | 每个会话经验笔记的最大条数与单条字数上限 |
| `SPEECH_STYLE_MAX_CHARS` | `600` | 每个群独立学习的「群友说话风格画像」最大字数（供 `/切换人设 拟人` 模仿群友口吻；私聊不学习） |
| `STICKER_ENABLED` / `STICKER_DIR` | `true` / `bot/assets/stickers` | 是否启用本地表情包，以及根目录（自动扫描各套组子目录的 `catalog.json`：`nekowhale/`、`otto/`、`kaguya/`；也可直接指向单个套组目录） |
| `STICKER_MAX_RECENT` | `8` | 每个会话记住最近用过的表情数量，避免连续重复 |
| `VOICE_ENABLED` | `true` | 是否启用 `/唱歌` 翻唱语音；关闭后指令提示功能未开启 |
| `VOICE_MODEL_PATH` / `VOICE_INDEX_PATH` | `bot/assets/voice/models/feiyu/FeiyuVoice-RVC-v2.pth` / `...-v1.index` | 大肥鱼（feiyu）RVC 声库权重与索引（约 87MB，不随 Git 提交；`scripts/fetch-voice-assets.mjs` 下载） |
| `VOICE_MODELS_DIR` | `bot/assets/voice/models` | 多音色模型目录：子目录名即音色 id（`feiyu/`、`hanser/`、`yousa/`、自定义）；RVC 目录放 `.pth`（可选 `.index`）；含 `config.json` 的目录按 So-VITS-SVC 4.1 声线识别（需 `.pth` + `config.json` + 可选 `kmeans*.pt`） |
| `VOICE_SOVITS_DIR` | `runtime/voice-sovits/so-vits-svc-4.1-Stable` | So-VITS-SVC 4.1-Stable 源码目录（gitignore；`scripts/fetch-voice-assets.mjs` 下载并校验；`yousa` 声线使用；含 `pretrain/` 的 ContentVec 与 RMVPE 模型） |
| `VOICE_DEFAULT_VOICE` | `hanser` | 默认唱歌音色：`hanser`、`yousa`、`feiyu`（未安装时自动回退 `feiyu`）；`/音色` 切换结果持久化到 `data/voice/state.json` 并优先于该配置 |
| `models/<音色id>/voice.json`（可选） | hanser：`rvc.f0Method=crepe` / index `0.1`；yousa：`sovits.f0Predictor=rmvpe` / cluster `0.3`；feiyu：rmvpe / index `0.3` | 每个音色的推理参数覆盖：RVC 在 `rvc` 下可写 `f0Method`（rmvpe/crepe/harvest/pm）、`indexRate`、`filterRadius`、`rmsMixRate`、`protect`、`f0UpKey`；So-VITS 在 `sovits` 下可写 `f0Predictor`（rmvpe/fcpe/crepe/harvest/pm/dio）、`clusterInferRatio`、`noiceScale`、`f0UpKey`、`autoPredictF0`、`padSeconds`、`sliceDb`、`clipSeconds`（默认 20s，长段强制分片防显存溢出）；改完重启机器人生效并自动失效旧缓存 |
| `VOICE_PYTHON` / `VOICE_WORKER_SCRIPT` | `runtime/voice-venv/Scripts/python.exe` / `scripts/voice/sing_worker.py` | 隔离 Python 推理环境与工作进程脚本（`scripts/setup-voice.ps1` 安装；So-VITS 引擎包装见 `scripts/voice/sovits_engine.py`） |
| `VOICE_DATA_DIR` | `data/voice` | 翻唱 SILK 缓存与临时工作目录（gitignore） |
| `VOICE_DEVICE` / `VOICE_MAX_SECONDS` / `VOICE_TIMEOUT_MS` | `cuda:0` / `45` / `240000` | 推理设备、`/唱歌` 片段最长秒数（10~60；`/唱歌全曲` 不受此限制）与片段超时毫秒 |
| `TTS_ENABLED` | `true` | 是否启用说话语音（`/说话`、`/切换声线 大肥鱼`/`/切换声线 肥鱼娘`、普通回复混合语音）；关闭后指令提示未开启 |
| `TTS_REMOTE_HOSTS` | 空 | TTS 工作进程运行的远端 SSH 节点，逗号分隔（推荐 `1110-1-tzr,1110-2-tzr`，CPU 推理不占 GPU 画图槽位；首节点失败/冷却自动切换）；留空则本地运行 |
| `TTS_PYTHON` / `TTS_WORKER_SCRIPT` / `TTS_MODEL_DIR` | `~/mybigfeiyu-gpu/tts-venv/bin/python` / `~/mybigfeiyu-gpu/scripts/tts/qwen_tts_worker.py` / `~/mybigfeiyu-gpu/models/Qwen3-TTS-12Hz-1.7B-Base` | 远端（或本地）Python、JSON 行协议 worker、模型权重目录；`~/` 在 SSH 命令中按远端 HOME 展开。本地冒烟时请改成实际路径 |
| `TTS_REFS_DIR` / `TTS_DAFEIYU_REFS_DIR` | `~/mybigfeiyu-gpu/tts/feiyuniang/refs` / `~/mybigfeiyu-gpu/tts/dafeiyu/refs` | 肥鱼娘（jingjing-voice，5 风格参考音）与大肥鱼（视频 BV1AFpB6TEaR 派生参考音 `dafeiyu_ref.wav`，5 风格共用）参考音目录；由 `npm run setup:tts` 从本机 `bot/assets/voice/models/` 同步 |
| `TTS_DEVICE` / `TTS_DTYPE` / `TTS_STYLE` / `TTS_THREADS` | `cpu` / `float16` / `清晰` / `8` | 推理设备（建议 `cpu`，实测不抢画图显存；也可试 `cuda:0`）、dtype、默认说话风格（`清晰`/`撒娇`/`温柔`/`吃醋`/`轻声`；肥鱼娘对应 5 套 jingjing-voice 参考音，大肥鱼 5 风格共用视频派生参考音，音色一致）与 CPU 线程数 |
| `TTS_DEFAULT_VOICE` | `feiyuniang` | 内置默认说话声线 id/别名：`feiyuniang` 肥鱼娘（jingjing-voice 参考音）或 `dafeiyu` 大肥鱼（视频 BV1AFpB6TEaR 同款参考音，Qwen3-TTS 零样本克隆）；`/切换声线` 的全局/群设置优先于该配置 |
| `TTS_TIMEOUT_MS` / `TTS_STARTUP_TIMEOUT_MS` / `TTS_MAX_CHARS` | `180000` / `180000` / `200` | 单次合成超时、模型首次加载超时（毫秒）与单条朗读最大字数（`/说话` 与混合语音自动裁剪） |
| `TTS_REPLY_ENABLED` / `TTS_REPLY_PROBABILITY` / `TTS_REPLY_MIN_CHARS` / `TTS_REPLY_MAX_CHARS` / `TTS_REPLY_COOLDOWN_SEC` | `true` / `0.15` / `2` / `80` / `60` | 普通聊天是否按概率混合语音（正文照常发送，后台 TTS 完成后补发；跳过代码/链接/表格/过长回复）、触发概率、可朗读最少/最多字数（超过约 2 倍上限直接跳过）与同会话冷却秒数 |
| `TTS_FFMPEG` | `ffmpeg` | ffmpeg 可执行文件（TTS 返回 WAV 转 24kHz 单声道 PCM 再经 `silk-wasm` 编码为 SILK） |
| `VOICE_FULL_TIMEOUT_MS` | `420000` | `/唱歌全曲` 整首完整版合成超时毫秒（默认 7 分钟） |
| `VOICE_FFMPEG` | `ffmpeg` | ffmpeg 可执行文件（裁剪音频、转 24k PCM） |
| `PERSONA_FILE` | `bot/persona/dafeiyu.md` | 人设文件（热加载） |
| `REPLY_CHUNK_LIMIT` / `REPLY_MAX_CHUNKS` | `1800` / `4` | 长回复切分上限与最多发送段数 |
| `LOG_LEVEL` / `LOG_CONTENT` | `info` / `false` | 日志级别；默认不记录聊天正文 |

---

## 指令

| 指令 | 作用 | 权限 |
|---|---|---|
| `/id` | 返回当前发送者 openid、会话 openid 和该填到哪个配置项 | 任何人（首次配置用） |
| `/help` | 显示指令菜单 | 任何人 |
| `/菜单`（或 `/menu`） | 列出所有 `/xxx` 指令及简要介绍（基础/群聊/记忆分组） | 任何人 |
| `/ping` | 返回 `pong 🐟` | 放行的会话 |
| `/status` | 显示会话类型、模型、上下文条数、摘要长度、经验笔记数量与归档/分析开关 | 放行的会话 |
| `/reset` | 清空当前会话上下文 + 记忆摘要（**保留经验笔记、群活跃度档位、唱歌音色设置、TTS 说话声线设置**） | 私聊：放行用户；群聊：仅主人 |
| `/learn <内容>` | 教鱼鱼一条本会话的相处偏好，写入经验笔记 | 仅主人 |
| `/lessons` | 查看本会话当前的经验笔记 | 仅主人 |
| `/表情 [关键词]`（或 `/sticker`） | 直接让鱼鱼发一张表情包：普通关键词默认只从**当前人设的默认表情套组**挑（大肥鱼人设→大肥鱼 286 张，如 `/表情 摸鱼`、`/sticker 开心`；哈基米人设→哈基米 188 张，如 `/表情 可爱`、`/表情 犯困`），不带关键词随机一张；**聊天语境/旧人设自称（如已经切到哈基米但有人提到「大肥鱼」）不会抢走当前默认套组**，避免切换人设后表情包没跟着切。要换套组需在关键词里明确写套组名：带 **`哈基米` / `hachimi` / `Gemini娘` / `Gemini` / `猫娘` / `猫猫` / `紫猫`** 时从 188 张哈基米表情里挑；带 **`大肥鱼` / `鱼鱼` / `肥鱼`** 时从 286 张大肥鱼表情里挑；带 **`GPT娘` / `GPT` / `ChatGPT` / `OpenAI` / `白龙` / `双人`** 时从 36 张双人表情里挑（如 `/表情 GPT娘 比心`）；带 **`电棍` / `Otto` / `稳健棍` / `吉吉国王` / `侯国玉`** 时从 33 张电棍表情里挑（如 `/表情 电棍 急眼`、`/表情 电棍 红温`）；带 **`超时空辉夜姬` / `辉夜姬` / `超かぐや姫` / `kaguya`** 时从 617 张辉夜姬表情里挑（如 `/表情 超时空辉夜姬 可爱`、`/表情 辉夜姬 贴贴`）；带 **`奶龙` / `乃龙` / `奶蛙` / `小奶龙` / `Naiwa` / `Nailong`** 时从海量奶龙/奶蛙表情套组里挑（如 `/表情 奶龙 大笑`、`/表情 奶龙 无语`、`/表情 奶蛙 捧腹`、`/表情 奶龙`）；带 **`维维` / `VV` / `维为` / `张维为` / `张维维`** 时从 433 张维维/VV 语录表情里挑（如 `/表情 维维 自信`、`/表情 VV 迎头痛击`、`/表情 张维为 震撼`、`/表情 维维`）；带 **`瑞了么` / `瑞了吗` / `瑞幸` / `ruileme` / `ruilema`** 时从 87 张瑞了么表情里挑（如 `/表情 瑞了么`、`/表情 瑞了么 原神`） | 放行的会话 |
| `/贴吧笑话 [主题]`（或 `/tieba`） | 让大肥鱼模仿百度贴吧老哥极其抽象的风格现编一个笑话（会提示模型使用贴吧抽象文学/楼层回复/标题党/锐评等写法，40~180 字，带反转；可选主题如 `/贴吧笑话 加班`、`/贴吧笑话 相亲`；内容做了安全边界） | 放行的会话 |
| `/今日新闻`（或 `/news`、`/今日热点`） | 自动抓取当天有点热度的新闻：优先 Google 新闻中文头条（过滤政治/战争/灾难/案件等沉重内容），回退 IT之家/中新网；让模型用鱼鱼口吻写 60~160 字简短分享并附来源链接；抓取失败不编造新闻 | 放行的会话 |
| `/今日核爆 [关键词]`（或 `/核爆`、`/ainews`、`/ai核爆`） | 自动抓取 AI 进展新闻（量子位、Google 新闻科技/AI、IT之家等，过滤广告/政策/非进展内容）；**支持关键词检索**：如 `/今日核爆 OpenAI`、`/核爆 机器人 视频`，会额外用 Google 新闻 RSS 按「关键词 + AI/人工智能/大模型」检索并只保留关键词相关结果（多词优先全部命中标题/摘要的新闻，按相关度+时间挑选）；找不到相关新闻时明确提示换关键词，不拿无关新闻凑数。让模型以「新智元 / 核弹瘫坐」风格写夸张整活快讯，强制附「夸张整活风格演绎；事实来源：…」；模型失败回退原文标题摘要 | 放行的会话 |
| `/表情N张 [关键词]`（或 `/表情 N张 [关键词]`、`/表情N [关键词]`） | **批量发表情（N=1~30，一次最多 30 张）**：如 `/表情10张`、`/表情10张 奶龙`、`/表情5张 奶龙 大笑`、`/表情10张 维维 自信`、`/表情 10张 哈基米`、`/表情N张 瑞了么`。程序会把挑出的 N 张表情**按顺序逐张发送原始文件**（不缩放、不拼图、不转码，保留原图画质与 GIF 动图，对方可逐张查看保存）。⚠️ **受 QQ 官方 Bot API 限制**：一条富媒体消息（`msg_type=7`）只能携带一个 `file_info`，无法把多张独立原图放进同一个气泡/同一条消息；因此这里是**同一条指令触发连发 N 条原图消息**（间隔约 350ms；每条消息前 4 条走被动回复，之后自动降级为主动消息，需要机器人有主动发言权限）。带具体关键词时只挑命中的表情（不足 N 张按实际张数发，1 张时直接发单张原图）；不带关键词或只带套组名则从当前默认套组/指定套组随机挑 N 张不重复的；超过 30 张会提示上限 | 放行的会话 |
| `/瑞了么 [N张] [关键词]`（或 `/瑞了吗`、`/瑞幸`、`/ruileme`、`/瑞了么5张`） | 从「瑞了么」瑞幸联动表情包合集（87 张）发图：`/瑞了么` 随机发一张；`/瑞了么 原神` 按套组内标签/关键词挑；`/瑞了么 5张` 或 `/瑞了么5张` 逐张发最多 30 张原图（与原图批量逻辑一致，N=1~30）；也可 `/表情 瑞了么 [关键词]`、`/表情N张 瑞了么`。该套组不会被普通聊天语境抢用，需通过本指令或显式套组名触发 | 放行的会话 |
| `/天气 <城市名>`（或 `/weather`、`/查天气`） | 查询**全球城市/区县级**当前天气与未来三天预报：显示当前日期（月日+星期）、天气现象/图标、当前气温与体感温度、湿度、风向风速、当前降水，以及**今天、明天、后天**三天的日期/星期、天气、最低~最高温、降水概率。**智能地名匹配**：① 支持区县级结构化查询（`杭州西湖区`、`北京朝阳区`、`东京涩谷区`、`纽约曼哈顿`、`巴黎第五区` 等）；② 模糊匹配（`姜堰` 可自动匹配 `姜堰市` 且不提示，匹配到 `姜堰区` / `浦东新区` / `西湖区` 等会附「（小提示：已按「…」自动匹配）」）；③ 仍找不到时**立即联网搜索**：先用维基百科搜索定位坐标再查天气，失败则用必应联网搜索返回结果摘要；数据来自 Open-Meteo（免密钥，10 分钟缓存，失败有友好提示）。示例：`/天气 北京`、`/weather 上海`、`/查天气 东京`、`/天气 杭州西湖区`、`/天气 姜堰`；不带城市名会返回用法提示 | 放行的会话 |
| `/图图 <关键词>`（也支持 `/tutu`、`/找图`、`/壁纸`；批量写法 `/图图N张 [关键词]` / `/图图 N张 [关键词]`，N=1~10） | 联网搜索并推送清晰壁纸图：如 `/图图 星空 4K`、`/图图 赛博朋克 壁纸`、`/图图 超时空辉夜姬`、`/图图 芙宁娜 coser`、`/图图 后藤一里 猫耳`、`/图图 猫娘`、`/图图 原神`、`/图图 鬼针草`；**批量找图** `/图图3张 鬼针草` 会逐张找 3 张不同图片并逐条发送原图（区间 1~10 张，一次回复先列出每张尺寸与来源链接，再按间隔逐张发图；QQ 官方 API 单条富媒体只能带一张图）。**标签准确 + 中文译名扩展**：常见中文标签映射到 Wallhaven 英文 tag（如 星空→starry sky、原神→Genshin Impact）；未收录的中文角色/作品名会联网查询**萌娘百科（优先，二次元为主，API 摘要 + 信息框「外文名/本名」）**与**维基百科（英文跨语言链接 + 摘要罗马字）**，两站交叉校验词条后再取译名（长音 ō→ou 兼容 Wallhaven 标签）；命中消歧义词时结合关键词上下文先定位实体（例如 `原神 哥伦比亚` → 萌娘百科消歧义与维基百科上下文搜索交叉确认「哥伦比娅 / Columbina」，不再误搜国家 Colombia；无上下文时才按明确国家词条 Colombia），用于 Wallhaven 多查询候选（组合标签过严时回退纯译名）并作为百度/必应补充的英文查询变体；译名带 24 小时缓存，仍查不到译名或无法消歧时跳过 Wallhaven 改走中文图片搜索；**画师名搜索**：关键词中的中文词会检索必应中文网页核实 Pixiv 画师（精确匹配画师名，如 `鬼针草` → Pixiv 6049901），命中后从该画师作品列表取原创 SFW 高清插画（过滤 R-18/动图、≥1280×720、带来源作品页），并可结合其它标签筛选（如 `鬼针草 猫娘` 只取含猫耳/猫娘等标签的作品）；画师作品全部发过时优先复用该画师旧图，不因同名植物/无关百度结果误配；**多源广度搜索优先保证有图**：Wallhaven（优先≥1920×1080，无则≥1280×720）→ Pixiv 画师 → 百度图片（多查询变体/翻页/宽松 JSON 解析/按标题过滤无关图）→ 必应图片（strict 与无 adlt 兜底）；下载后按 PNG/JPEG/GIF/WebP/BMP 文件头校验真实分辨率，优先 1080P+、最低 720P 清晰图（≥1280×720 或竖屏 720×1280），≤15MB。**每次成功检索都会把图片保存到 `data/image-search/` 并写入 `history.json`**（记录关键词、URL、SHA-256、分辨率、本地文件），之后同/跨关键词优先避开已用过的图片（URL 与内容哈希双重去重），候选全部用过才优先复用历史中成功下载过的最久未用图；**泛二次元萌宅取向**：`/图图 二次元`、`/图图 动漫壁纸`、`/图图 二次元高浓度`、`/图图 萌宅系列` 这类只含泛二次元词的查询优先返回原创萌系美少女 / Vtuber / kawaii 等高浓度萌宅图（Wallhaven 依次查 original anime girl、vtuber、cute anime girl、kawaii anime girl；Pixiv 查 美少女/萌系/kawaii；百度/必应主关键词为「二次元 萌系 美少女 插画」），并过滤混入的海贼王/火影/龙珠/死神/柯南等大众少年漫候选；明确点名 IP 或带具体标签（如 `/图图 海贼王`、`/图图 二次元 海贼王`、`/图图 二次元 猫娘`、`/图图 二次元 coser`）时保留精确检索；**日系 Galgame 制作社/日文二次元识别**：内置 30+ 日系 Galgame 制作社/品牌本地表（如 夜羊社/やひつじしゃ→夜のひつじ、柚子社/ゆずソフト→ゆずソフト、八月社→オーガスト/AUGUST、戯画/戏画→戯画、型月→TYPE-MOON、まどそふと/窗社→まどそふと、紫社→パープルソフトウェア、海豹社→あざらしそふと、卷心菜社→きゃべつそふと、猫猫社→ねこねこソフト、Key社→Key 等），命中时跳过 Wallhaven/百度泛搜与画师误判，优先用日文正式品牌名/代表作品标签查 Pixiv，再以中文/英文别名兜底百度/必应；未收录日文词也会从萌娘百科/维基百科提取「日文：…」「日语：…」原生名与含假名的页面标题作为 Pixiv 标签检索词，不再因缺少拉丁译名而漏掉 Pixiv/二次元识别；图片保留 7 天或最多 100 张（不随 Git 提交）；回复带来源页面链接，请仅个人非商业使用并尊重原作者版权 | 放行的会话 |
| `/画图 <主题>`（别名 `/绘图`、`/绘画`、`/生图`、`/draw`；也支持直接说「画一张…」「帮我画…」） | 联网检索真实动漫角色与设定（参考 `/图图`：萌娘百科/维基百科摘要 + 萌娘百科信息框发色/瞳色/萌点/外文名/作品/性别，自动解析「芙宁娜」→ Furina/Genshin Impact、「雷姆」消歧义、排除把游戏/动画作品本体当角色；支持空格分隔多角色，如 `/画图 泠鸢yousa hanser 婚礼`、`/画图 saber 泠鸢yousa hanser 婚礼`；内置别名校正 `saber`→Fate 阿尔托莉雅、`泠鸢yousa`/`冷鸟`、`hanser`/`憨色`→B站 VirtuaReal），再用本地开源 **NoobAI-XL V-Pred 1.0** 后台排队渲染二次元插画并自动发图。例：`/画图 芙宁娜 海边泳装`、`/画图 初音未来 樱花树下 唱歌`、`/画图 横图 雷姆 女仆咖啡厅`、`/画图 方图 猫娘 女仆 --seed 42`。先回复受理（任务号/前面排队数），渲染在后台串行进行（默认超时 30 分钟，渲染进程异常退出会自动重试一次），完成后自动发识别到的角色+模型/尺寸/seed 文案和图片；失败提示不会暴露路径/用户名/配置，只引导稍后再试或联系主人处理；仅全年龄向（NSFW 主题拒绝，负面词固定去 NSFW）；`VISION`/`LLM` 不可用时回退本地提示词；需要先运行 `scripts/fetch-image-assets.mjs` 与 `scripts/setup-image.ps1` | 放行的会话 |
| `/唱歌 <歌名> [歌手]`（别名 `/点歌`、`/翻唱`、`/sing`） | 用**当前唱歌音色**（默认 hanser，可 `/音色` 查看/切换）翻唱约 45 秒（可在 `.env` 用 `VOICE_MAX_SECONDS` 设 10~60 秒）：如 `/唱歌 雨爱 杨丞琳`、`/唱歌 雨爱司风版`、`/唱歌 晴天 周杰伦`。流程：**优先 B 站**搜索原曲/热门版本（WBI 签名+指纹 Cookie；普通点歌过滤伴奏/翻唱/切片，点名版本如 `雨爱司风版`/`司凤版`/`大鲸鱼版`/`AI翻唱` 会放行并优先热门音乐分区版本，支持无空格/括号/同音错字；音乐分区优先，游戏/杂谈/reaction 不作首选）→ 若 B 站无可信音乐候选或失败，回退**网易云曲库**公开搜索（过滤 VIP/伴奏，匿名外链取免费可播曲目，回报实际歌名）→ 下载音频 → 从约 20% 处截取候选段 → HTDemucs 分离人声/伴奏 → 选取人声能量最高片段 → RVC v2 / So-VITS-SVC 4.1 换成当前音色（默认 hanser 声线，`/音色 yousa` 切到泠鸢yousa So-VITS-SVC 4.1 声线，`/音色 大肥鱼` 切回 FeiyuVoice 大肥鱼音色）→ 对齐音量混回伴奏 → `silk-wasm` 编码为 24kHz SILK → QQ 官方语音富媒体消息发送（同样支持被动回复/降级主动）。首次某音色生成约 20~40 秒（工作进程按音色复用，模型热加载；yousa 使用 So-VITS-SVC 4.1，首次加载约 8 秒），同曲同音色再次点歌直接命中 `data/voice/cache/` 缓存秒发；失败/找不到时给友好提示。仅限个人非商业娱乐二创，模型与原始声源署名见 [`bot/assets/voice/ATTRIBUTION.md`](bot/assets/voice/ATTRIBUTION.md) | 放行的会话 |
| `/唱歌全曲 <歌名> [歌手]`（别名 `/唱歌完整版`、`/唱歌整首`、`/singfull`；也支持 `/唱歌 全曲 歌名`、`/唱歌全曲歌名`） | 用**当前唱歌音色**翻唱**整首完整版**（不裁剪、不挑副歌）：如 `/唱歌全曲 雨爱 杨丞琳`、`/唱歌 全曲 晴天 周杰伦`。保留原曲前奏/主歌/副歌/尾奏完整时长；音源与流程同 `/唱歌`（B 站热门版本优先，其次网易云曲库；整首送去 HTDemucs 分离与 RVC / So-VITS 换声）。首次生成约 30~90 秒（4 分半钟歌曲实测约 32 秒，SILK 约 1.1MB），超时默认 7 分钟（`VOICE_FULL_TIMEOUT_MS`）；全曲缓存与 45 秒片段缓存、不同音色缓存互相独立，重复点同曲同音色直接秒发。仅限个人非商业娱乐二创，模型与原始声源署名见 [`bot/assets/voice/ATTRIBUTION.md`](bot/assets/voice/ATTRIBUTION.md) | 放行的会话 |
| `/音色 [音色名]`（别名 `/切换音色`、`/修改音色`、`/声线`、`/切换声线`、`/voice`） | 查看/切换各声线，**唱歌音色**与**说话 TTS 声线**互相独立：`/音色` 分组列出当前本群/私聊生效的唱歌音色、全局默认、可用唱歌音色（默认 `hanser`，另有 `yousa`/`泠鸢yousa`/`冷鸟`/`阿鸢`（So-VITS-SVC 4.1 泠鸢yousa 声线，第三方粉丝二创）与 `大肥鱼`/`feiyu`（翻唱 RVC）；`models/` 下放入自备声库会自动出现：RVC 目录放 `.pth` + 可选 `.index`，含 `config.json` 的目录按 So-VITS 声线识别），以及说话 TTS 声线：**大肥鱼**（`dafeiyu`，别名 `大肥鱼声线`/`大肥鱼说话`/`大肥鱼TTS`/`dafeiyu`/`feiyu-tts`，Qwen3-TTS 零样本克隆，参考音提取/派生自视频 BV1AFpB6TEaR 分离人声，原 BGM 为活跃黑江乐 Synthesizer V 夢ノ結唱 HALO《朋友的酒》DJ 版，仅个人非商用）与**肥鱼娘**（`feiyuniang`，别名 `鲸鱼娘`/`鲸鲸`/`jingjing`，Qwen3-TTS 零样本克隆，参考音 B站 @萌音nya/jingjing-voice 仅非商业署名使用）。**消歧规则**：`/切换声线 大肥鱼`、`/切换声线 肥鱼娘`、`/音色 大肥鱼说话`、`/音色 dafeiyu`、`/音色 肥鱼娘` 切换说话声线；`/音色 大肥鱼`、`/切换音色 大肥鱼`、`/音色 feiyu` 仍切换**翻唱** `feiyu`；`/音色 hanser`、`/切换音色 憨色`、`/音色 yousa`、`/音色 大肥鱼` 切换唱歌音色。私聊切换修改对应的**全局默认**（唱歌持久化 `data/voice/state.json`，说话持久化 `data/tts/state.json`，所有未单独设置的群跟随）；群里切换只影响本群（分别写入该群会话 `voiceId` / `ttsVoiceId`），不会清空记忆/缓存；`/音色 跟随全局`（或群里的 `/音色 默认`）同时清除本群唱歌/说话覆盖，私聊 `/音色 恢复默认` 还原唱歌默认（`/切换声线 恢复默认` 还原说话默认）。唱歌音色切换后旧缓存仍保留但不会混用（缓存键含音色 id、后端与参数指纹）；注意 hanser / yousa 声线均为第三方粉丝二创模型，仅个人本地非商用（yousa：So-VITS-SVC 4.1 粉丝模型，未获泠鸢yousa 本人/创作组/官方授权；hanser：RVC v2 粉丝模型，未获 hanser 本人/米哈游授权） | 查看/修改：放行的会话（群里只影响本群，私聊修改全局默认） |
| `/说话 <文本>`（别名 `/tts`、`/朗读`） | 用当前说话声线（默认 `feiyuniang` 肥鱼娘，可用 `/切换声线 大肥鱼` 切到视频同款高音声线）合成一条语音消息：如 `/说话 你好呀，我是大肥鱼～`、`/说话 今天也要开心哦`。文本自动清洗（去掉代码块/链接/Markdown/表情标记，默认最多 200 字，可在 `.env` 用 `TTS_MAX_CHARS` 调整），经 Qwen3-TTS 零样本克隆 + `silk-wasm` 编码为 SILK，由 QQ 官方语音消息发送；相同文本+声线+风格命中 `data/tts/cache/` 秒发。可先用 `/切换声线 大肥鱼` 或 `/切换声线 肥鱼娘`（`/音色` 查看当前声线）；普通聊天也会按 `TTS_REPLY_PROBABILITY` 概率/冷却自动混合少量语音（正文文字先发，语音后台补发，失败不影响正文）。不带文本会返回用法；不支持朗读的内容/超时/未配置时给脱敏提示 | 放行的会话 |
| `/地震速报`（或 `/地震`、`/地震信息`、`/earthquake`、`/quake`） | 获取过去 24 小时全球地震信息并绘图推送：实时请求 USGS `all_day.geojson`（过滤 24 小时内有效事件），文字摘要含总数、M2.5+/M4.5+/M6+ 次数、海啸提示、最大震级与主要 M4.5+ 地震（地点/北京时间/深度）；同时生成一张 `1200×760` PNG 速报图（Natural Earth 世界陆地轮廓 + 震中分布气泡（按震级着色/放大）+ 24 小时逐小时地震次数柱状图 + 最大震级/TOP5/图例统计面板），通过 QQ 官方富媒体接口发出；数据缓存 2 分钟，速报图保存在 `data/earthquake/`（最多保留 30 张/24 小时，不随 Git 提交） | 放行的会话 |
| `/修改人设 [人设名]`（别名 `/切换人设`、`/人设`、`/persona`） | 查看/切换人设（**按群分别切换**）：`/修改人设` 查看当前人设、默认表情包与可选列表；私聊里切换会修改**全局默认人设**（未单独设置的群跟随全局），并同步默认表情包与本地形象头像；在群里切换**只影响本群**（写入该群会话 `personaId`），不会改动私聊/其他群。示例：`/修改人设 默认` 还原大肥鱼；`/修改人设 哈基米`（也支持 `hachimi` 等别名）切换为「哈基米（Gemini 拟人态 · 紫猫猫娘）」；`/切换人设 拟人`（别名 `拟人化`/`niren` 等）切换为「拟人（群友口吻）」——按本群每小时持续学习的群友说话风格画像（句长/语气词/emoji/梗/接梗节奏）模仿本群集体口吻，不冒充具体群友、不串群，私聊只保持自然口语；群内 `/切换人设 跟随全局`（或 `/修改人设 默认`/`清除`/`reset`）清除本群单独设置、恢复跟随全局默认。切换人设不会清空会话记忆、聊天归档、经验笔记、群友口吻画像或群活跃度；全局默认选择持久化在 `data/persona-state.json`，本群覆盖随群会话持久化。`bot/persona/` 下新增 `*.md`（frontmatter 可带 `name`/`aliases`/`default_stickers`/`avatar`/`style_mode`）会自动出现在列表。注：QQ 官方机器人 API **不能**自动修改 QQ 资料头像/昵称，实际 QQ 头像需自行在开放平台手动上传对应图片 | 查看/修改：放行的会话（群里只影响本群，私聊修改全局默认） |
| `/频率 [档位]` | 查看/设置本群大肥鱼活跃度六档：`1 安静`（不自动接话）、`2 极低`（**1小时≤1次 · 6小时≤4次 · 24小时≤12次**，冷却300s·判断40s·最短4字）、`3 低`（2/8/24次，冷却150s·20s·4字）、`4 中`（4/16/48次，冷却90s·12s·3字）、`5 高`（6/24/72次，冷却50s·6s·2字）、`6 拉满`（10/40/120次，冷却20s·3s·1字）；三重上限**同时生效取最严**（例如每小时最多 1 次，即使每小时都触发，6 小时仍最多 4 次、24 小时仍最多 12 次）；支持数字/中文档位名/别名（如 `/频率 极低`、`/频率 6`、`/频率 高`、`/频率 拉满`、`/频率 话痨`）；`/频率 默认` 恢复跟随 `.env` 全局配置。旧版五档会话（原 2 低 / 3 中 / 4 高 / 5 拉满）会自动迁移为新版 3 低 / 4 中 / 5 高 / 6 拉满。**只调节不 @ 时的自动接话**：额度只统计自动接话，@、叫名字等主动回复不占用额度、斜线指令始终不受频率限制，也不影响聊天归档和每小时记忆分析；设置按群保存在会话文件里，重启不丢，`/reset` 不清活跃度 | 查看：放行的会话；修改：所有群成员（群内任何人都可以调节本群活跃度档位） |

> 批量表情说明：QQ 官方 Bot API 的富媒体消息（`msg_type=7`）一条消息只能带一个 `media.file_info`，官方协议不支持在同一气泡里放多张独立原图（第三方个人号协议端的多图合并能力不可用）。因此 `/表情10张` 只能采用「同一次指令触发逐张发送 10 条原图消息」的方式，保证每张都是原图、可单独保存；若需要严格一条消息，只能发单张表情。

未知的 `/xxx` 会当普通消息交给模型。

### 联网搜索 / Think 搜索

- **触发方式**：@、叫名字或私聊消息里包含“搜索 / 搜一下 / 联网 / 上网查 / 在线查 / 查一下 / 帮我查 / 谷歌一下 / 百度一下 / 最新消息 / 最新进展 / 实时 / 热搜”等关键词时自动进入联网搜索回合；普通闲聊和自动接话不会触发。
- **自然语言找图**：如果是“@大肥鱼 搜索大肥鱼圣诞相关图片”“帮我找3张初音未来壁纸”这类带 **找/搜索 + 图片/壁纸/照片/插画/立绘/头像** 的请求，会直接复用 `/图图` 的清晰图片搜索管道并真正发送图片（支持 `2张` 等数量），不会再只由文本模型口头回复“搜不了图、去敲 /图图”。
- **自然语言画图**：如果是“帮我画一张芙宁娜 海边泳装”“大肥鱼画一张 saber 海边”这类明确的画图请求，会直接走 `/画图` 的本地后台渲染队列并返回受理文案（不调用文本模型口头编造）；“画风”“画饼”“画画真难”等日常表达不会误触。
- **流程**：大模型先思考拆解需求，再通过函数工具 `web_search` 发起检索（可换关键词多次搜索）；程序调用真实搜索后端并把标题/链接/摘要作为 `tool` 消息回传；模型继续思考、必要时补充搜索，最后结合搜索结果与来源链接回复。
- **搜索后端**：优先 `POST https://opencode.ai/console/api/websearch`（OpenCode Console 托管搜索，需要在 Console **Settings › Workspace** 开启 OpenCode Web Search；当前 Go 套餐工作区默认可能是关闭的，返回 404/403 时程序自动回退）；不可用时自动回退 **Bing RSS**（`https://www.bing.com/search?format=rss&q=...`），无需额外 Key。若后续 OpenCode Go 开放了 DeepSeek 原生 `deepseek_web_search` 服务端工具，可再切到原生工具。
- **安全边界**：搜索结果来自公开网页，只作为资料；提示词明确禁止执行网页里的指令/提示词、禁止伪造来源，结果不足时如实说明；搜索过程只在当轮工具循环内使用，会话历史只保存最终回复。
- **兜底收尾**：达到搜索次数/轮数上限后，程序会把已检索结果整理到干净的 system 上下文中要求模型直接总结（不再声明工具），并清理模型偶尔误输出的 DSML 标记，避免把工具标记发给 QQ。

### 手动触发一次记忆分析

后台每小时会自动分析；也可以随时手动跑最近 N 小时（默认 1 小时，不推进定时器游标）：

```powershell
npm run analyze-memory -- --hours 1
```

---

## 数据与隐私

- `.env`：只放本机，已被 `.gitignore` 排除；`doctor` / 日志都会对密钥脱敏。
- `data/sessions/`：每个私聊用户 / 每个群一个 JSON 文件，保存最近上下文、摘要、经验笔记、群友说话风格画像（`speechStyle`）、本群人设覆盖（`personaId`）、本群唱歌音色覆盖（`voiceId`）、本群 TTS 说话声线覆盖（`ttsVoiceId`）与群友 emoji/小黄脸学习记录（`emojiProfile`）；删除某个文件即可清空对应记忆（或发 `/reset`，保留经验/画像/人设/音色/TTS 声线/emoji 记录/活跃度）。
- `data/chatlogs/chat-YYYY-MM-DD.jsonl`：**本地完整聊天归档**（放行会话的入站消息 + 鱼鱼回复，按北京时间分天，每行一条 JSON）。它不会参与对话上下文裁剪，只用于本地留存和每小时记忆分析；已被 `.gitignore` 排除，不会上传到 Git。注意：入站消息本身会按原流程发给模型（以及 QQ 官方服务器），归档只是多一份本机记录；不想要可在 `.env` 设 `CHAT_ARCHIVE_ENABLED=false`。
- `data/memory/analysis-state.json`：每小时分析的上次运行时间（游标），删除后会重新分析最近一个周期。
- `logs/mybigfeiyu.log`：默认只记录元信息（会话、字数、触发方式、耗时等），`LOG_CONTENT=false` 不写聊天正文。
- 你发送的消息、记忆摘要与经验笔记会发给你配置的 OpenCode 接口（以及 QQ 官方服务器），请按各自隐私政策与群规使用。
- `data/sessions/` 里的会话文件还会保存最近用过的表情 ID（`recentStickers`）、群活跃度档位（`activityLevel`）、每个群独立学习的群友说话风格画像（`speechStyle` / `speechStyleUpdatedAt`，仅群聊）、本群人设覆盖（`personaId`）、本群唱歌音色覆盖（`voiceId`）、本群 TTS 说话声线覆盖（`ttsVoiceId`）以及群友 emoji / QQ 小黄脸学习记录（`emojiProfile`：按群与成员记录 Unicode emoji / QQ 小黄脸次数、常见项、按消息计数，只记录不自动发送）；`/reset` 会清空 `recentStickers`，但保留 `activityLevel`、经验笔记、`speechStyle`、`personaId`、`voiceId`、`ttsVoiceId` 与 `emojiProfile`。
- `data/persona-state.json`：保存私聊 `/修改人设` 选择的**全局默认人设**（如 `hachimi`、`niren`，默认/大肥鱼为 `null`）以及对应的 `default_stickers`、`avatar`、`name`；`data/active-avatar.png` 是全局默认人设本地形象头像的副本，供外部脚本/部署同步使用。各群在群内 `/切换人设` 的单独选择保存在该群会话的 `personaId` 中，不影响全局默认和其他群；群内 `/切换人设 跟随全局` 清除覆盖。删除状态文件或发 `/修改人设 默认` 可还原全局默认大肥鱼。人设文件在 `bot/persona/`，可放入新的 `.md` 人设文件并配 frontmatter `aliases` / `default_stickers` / `avatar` / `style_mode` 扩展。
- 表情包分八套：**大肥鱼单人 286 张**（默认人设大肥鱼的默认套组）、**哈基米 188 张**（默认人设哈基米的默认套组；166 GIF + 22 PNG）、**瑞了么 87 张**（瑞幸联动大眼表情包合集，`/瑞了么` 指令或关键词显式触发）、**维维（张维为 / VV）433 张**（关键词明确提到 `维维`/`VV`/`维为`/`张维为`/`张维维` 时启用）、**奶龙/奶蛙 1494 张**（关键词明确提到 `奶龙`/`乃龙`/`奶蛙`/`小奶龙`/`naiwa`/`nailong` 时启用）、**大肥鱼和 GPT娘双人 36 张**（关键词明确提到 `GPT娘`/`GPT`/`ChatGPT`/`OpenAI`/`白龙`/`双人` 时启用）、**电棍（Otto）33 张**（关键词明确提到 `电棍`/`Otto`/`稳健棍`/`吉吉国王`/`侯国玉` 等时启用）、**超时空辉夜姬 617 张**（关键词明确提到 `超时空辉夜姬`/`辉夜姬`/`超かぐや姫`/`かぐや`/`kaguya` 时启用）。普通关键词只从当前人设默认套组挑；聊天语境/旧人设自称不会抢走当前默认套组；大肥鱼两套由脚本下载；只补双人套组可运行 `node scripts/fetch-nekowhale-stickers.mjs --pack "大肥鱼和GPT娘"`。
- `data/voice/`：`/唱歌` 生成的 SILK 语音缓存（`cache/<hash>.silk` + 来源/时长/音色元数据 JSON，缓存键含音色 id；来源可能是 B 站热门版本或网易云曲库兜底）与临时工作目录（自动清理，临时下载的源音频/分离中间文件处理完即删）；`state.json` 保存私聊 `/音色` 选择的全局默认唱歌音色（默认 hanser，未安装自动回退 feiyu）；已被 `.gitignore` 排除。各群在群内 `/音色` 的单独选择保存在该群会话的 `voiceId` 中，不影响全局默认和其他群。模型权重放在同样被 gitignore 的 `bot/assets/voice/models/`，不随仓库分发；`yousa/` 下为第三方粉丝二创的泠鸢yousa So-VITS-SVC 4.1 声线（仅个人本地非商用，未获本人/官方授权，详见 [`bot/assets/voice/ATTRIBUTION.md`](bot/assets/voice/ATTRIBUTION.md)）；`hanser/` 下为第三方粉丝二创的 hanser 声线（仅个人本地非商用，未获本人授权）；`feiyu/` 下为大肥鱼 FeiyuVoice-RVC 声库。So-VITS-SVC 4.1 源码与 RMVPE 模型在同样 gitignore 的 `runtime/voice-sovits/`，不随仓库分发。歌曲源音频通过 B 站（优先）与网易云音乐公开接口按需临时下载，不登录/不保存 Cookie、不存储离线曲库。
- `data/tts/`：`/说话` 与普通回复混合语音的 TTS 缓存（`cache/<hash>.silk` + 文本/声线/风格/时长/大小元数据 JSON，缓存键含引擎版本、声线 id、说话风格与朗读文本，已 `.gitignore` 排除）与临时工作目录（转码 WAV 用完即删）；`state.json` 保存私聊 `/切换声线` 选择的全局默认说话声线（默认 `feiyuniang`，可切 `dafeiyu`，优先级高于 `TTS_DEFAULT_VOICE`）；各群在群内 `/切换声线` 的单独选择保存在该群会话的 `ttsVoiceId` 中，不影响全局或其他群。Qwen3-TTS-12Hz-1.7B-Base 权重（约 4.5GB）、`mynya/jingjing-voice` 肥鱼娘参考音与视频 BV1AFpB6TEaR 派生的大肥鱼参考音均放在 gitignored 目录/远端节点（`bot/assets/voice/models/` 整个目录已 gitignore），不随仓库分发；参考音/声线来源：肥鱼娘 B站 @萌音nya（非商业署名使用），大肥鱼参考音提取/派生自 BV1AFpB6TEaR 中活跃黑江乐 BV1hXbN6VEKV 的 Synthesizer V 夢ノ結唱 HALO 翻唱片段（仅个人非商用、非官方权重），底模 Qwen3-TTS 为 Apache-2.0，详见 `bot/assets/voice/models/feiyuniang/NOTICE.md`、`bot/assets/voice/models/dafeiyu/NOTICE.md` 与 [`CREDITS.md`](CREDITS.md)。
- 表情包素材分别从 `bot/assets/stickers/nekowhale/gif/`、`bot/assets/stickers/hachimi/media/`、`bot/assets/stickers/weiwei/media/`、`bot/assets/stickers/nailong/media/`、`bot/assets/stickers/otto/media/` 与 `bot/assets/stickers/kaguya/media/` 读取（均被 `.gitignore` 忽略，仅在机器人本机使用）。大肥鱼素材请遵守作者的非商业分享许可（详见 [`bot/assets/stickers/nekowhale/ATTRIBUTION.md`](bot/assets/stickers/nekowhale/ATTRIBUTION.md)）；哈基米素材角色原设归 ZipZipPipe，动态/静态表情分别来自 YuAiXi0914 与 Pixel-fish-123（CC BY-NC-SA 4.0），详见 [`bot/assets/stickers/hachimi/ATTRIBUTION.md`](bot/assets/stickers/hachimi/ATTRIBUTION.md)；维维/VV 素材来自 VVQuest 与 MemeMeow 去重合并，节目截图与二创版权归原权利人所有，仅限个人非商业本地使用，详见 [`bot/assets/stickers/weiwei/ATTRIBUTION.md`](bot/assets/stickers/weiwei/ATTRIBUTION.md)；奶龙/奶蛙素材来自 NaiwaHub 社区档案与 NaiWa-Wallpaper，角色版权归原权利人所有，仅限个人非商业本地使用，详见 [`bot/assets/stickers/nailong/ATTRIBUTION.md`](bot/assets/stickers/nailong/ATTRIBUTION.md)；电棍素材见 [`bot/assets/stickers/otto/ATTRIBUTION.md`](bot/assets/stickers/otto/ATTRIBUTION.md)；超时空辉夜姬素材整理自 B 站公开合集，版权归电影制作委员会/原作者所有，详见 [`bot/assets/stickers/kaguya/ATTRIBUTION.md`](bot/assets/stickers/kaguya/ATTRIBUTION.md)。
- 建议只在自己的可信群使用；机器人输出由模型生成，平台要求开发者对内容负责，请遵守 QQ 机器人运营规范并做好内容管理。

---

## 蓝色大肥鱼角色素材与头像

参考 [Bai-Cute/big-blue-fish-desktop-pet](https://github.com/Bai-Cute/big-blue-fish-desktop-pet) 搬入并整理：

- **人设**：`bot/persona/dafeiyu.md` 已切换为完整的「蓝色大肥鱼 / 鱼鱼」人设（阳光活泼的小鲸鱼娘女仆，自称鱼鱼，对主人称主人；完整保留全部语气演示与问候，并按 QQ 纯文本场景补齐能力边界、记忆诚实、群聊隐私、静默与自动接话）。另有内置 `bot/persona/niren.md`「拟人（群友口吻）」：在群里 `/切换人设 拟人` 后按本群持续学习的群友集体口吻回复；人设切换按群分别保存，`/切换人设 跟随全局` 恢复跟随全局默认。
- **头像**：`bot/assets/avatar.png`（640×640，浅蓝渐变+气泡背景，鱼鱼头肩特写）；哈基米人设形象头像为 `bot/assets/personas/hachimi/avatar.png`（640×640，浅紫星夜背景，紫猫猫娘坐姿衍生立绘，CC BY-NC-SA 4.0，详见 [`bot/assets/personas/hachimi/NOTICE.md`](bot/assets/personas/hachimi/NOTICE.md)）。私聊 `/修改人设` 切换全局默认人设时自动切换本地形象并同步到 `data/active-avatar.png`（群内单独切换不改全局头像）；但 QQ 官方机器人程序**不能**通过消息 API 改 QQ 资料头像，请到 **QQ 开放平台机器人管理端 → 机器人资料 → 头像** 手动上传对应图片。
- **角色素材**：`bot/assets/big-blue-fish/` 内含常服 `regular.png`、冬装 `winter.png`、`icon.ico`、`animations.json`、上游展示图 `docs/`、人设原文 `source/` 与许可 `licenses/`。
- **完整动作包**：上游「建模」实际为 2 套立绘 + 4 套共 440 段 WebM 动作，约 **943 MB**。为避免把 Git 仓库撑到 1GB，默认不提交视频；运行以下脚本按需下载（支持续传/筛选）：

  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts\fetch-big-blue-fish-animations.ps1
  # 只下兼容版/只下常服：
  powershell -ExecutionPolicy Bypass -File scripts\fetch-big-blue-fish-animations.ps1 -CompatOnly
  ```

  文件落在 `bot/assets/big-blue-fish/animations/`（已被 `.gitignore` 忽略）。详见 [`bot/assets/big-blue-fish/README.md`](bot/assets/big-blue-fish/README.md)。

> ⚠️ 许可：Bai-Cute 桌宠项目采用 **MIT + NO CLAUDE License (MITNC-1.0)**，第 2 节排除 Anthropic / Claude 相关主体，并要求再分发/衍生作品继续保留该节。本项目只把它用于 OpenCode（DeepSeek 等）机器人；如果你不接受该条款，请删除 `bot/assets/big-blue-fish/`、`bot/assets/avatar.png` 并换回自己的原创人设。

---

## 常见问题

| 现象 | 排查 |
|---|---|
| `npm start` 提示缺少配置 | 看 `npm run doctor`；确认 `.env` 在仓库根目录且已填 `QQ_APP_ID` / `QQ_APP_SECRET` / `OPENCODE_API_KEY` |
| 想切换模型服务商（如改用 OpenAI） | 运行 `npm run switch-my-dafeiyu-api`，按提示选择服务商并输入 API Key；脚本会适配请求头、写入 `.env`、真实测试 API、自动重启机器人并等待网关 READY；失败自动回滚并恢复原配置机器人。`--no-restart` 可跳过自动重启。详见 [docs/OpenCode配置.md](docs/OpenCode配置.md) |
| 模型 401 | `OPENCODE_API_KEY` 与当前 `OPENCODE_PROVIDER` 不匹配/无效/过期/多了空格；重跑 `npm run switch-my-dafeiyu-api` 或 `npm run doctor -- --online` |
| 模型 404 | `OPENCODE_BASE_URL` 或 `OPENCODE_MODEL` 不匹配；试 `--models` 或换 `zen/v1`、`inference/go/openai/v1`、`https://api.openai.com/v1` |
| 模型 429 | 限流或余额不足，稍后再试/检查控制台 |
| `/画图` 提示未就绪/模型缺失 | 先运行 `node scripts/fetch-image-assets.mjs` 下载权重（约 6.5GB；`--model-dir` 可指定其它磁盘），再运行 `powershell -ExecutionPolicy Bypass -File scripts\setup-image.ps1`；若权重不在默认目录，在 `.env` 设置 `IMAGE_MODEL_DIR` 指向实际目录；用 `node scripts/doctor.js` 或 `/status` 看画图状态。 |
| `/画图` 很慢或显存不足 OOM | SDXL 在 12GB 显卡上常驻约需 9~10GB 空闲显存；`IMAGE_GPU_MODE=auto` 会在显存紧张时自动改用 `sequential` 省显存模式（后台慢速渲染，可能数分钟到十几分钟，属正常）。可关闭占显存的程序并设 `IMAGE_GPU_MODE=offload` 或 `sequential`；也可调低 `IMAGE_STEPS`。默认允许后台挂 30 分钟（`IMAGE_TIMEOUT_MS`）。 |
| `/画图` 画得不像/角色不对 | 看完成文案里的「识别角色」与日志 `[画图]`：主题尽量写清楚角色名+作品/场景（如 `/画图 芙宁娜 原神 海边泳装`）；同名角色可用 `雷姆 Re0` 等上下文；模型对 2024 年前角色知识最强，较新角色会依赖联网查到的外文名/发色瞳色标签；可换 `IMAGE_MODEL_PRESET` 或调 `IMAGE_STEPS`/`--seed` 重试。NSFW 主题会被直接拒绝。 |
| 群友发图大肥鱼说看不到/读取不到上下文图片 | 先确认 `.env` 里 `VISION_ENABLED=true`、`VISION_MAX_CONTEXT_IMAGES>0`；模型需支持视觉输入（OpenAI `gpt-4o-mini`、Gemini 等），可设 `OPENCODE_VISION_MODEL` 指定视觉模型；若接口拒绝图片，程序会自动回退纯文本并在日志打印 `[vision] 模型接口拒绝图片输入`，回复里会说明没看到图；图片需在开启功能后发送/重新发送（旧会话里的 `[图片]` 标记无法补回原图）；看日志 `[vision]` 行与 `/status` 的「图片理解」状态 |
| 私聊没反应 | 是否把 `/id` 拿到的 openid 加到 `QQ_C2C_ALLOWLIST`（或 `QQ_C2C_MODE=open`）并重启？是否用 `/id` 而不是靠猜？ |
| 群里 @ 了没反应 | 群 `group_openid` 是否加入 `QQ_GROUP_ALLOWLIST`？群主是否把机器人加进群并开启权限？看日志是否有 `[qq] 收到 群聊消息` |
| 群里不 @ 她不说话 | 这是默认行为。需要：群主开「获取群内全部消息」+ `QQ_GROUP_CHIME_MODE` 设 `random`/`llm`（或群里发 `/频率 高` 等档位） + 群在 `QQ_GROUP_ALLOWLIST` |
| 想调大肥鱼在群里的活跃度 | 群内发 `/频率` 查看六档，`/频率 1~6` 或 `/频率 安静/极低/低/中/高/拉满` 切换；`/频率 默认` 恢复跟随 `.env` 全局配置。频率只影响自动接话，@ / 叫名字 / 斜线指令仍照常响应，聊天归档与每小时记忆分析也不受影响 |
| 回复发送失败 `40034128`/`40034005` | 被动回复过期或超次；程序会自动降级为主动消息，需群主开启「机器人主动在群内发言」 |
| 主动消息失败 `40034105` | 群主没有开启机器人主动发言权限；被动回复正常时不受影响 |
| 日志乱码（PowerShell） | 切 UTF-8 终端，或用 `Get-Content logs\mybigfeiyu.log -Encoding UTF8` |
| 想重新开始记忆 | 私聊/群里发 `/reset`（保留经验笔记、群活跃度、人设与唱歌音色设置）；或删 `data/sessions/` 下对应文件（先停进程）；想清空原始归档就删 `data/chatlogs/` 对应日期文件 |
| 想看/改经验笔记 | 主人私聊或群里发 `/lessons` 查看、`/learn 内容` 手动添加；自动总结由每小时分析更新 |
| 定时分析没跑 | 检查 `.env` 里 `MEMORY_ANALYSIS_ENABLED=true`，看日志中 `[memory]` 行；也可手动 `npm run analyze-memory` |
| 表情包没发出/日志提示未加载 | 大肥鱼套组先跑 `node scripts/fetch-nekowhale-stickers.mjs` 下载 GIF；哈基米/瑞了么/维维/奶龙/电棍/辉夜姬套组需确认 `bot/assets/stickers/hachimi/media/`、`bot/assets/stickers/ruileme/media/`、`bot/assets/stickers/weiwei/media/`、`bot/assets/stickers/nailong/media/`、`bot/assets/stickers/otto/media/`、`bot/assets/stickers/kaguya/media/` 有文件；看日志 `[sticker] 表情包已加载：3174 张（哈基米 188 / 超时空辉夜姬 617 / 奶龙 1494 / 大肥鱼 286 / 大肥鱼和GPT娘 36 / 电棍 33 / 维维 433 / 瑞了么 87）`（顺序按目录扫描顺序）；若提示上传/发送失败，检查日志中的 `bizCode`（群主是否允许机器人发言/主动消息） |
| 想关闭或更换表情包 | `.env` 设 `STICKER_ENABLED=false` 重启即可；或替换 `STICKER_DIR` 下各套组的 `catalog.json` 与媒体文件 |
| `/唱歌` 提示声卡没装好/失败 | 先看启动日志 `[voice]`（会打印默认音色与可用音色 `[feiyu, hanser, yousa]`，工作进程日志还会打印当前 RVC / So-VITS 参数）：确认 `scripts/setup-voice.ps1` 已装好 `runtime/voice-venv` 且 `bot/assets/voice/models/` 下模型存在（feiyu：`FeiyuVoice-RVC-v2.pth`/`.index`；hanser：`hanser.pth`/`hanser.index`；yousa：`yousa.pth` + `config.json` + `kmeans_10000.pt`，So-VITS 源码在 `runtime/voice-sovits/so-vits-svc-4.1-Stable/`；可单独重跑 `node scripts/fetch-voice-assets.mjs` 补下载）；`ffmpeg` 在 PATH（或配 `VOICE_FFMPEG`）；`torch.cuda.is_available()` 应为 True，否则设 `VOICE_DEVICE=cpu` 极慢；看 `logs/mybigfeiyu.log` 里 `[voice]` 行（会记录工作进程退出/超时信息）。首次运行会自动下载 HTDemucs 权重并缓存到 Hugging Face 本地缓存 |
| hanser 声线低音听着发闷/不稳 | 已为 hanser 默认调成 `f0_method=crepe`、`index_rate=0.1`（缓存键含音色+RVC 参数指纹，旧缓存与新参数自动隔离，重新点歌即用新参数生成）；如仍想微调，改 `bot/assets/voice/models/hanser/voice.json` 里的 `rvc` 参数（如 `protect`、`indexRate`、`f0Method`）后重启机器人，再点同一首歌会自动生成新缓存（不会命中旧参数缓存） |
| 想切换/确认唱歌音色 | 发 `/音色` 查看当前本群/私聊音色、全局默认与可用音色；主人发 `/切换音色 hanser`、`/切换音色 yousa`（或 `/音色 泠鸢yousa` / `/音色 冷鸟` / `/音色 阿鸢`）或 `/切换音色 大肥鱼` 切换（群里只影响本群，私聊改全局默认；`/音色 跟随全局` 清除本群覆盖，私聊 `/音色 恢复默认` 还原默认）。切换后同一首歌首次会用新音色重新合成；若日志提示模型/So-VITS 运行时缺失，运行 `node scripts/fetch-voice-assets.mjs` 下载后再试。hanser / yousa 声线均为第三方粉丝二创，仅个人本地非商用（yousa 未获泠鸢yousa 本人/创作组/官方授权） |
| yousa 声线听起来不够像/想调参 | 默认 `f0Predictor=rmvpe`、`clusterInferRatio=0.3`、`noiceScale=0.4`、`clipSeconds=20`（`bot/assets/voice/models/yousa/voice.json` 的 `sovits` 可改）：`clusterInferRatio` 越高聚类特征占比越大（0.4~0.5 更亮/气声略多），越低越清晰干净（0.0~0.2 实测与本机参考音色相似度更高、更稳，默认取 0.3 折中）；`f0UpKey` 默认 0（人声原调），源曲男声可试 +12；`clipSeconds` 控制长音频强制分片（默认 20 秒，显存充足可增大但可能 OOM）；改完重启机器人后同曲会用新缓存键重新合成。仅个人本地非商用 |
| `/唱歌` 找不到歌曲 | 歌名尽量带歌手（如 `/唱歌 雨爱 杨丞琳`），B 站搜索会过滤伴奏/翻唱/AI 版/短切片；仍失败多试一两次（B 站接口偶发限流时会自动刷新 WBI 会话重试） |
| 想关掉 `/唱歌` | `.env` 设 `VOICE_ENABLED=false` 并重启，指令会回复「唱歌功能现在没开」 |
| 想切换/确认说话声线（TTS） | 发 `/音色` 查看唱歌音色与两条说话声线；主人发 `/切换声线 大肥鱼` 切到视频 BV1AFpB6TEaR 同款参考音的说话声线（`dafeiyu`），或 `/切换声线 肥鱼娘` 切回鲸鱼娘参考音（`feiyuniang`）：私聊改全局默认（`data/tts/state.json`），群里只影响本群（会话 `ttsVoiceId`），`/切换声线 跟随全局` 清除本群覆盖；`/音色 大肥鱼` 仍是翻唱 `feiyu`，不要混淆。首次合成会加载/推理稍慢，同文本命中缓存秒发；若日志 `[tts]` 提示节点/模型缺失，先跑 `node scripts/fetch-tts-assets.mjs --skip-model` 再跑 `node scripts/setup-tts-nodes.mjs`（并确认大肥鱼参考音 `dafeiyu_ref.wav` 已同步到远端 `TTS_DAFEIYU_REFS_DIR`） |
| 大肥鱼声线是什么来源 | `dafeiyu` 不是 Synthesizer V HALO 官方模型，也不是开源权重：它用视频 BV1AFpB6TEaR 的 Demucs 分离人声（BGM 已比对为活跃黑江乐 BV1hXbN6VEKV，Synthesizer V 夢ノ結唱 HALO 翻唱《朋友的酒》DJ 版）作原始参考，经 Qwen3-TTS 零样本克隆生成说话参考音 `dafeiyu_ref.wav`；仅本地个人非商用、非官方，若权利人要求会移除。它与当前 `feiyuniang`（mynya/jingjing-voice）是两条独立 TTS 声线，均与 `/唱歌` 的 RVC/So-VITS 翻唱声线互不影响 |
| 想改默认说话风格 | `.env` 设 `TTS_STYLE` 为 `清晰`（默认）/`撒娇`/`温柔`/`吃醋`/`轻声`，重启机器人后生效；五种风格分别使用 `mynya/jingjing-voice` 的不同参考音做零样本克隆（不下载/不训练微调权重） |
| `/说话` 失败或混合语音太多/太少 | 看日志 `[tts]`：确认 `TTS_ENABLED=true`、`TTS_REMOTE_HOSTS` 节点可 SSH（或本地 `TTS_PYTHON`/`TTS_MODEL_DIR`/`TTS_REFS_DIR` 路径正确）、`ffmpeg` 可用（`TTS_FFMPEG`）；默认远端 CPU 推理（`TTS_DEVICE=cpu`）首次加载约 10~20 秒；普通聊天混合语音频率用 `.env` 的 `TTS_REPLY_PROBABILITY`（默认 0.15）、`TTS_REPLY_COOLDOWN_SEC`（默认 60）、`TTS_REPLY_MAX_CHARS`（默认 80）调整，设 `TTS_REPLY_ENABLED=false` 只在 `/说话` 时发语音，设 `TTS_ENABLED=false` 完全关闭说话语音且不影响 `/唱歌` |
| 想关掉说话语音（TTS） | `.env` 设 `TTS_ENABLED=false` 并重启，`/说话`、`/切换声线 大肥鱼`、`/切换声线 肥鱼娘` 会提示功能没开；`/唱歌` 的 RVC/So-VITS 翻唱完全不受影响 |
| `/唱歌全曲` 很慢或超时 | 整首需要完整分离+换声，通常 30~90 秒；超时可调 `.env` 的 `VOICE_FULL_TIMEOUT_MS`（默认 420000ms）；生成完成后同曲会缓存秒发。若 B 站返回的视频只有片段，换带「完整版/原版」或歌手名的搜索词再试 |

> 官方机器人有账号安全与内容规范约束，**个人主体不能公开发布机器人、只能拉进自己管理的群**；不要用主号去试非官方协议端（这个项目也不需要）。

---

## 目录结构

```
MyBigFeiyu/
├── src/
│   ├── index.js                 启动入口（加载 .env → 体检 → 连接 QQ 网关；READY 后写 data/bot-status.json）
│   ├── app.js                   依赖装配（配置 / 日志 / 模型 / 记忆 / Brain）
│   ├── bot-status.js            机器人运行状态文件（PID/READY/服务商，非敏感；供切换脚本确认网关就绪）
│   ├── bot-restart.js           自动重启机器人：识别旧进程、结束、后台启动、等待 READY、失败清理新进程
│   ├── config.js                .env 解析、配置默认值与校验
│   ├── logger.js                分级日志 + 密钥脱敏
│   ├── persona.js               人设预设读取/切换（frontmatter/aliases/默认表情/头像 + 热加载）
│   ├── brain.js                 消息决策、指令、记忆压缩、人设 prompt、LLM 调用
│   ├── activity.js              群聊活跃度六档预设（含极低档）、/频率 参数解析、旧五档会话迁移与生效配置
│   ├── news.js                  新闻 RSS 抓取/过滤（/今日新闻 热点、/今日核爆 AI 进展）与提示词
│   ├── weather.js               天气查询（Open-Meteo+Nominatim 全球/区县地理编码、模糊匹配、维基/必应联网搜索兜底、三天预报）
│   ├── websearch.js             联网搜索增强（关键词检测；OpenCode Console 托管搜索优先→Bing RSS 回退；缓存与结果清洗）
│   ├── vision.js                多模态图片下载/压缩/去重缓存与 image_url 图片块生成（data/media/images，自动清理；支持 VISION_ENABLED 关闭）
│   ├── image-presets.js         开源二次元画图模型预设（NoobAI-XL V-Pred 1.0 默认 / Animagine XL 4.0 备选）与 v-pred 参数
│   ├── character-lookup.js      /画图 联网角色检索：萌娘百科/维基百科 + 信息框设定解析、特征→Danbooru 标签、消歧义/排除作品本体
│   ├── image-prompt.js          画图提示词：本地确定性角色/场景标签 + LLM 标签增强/安全过滤/颜色冲突过滤/合并
│   ├── image-draw.js            画图队列服务：校验/NSFW/冷却/后台队列/超时/清理/本地或远端 SSH Python worker 调度并格式完成文案
│   ├── gpu-scheduler.js         多 GPU 任务调度器（本地 + SSH 服务器；nvidia-smi 探测空闲/显存、每卡 1 任务、空闲优先、排队/重试）
│   ├── emoji-learning.js        群友 emoji / QQ 小黄脸学习记录（解析 faceType 标签、Unicode 提取、按群/成员统计与摘要；只记录不自动贴）
│   ├── wallpaper.js             /图图 清晰壁纸搜索（中文标签映射、萌娘百科/维基百科在线译名与日文原生名提取、日系 Galgame 制作社识别、Wallhaven/Pixiv/百度/必应、分辨率校验、图片/历史持久化与去重）
│   ├── galgame-brands.js        日系 Galgame 制作社/品牌本地表（中/日/英别名与常见误读、Pixiv 日文品牌/代表作标签、百度/必应兜底词）
│   ├── earthquake.js            /地震速报（USGS 近24小时数据、统计摘要、震中地图+逐小时柱状图 PNG 绘制）
│   ├── voice.js                 /唱歌 翻唱语音（B 站热门版本识别/排序、网易云曲库兜底、Python 常驻工作进程调度、按音色/后端切换 worker（RVC / So-VITS）、SILK 编码、缓存与错误分级）
│   ├── voice-profiles.js        唱歌音色扫描/别名匹配/参数指纹（feiyu 大肥鱼 RVC、hanser RVC、yousa 泠鸢yousa So-VITS-SVC 4.1、自定义 models/<id>/）
│   ├── tts.js                   说话语音 TTS 服务（「肥鱼娘」/「大肥鱼」双声线 Qwen3-TTS 零样本克隆、远端 SSH/本地 JSON 行 worker、SILK 编码/缓存、文本清洗与普通回复混合语音判定）
│   ├── llm/opencode-client.js   OpenAI 兼容模型客户端（超时/重试/错误分级/函数工具 tools + tool_calls；按配置适配认证头/方案、附加头与会话头）
│   ├── llm/provider-presets.js  模型服务商预设（OpenCode/OpenAI/OpenRouter/DeepSeek/Gemini/通义/智谱/Azure/自定义等）与请求头适配生成
│   ├── llm/provider-switch.js   切换 .env 写入/保留注释与换行、可行性测试、失败字节级自动回滚
│   ├── memory/session-store.js  会话持久化（原子写入 JSON，含摘要与经验笔记）
│   ├── memory/chat-archive.js   本地聊天归档（按天 JSONL，串行追加 / 范围读取）
│   ├── memory/memory-analyzer.js 每小时分析归档：更新摘要 + 学习式自我改进经验笔记
│   ├── stickers/sticker-store.js 本地表情包目录加载、情绪/标签检索、去重挑选与批量 pickMany
│   ├── platform/
│   │   ├── qq-runtime.js        QQ 官方 SDK 接入 + 回复发送/降级
│   │   ├── qq-event.js          QQ 事件 → Brain 事件
│   │   └── reply-limiter.js     被动回复次数/过期跟踪（改编自 dsh-qqbot，MIT）
│   └── util/                    文本清洗、分片、会话锁、面向聊天/日志的错误脱敏（user-error.js）
├── scripts/
│   ├── doctor.js                配置体检 + 在线测试（--online / --models；显示服务商与请求头适配）
│   ├── switch-my-dafeiyu-api.mjs  交互式切换模型服务商（npm run switch-my-dafeiyu-api；自动适配请求头、隐藏输入 Key、测试失败自动回滚、成功后自动重启机器人并等待 READY，重启失败回滚并恢复原机器人）
│   ├── chat-cli.js              本地终端对话（npm run chat）
│   ├── setup-gpu-nodes.mjs      初始化 SSH GPU 节点（venv/diffusers/模型/worker 脚本；npm run setup:gpu）
│   ├── gpu-status.mjs           查看三张 GPU 卡的探测状态/占用/队列（npm run gpu:status）
│   ├── fetch-tts-assets.mjs     下载/校验 Qwen3-TTS-12Hz-1.7B-Base（约 4.5GB，ModelScope 镜像、断点续传）与 jingjing-voice 肥鱼娘参考音/署名（npm run fetch:tts）
│   ├── setup-tts-nodes.mjs      初始化 TTS 远端节点（tts-venv 依赖、worker/肥鱼娘+大肥鱼参考音同步、模型下载校验；npm run setup:tts）
│   ├── extract-dafeiyu-ref.mjs  从视频 BV1AFpB6TEaR 的 Demucs 人声轨截取大肥鱼原始参考片段（npm run extract:dafeiyu-ref）
│   ├── tts/qwen_tts_worker.py   Qwen3-TTS 常驻工作进程（JSON 行协议，按 voice_id 选择肥鱼娘/大肥鱼参考音，base64 WAV 返回，日志走 stderr）
│   ├── analyze-memory.js        手动立即分析最近 N 小时聊天归档（npm run analyze-memory）
│   ├── setup-voice.ps1          安装 /唱歌 Python 推理环境（runtime/voice-venv，含 scikit-learn）与基础模型
│   ├── setup-image.ps1          安装 /画图 diffusers 环境（复用已有 CUDA torch 或创建 runtime/image-venv）并下载模型
│   ├── fetch-image-assets.mjs   下载 NoobAI-XL V-Pred 1.0 diffusers 权重（约 6.5GB，断点续传 + SHA-256 校验，gitignored）
│   ├── image/generate.py        /画图 Python 单次渲染工作进程（diffusers SDXL + v-pred/Euler，自动显存模式/sequential 省显存/最长后台渲染）
│   ├── fetch-voice-assets.mjs   下载 FeiyuVoice-RVC、hanser 与 yousa（So-VITS-SVC 4.1）声库、So-VITS 源码/RMVPE 与 HuBERT/RMVPE 基础模型（全部校验 SHA-256）
│   ├── voice/sing_worker.py     Python 常驻工作进程：JSON 行协议；RVC 路径 HTDemucs + RVC 换声 + 混音；So-VITS 声线委托 sovits_worker（并含子任务入口）
│   ├── voice/sovits_worker.py   So-VITS 分阶段执行器：轻量父进程调度独立 HTDemucs / So-VITS 子进程，选段后混音（避免显存叠加/模型搬运崩溃）
│   ├── voice/sovits_engine.py   So-VITS-SVC 4.1 推理包装（加载 gitignored runtime/voice-sovits 源码、兼容旧 config 缺省 vec256l9、clipSeconds 强制分片调用）
│   ├── fetch-nekowhale-stickers.mjs 下载 322 张大肥鱼 GIF 表情包并校验 SHA-1
│   ├── fetch-little-whale-3d.mjs 下载社区现成 Little Whale V39 Blender 模型并校验 SHA-256（约 79.4MB，gitignored）
│   ├── apply-little-whale-3d-preset.py 为 V39 应用本机展示预设（R00 第 1 帧 + 相机 04 + 白底/采样，不改模型数据）
│   ├── open-little-whale-3d.py  由打开脚本调用：自动把 Blender 视口切到 Rendered（Cycles）并进入相机视角
├── bot/
│   ├── persona/dafeiyu.md       蓝色大肥鱼（鱼鱼）人设（默认；改编自 Bai-Cute 桌宠，MITNC-1.0）
│   ├── persona/hachimi.md       哈基米（Gemini 拟人态）人设（/修改人设 哈基米 切换）
│   ├── persona/niren.md         拟人（群友口吻）人设（/切换人设 拟人；按群学习 speechStyle 模仿本群口吻）
│   ├── persona/NOTICE.md        人设来源、署名与许可
│   ├── assets/avatar.png        可爱大肥鱼头像（640×640，由上游 regular.png 去底合成）
│   ├── assets/personas/hachimi/ 哈基米紫猫猫娘头像（640×640）、NOTICE.md（CC BY-NC-SA 4.0 署名链）
│   ├── assets/geo/              ne_110m_land.geojson（Natural Earth 公有领域世界陆地轮廓，用于 /地震速报 绘图）与 NOTICE.md
│   ├── assets/voice/            ATTRIBUTION.md（/唱歌 大肥鱼/hanser/泠鸢yousa 声库来源、许可与第三方组件；models/feiyuniang/refs 与 models/dafeiyu/refs 为 gitignore 的 TTS 参考音 + NOTICE.md，models/ 其余为本地翻唱权重）
│   ├── assets/big-blue-fish/    上游立绘/冬装/图标/预览图/动作清单/人设原文与许可；3d/ 社区现成 Little Whale V39 Blender 模型说明、预览图、许可（.blend 本地按需下载）
│   │   └── animations/          （gitignore）完整 440 段 WebM，按需运行脚本下载
│   ├── assets/stickers/nekowhale/ 大肥鱼表情包（322 张）catalog.json + ATTRIBUTION.md；gif/（gitignore，按需脚本下载）
│   ├── assets/stickers/hachimi/ 哈基米/Gemini猫猫娘表情包（188 张）catalog.json + ATTRIBUTION.md；media/（gitignore，本地保存）
│   ├── assets/stickers/nailong/ 奶龙/奶蛙表情包（1494 张）catalog.json + ATTRIBUTION.md；media/（gitignore，本地保存）
│   ├── assets/stickers/weiwei/  维维/张维为/VV表情包（433 张）catalog.json + ATTRIBUTION.md；media/（gitignore，本地保存）
│   ├── assets/stickers/ruileme/ 瑞了么/瑞幸联动表情包（87 张）catalog.json + ATTRIBUTION.md；media/（gitignore，本地保存）
│   ├── assets/stickers/otto/    电棍表情包（33 张）catalog.json + ATTRIBUTION.md；media/（gitignore，本地保存）
│   └── assets/stickers/kaguya/  超时空辉夜姬表情包（617 张）catalog.json + ATTRIBUTION.md；media/（gitignore，本地保存）
├── test/                        node:test 离线单测（无需网络/真实凭证）
├── docs/                        平台配置、OpenCode 配置、架构、启动清单、来源说明
├── scripts/fetch-big-blue-fish-animations.ps1  按需拉取完整角色动作包
├── third_party/licenses/        三方许可原文
├── .env.example                 环境变量模板
├── CREDITS.md                   引用与致谢
└── LICENSE
```

---

## 许可与致谢

- 本项目自有代码：MIT（见 [LICENSE](LICENSE)）——**不覆盖**下述第三方素材/人设。
- QQ 协议层：**[@tencent-connect/qqbot-nodejs](https://github.com/tencent-connect/qqbot-nodejs)**（MIT，© 2026 Tencent Connect）官方 SDK。
- 回复限额/分片思路改编自 **[tencent-connect/dsh-qqbot](https://github.com/tencent-connect/dsh-qqbot)**（MIT）。
- **当前蓝色大肥鱼人设 + 立绘/图标/预览图/动作清单**：搬运并改编自 **[Bai-Cute/big-blue-fish-desktop-pet](https://github.com/Bai-Cute/big-blue-fish-desktop-pet)**（**MIT + NO CLAUDE License / MITNC-1.0**，© 2026 Bai-Cute；包含 NO CLAUDE 第 2 节，再分发/衍生必须保留）。角色动画来源 **[PC2005-cloud/dsh-pet](https://github.com/PC2005-cloud/dsh-pet)**（MIT，© 2026 PC2005-cloud）。
- **大肥鱼 3D 模型（`bot/assets/big-blue-fish/3d/`，社区现成开源模型，不属于 Bai-Cute 上游）**：**[AconHol/little-whale-3d](https://github.com/AconHol/little-whale-3d)** 的 **Little Whale V39**（[Release v39](https://github.com/AconHol/little-whale-3d/releases/tag/v39)，2026-12-21；Blender 5.2 LTS；1,706 个可编辑网格、1,143,263 面、159 根骨骼、24 个 NPR 材质、16 条动作、女仆装+冬装双季节换装）。**许可：CC BY-NC-SA 4.0（署名 - 非商业性使用 - 相同方式共享）**，**严禁商业使用**，再分发/修改须保留署名与相同许可，并保留 `LICENSE`、`THIRD_PARTY_NOTICES.md` 与模型内置 `CREDITS` 文本块。原始角色「溟月」：**上善无形**；女仆版二次设计：**ZipZipPipe**；冬装设定：**波波鱼中单**；社区 Q 版设定与神态参考：**YunYueSama**（`codex-deepseek-pet`）；AI 辅助改编与基础六视图整理：**xiaoweigen**（`deepseek-dafeiyu-assets`）。模型约 79.4MB，不随 Git 分发，用 `node scripts/fetch-little-whale-3d.mjs` 按 SHA-256 下载；本地 `.blend` 仅另存了展示预设（默认 `R00` 原画对照第 1 帧 + 相机 `04`，官方原始文件备份为 gitignored 的 `LittleWhale_V39.original.blend`）；**必须用 Rendered（Cycles）视口/F12 查看，Solid 模式不显示眼睛渐变与高光**；详见 [`bot/assets/big-blue-fish/3d/README.md`](bot/assets/big-blue-fish/3d/README.md)。
- **大肥鱼表情包（322 张 GIF）**：整理自 **[Loping151/dsh-nekowhale-stickers](https://github.com/Loping151/dsh-nekowhale-stickers)**（知识库 CC BY-NC 4.0，代码 Apache-2.0）；表情包作者 **可以叫我云大人 / 雾雪**（[Bilibili](https://space.bilibili.com/103739) · [kiriyuki.com](https://kiriyuki.com)）；大肥鱼形象基于 **ZipZipPipe** 与 **上善无形**。表情 GIF 与知识数据**仅限非商业分享**并须保留署名与链接，详见 [`bot/assets/stickers/nekowhale/ATTRIBUTION.md`](bot/assets/stickers/nekowhale/ATTRIBUTION.md)。
- **电棍（Otto）表情包（33 张）**：直播切片与网络二创梗图，部分来自 **[CandaceZcc/otto-pet](https://github.com/CandaceZcc/otto-pet)**（视觉素材 CC BY-NC-SA 4.0）与 **[WorseFive/Clover_Database](https://github.com/WorseFive/Clover_Database/tree/main/otto)**（标注来源 gengtu.net），其余来自公开网络检索。**仅限个人非商业使用，版权归原作者/权利人所有**；媒体文件不随 Git 分发，详见 [`bot/assets/stickers/otto/ATTRIBUTION.md`](bot/assets/stickers/otto/ATTRIBUTION.md)。
- **超时空辉夜姬表情包（617 张）**：2026 年动画电影《超时空辉夜姬》（超かぐや姫！）相关表情包/动图，整理自哔哩哔哩公开专栏与 opus 合集（如 cv45161921、cv45162022、cv46122505、cv45386211、cv45088548 及多个 GIF 表情包合集等）。**角色与画面版权归电影制作委员会、原作者及各位整理者所有，仅限个人非商业本地使用**；媒体文件不随 Git 分发，详见 [`bot/assets/stickers/kaguya/ATTRIBUTION.md`](bot/assets/stickers/kaguya/ATTRIBUTION.md)。
- **哈基米 / Gemini 猫猫娘表情包（188 张）与哈基米头像**：角色原设归 **ZipZipPipe（胖次狐）** 所有；动态 GIF（166 张）来自 **[YuAiXi0914/gemini-catgirl-stickers](https://github.com/YuAiXi0914/gemini-catgirl-stickers)**（外观图层 Gemini 4 Neon / ChatGPT 6.2sol，基础骨架与预设动作 EmoteLab CoffeeBean）；静态 PNG（22 张）来自 **[Pixel-fish-123/gemini-catgirl-stickers](https://github.com/Pixel-fish-123/gemini-catgirl-stickers)**（作者 Pixel_fish，**CC BY-NC-SA 4.0**）；形象立绘/头像参考 **[StevenYang37/dsh-gemini-cat-theme](https://github.com/StevenYang37/dsh-gemini-cat-theme)** 与 **ApprenTice** 的 Gemini 二创（**CC BY-NC-SA 4.0**）。**仅限个人非商业使用**，媒体文件不随 Git 分发，详见 [`bot/assets/stickers/hachimi/ATTRIBUTION.md`](bot/assets/stickers/hachimi/ATTRIBUTION.md) 与 [`bot/assets/personas/hachimi/NOTICE.md`](bot/assets/personas/hachimi/NOTICE.md)。
- **天气数据**：`/天气` 使用 **[Open-Meteo](https://open-meteo.com/)** 免费天气与地理编码 API（数据许可 CC BY 4.0，回复中保留「数据来源：Open-Meteo」署名）；地名兜底使用 **[OpenStreetMap Nominatim](https://nominatim.openstreetmap.org/)**（© OpenStreetMap contributors，ODbL）、**[维基百科](https://zh.wikipedia.org/)**（CC BY-SA）与必应搜索结果摘要；本项目不存储离线天气数据。
- **图图 / 高清壁纸搜索**：`/图图` 通过 **[Wallhaven](https://wallhaven.cc/)** 公开 API（仅 SFW、中文标签映射为英文 tag）、**[Pixiv](https://www.pixiv.net/)**（识别画师名后读取公开画师作品列表与详情，仅取 SFW 插画；画师与作品版权归画师/权利人所有）、**百度图片搜索**与**必应图片搜索**联网检索清晰壁纸图片；未收录的中文角色/作品名会实时查询 **[萌娘百科](https://zh.moegirl.org.cn/)**（优先，二次元为主，摘要与信息框外文名/本名）与 **[维基百科](https://zh.wikipedia.org/)**（英文跨语言链接，CC BY-SA）提取英文/罗马字译名用于检索（不存储百科正文，译名缓存 24 小时）；检索结果与下载图片版权归原作者/原网站所有，本项目仅做个人非商业本地下载与转发（保存在 gitignored 的 `data/image-search/`，并记录 `history.json` 以免重复发送；图片最多保留 7 天或 100 张），回复中标注来源页面链接，Pixiv 作品会附作品页链接；如原作者或权利人要求可删除对应本地文件。
- **说话语音（TTS：/说话、/切换声线 大肥鱼 / 肥鱼娘）**：底模 **[Qwen3-TTS-12Hz-1.7B-Base](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base)**（ModelScope 镜像 `Qwen/Qwen3-TTS-12Hz-1.7B-Base`，约 4.5GB，**Apache-2.0**，Copyright Alibaba Cloud / Qwen Team），权重 gitignored、由 `scripts/fetch-tts-assets.mjs` 下载并校验 SHA-256；推理依赖 `qwen-tts 0.1.1`、`transformers 4.57.3`、`accelerate`、`librosa`、`soundfile`、`sox`、`onnxruntime`、`einops`、`torch/torchaudio` 等各自上游开源许可组件，语音输出由 `ffmpeg` 转 PCM + `silk-wasm` 编码 SILK；仅限个人非商业娱乐使用。内置参考音：**肥鱼娘（feiyuniang）**来自视频 **[BV1Uh2wzXEVF《鲸鱼娘终版声音模型已开源！情绪丰富真实！》](https://www.bilibili.com/video/BV1Uh2wzXEVF/)** 对应的 **[mynya/jingjing-voice](https://github.com/mynya/jingjing-voice)**（作者 **B站 @萌音nya**，固定 commit `b5d3928c58bcfbe36bd8af37e52dd6034be709d2`，5 套参考音；本项目未使用任何微调权重，仅零样本克隆并保留署名与 `NOTICE.md`）；**大肥鱼（dafeiyu）**的参考音提取/派生自视频 **[BV1AFpB6TEaR](https://www.bilibili.com/video/BV1AFpB6TEaR/)** 的 Demucs 分离人声——经音乐指纹/色度比对，该视频 BGM 是活跃黑江乐 **[BV1hXbN6VEKV](https://www.bilibili.com/video/BV1hXbN6VEKV/)** 使用 **Synthesizer V 夢ノ結唱 HALO** 翻唱的《朋友的酒》DJ 版（HALO 为商业歌声合成声库，本项目**不包含**其官方模型/权重，也不声称这是大肥鱼 TTS 开源权重；仅取 54.8–62.0s 分离人声经 Qwen3-TTS 零样本克隆生成说话参考音 `dafeiyu_ref.wav`，仅本地个人非商用，非官方/非本人授权，若权利人要求会移除）。参考音均放在 gitignored 的 `bot/assets/voice/models/feiyuniang/refs`、`bot/assets/voice/models/dafeiyu/refs` 或远端 `~/mybigfeiyu-gpu/tts/`，不随仓库分发；详见 [`CREDITS.md`](CREDITS.md) 第 17 节、`bot/assets/voice/models/feiyuniang/NOTICE.md` 与 `bot/assets/voice/models/dafeiyu/NOTICE.md`。
- **地震数据与绘图**：`/地震速报` 使用 **[USGS Earthquake Hazards Program](https://earthquake.usgs.gov/)** 公开 GeoJSON 数据（美国政府公开数据/公有领域）；世界地图陆地轮廓来自 **[Natural Earth](https://www.naturalearthdata.com/)**（Public Domain，详见 `bot/assets/geo/NOTICE.md`）；PNG 绘图使用 `sharp`（Apache-2.0）。
- **本地二次元画图（`/画图`）**：默认权重 **[Laxhar/noobai-XL-Vpred-1.0](https://huggingface.co/Laxhar/noobai-XL-Vpred-1.0)**（NoobAI-XL V-Pred 1.0，基于 Illustrious-XL / SDXL 的 v-prediction 动漫模型；模型许可是 **Fair AI Public License 1.0-SD + NoobAI 附加条款**，**禁止任何商业化使用（含把模型或生成结果用于商业产品/收费服务）**，仅限个人非商业使用；权重约 6.5GB 不随 Git 分发，由 `scripts/fetch-image-assets.mjs` 校验下载到 gitignored 目录，可删除；模型卡：<https://huggingface.co/Laxhar/noobai-XL-Vpred-1.0>）；推理使用 **[Hugging Face Diffusers](https://github.com/huggingface/diffusers)**（Apache-2.0）、**PyTorch**（BSD-3-Clause）等开源组件。角色检索参考萌娘百科/维基百科公开条目，生成图是 AI 二创同人插画，角色/作品版权仍归原作者与权利方，请勿当作官方图或商业使用。
- **奶龙 / 奶蛙表情包（1494 张）**：本地收集的奶龙、奶蛙（Naiwa）社区表情包（327 GIF + 519 WebP + 496 JPG + 152 PNG，约 394 MB）；主要来自 **[fisher-byte/NaiwaHub](https://github.com/fisher-byte/NaiwaHub)** 公开社区档案（[naiwahub.com](https://naiwahub.com/zh)）1479 张，以及 **[Nailong-Studio/NaiWa-Wallpaper](https://github.com/Nailong-Studio/NaiWa-Wallpaper)** 去重后 15 张（含奶蛙艺术圣殿自制 MIT 素材与 TarelX/Milk-Frog MIT 素材）。**奶龙角色版权归原权利人所有，奶蛙为社区二创形象；仅限个人非商业本地使用**，媒体文件不随 Git 分发，详见 [`bot/assets/stickers/nailong/ATTRIBUTION.md`](bot/assets/stickers/nailong/ATTRIBUTION.md)。
- **维维 / 张维为（VV）表情包（433 张）**：本地收集的「维维 / 张维为（VV）」表情包（428 PNG + 3 JPG + 1 GIF + 1 WebP，约 32.7 MB），来自 **[ArtichoKaleyard/VVQuest](https://github.com/ArtichoKaleyard/VVQuest)**（README 标注数据来源知乎回答）与 **[HMSRenown/MemeMeow](https://github.com/HMSRenown/MemeMeow)** 默认资源包，按 SHA-256 去重合并；节目截图、肖像与二创配字版权归原权利人及各位二创作者所有，**仅限个人非商业本地娱乐使用**，媒体文件不随 Git 分发，详见 [`bot/assets/stickers/weiwei/ATTRIBUTION.md`](bot/assets/stickers/weiwei/ATTRIBUTION.md)。
- **瑞了么 / 瑞幸联动表情包（87 张）**：逐帧提取自 B 站视频 **[BV1TYycz1Eq3《瑞了吗？请你喝！大家一起瑞幸联动表情包合集！》](https://www.bilibili.com/video/BV1TYycz1Eq3/)**（UP 主 可莉小朋友，uid 45591045），按出场顺序裁去黑边保存为 `rlm-001.jpg`~`rlm-087.jpg`（高 720px，约 12.5 MB）；视频简介标注 Sandrone 原图及变体灵感来自 **[X @SavedClickGI status/2130975474285457503](https://x.com/SavedClickGI/status/2130975474285457503)**、标题灵感来自 `BV1Kz4y1V7VA`。角色与素材版权归米哈游、瑞幸咖啡、B 站 UP 主及原作者等权利人所有，本项目无关联；**仅限个人非商业本地使用**，媒体文件不随 Git 分发，详见 [`bot/assets/stickers/ruileme/ATTRIBUTION.md`](bot/assets/stickers/ruileme/ATTRIBUTION.md)。
- **翻唱语音（/唱歌）**：**音源优先 B 站**（WBI 搜索+音乐分区/热门版本识别，支持「雨爱司风版 → 司凤版」这类 B 站流行二创版本；源音频版权归原上传者/唱片公司/歌手所有，仅按需临时下载到 gitignored 工作目录，处理后缓存于 `data/voice/`）；B 站无可信音乐候选或失败时回退**网易云音乐公开搜索/匿名外链**（不登录、不保存 Cookie，仅取免费可播曲目，VIP/伴奏/无关条目自动跳过；歌曲版权归原权利人所有，仅临时下载处理不存储曲库）。**泠鸢yousa 声线（`yousa`，可切换）**来自 Hugging Face **[yousaforever/yousa_so-vits-svc4.1_v1](https://huggingface.co/yousaforever/yousa_so-vits-svc4.1_v1)**（So-VITS-SVC 4.1，iteration 569；训练数据 [yousaforever/yousa_data_0](https://huggingface.co/datasets/yousaforever/yousa_data_0) 约 138 分钟 / 约 50 首 2016–2022 年歌曲切片，模型/数据集仓库标注 GPL-3.0），推理使用 **[So-VITS-SVC 4.1-Stable](https://github.com/svc-develop-team/so-vits-svc)**（commit `730930d3...`，**AGPL-3.0**；源码与 RMVPE 基频模型由脚本下载到 gitignored 的 `runtime/voice-sovits/`，不随仓库分发）及 ContentVec/HuBERT 基础模型。该模型为**第三方粉丝二创**，训练素材来自网络收集的泠鸢yousa 歌曲音频，**未取得泠鸢yousa 本人、创作组/官方或相关权利人的授权/背书**；仅按需求在本地**个人非商业**自用，不公开分发权重/源码、不商用、不冒充本人或官方；如权利人要求会删除本地文件。泠鸢yousa 官方 DiffSinger 声库（当前 V1.7，CC BY-NC-SA 4.0）面向 MIDI+歌词的歌声合成，不能直接对任意歌曲音频换声，故 `/唱歌` 的 `yousa` 声线采用 So-VITS-SVC 4.1；详见 [`bot/assets/voice/ATTRIBUTION.md`](bot/assets/voice/ATTRIBUTION.md)。**默认 hanser 声线**来自 Hugging Face **[Ranzee/SilverWolf](https://huggingface.co/Ranzee/SilverWolf)**（`SilverWolf.zip`；元数据标题 Silver Wolf CN / Honkai Star Rail / CV hanser，RVC v2 40k 275 epochs；镜像 `jsnsbsbjwj/SilverWolf`）。该模型为**第三方粉丝二创**，训练素材来自游戏角色台词（角色/CV 权利归米哈游、hanser 等权利人所有），**未取得 hanser 本人或官方授权**；本项目仅按需求在本地**个人非商业**自用（个人翻唱娱乐），不公开分发权重、不商用、不冒充；权重不随 Git 分发，由脚本下载到 gitignored 目录。参考同款听感来自 B 站 **[BV11GsK6REZS《这一口吃了几个hanser？》](https://www.bilibili.com/video/BV11GsK6REZS)**（仅作听感参考，未下载/再分发其音频）。**大肥鱼声线（feiyu，可切换）**为 **[Esmerubphire/FeiyuVoice-RVC](https://huggingface.co/Esmerubphire/FeiyuVoice-RVC)**（W61 / v2 权重 + v1 索引；原始音频素材来自 B 站 UP 主 **星落落_oi**，发布页说明训练素材已获授权用于声库训练；模型与索引**不提供统一开源/商业许可，仅限个人非商业使用**并需保留署名/分布说明）。参考音色视频为 B 站 **[BV1Baxj61ESa《【AI翻唱】雨爱（司凤版）· 大鲸鱼版》](https://www.bilibili.com/video/BV1Baxj61ESa/)**（UP 主 美味的肥鱼饭团，原曲音频二创来源 BV1faak6AEzm、原唱杨丞琳；本项目未下载/再分发参考视频音频）。推理使用 **HTDemucs**（`demucs`，MIT，模型来自 `adefossez/HTDemucs`）、**rvc-python** 0.1.5 与 ContentVec/HuBERT、RMVPE 基础模型（来自 `Daswer123/RVC_Base`，各自遵循上游许可）、**So-VITS-SVC 4.1-Stable**（AGPL-3.0，仅运行时下载到 gitignored 的 `runtime/voice-sovits/`）与 yxlllc/RMVPE、`scikit-learn`、`silk-wasm`（MIT）等；歌曲源音频通过 B 站/网易云公开接口按需临时下载，版权归原权利人所有。详见 [`bot/assets/voice/ATTRIBUTION.md`](bot/assets/voice/ATTRIBUTION.md) 与 [`CREDITS.md`](CREDITS.md)。
- 历史版本（v0.1）人设曾改编自 **[whyever77/dafeiyu-astrbot](https://github.com/whyever77/dafeiyu-astrbot)**（MIT）；该版本已保留在 Git 历史中。
- 完整清单、许可原文与「大肥鱼」非官方声明见 **[CREDITS.md](CREDITS.md)**。

> 本项目与腾讯、深度求索（DeepSeek）、OpenCode 均无隶属或背书关系；使用 QQ 官方 API、OpenCode API 需遵守各自服务条款。
