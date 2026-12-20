# bot 插件配置

`face_convert.config.example.json` 是 `astrbot_plugin_face_convert` 的完整默认配置示例
（字段与上游插件 `DEFAULT_CONFIG` 一致）。

## 使用方式

1. 把示例复制到 AstrBot 的插件目录并改名为 `config.json`：
   ```powershell
   Copy-Item bot\config\face_convert.config.example.json `
     "<AstrBot数据目录>\plugins\astrbot_plugin_face_convert\config.json"
   ```
2. 按需修改后重载插件或重启 AstrBot。

## 字段说明（摘要）

| 字段 | 默认 | 说明 |
|---|---|---|
| `hedge_eraser` | `true` | 嘴硬橡皮擦开关（`false` 可整体关闭） |
| `asr_api_key` | `""` | 百炼 Key；留空时回退读环境变量 `DASHSCOPE_API_KEY` 或旧 TTS 提供商凭证 |
| `asr_model` / `vl_model` | `qwen3-asr-flash` / `qwen3-vl-plus` | 语音听写 / 视觉理解模型 |
| `face_cooldown_minutes` | `10` | 真 QQ 表情冷却（分钟） |
| `max_media_mb` | `80` | 单个媒体文件大小上限（MB） |
| `video_max_duration_s` / `video_max_frames` | `300` / `16` | 视频默认覆盖前 5 分钟、最多 16 帧 |
| `video_timeout_s` / `vl_timeout_s` / `asr_timeout_s` | `300` / `60` / `60` | 各阶段超时（秒） |
| `video_workers` / `max_concurrent_media` / `media_queue_timeout_s` | `2` / `1` / `10` | 并发与排队参数 |

> 旧 `config.json` 不会随插件升级自动改写；同步上游后如默认值有变化，请手动合并。
> 更多细节见 `third_party/dafeiyu-astrbot/docs/视频识别.md` 与上游 README。
