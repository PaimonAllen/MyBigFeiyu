# OpenCode API 配置指南

MyBigFeiyu 通过 **OpenAI 兼容的 `/chat/completions`** 调用模型，默认对接 OpenCode 的 API 网关，也可改成任意兼容接口。
你的 API Key 只放在本机 `.env`，由程序直接发往你配置的模型网关，不经过 QQ。

> 接口地址与可用模型可能随 OpenCode 更新；以下为 2026-12-21 查询到的官方文档信息，以 [OpenCode Docs](https://opencode.ai/docs/) 与控制台为准。
> `npm run doctor -- --online` / `--models` 会实际请求并给出诊断。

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
> 如果 `doctor` 返回 404，先换下表中另一条地址并配合 `--models` 验证；返回 401 则是 Key 不对或没有该套餐权限，换地址无效。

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

- 优先 **OpenCode Console 托管搜索**：`POST https://opencode.ai/console/api/websearch`，Key 默认沿用 `OPENCODE_API_KEY`。需要 Workspace 的 owner/admin 在 Console **Settings › Workspace** 开启 **OpenCode Web Search**（曾订阅 Go 的工作区默认是关闭的）；搜索按次计费（约 $0.01/次）。当前 Go 工作区若返回 404/403/402，会自动回退到 Bing RSS。
- 自动回退 **Bing RSS**：`https://www.bing.com/search?format=rss&q=...&setlang=zh-hans`，无需额外 Key。
- **兼容性说明（2026-12-25）**：OpenCode Go Chat Completions 已支持普通函数工具（`tools` / `tool_calls`），但尚未透传 DeepSeek 原生 `deepseek_web_search` 服务端工具（OpenCode issue #69111）；因此这里用函数工具 + 真实搜索后端实现等价流程，DeepSeek 模型自身仍进行 Thinking。
- 无搜索关键词的普通聊天仍走单次快速回复；自动接话不触发搜索；网页结果被视为不可信资料，提示词会防护提示注入并要求不编造来源。

| 变量 | 默认 | 说明 |
|---|---|---|
| `WEB_SEARCH_ENABLED` | `true` | 是否开启关键词触发式联网搜索 |
| `WEB_SEARCH_ENDPOINT` | `https://opencode.ai/console/api/websearch` | OpenCode 托管搜索地址（不可用自动回退 Bing RSS） |
| `WEB_SEARCH_API_KEY` | 空 | 独立搜索 Key；留空沿用 `OPENCODE_API_KEY` |
| `WEB_SEARCH_MAX_CALLS` / `WEB_SEARCH_MAX_ROUNDS` | `4` / `4` | 单条消息最多搜索次数 / 模型工具往返轮数 |
| `WEB_SEARCH_MAX_RESULTS` / `WEB_SEARCH_SNIPPET_CHARS` | `5` / `800` | 每次返回结果条数 / 每条摘要最大字数 |
| `WEB_SEARCH_TIMEOUT_MS` / `WEB_SEARCH_CACHE_TTL_MS` | `15000` / `300000` | 单次搜索超时（毫秒）/ 结果内存缓存时间（毫秒） |
| `WEB_SEARCH_MAX_TOKENS` / `WEB_SEARCH_LLM_TIMEOUT_MS` | `4096` / `90000` | 搜索回合模型最大输出 token / 搜索回合单次调用超时（毫秒） |

## 5. 自检与本地体验

```powershell
# 只检查配置与人格文件（不联网）
npm run doctor

# 检查 OpenCode 是否可用 + 列出模型
npm run doctor -- --online
npm run doctor -- --models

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
| 回复里出现 `OpenCode API 认证失败` 等 | 这是程序对 Owner 的错误提示，详情看控制台/日志；朋友只会收到含糊的“卡了一下” |

## 7. 费用与隐私

- 费用按 OpenCode/你配置的网关实际计费；程序不收集、不上传除对话本身以外的内容。
- 每次聊天会发送：人设 system prompt、最近会话消息、长期记忆摘要、当前用户消息；`llm` 自动接话与摘要压缩会额外触发模型调用。
- Go 模型隐私政策各不相同（部分 30 天保留、部分 0 天）；请以 OpenCode 控制台模型表为准；敏感对话或隐私群请自行评估。
- 日志默认不写聊天正文（`LOG_CONTENT=false`），并且会对 API Key / AppSecret / Bearer 令牌脱敏。
