# 模型 API 配置指南（OpenCode / OpenAI 兼容）

MyBigFeiyu 通过 **OpenAI 兼容的 `/chat/completions`** 调用模型，默认对接 OpenCode 的 API 网关，也可切换为 OpenAI 官方、OpenRouter、DeepSeek、Gemini、通义千问、Azure OpenAI 或任意兼容接口。
你的 API Key 只放在本机 `.env`，由程序直接发往你配置的模型网关，不经过 QQ。为兼容旧配置，环境变量名都沿用 `OPENCODE_*` 前缀（`OPENCODE_API_KEY` 即当前服务商的 Key）。

> 接口地址与可用模型可能随 OpenCode 更新；以下为 2026-12-21 查询到的官方文档信息，以 [OpenCode Docs](https://opencode.ai/docs/) 与控制台为准。
> `npm run doctor -- --online` / `--models` 会实际请求并给出诊断。

## 0. 交互式切换服务商（推荐；改用 OpenAI 等）

```powershell
npm run switch-my-dafeiyu-api
```

脚本流程：

1. 列出服务商预设（OpenCode、OpenAI 官方、OpenRouter、DeepSeek、Gemini、通义千问、Kimi、智谱、硅基流动、Groq、Together、Fireworks、xAI、Mistral、Azure OpenAI、自定义 OpenAI 兼容网关），输入编号或名称选择。
2. 确认 Base URL 与模型名（OpenAI 默认 `https://api.openai.com/v1` + `gpt-4o-mini`；Azure 填部署地址与部署名；自定义网关可自定义认证头/方案/附加头/会话头）。
3. **按服务商自动适配请求头**：OpenAI/DeepSeek 等用 `Authorization: Bearer <Key>`；Azure 用 `api-key: <Key>`（不拼 Bearer）；OpenRouter 自动附带 `HTTP-Referer` / `X-Title`；仅 OpenCode 发送 `x-opencode-session` 会话头。脚本会打印将要发送的请求头方案（Key 始终脱敏）。
4. 输入 API Key：终端中输入**不回显**，也不会写入日志或命令行参数；同服务商重配时可直接回车沿用旧 Key。
5. 写入 `.env`（保留其它配置、注释与换行风格）后，立即用新配置真实请求一次 `chat/completions` 测试可行性。
6. **测试失败自动回滚**：恢复切换前的 `.env`（字节级，含原 OpenCode API 配置），打印失败原因与排查提示并以非零码退出。
7. **API 测试通过后自动重启机器人**：识别当前运行的机器人进程（支持旧版相对路径启动的 `node src/index.js` 与新版绝对路径启动），结束旧进程，后台启动新进程并等待 QQ 网关真正 `READY`（读取 `data/bot-status.json`，兼容 `[qq] 已就绪（READY）` 日志）；新配置立即生效。
8. **重启失败也会回滚**：若新进程提前退出或等待 READY 超时，会清理新进程、恢复原 `.env`；若切换前机器人在运行，则用原配置重新启动并等待 READY，最后以非零码退出。成功时显示新 PID、替换的旧 PID 与 READY 状态。

只想更新配置不自动重启（例如稍后手动启动）可加 `--no-restart`；用 `--dotenv` 操作非项目根目录的配置文件时也不会自动重启机器人。

可选高级参数：`--provider <编号/ID>`、`--base-url <URL>`、`--model <名称>`、`--dotenv <路径>`、`--no-restart`（`--help` 查看）。脚本只会修改 `.env` 的模型配置相关键；切换服务商/地址/主模型时会一并清空 `OPENCODE_JUDGE_MODEL` / `OPENCODE_SUMMARY_MODEL`，避免沿用旧服务商的模型名。

## 1. 获取 Key

1. 打开 [OpenCode Console](https://opencode.ai/console) 登录并选择套餐（Go / Go Plus / Go Teams，或 Zen 按量余额）；
2. 在 Console 创建 API Key（形如 `sk-...` 或 `oc_sk_...`，以控制台为准），复制到 `.env`：

   ```dotenv
   OPENCODE_API_KEY=你的Key
   ```

Key 只应保存在本机 `.env`；不要贴到 QQ、聊天群、Issue 或截图里。`doctor` 和日志只会显示脱敏后的形式。

## 2. 选择接口地址（`OPENCODE_BASE_URL`）

程序会拼接 `/chat/completions`；如果你填的地址已经以 `/chat/completions` 结尾，则原样使用。

| 套餐 / 场景 | Base URL | 最终请求地址 |
|---|---|---|
| **OpenCode Go / Go Plus / Go Teams（推荐填写）** | `https://opencode.ai/inference/go/openai/v1` | `https://opencode.ai/inference/go/openai/v1/chat/completions` |
| OpenCode Go（旧文档地址） | `https://opencode.ai/zen/go/v1` | 可能仍可用，优先用上面的 `inference/go/openai/v1` |
| OpenCode Zen（按量） | `https://opencode.ai/zen/v1` | `https://opencode.ai/zen/v1/chat/completions` |
| Console inference 新端点（按量） | `https://opencode.ai/inference/openai/v1` | `.../inference/openai/v1/chat/completions` |
| 其它 OpenAI 兼容网关 | 例如 `https://api.example.com/v1` | `.../v1/chat/completions` |

> 说明：不同套餐/Key 对应的网关不同（Go 走 `/inference/go/...`，按量 Zen 走 `/zen/v1` 或 `/inference/openai/v1`）。
> 如果 `doctor` 返回 404，先换下表中另一条地址并配合 `--models` 验证；返回 401 则是 Key 不对或没有该套餐权限，换地址无效。改用其它服务商直接运行 `npm run switch-my-dafeiyu-api`，无需手动改这些字段。

### 请求头适配（通常不用手改）

程序根据 `OPENCODE_PROVIDER` 预设自动决定请求头；`npm run switch-my-dafeiyu-api` 会把对应值显式写入 `.env`，也可手动覆盖：

| 变量 | 说明 |
|---|---|
| `OPENCODE_PROVIDER` | 预设 ID：`opencode`（默认）/ `openai` / `openrouter` / `deepseek` / `gemini` / `dashscope` / `moonshot` / `zhipu` / `siliconflow` / `groq` / `together` / `fireworks` / `xai` / `mistral` / `azure-openai` / `custom` |
| `OPENCODE_AUTH_HEADER` | 认证请求头名称，默认 `Authorization`；Azure 为 `api-key` |
| `OPENCODE_AUTH_SCHEME` | 认证方案，默认 `Bearer`（发送 `Authorization: Bearer <Key>`）；留空或写 `raw` 表示直接把 Key 放在认证头里（Azure `api-key: <Key>`） |
| `OPENCODE_EXTRA_HEADERS` | 附加请求头 JSON 对象（如 OpenRouter 的 `{"HTTP-Referer":"...","X-Title":"MyBigFeiyu"}`）；省略时用预设默认值，写空表示不发送 |
| `OPENCODE_SESSION_HEADER` | 会话标识请求头；OpenCode 预设为 `x-opencode-session`，其它服务商预设为空（不发送） |

> 省略这些变量时，程序按 `OPENCODE_PROVIDER` 预设自动适配（旧 `.env` 没有 `OPENCODE_PROVIDER` 时按 OpenCode：Bearer + `x-opencode-session`）。带 `?api-version=` 等查询串的地址（如 Azure 部署地址）会把 `/chat/completions` 插在查询串之前并保留查询串。OpenRouter/自定义网关的模型 ID 以服务商控制台为准。

### Go 套餐额外要点

- **模型名**：请求体里的 `model` 用原始模型 ID，如 `deepseek-v4.1-flash`（**不要**带 `opencode-go/` 前缀——那是 OpenCode 客户端配置里用的写法，不是 API 字段值）。
- **会话标识**：Go 文档要求客户端发送稳定的 `x-opencode-session` 头优化路由/缓存。本程序会自动按 QQ 私聊/群聊生成稳定、不可逆的会话 ID（`mybigfeiyu-<hash>`）并随每次聊天、摘要、判断请求发送；不暴露 openid。
- **客户端标识**：Go 要求客户端使用自己的 User-Agent；本程序发送 `MyBigFeiyu/0.1.0`。
- **隐私/地区设置**：Go 文档默认阻止会训练数据的付费端点，允许地区为欧洲与美国；未保存隐私设置的工作区对来自中国的请求也允许 Global。DeepSeek V4.1 Flash / V4 Pro 等模型可在 Console → **Settings › Privacy → Regions** 选择 **Global** 后使用。如遇 403/地区错误，先去这里检查。
- **用量额度**：Go 是 $10/月订阅，模型共享额度：5 小时窗口 20%、每周 50%、每月重置；超出后可用免费模型或在 Console 开启 Use balance 走余额。
- ⚠️ **使用边界**：OpenCode Go 官方定位是给 OpenCode 及其他 **coding agent** 类型的请求，并会监控滥用。把它用于长期群聊陪伴机器人可能被认为偏离用途而有被限流/风控的风险；如果只是小范围自用可先用，若发现限流或希望长期稳定，建议换 OpenCode Zen 按量 / 其它 OpenAI 兼容 API。程序本身只按标准 OpenAI 兼容协议调用，换服务只需改 `.env` 的 `OPENCODE_BASE_URL` / `OPENCODE_MODEL` / `OPENCODE_API_KEY`。

### Go 可用的常见模型 ID（2026-12 文档，供参考；以实际 `--models` 为准）

| 模型 | 模型 ID（填 `OPENCODE_MODEL`） | 备注 |
|---|---|---|
| DeepSeek V4.1 Flash 1214 | `deepseek-v4.1-flash` | **默认**，Go 额度约 $100/月，性价比高 |
| DeepSeek V4.1 Flash Fast | `deepseek-v4.1-flash-fast` | Go 额度约 $20/月 |
| DeepSeek V4 Pro | `deepseek-v4-pro` | Go 额度约 $15/月，较强但更贵 |
| GLM-5.3 Flash | `glm-5.3-flash` | 便宜，适合当判断/摘要辅助模型 |
| Hy4 flash | `hy4-flash` | 高请求额度（约 60,700 次/5 小时） |
| Qwen3.8 Flash | `qwen3.8-flash` | 便宜快速 |
| Kimi K3 / K3.1 Pro | `kimi-k3` / `kimi-k3.1-pro` | Go 额度较低 |
| MiniMax M3.1 Flash / M3 | `minimax-m3.1-flash` / `minimax-m3` | 备选 |

> 不要填 `opencode-go/deepseek-v4.1-flash` 这种带前缀的值；不要选免费模型（`-free`），那会走免费额度/每日上限而不是 Go 订阅。

## 3. 选择模型

- 默认值：`deepseek-v4.1-flash`。
- **模型 ID 必须与你的网关/控制台一致**，不同网关或套餐可能使用不同的模型 ID；不要凭印象写。
- 列出当前地址可用的模型：

  ```powershell
  npm run doctor -- --models
  ```

  （Go 端点下程序会请求 `https://opencode.ai/inference/go/v1/models`，对应官方模型列表接口。）

- 可选的两个辅助模型：

```dotenv
# 「不 @ 自动接话」时判断要不要插话，建议便宜/快的模型；留空用主模型
OPENCODE_JUDGE_MODEL=
# 上下文超限时压缩长期记忆；留空用主模型
OPENCODE_SUMMARY_MODEL=
```

Go 用户例：`OPENCODE_JUDGE_MODEL=glm-5.3-flash`（或 `hy4-flash`），主模型保持 `deepseek-v4.1-flash`。

## 3.1 多模态 / 图片理解（群友上下文图片）

开启后（默认开启）大肥鱼可以直接看到群友/私聊发来的图片画面，而不再只看到 `[图片]` 文字标记：

- **覆盖范围**：当前消息图片、引用/回复消息图片（`message_type=103` 的 `msg_elements` 附件）、以及最近群聊上下文里群友发过的图片（未 @ 机器人时也会缓存，之后 @ 提问「刚才那张图是什么」可以读到）。
- **处理流程**：从 QQ 官方入站附件 URL 下载 → 跳过非图片/失败附件 → `sharp` 旋转/缩放/压缩为 JPEG（最长边默认 1280，白底）→ 按 SHA-256 去重保存到 gitignored 的 `data/media/images/` → 生成 OpenAI 兼容的 `content: [{type:'text',...},{type:'image_url',image_url:{url:'data:image/jpeg;base64,...'}}]` 消息块。
- **上下文预算**：每次模型请求按最新消息优先，最多附带 `VISION_MAX_CONTEXT_IMAGES` 张图片（默认 4；超出预算的旧消息仍保留 `[图片]` 文本标记，不附图）。
- **视觉模型**：留空 `OPENCODE_VISION_MODEL` 时用主模型 `OPENCODE_MODEL`；主模型只支持文本（例如部分文本模型）时请改用支持视觉的模型/服务商，或设置 `OPENCODE_VISION_MODEL`（与主模型共用当前服务商 base URL/Key）。带图请求会传 `model=OPENCODE_VISION_MODEL`。
- **自动回退**：如果模型接口返回 400/BAD_REQUEST 拒绝图片输入，程序会自动去掉图片块用纯文本重试（并重写提示词明确告知模型本轮图片没有传到），机器人仍能正常聊天；日志会出现 `[vision] 模型接口拒绝图片输入`。若群友发图后机器人仍说看不到图，看这条日志或 `/status` 的「图片理解」状态。
- **开关/清理**：`VISION_ENABLED=false` 完全不下载图片、只保留 `[图片]` 文字标记；图片缓存默认保留 7 天、最多 300 张，自动清理旧图；缓存图片不会提交到 Git。

| 变量 | 默认 | 说明 |
|---|---|---|
| `VISION_ENABLED` | `true` | 是否下载并读取群友图片上下文 |
| `OPENCODE_VISION_MODEL` | 空 | 视觉模型 ID（别名 `VISION_MODEL`）；留空使用主模型 |
| `VISION_MAX_CONTEXT_IMAGES` | `4` | 每次请求最多附带最近 N 张上下文图片（0~16，0 等于不附图/不缓存） |
| `VISION_MAX_IMAGE_BYTES` | `10485760` | 单张图片下载大小上限（字节，约 10MB） |
| `VISION_MAX_DIMENSION` | `1280` | 压缩后最长边像素（256~4096） |
| `VISION_DOWNLOAD_TIMEOUT_MS` | `15000` | 单张图片下载超时（毫秒） |
| `VISION_CACHE_MAX_AGE_DAYS` / `VISION_CACHE_MAX_FILES` | `7` / `300` | 本地缓存保留天数 / 最多文件数 |

> 说明：图片读取依赖支持 OpenAI Chat Completions 视觉格式（`image_url` data URL）的模型。历史旧会话中只有 `[图片]` 标记的记录无法补回原图，开启后新收到的图片才会进入上下文缓存。若只想省流量/隐私优先，可将 `VISION_ENABLED=false`。

### 多模态与 `/画图` 的关系

- `/画图` 的**联网检索真实动漫角色**（萌娘百科/维基百科摘要 + 萌娘百科信息框发色/瞳色/萌点/外文名/作品/性别等）和**本地 NoobAI-XL V-Pred 1.0 后台渲染**不依赖对话 API 的图片输入/输出能力，绘图推理在本地 Python diffusers 完成。
- 当 `IMAGE_LLM_PROMPT=true`（默认）时，`/画图` 会额外调用一次当前对话模型（`OPENCODE_MODEL`，`purpose=image-prompt`）把已联网核对的角色设定+主题整理成更准确的 Danbooru 标签；模型不可用/返回非法 JSON 时自动回退本地确定性提示词，不影响出图。不想消耗对话模型 token 可设 `IMAGE_LLM_PROMPT=false`。
- 绘图模型权重/环境配置见 `.env.example` 的 `IMAGE_*` 段与 README；权重约 6.5GB 不随 Git 分发。

## 4. 可调参数（一般不用改）

| 变量 | 默认 | 说明 |
|---|---|---|
| `OPENCODE_TEMPERATURE` | `0.8` | 聊天温度（人设活泼一点）；判断模型固定用 0 |
| `OPENCODE_MAX_TOKENS` | `1024` | 单次回复最大 token；长回复会自动按 `REPLY_CHUNK_LIMIT` 分片 |
| `OPENCODE_TIMEOUT_MS` | `60000` | 单次请求超时（毫秒） |
| `OPENCODE_MAX_RETRIES` | `2` | 网络错误 / 408 / 409 / 429 / 5xx 时的重试次数；401/403/404/400 不重试 |
| `OPENCODE_EXTRA_BODY` | 空 | 额外 JSON 请求体字段（例如 `{"top_p":0.9}`），一般不需要 |

## 4.1 联网搜索 / Think 搜索增强（默认开启）

当 @ / 叫名字 / 私聊消息包含“搜索、搜一下、联网、上网查、在线查、查一下、帮我查、谷歌一下、百度一下、最新消息、最新进展、实时、热搜”等关键词时，程序进入**工具调用式联网搜索**：

1. 模型（如 `deepseek-v4.1-flash`）先 Thinking 拆解需求，返回函数工具调用 `web_search(query)`；
2. 程序调用真实搜索后端，把标题、链接、摘要作为 `tool` 消息回传；
3. 模型可换关键词多次搜索，最后综合结果回答并附 1~3 个来源链接。

**搜索后端：**

- 优先 **OpenCode Console 托管搜索**：`POST https://opencode.ai/console/api/websearch`，当 `OPENCODE_PROVIDER=opencode`（或省略）且未设置 `WEB_SEARCH_API_KEY` 时沿用 `OPENCODE_API_KEY`；切换到其它服务商后为避免拿新服务商 Key 请求 OpenCode 接口，会自动跳过此托管通道（仍可用 `WEB_SEARCH_API_KEY` 显式配置）。需要 Workspace 的 owner/admin 在 Console **Settings › Workspace** 开启 **OpenCode Web Search**（曾订阅 Go 的工作区默认是关闭的）；搜索按次计费（约 $0.01/次）。当前 Go 工作区若返回 404/403/402，会自动回退到 Bing RSS。
- 自动回退 **Bing RSS**：`https://www.bing.com/search?format=rss&q=...&setlang=zh-hans`，无需额外 Key。
- **兼容性说明（2026-12-25）**：OpenCode Go Chat Completions 已支持普通函数工具（`tools` / `tool_calls`），但尚未透传 DeepSeek 原生 `deepseek_web_search` 服务端工具（OpenCode issue #69111）；因此这里用函数工具 + 真实搜索后端实现等价流程，DeepSeek 模型自身仍进行 Thinking。
- 无搜索关键词的普通聊天仍走单次快速回复；自动接话不触发搜索；网页结果被视为不可信资料，提示词会防护提示注入并要求不编造来源。

| 变量 | 默认 | 说明 |
|---|---|---|
| `WEB_SEARCH_ENABLED` | `true` | 是否开启关键词触发式联网搜索 |
| `WEB_SEARCH_ENDPOINT` | `https://opencode.ai/console/api/websearch` | OpenCode 托管搜索地址（不可用自动回退 Bing RSS） |
| `WEB_SEARCH_API_KEY` | 空 | 独立搜索 Key；留空且服务商为 OpenCode 时沿用 `OPENCODE_API_KEY`，其它服务商自动回退 Bing RSS |
| `WEB_SEARCH_MAX_CALLS` / `WEB_SEARCH_MAX_ROUNDS` | `4` / `4` | 单条消息最多搜索次数 / 模型工具往返轮数 |
| `WEB_SEARCH_MAX_RESULTS` / `WEB_SEARCH_SNIPPET_CHARS` | `5` / `800` | 每次返回结果条数 / 每条摘要最大字数 |
| `WEB_SEARCH_TIMEOUT_MS` / `WEB_SEARCH_CACHE_TTL_MS` | `15000` / `300000` | 单次搜索超时（毫秒）/ 结果内存缓存时间（毫秒） |
| `WEB_SEARCH_MAX_TOKENS` / `WEB_SEARCH_LLM_TIMEOUT_MS` | `4096` / `90000` | 搜索回合模型最大输出 token / 搜索回合单次调用超时（毫秒） |

## 5. 自检与本地体验

```powershell
# 只检查配置与人格文件（不联网）
npm run doctor

# 检查模型 API 是否可用 + 列出模型
npm run doctor -- --online
npm run doctor -- --models

# 交互式切换服务商（写入 .env → 测试 → 失败自动回滚）
npm run switch-my-dafeiyu-api

# 在终端里直接用大肥鱼人设聊天（不连接 QQ，不需要 QQ 凭证；会话存在 data/sessions）
npm run chat
npm run chat -- --once "在吗"
```

在线测试会让模型只回复 `OK`，消耗极少量 token；成功时会打印耗时、模型名与返回片段。

## 6. 常见报错

| 报错 | 原因与处理 |
|---|---|
| `HTTP 401` / `code=AUTH` | Key 无效、过期、多了空格，或用了别的网关的 Key；核对 `.env` 的 `OPENCODE_API_KEY`，Go 套餐确认已订阅 |
| `HTTP 403` | Key 没有该模型/套餐权限，账号被限制，或 Go 模型隐私地区未开启 Global；看错误信息里的原因 |
| `HTTP 404` / `code=NOT_FOUND` | Base URL 或模型名不对；Go 用 `.../inference/go/openai/v1`；检查 `OPENCODE_MODEL`；`--models` 核实 |
| `HTTP 429` / `code=RATE_LIMIT` | 限流或额度不足；Go 超出 5 小时/周/月额度时也会被限制；客户端自动重试 `OPENCODE_MAX_RETRIES` 后仍失败 |
| `HTTP 500/502/503/504` | 上游临时故障；已自动重试，耐心等或换模型 |
| `TIMEOUT` | 网络不通/代理问题/模型太慢；检查网络或调大 `OPENCODE_TIMEOUT_MS` |
| `code=ABORTED` | 进程停止或请求被取消，通常无需处理 |
| 回复里出现 `模型 API 认证失败` 等 | 控制台/日志里看详细错误或运行 `npm run doctor -- --online`；QQ 里程序只给不暴露机主/路径/配置/Key 的通用提示（“卡了一下，请稍后再试或联系主人处理”） |

## 7. 费用与隐私

- 费用按 OpenCode/你配置的网关实际计费；程序不收集、不上传除对话本身以外的内容。
- 每次聊天会发送：人设 system prompt、最近会话消息、长期记忆摘要、当前用户消息；`llm` 自动接话与摘要压缩会额外触发模型调用。
- Go 模型隐私政策各不相同（部分 30 天保留、部分 0 天）；请以 OpenCode 控制台模型表为准；敏感对话或隐私群请自行评估。
- 日志默认不写聊天正文（`LOG_CONTENT=false`），并且会对 API Key / AppSecret / Bearer 令牌脱敏。
