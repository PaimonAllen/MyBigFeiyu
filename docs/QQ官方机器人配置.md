# QQ 官方机器人配置指南

> 本文基于 2026-12 的 QQ 开放平台文档与实测路径整理；平台界面与配额可能调整，请以
> [QQ 机器人官方文档](https://bot.q.qq.com/wiki/develop/api-v2/) 为准。
> 本项目只使用 **QQ 官方 Bot API**，不需要登录个人 QQ，也不使用任何第三方协议端。

## 1. 创建机器人

1. 打开 [QQ 开放平台](https://q.qq.com/)，用 QQ 登录并完成主体认证（个人可认证）。
2. 在「机器人」里创建机器人，填昵称、头像、简介（遵守平台运营规范，不要冒充官方）。
3. 进入机器人管理端 → **开发设置**：
   - 记录 **AppID** 与 **AppSecret**（AppSecret 通常只显示一次，妥善保存；泄露后立即重置）。
   - **事件订阅与回调方式** 选择 **WebSocket**（本项目默认，不需要公网 IP）。
   - 建议配置服务器 IP 白名单（可选；本机动态 IP 可先不填）。
4. 在 **沙箱配置 / 内部体验** 中添加你自己的 QQ 号（未发布前只有开发者与测试成员能和机器人对话）。
5. 个人主体限制（2026-12）：最多创建 5 个机器人；不支持公开分发，只能把机器人加进**你自己是群主或管理员**的群；企业认证可公开使用。

> 群聊能力、单聊能力若在管理端有单独开关/申请项，请按控制台提示开启。个人主体通常可直接在沙箱里使用单聊和自建群。

## 2. 填写 `.env` 并启动

```powershell
Copy-Item .env.example .env
# 编辑 .env：
# QQ_APP_ID=你的 AppID
# QQ_APP_SECRET=你的 AppSecret
# OPENCODE_API_KEY=...
# 其余先保持默认
npm run doctor -- --online
npm start
```

`doctor --online` 会请求 `https://api.bot.qq.com/app/getAppAccessToken` 验证 AppID/AppSecret：
- `100016` / invalid appid or secret：AppSecret 填错或前后有空格；
- `100007` / appid invalid：AppID 不对，或机器人状态异常；
- `100001`：请求过于频繁，稍等再试。

日志里看到如下内容表示连上了：

```
[qq] 官方网关已就绪（READY）
```

## 3. 配置主人与私聊白名单

默认 `QQ_C2C_MODE=allowlist`，白名单为空；此时只会回复 `/id` 和 `/help`。这样陌生人无法消耗你的模型额度。

1. 用你自己的 QQ 给机器人发 `/id`。
2. 机器人会返回类似：

   ```
   当前场景：QQ 私聊
   你的 openid（senderId）：A1B2C3D4E5F6...
   会话 openid（conversationId）：A1B2C3D4E5F6...
   主人识别：否
   ...
   - 认主人：OWNER_OPENID 追加 A1B2C3D4E5F6...
   - 允许这个私聊：QQ_C2C_ALLOWLIST 追加 A1B2C3D4E5F6...
   ```

3. 把该 openid 填进 `.env`，例如：

   ```dotenv
   OWNER_OPENID=A1B2C3D4E5F6...
   QQ_C2C_ALLOWLIST=A1B2C3D4E5F6...
   ```

4. 重启 `npm start`，再私聊「在吗」，应该会收到大肥鱼回复。

> 想临时允许所有人私聊可设 `QQ_C2C_MODE=open`，但不建议公开机器人时这样做。
> 可以加多个 openid，用英文逗号分隔。

## 4. 加入群聊并配置群白名单

1. 用群主/管理员账号（个人主体必须是**自己当群主或管理员**的群）在手机 QQ 的群设置/群机器人入口把机器人加进群。
2. 在群里 **@ 机器人发送 `/id`**，拿到 `group_openid`（注意不是群号，而是一串 openid）。
3. 把它加入 `.env`：

   ```dotenv
   QQ_GROUP_ALLOWLIST=群group_openid
   ```

   如需在大肥鱼所在群认你为主人，把群里 `/id` 返回的 **member_openid** 也追加到 `OWNER_OPENID`
   （群里的 member_openid 和私聊 user_openid 可能不同，都填上即可）。
4. 重启后，在群里 @ 机器人或发送包含 `大肥鱼` / `肥鱼`（`QQ_GROUP_ALIASES`）的消息即可触发。
   群里的主人执行 `/reset` 才会清空该群记忆，普通群友执行会被拒绝。

## 5. 让机器人不 @ 也自动接话

默认 `QQ_GROUP_CHIME_MODE=off`：群里只有 @ 或叫名字才回复，其他消息只默默记入当前群的最近上下文，不会回复。

想让大肥鱼像群友一样自己插话：

1. **群主**（必须）在手机 QQ 群设置 → 群机器人 → 管理机器人 → 将「机器人可获取的群聊消息范围」设置为
   **获取群内全部消息**。否则官方服务器不会推送未 @ 机器人的群消息，程序无论怎么配都收不到。
2. 建议同时打开「机器人主动在群聊内发言」（主动消息兜底/定时发言需要；被动回复正常时不消耗）。
3. `.env` 选择模式：

   - 随机概率（便宜、零额外模型调用）：

     ```dotenv
     QQ_GROUP_CHIME_MODE=random
     QQ_GROUP_CHIME_PROBABILITY=0.12
     QQ_GROUP_CHIME_COOLDOWN_SEC=60
     QQ_GROUP_CHIME_MAX_PER_3H=6
     QQ_GROUP_CHIME_MIN_CHARS=4
     ```

   - LLM 先判断上下文再决定是否插话（多一次轻量调用，推荐配一个便宜模型）：

     ```dotenv
     QQ_GROUP_CHIME_MODE=llm
     OPENCODE_JUDGE_MODEL=<便宜的小模型 ID>
     QQ_GROUP_CHIME_JUDGE_INTERVAL_SEC=15
     QQ_GROUP_CHIME_COOLDOWN_SEC=60
     QQ_GROUP_CHIME_MAX_PER_3H=6
     ```

4. 重启。日志会出现 `[qq] 收到 群聊消息 ... mentioned=false`；若触发，日志会显示 `trigger=auto`。
   模型判断不适合插话时会输出 `[NO_REPLY]`，程序保持安静。

> 说明：2026-11-17 起官方群消息被动回复有效期 60 分钟、每条最多 5 次（机器人为群主/管理员时 50 次）。
> 本项目统一按保守的 4 次跟踪，超限/过期时会自动改发主动消息。若群主没开主动发言权限，这次回复可能失败并在日志记录。

## 6. 官方接口配额速查（2026-12 文档）

| 项目 | 数值 |
|---|---|
| 单聊被动回复 | 60 分钟内、每条入站消息最多 4 次 |
| 群聊被动回复 | 60 分钟内、每条入站消息最多 5 次；机器人为群主/管理员时 50 次 |
| 发送消息接口 QPS | 单聊 / 群聊发送接口均 100 QPS（主动+被动合计） |
| 群主动消息频控 | Bot 维度：认证 60 条/分钟（未认证 30）；单群 20 条/分钟；每群 1000 条/天 |
| 单聊主动消息频控 | 认证 10 QPS；未认证 5 QPS 且 30 条/分钟；每用户 20 条/分钟、1000 条/天 |
| 消息去重 | 相同 `msg_id + msg_seq` 会被去重；SDK 自动递增 seq |

- 主动消息还受用户/群主开关限制：用户可关闭「允许主动发送」；群主可关闭「机器人主动在群内发言」。
- 上述频控针对官方 API，不包含模型侧的限流（模型 429 由 OpenCode 返回，客户端会重试 `OPENCODE_MAX_RETRIES` 次）。

## 7. 官方 API 的能力边界（文字 + 表情包 + 图片理解；无语音/空间/戳一戳）

本项目通过 QQ 官方 Bot API 发送**文字**与**本地图片表情包**（大肥鱼 / GPT娘 / 电棍等 GIF 或梗图，走官方「富媒体消息」`msg_type=7` + 媒体上传接口）：

- 可以发送文字、emoji/颜文字，以及本地已有的 GIF/图片表情包（大肥鱼 322 张 + 哈基米/Gemini猫猫娘 188 张 + 奶龙/奶蛙 1494 张 + 维维/张维为 VV 433 张 + 电棍 33 张 + 超时空辉夜姬 617 张，纯图片，不含用户自定义 QQ 表情商城表情；当前人设的默认套组由 `/修改人设` 联动切换）；
- **可以读取群友/私聊发来的图片**（当前消息图片、引用/回复消息图片、最近群聊上下文里群友发过的图片）：程序通过 QQ 官方入站事件的图片附件 URL 下载并压缩缓存到 `data/media/images/`，作为 OpenAI 兼容 `image_url` 图片块传给模型（需要主模型或 `OPENCODE_VISION_MODEL` 支持视觉；主模型拒绝图片输入时会自动回退纯文本并在提示词里说明没看到图）；
- `/画图 <主题>` 可用本地开源 **NoobAI-XL V-Pred 1.0** 在后台渲染二次元插画并以官方富媒体消息（`msg_type=7`）发出（需先准备绘图环境/权重；先联网核对真实动漫角色设定，允许长时间后台排队渲染，仅全年龄向）；除此外不能凭空生成其它图片、不能发视频/文件；不能听语音原声（仅使用 QQ 平台提供的 `[语音：转写]` 文字），视频/文件仍只有 `[视频]`/`[文件]` 标记；不能发 QQ 空间动态、戳一戳、改签名；
- 不能获取对方 QQ 号/群号，只能看到 openid。

需要其他媒体能力时，应继续基于官方 API 的媒体/富媒体接口扩展（见官方「富媒体消息」文档），
**不要**改用个人号协议端绕过平台。

## 8. 排查清单

| 现象 | 处理 |
|---|---|
| 启动报 token 失败 | AppID/AppSecret 是否正确、是否复制了空格、机器人是否被封禁；`doctor --online` |
| 私聊没回复 | `/id` 是否拿到？对应 openid 是否加到 `OWNER_OPENID` / `QQ_C2C_ALLOWLIST`？改完是否重启？看日志 `[brain] 未放行的会话` |
| 群里 @ 没回复 | 是否把群 `group_openid` 加到 `QQ_GROUP_ALLOWLIST`？日志是否出现 `[qq] 收到 群聊消息`？是否用群主/管理员把机器人加入该群？ |
| 群里不 @ 不回复 | 群主是否开「获取群内全部消息」？`QQ_GROUP_CHIME_MODE` 是否为 `random`/`llm`？是否在冷却/达到每 3 小时上限？看日志 |
| 日志拒绝启动：4914 / 4915 | 机器人下线/仅沙箱可用/被封禁；到 QQ 开放平台查看状态，不要反复重启 |
| 发送回复报 `40034105` | 群主未开「机器人主动在群内发言」，通常是主动兜底失败；开启权限或让被动回复正常工作 |
| 发送回复报 `40034128` / `40034005` | 被动回复超次/过期后降级主动消息仍失败时出现；检查群权限与配额 |

官方文档索引：
- [消息收发概述（频率与时效）](https://bot.q.qq.com/wiki/develop/api-v2/server-inter/message/overview.html)
- [获取 access_token](https://bot.q.qq.com/wiki/develop/api-v2/dev-prepare/access-token.html)
- [群消息（全量模式）](https://bot.q.qq.com/wiki/develop/api-v2/autogen/event/group_message_create.html)
- [群 @ 机器人消息](https://bot.q.qq.com/wiki/develop/api-v2/autogen/event/group_at_message_create.html)
- [单聊消息事件](https://bot.q.qq.com/wiki/develop/api-v2/autogen/event/c2c_message_create.html)
- [WebSocket 方式](https://bot.q.qq.com/wiki/develop/api-v2/dev-prepare/event-emit/websocket.html)
- [运营规范](https://bot.q.qq.com/wiki/business/)
