# OpenCode API 配置指南

MyBigFeiyu 通过 **OpenAI 兼容的 `/chat/completions`** 调用模型，默认对接 OpenCode 的 API 网关，也可改成任意兼容接口。
你的 API Key 只放在本机 `.env`，由程序直接发往你配置的模型网关，不经过 QQ。

> 接口地址与可用模型可能随 OpenCode 更新；以下为 2026-12 查询到的信息，以 [OpenCode Docs](https://opencode.ai/docs/) 与控制台为准。
> `npm run doctor -- --online` / `--models` 会实际请求并给出诊断。

## 1. 获取 Key

1. 打开 [OpenCode Console](https://opencode.ai/console) 登录并充值/选择套餐；
2. 在 Console 创建 API Key（形如 `sk-...`，具体以控制台为准），复制到 `.env`：

   ```dotenv
   OPENCODE_API_KEY=你的Key
   ```

Key 只应保存在本机 `.env`；不要贴到 QQ、聊天群、Issue 或截图里。`doctor` 和日志只会显示脱敏后的形式。

## 2. 选择接口地址（`OPENCODE_BASE_URL`）

程序会拼接 `/chat/completions`；如果你填的地址已经以 `/chat/completions` 结尾，则原样使用。

| 场景 | Base URL | 最终请求地址 |
|---|---|---|
| OpenCode Zen（默认） | `https://opencode.ai/zen/v1` | `https://opencode.ai/zen/v1/chat/completions` |
| OpenCode Go | `https://opencode.ai/zen/go/v1` | `https://opencode.ai/zen/go/v1/chat/completions` |
| Console inference（文档中的新端点格式） | `https://opencode.ai/inference/openai/v1` | `.../inference/openai/v1/chat/completions` |
| 其它 OpenAI 兼容网关 | 例如 `https://api.example.com/v1` | `.../v1/chat/completions` |

> 说明：不同套餐/Key 对应的网关可能不同（Zen 按量 / Go 订阅 / Console 新推理端点）。
> 如果 `doctor` 返回 404，先换下表中另一条地址并配合 `--models` 验证；返回 401 则是 Key 不对或没有该套餐权限，换地址无效。

## 3. 选择模型（`OPENCODE_MODEL`）

- 默认值：`deepseek-v4.1-flash`（截至 2026-12 在 OpenCode Console 模型表中存在，适合日常聊天/群聊）。
- **模型 ID 必须与你的网关/控制台一致**，不同网关或套餐可能使用不同的模型 ID；不要凭印象写。
- 列出当前地址可用的模型：

  ```powershell
  npm run doctor -- --models
  ```

- 也可以打开 OpenCode Console 的模型列表复制 ID。
- 其它可选模型（以控制台为准）：`deepseek-v4-pro`、`kimi-k2.6`、`glm-5.3-flash`、`qwen3.8-flash`、`claude-haiku-4.5`、`gpt-6-luna` 等；聊天用途建议选响应快、价格低的模型，贵模型可按需在 `.env` 切换。

可选的两个辅助模型：

```dotenv
# 「不 @ 自动接话」时判断要不要插话，建议便宜/快的模型；留空用主模型
OPENCODE_JUDGE_MODEL=
# 上下文超限时压缩长期记忆；留空用主模型
OPENCODE_SUMMARY_MODEL=
```

## 4. 可调参数（一般不用改）

| 变量 | 默认 | 说明 |
|---|---|---|
| `OPENCODE_TEMPERATURE` | `0.8` | 聊天温度（人设活泼一点）；判断模型固定用 0 |
| `OPENCODE_MAX_TOKENS` | `1024` | 单次回复最大 token；长回复会自动按 `REPLY_CHUNK_LIMIT` 分片 |
| `OPENCODE_TIMEOUT_MS` | `60000` | 单次请求超时（毫秒） |
| `OPENCODE_MAX_RETRIES` | `2` | 网络错误 / 408 / 409 / 429 / 5xx 时的重试次数；401/403/404/400 不重试 |
| `OPENCODE_EXTRA_BODY` | 空 | 额外 JSON 请求体字段（例如 `{"top_p":0.9}`），一般不需要 |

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
| `HTTP 401` / `code=AUTH` | Key 无效、过期、多了空格，或用了别的网关的 Key；核对 `.env` 的 `OPENCODE_API_KEY` |
| `HTTP 403` | Key 没有该模型/套餐权限，或账号被限制 |
| `HTTP 404` / `code=NOT_FOUND` | Base URL 或模型名不对；检查 `OPENCODE_BASE_URL`、`OPENCODE_MODEL`；尝试 `--models` 与上表其它地址 |
| `HTTP 429` / `code=RATE_LIMIT` | 限流或余额不足；客户端会自动退避重试 `OPENCODE_MAX_RETRIES` 次，仍失败则提示限额/余额 |
| `HTTP 500/502/503/504` | 上游临时故障；已自动重试，耐心等或换模型 |
| `TIMEOUT` | 网络不通/代理问题/模型太慢；检查网络或调大 `OPENCODE_TIMEOUT_MS` |
| `code=ABORTED` | 进程停止或请求被取消，通常无需处理 |
| 回复里出现 `OpenCode API 认证失败` 等 | 这是程序对 Owner 的错误提示，详情看控制台/日志；朋友只会收到含糊的“卡了一下” |

## 7. 费用与隐私

- 费用按 OpenCode/你配置的网关实际计费；程序不收集、不上传除对话本身以外的内容。
- 每次聊天会发送：人设 system prompt、最近会话消息、长期记忆摘要、当前用户消息；`llm` 自动接话与摘要压缩会额外触发模型调用。
- 免费/折扣模型的数据政策以 OpenCode 说明为准；敏感对话或隐私群请自行评估。
- 日志默认不写聊天正文（`LOG_CONTENT=false`），并且会对 API Key / AppSecret / Bearer 令牌脱敏。
